"use client";

import { useEffect, useState } from "react";
import { scraperRates } from "@/lib/apify-rates.mjs";

const groups = [
  { id: "discovery-controls", title: "Job listings", rows: [
    ["employer", "Career Ops employer boards", "employer-options"],
    ["broad", "Career Ops broad ATS", "broad-options"],
    ["linkedin", "LinkedIn Jobs", "linkedin-job-limits"],
    ["fantastic", "Fantastic.jobs career sites", "fantastic-options"],
    ["irishjobs", "IrishJobs", "irishjobs-options"],
    ["indeed", "Indeed Ireland", "indeed-options"],
  ] },
  { id: "lookup-controls", title: "Hiring posts and on-demand research", rows: [
    ["posts", "LinkedIn hiring posts", "linkedin-post-limits"],
    ["company", "LinkedIn company lookup", "apify-limits"],
    ["profile", "Poster profile and email lookup", "apify-limits"],
  ] },
] as const;
type Source = typeof groups[number]["rows"][number][0];
type ControlState = {
  controls: Record<Source, boolean>; monthlyCapUsd: number; perRunCapUsd: number;
  settings: { irishjobs: Schedule; indeed: Schedule; broad: { enabled: boolean; scheduled: boolean } };
  jobIntervalMinutes: number; postIntervalMinutes: number; profileMaxPerDay: number;
};
type Schedule = { scheduled: boolean; intervalMinutes: number };
const link = "font-medium text-brand-text underline decoration-brand-text/40 underline-offset-4 hover:decoration-current focus-visible:outline-brand";
const money = (amount: number) => amount.toLocaleString("en-IE", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" });

export function ScraperControls() {
  const [data, setData] = useState<ControlState>();
  const [saving, setSaving] = useState<Source | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/job-pipeline?controls=1", { cache: "no-store", signal: controller.signal });
        const result = await res.json();
        if (!res.ok || !result.controls) throw new Error(result.error || "Could not load the source switches.");
        if (!controller.signal.aborted) { setData(result); setError(""); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load the source switches.");
      }
    }
    void load();
    window.addEventListener("harness-discovery-saved", load);
    return () => { controller.abort(); window.removeEventListener("harness-discovery-saved", load); };
  }, []);

  async function toggle(source: Source, name: string) {
    if (!data || saving) return;
    const enabled = !data.controls[source];
    setSaving(source); setStatus(""); setError("");
    try {
      const res = await fetch("/api/job-pipeline", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, enabled }) });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Could not save the source switch.");
      setData(current => current && ({ ...current, controls: { ...current.controls, [source]: result.enabled },
        settings: result.broad ? { ...current.settings, broad: result.broad } : current.settings }));
      if (result.broad) window.dispatchEvent(new CustomEvent("harness-broad-switch", { detail: result.broad }));
      setStatus(name + (result.enabled ? " is on." : " is off."));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the source switch.");
    } finally { setSaving(null); }
  }

  return <section id="job-sources" aria-labelledby="scraper-controls-heading">
    <h2 id="scraper-controls-heading" className="font-display text-xl text-foreground">Scraper controls</h2>
    <p className="mt-1 text-sm text-muted">Switches save immediately. Enabled paid searches can use credits on scheduled runs. Company and poster lookups run on demand.</p>
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <a href="#apify-spend" className={link}>Actual Apify spend</a>
      <a href="#apify-limits" className={link}>Spending limits{data && " (" + money(data.perRunCapUsd) + "/run, " + money(data.monthlyCapUsd) + "/month)"}</a>
    </div>
    <p className="mt-4 text-xs text-muted">Apify Free plan, USD, checked 17 Nov 2026. Rates apply to collected results before filtering and deduplication.</p>
    {!data && !error && <p role="status" className="mt-3 text-sm text-muted">Loading sources…</p>}
    {data && groups.map(group => <fieldset key={group.id} id={group.id} className="mt-4">
      <legend className="mb-1 text-sm font-semibold text-foreground">{group.title}</legend>
      <div className="divide-y divide-border border-y border-border">{group.rows.map(([id, name, anchor]) => {
        const rate: { priceLabel: string; extra: string; url?: string } = scraperRates[id];
        let frequency = "";
        if (id === "broad") {
          const broad = data.settings.broad;
          frequency = broad.scheduled ? (broad.enabled ? "Manual + worker schedule" : "Scheduled only") : (broad.enabled ? "Manual only" : "Manual when enabled");
        }
        if (id === "irishjobs" || id === "indeed") {
          const board = data.settings[id];
          frequency = board.scheduled ? "Manual + every " + board.intervalMinutes + " min when on" : "Manual only";
        }
        if (id === "linkedin") frequency = "Manual + every " + data.jobIntervalMinutes + " min when on";
        if (id === "posts") frequency = "Every " + data.postIntervalMinutes + " min when on";
        if (id === "employer" || id === "fantastic") frequency = "Manual + worker schedule";
        if (id === "company") frequency = "On demand";
        if (id === "profile") frequency = "On demand · up to " + data.profileMaxPerDay + " per day";
        return <div key={id} id={"source-" + id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <a href={"#" + anchor} className={link + " text-sm"}>{name}</a>
            {frequency && <span className="block text-xs text-muted">{frequency}</span>}
          </div>
          <div id={"price-" + id} className="col-start-1 row-start-2 text-xs text-muted sm:col-start-2 sm:row-start-1">
            {rate.url ? <a href={rate.url} target="_blank" rel="noopener noreferrer" aria-label={name + " pricing, " + rate.priceLabel}
              className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-current">{rate.priceLabel}</a>
              : <span className="font-medium text-foreground">{rate.priceLabel}</span>}
            {rate.extra && <span className="block">{rate.extra}</span>}
          </div>
          <button type="button" role="switch" aria-label={name} aria-checked={data.controls[id]} aria-describedby={"price-" + id}
            disabled={saving !== null} onClick={() => void toggle(id, name)}
            className="col-start-2 row-span-2 row-start-1 flex min-h-11 items-center justify-end gap-2 rounded-sm text-xs font-medium focus-visible:outline focus-visible:outline-brand disabled:opacity-60 sm:col-start-3 sm:row-span-1">
            <span>{saving === id ? "Saving…" : data.controls[id] ? "On" : "Off"}</span>
            <span aria-hidden="true" className={"relative inline-flex h-5 w-9 items-center rounded-full border " + (data.controls[id] ? "border-brand bg-brand" : "border-muted bg-surface")}>
              <span className={"absolute h-3.5 w-3.5 rounded-full " + (data.controls[id] ? "right-0.5 bg-brand-foreground" : "left-0.5 bg-muted")} />
            </span>
          </button>
        </div>;
      })}</div>
    </fieldset>)}
    <p role="status" className="sr-only">{status}</p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
