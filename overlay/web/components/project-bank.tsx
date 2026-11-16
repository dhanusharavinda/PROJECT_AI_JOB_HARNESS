"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";

export type BankProject = { name: string; domain: string; tech: string; description: string; evidence: string; url?: string };
type EditorProject = BankProject & { key: string };
const editable = (entry: BankProject): EditorProject => ({ ...entry, key: crypto.randomUUID() });
const inputClass = "mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current disabled:opacity-60";

export function ProjectBank() {
  const [entries, setEntries] = useState<EditorProject[] | null>(null);
  const [maxProjects, setMaxProjects] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const id = useId();
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch("/api/project-bank", { signal: controller.signal }).then(async response => {
      const loaded = await response.json();
      if (!response.ok) throw new Error(loaded.error);
      if (!controller.signal.aborted) {
        setEntries(loaded.entries.map(editable));
        setMaxProjects(loaded.maxProjects);
      }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load projects. Retry below."); });
    return () => controller.abort();
  }, [reload]);

  function update(key: string, field: keyof BankProject, value: string) {
    setEntries(current => current?.map(entry => entry.key === key ? { ...entry, [field]: value } : entry) ?? null);
    setStatus("");
  }

  return <section aria-labelledby="project-bank" className="mt-8 border-t border-border pt-6">
    <h2 id="project-bank" className="font-display text-xl text-landing">Project bank</h2>
    <p id={id + "-help"} className="mt-1 max-w-3xl text-sm text-muted">Add work you can back up. Automatic selection matches your approved projects to each job's domain, tools and responsibilities. Project wording stays exactly as saved.</p>
    {entries !== null && <form className="mt-5 space-y-5" aria-describedby={id + "-help"} onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      setStatus("");
      setError("");
      try {
        const response = await fetch("/api/project-bank", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries: entries.map(({ key, ...entry }) => entry), maxProjects }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setEntries(result.entries.map((entry: BankProject, index: number) => ({ ...entry, key: entries[index]?.key ?? crypto.randomUUID() })));
        setMaxProjects(result.maxProjects);
        setStatus(`Saved ${result.count} projects. Automatic selection can use up to ${result.maxProjects} per CV.`);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Could not save projects.");
      } finally { setBusy(false); }
    }}>
      <label className="block max-w-xs text-sm font-medium">Maximum projects per CV
        <select value={maxProjects} disabled={busy} className={inputClass}
          onChange={event => { setMaxProjects(Number(event.target.value)); setStatus(""); }}>
          {[1, 2, 3, 4, 5].map(number => <option key={number} value={number}>{number} {number === 1 ? "project" : "projects"}</option>)}
        </select>
      </label>
      {entries.length === 0 && <p className="text-sm text-muted">Your bank is empty. Add a project to enable automatic matching. Until then, CVs use projects from your master CV.</p>}
      <div className="space-y-6">
        {entries.map((entry, index) => <fieldset key={entry.key} disabled={busy} className="min-w-0 rounded-lg bg-surface p-4 sm:p-5">
          <legend className="px-1 text-sm font-medium">{entry.name || `New project ${index + 1}`}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">Project name
              <input required maxLength={120} value={entry.name} className={inputClass} autoComplete="off"
                onChange={event => update(entry.key, "name", event.target.value)} />
            </label>
            <label className="block text-sm">Domain <span className="text-muted">(optional)</span>
              <input maxLength={120} value={entry.domain} className={inputClass} placeholder="Healthcare, fintech, education"
                onChange={event => update(entry.key, "domain", event.target.value)} />
            </label>
            <label className="block text-sm sm:col-span-2">Tools and technologies
              <input required maxLength={180} value={entry.tech} className={inputClass} placeholder="Tools you actually used"
                onChange={event => update(entry.key, "tech", event.target.value)} />
            </label>
            <label className="block text-sm sm:col-span-2">Your contribution and outcome
              <textarea required rows={3} maxLength={500} value={entry.description} className={inputClass}
                placeholder="What you built, your role, and outcomes you can substantiate"
                onChange={event => update(entry.key, "description", event.target.value)} />
            </label>
            <label className="block text-sm sm:col-span-2">Evidence notes <span className="text-muted">(optional)</span>
              <textarea rows={2} maxLength={1000} value={entry.evidence} className={inputClass}
                placeholder="A demo, evaluation, repository or result that supports your contribution"
                onChange={event => update(entry.key, "evidence", event.target.value)} />
              <span className="mt-1 block text-xs text-muted">Used to assess relevance. These notes are not added to the CV.</span>
            </label>
            <label className="block text-sm sm:col-span-2">Evidence link <span className="text-muted">(optional, HTTPS)</span>
              <input type="url" maxLength={2048} value={entry.url ?? ""} className={inputClass} placeholder="https://"
                onChange={event => update(entry.key, "url", event.target.value)} />
            </label>
          </div>
          <Button type="button" variant="ghost" size="sm" className="mt-3" aria-label={`Remove ${entry.name || "new project"}`}
            onClick={() => { setEntries(current => current?.filter(value => value.key !== entry.key) ?? null); setStatus("Project removed from this draft. Save projects to apply."); }}>
            Remove project
          </Button>
        </fieldset>)}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" disabled={busy || entries.length >= 30} onClick={() => {
          setEntries(current => [...(current ?? []), editable({ name: "", domain: "", tech: "", description: "", evidence: "", url: "" })]);
          setStatus("");
        }}>Add project</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save projects"}</Button>
      </div>
      <p className="text-xs text-muted">Saved changes apply to future CVs. Existing PDFs keep their original selection receipt.</p>
    </form>}
    {!error && entries === null && <p role="status" className="mt-3 text-sm text-muted">Loading projects…</p>}
    {error && <div className="mt-3 text-sm"><p role="alert" className="text-red-700 dark:text-rose-300">{error}</p>
      {entries === null && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setReload(value => value + 1)}>Retry</Button>}
    </div>}
    {status && <p role="status" className="mt-3 text-sm text-muted">{status}</p>}
  </section>;
}
