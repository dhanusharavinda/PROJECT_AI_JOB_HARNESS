"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type SourceResult = { status: string; added: number; fetched?: number; duplicates?: number; reason?: string; warnings: string[] };
type Receipt = { startedAt: string; finishedAt: string | null; employer: SourceResult; linkedin: SourceResult };

function sourceText(source: SourceResult) {
  if (source.status === "disabled" || source.status === "blocked") return source.reason;
  if (source.status === "pending") return "Waiting for employer search";
  if (source.status === "running") return "Searching";
  return `${source.added} new jobs${source.fetched !== undefined ? ` from ${source.fetched} collected` : ""}${source.duplicates ? `, ${source.duplicates} duplicates skipped` : ""}${source.status === "partial" ? ", partial results" : source.status === "failed" ? ", search failed" : ""}`;
}

export function JobPipelineRunner() {
  const router = useRouter();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [configuration, setConfiguration] = useState<{ linkedinEnabled: boolean; tokenSet: boolean; perRunCapUsd: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/job-pipeline", { cache: "no-store", signal: controller.signal }).then(response => response.json()).then(data => {
      if (!controller.signal.aborted) { setReceipt(data.result); setConfiguration(data); if (data.error) setError(data.error); }
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load discovery status. Refresh this page."); });
    return () => controller.abort();
  }, []);
  async function run() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/job-pipeline", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.result?.message ?? data.error ?? "Could not run job discovery.");
      setReceipt(data.result); router.refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not run job discovery."); }
    finally { setBusy(false); }
  }
  return <section aria-label="Run job discovery" className="my-5 space-y-3 border-y border-border py-4">
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" disabled={busy} onClick={() => void run()}>{busy ? "Searching employer boards and LinkedIn…" : "Run pipeline"}</Button>
      <Link href="/config#linkedin-settings" className="text-sm font-medium text-brand-text hover:underline">Discovery settings</Link>
    </div>
    <p className="max-w-prose text-sm text-muted">Search your configured employer career boards and enabled LinkedIn jobs, then add new roles to the inbox after duplicate checks. Hiring posts, email imports and AI evaluation have separate actions.</p>
    {configuration && <p className="text-xs text-muted">Employer search has no Apify charge. {configuration.linkedinEnabled && configuration.tokenSet ? `LinkedIn jobs are enabled, with a $${configuration.perRunCapUsd.toFixed(2)} per-run Apify cap and your saved monthly cap.` : "LinkedIn jobs need an enabled source and saved Apify token in Config."}</p>}
    {receipt && <div aria-live="polite" className="space-y-1 text-sm">
      <p className="text-xs text-muted">{receipt.finishedAt ? "Last run" : "Latest run started"}: {new Date(receipt.finishedAt ?? receipt.startedAt).toLocaleString("en-IE", { timeZone: "Europe/Dublin", dateStyle: "medium", timeStyle: "short" })}</p>
      <p><span className="font-medium">Employer boards:</span> {sourceText(receipt.employer)}</p>
      <p><span className="font-medium">LinkedIn jobs:</span> {sourceText(receipt.linkedin)}</p>
      {[...receipt.employer.warnings, ...receipt.linkedin.warnings].map((message, index) => <p key={index} className="text-muted">{message}</p>)}
    </div>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
