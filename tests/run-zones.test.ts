import { describe, expect, it } from "vitest";
import { activityLoad } from "@/lib/lab/load";
import { buildProfile } from "@/lib/lab/profile";
import { workoutFacts } from "@/lib/lab/workout";
import { checkValues, resolveRunZones, runHrMaxes, runPaceSeconds, TEST_VALUES, zonesFor, type RunDecision } from "@/lib/run-zones";
import type { Activity } from "@/lib/strava/types";
import { dashboardZones, labZones } from "@/lib/zones-data";

const act = (x: Partial<Activity>): Activity => ({ id: 1, name: "x", sport: "run", date: "2026-12-26T07:00:00", distance: 12000, movingTime: 3600, elapsedTime: 3600, elevation: 0, hr: 166, ...x });
const profile = (d?: RunDecision | null) => buildProfile([], [], {}, d);
const confirm: RunDecision = { action: "confirm", values: TEST_VALUES, effectiveFrom: "2027-01-05" };
const revert: RunDecision = { action: "revert", values: null, effectiveFrom: "2027-01-05" };
const stream = (sport: string, date: string) => ({ 1: { sport, date, summary: { hr: { "160": 100, "166": 100, "180": 100 }, pace: { "240": 60 }, moving: 300 } } }) as unknown as Parameters<typeof labZones>[0];

describe("run zones of the lactate test", () => {
  it("has the zones of the test, with no gap or overlap", () => {
    const z = resolveRunZones(null);
    expect(runHrMaxes(z)).toEqual([149, 164, 177, 185, Infinity]);
    for (let i = 1; i < 5; i++) expect(z.zones[i].hr.from).toBe(z.zones[i - 1].hr.to! + 1);
    expect(runPaceSeconds({ "285": 1, "280": 2, "240": 4, "220": 8, "205": 16 }, z)).toEqual([1, 2, 4, 8, 16]);
  });

  it("applies only to runs from 26/12/2026 on", () => {
    const p = profile();
    expect(labZones(stream("run", "2026-12-25"), p).byId[1].hr).toEqual([0, 200, 100, 0, 0]);
    expect(labZones(stream("run", "2026-12-26"), p).byId[1].hr).toEqual([0, 100, 100, 100, 0]);
    expect(labZones(stream("run", "2026-12-26"), p).byId[1].three).toEqual([100, 100, 100]);
    expect(labZones(stream("ride", "2026-12-26"), p).byId[1].hr).toEqual([0, 200, 100, 0, 0]);
    expect(dashboardZones(stream("run", "2026-12-25"), p.runZones)[1].z).toEqual([0, 200, 100, 0, 0]);
    expect(workoutFacts(act({ date: "2026-12-25T07:00:00" }), [], p).hrZone).toBe(1);
    expect(workoutFacts(act({}), [], p).hrZone).toBe(2);
  });

  it("never touches the load before a confirmation, and then only for runs from that day on", () => {
    const old = profile();
    delete old.runZones;
    const load = (a: Activity, d?: RunDecision | null) => activityLoad(a, profile(d)).tss;
    const today = act({});
    const later = act({ date: "2027-01-05T07:00:00" });
    const bike = act({ sport: "ride", date: "2027-01-05T07:00:00" });
    for (const a of [today, later, bike]) {
      expect(load(a)).toBe(activityLoad(a, old).tss);
      expect(load(a, revert)).toBe(activityLoad(a, old).tss);
    }
    expect(load(today, confirm)).toBe(load(today));
    expect(load(bike, confirm)).toBe(load(bike));
    expect(load(later, confirm)).not.toBe(load(later));
  });

  it("revert puts every run back on the previous zones", () => {
    expect(labZones(stream("run", "2026-12-26"), profile(revert)).byId[1].hr).toEqual([0, 200, 100, 0, 0]);
  });

  it("moves zones and targets by the adjustment", () => {
    const z = resolveRunZones({ ...confirm, values: { lt1Hr: 163, lt1Pace: 246, lt2Hr: 180, lt2Pace: 222 } });
    expect(z.zones.map((x) => x.hr.to)).toEqual([147, 162, 179, 187, null]);
    expect(z.zones.map((x) => x.pace.fast)).toEqual([287, 247, 223, 210, null]);
    expect(z.targets.find((t) => t.name === "Short threshold")!.hr!.to).toBe(180);
    expect(zonesFor(TEST_VALUES)).toEqual(resolveRunZones(null).zones);
  });

  it("refuses values that make no sense", () => {
    expect(checkValues(TEST_VALUES)).toBeNull();
    expect(checkValues({ ...TEST_VALUES, lt2Hr: 160 })).not.toBeNull();
    expect(checkValues({ ...TEST_VALUES, lt2Pace: NaN })).not.toBeNull();
  });
});
