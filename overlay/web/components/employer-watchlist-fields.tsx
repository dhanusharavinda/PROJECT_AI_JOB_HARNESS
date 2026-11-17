"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const fields = { titles: "Include job titles", excludedTitles: "Exclude job titles", locations: "Allow locations", excludedLocations: "Block locations" };
type Key = keyof typeof fields;
const keys = Object.keys(fields) as Key[];
const empty = { titles: "", excludedTitles: "", locations: "", excludedLocations: "" };

export function EmployerWatchlistFields() {
  const [revision, setRevision] = useState("");
  const [text, setText] = useState(empty);
  const [count, setCount] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/career-sites", { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (controller.signal.aborted) return;
      setRevision(data.revision); setCount(data.companies);
      setText(Object.fromEntries(keys.map(key => [key, data.filters[key].join("\n")])) as Record<Key, string>);
      setError(""); setMessage("");
    }).catch(failure => { if (!controller.signal.aborted) setError(failure.message || "Could not load the watchlist."); });
    return () => controller.abort();
  }, [reload]);

  async function save() {
    setBusy(true); setMessage(""); setError("");
    try {
      const filters = Object.fromEntries(keys.map(key => [key, text[key].split(/\r?\n/).map(line => line.trim()).filter(Boolean)]));
      const response = await fetch("/api/career-sites", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters, revision }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setRevision(data.revision); setMessage("Employer watchlist filters saved.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save watchlist."); }
    finally { setBusy(false); }
  }
  return <details className="rounded-md border border-border p-3">
    <summary className="cursor-pointer text-sm font-medium">Watchlist search terms{count !== undefined ? " (" + count + " companies)" : ""}</summary>
    <p className="my-3 text-xs text-muted">These filters apply to the active Career Ops watchlist, including scheduled employer scans. Enter one term per line.</p>
    <fieldset disabled={!revision || busy} className="grid gap-4 sm:grid-cols-2">{keys.map(key => <label key={key} className="text-sm font-medium">{fields[key]}
      <textarea rows={3} value={text[key]} onChange={event => { setText({ ...text, [key]: event.target.value }); setMessage(""); }}
        className="mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm" /></label>)}</fieldset>
    <Button type="button" className="mt-3" variant="outline" disabled={!revision || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save watchlist filters"}</Button>
    {message && <p className="mt-2 text-xs text-muted" role="status">{message}</p>}
    {error && <div className="mt-2 space-y-1 text-xs"><p role="alert" className="text-red-700 dark:text-rose-300">{error}</p><button type="button" className="font-medium text-brand-text hover:underline" onClick={() => setReload(value => value + 1)}>Reload watchlist filters</button></div>}
  </details>;
}
