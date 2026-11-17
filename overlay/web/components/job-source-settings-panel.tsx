"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { EmployerWatchlistFields } from "@/components/employer-watchlist-fields";
import { Button } from "@/components/ui/button";

type ActorValue = string | string[] | number | boolean;
type Broad = { enabled: boolean; scheduled: boolean; limit: number; platforms: string[]; sinceDays: number; maxMinutes: number | null;
  intervalMinutes: number | null; maxBoardsPerPlatform: number | null; experienceLevels: string[] };
const bandLabels = [["internship", "Internship"], ["entry", "Entry level"], ["associate", "Associate"], ["mid", "Mid level"], ["senior", "Senior"], ["director", "Director"], ["executive", "Executive"]];
type Board = { enabled: boolean; scheduled: boolean; intervalMinutes: number; experienceLevels: string[]; input: Record<string, ActorValue> };
type ActorId = "fantastic" | "irishjobs" | "indeed";
type Settings = { irishjobs: Board; indeed: Board; broad: Broad; mode: "all" | "pick"; employer: { enabled: boolean; limit: number; experienceLevels: string[] }; fantastic: { enabled: boolean; input: Record<string, ActorValue> } };
type Field = { key: string; label: string; type: string; group?: string; min?: number; max?: number; required?: boolean; choices?: (string | number)[] };
const control = "mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-brand/50";
const caption = "block text-sm font-medium text-foreground";
const toggleLabel = "flex items-start gap-2 text-sm text-foreground";
const lineList = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

export function JobSourceSettingsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [originalBroad, setOriginalBroad] = useState<Pick<Broad, "enabled" | "scheduled"> | null>(null);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [fields, setFields] = useState<Record<ActorId, Field[]>>({ fantastic: [], irishjobs: [], indeed: [] });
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
        setSettings(data.settings);
        setOriginalBroad({ enabled: data.settings.broad.enabled, scheduled: data.settings.broad.scheduled });
        setFields({ fantastic: data.fantasticFields, irishjobs: data.irishjobsFields, indeed: data.indeedFields });
        setPlatforms(data.broadPlatforms);
        const lists: Record<string, string> = {};
        for (const source of ["fantastic", "irishjobs", "indeed"] as const) {
          for (const [key, value] of Object.entries(data.settings[source].input)) {
            if (Array.isArray(value)) lists[source + "-" + key] = value.join("\n");
          }
        }
        setListText(lists);
        if (data.repair) setError("Saved job sources could not be read. Review the settings below and save to repair them.");
      }).catch(failure => { if (!controller.signal.aborted) setError(failure.message || "Could not load job sources."); });
    function updateModes(event: Event) {
      const modes = (event as CustomEvent<Pick<Broad, "enabled" | "scheduled">>).detail;
      setOriginalBroad(modes);
      setSettings(current => current && ({ ...current, broad: { ...current.broad, ...modes } }));
    }
    window.addEventListener("harness-broad-switch", updateModes);
    return () => { controller.abort(); window.removeEventListener("harness-broad-switch", updateModes); };
  }, []);

  function edit(next: Settings) { setSettings(next); setStatus(""); setError(""); }
  function editBroad<K extends keyof Broad>(key: K, value: Broad[K]) {
    if (settings) edit({ ...settings, broad: { ...settings.broad, [key]: value } });
  }
  function updateField(source: ActorId, key: string, value?: ActorValue) {
    if (!settings) return;
    const input = { ...settings[source].input };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete input[key];
    else input[key] = value;
    edit({ ...settings, [source]: { ...settings[source], input } });
  }
  function renderField(source: ActorId, field: Field) {
    if (!settings) return null;
    const value = settings[source].input[field.key];
    const id = source + "-" + field.key;
    const required = field.required || (source === "fantastic" && (field.key === "limit" || field.key === "timeRange"));
    if (field.type === "boolean") return <label className={toggleLabel} key={id}><input type="checkbox" checked={value === true}
      onChange={event => updateField(source, field.key, event.target.checked)} />{field.label}</label>;
    if (field.type === "choices" && field.choices) {
      const chosen = Array.isArray(value) ? value : [];
      const options = field.choices.map(String).map(choice => <label key={choice} className={toggleLabel}>
        <input type="checkbox" checked={chosen.includes(choice)} onChange={event => updateField(source, field.key,
          event.target.checked ? [...chosen, choice] : chosen.filter(item => item !== choice))} />{choice}</label>);
      return field.choices.length > 10
        ? <details key={id} className="rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium">{field.label} ({chosen.length} selected)</summary>
          <div className="mt-3 grid max-h-56 grid-cols-1 gap-2 overflow-auto sm:grid-cols-2">{options}</div></details>
        : <fieldset key={id}><legend className={caption}>{field.label}</legend><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{options}</div></fieldset>;
    }
    return <label key={id} className={caption}>{field.label}
      {field.type === "list" ? <textarea className={control} rows={2} placeholder="One per line" value={listText[id] ?? ""}
        onChange={event => { const raw = event.target.value; setListText(old => ({ ...old, [id]: raw })); updateField(source, field.key, lineList(raw)); }} />
        : field.type === "enum" || field.type === "number-enum" ? <select className={control} required={required} value={typeof value === "string" || typeof value === "number" ? value : ""}
          onChange={event => updateField(source, field.key, event.target.value === "" ? undefined : field.type === "number-enum" ? Number(event.target.value) : event.target.value)}>
          {!required && <option value="">Actor default</option>}
          {field.choices?.map(choice => <option key={choice} value={choice}>{({ "1h": "Last hour", "24h": "Last 24 hours", "7d": "Last 7 days", "6m": "Backfill active jobs" } as Record<string, string>)[choice] ?? choice}</option>)}</select>
          : field.type === "integer" ? <input className={control} type="number" min={field.min} max={field.max} required={required}
            value={typeof value === "number" ? value : ""} onChange={event => updateField(source, field.key, event.target.value ? event.target.valueAsNumber : undefined)} />
          : <input className={control} type="text" maxLength={field.max} required={required} placeholder={field.type === "date" ? "YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss" : undefined}
            value={typeof value === "string" ? value : ""} onChange={event => updateField(source, field.key, event.target.value)} />}
    </label>;
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true); setStatus(""); setError("");
    try {
      const response = await fetch("/api/job-pipeline", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ section: "options", settings, originalBroad }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save job sources.");
      setSettings(data.settings); setOriginalBroad({ enabled: data.settings.broad.enabled, scheduled: data.settings.broad.scheduled });
      setStatus("Job source settings saved.");
      window.dispatchEvent(new Event("harness-discovery-saved"));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save job sources."); }
    finally { setSaving(false); }
  }
  function actorFields(source: ActorId) {
    const options = fields[source];
    return <>
      <div className="grid gap-4 sm:grid-cols-2">{options.filter(field => !field.group).map(field => renderField(source, field))}</div>
      {[...new Set(options.map(field => field.group).filter(Boolean))].map(group => <details key={group} className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">{group}</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">{options.filter(field => field.group === group).map(field => renderField(source, field))}</div></details>)}
    </>;
  }
  return <section aria-labelledby="job-sources-heading">
    <h2 id="job-sources-heading" className="font-display text-xl text-foreground">Job search settings</h2>
    {!settings && !error && <p className="mt-3 text-sm text-muted">Loading job sources…</p>}
    {settings && <form onSubmit={save} className="mt-4 space-y-6">
      <fieldset disabled={saving} className="space-y-3">
        <legend className="text-sm font-medium">When I run the pipeline</legend>
        <label className={toggleLabel}><input type="radio" name="pipeline-source-mode" checked={settings.mode === "all"} onChange={() => edit({ ...settings, mode: "all" })} /> Run all enabled job sources</label>
        <label className={toggleLabel}><input type="radio" name="pipeline-source-mode" checked={settings.mode === "pick"} onChange={() => edit({ ...settings, mode: "pick" })} /> Let me pick sources each time</label>
      </fieldset>
      <details id="employer-options" className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Career Ops employer boards</summary>
      <fieldset disabled={saving} className="mt-4 space-y-3">
        <legend className="sr-only">Employer board search settings</legend>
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
      <details id="broad-options" className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Career Ops broad ATS directory</summary>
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
      <details id="fantastic-options" className="border-t border-border pt-4"><summary className="cursor-pointer text-sm font-semibold">Fantastic.jobs career sites</summary>
      <fieldset disabled={saving} className="mt-4 space-y-4">
        <legend className="sr-only">Fantastic.jobs search settings</legend>
        <p className="text-xs text-muted">Enter one title or location per line. A country name searches nationwide. <a className="text-brand-text underline" href="#linkedin-settings">Apify token and spending limits</a></p>
        {actorFields("fantastic")}
      </fieldset></details>
      {(["irishjobs", "indeed"] as const).map(source => {
        const board = settings[source];
        const name = source === "irishjobs" ? "IrishJobs" : "Indeed Ireland";
        function updateBoard(change: Partial<Board>) { if (settings) edit({ ...settings, [source]: { ...board, ...change } }); }
        return <details key={source} id={source + "-options"} className="border-t border-border pt-4">
          <summary className="cursor-pointer text-sm font-semibold">{name}</summary>
          <fieldset disabled={saving} className="mt-4 space-y-4">
            <legend className="sr-only">{name} settings</legend>
            {actorFields(source)}
            <fieldset><legend className={caption}>Eligible experience levels</legend>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{bandLabels.map(([key, label]) =>
                <label key={key} className={toggleLabel}><input type="checkbox" checked={board.experienceLevels.includes(key)}
                  onChange={event => updateBoard({ experienceLevels: event.target.checked ? [...board.experienceLevels, key] : board.experienceLevels.filter(level => level !== key) })} />{label}</label>)}</div>
              <p className="mt-1 text-xs text-muted">Local filter after collection. Clear all levels to admit any experience.</p></fieldset>
            <label className={toggleLabel}><input type="checkbox" checked={board.scheduled} onChange={event => updateBoard({ scheduled: event.target.checked })} />
              Run {name} on a schedule when its source switch is on</label>
            <label className={caption}>Time between scheduled runs (minutes)<input className={control + " max-w-48"} type="number" required min={30} max={1440}
              disabled={!board.scheduled} value={board.intervalMinutes || ""} onChange={event => updateBoard({ intervalMinutes: Number(event.target.value) })} /></label>
            <p className="text-xs text-muted">Scheduled runs use Apify credits while the worker is online.</p>
          </fieldset>
        </details>;
      })}
      <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save job sources"}</Button>
      {status && <p role="status" className="text-sm text-muted">{status}</p>}
    </form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
