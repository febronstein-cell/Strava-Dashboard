/**
 * RUN thresholds, zones and targets from the last lactate test. This is the ONLY place to change them.
 *
 * Heart rate in bpm, paces in seconds per km. The buttons in the Lab (Confirm / Revert) do not write here: each
 * decision is a row of the table run_zone_decisions, tied to `test.date`, so a new test starts as provisional again.
 * Bike, swim, FTP and max HR are not touched by anything in this file.
 */

const pace = (m: number, s: number) => m * 60 + s;

export const runZonesConfig = {
  test: {
    date: "2026-12-26",
    source: "Step lactate test, treadmill at 1%",
    status: "provisional" as const,
    /** day of the validation session; until then the badge says "Provisional until ..." */
    validation: { date: "2027-01-05", session: "5 x 6 min at 16 km/h" },
    /** every step of the test: speed (km/h), lactate (mmol/L), heart rate (bpm), Borg (6 to 20) */
    steps: [
      { kmh: 12, lactate: 1.4, hr: 145, borg: null },
      { kmh: 13, lactate: 1.2, hr: 153, borg: 11 },
      { kmh: 14, lactate: 1.3, hr: 158, borg: 11 },
      { kmh: 15, lactate: 2.1, hr: 168, borg: 13 },
      { kmh: 15.5, lactate: 2.5, hr: 173, borg: 14 },
      { kmh: 16, lactate: 2.9, hr: 178, borg: 15 },
      { kmh: 16.5, lactate: 4.2, hr: 182, borg: 16 },
      { kmh: 17, lactate: 4.4, hr: 186, borg: null },
    ],
  },

  /** Runs from this day on use the new zones. Older runs keep the zones of site.config.ts. */
  appliesFrom: "2026-12-26",

  thresholds: {
    lt1: { hr: 165, pace: pace(4, 4), lactate: 1.9, firm: true },
    /** `margin`: slowest and fastest pace where LT2 can be */
    lt2: { hr: 178, pace: pace(3, 45), lactate: 2.9, firm: false, margin: { slow: pace(3, 54), fast: pace(3, 39) } },
  },

  /** What was in use before. Kept for the comparison and for Revert. */
  previous: { lthr: 187, lt2Pace: pace(3, 37), lt1: { hr: 167, pace: pace(4, 40) } },

  /**
   * Training load stays frozen on these values until the new thresholds are confirmed, and for every run before the
   * confirmation day after that. 3:44 is the threshold pace the load was already using on the day of the test.
   */
  load: { lthr: 187, pace: pace(3, 44) },

  /** Limits are inclusive; null = open. `slow` is the slow end of the pace range and `fast` the fast end. */
  zones: [
    { name: "Z1 · Recovery", use: "Recovery runs", color: "#2bd4ff", hr: { from: null, to: 149 }, pace: { slow: null, fast: pace(4, 45) } },
    { name: "Z2 · Aerobic", use: "Easy and long runs", color: "#1fe08a", hr: { from: 150, to: 164 }, pace: { slow: pace(4, 45), fast: pace(4, 5) } },
    { name: "Z3 · Controlled threshold", use: "Long threshold and strong blocks of the long run", color: "#c6f432", hr: { from: 165, to: 177 }, pace: { slow: pace(4, 4), fast: pace(3, 46) } },
    { name: "Z4 · High threshold", use: "Top end of the short threshold", color: "#ffb020", hr: { from: 178, to: 185 }, pace: { slow: pace(3, 45), fast: pace(3, 33) } },
    { name: "Z5 · VO2", use: "VO2 intervals", color: "#ff5a1f", hr: { from: 186, to: null }, pace: { slow: pace(3, 32), fast: null } },
  ] as RunZone[],

  /** `anchor`: the threshold a target moves with when LT1 or LT2 is adjusted on confirmation. */
  targets: [
    { name: "Recovery run", anchor: "lt1", pace: { slow: pace(5, 30), fast: pace(5, 5) }, hr: { from: null, to: 145 } },
    { name: "Easy run", anchor: "lt1", pace: { slow: pace(4, 55), fast: pace(4, 35) }, hr: { from: 150, to: 158 } },
    { name: "Long run", anchor: "lt1", pace: { slow: pace(5, 0), fast: pace(4, 30) }, hr: null, blocks: { pace: { slow: pace(4, 10), fast: pace(4, 5) }, hr: { from: null, to: 172 } } },
    { name: "Long threshold", anchor: "lt2", pace: { slow: pace(4, 0), fast: pace(3, 52) }, hr: { from: 168, to: 174 } },
    { name: "Short threshold", anchor: "lt2", pace: { slow: pace(3, 50), fast: pace(3, 45) }, hr: { from: null, to: 178 }, lactateMax: 3.5 },
    { name: "VO2", anchor: "lt2", pace: { slow: pace(3, 25), fast: pace(3, 15) }, hr: null, byPace: true },
  ] as RunTarget[],

  note: "In Z1 and Z2, heart rate rules. Paces are for a treadmill at 1%; on the road or in the heat, follow your heart rate.",
};

export interface Range {
  from: number | null;
  to: number | null;
}
export interface PaceRange {
  slow: number | null;
  fast: number | null;
}
export interface RunZone {
  name: string;
  use: string;
  color: string;
  hr: Range;
  pace: PaceRange;
}
export interface RunTarget {
  name: string;
  anchor: "lt1" | "lt2";
  pace: PaceRange;
  hr: Range | null;
  /** strong blocks inside the session */
  blocks?: { pace: PaceRange; hr: Range };
  /** mmol/L */
  lactateMax?: number;
  /** guided by pace, not heart rate */
  byPace?: boolean;
}
