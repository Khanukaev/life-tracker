import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { closeSheet, closeSheetNow, registerSheetClose } from "../lib/router";

import { motionOk } from "../motion/tokens";

export function Sheet({ children, label, cls = "k-sheet", keyboardAware = false }: {
  children: ComponentChildren;
  label: string;
  cls?: string;
  keyboardAware?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const overlay = scrim.current;
    const viewport = window.visualViewport;
    if (!keyboardAware || !overlay || !viewport) return;
    const fit = () => {
      // iOS can resize and pan the visual viewport without resizing position: fixed.
      overlay.style.top = `${viewport.offsetTop}px`;
      overlay.style.height = `${viewport.height}px`;
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [keyboardAware]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let animation: Animation | undefined;
    function slide(from: number, to: number, done?: () => void) {
      if (!el) return;
      const transform = (y: number) => `translate3d(0, ${y}px, 0)`;
      animation?.cancel();
      el.style.transform = to ? transform(to) : "";
      animation = el.animate([{ transform: transform(from) }, { transform: transform(to) }],
        { duration: 260, easing: "cubic-bezier(.22,.75,.22,1)" });
      animation.onfinish = () => done?.();
    }
    const height = () => el.getBoundingClientRect().height || window.innerHeight;
    const animated = motionOk.value;

    const close = () => {
      if (!motionOk.value) return closeSheetNow();
      scrim.current?.classList.add("closing");
      const cur = new DOMMatrixReadOnly(getComputedStyle(el).transform === "none" ? undefined : getComputedStyle(el).transform).m42;
      slide(cur, height(), closeSheetNow);
    };
    if (animated) {
      // Keep the text input on-screen during focus and the keyboard's own entrance.
      if (!keyboardAware) slide(height(), 0);
      registerSheetClose(close);
    }

    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let velocity = 0;
    let dy = 0;
    let tracking = false;
    let frame = 0;
    let dragHeight = 1;
    // The finger is followed once per frame (not once per touch event): touch events come
    // unevenly, and writing the transform on each of them made the drag look jerky.
    const paint = () => {
      frame = 0;
      const d = Math.max(0, dy);
      el.style.transform = `translate3d(0, ${d.toFixed(1)}px, 0)`;
      if (scrim.current) scrim.current.style.opacity = String(1 - Math.min(0.6, d / dragHeight));
    };
    const down = (e: TouchEvent) => {
      // Controls with their own drag (the sleep dial) mark themselves; a swipe that starts
      // on them is theirs, not a request to close the sheet.
      const own = (e.target as Element | null)?.closest?.("[data-own-drag]");
      tracking = !own && el.scrollTop <= 0 && !(e.target as Element).closest("input,textarea,select,button,label");
      if (!tracking) return;
      dragHeight = height();
      startY = lastY = e.touches[0]!.clientY;
      lastT = performance.now();
      dy = 0;
      velocity = 0;
      animation?.cancel();
    };
    const move = (e: TouchEvent) => {
      if (!tracking) return;
      const y = e.touches[0]!.clientY;
      const now = performance.now();
      // px/s, smoothed: single touch events are noisy and made the release feel random.
      velocity = 0.6 * (((y - lastY) / Math.max(1, now - lastT)) * 1000) + 0.4 * velocity;
      lastY = y;
      lastT = now;
      dy = y - startY;
      if (dy > 0) {
        e.preventDefault();
        frame ||= requestAnimationFrame(paint);
      }
    };
    const up = () => {
      if (!tracking) return;
      tracking = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (scrim.current) scrim.current.style.opacity = "";
      if (dy > 110 || velocity > 900) {

        return close();
      }
      if (dy <= 0) return;
      if (motionOk.value) slide(dy, 0);
      else el.style.transform = "";
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", up);
    el.addEventListener("touchcancel", up);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("touchcancel", up);
      animation?.cancel();
      registerSheetClose(null);
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", up);
    };
  }, [keyboardAware]);

  return (
    <div class={`scrim k-scrim${keyboardAware ? " k-keyboard-scrim" : ""}`} ref={scrim} onClick={(e) => e.target === e.currentTarget && closeSheet()}>
      <div class={`sheet ${cls}`} ref={ref} role="dialog" aria-modal="true" aria-label={label}>
        <div class="grabber" />
        {children}
      </div>
    </div>
  );
}
