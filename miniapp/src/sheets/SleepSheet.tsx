/** «Как ты спал?» (design-v2 SleepTabsLine4): a 12-hour dial with the moon (bed) and the sun
 * (wake). Bed is read between 18:00 and 06:00, wake between 03:00 and 15:00. Handles move in
 * 5-minute steps with a light tick; a drag anywhere on the dial moves the nearest handle.
 *
 * Performance: the ticks and the track never re-render (memo), a drag commits at most once
 * per frame, and the glow filter is dropped while the finger moves. */

import { memo } from "preact/compat";
import { useRef, useState } from "preact/hooks";
import { Sheet } from "../components/ui";
import { MOON, SUN_RAYS } from "../components/icons";
import { dayKey, saveSleep } from "../lib/actions";
import { parseDate, toMin } from "../lib/format";
import { haptic } from "../lib/haptic";
import { closeSheet } from "../lib/router";
import { entry, resource } from "../lib/store";
import type { DayView, Settings } from "../lib/types";

const C = 140;
const R = 118;
const STEP = 5;
const QUALITY: ["bad" | "ok" | "good", string][] = [
  ["bad", "Плохо"],
  ["ok", "Нормально"],
  ["good", "Хорошо"],
];
const WD_ACC = [
  "воскресенье",
  "понедельник",
  "вторник",
  "среду",
  "четверг",
  "пятницу",
  "субботу",
];
const MON = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

const norm = (m: number) => ((m % 1440) + 1440) % 1440;
const hhmm = (m: number) =>
  `${String(Math.floor(norm(m) / 60)).padStart(2, "0")}:${String(norm(m) % 60).padStart(2, "0")}`;
const pt = (m: number): [number, number] => {
  const a = ((norm(m) % 720) / 720) * 2 * Math.PI;
  return [C + R * Math.sin(a), C - R * Math.cos(a)];
};
const durText = (m: number) =>
  `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} м` : ""}`;
const hm = (m: number) =>
  `${m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? " " : ""}` : ""}${m % 60 ? `${m % 60} мин` : ""}`;

/** A dial position (0…715, twelve hours) → the real clock time for that handle. */
function place(which: "b" | "w", v: number): number {
  if (which === "b") return v >= 360 ? v + 720 : v; // 18:00–05:55
  return v < 180 ? v + 720 : v; // 03:00–14:55
}

/** Track and 48 ticks (hours long): drawn once, never diffed again. */
const Face = memo(() => (
  <g>
    <circle
      cx={C}
      cy={C}
      r={R}
      fill="none"
      stroke="#141414"
      stroke-width="14"
    />
    {Array.from({ length: 48 }, (_, i) => {
      const a = (i / 48) * 2 * Math.PI;
      const major = i % 4 === 0;
      const r2 = major ? 94 : 98.1;
      return (
        <line
          key={i}
          x1={(C + 101 * Math.sin(a)).toFixed(1)}
          y1={(C - 101 * Math.cos(a)).toFixed(1)}
          x2={(C + r2 * Math.sin(a)).toFixed(1)}
          y2={(C - r2 * Math.cos(a)).toFixed(1)}
          stroke={major ? "#4a4a4a" : "#262626"}
          stroke-width={major ? 1.5 : 1}
          stroke-linecap="round"
        />
      );
    })}
  </g>
));

function Knob({
  m,
  color,
  label,
  children,
}: {
  m: number;
  color: string;
  label: string;
  children: preact.ComponentChildren;
}) {
  const [x, y] = pt(m);
  return (
    <g
      transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
      aria-label={label}
    >
      <circle r="22" fill="transparent" />
      <circle r="12" fill="#0a0a0a" stroke={color} stroke-width="2" />
      <g
        transform="translate(-6 -6) scale(0.5)"
        fill="none"
        stroke={color}
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        {children}
      </g>
    </g>
  );
}

function Moon14({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{
        width: 14,
        height: 14,
        fill: "none",
        stroke: color,
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }}
    >
      <path d={MOON} />
    </svg>
  );
}

function Sun14({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{
        width: 14,
        height: 14,
        fill: "none",
        stroke: color,
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }}
    >
      <circle cx="12" cy="12" r="4" />
      <path d={SUN_RAYS} />
    </svg>
  );
}

export function SleepSheet({ date }: { date: string }) {
  const today = entry<DayView>("/views/day").value.data?.today;
  const day = resource<DayView>(dayKey(date === today ? null : date)).value
    .data;
  const st = resource<Settings>("/settings").value.data;
  const logged = day?.sleep ?? null;
  const [bed, setBed] = useState(() =>
    norm(toMin(logged?.bed ?? st?.usual_bed ?? "23:30")!),
  );
  const [wake, setWake] = useState(() =>
    norm(toMin(logged?.wake ?? st?.usual_wake ?? "07:30")!),
  );
  const [q, setQ] = useState(-1); // nothing underlined by default
  const [moved, setMoved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ which: "b" | "w"; frame: number; next: number } | null>(
    null,
  );

  const dur = norm(wake - bed);
  const need = Math.round((st?.sleep_need_h ?? 8) * 60);
  const diff = dur - need;
  const vsNorm =
    diff === 0
      ? "в норме"
      : `на ${hm(Math.abs(diff))} ${diff < 0 ? "меньше" : "больше"} нормы`;
  const d = parseDate(date);
  const hint =
    moved || logged
      ? `Ночь на ${WD_ACC[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`
      : "Обычное время — подвинь, если было иначе";

  const [bx, by] = pt(bed);
  const [wx, wy] = pt(wake);
  const sweep = ((dur % 720) / 720) * 360;
  const arc = `M${bx.toFixed(1)},${by.toFixed(1)} A${R},${R} 0 ${sweep > 180 ? 1 : 0} 1 ${wx.toFixed(1)},${wy.toFixed(1)}`;

  const dial = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const k = 280 / r.width;
    const x = (e.clientX - r.left) * k - C;
    const y = (e.clientY - r.top) * k - C;
    let a = Math.atan2(x, -y);
    if (a < 0) a += 2 * Math.PI;
    return (Math.round(((a / (2 * Math.PI)) * 720) / STEP) * STEP) % 720;
  };
  const commit = (which: "b" | "w", m: number) => {
    const cur = which === "b" ? bed : wake;
    if (norm(m) === cur) return;
    haptic.selection();
    if (which === "b") setBed(norm(m));
    else setWake(norm(m));
  };
  const down = (e: PointerEvent) => {
    const v = dial(e);
    const gap = (m: number) => {
      const x = Math.abs((m % 720) - v);
      return Math.min(x, 720 - x);
    };
    const which = gap(bed) <= gap(wake) ? "b" : "w";
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { which, frame: 0, next: place(which, v) };
    setMoved(true);
    setDragging(true);
    commit(which, place(which, v));
  };
  const move = (e: PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    g.next = place(g.which, dial(e));
    g.frame ||= requestAnimationFrame(() => {
      const h = drag.current;
      if (!h) return;
      h.frame = 0;
      commit(h.which, h.next);
    });
  };
  const up = () => {
    const g = drag.current;
    if (g?.frame) {
      // The finger left before the next frame: keep where it ended, not the frame before.
      cancelAnimationFrame(g.frame);
      commit(g.which, g.next);
    }
    drag.current = null;
    setDragging(false);
  };
  const key = (which: "b" | "w") => (e: KeyboardEvent) => {
    const step =
      e.key === "ArrowUp" || e.key === "ArrowRight"
        ? STEP
        : e.key === "ArrowDown" || e.key === "ArrowLeft"
          ? -STEP
          : 0;
    if (!step) return;
    e.preventDefault();
    setMoved(true);
    commit(which, (which === "b" ? bed : wake) + step);
  };

  const save = async () => {
    if (dur < 30) return;
    // Untouched answer keeps what was saved before (the server would reset it to «ok»).
    const quality = q >= 0 ? QUALITY[q]![0] : logged?.quality;
    if (
      await saveSleep(
        date,
        { bed: hhmm(bed), wake: hhmm(wake), ...(quality ? { quality } : {}) },
        dur,
      )
    )
      closeSheet();
  };

  return (
    <Sheet label="Сон" cls="k-drawer">
      <div class="k-dhead">
        <h2>Как ты спал?</h2>
        <p>{hint}</p>
      </div>
      <div class="k-times">
        <div>
          <span>
            <Moon14 color="#a98cff" />
            Лёг
          </span>
          <b class="k-mono">{hhmm(bed)}</b>
        </div>
        <i aria-hidden="true" />
        <div style={{ alignItems: "flex-end" }}>
          <span>
            <Sun14 color="#FFC402" />
            Встал
          </span>
          <b class="k-mono">{hhmm(wake)}</b>
        </div>
      </div>
      <div class="k-dial" data-own-drag>
        <svg
          viewBox="0 0 280 280"
          role="img"
          aria-label={`Сон с ${hhmm(bed)} до ${hhmm(wake)}, ${durText(dur)}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <defs>
            <linearGradient id="k-sg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#a98cff" />
              <stop offset="1" stop-color="#7aa8ff" />
            </linearGradient>
            <filter id="k-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="7" />
            </filter>
          </defs>
          <Face />
          {!dragging && (
            <path
              d={arc}
              fill="none"
              stroke="url(#k-sg)"
              stroke-width="14"
              stroke-linecap="round"
              opacity="0.45"
              filter="url(#k-glow)"
            />
          )}
          <path
            d={arc}
            fill="none"
            stroke="url(#k-sg)"
            stroke-width="12"
            stroke-linecap="round"
          />
          <Knob m={bed} color="#a98cff" label="Отбой">
            <path d={MOON} />
          </Knob>
          <Knob m={wake} color="#FFC402" label="Подъём">
            <circle cx="12" cy="12" r="4" />
            <path d={SUN_RAYS} />
          </Knob>
        </svg>
        <div class="k-dial-mid" aria-hidden="true">
          <b>{durText(dur)}</b>
          <span>{vsNorm}</span>
        </div>
        <span
          class="k-sr"
          role="slider"
          tabIndex={0}
          aria-label="Лёг"
          aria-valuetext={hhmm(bed)}
          onKeyDown={key("b")}
        />
        <span
          class="k-sr"
          role="slider"
          tabIndex={0}
          aria-label="Встал"
          aria-valuetext={hhmm(wake)}
          onKeyDown={key("w")}
        />
      </div>
      <div class="k-hr" aria-hidden="true" />
      <div class="k-ask2">
        <div>Как выспался?</div>
        <div role="group" aria-label="Качество сна" class="k-under">
          {QUALITY.map(([, t], i) => (
            <button
              key={t}
              aria-pressed={q === i}
              onClick={() => {
                haptic.selection();
                setQ(q === i ? -1 : i);
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <button class="k-dsave" disabled={dur < 30} onClick={() => void save()}>
        Сохранить
      </button>
    </Sheet>
  );
}
