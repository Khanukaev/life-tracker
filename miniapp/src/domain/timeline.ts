import type { DayView } from "../lib/types";

/** Place untimed items in the remaining waking windows. Null leaves the item untimed. */
export function placeUntimed(
  timeline: Pick<DayView["timeline"], "wake" | "bed" | "zones">,
  now: number | null,
  items: readonly { zone: string; dur: number }[],
): (number | null)[] {
  const earliest = Math.max(timeline.wake, now == null ? 0 : Math.ceil(now / 5) * 5);
  const windows = timeline.zones
    .filter((zone) => zone.zone !== "sleep")
    .map((zone) => ({
      zone: zone.zone,
      cursor: Math.max(zone.start, earliest),
      end: Math.min(zone.end, timeline.bed),
    }))
    .filter(({ cursor, end }) => cursor < end);

  return items.map(({ zone, dur }) => {
    const fits = (window: (typeof windows)[number]) => window.cursor + dur <= window.end;
    const window = windows.find((candidate) => candidate.zone === zone && fits(candidate))
      ?? windows.find(fits);
    if (!window) return null;
    const start = window.cursor;
    window.cursor += dur + 5;
    return start;
  });
}
