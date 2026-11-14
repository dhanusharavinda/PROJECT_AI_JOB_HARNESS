"use client";

import { useState } from "react";
import { useJobs } from "@/components/jobs/job-store";
import { Button } from "@/components/ui/button";

export function ProjectPicker({ report, company }: { report: string; company: string }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { startJob } = useJobs();

  async function open() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/project-bank?report=" + encodeURIComponent(report));
      if (!response.ok) throw new Error();
      const bank = await response.json();
      const available = String(bank.text).split("\n").map(line => line.split("|")[0].trim()).filter(Boolean);
      setNames(available);
      setChosen((Array.isArray(bank.projects) ? bank.projects : []).filter((name: string) => available.includes(name)));
    } catch {
      setError("Could not load the project bank.");
    } finally { setBusy(false); }
  }

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/project-bank", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report, projects: chosen }) });
      if (!response.ok) throw new Error((await response.json()).error);
      startJob({ title: `CV PDF · ${company}`, subtitle: "with your project selection", kind: "pdf", input: report, page: `/pipeline/${report}` });
      setNames(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the selection.");
    } finally { setBusy(false); }
  }

  return <span className="inline-flex flex-col gap-2 text-xs">
    <Button type="button" variant="outline" size="sm" disabled={busy} aria-expanded={names !== null}
      onClick={() => { if (names) setNames(null); else void open(); }}>Choose CV projects</Button>
    {names && <span className="space-y-2 rounded-lg border border-border p-3">
      {names.length ? <>
        <span className="block text-muted">Choose up to three. Leave all unchecked for automatic matching.</span>
        {names.map(name => <label key={name} className="flex items-center gap-2">
          <input type="checkbox" checked={chosen.includes(name)} disabled={busy || chosen.length >= 3 && !chosen.includes(name)}
            onChange={event => setChosen(current => event.target.checked ? [...current, name] : current.filter(value => value !== name))} />
          {name}
        </label>)}
        <Button type="button" size="sm" disabled={busy} onClick={() => void generate()}>Generate CV</Button>
      </> : <a className="underline" href="/config#project-bank">Add projects in Config</a>}
    </span>}
    {error && <span role="alert" className="text-rose-300">{error}</span>}
  </span>;
}
