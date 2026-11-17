"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Contact = { name: string; email: string | null; profileUrl: string; checkedAt: string };
type Company = { name: string; linkedinUrl: string | null; website: string | null;
  description: string; employeeCount: number | null; industries: string[]; checkedAt: string };
type Detail = { posterProfileUrl: string | null; posterName: string; companyLinkedinUrl: string | null };
type Research = { context: { company: string }; detail: Detail | null; contact: Contact | null;
  company: Company | null; tokenSet: boolean; companyLookupEnabled: boolean; profileLookupEnabled: boolean };

const linkClass = "font-medium text-brand-text underline-offset-2 hover:underline";
const buttonClass = "rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-50 max-sm:min-h-[44px]";

export function LinkedinContact({ report }: { report: string }) {
  const [data, setData] = useState<Research | null>(null);
  const [busy, setBusy] = useState<"company" | "poster" | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/linkedin-contact?report=${encodeURIComponent(report)}`, { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => {});
    return () => controller.abort();
  }, [report]);

  async function research(kind: "company" | "poster") {
    setBusy(kind); setError(""); setNote("");
    try {
      const response = await fetch("/api/linkedin-contact", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report, kind }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Lookup failed.");
      setData(current => current ? { ...current, ...result } : current);
      setNote(result.cached ? "Showing saved research. No new Apify run." : "Research saved for this job.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Lookup failed."); }
    finally { setBusy(null); }
  }

  if (!data) return null;
  return <span role="group" aria-label="Company research" className="mt-4 flex w-full flex-col gap-3 rounded-lg border border-border p-4 text-sm">
    <span className="flex flex-col gap-1">
      <strong className="text-foreground">Research {data.context.company || "this company"}</strong>
      <span className="text-xs text-muted">Lookups run only when you select a button and can use Apify credits.</span>
    </span>
    {data.company ? <span className="flex flex-col gap-1 text-sm text-foreground">
      {data.company.description && <span className="max-w-prose leading-relaxed">{data.company.description}</span>}
      <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {data.company.employeeCount !== null && <span>{data.company.employeeCount.toLocaleString()} employees</span>}
        {data.company.industries.length > 0 && <span>{data.company.industries.join(", ")}</span>}
        {data.company.website && <a className={linkClass} href={data.company.website} target="_blank" rel="noopener noreferrer">Company website</a>}
        {data.company.linkedinUrl && <a className={linkClass} href={data.company.linkedinUrl} target="_blank" rel="noopener noreferrer">LinkedIn company page</a>}
      </span>
    </span> : <button type="button" className={buttonClass} disabled={Boolean(busy) || !data.tokenSet || !data.companyLookupEnabled} onClick={() => void research("company")}>{busy === "company" ? "Researching…" : "Research company with Apify"}</button>}
    {data.contact ? <span className="flex flex-wrap gap-2 text-xs text-foreground">
      <span>Job poster: <a className={linkClass} href={data.contact.profileUrl} target="_blank" rel="noopener noreferrer">{data.contact.name || "View profile"}</a></span>
      {data.contact.email ? <a className={linkClass} href={`mailto:${data.contact.email}`}>{data.contact.email}</a> : <span className="text-muted">Email not found</span>}
    </span> : data.detail?.posterProfileUrl ? <button type="button" className={buttonClass} disabled={Boolean(busy) || !data.tokenSet || !data.profileLookupEnabled} onClick={() => void research("poster")}>{busy === "poster" ? "Looking up…" : `Find ${data.detail.posterName || "job poster"} email with Apify`}</button>
      : <span className="text-xs text-muted">This job source did not provide a poster profile.</span>}
    {((!data.company && !data.companyLookupEnabled) || (!data.contact && data.detail?.posterProfileUrl && !data.profileLookupEnabled)) && <Link href="/config#lookup-controls" className={linkClass}>Manage disabled research lookups</Link>}
    {!data.tokenSet && <span className="text-xs text-muted">Add your Apify token in <Link href="/config#linkedin-settings" className={linkClass}>Config</Link> to enable research.</span>}
    {note && <span role="status" className="text-xs text-muted">{note}</span>}
    {error && <span role="alert" className="text-xs text-red-700 dark:text-rose-300">{error}</span>}
  </span>;
}
