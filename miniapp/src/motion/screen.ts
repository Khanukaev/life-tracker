import { DUR, EASE_OUT_CSS, motionOk } from "./tokens";

let entrance: Animation | undefined;

/** Bring the cards in together, without measuring them or replaying the entrance on a fetch. */
export function animateScreen(): void {
  entrance?.cancel();
  if (!motionOk.value) return;
  const content = document.querySelector<HTMLElement>(".k-page .k-main, .k-page .main")
    ?? document.querySelector<HTMLElement>(".k-page");
  entrance = content?.animate?.(
    [{ opacity: 0.55, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: DUR.base * 1000, easing: EASE_OUT_CSS },
  );
}

/** Screen changes update the DOM immediately. (View Transitions were tried and dropped:
 * they hold a snapshot of the old screen until the animation ends, which delays the new
 * screen whenever frames are slow — the spec says motion must never delay content.) */
export function withTransition(update: () => void): void {
  update();
}

/** Spring-like press feedback on a card, synced with the success vibration (WAAPI). */
export function pop(selector: string): void {
  if (!motionOk.value) return;
  const el = document.querySelector<HTMLElement>(selector);
  el?.animate(
    [{ transform: "scale(1)" }, { transform: "scale(0.97)" }, { transform: "scale(1.012)" }, { transform: "scale(1)" }],
    { duration: 320, easing: "cubic-bezier(0.215, 0.61, 0.355, 1)" },
  );
}
