"use client";

import { useEffect, useRef, useState } from 'react';
import { Copy, FileText, Loader2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Draft = { text: string; wordCount: number; provider: string; model: string; createdAt: string; stale?: boolean;
  evidence: { source: string; quote: string; context: string }[]; requirement: string };

export function HarnessCoverDraftButton({ n, company }: { n: string; company: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setDraft(null); setOpen(false); setError(''); setCopied(false); setBusy(false);
    void fetch(`/api/cover-draft?n=${encodeURIComponent(n)}`, { cache: 'no-store', signal: controller.signal })
      .then(response => response.ok ? response.json() : null).then(result => { if (result?.draft && !controller.signal.aborted) setDraft(result.draft); }).catch(() => {});
    return () => { controller.abort(); active.current?.abort(); };
  }, [n]);
  async function generate() {
    if (busy) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(''); setCopied(false);
    try {
      const response = await fetch('/api/cover-draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ n }), signal: controller.signal });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !result.draft) throw new Error(result.error || 'The cover letter could not be generated. Try again.');
      setDraft(result.draft); setOpen(true);
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The cover letter could not be generated. Try again.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(draft!.text); setCopied(true); }
    catch { setError('Copy was unavailable. Select the letter text and copy it manually.'); }
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={busy} onClick={() => void generate()}>{busy ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Mail className="size-4" />}{busy ? 'Writing short cover letter…' : draft ? 'Generate new cover letter' : 'Generate short cover letter'}</Button>
      {draft && <button className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-text hover:underline underline-offset-4" aria-expanded={open} onClick={() => setOpen(!open)}><FileText className="size-4" />{open ? 'Hide saved letter' : 'View saved letter'}</button>}
    </div>
    <p className="text-xs text-muted">Uses your saved CV, profile and this job description with the AI provider selected in Config. Review and send it yourself.</p>
    {busy && <p role="status" className="text-sm text-muted">Selecting relevant evidence for {company}…</p>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
    {draft && open && <section aria-label={`Cover letter for ${company}`} className="max-w-3xl space-y-4 rounded-md border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-semibold">Short cover letter</h3><span className="text-xs text-muted">{draft.wordCount} words · {draft.provider} · {new Date(draft.createdAt).toLocaleDateString('en-IE')}</span></div>
      {draft.stale && <p className="text-sm text-muted">Your CV, profile or report changed after this draft. Generate a new letter to use the latest version.</p>}
      <p className="whitespace-pre-wrap text-sm leading-relaxed selection:bg-brand-soft">{draft.text}</p>
      <div className="flex items-center gap-3"><Button variant="outline" onClick={() => void copy()}><Copy className="size-4" />{copied ? 'Copied' : 'Copy letter'}</Button><a className="text-sm text-brand-text hover:underline underline-offset-4" href={`/api/cover-draft?n=${encodeURIComponent(n)}&format=text`} target="_blank" rel="noopener noreferrer">Open plain text</a></div>
      <details><summary className="cursor-pointer text-xs font-medium">Source evidence</summary><div className="mt-2 space-y-2 text-xs text-muted">{draft.evidence.map((item, index) => <p key={index}>{item.source}, {item.context}: “{item.quote}”</p>)}<p>Job description: “{draft.requirement}”</p></div></details>
    </section>}
  </div>;
}
