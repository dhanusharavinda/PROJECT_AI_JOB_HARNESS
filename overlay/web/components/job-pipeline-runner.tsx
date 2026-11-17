"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type SourceResult = { status: string; added: number; fetched?: number; eligible?: number; duplicates?: number; rejected?: number; limited?: number; resultLimitReached?: boolean; reasons?: Record<string, number>; scannedBoards?: number; availableBoards?: number; checkpointAvailable?: boolean; invalid?: number; sourceStatus?: Record<string, string>; reason?: string; warnings?: string[] };
type Usage = { estimatedUsd: number; costBasis: string; modelTokens: number; actorRuns: number; reportedUsd: number; estimatedOnlyUsd: number; actors?: { actor: string; reported: boolean }[] };
type Evaluation = {jobs: number; scored: number; pending: number; calls: number; unmetered: number; tokens: number; cached: number};
type Receipt = { label?: string; evaluation?: Evaluation; startedAt: string; finishedAt: string | null; employer?: SourceResult; broad?: SourceResult; linkedin?: SourceResult; fantastic?: SourceResult; irishjobs?: SourceResult; indeed?: SourceResult; sources?: Record<string, SourceResult>; usage?: Usage };
type Source = { id: string; label: string; enabled: boolean; paid: boolean };
type Configuration = { sources: Source[]; tokenSet: boolean; perRunCapUsd: number; settings: { mode: string } };
const labels: Record<string, string> = { employer: "Career Ops employer boards", broad: "Career Ops broad ATS", linkedin: "LinkedIn Jobs", fantastic: "Fantastic.jobs career sites", irishjobs: "IrishJobs", indeed: "Indeed Ireland" };
const money = (value: number) => new Intl.NumberFormat("en-IE", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
const when = (value: string) => new Date(value).toLocaleString("en-IE", { timeZone: "Europe/Dublin", dateStyle: "medium", timeStyle: "short" });

function sourceText(source: SourceResult) {
  if (["disabled", "blocked", "skipped", "unselected"].includes(source.status)) return source.reason || source.status;
  if (source.status === "pending") return "Waiting";
  if (source.status === "running") return "Searching";
  const counts = [
    source.scannedBoards === undefined ? "" : source.scannedBoards + (source.availableBoards === undefined ? "" : " of " + source.availableBoards) + " boards scanned",
    source.fetched === undefined ? "" : source.fetched + " collected",
    source.resultLimitReached ? "collection limit reached" : "",
    source.invalid ? source.invalid + " unusable records" : "",
    source.eligible === undefined ? "" : source.eligible + " eligible",
    source.duplicates === undefined ? "" : source.duplicates + " duplicates",
    source.rejected ? source.rejected + " filtered out" : "",
    source.limited ? source.limited + " above the source limit" : "",
    source.added + " new",
    source.status === "failed" ? "search failed" : source.status === "partial" ? "partial results" : "",
  ];
  return counts.filter(Boolean).join(", ");
}

function usageText(usage: Usage | undefined) {
  if (!usage) return "Usage was not recorded for this run.";
  const amount = money(usage.estimatedUsd);
  const extraPlatformUsage = usage.actors?.some(call => !call.reported &&
    (call.actor === "blackfalcondata/irishjobs-scraper" || call.actor === "kaix/indeed-scraper"));
  const pending = (usd: number) => extraPlatformUsage ? money(usd) + " reserved (platform usage can be extra)" : "up to " + money(usd);
  let cost = amount + " reported";
  if (usage.costBasis === "upper-bound") cost = pending(usage.estimatedUsd);
  if (usage.costBasis === "mixed") cost = money(usage.reportedUsd) + " reported + " + pending(usage.estimatedOnlyUsd);
  return "Collection · " + cost + " · " + usage.modelTokens.toLocaleString("en-IE") + " model tokens · " + usage.actorRuns + " Apify " + (usage.actorRuns === 1 ? "run" : "runs");
}

function evaluationText(value: Evaluation) {
  const done = value.jobs - value.scored - value.pending;
  return "Fit evaluation · " + value.scored + " scored, " + value.pending + " pending"
    + (done ? ", " + done + " need review or skipped" : "") + " · " + value.tokens.toLocaleString("en-IE") + " reported tokens"
    + (value.cached ? " (" + value.cached.toLocaleString("en-IE") + " cached input)" : "")
    + (value.unmetered ? " + " + value.unmetered + " calls without token totals" : "")
    + (value.calls ? ". Codex billing amount unavailable." : ".");
}

function sourceEntries(receipt: Receipt) {
  if (receipt.sources) return Object.entries(receipt.sources);
  return (["employer", "broad", "linkedin", "fantastic", "irishjobs", "indeed"] as const).flatMap(id => receipt[id] ? [[id, receipt[id]] as const] : []);
}

export function JobPipelineRunner() {
  const router = useRouter();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [history, setHistory] = useState<Receipt[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/job-pipeline", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (Array.isArray(data.history)) setHistory(data.history);
        setReceipt(data.result);
        if (data.error || !data.sources) throw new Error(data.error || "Could not load discovery status.");
        setConfiguration(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load discovery status.");
      }
    }
    void load();
    const timer = window.setInterval(() => { void load(); }, busy ? 5000 : 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [busy]);

  const pick = configuration?.settings.mode === "pick";
  const enabled = configuration?.sources.filter(source => source.enabled) ?? [];
  const selected = pick ? enabled.filter(source => picked.includes(source.id)) : enabled;
  const paid = selected.filter(source => source.paid).length;
  async function run() {
    if (busy || !selected.length) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/job-pipeline", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pick ? { sources: selected.map(source => source.id) } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.result?.message ?? data.error ?? "Could not run job discovery.");
      setReceipt(data.result);
      if (Array.isArray(data.history)) setHistory(data.history);
      router.refresh();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not run job discovery."); }
    finally { setBusy(false); }
  }
  return <section aria-label="Run job discovery" className="my-5 space-y-3 border-y border-border py-4">
    {pick && <fieldset disabled={busy} className="space-y-2"><legend className="text-sm font-medium">Sources for this run</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">{enabled.map(source => <label key={source.id} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={picked.includes(source.id)} onChange={event => setPicked(old => event.target.checked ? [...old, source.id] : old.filter(id => id !== source.id))} />{source.label}</label>)}</div></fieldset>}
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" disabled={busy || !selected.length} onClick={() => void run()}>{busy ? "Searching job sources…" : "Run pipeline"}</Button>
      <Link href="/config#job-sources" className="text-sm font-medium text-brand-text hover:underline">Job source settings</Link>
    </div>
    {configuration && <div className="space-y-1 text-xs text-muted">
      {!enabled.length ? <p>Enable a job source in Config to start.</p> : !pick && <p>Enabled sources: {enabled.map(source => source.label).join(", ")}.</p>}
      {selected.length > 0 && <p>{paid > 0 ? "Actor charge limits total " + money(paid * configuration.perRunCapUsd) + " across the selected paid sources, subject to the remaining harness budget." + (selected.some(source => source.id === "irishjobs" || source.id === "indeed") ? " Apify platform usage is extra for IrishJobs and Indeed." : "")
        : "Selected sources use no Apify credits."}</p>}
      {paid > 0 && !configuration.tokenSet && <p><Link href="/config#linkedin-settings" className="text-brand-text underline">Save an Apify token</Link> to run the selected paid sources.</p>}
    </div>}
    <p className="text-xs text-muted">New eligible jobs are queued for fit evaluation. Each run shows its collection charges and subsequent evaluation usage.</p>
    {receipt && <div aria-live="polite" className="space-y-1 text-sm">
      <p className="font-medium">{receipt.label || (receipt.finishedAt ? "Last run" : "Run started")} · {when(receipt.finishedAt ?? receipt.startedAt)}</p>
      {sourceEntries(receipt).map(([id, source]) => <div key={id}>
        <p><span className="font-medium">{labels[id] || id}</span> · {sourceText(source)}</p>
        {source.reasons && Object.keys(source.reasons).length > 0 && <p className="text-xs text-muted">Filtered by {Object.entries(source.reasons).map(([key, value]) =>
          (({ experience: "experience", incomplete: "missing details", blocked: "flag or rejection", applicants: "applicant count", title: "role", location: "location" } as Record<string, string>)[key] || key) + " (" + value + ")").join(", ")}.</p>}
        {source.checkpointAvailable && <p className="text-xs text-muted">Progress saved for a compatible broad scan.</p>}
        {source.sourceStatus && <details className="text-xs text-muted"><summary className="cursor-pointer">Directory status</summary>
          <ul className="mt-1">{Object.entries(source.sourceStatus).map(([name, status]) => <li key={name}>{name} · {status}</li>)}</ul></details>}
        {source.warnings?.map((message, index) => <p key={index} className="text-xs text-muted">{message}</p>)}
      </div>)}
      {receipt.finishedAt && <p className="pt-1 text-xs text-muted">{usageText(receipt.usage)}</p>}
      {receipt.evaluation && <p className="text-xs text-muted">{evaluationText(receipt.evaluation)}</p>}
    </div>}
    {history.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium">Run history ({history.length})</summary>
      <ol className="mt-2 max-h-80 space-y-3 overflow-auto">{history.map(item => <li key={item.startedAt}>
        <p>{item.label && <>{item.label} · </>}{when(item.finishedAt ?? item.startedAt)} · {usageText(item.usage)}</p>
        {item.evaluation && <p className="text-xs text-muted">{evaluationText(item.evaluation)}</p>}
        <p className="text-xs text-muted">{sourceEntries(item).map(([id, source]) => (labels[id] || id) + ": " + sourceText(source)).join(" · ")}</p>
      </li>)}</ol></details>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
