import { runZonesConfig as cfg, type PaceRange, type Range, type RunTarget, type RunZone } from "./run-zones.config";

/** Rules on top of lib/run-zones.config.ts: which zones a run uses, and what a decision changes. Pure, isomorphic. */

export interface ThresholdValues {
  lt1Hr: number;
  /** s/km */
  lt1Pace: number;
  lt2Hr: number;
  lt2Pace: number;
}

/** The latest decision taken in the Lab for the current test (null = none yet, still provisional). */
export interface RunDecision {
  action: "confirm" | "revert";
  values: ThresholdValues | null;
  /** YYYY-MM-DD: on confirm, the first day whose runs use the new thresholds for the training load */
  effectiveFrom: string;
}

export interface RunZoneSet {
  status: "provisional" | "confirmed" | "reverted";
  values: ThresholdValues;
  zones: RunZone[];
  targets: RunTarget[];
  /** first day that uses the zones; null when reverted (no run uses them) */
  from: string | null;
  /** first day whose load uses the new thresholds; null until confirmed */
  loadFrom: string | null;
  decidedOn: string | null;
}

export const TEST_VALUES: ThresholdValues = {
  lt1Hr: cfg.thresholds.lt1.hr,
  lt1Pace: cfg.thresholds.lt1.pace,
  lt2Hr: cfg.thresholds.lt2.hr,
  lt2Pace: cfg.thresholds.lt2.pace,
};

const add = (v: number | null, d: number) => (v === null ? null : v + d);
const moveHr = (r: Range, d: number): Range => ({ from: add(r.from, d), to: add(r.to, d) });
const movePace = (r: PaceRange, d: number): PaceRange => ({ slow: add(r.slow, d), fast: add(r.fast, d) });

/** Zones for some thresholds: the edges around LT1 (Z1/Z2, Z2/Z3) move with LT1, those around LT2 (Z3/Z4, Z4/Z5) with LT2. */
export function zonesFor(v: ThresholdValues): RunZone[] {
  const hr = (edge: number) => (edge < 2 ? v.lt1Hr - TEST_VALUES.lt1Hr : v.lt2Hr - TEST_VALUES.lt2Hr);
  const pc = (edge: number) => (edge < 2 ? v.lt1Pace - TEST_VALUES.lt1Pace : v.lt2Pace - TEST_VALUES.lt2Pace);
  return cfg.zones.map((z, i) => ({
    ...z,
    hr: { from: add(z.hr.from, hr(i - 1)), to: add(z.hr.to, hr(i)) },
    pace: { slow: add(z.pace.slow, pc(i - 1)), fast: add(z.pace.fast, pc(i)) },
  }));
}

export function targetsFor(v: ThresholdValues): RunTarget[] {
  return cfg.targets.map((x) => {
    const dHr = x.anchor === "lt1" ? v.lt1Hr - TEST_VALUES.lt1Hr : v.lt2Hr - TEST_VALUES.lt2Hr;
    const dPace = x.anchor === "lt1" ? v.lt1Pace - TEST_VALUES.lt1Pace : v.lt2Pace - TEST_VALUES.lt2Pace;
    return {
      ...x,
      pace: movePace(x.pace, dPace),
      hr: x.hr && moveHr(x.hr, dHr),
      ...(x.blocks ? { blocks: { pace: movePace(x.blocks.pace, dPace), hr: moveHr(x.blocks.hr, dHr) } } : {}),
    };
  });
}

/** Null when the values make sense; otherwise what is wrong (English, translated by the page). */
export function checkValues(v: ThresholdValues): string | null {
  if (![v.lt1Hr, v.lt1Pace, v.lt2Hr, v.lt2Pace].every(Number.isInteger)) return "Fill in the four values (pace as m:ss).";
  if (v.lt1Hr < 120 || v.lt2Hr > 200) return "Heart rate must be between 120 and 200 bpm.";
  if (v.lt1Pace > 360 || v.lt2Pace < 150) return "Pace must be between 2:30 and 6:00 per km.";
  if (v.lt2Hr - v.lt1Hr < 5) return "LT2 heart rate must be at least 5 bpm above LT1.";
  if (v.lt1Pace - v.lt2Pace < 5) return "LT2 pace must be at least 5 seconds faster than LT1.";
  return null;
}

export function resolveRunZones(d: RunDecision | null | undefined): RunZoneSet {
  const values = (d?.action === "confirm" && d.values) || TEST_VALUES;
  return {
    status: d?.action === "confirm" ? "confirmed" : d?.action === "revert" ? "reverted" : "provisional",
    values,
    zones: zonesFor(values),
    targets: targetsFor(values),
    from: d?.action === "revert" ? null : cfg.appliesFrom,
    loadFrom: d?.action === "confirm" ? d.effectiveFrom : null,
    decidedOn: d?.effectiveFrom ?? null,
  };
}

/** True when this activity is read with the new run zones. */
export const usesRunZones = (set: RunZoneSet | undefined, sport: string, date: string): set is RunZoneSet =>
  !!set?.from && sport === "run" && date.slice(0, 10) >= set.from;

/** True when the training load of this activity uses the new thresholds (only after they are confirmed). */
export const usesRunLoad = (set: RunZoneSet | undefined, sport: string, date: string): set is RunZoneSet =>
  !!set?.loadFrom && sport === "run" && date.slice(0, 10) >= set.loadFrom;

/** Inclusive upper heart-rate limits of the five zones (last one open). */
export const runHrMaxes = (set: RunZoneSet): number[] => set.zones.map((z) => z.hr.to ?? Infinity);

/** Seconds in each pace zone from a histogram of 5 s/km bands (keys are the band starts), slowest zone first. */
export function runPaceSeconds(hist: Record<string, number>, set: RunZoneSet): number[] {
  const out = set.zones.map(() => 0);
  for (const [k, s] of Object.entries(hist)) {
    const p = Number(k) + 2.5;
    // the first zone whose fast end is at or below this pace
    const i = set.zones.findIndex((z) => z.pace.fast === null || p >= z.pace.fast);
    out[i] += s;
  }
  return out;
}

/** Zone index of an average heart rate. */
export const runZoneIndex = (set: RunZoneSet, hr: number): number => runHrMaxes(set).findIndex((m) => hr <= m);
