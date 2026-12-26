"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { RunZoneSet } from "./run-zones";

/** Per activity: seconds in each HR zone of site.config.ts, and seconds in 5-bpm bands as [first band, s, s, ...]. */
export type HrZoneMap = Record<number, { z: number[]; b: number[] }>;

const Ctx = createContext<HrZoneMap>({});
const RunCtx = createContext<RunZoneSet | undefined>(undefined);

/** True time in heart-rate zones (from the streams) for the dashboard's heart-rate section. */
export function HrZonesProvider({ value, runZones, children }: { value: HrZoneMap; runZones?: RunZoneSet; children: ReactNode }) {
  return (
    <Ctx.Provider value={value}>
      <RunCtx.Provider value={runZones}>{children}</RunCtx.Provider>
    </Ctx.Provider>
  );
}

export const useHrZones = () => useContext(Ctx);
/** Run zones of the lactate test (only for runs from their start date on). */
export const useRunZones = () => useContext(RunCtx);
