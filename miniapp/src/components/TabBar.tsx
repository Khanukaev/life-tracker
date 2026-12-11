/** Pill «Сегодня · План · Итоги» and a separate round «+» (TabBarGlass / TodayGlass). */

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { flushSync } from "preact/compat";
import { addedOnce } from "../lib/actions";
import { canEdit } from "../lib/net";
import { goTab, openSheet, tab, type Tab } from "../lib/router";
import { reducedMotion } from "../motion/tokens";

const ICONS: Record<Tab, preact.JSX.Element> = {
  today: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12.2l2.4 2.3 4.6-4.8" />
    </svg>
  ),
  plan: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" />
    </svg>
  ),
  results: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 20v-6M12 20V5M19 20v-10" />
    </svg>
  ),
};
const LABELS: Record<Tab, string> = { today: "Сегодня", plan: "План", results: "Итоги" };

const ICON_X = 13.5; // icon centred in the 48 px circle
const ICON_W = 21;
const GAP = 8;
const PAD_R = 20;

/** Measure the label widths so each selected tab fits its text. */
function useLabelWidths(): [preact.RefObject<HTMLSpanElement | null>, Record<string, number>] {
  const ref = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const measure = () => {
      const out: Record<string, number> = {};
      ref.current?.querySelectorAll<HTMLElement>("[data-t]").forEach((el) => (out[el.dataset.t!] = el.offsetWidth));
      setW(out);
    };
    measure();
    void document.fonts?.ready.then(measure);
  }, []);
  return [ref, w];
}

export function TabBar({ hint }: { hint?: boolean }) {
  const active = tab.value; // nested screens belong to their tab
  const [measureRef, widths] = useLabelWidths();
  const barRef = useRef<HTMLDivElement>(null);
  const previous = useRef<{ element: HTMLElement; rect: DOMRect }[]>([]);
  const animations = useRef<Animation[]>([]);

  function select(t: Tab, event: MouseEvent) {
    if (t !== active) {
      const animate = event.detail > 0 && !reducedMotion();
      const bar = barRef.current;
      const elements = bar?.querySelectorAll<HTMLElement>("[data-tab-motion]");
      previous.current = animate && elements
        ? Array.from(elements, (element) => ({ element, rect: element.getBoundingClientRect() }))
        : [];
      bar?.toggleAttribute("data-tab-animate", animate);
      animations.current.forEach((animation) => animation.cancel());
      animations.current = [];
    }
    goTab(t);
  }

  useLayoutEffect(() => {
    // The buttons take their final widths once. Move their contents and stretch
    // the backgrounds independently so the icons and text keep their shape.
    const positions = previous.current.map(({ element, rect }) => ({
      element, rect, next: element.getBoundingClientRect(),
    }));
    previous.current = [];
    for (const { element, rect, next } of positions) {
      if (!next.width || typeof element.animate !== "function") continue;
      const scale = element.dataset.tabMotion === "stretch" ? rect.width / next.width : 1;
      const offset = rect.left - next.left;
      if (offset === 0 && scale === 1) continue;
      animations.current.push(element.animate(
        [{ transform: `translateX(${offset}px) scaleX(${scale})` }, { transform: "none" }],
        { duration: 360, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
      ));
    }
  }, [active]);

  return (
    <>
      {hint && !addedOnce.value && (
        <div class="k-hint" role="note">
          <i aria-hidden="true" />
          <b style={{ display: "block", fontSize: "16px", marginBottom: "4px" }}>Добавь первое дело</b>
          <span style={{ fontSize: "15px", lineHeight: "20px" }}>Нажми «+», чтобы добавить привычку или задачу.</span>
        </div>
      )}
      <div class="k-tabbar" ref={barRef}>
        <nav class="k-nav" aria-label="Разделы">
          <span class="k-nav-glass k-glass" data-tab-motion="stretch" aria-hidden="true" />
          <span ref={measureRef} class="k-measure" aria-hidden="true">
            {(Object.keys(LABELS) as Tab[]).map((t) => (
              <span key={t} data-t={t}>
                {LABELS[t]}
              </span>
            ))}
          </span>
          {(Object.keys(LABELS) as Tab[]).map((t) => {
            const on = active === t;
            const lw = widths[t] ?? LABELS[t].length * 9;
            return (
              <button
                key={t}
                aria-current={on ? "page" : undefined}
                aria-label={LABELS[t]}
                style={{ width: on ? `${ICON_X + ICON_W + GAP + lw + PAD_R}px` : "48px" }}
                onClick={(event) => select(t, event)}
              >
                <span class="k-nav-bg" data-tab-motion="stretch" aria-hidden="true" />
                <span class="k-nav-content" data-tab-motion="move">
                  {ICONS[t]}
                  <span class="lbl">{LABELS[t]}</span>
                </span>
              </button>
            );
          })}
        </nav>
        <button
          class="k-fab k-glass"
          data-tab-motion="move"
          aria-label="Добавить привычку или задачу"
          onClick={() => {
            if (!canEdit()) return;
            flushSync(() => openSheet("add"));
          }}
        >
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true" style={{ width: 22, height: 22, strokeWidth: 2.2 }}>
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
        </button>
      </div>
    </>
  );
}
