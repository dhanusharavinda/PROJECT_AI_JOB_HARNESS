"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, Flag, RefreshCw, Search, X, Wrench, FileText } from 'lucide-react';
import { PageFrame } from '@/components/page-frame';
import { Button } from '@/components/ui/button';
import { GeneratePdfButton } from '@/components/generate-pdf-button';
import { CoverDraftButton } from '@/components/cover-draft-button';
import { useJobs } from '@/components/jobs/job-store';
import { CANONICAL_STATES } from '@/lib/format';
import { SourceHealth } from '@/components/source-health';
import type { BoardJob } from '@/lib/job-board-data';
import { stageFor } from '@/lib/job-evidence.mjs';
import { SkillDemand } from '@/components/skill-demand';
import { JobPipelineRunner } from '@/components/job-pipeline-runner';

const stages = ['Inbox', 'Evaluated', 'Rejected', 'Flagged', 'Applied', 'Responded', 'Interview', 'Offer', 'Hired', 'Closed', 'Other'];
const levels = ['Intern', 'Entry', 'Mid', 'Senior', 'Lead / Staff', 'Director / Executive', 'Not stated'];
const field = 'min-h-10 rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50';
const linkStyle = 'text-sm font-medium text-brand-text hover:underline underline-offset-4';
const date = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const earlyCareer = (job: BoardJob) => (job.minimumYears != null && job.minimumYears <= 3) || ['Entry','Intern'].includes(job.seniority);

export function JobKanban() {
  const params = useSearchParams();
  const { startJob, jobs: workers } = useJobs();
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [updated, setUpdated] = useState('');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [location, setLocation] = useState('');
  const [sort, setSort] = useState('early');
  const [earlyOnly, setEarlyOnly] = useState(false);
  const [seniority, setSeniority] = useState<string[]>([]);
  const [minimum, setMinimum] = useState(params.get('min') ?? '');
  const [stage, setStage] = useState('All');
  const [showSkills, setShowSkills] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<{job: BoardJob; status: string} | null>(null);
  const moving = useRef(false);
  const revision = useRef(0);
  const [dragged, setDragged] = useState<string | null>(null);
  const details = useRef<HTMLDialogElement>(null);
  const [fitColumns, setFitColumns] = useState(true);
  useEffect(() => {
    if (!selected || !details.current) return;
    const dialog = details.current;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [selected]);

  const load = useCallback(async () => {
    if (moving.current) return;
    const requestedRevision = revision.current;
    setBusy(true);
    try {
      const response = await fetch('/api/job-board', {cache:'no-store'});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (requestedRevision !== revision.current || moving.current) return;
      setJobs(result.jobs); setWarnings(result.warnings); setUpdated(result.updatedAt); setLoaded(true); setError('');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not load Pipeline.'); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 30000); return () => clearInterval(timer); }, [load]);
  useEffect(() => {
    const tab = params.get('tab')?.toUpperCase();
    setStage(stages.find(value => value.toUpperCase() === tab) ?? (tab === 'ASSESSMENT' ? 'Interview' : tab === 'DISCARDED' ? 'Rejected' : tab === 'SKIP' ? 'Closed' : 'All'));
    setQ(params.get('q') ?? ''); setMinimum(params.get('min') ?? '');
  }, [params]);
  const finished = workers.filter(worker => worker.status === 'done').length;
  useEffect(() => { if (finished) void load(); }, [finished, load]);

  const filtered = useMemo(() => jobs.filter(job =>
    (!q || `${job.company} ${job.role}`.toLowerCase().includes(q.toLowerCase()))
    && (!location || job.location.toLowerCase().includes(location.toLowerCase()))
    && (!seniority.length || seniority.includes(job.seniority))
    && (!earlyOnly || earlyCareer(job))
    && (!minimum || job.score !== null && job.score >= Number(minimum))
    && (stage === 'All' || job.stage === stage)).sort((a,b) => {
      if (sort === 'early') {
        const priority = (job: BoardJob) => earlyCareer(job) ? 0 : ['Senior','Lead / Staff','Director / Executive'].includes(job.seniority) ? 2 : 1;
        const difference = priority(a) - priority(b);
        if (difference) return difference;
      }
      if (sort === 'fit' || sort === 'early') return (b.score ?? -1) - (a.score ?? -1);
      if (sort === 'seniority') return levels.indexOf(a.seniority) - levels.indexOf(b.seniority);
      if (sort === 'seniority-high') return (a.seniority === 'Not stated' ? 99 : -levels.indexOf(a.seniority)) - (b.seniority === 'Not stated' ? 99 : -levels.indexOf(b.seniority));
      const left = date(a.postedAt), right = date(b.postedAt);
      if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
      return sort === 'oldest' ? left-right : right-left;
    }), [jobs, q, location, seniority, earlyOnly, minimum, stage, sort]);
  const current = jobs.find(job => job.postingKey === selected);
  const activeColumns = stage === 'All' ? stages : stages.filter(item => item === stage);

  async function changeStatus(job: BoardJob, status: string, undo = false) {
    if (!job.row || moving.current || status === job.status) return;
    moving.current = true; revision.current++;
    setSaving(job.id); setError('');
    setJobs(current => current.map(item => item.id === job.id ? { ...item, status, stage: stageFor(status) } : item));
    try {
      const response = await fetch('/api/status', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({n:job.row,status})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not save this move.');
      setLastMove(undo ? null : { job, status });
      setUpdated(new Date().toISOString());
    } catch (failure) {
      setJobs(current => current.map(item => item.id === job.id ? job : item));
      setError(`${failure instanceof Error ? failure.message : 'Could not save this move.'} The card was restored to ${job.stage}.`);
    } finally { moving.current = false; revision.current++; setSaving(null); }
  }
  function requestMove(job: BoardJob, status: string) {
    void changeStatus(job, status);
  }
  async function decide(job: BoardJob, field: 'flagged'|'rejected', enabled: boolean) {
    if (moving.current) return;
    moving.current = true; revision.current++; setSaving(job.id); setError(''); setNotice(''); setLastMove(null);
    try {
      const response = await fetch('/api/job-board',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:job.id,field,enabled})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save this change.');
      setNotice(field === 'flagged' ? (enabled ? 'Posting flagged. Future searches will skip this listing.' : 'Flag removed.') : enabled ? 'Posting moved to Rejected.' : 'Posting restored.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this change.');
      return;
    } finally { moving.current = false; revision.current++; setSaving(null); }
    await load();
  }
  function drop(stage: string, id: string) {
    const job = jobs.find(item => item.id === (id || dragged));
    setDragged(null);
    if (!job || stage === job.stage) return;
    if (stage === 'Flagged') { void decide(job,'flagged',true); return; }
    if (job.flagged) {
      if (stage === (job.rejected ? 'Rejected' : job.previousStage)) void decide(job,'flagged',false);
      return;
    }
    if (stage === 'Rejected') { void decide(job,'rejected',true); return; }
    if (job.rejected) {
      if (stage === job.previousStage) void decide(job,'rejected',false);
      return;
    }
    if (!job.row || stage === 'Inbox') return;
    if (stage !== 'Other') requestMove(job, stage === 'Closed' ? 'SKIP' : stage);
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
    <JobPipelineRunner />
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-48 flex-1 text-xs text-muted">Company or role<span className="relative mt-1 block"><Search className="pointer-events-none absolute left-3 top-3 size-4" /><input className={`${field} w-full pl-9`} value={q} onChange={e=>setQ(e.target.value)} placeholder="Find a job" /></span></label>
      <label className="text-xs text-muted">Location<input className={`${field} mt-1 block`} value={location} onChange={e=>setLocation(e.target.value)} placeholder="e.g. Galway" /></label>
      <label className="text-xs text-muted">Stage<select className={`${field} mt-1 block`} value={stage} onChange={e=>setStage(e.target.value)}>{['All',...stages].map(s=><option key={s}>{s}</option>)}</select></label>
      <label className="text-xs text-muted">Minimum fit<select className={`${field} mt-1 block`} value={minimum} onChange={e=>setMinimum(e.target.value)}><option value="">Any / unscored</option>{[2,3,3.5,4,4.5].map(n=><option key={n} value={n}>{n}/5</option>)}</select></label>
      <label className="text-xs text-muted">Sort<select className={`${field} mt-1 block`} value={sort} onChange={e=>setSort(e.target.value)}><option value="early">Early career first</option><option value="fit">Best fit first</option><option value="newest">Recently posted</option><option value="oldest">Oldest posted</option><option value="seniority">Seniority: low to high</option><option value="seniority-high">Seniority: high to low</option></select></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={earlyOnly} onChange={e=>setEarlyOnly(e.target.checked)} />Entry, intern or stated minimum up to 3 years</label>
      <Button variant="outline" aria-expanded={showSkills} onClick={()=>setShowSkills(!showSkills)}><Wrench className="size-4" />Skills and tools</Button>
    </div>
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2"><legend className="mb-2 text-xs text-muted">Experience level, choose several. Derived from the title; unknown stays explicit.</legend>{levels.map(level=><label key={level} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={seniority.includes(level)} onChange={e=>setSeniority(current=>e.target.checked?[...current,level]:current.filter(value=>value!==level))} />{level}</label>)}</fieldset>
    {showSkills && <SkillDemand jobs={jobs} onOpen={id => setSelected(jobs.find(job => job.id === id)?.postingKey ?? null)} />}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
    {notice && <p role="status" className="text-sm text-muted">{notice}</p>}
    {warnings.map(warning=><p key={warning} className="text-sm text-muted">{warning}</p>)}
    {saving && <p role="status" className="text-sm text-muted">Saving move…</p>}
    {lastMove && !saving && <div className="flex items-center gap-3 text-sm"><p role="status">Moved {lastMove.job.company} to {lastMove.status}.</p><button className={linkStyle} onClick={() => { const job = jobs.find(item => item.id === lastMove.job.id); if (job) void changeStatus(job, lastMove.job.status, true); }}>Undo</button></div>}
    {current && <dialog ref={details} aria-label={`${current.company} job details`} onCancel={()=>setSelected(null)}
      onClick={event=>{if(event.target===event.currentTarget){const box=event.currentTarget.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)setSelected(null);}}}
      className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-xl space-y-5 overflow-y-auto overscroll-contain border-l border-border bg-surface p-5 text-foreground shadow-xl backdrop:bg-black/40 sm:p-7">
      <div className="flex items-start justify-between gap-3"><div><p className="text-sm text-muted">{current.company}</p><h2 className="mt-1 font-display text-2xl">{current.role}</h2></div><Button variant="ghost" aria-label="Close job details" onClick={()=>setSelected(null)}><X className="size-4" /></Button></div>
      <div className="flex flex-wrap gap-4 text-xs text-muted"><span>{current.location||'Location not captured'}</span><span>{current.seniority}</span><span>{current.score!==null?`${current.score}/5 fit`:'Not scored yet'}</span><span>{current.postedAt?`Posted ${current.postedAt.slice(0,10)}`:'Posting date unavailable'}</span></div>
      {current.minimumYears!=null && <p className="text-sm">Job description minimum: {current.minimumYears} {current.minimumYears===1?'year':'years'} of experience</p>}
      <div><h3 className="text-sm font-semibold">Why am I a fit?</h3><p className="mt-2 max-w-prose text-sm leading-relaxed">{current.fit || (current.sharedSkills.length ? `Your CV and this job description both mention ${current.sharedSkills.join(', ')}. A full fit assessment has not been saved yet.` : 'No saved fit assessment yet. Evaluate this posting to compare its requirements with your CV.')}</p>{current.fit&&<p className="mt-1 text-xs text-muted">From the saved evaluation. Review its evidence and gaps in the full report.</p>}</div>
      {current.assessment && <dl className="max-w-prose space-y-2 text-sm">
        {current.assessment.strength && <div><dt className="font-semibold">Strongest match</dt><dd>{current.assessment.strength}</dd></div>}
        {current.assessment.gap && <div><dt className="font-semibold">Main gap</dt><dd>{current.assessment.gap}</dd></div>}
        {current.assessment.hardStops.map((item,i)=><div key={i}><dt className="font-semibold text-red-700 dark:text-rose-300">Potential blocker</dt><dd>{item}</dd></div>)}
        {!!current.assessment.verify.length && <div><dt className="font-semibold">To verify</dt><dd>{current.assessment.verify[0]}</dd></div>}
      </dl>}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={Boolean(saving)} onClick={()=>void decide(current,'flagged',!current.flagged)}><Flag className="size-4" />{current.flagged?'Remove flag':'Flag as spam or scam'}</Button>
        {!current.flagged && (current.rejected || current.stage!=='Rejected') && <Button variant="outline" disabled={Boolean(saving)} onClick={()=>void decide(current,'rejected',!current.rejected)}>{current.rejected?'Restore posting':'Reject posting'}</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-3">{current.url&&<a href={current.url} target="_blank" rel="noopener noreferrer" className={linkStyle}>Job posting <ExternalLink className="inline size-3" /></a>}{current.detailHref&&<Link className={linkStyle} href={current.detailHref}>Full report and application</Link>}
        {current.row&&!current.flagged&&!current.rejected&&<label className="text-xs text-muted">Application status<select className={`${field} ml-2`} disabled={Boolean(saving)} value={current.status} onChange={e=>requestMove(current,e.target.value)}>{!CANONICAL_STATES.some(status=>status===current.status)&&<option>{current.status}</option>}{CANONICAL_STATES.map(s=><option key={s}>{s}</option>)}</select></label>}
      </div>
      {current.report ? <div className="space-y-3 border-t border-border pt-4"><h3 className="text-sm font-semibold">Documents for this job</h3>
        {current.cvReady&&current.row&&<a href={`/api/cv-pdf?application=${current.row}`} target="_blank" rel="noopener noreferrer" className={`${linkStyle} mr-4`}><FileText className="mr-1 inline size-4" />Open saved CV / resume</a>}
        {current.coverHref&&<a href={current.coverHref} target="_blank" rel="noopener noreferrer" className={linkStyle}>Open saved cover letter</a>}
        <div><GeneratePdfButton n={current.row ?? current.report} company={current.company} onDisk={current.cvReady} /></div>
        <div><CoverDraftButton n={current.row ?? current.report} company={current.company} /></div>
      </div> : !current.flagged && !current.rejected && !current.archivedDecision && <div className="space-y-2">
        {current.evaluation && <p className="text-sm" role="status">Evaluation {current.evaluation.status}{current.evaluation.reason ? ' · ' + current.evaluation.reason : ''}</p>}
        <Button disabled={!current.url||current.evaluation?.status==='running'} onClick={()=>startJob({title:`Evaluate ${current.company}`,subtitle:current.role,kind:'evaluate',input:current.url,page:'/pipeline'})}>Evaluate now</Button>
        <p className="text-xs text-muted">The saved report unlocks CV and cover letter generation.</p></div>}
      <details><summary className="cursor-pointer text-sm font-semibold">Skills and source evidence ({current.skills.length})</summary><p className="mt-2 text-xs text-muted">{current.evidenceSource}. These are explicit mentions, which may be required or preferred.</p><dl className="mt-3 space-y-3">{current.skills.map(item=><div key={item.name}><dt className="text-sm font-medium">{item.name}</dt><dd className="mt-1 max-w-prose text-xs leading-relaxed text-muted">“{item.quote}”</dd></div>)}</dl></details>
    </dialog>}
    {!loaded&&!error&&<p role="status" className="py-12 text-sm text-muted">Loading your Pipeline…</p>}
    {loaded&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fitColumns} onChange={e=>setFitColumns(e.target.checked)} />Fit columns to window</label>}
    {loaded&&<div tabIndex={0} role="region" className={'min-h-80 w-full min-w-0 max-w-full gap-2 pb-5 ' + (fitColumns
      ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] items-start gap-y-5 xl:flex xl:h-[70vh] xl:items-stretch'
      : 'flex h-[70vh] overflow-x-auto overscroll-x-contain')} aria-label="Application Kanban board">{activeColumns.map(column=>{
      const cards=filtered.filter(job=>job.stage===column);
      return <section key={column} className={`flex min-h-0 flex-col ${fitColumns?'min-w-0 max-h-96 xl:max-h-none xl:flex-1':'w-64 shrink-0'}`} aria-label={`${column}, ${cards.length} jobs`} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();drop(column,e.dataTransfer.getData('text/plain'));}}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1 border-b border-border pb-3"><h2 className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{column}</h2><span className="text-xs tabular-nums text-muted">{cards.length}</span></div>
        <div className="min-h-0 space-y-3 overflow-y-auto pr-1">{cards.map(job=><button key={job.id} type="button" draggable={!saving} onDragStart={event=>{setDragged(job.id); event.dataTransfer.setData('text/plain', job.id); event.dataTransfer.effectAllowed='move';}} onDragEnd={()=>setDragged(null)} onClick={()=>setSelected(job.postingKey)} aria-pressed={selected===job.postingKey} className={`w-full min-w-0 rounded-lg border bg-surface text-left [overflow-wrap:anywhere] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${fitColumns?'p-2':'p-4'} ${selected===job.postingKey?'border-brand':'border-border hover:border-brand/50'}`}>
          <span className="block text-xs text-muted">{job.company}</span><strong className="mt-2 block text-sm leading-snug">{job.role}</strong>
          <span className="mt-2 block text-xs text-muted">{job.location||'Location not captured'}</span>
          <span className="mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs"><span className={job.score!==null?'font-semibold text-brand-text':'text-muted'}>{job.score!==null?`${job.score}/5`:'Unscored'}</span><span className="text-muted">{job.seniority}</span></span>
          {job.minimumYears!=null && <span className="mt-2 block text-xs">JD minimum: {job.minimumYears} {job.minimumYears===1?'year':'years'}</span>}
          {!job.report && job.evaluation && !job.flagged && !job.rejected && <span className="mt-2 block text-xs text-muted">Evaluation {job.evaluation.status}</span>}
          <span className="mt-2 block text-xs text-muted">{job.postedAt?`Posted ${job.postedAt.slice(0,10)}`:'Posting date unavailable'}</span>
          {(job.cvReady||job.coverReady)&&<span className="mt-3 block text-xs text-brand-text">{[job.cvReady&&'CV ready',job.coverReady&&'Cover ready'].filter(Boolean).join(' · ')}</span>}
        </button>)}{!cards.length&&<p className="py-6 text-xs text-muted">No jobs in this stage.</p>}</div>
      </section>;
    })}</div>}
    {updated&&<p className="text-xs text-muted">Updated {new Date(updated).toLocaleTimeString('en-IE',{timeZone:'Europe/Dublin'})}. Refreshes every 30 seconds. Missing posting dates sort last.</p>}
  </PageFrame>;
}
