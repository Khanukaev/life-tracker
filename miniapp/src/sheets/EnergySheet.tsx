/** Energy for the day (design-v2 EnergyLines3 and the EnergyShadcn* states): what to do now,
 * the forecast as a shadcn-style gradient area coloured by zone, a finger scrub in 5-minute
 * steps, «i» with a short explanation and «Как ты себя чувствуешь?».
 *
 * The chart is drawn at its real pixel width (no SVG scaling), and the scrub only moves one
 * line, one dot and the tooltip. */

import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { Sheet } from "../components/ui";
import { MOON } from "../components/icons";
import { sendFeel } from "../lib/actions";
import { hhmm } from "../lib/format";
import { haptic } from "../lib/haptic";
import { canEdit } from "../lib/net";
import { closeSheetNow, openSheet, push } from "../lib/router";
import { resource } from "../lib/store";
import type { DayTask, DayView, NowView } from "../lib/types";

const DAY0 = 300; // the curve starts at 05:00, one point every 5 minutes
const H = 180;
const TOP = 8;
const BOTTOM = 174;
const COLOR: Record<string, string> = {
  focus: "#a082ff",
  steady: "#64a0ff",
  recharge: "#7c7c8a",
  sleep: "#7c7c8a",
};
const ZONE: Record<string, string> = {
  focus: "Пик",
  steady: "Нейтрально",
  recharge: "Восстановление",
  sleep: "Сон",
};
const FEEL: ["low" | "ok" | "high", string][] = [
  ["low", "Плохо"],
  ["ok", "Нормально"],
  ["high", "Хорошо"],
];

const yOf = (v: number) =>
  BOTTOM - (Math.max(0, Math.min(100, v)) / 100) * (BOTTOM - TOP);

interface Pt {
  t: number; // minute of the logical day
  v: number;
  x: number;
  y: number;
  zone: string;
}

/** Points of the waking part of the curve, every `step` × 5 minutes. */
function samples(
  curve: (number | null)[],
  zoneAt: (m: number) => string,
  W: number,
  step = 6,
): Pt[] {
  const i0 = curve.findIndex((v) => v != null);
  if (i0 < 0) return [];
  let i1 = curve.length - 1;
  while (i1 > i0 && curve[i1] == null) i1--;
  const t0 = DAY0 + i0 * 5;
  const t1 = DAY0 + i1 * 5;
  const out: Pt[] = [];
  const add = (i: number) => {
    const t = DAY0 + i * 5;
    const v = curve[i] ?? 0;
    out.push({
      t,
      v,
      x: ((t - t0) / Math.max(1, t1 - t0)) * W,
      y: yOf(v),
      zone: zoneAt(t),
    });
  };
  for (let i = i0; i < i1; i += step) add(i);
  add(i1);
  return out;
}

/** Smooth line through the points (Catmull-Rom as cubic Béziers). */
function smooth(P: Pt[]): string {
  if (!P.length) return "";
  let d = `M${P[0]!.x.toFixed(1)},${P[0]!.y.toFixed(1)}`;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[i - 1] ?? P[i]!;
    const p1 = P[i]!;
    const p2 = P[i + 1]!;
    const p3 = P[i + 2] ?? p2;
    d += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/** A task worth doing in the peak: needs a fresh head, then important, then any open one. */
function bestTask(tasks: DayTask[] | undefined): DayTask | undefined {
  const open = (tasks ?? []).filter((t) => !t.done);
  return open.find((t) => t.fresh) ?? open.find((t) => t.important) ?? open[0];
}

function Tip({
  x,
  y,
  W,
  title,
  zone,
  value,
  live,
}: {
  x: number;
  y: number;
  W: number;
  title: string;
  zone: string;
  value: string;
  live?: boolean;
}) {
  const left = x + 10 + 120 <= W ? x + 10 : Math.max(0, x - 10 - 120);
  return (
    <div
      class={`k-etip${live ? " live" : ""}`}
      style={{
        transform: `translate3d(${left.toFixed(1)}px, ${y < 100 ? 118 : 14}px, 0)`,
      }}
      role={live ? "status" : undefined}
    >
      <div>{title}</div>
      <div>
        <i style={{ background: COLOR[zone] }} />
        <span>{ZONE[zone]}</span>
        <b class="k-mono">{value}</b>
      </div>
    </div>
  );
}

export function EnergySheet() {
  const nv = resource<NowView>("/views/now").value.data;
  const day = resource<DayView>("/views/day").value.data;
  const [W, setW] = useState(0);
  const [info, setInfo] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [before, setBefore] = useState<{
    curve: (number | null)[];
    at: string;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!nv]);

  const zoneAt = (m: number) =>
    nv?.windows.find((w) => w.start <= m && m < w.end)?.zone ?? "recharge";
  const P = nv && W ? samples(nv.curve, zoneAt, W) : [];
  // The line is drawn through 30-minute points; the finger reads every 5 minutes.
  const F = nv && W ? samples(nv.curve, zoneAt, W, 1) : [];
  const t0 = P[0]?.t ?? 0;
  const t1 = P[P.length - 1]?.t ?? 1;
  const xOf = (m: number) => ((m - t0) / Math.max(1, t1 - t0)) * W;
  const approx = !!nv && !nv.sleep_logged;
  const nowIn = !!nv && nv.idx != null && nv.now_min >= t0 && nv.now_min <= t1;
  const nowX = nv ? xOf(nv.now_min) : 0;
  const nowY = nv?.idx != null ? yOf(nv.idx) : 0;
  const line = smooth(P);
  const oldLine =
    before && nv && W ? smooth(samples(before.curve, zoneAt, W)) : "";
  const feel = picked ?? -1; // nothing underlined until marked in this drawer

  // ---- what to do now ----
  let title = "";
  let sub: preact.ComponentChildren = "";
  if (nv) {
    const until = nv.window ? hhmm(nv.window.end) : null;
    const next = nv.next_focus ? hhmm(nv.next_focus.start) : null;
    if (approx) {
      title = "Прогноз примерный";
      sub = "Сон ещё не отмечен — без него считаем по прошлым ночам";
    } else if (nv.zone === "focus") {
      title = until ? `Пик энергии до ${until}` : "Сейчас пик энергии";
      const task = bestTask(day?.tasks);
      sub = task ? (
        <>
          Сейчас лучше:{" "}
          <button
            class="k-btnreset k-elink"
            onClick={() => {
              closeSheetNow();
              push("task", { id: task.id });
            }}
          >
            {task.title}
          </button>
        </>
      ) : (
        "Лучшее время для сложного"
      );
    } else if (nv.zone === "steady") {
      title = "Сейчас нейтрально";
      sub = next
        ? `Следующий пик примерно в ${next}. Пока подойдут обычные дела`
        : "Подойдут обычные дела";
    } else if (nv.zone === "recharge") {
      title = "Время восстановления";
      sub = next
        ? `Следующий пик примерно в ${next}. До него лучше отдохнуть`
        : "Сложное лучше оставить на завтра — отдохни";
    } else {
      title = "Сейчас время сна";
      sub = "Энергия появится после подъёма";
    }
  }

  const pick = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    let k = 0;
    for (let i = 1; i < F.length; i++)
      if (Math.abs(F[i]!.x - x) < Math.abs(F[k]!.x - x)) k = i;
    if (k !== scrub) {
      if (scrub != null) haptic.selection();
      setScrub(k);
    }
  };
  const stop = () => setScrub(null);

  const choose = async (i: number) => {
    if (!nv || i === feel || !canEdit()) return;
    const prev = { curve: nv.curve, at: hhmm(nv.now_min) };
    setPicked(i);
    if (await sendFeel(FEEL[i]![0])) setBefore(prev);
    else setPicked(null);
  };

  const sp = scrub != null ? F[scrub] : undefined;
  const stops = P.map((p) => (
    <stop key={p.t} offset={(p.x / W).toFixed(4)} stop-color={COLOR[p.zone]} />
  ));

  return (
    <Sheet label="Энергия" cls="k-drawer k-dr-energy">
      <div
        class={`k-einfo-ov${info ? " on" : ""}`}
        aria-hidden="true"
        onClick={() => setInfo(false)}
      />
      <div class="k-ehead">
        <div class="k-dhead">
          <h2>{title || " "}</h2>
          <p>{sub}</p>
        </div>
        <button
          class="k-btnreset k-einfo-btn"
          aria-label="Как работает эта шторка"
          aria-expanded={info}
          onClick={() => setInfo(!info)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 16v-4M12 8h.01" />
          </svg>
        </button>
        <div
          class={`k-einfo${info ? " on" : ""}`}
          role="note"
          aria-hidden={!info}
        >
          <i aria-hidden="true" />
          <b>Как это работает</b>
          <span>
            Это прогноз энергии на каждый час, из 100. Считаем по сну этой и
            прошлых ночей.
          </span>
          <span>
            <span style={{ color: COLOR.focus }}>Пик</span> — максимальная
            продуктивность.
            <br />
            <span style={{ color: COLOR.steady }}>Нейтрально</span> — для
            обычных дел.
            <br />
            <span style={{ color: "#c7c7cc" }}>Восстановление</span> — для
            отдыха.
          </span>
          <span>Отметка самочувствия поправит прогноз на остаток дня.</span>
        </div>
      </div>
      {approx && nv?.today && (
        <button
          class="k-dsave sq"
          onClick={() => {
            if (!canEdit()) return;
            openSheet("sleep", { date: nv.today });
          }}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            style={{
              width: 16,
              height: 16,
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 2,
              strokeLinecap: "round",
              strokeLinejoin: "round",
            }}
          >
            <path d={MOON} />
          </svg>
          Отметить сон
        </button>
      )}
      <div class="k-echart">
        <div class="k-eaxis k-mono" aria-hidden="true">
          {[25, 50, 75, 100].map((v) => (
            <span key={v} style={{ top: `${yOf(v) - 8}px` }}>
              {v}
            </span>
          ))}
        </div>
        <div
          ref={box}
          class="k-eplot"
          data-own-drag
          onPointerDown={(e) => {
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => scrub != null && pick(e)}
          onPointerUp={stop}
          onPointerCancel={stop}
        >
          {W > 0 && P.length > 1 && (
            <svg
              width={W}
              height={H}
              role="img"
              aria-label={`Энергия по часам${approx ? " (примерно)" : ""}${nowIn ? `: сейчас ${approx ? "≈" : ""}${nv!.idx}, ${ZONE[nv!.zone]?.toLowerCase() ?? ""}` : ""}`}
            >
              <defs>
                <linearGradient
                  id="k-ez"
                  x1="0"
                  x2={W}
                  y1="0"
                  y2="0"
                  gradientUnits="userSpaceOnUse"
                >
                  {stops}
                </linearGradient>
                <linearGradient id="k-ev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stop-color="#fff" stop-opacity="0.8" />
                  <stop offset="95%" stop-color="#fff" stop-opacity="0.1" />
                </linearGradient>
                <mask
                  id="k-em"
                  maskUnits="userSpaceOnUse"
                  x="0"
                  y="0"
                  width={W}
                  height={H}
                >
                  <rect
                    x="0"
                    y={TOP}
                    width={W}
                    height={BOTTOM - TOP}
                    fill="url(#k-ev)"
                  />
                </mask>
              </defs>
              {[25, 50, 75, 100].map((v) => (
                <line
                  key={v}
                  x1="0"
                  x2={W}
                  y1={yOf(v)}
                  y2={yOf(v)}
                  stroke="#1f1f1f"
                />
              ))}
              <path
                d={`${line} L${W},${BOTTOM} L0,${BOTTOM} Z`}
                fill="url(#k-ez)"
                fill-opacity={approx ? 0.22 : 0.4}
                mask="url(#k-em)"
              />
              {oldLine && (
                <path
                  d={oldLine}
                  fill="none"
                  stroke="#6b6b6b"
                  stroke-width="1.5"
                  stroke-dasharray="3 4"
                />
              )}
              <path
                d={line}
                fill="none"
                stroke="url(#k-ez)"
                stroke-width="2"
                stroke-dasharray={approx ? "5 4" : undefined}
              />
              {nowIn && !sp && (
                <>
                  <line
                    x1={nowX}
                    x2={nowX}
                    y1={TOP}
                    y2={BOTTOM}
                    stroke="#3d3d3d"
                  />
                  <circle
                    cx={nowX}
                    cy={nowY}
                    r="4.5"
                    fill={COLOR[nv!.zone] ?? COLOR.steady}
                    stroke="#000"
                    stroke-width="2"
                  />
                </>
              )}
            </svg>
          )}
          {sp && (
            <>
              <i
                class="k-escrub"
                style={{ transform: `translate3d(${sp.x.toFixed(1)}px, 0, 0)` }}
              />
              <i
                class="k-edot"
                style={{
                  transform: `translate3d(${sp.x.toFixed(1)}px, ${sp.y.toFixed(1)}px, 0)`,
                  background: COLOR[sp.zone],
                }}
              />
              <Tip
                x={sp.x}
                y={sp.y}
                W={W}
                title={hhmm(sp.t)}
                zone={sp.zone}
                value={`${approx ? "≈" : ""}${sp.v}`}
                live
              />
            </>
          )}
          {!nv && (
            <div
              class="k-sk"
              style={{ height: H }}
              aria-label="Загружаю прогноз"
              role="status"
            />
          )}
        </div>
        <div class="k-exlab k-mono" aria-hidden="true">
          {P.length > 1 &&
            [0, 0.25, 0.5, 0.75, 1].map((f, i) => {
              const m = Math.round((t0 + (t1 - t0) * f) / 30) * 30;
              return (
                <span
                  key={i}
                  style={{
                    left: `${f * 100}%`,
                    transform: `translateX(${i === 0 ? "0" : i === 4 ? "-100%" : "-50%"})`,
                  }}
                >
                  {hhmm(i === 0 ? t0 : i === 4 ? t1 : m)}
                </span>
              );
            })}
        </div>
      </div>
      <div class="k-elegend">
        {(["focus", "steady", "recharge"] as const).map((z) => (
          <span key={z}>
            <i style={{ background: COLOR[z] }} />
            {ZONE[z]}
          </span>
        ))}
      </div>
      <div class="k-hr" aria-hidden="true" />
      <div class="k-ask2">
        <div>Как ты себя чувствуешь?</div>
        <div role="group" aria-label="Самочувствие" class="k-under">
          {FEEL.map(([, t], i) => (
            <button
              key={t}
              aria-pressed={feel === i}
              onClick={() => void choose(i)}
            >
              {t}
            </button>
          ))}
        </div>
        {before && (
          <p role="status" class="k-emarked">
            <svg viewBox="0 0 20 4" aria-hidden="true">
              <path
                d="M0 2h20"
                stroke="#6b6b6b"
                stroke-width="1.5"
                stroke-dasharray="3 4"
              />
            </svg>
            Отмечено в {before.at}. Пунктир — прогноз до отметки
          </p>
        )}
      </div>
    </Sheet>
  );
}
