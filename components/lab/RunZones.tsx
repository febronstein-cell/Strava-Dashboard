"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { checkValues, zonesFor, type RunZoneSet, type ThresholdValues } from "@/lib/run-zones";
import { runZonesConfig as cfg, type PaceRange, type Range, type RunZone } from "@/lib/run-zones.config";
import { useBoxWidth } from "@/lib/use-box-width";
import { usePlanSession } from "@/lib/use-plan-session";
import { LockedHint } from "../EditLock";
import { ErrorNote } from "../ErrorNote";
import { Panel } from "./LabBits";

/** Texts of the ranges, in the chosen language. */
function useRanges() {
  const { t, fmt, lang } = useI18n();
  return {
    /** "05/01" in Portuguese, "Jan 05" in English */
    day: (iso: string) => fmt.dateLabel(`${iso}T00:00:00`, lang === "pt" ? { day: "2-digit", month: "2-digit" } : { day: "2-digit", month: "short" }),
    hr: (r: Range | null) =>
      !r ? "-" : r.from === null ? t("up to {x} bpm", { x: r.to! }) : r.to === null ? `${r.from}+ bpm` : `${r.from}-${r.to} bpm`,
    pace: (r: PaceRange) =>
      r.slow === null
        ? t("slower than {x}/km", { x: fmt.clock(r.fast!) })
        : r.fast === null
          ? t("{x}/km or faster", { x: fmt.clock(r.slow) })
          : t("{a} to {b}/km", { a: fmt.clock(r.slow), b: fmt.clock(r.fast) }),
    /** targets read from the fast end to the slow end */
    target: (r: PaceRange) => t("{a} to {b}/km", { a: fmt.clock(r.fast!), b: fmt.clock(r.slow!) }),
  };
}

export function RunZonesBadge({ set, todayKey }: { set: RunZoneSet; todayKey: string }) {
  const { t } = useI18n();
  const { day } = useRanges();
  const text =
    set.status === "confirmed"
      ? t("Confirmed on {date}", { date: day(set.decidedOn!) })
      : set.status === "reverted"
        ? t("Reverted, not in use")
        : todayKey <= cfg.test.validation.date
          ? t("Provisional until {date}", { date: day(cfg.test.validation.date) })
          : t("Validation pending");
  const color = set.status === "confirmed" ? "var(--brand)" : set.status === "reverted" ? "var(--muted)" : "#ffb020";
  return (
    <span className="label inline-block rounded-full border px-2.5 py-1 text-[0.6rem]" style={{ color, borderColor: color }}>
      {text}
    </span>
  );
}

function ZoneRows({ zones, use = true }: { zones: RunZone[]; use?: boolean }) {
  const { t } = useI18n();
  const r = useRanges();
  return (
    <ul className="divide-y divide-line/60">
      {zones.map((z) => (
        <li key={z.name} className="grid grid-cols-[0.75rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[0.75rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
          <span aria-hidden className="size-3 self-center rounded-full" style={{ background: z.color }} />
          <span className="min-w-0">
            <span className="block text-sm">{t(z.name)}</span>
            {use && <span className="block text-xs text-muted">{t(z.use)}</span>}
          </span>
          <span className="num col-start-2 text-lg sm:col-start-auto">{r.hr(z.hr)}</span>
          <span className="num col-start-2 text-lg text-muted sm:col-start-auto">{r.pace(z.pace)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Everything of the last lactate test on My Machine: thresholds, zones, targets, chart and the decision. */
export function RunZonesSection({ set, todayKey }: { set: RunZoneSet; todayKey: string }) {
  const { t } = useI18n();
  const r = useRanges();
  const badge = <RunZonesBadge set={set} todayKey={todayKey} />;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Thresholds set={set} badge={badge} />
        <Panel title={t("Run zones")} subtitle={t("For runs from {date} on. Older runs, bike and swim keep the previous zones.", { date: r.day(cfg.appliesFrom) })} aside={badge}>
          <ZoneRows zones={set.zones} />
          <p className="mt-4 text-sm text-muted">{t(cfg.note)}</p>
        </Panel>
      </div>
      <RunTargetsPanel set={set} todayKey={todayKey} />
      <LactateChart set={set} />
      <Decision key={set.status} set={set} />
    </div>
  );
}

function Thresholds({ set, badge }: { set: RunZoneSet; badge: React.ReactNode }) {
  const { t, fmt } = useI18n();
  const { lt1, lt2 } = cfg.thresholds;
  const v = set.values;
  const open = set.status === "provisional";
  const adjusted = (hr: number, pace: number, x: { hr: number; pace: number }) => hr !== x.hr || pace !== x.pace;
  const cards = [
    {
      id: "LT1",
      hr: v.lt1Hr,
      pace: v.lt1Pace,
      lactate: adjusted(v.lt1Hr, v.lt1Pace, lt1) ? null : lt1.lactate,
      state: open ? t("firm") : null,
      before: t("Before (estimate): {hr} bpm, {pace}/km", { hr: cfg.previous.lt1.hr, pace: fmt.clock(cfg.previous.lt1.pace) }),
    },
    {
      id: "LT2",
      hr: v.lt2Hr,
      pace: v.lt2Pace,
      lactate: adjusted(v.lt2Hr, v.lt2Pace, lt2) ? null : lt2.lactate,
      state: open ? t("to be validated, margin {a} to {b}/km", { a: fmt.clock(lt2.margin.slow), b: fmt.clock(lt2.margin.fast) }) : null,
      before: t("Before: LTHR {hr} bpm, LT2 {pace}/km", { hr: cfg.previous.lthr, pace: fmt.clock(cfg.previous.lt2Pace) }),
    },
  ];
  return (
    <Panel title={t("Run thresholds")} subtitle={t(cfg.test.source)} aside={badge}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {cards.map((c) => (
          <div key={c.id} className="rounded-xl border border-line p-3.5">
            <p className="label">{c.id}</p>
            <p className="num mt-1 text-3xl">
              {c.hr} <span className="text-lg text-muted">bpm</span>
            </p>
            <p className="num text-3xl">
              {fmt.clock(c.pace)} <span className="text-lg text-muted">/km</span>
            </p>
            {c.lactate !== null && <p className="mt-1 text-sm text-muted">{fmt.num(c.lactate, 1)} mmol/L</p>}
            {c.state && <p className="mt-1 text-sm">{c.state}</p>}
            <p className="mt-2 border-t border-line/60 pt-2 text-sm text-muted">{c.before}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-muted">
        {t(cfg.test.source)}, {fmt.dateLabel(`${cfg.test.date}T00:00:00`, { day: "2-digit", month: "short", year: "numeric" })}.{" "}
        {open && t("Validation on {date}: {session}.", { date: fmt.dateLabel(`${cfg.test.validation.date}T00:00:00`, { day: "2-digit", month: "short", year: "numeric" }), session: t(cfg.test.validation.session) })}
      </p>
      <p className="mt-2 text-sm text-muted">
        {set.loadFrom
          ? t("Training load uses these values for runs from {date} on. Earlier runs keep LTHR {hr} and {pace}/km.", { date: fmt.dateLabel(`${set.loadFrom}T00:00:00`), hr: cfg.load.lthr, pace: fmt.clock(cfg.load.pace) })
          : t("Training load still uses LTHR {hr} and {pace}/km.", { hr: cfg.load.lthr, pace: fmt.clock(cfg.load.pace) })}
      </p>
    </Panel>
  );
}

/** Target per workout. Also shown in the Planner, for reference only: it never changes what is written there. */
export function RunTargetsPanel({ set, todayKey, fold = false }: { set: RunZoneSet; todayKey: string; fold?: boolean }) {
  const { t, fmt } = useI18n();
  const r = useRanges();
  return (
    <Panel title={t("Run targets by workout")} fold={fold} aside={fold ? undefined : <RunZonesBadge set={set} todayKey={todayKey} />}>
      {fold && <RunZonesBadge set={set} todayKey={todayKey} />}
      <ul className="divide-y divide-line/60">
        {set.targets.map((x) => (
          <li key={x.name} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.6fr)] sm:items-baseline">
            <span className="text-sm">{t(x.name)}</span>
            <span className="num text-xl">{r.target(x.pace)}</span>
            <span className="text-sm text-muted">
              {[
                x.hr ? r.hr(x.hr) : null,
                x.byPace ? t("guided by pace") : null,
                x.lactateMax ? t("lactate up to {x}", { x: fmt.num(x.lactateMax, 1) }) : null,
                x.blocks ? t("strong blocks {pace}, {hr}", { pace: r.target(x.blocks.pace), hr: r.hr(x.blocks.hr) }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        ))}
      </ul>
      {fold && <p className="mt-3 text-sm text-muted">{t(cfg.note)}</p>}
    </Panel>
  );
}

const X: [number, number] = [11.7, 17.3];
const M = { l: 34, r: 12 };
const PANELS = [
  { key: "lactate" as const, label: "Lactate (mmol/L)", top: 40, bottom: 170, domain: [0, 5] as const, ticks: [0, 1, 2, 3, 4, 5], color: "var(--run)", digits: 1 },
  { key: "hr" as const, label: "Heart rate (bpm)", top: 212, bottom: 342, domain: [135, 195] as const, ticks: [140, 160, 180], color: "var(--swim)", digits: 0 },
];

/** Lactate and heart rate at each speed: two charts on the same speed axis, crossed by LT1 and the range of LT2. */
function LactateChart({ set }: { set: RunZoneSet }) {
  const { t, fmt } = useI18n();
  const [ref, W] = useBoxWidth(600);
  const px = (kmh: number) => M.l + ((kmh - X[0]) / (X[1] - X[0])) * (W - M.l - M.r);
  const speed = (pace: number) => 3600 / pace;
  const { slow, fast } = cfg.thresholds.lt2.margin;
  const lt1 = px(speed(set.values.lt1Pace));
  const lt2 = px(speed(set.values.lt2Pace));
  const showMargin = set.status !== "confirmed";
  const end = PANELS[1].bottom;
  return (
    <Panel title={t("Lactate and heart rate by speed")} subtitle={t(cfg.test.source)}>
      <svg ref={ref} viewBox={`0 0 ${W} 376`} className="w-full" role="img" aria-label={t("Lactate and heart rate by speed")}>
        {showMargin && <rect x={px(speed(slow))} y={24} width={px(speed(fast)) - px(speed(slow))} height={end - 24} fill="#ffb020" opacity={0.14} />}
        {[
          { x: lt1, name: "LT1", color: "var(--brand)" },
          { x: lt2, name: "LT2", color: "#ffb020" },
        ].map((l) => (
          <g key={l.name}>
            <line x1={l.x} x2={l.x} y1={24} y2={end} stroke={l.color} strokeWidth={1.5} strokeDasharray="5 4" />
            <text x={l.x} y={16} textAnchor="middle" fontSize={12} fontWeight={700} fill={l.color}>
              {l.name}
            </text>
          </g>
        ))}
        {PANELS.map((p) => {
          const py = (v: number) => p.bottom - ((v - p.domain[0]) / (p.domain[1] - p.domain[0])) * (p.bottom - p.top);
          return (
            <g key={p.key}>
              <text x={M.l} y={p.top - 8} fontSize={12} fill="var(--muted)">
                {t(p.label)}
              </text>
              {p.ticks.map((v) => (
                <g key={v}>
                  <line x1={M.l} x2={W - M.r} y1={py(v)} y2={py(v)} stroke="var(--line)" strokeWidth={1} />
                  <text x={M.l - 6} y={py(v) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                    {v}
                  </text>
                </g>
              ))}
              <polyline points={cfg.test.steps.map((s) => `${px(s.kmh)},${py(s[p.key])}`).join(" ")} fill="none" stroke={p.color} strokeWidth={2.2} strokeLinejoin="round" />
              {cfg.test.steps.map((s) => (
                <g key={s.kmh}>
                  <circle cx={px(s.kmh)} cy={py(s[p.key])} r={4} fill={p.color} />
                  <text x={px(s.kmh)} y={py(s[p.key]) - 9} textAnchor="middle" fontSize={11} fill="var(--fg)" stroke="var(--bg)" strokeWidth={3} paintOrder="stroke">
                    {fmt.num(s[p.key], p.digits)}
                  </text>
                </g>
              ))}
            </g>
          );
        })}
        {[12, 13, 14, 15, 16, 17].map((v) => (
          <text key={v} x={px(v)} y={end + 18} textAnchor="middle" fontSize={11} fill="var(--muted)">
            {v}
          </text>
        ))}
        <text x={W - M.r} y={end + 33} textAnchor="end" fontSize={11} fill="var(--muted)">
          km/h
        </text>
      </svg>
      {showMargin && (
        <p className="label mt-2 flex items-center gap-2 normal-case">
          <span aria-hidden className="inline-block h-3 w-4 rounded-sm" style={{ background: "#ffb020", opacity: 0.35 }} />
          {t("LT2 margin: {a} to {b}/km", { a: fmt.clock(slow), b: fmt.clock(fast) })}
        </p>
      )}
      <details className="mt-3">
        <summary className="label cursor-pointer py-2 hover:text-fg">{t("Test data")}</summary>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="label border-b border-line">
              {["km/h", t("Lactate"), t("HR"), "Borg"].map((h) => (
                <th key={h} className="py-2 pr-2 font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cfg.test.steps.map((s) => (
              <tr key={s.kmh} className="num border-b border-line/60 text-lg last:border-0">
                <td className="py-1.5 pr-2">{fmt.num(s.kmh, 1)}</td>
                <td className="py-1.5 pr-2">{fmt.num(s.lactate, 1)}</td>
                <td className="py-1.5 pr-2">{s.hr}</td>
                <td className="py-1.5 pr-2">{s.borg ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Panel>
  );
}

const parsePace = (s: string) => {
  const m = s.trim().match(/^(\d):([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
const INPUT = "w-full rounded-xl border border-line bg-elev px-3 py-2.5 text-base text-fg";

/** Confirm (with the final LT1 and LT2) or revert. The server checks the password again. */
function Decision({ set }: { set: RunZoneSet }) {
  const { t, fmt } = useI18n();
  const router = useRouter();
  const session = usePlanSession();
  const [mode, setMode] = useState<"confirm" | "revert" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ lt1Hr: String(set.values.lt1Hr), lt1Pace: fmt.clock(set.values.lt1Pace), lt2Hr: String(set.values.lt2Hr), lt2Pace: fmt.clock(set.values.lt2Pace) });

  const values: ThresholdValues = { lt1Hr: form.lt1Hr.trim() ? Number(form.lt1Hr) : NaN, lt1Pace: parsePace(form.lt1Pace), lt2Hr: form.lt2Hr.trim() ? Number(form.lt2Hr) : NaN, lt2Pace: parsePace(form.lt2Pace) };
  const wrong = checkValues(values);

  const send = async (body: object) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/run-zones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setErr(j.error ?? String(res.status));
      else {
        setMode(null);
        router.refresh();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };

  const field = (k: keyof typeof form, label: string, pace = false) => (
    <label className="block min-w-0">
      <span className="label mb-1 block">{label}</span>
      <input value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} inputMode={pace ? "text" : "numeric"} className={INPUT} />
    </label>
  );
  const outline = "label rounded-full border px-5 py-3 transition-colors disabled:opacity-50";

  return (
    <Panel title={t("Validation")} subtitle={t("Confirm after the validation session, or go back to the previous zones. Nothing is deleted.")}>
      {!session.unlocked ? (
        <LockedHint what={t("Enter the password to confirm or revert")} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {set.status !== "confirmed" && (
              <button type="button" onClick={() => setMode(mode === "confirm" ? null : "confirm")} aria-expanded={mode === "confirm"} className={`${outline} border-brand text-brand`}>
                {t("Confirm")}
              </button>
            )}
            {set.status !== "reverted" && (
              <button type="button" onClick={() => setMode(mode === "revert" ? null : "revert")} aria-expanded={mode === "revert"} className={`${outline} border-line hover:text-fg`}>
                {t("Revert")}
              </button>
            )}
          </div>

          {mode === "confirm" && (
            <div className="fade-up space-y-4 rounded-xl border border-line p-3.5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {field("lt1Hr", t("LT1 (bpm)"))}
                {field("lt1Pace", t("LT1 (m:ss/km)"), true)}
                {field("lt2Hr", t("LT2 (bpm)"))}
                {field("lt2Pace", t("LT2 (m:ss/km)"), true)}
              </div>
              {wrong ? (
                <p className="text-sm" style={{ color: "var(--goal)" }}>
                  {t(wrong)}
                </p>
              ) : (
                <>
                  <p className="label">{t("The zones will be")}</p>
                  <ZoneRows zones={zonesFor(values)} use={false} />
                  <p className="text-sm text-muted">
                    {t("Targets move with them. Training load uses LT2 ({hr} bpm, {pace}/km) for runs from today on; earlier runs do not change.", { hr: values.lt2Hr, pace: fmt.clock(values.lt2Pace) })}
                  </p>
                </>
              )}
              <button type="button" disabled={busy || !!wrong} onClick={() => void send({ action: "confirm", values })} className={`${outline} border-brand bg-brand text-bg`}>
                {busy ? t("Saving…") : t("Save the confirmation")}
              </button>
            </div>
          )}

          {mode === "revert" && (
            <div className="fade-up space-y-4 rounded-xl border border-line p-3.5">
              <p className="text-sm">{t("Every run goes back to the previous zones and the load to LTHR {hr}. The test stays saved and you can confirm it later.", { hr: cfg.load.lthr })}</p>
              <button type="button" disabled={busy} onClick={() => void send({ action: "revert" })} className={`${outline} border-fg`}>
                {busy ? t("Saving…") : t("Yes, revert")}
              </button>
            </div>
          )}
          <ErrorNote error={err} />
        </div>
      )}
    </Panel>
  );
}
