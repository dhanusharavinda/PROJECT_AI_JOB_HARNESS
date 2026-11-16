"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';

type Base = { state: string; note?: string | null; stale?: boolean };
type Receipt = Base & { startedAt?: string; finishedAt?: string | null; warningCount?: number;
  jobs?: { due: boolean; attempted: boolean; completed: boolean; fetched: number | null; admitted: number | null };
  posts?: { due: boolean; attempted: boolean; completed: boolean; fetched: number | null; accepted: number | null; review: number | null; rejected: number | null } };
type Health = { employers: Base & { at?: string; status?: string; counts?: Record<string, number | null> };
  checks: Base & { at?: string; total?: number; reachable?: number; failed?: number; sources?: { name: string; status: string }[] };
  linkedin: Receipt };

const number = (value: number | null | undefined) => value == null ? 'Not recorded' : value.toLocaleString();
const time = (value?: string | null) => value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Time not recorded';

export function SourceHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(signal?: AbortSignal) {
    setBusy(true);
    try {
      const response = await fetch('/api/source-health', { cache: 'no-store', signal });
      if (!response.ok) throw new Error();
      setHealth(await response.json()); setError('');
    } catch { if (!signal?.aborted) setError('Could not read saved scan status. Try refreshing.'); }
    finally { if (!signal?.aborted) setBusy(false); }
  }
  useEffect(() => { const abort = new AbortController(); void load(abort.signal); return () => abort.abort(); }, []);
  const counts = health?.employers.counts;
  const linkedin = health?.linkedin;
  const status = (source: Receipt['jobs'] | Receipt['posts']) => !source?.due ? 'Not due in this scan'
    : source.completed ? 'Completed' : source.attempted ? 'Did not complete' : 'Not started';
  return (
    <details className="rounded-lg border border-border bg-surface px-4 py-3">
      <summary className="cursor-pointer text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
        Source checks
        <span className="ml-2 font-normal text-muted">
          {error ? 'Status unavailable' : !health ? 'Loading saved status…' : health.employers.state === 'available'
            ? counts?.new_added == null ? 'Latest employer scan recorded' : `${number(counts.new_added)} new in last employer scan${counts?.errors ? `, ${number(counts.errors)} errors` : ''}` : 'Saved scan history'}
        </span>
      </summary>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted">Recorded results, not a live connectivity check.</p>
        <button type="button" disabled={busy} onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-sm text-brand-text hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-50">
          <RefreshCw className="size-4" aria-hidden="true" />{busy ? 'Refreshing…' : 'Refresh status'}
        </button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-rose-300">{error}</p>}
      {health && <div className="mt-3 grid gap-5 text-sm md:grid-cols-2">
        <section aria-label="Employer scan status">
          <h3 className="font-medium">Employer career sites</h3>
          {health.employers.state !== 'available' ? <p className="mt-1 text-muted">{health.employers.note}</p> : <>
            <p className="mt-1 text-muted">{time(health.employers.at)} · {health.employers.status === 'completed' ? 'Scan completed' : 'Scan incomplete'}{health.employers.stale ? ' · Older than 6 hours' : ''}</p>
            <dl className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1 tabular-nums">
              {[['Postings found', counts?.found], ['Added to inbox', counts?.new_added], ['Title exclusions', counts?.filtered_title], ['Location exclusions', counts?.filtered_location], ['Already seen', counts?.dupes], ['Scan errors', counts?.errors]].map(([label, value]) => <div key={label as string} className="flex justify-between gap-2"><dt className="text-muted">{label}</dt><dd>{number(value as number | null)}</dd></div>)}
            </dl>
          </>}
          {health.checks.state === 'available' ? <>
            <p className="mt-3">{number(health.checks.reachable)} of {number(health.checks.total)} sources reached in the latest recorded checks.</p>
            <p className="text-muted">{time(health.checks.at)}{health.checks.stale ? ' · Older than 6 hours' : ''}</p>
            <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted">{health.checks.sources?.map(source => <li key={source.name}>{source.name}: {source.status === 'reachable' ? 'reached' : source.status === 'failed' ? 'check failed' : 'unverified'}</li>)}</ul>
          </> : <p className="mt-2 text-muted">{health.checks.note}</p>}
        </section>
        <section aria-label="LinkedIn scan status">
          <h3 className="font-medium">LinkedIn discovery</h3>
          {linkedin?.state !== 'available' ? <p className="mt-1 text-muted">{linkedin?.note}</p> : <>
            <p className="mt-1 text-muted">{time(linkedin.finishedAt || linkedin.startedAt)}{linkedin.stale ? ' · Older than 6 hours' : ''}</p>
            <p className="mt-2">Jobs: {status(linkedin.jobs)}. {number(linkedin.jobs?.fetched)} fetched, {number(linkedin.jobs?.admitted)} admitted.</p>
            <p className="mt-1">Hiring posts: {status(linkedin.posts)}. {number(linkedin.posts?.fetched)} fetched.</p>
            <p className="mt-1 text-muted">{number(linkedin.posts?.accepted)} accepted, {number(linkedin.posts?.review)} need review, {number(linkedin.posts?.rejected)} rejected in the saved post collection.</p>
            {!!linkedin.warningCount && <p className="mt-2">{linkedin.warningCount} scan warning{linkedin.warningCount === 1 ? '' : 's'}. {linkedin.note}</p>}
          </>}
          <Link href="/config" className="mt-3 inline-flex min-h-10 items-center text-brand-text underline-offset-4 hover:underline">Open discovery settings</Link>
        </section>
      </div>}
    </details>
  );
}
