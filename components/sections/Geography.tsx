"use client";

import { useEffect, useMemo, useState } from "react";
import { ALL_SPORTS, siteConfig, type SportKey } from "@/site.config";
import type { DashboardContext } from "@/lib/dashboard";
import type { GeoSummary } from "@/lib/strava/geo-summary";
import { placesIn } from "@/lib/geo";
import { useI18n } from "@/lib/i18n";
import { usePeriodLabel } from "@/lib/i18n/period";
import { useActivityDialog } from "@/components/ActivityDialog";
import { GeoMap, type MapFocus } from "@/components/GeoMap";
import { Reveal } from "@/components/Reveal";
import { SectionShell } from "@/components/SectionShell";
import { SmallToggle } from "@/components/SmallToggle";

type Place = GeoSummary["places"][number];

/** With "hide small places" on, only places with at least this many activities are listed. */
const MIN_ACTIVITIES = 3;

/** Places farther than this from home count as trips (most recent first). */
const TRIP_KM = 150;

const placeName = (p: Place) =>
  p.name ? `${p.name}${p.countryCode ? `, ${p.countryCode}` : ""}` : `${p.lat.toFixed(2)}°, ${p.lng.toFixed(2)}°`;

export function Geography({ ctx }: { ctx: DashboardContext }) {
  const { t, fmt } = useI18n();
  const open = useActivityDialog();
  const periodLabel = usePeriodLabel(ctx);
  const [data, setData] = useState<GeoSummary | null>(null);
  const [error, setError] = useState(false);
  const [sport, setSport] = useState<SportKey | "all">("all");
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [smallPlaces, setSmallPlaces] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/geo")
      .then((r) => (r.ok ? (r.json() as Promise<GeoSummary>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => alive && setData(d))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);

  const byId = useMemo(() => new Map(ctx.all.map((a) => [a.id, a])), [ctx.all]);
  const home = data?.places[0];
  const initial: MapFocus = useMemo(
    () => ({ lat: home?.lat ?? -15, lng: home?.lng ?? -47, zoom: home ? 9 : 3, nonce: 0 }),
    [home],
  );
  // places and facts of the chosen period only (home stays the most frequent place of all time)
  const inPeriod = useMemo(
    () => (data?.routes ?? []).filter((r) => r.date.slice(0, 10) >= ctx.range.from && r.date.slice(0, 10) <= ctx.range.to),
    [data, ctx.range],
  );
  const places = useMemo(() => placesIn(data?.places ?? [], inPeriod), [data, inPeriod]);
  const travel = useMemo(
    () =>
      places
        .filter((p) => p.distanceKm > TRIP_KM && (!smallPlaces || p.count >= MIN_ACTIVITIES))
        .sort((a, b) => (a.lastDate < b.lastDate ? 1 : -1))
        .slice(0, 20),
    [places, smallPlaces],
  );
  const top = places.filter((p) => !smallPlaces || p.count >= MIN_ACTIVITIES).slice(0, 6);

  const goTo = (lat: number, lng: number, zoom: number) =>
    setFocus((prev) => ({ lat, lng, zoom, nonce: (prev?.nonce ?? 0) + 1 }));
  const fly = (p: Place, zoom = 10.5) => goTo(p.lat, p.lng, zoom);
  const worldView = () => goTo(15, 0, 1.4);

  const countries = new Set(places.map((p) => p.countryCode).filter(Boolean)).size;
  const facts = data
    ? [
        { label: t("Unique places"), value: fmt.int(places.length) },
        { label: t("Countries"), value: countries ? fmt.int(countries) : "—" },
        { label: t("Furthest"), value: `${fmt.int(Math.max(0, ...places.map((p) => p.distanceKm)))} km` },
        { label: t("Routes on the map"), value: fmt.int(inPeriod.length) },
      ]
    : [];

  return (
    <SectionShell
      id="geography"
      title={t("Geography")}
      kicker={t("where I train")}
      description={t("Routes, favorite places and trips. Click a route to open its workout.")}
    >
      <Reveal>
        {error ? (
          <p className="card p-8 text-muted">{t("Could not load the map right now. Try reloading the page.")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[22rem_1fr]">
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                {(data ? facts : Array.from({ length: 4 }, () => null)).map((f, i) => (
                  <div key={i} className="card p-4">
                    <p className="label">{f ? f.label : "…"}</p>
                    <p className="num mt-2 text-3xl">{f ? f.value : "—"}</p>
                  </div>
                ))}
              </div>

              <div className="card p-5">
                <p className="label">{t("Most frequent places")}</p>
                <div className="mt-3">
                  <SmallToggle
                    on={smallPlaces}
                    onChange={setSmallPlaces}
                    label={t("Hide small places")}
                    hint={t("Hide places with fewer than {n} activities", { n: MIN_ACTIVITIES })}
                  />
                </div>
                <ul className="mt-3 space-y-1">
                  {top.map((p) => (
                    <li key={`${p.lat}${p.lng}`}>
                      <button
                        onClick={() => fly(p, 10.5)}
                        className="flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-soft"
                      >
                        <span className="truncate">{placeName(p)}</span>
                        <span className="num text-xl text-muted">{fmt.int(p.count)}</span>
                      </button>
                    </li>
                  ))}
                  {data && top.length === 0 && <li className="text-muted">{t(data.routes.length ? "No activities in this period." : "No GPS routes yet.")}</li>}
                </ul>
              </div>

              {travel.length > 0 && (
                <div className="card p-5">
                  <p className="label">{t("Travel highlights")}</p>
                  <ul className="mt-3 max-h-[26rem] space-y-1 overflow-y-auto pr-1">
                    {travel.map((p) => (
                      <li key={`${p.lat}${p.lng}`}>
                        <button
                          onClick={() => fly(p, 10)}
                          className="block w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-soft"
                        >
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="truncate">{placeName(p)}</span>
                            <span className="num text-xl text-muted">{fmt.int(p.count)}</span>
                          </span>
                          <span className="label mt-0.5 block text-[0.6rem]">
                            {fmt.dateLabel(p.firstDate + "T00:00:00", { month: "short", year: "numeric" })}
                            {p.firstDate.slice(0, 7) !== p.lastDate.slice(0, 7) &&
                              ` → ${fmt.dateLabel(p.lastDate + "T00:00:00", { month: "short", year: "numeric" })}`}
                            {" · "}
                            {t("{km} km from home", { km: fmt.int(p.distanceKm) })}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="card relative h-[28rem] overflow-hidden sm:h-[34rem] lg:sticky lg:top-40 lg:h-[40rem] lg:self-start">
              {data ? (
                <GeoMap
                  routes={data.routes}
                  sport={sport}
                  range={ctx.range}
                  focus={focus ?? initial}
                  gestureText={{
                    windows: t("Use Ctrl + scroll to zoom the map"),
                    mac: t("Use ⌘ + scroll to zoom the map"),
                    mobile: t("Use two fingers to move the map"),
                  }}
                  onPick={(id) => {
                    const a = byId.get(id);
                    if (a) open(a);
                  }}
                />
              ) : (
                <div className="grid size-full place-items-center">
                  <p className="label animate-pulse">{t("Loading map…")}</p>
                </div>
              )}

              {data && (
                <div className="label absolute top-3 left-3 right-3 flex flex-wrap items-center gap-1.5">
                  <div className="flex flex-wrap rounded-full border border-line bg-bg/85 p-1 backdrop-blur">
                    {(["all", ...ALL_SPORTS.filter((s) => s !== "strength")] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => setSport(s)}
                        className={`rounded-full px-3 py-1.5 transition-colors ${sport === s ? "bg-fg text-bg" : "hover:text-fg"}`}
                      >
                        {s === "all" ? t("All") : t(siteConfig.sports[s].label)}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={worldView}
                    className="rounded-full border border-line bg-bg/85 px-3 py-2 backdrop-blur transition-colors hover:text-fg"
                  >
                    {t("World view")}
                  </button>
                </div>
              )}
              {data && (
                <p className="label absolute bottom-3 left-3 rounded-full bg-bg/85 px-3 py-1.5 text-[0.6rem] backdrop-blur">
                  {periodLabel} · {t("click a route to see the workout")}
                </p>
              )}
            </div>
          </div>
        )}
      </Reveal>
    </SectionShell>
  );
}
