"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Settings = {
  minimumScore: number; autoCv: boolean; autoCover: boolean; dailyLimit: number;
  peakStart: string; peakEnd: string; secondStart: string; secondEnd: string;
  peakMinutes: number; offPeakMinutes: number; weekdaysOnly: boolean; repair?: boolean;
};
const field = "mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-foreground focus-visible:outline focus-visible:outline-brand";
const windows = [
  { start: "peakStart", end: "peakEnd", label: "Morning window" },
  { start: "secondStart", end: "secondEnd", label: "Second window (optional)" },
] as const;

export function JobSettingsPanel({ section }: { section: "drafts" | "schedule" }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/job-settings", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const loaded = await response.json();
      setSettings(loaded);
      if (loaded.repair) setError("The saved settings could not load. Check these values and save to repair them.");
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load job settings. Reload this page."); });
    return () => controller.abort();
  }, []);

  function edit<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings(current => current && ({ ...current, [key]: value }));
    setStatus("");
    setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    setError("");
    try {
      const response = await fetch("/api/job-settings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...settings, section }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save settings.");
      setSettings(result);
      setStatus(section === "drafts" ? "Document settings saved." : "Scan schedule saved.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  const title = section === "drafts" ? "Automatic documents" : "Employer scan schedule";
  return <section id={section === "drafts" ? "job-automation-heading" : "employer-scan-windows"} aria-label={title}>
    <h2 className="font-display text-xl tracking-tight text-landing">{title}</h2>
    {section === "schedule" && <p className="mt-1 text-sm text-muted">Times use Europe/Dublin. Scheduled checks run while the worker host is online.</p>}
    {settings && <form onSubmit={save} className="mt-4 space-y-5 text-sm">
      {section === "drafts" && <fieldset disabled={busy} className="space-y-3">
        <legend className="font-medium text-foreground">Drafts for verified jobs</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.autoCv} onChange={e => edit("autoCv", e.target.checked)} /> Auto-tailor CV</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.autoCover} onChange={e => edit("autoCover", e.target.checked)} /> Auto-draft cover letter</label>
        <div className="grid grid-cols-2 gap-4">
          <label>Minimum score out of 5<input className={field} type="number" required step="0.1" min={1} max={5} value={settings.minimumScore} onChange={e => edit("minimumScore", e.target.valueAsNumber)} /></label>
          <label>Jobs drafted per day<input className={field} type="number" required min={1} max={50} value={settings.dailyLimit} onChange={e => edit("dailyLimit", e.target.valueAsNumber)} /></label>
        </div>
      </fieldset>}
      {section === "schedule" && <fieldset disabled={busy} className="space-y-3">
        <legend className="font-medium text-foreground">Employer scan windows (Dublin time)</legend>
        {windows.map(({ start, end, label }) => <div key={start}>
          <p className="text-muted">{label}</p>
          <div className="grid grid-cols-2 gap-4">
            <label>Start<input aria-label={label + " start"} className={field} type="time" value={settings[start]} onChange={e => edit(start, e.target.value)} /></label>
            <label>End<input aria-label={label + " end"} className={field} type="time" value={settings[end]} onChange={e => edit(end, e.target.value)} /></label>
          </div>
        </div>)}
        <div className="grid grid-cols-2 gap-4">
          <label>Peak interval (min)<input className={field} type="number" required min={5} max={60} value={settings.peakMinutes} onChange={e => edit("peakMinutes", e.target.valueAsNumber)} /></label>
          <label>Off-peak interval (min)<input className={field} type="number" required min={5} max={1440} value={settings.offPeakMinutes} onChange={e => edit("offPeakMinutes", e.target.valueAsNumber)} /></label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.weekdaysOnly} onChange={e => edit("weekdaysOnly", e.target.checked)} /> Use peak windows on weekdays only</label>
      </fieldset>}
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : section === "drafts" ? "Save document settings" : "Save scan schedule"}</Button>
    </form>}
    {!settings && !error && <p role="status" className="mt-3 text-sm text-muted">Loading job settings…</p>}
    {status && <p role="status" className="mt-3 text-sm text-muted">{status}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
