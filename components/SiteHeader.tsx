"use client";

import { useState } from "react";
import Link from "next/link";
import { siteConfig, type SectionId } from "@/site.config";
import type { DashboardContext } from "@/lib/dashboard";
import { useI18n } from "@/lib/i18n";
import { PlannerGate } from "./PlannerGate";
import type { Period } from "@/lib/stats";
import { useNow } from "@/lib/use-now";
import { ThemeToggle } from "./ThemeToggle";

type Kind = "all" | "12w" | "custom" | number;
/** Shortcuts of the custom period, in days. */
const DAY_CHIPS = [7, 14, 30, 60, 90, 180];
const DAY = 86_400_000;
const kindOf = (p: Period): Kind => (typeof p === "number" ? p : typeof p === "string" ? p : "custom");

export function SiteHeader({
  ctx,
  period,
  onPeriod,
  sections,
}: {
  ctx: DashboardContext;
  period: Period;
  onPeriod: (p: Period) => void;
  sections: SectionId[];
}) {
  const { t, lang, locale, setLang } = useI18n();
  const synced = new Date(ctx.overview.fetchedAt).getTime();
  const now = useNow(synced);
  const [first, ...rest] = ctx.overview.athlete.name.split(" ");
  const brand = siteConfig.shortName || (rest.length ? `${first} ${rest.at(-1)![0]}.` : first);
  const links = sections.filter((id) => siteConfig.nav[id]);
  const active = kindOf(period);

  const syncLabel = (ms: number): string => {
    const min = Math.max(0, Math.round(ms / 60_000));
    if (min < 1) return t("just now");
    if (min < 60) return t("{n} min ago", { n: min });
    const h = Math.floor(min / 60);
    if (h < 24) return t("{n} h ago", { n: h });
    return t("{n} d ago", { n: Math.floor(h / 24) });
  };

  const pills: { value: Kind; label: string }[] = [
    { value: "all", label: t("All time") },
    { value: "custom", label: t("Custom") },
    { value: "12w", label: t("Last 12 weeks") },
    ...[...ctx.years].reverse().map((y) => ({ value: y as Kind, label: String(y) })),
  ];

  const todayKey = ctx.today.toISOString().slice(0, 10);

  const firstKey = `${ctx.firstYear}-01-01`;
  const maxDays = Math.round((Date.parse(todayKey) - Date.parse(firstKey)) / DAY) + 1;
  /** The last n days, today included. */
  const lastDays = (n: number) => onPeriod({ from: new Date(Date.parse(todayKey) - (n - 1) * DAY).toISOString().slice(0, 10), to: todayKey });

  const pick = (k: Kind) => {
    // custom starts with the last 30 days; the days and the dates can be edited below
    if (k !== "custom") onPeriod(k);
    else if (typeof period !== "object") lastDays(30);
  };

  const custom = typeof period === "object" ? period : null;
  /** how many days back the custom period goes, when it ends today */
  const daysBack = custom && custom.to === todayKey ? Math.round((Date.parse(custom.to) - Date.parse(custom.from)) / DAY) + 1 : null;
  // what is being typed in the days field (null: show the days of the period)
  const [typed, setTyped] = useState<string | null>(null);

  return (
    <div className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-8">
        <a href="#topo" className="num min-w-0 shrink whitespace-nowrap text-xl uppercase tracking-wide text-brand sm:shrink-0 sm:text-2xl">
          {brand}
        </a>

        <nav aria-label={t("Sections")} className="hidden items-center gap-5 xl:flex">
          {links.map((id) => (
            <a key={id} href={`#${id}`} className="label whitespace-nowrap transition-colors hover:text-fg">
              {t(siteConfig.nav[id]!)}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className="label hidden items-center gap-2 whitespace-nowrap lg:inline-flex"
            title={t("Last sync: {when}", { when: new Date(synced).toLocaleString(locale) })}
          >
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-brand" />
            </span>
            {ctx.isDemo ? t("Demo") : t("Sync {when}", { when: syncLabel(now - synced) })}
          </span>

          <Link href="/lab" className="label inline-flex items-center gap-1.5 rounded-full border border-brand px-2.5 py-1.5 text-brand sm:gap-2 sm:px-3 sm:py-2 transition-colors hover:bg-brand hover:text-bg">
            <span className="relative hidden size-2 sm:flex">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-brand" />
            </span>
            {t("Lab")}
          </Link>

          <PlannerGate className="label hidden items-center whitespace-nowrap rounded-full border border-line px-3 py-2 transition-colors hover:border-fg hover:text-fg sm:inline-flex">
            {t("Planner")}
          </PlannerGate>

          <div role="group" aria-label={t("Language")} className="label flex rounded-full border border-line p-0.5">
            {(["en", "pt"] as const).map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                aria-pressed={lang === l}
                className={`rounded-full px-2 py-1.5 transition-colors sm:px-2.5 ${lang === l ? "bg-fg text-bg" : "hover:text-fg"}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <ThemeToggle />
        </div>
      </div>

      {/* period selector */}
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-5 pb-3 sm:px-8">
        <span className="label hidden shrink-0 sm:block">{t("Period")}</span>
        <div role="tablist" aria-label={t("Period")} className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
          {pills.map((p) => (
            <button
              key={String(p.value)}
              role="tab"
              aria-selected={active === p.value}
              onClick={() => pick(p.value)}
              className={`label shrink-0 rounded-full border px-3.5 py-1.5 transition-colors ${
                active === p.value ? "border-fg bg-fg text-bg" : "border-line hover:text-fg"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {custom && (
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-3 sm:px-8">
          <div className="flex min-w-0 max-w-full items-center gap-3">
            <label className="label flex shrink-0 items-center gap-2">
              {t("Last")}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxDays}
                value={typed ?? daysBack ?? ""}
                onChange={(e) => {
                  setTyped(e.target.value);
                  const n = Number(e.target.value);
                  if (Number.isInteger(n) && n >= 1 && n <= maxDays) lastDays(n);
                }}
                onBlur={() => setTyped(null)}
                className="w-16 rounded-full text-center border border-line bg-elev px-3 py-1.5 text-fg"
              />
              {t("days")}
            </label>
            <div className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
              {DAY_CHIPS.map((n) => (
                <button
                  key={n}
                  onClick={() => {
                    setTyped(null);
                    lastDays(n);
                  }}
                  aria-pressed={daysBack === n}
                  aria-label={t("Last {n} days", { n })}
                  className={`label shrink-0 rounded-full border px-3 py-1.5 transition-colors ${daysBack === n ? "border-fg text-fg" : "border-line hover:text-fg"}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <label className="label flex items-center gap-2">
              <span className="sr-only sm:not-sr-only">{t("From")}</span>
              <input
                type="date"
                value={custom.from}
                max={custom.to}
                min={firstKey}
                onChange={(e) => e.target.value && onPeriod({ from: e.target.value, to: custom.to })}
                className="rounded-full border border-line bg-elev px-3 py-1.5 text-fg"
              />
            </label>
            <span aria-hidden className="label sm:hidden">→</span>
            <label className="label flex items-center gap-2">
              <span className="sr-only sm:not-sr-only">{t("To")}</span>
              <input
                type="date"
                value={custom.to}
                min={custom.from}
                max={todayKey}
                onChange={(e) => e.target.value && onPeriod({ from: custom.from, to: e.target.value })}
                className="rounded-full border border-line bg-elev px-3 py-1.5 text-fg"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
