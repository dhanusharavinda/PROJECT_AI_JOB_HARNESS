"use client";

import { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { BoardJob } from '@/lib/job-board-data';
import { skillDemand } from '@/lib/skill-demand.mjs';

type Evidence = BoardJob & { quote: string };
type SkillRow = { name: string; postings: Evidence[]; companies: number };
type CompanyRow = { name: string; postings: number; skills: Map<string, number> };
const action = 'text-brand-text hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50';

export function SkillDemand({ jobs, onOpen }: { jobs: BoardJob[]; onOpen: (id: string) => void }) {
  const demand = useMemo(() => skillDemand(jobs), [jobs]);
  const [chosen, setChosen] = useState('');
  const [company, setCompany] = useState('');
  const selected: SkillRow | undefined = demand.skills.find((row: SkillRow) => row.name === chosen) ?? demand.skills[0];
  const columns: SkillRow[] = demand.skills.slice(0, 8);
  const evidence = selected?.postings.filter(post => !company || post.company.toLocaleLowerCase() === company.toLocaleLowerCase()) ?? [];
  function choose(name: string, employer = '') { setChosen(name); setCompany(employer); }

  return <section className="space-y-5 border-y border-border py-5" aria-label="Skills and tools demand">
    <div><h2 className="font-display text-xl">Skills employers mention</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">Across all saved jobs: {demand.captured} of {demand.total} unique postings have a captured description. Each posting counts once per skill. Mentions may be required or preferred; this is your saved sample, not the whole market.</p>
    </div>
    {!demand.skills.length ? <p className="text-sm text-muted">No skill mentions found yet. Evaluate a posting to capture its description.</p> : <>
      <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">{demand.skills.map((row: SkillRow) => <button key={row.name} onClick={() => choose(row.name)} aria-pressed={selected?.name === row.name && !company} className="min-h-11 rounded-md px-2 py-2 text-left hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50">
        <span className="flex justify-between gap-3 text-sm"><span className={selected?.name === row.name ? 'font-semibold text-brand-text' : 'font-medium'}>{row.name}</span><span className="tabular-nums text-muted">{row.postings.length} jobs · {row.companies} companies</span></span>
        <span className="mt-2 block h-1 bg-border" aria-hidden="true"><span className="block h-1 bg-brand" style={{ width: `${row.postings.length / demand.captured * 100}%` }} /></span>
      </button>)}</div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Company by skill, top {columns.length} skills</summary>
        <div className="mt-3 max-h-96 overflow-auto rounded-md border border-border">
          <table className="w-full text-sm"><caption className="px-3 py-2 text-left text-xs text-muted">Cells show the number of source postings. Select a count to read its evidence.</caption>
            <thead><tr><th scope="col" className="sticky left-0 bg-surface p-3 text-left font-medium">Company</th>{columns.map(row => <th scope="col" key={row.name} className="min-w-24 p-3 text-right font-medium">{row.name}</th>)}</tr></thead>
            <tbody>{demand.companies.map((row: CompanyRow) => <tr key={row.name} className="border-t border-border"><th scope="row" className="sticky left-0 min-w-40 bg-surface p-3 text-left font-medium">{row.name}<span className="block text-xs font-normal text-muted">{row.postings} captured jobs</span></th>{columns.map(skill => <td key={skill.name} className="p-2 text-right tabular-nums">{row.skills.get(skill.name) ? <button className={`${action} min-h-11 min-w-11 rounded-md bg-brand-soft px-3`} aria-label={`${row.skills.get(skill.name)} ${row.name} postings mentioning ${skill.name}`} onClick={() => choose(skill.name, row.name)}>{row.skills.get(skill.name)}</button> : <span className="px-3 text-muted">0</span>}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
      <section aria-label="Source posting evidence" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3"><h3 className="text-sm font-semibold">{selected?.name}{company ? ` at ${company}` : ''}: {evidence.length} source postings</h3>{company && <button className={`${action} text-sm`} onClick={() => setCompany('')}>All companies</button>}</div>
        <div className="max-h-96 space-y-4 overflow-y-auto pr-2">{evidence.map(post => <article key={post.id} className="border-t border-border pt-3">
          <button className={`${action} text-left text-sm font-medium`} onClick={() => onOpen(post.id)}>{post.company}: {post.role}</button>
          <blockquote className="mt-1 max-w-prose text-sm leading-relaxed">“{post.quote}”</blockquote>
          <p className="mt-2 text-xs text-muted">{post.evidenceSource}{post.url && <> · <a className={action} href={post.url} target="_blank" rel="noopener noreferrer">Original posting <ExternalLink className="inline size-3" /></a></>}</p>
        </article>)}</div>
      </section>
    </>}
  </section>;
}
