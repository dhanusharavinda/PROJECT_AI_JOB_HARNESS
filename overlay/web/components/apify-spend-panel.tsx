"use client";
import { useEffect, useState } from "react";

type SourceSpend = {key:string; label:string; runs:number; reportedUsd:number; unknown:number; inProgress:number};
type Usage = {start:string; end:string; snapshotAt:string; accountUsd:number|null; sources:SourceSpend[]; partial:boolean};
const money = (v:number) => new Intl.NumberFormat("en-IE", {style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:5}).format(v);
const date = (s:string) => new Date(s).toLocaleDateString("en-IE",{day:"numeric",month:"short",timeZone:"UTC"});

export function ApifySpendPanel() {
  const [usage,setUsage] = useState<Usage|null>(null);
  const [error,setError] = useState("");
  const [attempt,setAttempt] = useState(0);
  const [loading,setLoading] = useState(true);
  useEffect(()=>{
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const response = await fetch("/api/apify-spend",{signal:controller.signal,cache:"no-store"});
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Apify usage is unavailable.");
        if (!controller.signal.aborted) {setUsage(data);setError("");}
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not read Apify usage.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return ()=>controller.abort();
  },[attempt]);
  return <section aria-label="Apify account spending" className="my-5 space-y-3 border-y border-border py-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold text-foreground">Apify spending this billing cycle</h3>
      <button type="button" onClick={()=>setAttempt(n=>n+1)} disabled={loading} className="text-sm text-brand-text hover:underline">{loading?"Checking usage…":"Refresh usage"}</button>
    </div>
    {error && <p role="status" className="text-sm text-muted">{error}</p>}
    {usage && <>
      <p className="text-sm">{usage.accountUsd === null ? "Account total unavailable" : <><strong>{money(usage.accountUsd)}</strong> in account usage</>} · {date(usage.start)} to {date(usage.end)} (UTC)</p>
      {usage.sources.length ? <table className="w-full text-left text-sm"><thead className="text-xs text-muted"><tr><th scope="col">Source</th><th scope="col" className="text-right">Runs</th><th scope="col" className="text-right">Run charges</th></tr></thead>
        <tbody>{usage.sources.map(row=><tr key={row.key} className="border-b border-border/50">
          <th scope="row" className="py-1.5 font-normal">{row.label}{row.unknown>0&&<span className="block text-xs text-muted">{row.unknown} awaiting prices</span>}{row.inProgress>0&&<span className="block text-xs text-muted">{row.inProgress} in progress</span>}</th>
          <td className="text-right tabular-nums">{row.runs}</td><td className="text-right tabular-nums">{row.unknown===row.runs?"Pending":money(row.reportedUsd)}</td>
        </tr>)}</tbody></table> : <p className="text-sm text-muted">No account runs started in this billing cycle.</p>}
      {usage.partial && <p className="text-xs text-muted">The breakdown covers the first 10,000 runs in this period.</p>}
      <p className="text-xs text-muted">Includes account runs started outside Career Ops. Account usage includes platform services and can update after a run finishes. <a className="underline" href="https://console.apify.com/billing/usage" target="_blank" rel="noreferrer">Apify billing</a></p>
    </>}
  </section>;
}
