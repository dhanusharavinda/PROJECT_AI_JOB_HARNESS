"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, RefreshCw, Search, X, Wrench, FileText } from 'lucide-react';
import { PageFrame } from '@/components/page-frame';
import { Button } from '@/components/ui/button';
import { GeneratePdfButton } from '@/components/generate-pdf-button';
import { CoverDraftButton } from '@/components/cover-draft-button';
import { useJobs } from '@/components/jobs/job-store';
import { CANONICAL_STATES } from '@/lib/format';
import { SourceHealth } from '@/components/source-health';
import type { BoardJob } from '@/lib/job-board-data';

const stages = ['Inbox', 'Evaluated', 'Applied', 'Responded', 'Interview', 'Offer', 'Hired', 'Closed', 'Other'];
const levels = ['Intern', 'Entry', 'Mid', 'Senior', 'Lead / Staff', 'Director / Executive', 'Not stated'];
const field = 'min-h-10 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50';
const linkStyle = 'text-sm font-medium text-brand-text hover:underline underline-offset-4';
const date = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;

export function JobKanban() {
  const params = useSearchParams();
  const { startJob, jobs: workers } = useJobs();
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [updated, setUpdated] = useState('');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [location, setLocation] = useState('');
  const [sort, setSort] = useState('fit');
  const [seniority, setSeniority] = useState<string[]>([]);
  const [skill, setSkill] = useState('');
  const [minimum, setMinimum] = useState(params.get('min') ?? '');
  const [stage, setStage] = useState('All');
  const [showSkills, setShowSkills] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [statusAsk, setStatusAsk] = useState<{job: BoardJob; status: string} | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const details = useRef<HTMLElement>(null);
  useEffect(() => { if (selected) details.current?.scrollIntoView({block:'start',behavior:'instant'}); }, [selected]);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/job-board', {cache:'no-store'});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setJobs(result.jobs); setWarnings(result.warnings); setUpdated(result.updatedAt); setLoaded(true); setError('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not load Pipeline.'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 30000); return () => clearInterval(timer); }, [load]);
  useEffect(() => {
    const tab = params.get('tab')?.toUpperCase();
    setStage(stages.find(value => value.toUpperCase() === tab) ?? (tab === 'ASSESSMENT' ? 'Interview' : ['REJECTED','DISCARDED','SKIP'].includes(tab ?? '') ? 'Closed' : 'All'));
    setQ(params.get('q') ?? ''); setMinimum(params.get('min') ?? '');
  }, [params]);
  const finished = workers.filter(worker => worker.status === 'done').length;
  useEffect(() => { if (finished) void load(); }, [finished, load]);

  const filtered = useMemo(() => jobs.filter(job =>
    (!q || `${job.company} ${job.role}`.toLowerCase().includes(q.toLowerCase()))
    && (!location || job.location.toLowerCase().includes(location.toLowerCase()))
    && (!seniority.length || seniority.includes(job.seniority))
    && (!skill || job.skills.some(item => item.name === skill))
    && (!minimum || job.score !== null && job.score >= Number(minimum))
    && (stage === 'All' || job.stage === stage)).sort((a,b) => {
      if (sort === 'fit') return (b.score ?? -1) - (a.score ?? -1);
      if (sort === 'seniority') return levels.indexOf(a.seniority) - levels.indexOf(b.seniority);
      if (sort === 'seniority-high') return (a.seniority === 'Not stated' ? 99 : -levels.indexOf(a.seniority)) - (b.seniority === 'Not stated' ? 99 : -levels.indexOf(b.seniority));
      const left = date(a.postedAt), right = date(b.postedAt);
      if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
      return sort === 'oldest' ? left-right : right-left;
    }), [jobs, q, location, seniority, skill, minimum, stage, sort]);
  const skills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of jobs) for (const item of job.skills) counts.set(item.name, (counts.get(item.name) ?? 0)+1);
    return [...counts].sort((a,b) => b[1]-a[1]);
  }, [jobs]);
  const current = jobs.find(job => job.id === selected);
  const activeColumns = stages.filter(item => stage === 'All' ? !['Hired','Closed','Other'].includes(item) || filtered.some(job => job.stage === item) : item === stage);

  async function changeStatus(job: BoardJob, status: string) {
    if (!job.row) return;
    setSaving(job.id); setError('');
    try {
      const response = await fetch('/api/status', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({n:job.row,status})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save this move.');
      setStatusAsk(null); await load();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save this move.'); }
    finally { setSaving(null); }
  }
  function requestMove(job: BoardJob, status: string) {
    if (status !== job.status) setStatusAsk({job,status});
  }
  function drop(stage: string) {
    const job = jobs.find(item => item.id === dragged);
    setDragged(null);
    if (!job?.row || stage === 'Inbox' || stage === job.stage) return;
    requestMove(job, stage === 'Closed' ? 'Discarded' : stage === 'Other' ? job.status : stage);
  }
  return <PageFrame width="wide" className="space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="font-display text-4xl tracking-tight text-foreground">Pipeline</h1>
        <p className="mt-2 text-sm text-muted">{filtered.length} of {jobs.length} jobs. Your next action, from discovery to offer.</p></div>
      <div className="flex flex-wrap items-center gap-3">
        <Link className={linkStyle} href="/pipeline?view=table">Table and bulk actions</Link>
        <Button variant="outline" disabled={busy} onClick={() => void load()}><RefreshCw className="size-4" />{busy ? 'Refreshing…' : 'Refresh'}</Button>
      </div>
    </header>
    <SourceHealth />
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-48 flex-1 text-xs text-muted">Company or role<span className="relative mt-1 block"><Search className="pointer-events-none absolute left-3 top-3 size-4" /><input className={`${field} w-full pl-9`} value={q} onChange={e=>setQ(e.target.value)} placeholder="Find a job" /></span></label>
      <label className="text-xs text-muted">Location<input className={`${field} mt-1 block`} value={location} onChange={e=>setLocation(e.target.value)} placeholder="e.g. Galway" /></label>
      <label className="text-xs text-muted">Stage<select className={`${field} mt-1 block`} value={stage} onChange={e=>setStage(e.target.value)}>{['All',...stages].map(s=><option key={s}>{s}</option>)}</select></label>
      <label className="text-xs text-muted">Minimum fit<select className={`${field} mt-1 block`} value={minimum} onChange={e=>setMinimum(e.target.value)}><option value="">Any / unscored</option>{[2,3,3.5,4,4.5].map(n=><option key={n} value={n}>{n}/5</option>)}</select></label>
      <label className="text-xs text-muted">Sort<select className={`${field} mt-1 block`} value={sort} onChange={e=>setSort(e.target.value)}><option value="fit">Best fit first</option><option value="newest">Recently posted</option><option value="oldest">Oldest posted</option><option value="seniority">Seniority: low to high</option><option value="seniority-high">Seniority: high to low</option></select></label>
      <Button variant="outline" aria-expanded={showSkills} onClick={()=>setShowSkills(!showSkills)}><Wrench className="size-4" />Skills and tools</Button>
    </div>
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2"><legend className="mb-2 text-xs text-muted">Experience level, choose several. Derived from the title; unknown stays explicit.</legend>{levels.map(level=><label key={level} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={seniority.includes(level)} onChange={e=>setSeniority(current=>e.target.checked?[...current,level]:current.filter(value=>value!==level))} />{level}</label>)}</fieldset>
    {showSkills && <section className="border-y border-border py-5" aria-label="Skills in captured job descriptions">
      <h2 className="font-display text-xl">Skills employers mention</h2><p className="mt-1 text-xs text-muted">Counts come from captured job descriptions. Click a skill to filter jobs, then open a card for the exact excerpt. Uncaptured descriptions are excluded.</p>
      <div className="mt-4 flex flex-wrap gap-2">{skills.map(([name,count])=><button key={name} aria-pressed={skill===name} className={`rounded-md border px-3 py-2 text-sm ${skill===name?'border-brand bg-brand-soft text-brand-text':'border-border hover:border-brand/50'}`} onClick={()=>setSkill(skill===name?'':name)}>{name} <span className="ml-2 text-muted tabular-nums">{count}</span></button>)}{!skills.length&&<p className="text-sm text-muted">No skills extracted yet. Evaluate a posting to capture its job description.</p>}</div>
    </section>}
    {skill && <button className={linkStyle} onClick={()=>setSkill('')}>Clear skill filter: {skill}</button>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
    {warnings.map(warning=><p key={warning} className="text-sm text-muted">{warning}</p>)}
    {statusAsk && <section role="group" aria-label="Confirm application status" className="flex flex-wrap items-center gap-3 rounded-md border border-brand/40 bg-brand-soft p-4"><p className="flex-1 text-sm">Move {statusAsk.job.company}, {statusAsk.job.role} to <strong>{statusAsk.status}</strong>? This records your progress; it does not submit an application.</p><Button disabled={Boolean(saving)} onClick={()=>void changeStatus(statusAsk.job,statusAsk.status)}>{saving?'Saving…':'Confirm move'}</Button><Button variant="outline" disabled={Boolean(saving)} onClick={()=>setStatusAsk(null)}>Cancel</Button></section>}
    {current && <section ref={details} aria-label={`${current.company} job details`} className="scroll-mt-6 space-y-5 rounded-lg border border-brand/40 bg-surface p-5">
      <div className="flex items-start justify-between gap-3"><div><p className="text-sm text-muted">{current.company}</p><h2 className="mt-1 font-display text-2xl">{current.role}</h2></div><Button variant="ghost" aria-label="Close job details" onClick={()=>setSelected(null)}><X className="size-4" /></Button></div>
      <div className="flex flex-wrap gap-4 text-xs text-muted"><span>{current.location||'Location not captured'}</span><span>{current.seniority}</span><span>{current.score!==null?`${current.score}/5 fit`:'Not scored yet'}</span><span>{current.postedAt?`Posted ${current.postedAt.slice(0,10)}`:'Posting date unavailable'}</span></div>
      <div><h3 className="text-sm font-semibold">Why am I a fit?</h3><p className="mt-2 max-w-prose text-sm leading-relaxed">{current.fit || (current.sharedSkills.length ? `Your CV and this job description both mention ${current.sharedSkills.join(', ')}. A full fit assessment has not been saved yet.` : 'No saved fit assessment yet. Evaluate this posting to compare its requirements with your CV.')}</p>{current.fit&&<p className="mt-1 text-xs text-muted">From the saved evaluation. Review its evidence and gaps in the full report.</p>}</div>
      <div className="flex flex-wrap items-center gap-3">{current.url&&<a href={current.url} target="_blank" rel="noopener noreferrer" className={linkStyle}>Job posting <ExternalLink className="inline size-3" /></a>}{current.detailHref&&<Link className={linkStyle} href={current.detailHref}>Full report and application</Link>}
        {current.row&&<label className="text-xs text-muted">Application status<select className={`${field} ml-2`} disabled={Boolean(saving)} value={current.status} onChange={e=>requestMove(current,e.target.value)}>{!CANONICAL_STATES.some(status=>status===current.status)&&<option>{current.status}</option>}{CANONICAL_STATES.map(s=><option key={s}>{s}</option>)}</select></label>}
      </div>
      {current.report ? <div className="space-y-3 border-t border-border pt-4"><h3 className="text-sm font-semibold">Documents for this job</h3>
        {current.cvReady&&current.row&&<a href={`/api/cv-pdf?application=${current.row}`} target="_blank" rel="noopener noreferrer" className={`${linkStyle} mr-4`}><FileText className="mr-1 inline size-4" />Open saved CV / resume</a>}
        {current.coverHref&&<a href={current.coverHref} target="_blank" rel="noopener noreferrer" className={linkStyle}>Open saved cover letter</a>}
        <div><GeneratePdfButton n={current.row ?? current.report} company={current.company} onDisk={current.cvReady} /></div>
        <div><CoverDraftButton n={current.row ?? current.report} company={current.company} /></div>
      </div> : <div className="space-y-2"><Button disabled={!current.url} onClick={()=>startJob({title:`Evaluate ${current.company}`,subtitle:current.role,kind:'evaluate',input:current.url,page:'/pipeline'})}>Evaluate this job</Button><p className="text-xs text-muted">Evaluation creates the report used for tailoring. Document generation becomes available here when it finishes.</p></div>}
      <details><summary className="cursor-pointer text-sm font-semibold">Skills and source evidence ({current.skills.length})</summary><p className="mt-2 text-xs text-muted">{current.evidenceSource}. These are explicit mentions, which may be required or preferred.</p><dl className="mt-3 space-y-3">{current.skills.map(item=><div key={item.name}><dt className="text-sm font-medium">{item.name}</dt><dd className="mt-1 max-w-prose text-xs leading-relaxed text-muted">“{item.quote}”</dd></div>)}</dl></details>
    </section>}
    {!loaded&&!error&&<p role="status" className="py-12 text-sm text-muted">Loading your Pipeline…</p>}
    {loaded&&<div className="flex h-[70vh] min-h-80 gap-4 overflow-x-auto pb-5" aria-label="Application Kanban board">{activeColumns.map(column=>{
      const cards=filtered.filter(job=>job.stage===column);
      return <section key={column} className="flex min-h-0 w-72 shrink-0 flex-col" aria-label={`${column}, ${cards.length} jobs`} onDragOver={e=>e.preventDefault()} onDrop={()=>drop(column)}>
        <div className="mb-3 flex items-center justify-between border-b border-border pb-3"><h2 className="font-medium">{column}</h2><span className="text-xs tabular-nums text-muted">{cards.length}</span></div>
        <div className="min-h-0 space-y-3 overflow-y-auto pr-1">{cards.map(job=><button key={job.id} type="button" draggable={Boolean(job.row)} onDragStart={()=>setDragged(job.id)} onDragEnd={()=>setDragged(null)} onClick={()=>setSelected(job.id)} aria-pressed={selected===job.id} className={`w-full rounded-lg border bg-surface p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${selected===job.id?'border-brand':'border-border hover:border-brand/50'}`}>
          <span className="block text-xs text-muted">{job.company}</span><strong className="mt-2 block text-sm leading-snug">{job.role}</strong>
          <span className="mt-2 block text-xs text-muted">{job.location||'Location not captured'}</span>
          <span className="mt-4 flex items-center justify-between gap-2 text-xs"><span className={job.score!==null?'font-semibold text-brand-text':'text-muted'}>{job.score!==null?`${job.score}/5`:'Unscored'}</span><span className="text-muted">{job.seniority}</span></span>
          <span className="mt-2 block text-xs text-muted">{job.postedAt?`Posted ${job.postedAt.slice(0,10)}`:'Posting date unavailable'}</span>
          {(job.cvReady||job.coverReady)&&<span className="mt-3 block text-xs text-brand-text">{[job.cvReady&&'CV ready',job.coverReady&&'Cover ready'].filter(Boolean).join(' · ')}</span>}
        </button>)}{!cards.length&&<p className="py-6 text-xs text-muted">No jobs in this stage.</p>}</div>
      </section>;
    })}</div>}
    {updated&&<p className="text-xs text-muted">Updated {new Date(updated).toLocaleTimeString('en-IE',{timeZone:'Europe/Dublin'})}. Refreshes every 30 seconds. Missing posting dates sort last.</p>}
  </PageFrame>;
}
