"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { usePlanSession } from "@/lib/use-plan-session";
import { useSeason } from "@/lib/season-context";
import { weeklyHours } from "@/lib/lab/builds";
import { HAS_DISTANCE, PLAN_SPORTS, SPORT_LABEL, dayFilled, emptyDays, isComplete, planHash, totals } from "@/lib/lab/plan";
import { mondayOf } from "@/lib/lab/progress";
import { buildSeason, defaultPriority, type SeasonPhase, type SeasonRace, type SeasonWeek } from "@/lib/lab/season";
import type { LabData, PlanDay, PlanSport } from "@/lib/lab/types";
import type { Activity } from "@/lib/strava/types";
import { phaseOfWeek, triFormat, type PhaseFocus } from "@/lib/season-plan";
import { LockedHint } from "../EditLock";
import { DayEditor, DayStrip, type SlotPatch } from "./DayEditor";
import { ErrorNote } from "../ErrorNote";
import type { RunZoneSet } from "@/lib/run-zones";
import { RunTargetsPanel } from "./RunZones";
import { WeekNav, type WeekRow } from "./WeekNav";
import { WeekReview } from "./WeekReview";
import { matchWeek } from "@/lib/compliance";
import { reviewWeek } from "@/lib/session-status";
import { OPEN_WEEK_KEY, activeVersion, intensityToEasy, recordDays, type LinkedEvent, type PlanVersion } from "@/lib/lab/versions";
import { ChangeFromABlock, VersionBar, eventLine, type VersionAction } from "./PlanVersions";

const PHASE_COLOR: Record<SeasonPhase, string> = {
  base: "var(--swim)",
  build: "var(--ride)",
  peak: "var(--run)",
  taper: "#b06bff",
  race: "var(--goal)",
  recovery: "var(--muted)",
};
const SPORT_COLOR: Record<PlanSport, string> = {
  run: "var(--run)",
  ride: "var(--ride)",
  swim: "var(--swim)",
  strength: "var(--goal)",
  other: "var(--muted)",
};
/** The phase a label like "Build week" or "Lighter week" stands for, to compare it with what the season model expects. */
function labelPhase(title: string | undefined): SeasonPhase | "lighter" | null {
  const w = (title ?? "").toLowerCase().split(" ")[0];
  if (w === "speed") return "build";
  if (w === "lighter") return "lighter";
  return (["base", "build", "peak", "taper", "race", "recovery"] as const).find((p) => p === w) ?? null;
}
type Status = "idle" | "saving" | "saved" | "describing" | `error:${string}`;
interface Written {
  title?: string;
  en: string;
  pt: string;
  hash?: string;
}

const FOCUS_LABEL: Record<PhaseFocus, string> = {
  swim: "swim focus",
  bike: "bike focus",
  run: "run focus",
  mixed: "mixed",
  "race-specific": "race-specific",
  taper: "taper",
  recovery: "recovery",
};

const addDays = (key: string, n: number) => new Date(Date.parse(key + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The training planner. One week at a time: a navigator (sidebar on a computer, a strip on a phone) picks the week, and
 * the week has three views: Plan (fill in the days), Review (what was planned against what happened) and Analysis (the
 * written reading of the week and where it sits in the season). Saving needs the password (the cookie).
 */
export function PlanTab({
  activities,
  lab,
  todayKey,
  onPlan,
  runZones,
}: {
  activities: Activity[];
  lab: LabData;
  todayKey: string;
  runZones?: RunZoneSet;
  onPlan: (week: string, entry: { days: PlanDay[]; title?: string; description?: { en: string; pt: string; hash?: string } }) => void;
}) {
  const { t, fmt, lang } = useI18n();

  // ---- the season, from the race calendar and the real recent volume
  const seasonData = useSeason();
  const races = useMemo<SeasonRace[]>(
    () =>
      seasonData.races
        .filter((r) => r.status !== "dnf")
        .map((r) => ({ name: r.name, date: r.date, format: triFormat(r.type), type: r.type, goal: r.goal, priority: r.priority ?? defaultPriority(triFormat(r.type)), cycleStart: r.cycleStart })),
    [seasonData.races],
  );
  const hours = useMemo(() => weeklyHours(activities), [activities]);
  const current = mondayOf(todayKey);
  const recent = useMemo(() => {
    let s = 0;
    for (let i = 1; i <= 6; i++) s += hours.get(addDays(current, -7 * i)) ?? 0;
    return s / 6;
  }, [hours, current]);
  const season = useMemo(() => buildSeason(races, todayKey, recent, 52, seasonData.phases), [races, todayKey, recent, seasonData.phases]);

  // ---- what is already filled in
  const [plan, setPlan] = useState<Record<string, PlanDay[]>>(() => Object.fromEntries(lab.plannedWeeks.filter((w) => w.days).map((w) => [w.weekStart, w.days as PlanDay[]])));
  const [written, setWritten] = useState<Record<string, Written>>(() =>
    Object.fromEntries(lab.plannedWeeks.filter((w) => w.description).map((w) => [w.weekStart, { title: w.title, ...(w.description as { en: string; pt: string; hash?: string }) }])),
  );
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [sel, setSel] = useState(current);

  // ---- Plan A / B / C: loaded once the planner is unlocked (the reasons can hold health details)
  const [versions, setVersions] = useState<Record<string, PlanVersion[]>>({});
  const [events, setEvents] = useState<Record<number, LinkedEvent>>({});
  const [selVer, setSelVer] = useState<Record<string, number>>({});
  const [verBusy, setVerBusy] = useState(false);
  const [verErr, setVerErr] = useState<string | null>(null);
  const versionsRef = useRef(versions);
  const planRef = useRef(plan);
  useEffect(() => {
    versionsRef.current = versions;
    planRef.current = plan;
  });

  // ---- write access: the server unlocks this device for 30 days with a signed httpOnly cookie (the key is never kept here)
  const session = usePlanSession();
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const loadVersions = async () => {
    const r = await fetch("/api/plan/versions", { cache: "no-store" });
    if (!r.ok) return;
    const j = (await r.json()) as { versions: Record<string, PlanVersion[]>; events: LinkedEvent[] };
    setVersions(j.versions ?? {});
    setEvents(Object.fromEntries((j.events ?? []).map((e) => [e.id, e])));
    // "Create Plan C from this event" in the Log opens the planner on that week and its draft
    try {
      const raw = sessionStorage.getItem(OPEN_WEEK_KEY);
      if (raw) {
        sessionStorage.removeItem(OPEN_WEEK_KEY);
        const o = JSON.parse(raw) as { week?: string; versionId?: number };
        if (o.week) setSel(o.week);
        if (o.week && o.versionId) setSelVer((p) => ({ ...p, [o.week as string]: o.versionId as number }));
      }
    } catch {}
  };
  const unlocked = session.unlocked;
  useEffect(() => {
    if (!unlocked) return;
    const id = setTimeout(() => void loadVersions(), 0);
    return () => clearTimeout(id);
  }, [unlocked]);

  /** The plan of record of a week: each day from the version in force that day (the saved days when there are no versions). */
  const recordOf = (week: string): PlanDay[] | undefined => (versions[week]?.length ? recordDays(versions[week], week).days : plan[week]);
  const selOf = (week: string): PlanVersion | null => {
    const vs = versions[week] ?? [];
    return vs.find((v) => v.id === selVer[week]) ?? activeVersion(vs) ?? vs[0] ?? null;
  };
  /** A version changed here: keep the saved days (what the other tabs read) on the plan of record. */
  const putVersions = (week: string, list: PlanVersion[]) => {
    setVersions((p) => ({ ...p, [week]: list }));
    const rec = recordDays(list, week).days;
    setPlan((p) => ({ ...p, [week]: rec }));
    onPlan(week, { days: rec });
  };
  const set = (week: string, s: Status) => setStatus((p) => ({ ...p, [week]: s }));

  const call = async (path: string, body: unknown) => {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
    return json;
  };

  /** Saves the week; when it is complete and its description is out of date, asks for a new one. */
  const persist = async (week: string, days: PlanDay[], versionId?: number) => {
    set(week, "saving");
    try {
      const r = (await call("/api/plan", { weekStart: week, days, versionId })) as { versions?: PlanVersion[] };
      if (r.versions) {
        // new sessions get their ids on the server; days typed while saving are kept and saved next
        const local = versionsRef.current[week] ?? [];
        const merged = r.versions.map((sv) => {
          const lv = local.find((x) => x.id === sv.id);
          return lv && lv.days !== days && (sv.id === versionId || (!versionId && sv.status === "active")) ? { ...sv, days: lv.days } : sv;
        });
        if (!local.length && planRef.current[week] !== days) {
          const a = merged.find((x) => x.status === "active");
          if (a) {
            a.days = planRef.current[week] as PlanDay[];
            clearTimeout(timers.current[week]);
            timers.current[week] = setTimeout(() => void persist(week, a.days, a.id), 600);
          }
        }
        putVersions(week, merged);
      }
      const rec = r.versions ? recordDays(r.versions, week).days : days;
      if (isComplete(rec) && written[week]?.hash !== planHash(rec)) {
        set(week, "describing");
        const d = (await call("/api/plan/describe", { weekStart: week })) as unknown as Written;
        setWritten((p) => ({ ...p, [week]: d }));
        onPlan(week, { days: rec, title: d.title, description: { en: d.en, pt: d.pt, hash: d.hash } });
      }
      set(week, "saved");
    } catch (e) {
      set(week, `error:${e instanceof Error ? e.message : "failed"}`);
    }
  };

  const edit = (week: string, day: number, idx: number | null, patch: SlotPatch) => {
    const v = selOf(week);
    if (v?.status === "superseded") return;
    const apply = (src: PlanDay[]) => src.map((d) => {
      if (d.day !== day) return d;
      if ("rest" in patch) return { ...d, rest: patch.rest };
      if ("add" in patch) return d.slots.length >= 10 ? d : { ...d, slots: [...d.slots, { sport: patch.add, description: "", minutes: null, km: null }] };
      if ("remove" in patch) return { ...d, slots: d.slots.filter((_, i) => i !== idx) };
      return { ...d, slots: d.slots.map((x, i) => (i === idx ? { ...x, ...patch } : x)) };
    });
    if (v) setVersionDays(week, v, apply(v.days));
    else {
      const days = apply(plan[week] ?? emptyDays());
      setPlan((p) => ({ ...p, [week]: days }));
      onPlan(week, { days });
      schedule(week, days);
    }
  };

  const schedule = (week: string, days: PlanDay[], versionId?: number) => {
    if (!session.unlocked) return;
    clearTimeout(timers.current[week]);
    set(week, "idle");
    timers.current[week] = setTimeout(() => void persist(week, days, versionId), 1300);
  };
  const setVersionDays = (week: string, v: PlanVersion, days: PlanDay[]) => {
    putVersions(week, (versions[week] ?? []).map((x) => (x.id === v.id ? { ...x, days } : x)));
    schedule(week, days, v.id);
  };

  /** Create, activate, discard, move, swap: the server answers with the versions of the week. */
  const versionAction = async (week: string, body: VersionAction): Promise<boolean> => {
    setVerBusy(true);
    setVerErr(null);
    try {
      // edits still waiting to be saved go first
      clearTimeout(timers.current[week]);
      const v = selOf(week);
      if (v && v.status !== "superseded" && status[week] === "idle") await call("/api/plan", { weekStart: week, days: v.days, versionId: v.id });
      const before = new Set((versions[week] ?? []).map((x) => x.id));
      const r = (await call("/api/plan/versions", body)) as { versions: PlanVersion[] };
      putVersions(week, r.versions);
      const created = r.versions.find((x) => !before.has(x.id));
      if (created) setSelVer((p) => ({ ...p, [week]: created.id }));
      if (body.action === "activate" || body.action === "discard") setSelVer((p) => ({ ...p, [week]: activeVersion(r.versions)?.id ?? 0 }));
      if (body.action === "create" || body.action === "activate") void loadVersions();
      set(week, "saved");
      // a new plan in force is analysed again (judged against the plan of record, with the change from Plan A)
      const rec = recordDays(r.versions, week).days;
      if (body.action === "activate" && isComplete(rec)) {
        set(week, "describing");
        const d = (await call("/api/plan/describe", { weekStart: week })) as unknown as Written;
        setWritten((p) => ({ ...p, [week]: d }));
        onPlan(week, { days: rec, title: d.title, description: { en: d.en, pt: d.pt, hash: d.hash } });
        set(week, "saved");
      }
      return true;
    } catch (e) {
      setVerErr(e instanceof Error ? e.message : "failed");
      return false;
    } finally {
      setVerBusy(false);
    }
  };

  // ---- the weeks: the last few already gone that have a plan, then the whole year ahead
  const weeks = useMemo<SeasonWeek[]>(() => {
    const past = Object.keys(plan)
      .filter((w) => w < current)
      .sort()
      .slice(-8)
      .map<SeasonWeek>((start) => {
        const p = phaseOfWeek(seasonData.phases, start);
        return { start, phase: "base", kind: "load", target: p ? (p.hoursMin + p.hoursMax) / 2 : 0, race: null, cycle: null, raceWeek: false, focus: [], seasonPhase: p, targetRange: p ? [p.hoursMin, p.hoursMax] : null, aRace: null };
      });
    return [...past, ...season];
  }, [plan, current, season, seasonData.phases]);

  /** A week that is over is marked by what happened; one that is still ahead (or running) only by how much of it is planned. */
  const markOf = (start: string, d: PlanDay[] | undefined): WeekRow["mark"] => {
    if (!d || !d.some(dayFilled)) return "empty";
    if (start < current) {
      const sc = reviewWeek(matchWeek(d, start, activities), {}, start, todayKey).summary.score;
      if (sc != null) return sc >= 80 ? "done" : sc >= 50 ? "mid" : "low";
    }
    return isComplete(d) ? "planned" : "partial";
  };

  const rows = useMemo<WeekRow[]>(() => {
    let lastBanner = "";
    return weeks.map((w) => {
      const d = recordOf(w.start);
      const act = activeVersion(versions[w.start] ?? []);
      const tot = d ? totals(d).hours : 0;
      const lp = labelPhase(written[w.start]?.title);
      const color = lp && lp !== "lighter" ? PHASE_COLOR[lp] : lp === "lighter" ? "var(--muted)" : PHASE_COLOR[w.phase];
      const banner = w.race && w.race.name !== lastBanner ? t("Building towards {race}", { race: w.race.name }) : undefined;
      if (w.race) lastBanner = w.race.name;
      return {
        start: w.start,
        color,
        label: act?.weekLabel || (written[w.start]?.title ? t(written[w.start].title as string) : w.seasonPhase ? w.seasonPhase.name : `${t(w.phase)}${w.kind === "deload" ? ` · ${t("lighter week")}` : ""}`),
        version: act && act.label !== "A" ? act.label : undefined,
        plannedH: tot,
        targetH: act?.targetHours ?? (w.target > 0 ? w.target : null),
        mark: markOf(w.start, d),
        state: w.start < current ? "past" : w.start === current ? "current" : "future",
        banner,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weeks, plan, written, current, t, activities, todayKey, versions]);

  const canEdit = session.unlocked;
  const w = weeks.find((x) => x.start === sel) ?? weeks[0];

  if (session.state === "checking") return null;
  if (!canEdit)
    return (
      <div className="space-y-4">
        <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-muted">{t("Locked. Enter the edit key to open the planner.")}</p>
        <LockedHint what={t("Enter the password to open the planner")} />
      </div>
    );

  return (
    <div className="lab-enter space-y-5">
      {/* one slim line: the races and the recent volume */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        {races
          .filter((r) => r.date >= current)
          .map((r) => (
            <span key={r.date} className="flex items-center gap-2">
              <span className="num text-xl" style={{ color: "var(--goal)" }}>{r.priority}</span>
              <span>{r.name}</span>
              <span className="label">{fmt.dateLabel(`${r.date}T00:00:00`, { day: "2-digit", month: "short", year: "numeric" })}</span>
            </span>
          ))}
        <span className="label ml-auto">{t("Recent real volume: {h} h per week (last 6 weeks)", { h: fmt.num(recent, 1) })}</span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-6">
        <WeekNav rows={rows} sel={w.start} onSel={setSel} />
        <WeekPanel
          key={w.start}
          w={w}
          days={recordOf(w.start) ?? emptyDays()}
          editDays={selOf(w.start)?.days ?? plan[w.start] ?? emptyDays()}
          version={selOf(w.start)}
          versionBar={
            versions[w.start]?.length ? (
              <VersionBar
                weekStart={w.start}
                todayKey={todayKey}
                versions={versions[w.start]}
                selId={selOf(w.start)?.id ?? null}
                onSel={(id) => setSelVer((p) => ({ ...p, [w.start]: id }))}
                events={events}
                editable={canEdit}
                busy={verBusy}
                error={verErr}
                onAction={(body) => versionAction(w.start, body)}
                onSuggest={(fromDay, minutes) => {
                  const v = selOf(w.start);
                  if (!v || v.status !== "draft") return 0;
                  const r = intensityToEasy(v.days, fromDay, minutes);
                  if (r.changed) setVersionDays(w.start, v, r.days);
                  return r.changed;
                }}
              />
            ) : null
          }
          changeBlock={versions[w.start]?.length ? <ChangeFromABlock versions={versions[w.start]} weekStart={w.start} events={events} /> : null}
          eventClosed={(() => {
            const prev = activeVersion(versions[addDays(w.start, -7)] ?? []);
            const e = prev?.label === "C" && prev.logEventId != null ? events[prev.logEventId] : undefined;
            return e && e.status === "closed" && !(versions[w.start] ?? []).some((v) => v.label !== "A" && v.status !== "draft") ? eventLine(e, t) : null;
          })()}
          onMove={(sessionId, toDay) => void versionAction(w.start, { action: "move", weekStart: w.start, sessionId, toDay })}
          onSwap={(a, b) => void versionAction(w.start, { action: "swap", weekStart: w.start, a, b })}
          weekTitle={activeVersion(versions[w.start] ?? [])?.weekLabel ?? null}
          weekTarget={activeVersion(versions[w.start] ?? [])?.targetHours ?? null}
          written={written[w.start]}
          status={status[w.start] ?? "idle"}
          onEdit={(day, idx, patch) => edit(w.start, day, idx, patch)}
          activities={activities}
          todayKey={todayKey}
          editable={canEdit}
          prevPlanned={totals(recordOf(addDays(w.start, -7)) ?? []).hours || null}
          lang={lang}
        />
      </div>

      {/* reference only: it never changes the sessions written in the weeks */}
      {runZones && runZones.status !== "reverted" && <RunTargetsPanel set={runZones} todayKey={todayKey} fold />}
    </div>
  );
}

type View = "plan" | "review" | "analysis";

function WeekPanel({
  w,
  days,
  editDays,
  version,
  versionBar,
  changeBlock,
  eventClosed,
  onMove,
  onSwap,
  weekTitle,
  weekTarget,
  written,
  status,
  onEdit,
  editable,
  activities,
  todayKey,
  prevPlanned,
  lang,
}: {
  w: SeasonWeek;
  /** the plan of record (each day from the version in force that day): what Review and the totals use */
  days: PlanDay[];
  /** the days of the selected version: what the Plan view shows and edits */
  editDays: PlanDay[];
  version: PlanVersion | null;
  versionBar: ReactNode;
  changeBlock: ReactNode;
  /** the Log event of last week's Plan C closed: this week starts again from Plan A */
  eventClosed: string | null;
  onMove: (sessionId: string, toDay: number) => void;
  onSwap: (a: number, b: number) => void;
  weekTitle: string | null;
  weekTarget: number | null;
  written?: Written;
  status: Status;
  onEdit: (day: number, idx: number | null, patch: SlotPatch) => void;
  editable: boolean;
  activities: Activity[];
  todayKey: string;
  prevPlanned: number | null;
  lang: "en" | "pt";
}) {
  const { t, fmt } = useI18n();
  const started = w.start <= todayKey;
  const [view, setView] = useState<View>("plan");
  const [sel, setSel] = useState(() => {
    const idx = Math.round((Date.parse(todayKey) - Date.parse(w.start)) / 86_400_000);
    if (idx >= 0 && idx <= 6) return idx;
    const empty = days.findIndex((d) => !dayFilled(d));
    return empty >= 0 ? empty : 0;
  });
  const tot = totals(days);
  const done = isComplete(days);
  const canEditVersion = editable && version?.status !== "superseded";
  const lp = labelPhase(written?.title);
  const color = lp && lp !== "lighter" ? PHASE_COLOR[lp] : lp === "lighter" ? "var(--muted)" : PHASE_COLOR[w.phase];
  const dateOf = (iso: string) => fmt.dateLabel(`${iso}T00:00:00`, { day: "2-digit", month: "short" });
  const target = weekTarget ? fmt.num(weekTarget, 1) : w.targetRange && w.targetRange[0] !== w.targetRange[1] ? `${fmt.num(w.targetRange[0], 0)}–${fmt.num(w.targetRange[1], 0)}` : w.target > 0 ? fmt.num(w.target, 1) : null;
  const views: { id: View; label: string }[] = [
    { id: "plan", label: t("Plan") },
    ...(started ? [{ id: "review" as const, label: t("Review") }] : []),
    { id: "analysis", label: t("Analysis") },
  ];

  return (
    <div className="min-w-0 space-y-4">
      {/* the head of the week: kept short, the rest lives in the views */}
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 rounded-2xl border border-line p-4 sm:p-5" style={{ borderLeft: `4px solid ${color}` }}>
        <div className="min-w-0">
          <p className="label">
            {dateOf(w.start)} – {dateOf(addDays(w.start, 6))}
            {w.start === mondayOf(todayKey) && <span className="ml-2 text-brand">{t("this week")}</span>}
          </p>
          <h3 className="num mt-1 text-3xl uppercase sm:text-4xl" style={{ color }}>
            {weekTitle ? weekTitle : written?.title ? t(written.title) : w.seasonPhase ? w.seasonPhase.name : `${t(w.phase)}${w.kind === "deload" ? ` · ${t("lighter week")}` : ""}`}
          </h3>
        </div>
        <div className="text-right">
          <p className="num text-3xl leading-none">
            {tot.hours > 0 ? fmt.num(tot.hours, 1) : "-"} <span className="label">h {t("planned")}</span>
          </p>
          <p className="label mt-1 normal-case">
            {target ? t("target {h} h", { h: target }) : ""}
            {target && tot.km > 0 ? " · " : ""}
            {tot.km > 0 ? `${fmt.num(tot.km, 0)} km · ${t("{n} sessions", { n: tot.sessions })}` : ""}
            {done && <span className="ml-2 text-brand">{t("all days planned")}</span>}
          </p>
        </div>
      </header>

      <div role="tablist" aria-label={t("View")} className="grid auto-cols-fr grid-flow-col gap-1 rounded-full border border-line p-1">
        {views.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)} className={`label rounded-full px-3 py-2.5 transition-colors ${view === v.id ? "lab-tab-on bg-fg text-bg" : "hover:text-fg"}`}>
            {v.label}
          </button>
        ))}
      </div>

      {eventClosed && (
        <p className="rounded-2xl border border-line p-3 text-sm">
          {t("Plan C event closed. Next week starts from Plan A.")} <span className="text-muted">({eventClosed})</span>
        </p>
      )}

      {view === "plan" && (
        <div className="fade-up space-y-4">
          {versionBar}
          <DayStrip days={editDays} sel={sel} onSel={setSel} today={todayKey} weekStart={w.start} />
          <div className="rounded-2xl border border-line p-3 sm:p-5">
            <DayEditor
              day={editDays[sel]}
              weekStart={w.start}
              editable={canEditVersion}
              onEdit={onEdit}
              onMove={canEditVersion && version?.status === "active" ? onMove : undefined}
              onSwap={canEditVersion && version?.status === "active" ? (other) => onSwap(sel, other) : undefined}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {PLAN_SPORTS.filter((sp) => tot.bySport[sp].sessions > 0).map((sp) => {
              const x = tot.bySport[sp];
              return (
                <span key={sp} className="label">
                  <span style={{ color: SPORT_COLOR[sp] }}>{t(SPORT_LABEL[sp])}</span> {fmt.num(x.minutes / 60, 1)} h{HAS_DISTANCE[sp] ? ` · ${fmt.num(x.km, 0)} km` : ""}
                </span>
              );
            })}
            <span className="label ml-auto">
              {status === "saving" ? t("Saving…") : status === "describing" ? t("Analysing the week…") : status === "saved" ? <span className="fade-up text-brand">✓ {t("Saved")}</span> : ""}
            </span>
          </div>
          {status.startsWith("error:") && <ErrorNote error={status.slice(6)} />}
        </div>
      )}

      {view === "review" && (
        <div className="space-y-4">
          <WeekReview weekStart={w.start} days={days} activities={activities} todayKey={todayKey} editable={editable} />
          {changeBlock}
        </div>
      )}

      {view === "analysis" && <AnalysisView w={w} written={written} days={days} done={done} tot={tot.hours} prevPlanned={prevPlanned} lang={lang} color={color} />}
    </div>
  );
}

/** The written reading of the week, and where it sits in the season: the model's expectation, the phase and what the week should hold. */
function AnalysisView({ w, written, days, done, tot, prevPlanned, lang, color }: { w: SeasonWeek; written?: Written; days: PlanDay[]; done: boolean; tot: number; prevPlanned: number | null; lang: "en" | "pt"; color: string }) {
  const { t, fmt } = useI18n();
  const lp = labelPhase(written?.title);
  const differs = lp !== null && (lp === "lighter" ? !(w.kind === "deload" || w.phase === "recovery") : lp !== w.phase);
  const vsTarget = tot > 0 && w.target > 0 ? ((tot - w.target) / w.target) * 100 : null;
  const vsPrev = prevPlanned && tot > 0 ? ((tot - prevPlanned) / prevPlanned) * 100 : null;
  const position = w.cycle
    ? w.phase === "recovery"
      ? t("Recovery after the race")
      : w.raceWeek
        ? t("Race week")
        : t("Week {a} of {b} · {n} weeks to the race", { a: w.cycle.week, b: w.cycle.length, n: w.cycle.weeksToRace })
    : w.race
      ? t("Base block before {race}", { race: w.race.name })
      : t("Base block");

  return (
    <div className="fade-up space-y-4">
      <section className="rounded-2xl border border-line p-4">
        <p className="label">{t("Week analysis")}</p>
        {written ? (
          <>
            <p className="mt-2 whitespace-pre-line leading-relaxed">{lang === "pt" ? written.pt : written.en}</p>
            {written.hash && written.hash !== planHash(days) && <p className="label mt-3">{t("The plan changed since this was analysed: it is analysed again when the week is complete and saved.")}</p>}
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">{done ? t("Saving the week analyses it.") : t("When every day is filled in (or marked as a rest day), the week is analysed and labelled.")}</p>
        )}
      </section>

      <section className="rounded-2xl border border-line p-4">
        <p className="label">{t("Where it sits")}</p>
        <p className="mt-2 text-sm">{position}</p>
        {w.seasonPhase && (
          <p className="mt-1 text-sm">
            <span className="label mr-2" style={{ color }}>{t("Phase")}</span>
            {w.seasonPhase.name}
            <span className="text-muted"> · {t(FOCUS_LABEL[w.seasonPhase.focus])}</span>
            {w.seasonPhase.runKmMin != null && <span className="text-muted"> · {t("run {km} km", { km: w.seasonPhase.runKmMin === w.seasonPhase.runKmMax ? fmt.num(w.seasonPhase.runKmMin, 0) : `${fmt.num(w.seasonPhase.runKmMin, 0)}–${fmt.num(w.seasonPhase.runKmMax ?? w.seasonPhase.runKmMin, 0)}` })}</span>}
          </p>
        )}
        {w.aRace && <p className="mt-1 text-sm text-muted">{t("Builds towards the A race: {race}", { race: w.aRace.name })} · {fmt.dateLabel(`${w.aRace.date}T00:00:00`, { day: "2-digit", month: "short", year: "numeric" })}</p>}
        {differs && <p className="label mt-2" style={{ color: "var(--goal)" }}>{t("The season model expected: {phase}", { phase: t(w.kind === "deload" ? "lighter week" : w.phase) })}</p>}
        <p className="label mt-3 normal-case">
          {vsTarget !== null && t("{p}% vs suggested", { p: `${vsTarget > 0 ? "+" : ""}${Math.round(vsTarget)}` })}
          {vsTarget !== null && vsPrev !== null ? " · " : ""}
          {vsPrev !== null && t("{p}% vs previous week", { p: `${vsPrev > 0 ? "+" : ""}${Math.round(vsPrev)}` })}
        </p>
      </section>

      {w.focus.length > 0 && (
        <section className="rounded-2xl border border-line p-4">
          <p className="label">{t("What this week should hold")}</p>
          <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm text-muted sm:grid-cols-2">
            {w.focus.map((f) => (
              <li key={f} className="flex gap-2">
                <span style={{ color }}>▸</span>
                {t(f)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
