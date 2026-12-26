import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { siteConfig } from "@/site.config";
import type { Profile } from "@/lib/lab/profile";
import { runHrMaxes, runPaceSeconds, usesRunZones, type RunZoneSet } from "@/lib/run-zones";
import { readStreams, type StoredStreams } from "@/lib/streams-cache";
import type { Durability } from "@/lib/durability";
import { bucket, paceZones, powerZones, threeZone, type ThreeZoneLimits } from "@/lib/zones";

/** All stored stream summaries, cached with the rest of the Strava data (refreshed when new ones arrive). */
export async function getStreams(): Promise<Record<number, StoredStreams>> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 900, expire: 86400 });
  cacheTag("strava-live");
  return readStreams();
}

export const HR_MAXES = siteConfig.heartRate.zones.map((z) => z.max);

/** Time in zone of one activity, in seconds, with the current thresholds. */
export interface ActivityZones {
  hr?: number[];
  power?: number[];
  pace?: number[];
  /** 3-zone model: below LT1, between, at or above LT2 */
  three?: [number, number, number];
  /** which signal the 3 zones came from */
  basis?: "power" | "hr";
  durability?: Durability;
  /** inclusive HR limits of the lactate-test run zones, when this run uses them (absent = zones of site.config.ts) */
  runZones?: (number | null)[];
}

export interface ZoneMeta {
  hrMaxes: number[];
  ftp: number | null;
  thresholdPace: number | null;
  three: ThreeZoneLimits;
  /** limits of the runs that use the lactate-test zones, and the first day they count */
  run: { from: string; lt1Hr: number; lt2Hr: number } | null;
}

export function threeLimits(p: Profile): ThreeZoneLimits {
  const ftp = p.ftp?.value;
  return {
    lt1Hr: p.lt1_hr?.value ?? HR_MAXES[1],
    lt2Hr: p.lthr?.value ?? HR_MAXES[3],
    lt1W: p.lt1_power?.value ?? (ftp ? Math.round(ftp * 0.75) : undefined),
    lt2W: p.lt2_power?.value ?? ftp,
  };
}

/** Zones of every stored activity with the profile's thresholds (the Lab). */
export function labZones(streams: Record<number, StoredStreams>, p: Profile): { byId: Record<number, ActivityZones>; meta: ZoneMeta } {
  const limits = threeLimits(p);
  const ftp = p.ftp?.value ?? null;
  const tp = p.run_threshold_pace?.value ?? null;
  const rz = p.runZones;
  // zone 1 is BELOW LT1 and zone 3 starts AT LT2, as in the five zones of the test
  const runLimits: ThreeZoneLimits | null = rz?.from ? { ...limits, lt1Hr: rz.values.lt1Hr - 1, lt2Hr: rz.values.lt2Hr } : null;
  const byId: Record<number, ActivityZones> = {};
  for (const [id, s] of Object.entries(streams)) {
    const z: ActivityZones = {};
    const mine = usesRunZones(rz, s.sport, s.date) ? rz : null;
    if (s.summary.hr) z.hr = bucket(s.summary.hr, mine ? runHrMaxes(mine) : HR_MAXES).map(Math.round);
    if (s.summary.power && ftp && s.sport === "ride") z.power = powerZones(s.summary.power, ftp).map(Math.round);
    if (s.summary.pace && mine) z.pace = runPaceSeconds(s.summary.pace, mine).map(Math.round);
    else if (s.summary.pace && tp && s.sport === "run") z.pace = paceZones(s.summary.pace, tp).map(Math.round);
    const three = threeZone(s.summary, s.sport, mine && runLimits ? runLimits : limits);
    if (three) {
      z.three = three.map(Math.round) as [number, number, number];
      z.basis = s.sport === "ride" && s.summary.power && limits.lt1W ? "power" : "hr";
    }
    if (s.summary.durability) z.durability = s.summary.durability;
    if (mine) z.runZones = mine.zones.map((x) => x.hr.to);
    byId[Number(id)] = z;
  }
  return { byId, meta: { hrMaxes: HR_MAXES, ftp, thresholdPace: tp, three: limits, run: rz?.from ? { from: rz.from, lt1Hr: rz.values.lt1Hr, lt2Hr: rz.values.lt2Hr } : null } };
}

/**
 * What the public dashboard's heart-rate section needs, kept small: per activity the seconds in each HR zone of
 * site.config.ts (or of the lactate test, for runs that use it) and the seconds in 5-bpm bands as [first band start, s, s, ...].
 */
export function dashboardZones(streams: Record<number, StoredStreams>, rz?: RunZoneSet): Record<number, { z: number[]; b: number[] }> {
  const out: Record<number, { z: number[]; b: number[] }> = {};
  for (const [id, s] of Object.entries(streams)) {
    const hist = s.summary.hr;
    if (!hist) continue;
    const bins = new Map<number, number>();
    for (const [k, sec] of Object.entries(hist)) {
      const b = Math.floor(Number(k) / 5) * 5;
      bins.set(b, (bins.get(b) ?? 0) + sec);
    }
    const keys = [...bins.keys()].sort((a, b) => a - b);
    const first = keys[0];
    const row = [first];
    for (let b = first; b <= keys[keys.length - 1]; b += 5) row.push(Math.round(bins.get(b) ?? 0));
    out[Number(id)] = { z: bucket(hist, usesRunZones(rz, s.sport, s.date) ? runHrMaxes(rz) : HR_MAXES).map(Math.round), b: row };
  }
  return out;
}
