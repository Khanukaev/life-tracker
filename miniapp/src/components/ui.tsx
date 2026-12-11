/** The bottom drawer every sheet sits in (behaves like shadcn/ui Drawer, i.e. Vaul).
 *
 * Why it is written this way — the previous sheet stuttered on open:
 * - opening and closing are CSS transitions of `transform` and `opacity` only, started by
 *   toggling one class after a forced style flush, so they run on the compositor even while
 *   the main thread is busy rendering the sheet's content;
 * - the page behind is not locked by `body { overflow: hidden }` (that re-laid out the whole
 *   page at the moment of opening); the overlay swallows touches instead;
 * - the finger is followed once per frame with an inline transform, and the release decides
 *   by distance or speed, like Vaul (25 % of the height or a flick).
 */

import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { closeSheet, closeSheetNow, registerSheetClose } from "../lib/router";
import { motionOk } from "../motion/tokens";

const CLOSE_FRACTION = 0.25; // dragged past a quarter of the height → close
const FLICK = 0.4; // px/ms, a quick swipe down closes even when short
const DRAG_SLOP = 6; // px before a touch becomes a drag (taps on buttons stay taps)
const DURATION = 500; // ms, must match .k-dr transitions in keel.css

export function Sheet({
  children,
  label,
  cls = "k-sheet",
  keyboardAware = false,
}: {
  children: ComponentChildren;
  label: string;
  cls?: string;
  /** For forms that focus a field on open: the drawer appears in place (no slide), so iOS
   * can open the keyboard in the same tap, and the drawer follows the visual viewport. */
  keyboardAware?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Keep the drawer above the keyboard: iOS pans the visual viewport without resizing fixed boxes.
  useLayoutEffect(() => {
    const box = root.current;
    const viewport = window.visualViewport;
    if (!keyboardAware || !box || !viewport) return;
    const fit = () => {
      box.style.top = `${viewport.offsetTop}px`;
      box.style.height = `${viewport.height}px`;
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [keyboardAware]);

  useLayoutEffect(() => {
    const box = root.current!;
    const el = panel.current!;
    let closing = false;
    let fallback = 0;

    // Open: the panel starts below the screen (CSS), a style flush fixes that state, then
    // `.open` lets the compositor slide it up.
    if (!motionOk.value || keyboardAware) box.classList.add("instant");
    void el.offsetHeight;
    box.classList.add("open");
    if (keyboardAware) requestAnimationFrame(() => box.classList.remove("instant"));

    const finish = () => {
      window.clearTimeout(fallback);
      closeSheetNow();
    };
    const close = () => {
      if (closing) return;
      closing = true;
      if (!motionOk.value) return finish();
      box.classList.remove("instant", "drag");
      el.style.transform = "";
      box.style.removeProperty("--k-dim");
      box.classList.remove("open");
      el.addEventListener("transitionend", (e) => e.target === el && finish(), { once: true });
      fallback = window.setTimeout(finish, DURATION + 120); // throttled frames never leave it stuck
    };
    registerSheetClose(close);

    // ---- drag to close ----
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let v = 0; // px/ms, smoothed
    let dy = 0;
    let h = 1;
    let state: "idle" | "maybe" | "drag" = "idle";
    let frame = 0;
    const paint = () => {
      frame = 0;
      // Down follows the finger; up resists, like pulling on a sheet that is already open.
      const y = dy >= 0 ? dy : -Math.sqrt(-dy) * 2;
      el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      box.style.setProperty("--k-dim", String(Math.max(0, 1 - Math.max(0, y) / h)));
    };
    const start = (e: TouchEvent) => {
      const t = e.target as Element;
      if (closing || t.closest("[data-own-drag], input, textarea, select")) return;
      if (el.scrollTop > 0) return; // the content is scrolled: the gesture scrolls it back
      state = "maybe";
      startY = lastY = e.touches[0]!.clientY;
      lastT = e.timeStamp;
      v = dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (state === "idle") return;
      const y = e.touches[0]!.clientY;
      const d = y - startY;
      if (state === "maybe") {
        if (Math.abs(d) < DRAG_SLOP) return;
        // Upwards in scrollable content is a scroll, not a drag.
        if (d < 0 && el.scrollHeight > el.clientHeight + 1) {
          state = "idle";
          return;
        }
        state = "drag";
        h = el.offsetHeight || 1;
        startY = y;
        box.classList.add("drag");
      }
      e.preventDefault();
      const dt = Math.max(1, e.timeStamp - lastT);
      v = 0.7 * ((y - lastY) / dt) + 0.3 * v;
      lastY = y;
      lastT = e.timeStamp;
      dy = y - startY;
      frame ||= requestAnimationFrame(paint);
    };
    const end = () => {
      if (state !== "drag") {
        state = "idle";
        return;
      }
      state = "idle";
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      // A drag must not also click the button it started on.
      const swallow = (ev: Event) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      el.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => el.removeEventListener("click", swallow, { capture: true }), 80);
      box.classList.remove("drag");
      if (dy > h * CLOSE_FRACTION || (v > FLICK && dy > 24)) return close();
      el.style.transform = ""; // back to open, by the same transition
      box.style.removeProperty("--k-dim");
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    // The overlay never scrolls the page behind it.
    const overlay = box.firstElementChild as HTMLElement;
    const block = (e: TouchEvent) => e.preventDefault();
    overlay.addEventListener("touchmove", block, { passive: false });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
      registerSheetClose(null);
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      overlay.removeEventListener("touchmove", block);
      window.removeEventListener("keydown", esc);
    };
  }, [keyboardAware]);

  return (
    <div class={`k-dr${keyboardAware ? " kb" : ""}`} ref={root}>
      <div class="k-dr-ov" aria-hidden="true" onClick={closeSheet} />
      <div class={`k-dr-panel sheet ${cls}`} ref={panel} role="dialog" aria-modal="true" aria-label={label}>
        <div class="grabber" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
