"use client";

import { useEffect, useId, useState } from "react";
import { useJobs } from "@/components/jobs/job-store";
import { Button } from "@/components/ui/button";
import type { BankProject } from "@/components/project-bank";

type ReceiptProject = { name: string; reason: string; jdQuote: string | null; projectQuote: string | null; basis: string; project: BankProject };
type Receipt = { mode: string; provider: string; model: string | null; generatedAt: string; pdfFile: string; maxProjects: number; projects: ReceiptProject[] };
type Bank = { entries: BankProject[]; maxProjects: number; selection: { mode: "auto" | "manual"; projects: string[] };
  selectionError: string; receipt: Receipt | null; receiptMatchesSettings: boolean; receiptMatchesPdf: boolean };

export function ProjectPicker({ report, company }: { report: string; company: string }) {
  const [bank, setBank] = useState<Bank | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const { jobs, startJob } = useJobs();
  const id = useId();
  const reportJobs = jobs.filter(job => job.kind === "pdf" && Number(job.input) === Number(report));
  const running = reportJobs.some(job => job.status === "running");
  const completedAt = Math.max(0, ...reportJobs.map(job => job.endedAt ?? 0));

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch("/api/project-bank?report=" + encodeURIComponent(report), { signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!controller.signal.aborted) {
        setBank(result);
        setMode(result.selection.mode);
        setChosen(result.selection.projects);
        setStatus("");
      }
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load the project bank."); });
    return () => controller.abort();
  }, [report, completedAt, reload]);

  async function generate() {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/project-bank", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report, mode, projects: mode === "auto" ? [] : chosen }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const job = startJob({ title: `CV PDF · ${company}`, subtitle: mode === "auto" ? "matching approved projects to this job" : "with your manual project selection",
        kind: "pdf", input: report, page: `/pipeline/${report}` });
      if (!job) throw new Error("Selection saved. The CV job could not start. Retry generation.");
      setStatus("Generating CV. The receipt will update after the PDF passes its checks.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the selection.");
    } finally { setBusy(false); }
  }

  const receipt = bank?.receipt;
  return <div className="w-full min-w-0 text-sm">
    <Button type="button" variant="outline" size="sm" disabled={busy} aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(value => !value)}>CV projects{receipt ? ` (${receipt.projects.length})` : ""}</Button>
    {receipt && !expanded && <p className="mt-2 max-w-3xl text-xs text-muted">
      Last generated CV: {receipt.projects.length ? receipt.projects.map(project => project.name).join(", ") : "no projects"}.
      {!bank?.receiptMatchesPdf ? " Saved PDF no longer matches this receipt." : !bank.receiptMatchesSettings ? " Settings changed since this CV." : ""}
    </p>}
    {expanded && <div id={id} className="mt-3 space-y-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
      {!bank && !error && <p role="status" className="text-muted">Loading projects…</p>}
      {bank && <>
        <section aria-labelledby={id + "-receipt"}>
          <h3 id={id + "-receipt"} className="font-medium">Last generated CV</h3>
          {receipt ? <>
            <p className="mt-1 text-xs text-muted">
              {receipt.mode === "auto" ? "Automatic project selection" : receipt.mode === "manual" ? "Manual project selection" : "Master CV projects"}.
              {" "}Tailored with {receipt.provider}{receipt.model ? ` (${receipt.model})` : ""}.
              {" "}{new Date(receipt.generatedAt).toLocaleString()}.
            </p>
            {!bank.receiptMatchesPdf && <p className="mt-2 text-sm">The saved PDF has changed or is unavailable. This receipt describes the earlier generation.</p>}
            {!bank.receiptMatchesSettings && <p className="mt-2 text-sm">The bank or selection settings have changed. Generate a new CV to apply them.</p>}
            {receipt.projects.length ? <ul className="mt-3 space-y-4">
              {receipt.projects.map((entry, index) => <li key={entry.name + index}>
                <p className="font-medium">{entry.name}{entry.project?.domain ? ` · ${entry.project.domain}` : ""}</p>
                <p className="mt-1">{entry.reason}</p>
                <details className="mt-1 text-sm">
                  <summary className="cursor-pointer text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">View saved evidence</summary>
                  <div className="mt-2 space-y-2">
                    {entry.jdQuote && <div><p className="text-xs font-medium">Exact job-description quote</p><blockquote className="mt-1 whitespace-pre-wrap">{entry.jdQuote}</blockquote></div>}
                    {entry.projectQuote && <div><p className="text-xs font-medium">Exact approved-project quote</p><blockquote className="mt-1 whitespace-pre-wrap">{entry.projectQuote}</blockquote></div>}
                    {entry.basis === "manual" && <p className="text-muted">Candidate override. No AI relevance claim is made for this choice.</p>}
                    <p>{entry.project?.tech}</p>
                    <p>{entry.project?.description}</p>
                    {entry.project?.url && <a className="underline underline-offset-4" href={entry.project.url} target="_blank" rel="noreferrer">Project evidence</a>}
                  </div>
                </details>
              </li>)}
            </ul> : <p className="mt-2 text-muted">This CV was generated without projects.</p>}
          </> : <p className="mt-1 text-muted">No selection receipt yet. Generate a CV to see the actual projects used, their relevance and the supporting quotes.</p>}
        </section>
        <fieldset disabled={busy || running} className="min-w-0 space-y-3">
          <legend className="mb-2 font-medium">Projects for the next CV</legend>
          {bank.selectionError && <p role="alert" className="text-red-700 dark:text-rose-300">{bank.selectionError}</p>}
          <label className="flex items-start gap-2">
            <input type="radio" name={id + "-mode"} value="auto" checked={mode === "auto"} className="mt-1"
              onChange={() => { setMode("auto"); setStatus(""); }} />
            <span>Automatic matching<span className="block text-xs text-muted">AI selects up to {bank.maxProjects} approved projects using this job description during the normal CV tailoring run.</span></span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name={id + "-mode"} value="manual" checked={mode === "manual"} className="mt-1"
              onChange={() => { setMode("manual"); setStatus(""); }} />
            <span>Choose manually<span className="block text-xs text-muted">Your checked projects override automatic matching. No checked projects means omit the projects section.</span></span>
          </label>
          {mode === "manual" && <>
            <p className="text-xs text-muted">{chosen.length} of {bank.maxProjects} project slots selected. Selection order controls CV order.</p>
            {bank.entries.length ? <div className="max-h-96 space-y-3 overflow-y-auto pr-2">
              {bank.entries.map(entry => <label key={entry.name} className="flex items-start gap-2">
                <input type="checkbox" checked={chosen.includes(entry.name)} className="mt-1"
                  disabled={chosen.length >= bank.maxProjects && !chosen.includes(entry.name)}
                  onChange={event => setChosen(current => event.target.checked ? [...current, entry.name] : current.filter(value => value !== entry.name))} />
                <span className="min-w-0">
                  <span className="font-medium">{chosen.includes(entry.name) ? `${chosen.indexOf(entry.name) + 1}. ` : ""}{entry.name}</span>
                  <span className="block text-xs text-muted">{[entry.domain, entry.tech].filter(Boolean).join(" · ")}</span>
                  <span className="mt-1 block text-sm">{entry.description}</span>
                </span>
              </label>)}
            </div> : <p className="text-muted">There are no approved projects to choose.</p>}
          </>}
          {!bank.entries.length && <p className="text-muted">Automatic mode uses your master CV until you add projects to the bank.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" onClick={() => void generate()}>{running ? "Generating…" : "Generate CV"}</Button>
            <a className="text-xs underline underline-offset-4" href="/config#project-bank">Edit project bank and limit</a>
          </div>
        </fieldset>
      </>}
    </div>}
    {error && <div className="mt-2 text-sm"><p role="alert" className="text-red-700 dark:text-rose-300">{error}</p>
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setReload(value => value + 1)}>Reload projects</Button></div>}
    {status && <p role="status" className="mt-2 text-xs text-muted">{status}</p>}
  </div>;
}
