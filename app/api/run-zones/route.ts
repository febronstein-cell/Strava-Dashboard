import { revalidateTag } from "next/cache";
import { type NextRequest } from "next/server";
import { checkPlanKey } from "@/lib/lab/plan-auth";
import { checkValues, type ThresholdValues } from "@/lib/run-zones";
import { readRunDecision } from "@/lib/run-zones-data";
import { runZonesConfig } from "@/lib/run-zones.config";
import { getSupabase } from "@/lib/supabase";

/**
 * Confirms or reverts the run thresholds of the current test. Body: { action: "confirm", values } or { action: "revert" }.
 * Every decision is a new row (nothing is overwritten). Needs the planner unlock (cookie) or the edit key.
 */
export async function POST(request: NextRequest) {
  const denied = checkPlanKey(request);
  if (denied) return denied;
  const b = (await request.json().catch(() => null)) as { action?: string; values?: Partial<ThresholdValues> } | null;
  const action = b?.action;
  if (action !== "confirm" && action !== "revert") return Response.json({ error: "Invalid action." }, { status: 400 });

  let row: Record<string, number> = {};
  if (action === "confirm") {
    const v: ThresholdValues = { lt1Hr: Number(b?.values?.lt1Hr), lt1Pace: Number(b?.values?.lt1Pace), lt2Hr: Number(b?.values?.lt2Hr), lt2Pace: Number(b?.values?.lt2Pace) };
    const wrong = checkValues(v);
    if (wrong) return Response.json({ error: wrong }, { status: 400 });
    row = { lt1_hr: v.lt1Hr, lt1_pace: v.lt1Pace, lt2_hr: v.lt2Hr, lt2_pace: v.lt2Pace };
  }

  try {
    const last = await readRunDecision();
    // the load starts on the day of the confirmation, so confirming twice in a row would move that day
    if (last?.action === action) return Response.json({ error: action === "confirm" ? "Already confirmed. Revert first to change the values." : "Already reverted." }, { status: 409 });
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const { error } = await getSupabase().from("run_zone_decisions").insert({ test_date: runZonesConfig.test.date, action, effective_from: today, ...row });
    if (error) throw new Error(error.message);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
  revalidateTag("strava-live", { expire: 0 });
  return Response.json({ ok: true });
}
