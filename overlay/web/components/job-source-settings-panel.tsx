"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { EmployerWatchlistFields } from "@/components/employer-watchlist-fields";
import { Button } from "@/components/ui/button";

type ActorValue = string | string[] | number | boolean;
type Broad = { enabled: boolean; scheduled: boolean; limit: number; platforms: string[]; sinceDays: number; maxMinutes: number | null;
  intervalMinutes: number | null; maxBoardsPerPlatform: number | null; experienceLevels: string[] };
const bandLabels = [["internship", "Internship"], ["entry", "Entry level"], ["associate", "Associate"], ["mid", "Mid level"], ["senior", "Senior"], ["director", "Director"], ["executive", "Executive"]];
type Settings = { broad: Broad; mode: "all" | "pick"; employer: { enabled: boolean; limit: number; experienceLevels: string[] }; fantastic: { enabled: boolean; input: Record<string, ActorValue> } };
type Field = { key: string; label: string; type: string; group?: string; min?: number; max?: number; choices?: string[] };
const control = "mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-brand/50";
const caption = "block text-sm font-medium text-foreground";
const toggleLabel = "flex items-start gap-2 text-sm text-foreground";
const lineList = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

export function JobSourceSettingsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [fields, setFields] = useState<Field[]>([]);
  const [listText, setListText] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/job-pipeline", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.settings) throw new Error(data.error || "Could not load job sources.");
        if (controller.signal.aborted) return;
        setSettings(data.settings); setFields(data.fantasticFields); setPlatforms(data.broadPlatforms);
        setListText(Object.fromEntries(Object.entries(data.settings.fantastic.input)
          .filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, (value as string[]).join("\n")])));
        if (data.repair) setError("Saved job sources could not be read. Review the settings below and save to repair them.");
      }).catch(failure => { if (!controller.signal.aborted) setError(failure.message || "Could not load job sources."); });
    return () => controller.abort();
  }, []);

  function edit(next: Settings) { setSettings(next); setStatus(""); setError(""); }
  function editBroad<K extends keyof Broad>(key: K, value: Broad[K]) {
    if (settings) edit({ ...settings, broad: { ...settings.broad, [key]: value } });
  }
  function updateField(key: string, value?: ActorValue) {
    if (!settings) return;
    const input = { ...settings.fantastic.input };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete input[key];
    else input[key] = value;
    edit({ ...settings, fantastic: { ...settings.fantastic, input } });
  }
  function renderField(field: Field) {
    if (!settings) return null;
    const value = settings.fantastic.input[field.key];
    const id = "fantastic-" + field.key;
    if (field.type === "boolean") return <label className={toggleLabel} key={id}><input type="checkbox" checked={value === true}
      onChange={event => updateField(field.key, event.target.checked)} />{field.label}</label>;
    if (field.type === "choices" && field.choices) {
      const chosen = Array.isArray(value) ? value : [];
      const options = field.choices.map(choice => <label key={choice} className={toggleLabel}>
        <input type="checkbox" checked={chosen.includes(choice)} onChange={event => updateField(field.key,
          event.target.checked ? [...chosen, choice] : chosen.filter(item => item !== choice))} />{choice}</label>);
      return field.choices.length > 10
        ? <details key={id} className="rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium">{field.label} ({chosen.length} selected)</summary>
          <div className="mt-3 grid max-h-56 grid-cols-1 gap-2 overflow-auto sm:grid-cols-2">{options}</div></details>
        : <fieldset key={id}><legend className={caption}>{field.label}</legend><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{options}</div></fieldset>;
    }
    return <label key={id} className={caption}>{field.label}
      {field.type === "list" ? <textarea className={control} rows={2} placeholder="One per line" value={listText[field.key] ?? ""}
        onChange={event => { const raw = event.target.value; setListText(old => ({ ...old, [field.key]: raw })); updateField(field.key, lineList(raw)); }} />
        : field.type === "enum" ? <select className={control} value={typeof value === "string" ? value : field.choices?.[0]} onChange={event => updateField(field.key, event.target.value)}>
          {field.choices?.map(choice => <option key={choice} value={choice}>{({ "1h": "Last hour", "24h": "Last 24 hours", "7d": "Last 7 days", "6m": "Backfill active jobs" } as Record<string, string>)[choice] ?? choice}</option>)}</select>
          : field.type === "integer" ? <input className={control} type="number" min={field.min} max={field.max} required={field.key === "limit"}
            value={typeof value === "number" ? value : ""} onChange={event => updateField(field.key, event.target.value ? event.target.valueAsNumber : undefined)} />
          : <input className={control} type="text" placeholder="YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss" value={typeof value === "string" ? value : ""} onChange={event => updateField(field.key, event.target.value)} />}
    </label>;
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true); setStatus(""); setError("");
    try {
      const response = await fetch("/api/job-pipeline", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save job sources.");
      setSettings(data.settings); setStatus("Job source settings saved.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save job sources."); }
    finally { setSaving(false); }
  }
  return <section id="job-sources" aria-labelledby="job-sources-heading">
    <h2 id="job-sources-heading" className="font-display text-xl text-foreground">Job pipeline sources</h2>
    {!settings && !error && <p className="mt-3 text-sm text-muted">Loading job sources…</p>}
    {settings && <form onSubmit={save} className="mt-4 space-y-6">
      <fieldset disabled={saving} className="space-y-3">
        <legend className="text-sm font-medium">When I run the pipeline</legend>
        <label className={toggleLabel}><input type="radio" name="pipeline-source-mode" checked={settings.mode === "all"} onChange={() => edit({ ...settings, mode: "all" })} /> Run all enabled job sources</label>
        <label className={toggleLabel}><input type="radio" name="pipeline-source-mode" checked={settings.mode === "pick"} onChange={() => edit({ ...settings, mode: "pick" })} /> Let me pick sources each time</label>
      </fieldset>
      <details className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Career Ops employer boards <span className="ml-2 font-normal text-muted">{settings.employer.enabled ? "Enabled" : "Off"}</span></summary>
      <fieldset disabled={saving} className="mt-4 space-y-3">
        <legend className="sr-only">Employer board search settings</legend>
        <label className={toggleLabel}><input type="checkbox" checked={settings.employer.enabled} onChange={event => edit({ ...settings, employer: { ...settings.employer, enabled: event.target.checked } })} /> Include employer boards</label>
        <label className={caption}>Job limit per run<input className={control + " max-w-48"} type="number" min={1} max={5000} required value={settings.employer.limit || ""}
          onChange={event => edit({ ...settings, employer: { ...settings.employer, limit: Number(event.target.value) } })} /></label>
        <fieldset><legend className={caption}>Experience levels</legend><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
          {bandLabels.map(([key, label]) =>
            <label key={key} className={toggleLabel}><input type="checkbox" checked={settings.employer.experienceLevels.includes(key)}
              onChange={event => edit({ ...settings, employer: { ...settings.employer, experienceLevels: event.target.checked
                ? [...settings.employer.experienceLevels, key] : settings.employer.experienceLevels.filter(level => level !== key) } })} />{label}</label>)}
        </div><p className="mt-1 text-xs text-muted">Roles with unspecified seniority stay eligible. Clear all levels to admit any experience.</p></fieldset>
        <EmployerWatchlistFields />
        <Link href="/portals" className="block text-sm font-medium text-brand-text hover:underline">Manage watched companies and check board health</Link>
      </fieldset></details>
      <details className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Career Ops broad ATS directory <span className="ml-2 font-normal text-muted">{settings.broad.enabled ? "Enabled" : "Off for manual runs"}</span></summary>
        <fieldset disabled={saving} className="mt-4 space-y-4"><legend className="sr-only">Broad ATS discovery</legend>
          <label className={toggleLabel}><input type="checkbox" checked={settings.broad.enabled} onChange={event => editBroad("enabled", event.target.checked)} /> Include broad ATS in manual pipeline runs</label>
          <label className={toggleLabel}><input type="checkbox" checked={settings.broad.scheduled} onChange={event => editBroad("scheduled", event.target.checked)} /> Run broad ATS on the worker schedule</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={caption}>Job limit per run<input className={control} type="number" required min={1} max={5000} value={settings.broad.limit || ""} onChange={event => editBroad("limit", Number(event.target.value))} /></label>
            <label className={caption}>Lookback in days<input className={control} type="number" required min={1} max={365} value={settings.broad.sinceDays || ""} onChange={event => editBroad("sinceDays", Number(event.target.value))} /></label>
            <label className={caption}>Maximum boards per platform<input className={control} type="number" min={1} max={100000} placeholder="All boards in the time budget" value={settings.broad.maxBoardsPerPlatform ?? ""} onChange={event => editBroad("maxBoardsPerPlatform", event.target.value === "" ? null : Number(event.target.value))} /></label>
            <label className={caption}>Scan time budget in minutes<input className={control} type="number" min={1} max={60} placeholder="Use worker budget" value={settings.broad.maxMinutes ?? ""} onChange={event => editBroad("maxMinutes", event.target.value === "" ? null : Number(event.target.value))} /></label>
            <label className={caption}>Scheduled interval in minutes<input className={control} type="number" min={30} max={10080} disabled={!settings.broad.scheduled} placeholder="Use worker interval" value={settings.broad.intervalMinutes ?? ""} onChange={event => editBroad("intervalMinutes", event.target.value === "" ? null : Number(event.target.value))} /></label>
          </div>
          <fieldset><legend className={caption}>ATS directories</legend><p className="my-1 text-xs text-muted">Leave all unchecked to search every directory.</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">{platforms.map(platform => <label key={platform} className={toggleLabel}><input type="checkbox" checked={settings.broad.platforms.includes(platform)}
              onChange={event => editBroad("platforms", event.target.checked ? [...settings.broad.platforms, platform] : settings.broad.platforms.filter(id => id !== platform))} />{platform}</label>)}</div></fieldset>
          <fieldset><legend className={caption}>Experience levels</legend><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{bandLabels.map(([key, label]) => <label key={key} className={toggleLabel}>
            <input type="checkbox" checked={settings.broad.experienceLevels.includes(key)} onChange={event => editBroad("experienceLevels", event.target.checked ? [...settings.broad.experienceLevels, key] : settings.broad.experienceLevels.filter(level => level !== key))} />{label}</label>)}</div></fieldset>
          <p className="text-xs text-muted">Uses the employer watchlist’s title and location rules across ATS directories. The time budget limits the full scan. Scheduled scans need an online worker.</p>
        </fieldset></details>
      <details className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Fantastic.jobs career sites <span className="ml-2 font-normal text-muted">{settings.fantastic.enabled ? "Enabled" : "Off"}</span></summary>
      <fieldset disabled={saving} className="mt-4 space-y-4">
        <legend className="sr-only">Fantastic.jobs search settings</legend>
        <label className={toggleLabel}><input type="checkbox" checked={settings.fantastic.enabled} onChange={event => edit({ ...settings, fantastic: { ...settings.fantastic, enabled: event.target.checked } })} /> Include this paid Apify source</label>
        <p className="text-xs text-muted">Enter one title or location per line. A country name searches nationwide. <a className="text-brand-text underline" href="#linkedin-settings">Apify token and spending limits</a></p>
        <div className="grid gap-4 sm:grid-cols-2">{fields.filter(field => !field.group).map(renderField)}</div>
        {[...new Set(fields.map(field => field.group).filter(Boolean))].map(group => <details key={group} className="rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">{group}</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">{fields.filter(field => field.group === group).map(renderField)}</div></details>)}
      </fieldset></details>
      <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save job sources"}</Button>
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
