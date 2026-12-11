import { describe, expect, it } from "vitest";
import { placeUntimed } from "./timeline";

const timeline = {
  wake: 7 * 60,
  bed: 25 * 60,
  zones: [
    { zone: "focus", start: 17 * 60, end: 19 * 60, avg: 85 },
    { zone: "steady", start: 19 * 60, end: 24 * 60, avg: 60 },
    { zone: "recharge", start: 24 * 60, end: 25 * 60, avg: 35 },
    { zone: "sleep", start: 25 * 60, end: 29 * 60, avg: 0 },
  ],
};

const task = { zone: "steady", dur: 30 };

describe("untimed tasks on the daily timeline", () => {
  it("leaves tasks untimed at 03:42 when the waking windows ended at 01:00", () => {
    expect(placeUntimed(timeline, 27 * 60 + 42, [task, task])).toEqual([null, null]);
  });

  it("uses the preferred window and falls back only to a waking window with room", () => {
    expect(placeUntimed(timeline, 18 * 60 + 42, [{ zone: "focus", dur: 10 }, task])).toEqual([
      18 * 60 + 45, 19 * 60,
    ]);
    expect(placeUntimed(timeline, 24 * 60 + 26, [task, task])).toEqual([24 * 60 + 30, null]);
  });

  it("tries the next window once the first one fills up", () => {
    expect(placeUntimed(timeline, 23 * 60 + 30, [task, task, task])).toEqual([
      23 * 60 + 30, 24 * 60, null,
    ]);
  });
});
