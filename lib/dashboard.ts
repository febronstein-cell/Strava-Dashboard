import { ALL_SPORTS, type SportKey } from "@/site.config";
import type { Activity, StravaOverview } from "./strava/types";
import { inRange, resolveRange, sportStats, totals, type Period, type Range, type SportStats, type Totals } from "./stats";

/** Everything the sections need, computed in the browser from the chosen period. */
export interface DashboardContext {
  overview: StravaOverview;
  isDemo: boolean;
  years: number[]; // oldest to newest
  firstYear: number;
  currentYear: number;
  period: Period;
  /** concrete dates of the chosen period */
  range: Range;
  /** whole history, newest first */
  all: Activity[];
  /** only the chosen period */
  acts: Activity[];
  /** moment of the last sync (stable across renders), as Brasilia wall-clock time read in UTC: `toISOString()` gives the local day */
  today: Date;
  totals: Totals;
  allTotals: Totals;
  sports: Record<SportKey, SportStats>;
  /** workout type names by activity id ("Sweet Spot 3x15'", "Easy run"...), always in English */
  labels: Record<number, string>;
  /** cool titles written by the AI, by activity id (shown in place of a title Strava made up) */
  titles: Record<number, string>;
}

export function buildContext(overview: StravaOverview, all: Activity[], period: Period, labels: Record<number, string> = {}, titles: Record<number, string> = {}): DashboardContext {
  // Brasilia is UTC-3 all year; without this, from 21:00 on "today" was already tomorrow (one false rest day)
  const today = new Date(new Date(overview.fetchedAt).getTime() - 3 * 3_600_000);
  const range = resolveRange(period, overview.startYear, today);
  const acts = inRange(all, range);
  const years: number[] = [];
  for (let y = overview.startYear; y <= overview.currentYear; y++) years.push(y);
  return {
    overview,
    isDemo: overview.source === "demo",
    years,
    firstYear: overview.startYear,
    currentYear: overview.currentYear,
    period,
    range,
    all,
    acts,
    today,
    totals: totals(acts),
    allTotals: totals(all),
    sports: Object.fromEntries(ALL_SPORTS.map((s) => [s, sportStats(acts, s)])) as Record<SportKey, SportStats>,
    labels,
    titles,
  };
}
