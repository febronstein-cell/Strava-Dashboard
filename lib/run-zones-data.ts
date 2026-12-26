import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getSupabase, hasSupabase } from "@/lib/supabase";
import type { RunDecision } from "./run-zones";
import { runZonesConfig } from "./run-zones.config";

/** Latest Confirm / Revert of the current test, straight from the database. Null when there is none. */
export async function readRunDecision(): Promise<RunDecision | null> {
  if (!hasSupabase()) return null;
  const { data, error } = await getSupabase()
    .from("run_zone_decisions")
    .select("action,lt1_hr,lt1_pace,lt2_hr,lt2_pace,effective_from")
    .eq("test_date", runZonesConfig.test.date)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`run_zone_decisions: ${error.message}`);
  if (!data) return null;
  const confirm = data.action === "confirm";
  return {
    action: confirm ? "confirm" : "revert",
    values: confirm ? { lt1Hr: Number(data.lt1_hr), lt1Pace: Number(data.lt1_pace), lt2Hr: Number(data.lt2_hr), lt2Pace: Number(data.lt2_pace) } : null,
    effectiveFrom: String(data.effective_from).slice(0, 10),
  };
}

/** The same, cached with the rest of the site data (refreshed at once when a decision is saved). */
export async function getRunDecision(): Promise<RunDecision | null> {
  "use cache";
  cacheLife({ stale: 120, revalidate: 900, expire: 86400 });
  cacheTag("strava-live");
  try {
    return await readRunDecision();
  } catch (e) {
    console.error(e);
    return null;
  }
}
