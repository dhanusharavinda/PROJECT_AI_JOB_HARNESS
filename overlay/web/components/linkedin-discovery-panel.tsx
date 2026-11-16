"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Settings = {
  jobsEnabled: boolean; jobKeywords: string; jobLocation: string; jobSearchUrls: string[];
  jobDatePosted: string; jobLimit: number; jobIntervalMinutes: number;
  postsEnabled: boolean; postQueries: string[]; postAuthorUrls: string[]; postAuthorCompanies: string[];
  postRequiredPhrases: string[]; postExcludePhrases: string[]; postPostedLimit: string;
  postMaxPerQuery: number; postIntervalMinutes: number;
  profileEnabled: boolean; profilePercent: number; profileMinScore: number; profileMaxPerDay: number;
  perRunCapUsd: number; monthlyCapUsd: number;
};
type Post = { id: string; url: string; content: string; authorName: string; authorUrl: string | null;
  authorHeadline: string; postedAt: string | null; firstSeen: string };

const field = "mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50";
const label = "block text-sm font-medium text-foreground";
const lines = (text: string) => text.split(/\r?\n/).map(item => item.trim()).filter(Boolean);

export function LinkedinDiscoveryPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [tokenSet, setTokenSet] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [unread, setUnread] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/linkedin-discovery", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!active) return;
        setSettings(result.settings); setTokenSet(result.tokenSet); setPosts(result.posts);
        if (result.repair) setError("Saved settings need repair. Review and save these controls.");
      } catch { if (active) setError("Could not load LinkedIn discovery. Refresh the page."); }
    };
    void load();
    const timer = setInterval(() => { void load(); }, 120_000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!settings) return;
    try {
      const saved = JSON.parse(localStorage.getItem("career-ops-posts-read-v1") ?? "null");
      const known = new Set<string>(Array.isArray(saved?.known) ? saved.known : posts.map(post => post.id));
      const unreadNow = new Set<string>(Array.isArray(saved?.unread) ? saved.unread : []);
      for (const post of posts) { if (!known.has(post.id)) unreadNow.add(post.id); known.add(post.id); }
      localStorage.setItem("career-ops-posts-read-v1", JSON.stringify({ known: [...known], unread: [...unreadNow] }));
      setUnread([...unreadNow]);
    } catch { setUnread([]); }
  }, [posts, settings]);

  function edit<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings(current => current && ({ ...current, [key]: value })); setMessage(""); setError("");
  }
  function editLines(key: keyof Settings, value: string) { edit(key, lines(value) as never); }
  function markRead(id: string) {
    const next = unread.filter(item => item !== id);
    setUnread(next);
    try {
      const saved = JSON.parse(localStorage.getItem("career-ops-posts-read-v1") ?? "null");
      localStorage.setItem("career-ops-posts-read-v1", JSON.stringify({ known: saved?.known ?? posts.map(post => post.id), unread: next }));
    } catch { /* Browser storage may be disabled. */ }
  }
  async function action(kind: "save" | "scan") {
    if (!settings) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/linkedin-discovery", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "save" ? { action: "save", settings, token } : { action: "scan" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "LinkedIn discovery failed.");
      if (kind === "save") { setTokenSet(result.tokenSet); setToken(""); setMessage("Search controls saved."); }
      else { setPosts(result.posts); setMessage(`Scan finished: ${result.result.jobs} new jobs, ${result.result.posts} new posts.${result.result.warnings.length ? ` ${result.result.warnings.join(" ")}` : ""}`); }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "LinkedIn discovery failed."); }
    finally { setBusy(false); }
  }

  const visible = showAll ? posts : posts.slice(0, 20);
  return <section aria-labelledby="linkedin-discovery-heading" className="space-y-5 border-t border-border pt-7">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="linkedin-discovery-heading" className="font-display text-2xl text-foreground">LinkedIn hiring posts</h2>
        <p className="mt-1 text-sm text-muted">Recruiter posts and vacancy announcements found by your saved searches.</p></div>
      <span className="text-sm text-muted">{unread.length} new · {posts.length} saved</span>
    </div>
    {posts.length ? <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
      {visible.map(post => <article key={post.id} className="space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {unread.includes(post.id) && <span className="rounded-sm bg-brand-soft px-1.5 py-0.5 font-semibold text-brand-text">New</span>}
          <strong className="text-foreground">{post.authorName || "LinkedIn member"}</strong>
          {post.postedAt && <time dateTime={post.postedAt}>{new Date(post.postedAt).toLocaleString("en-IE", { timeZone: "Europe/Dublin", dateStyle: "medium", timeStyle: "short" })}</time>}
        </div>
        {post.authorHeadline && <p className="text-xs text-muted">{post.authorHeadline}</p>}
        <p className="max-w-prose whitespace-pre-wrap break-words text-sm leading-relaxed">{post.content}</p>
        <div className="flex flex-wrap gap-4 text-sm">
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-text underline-offset-2 hover:underline" onClick={() => markRead(post.id)}>Open post</a>
          {post.authorUrl && <a href={post.authorUrl} target="_blank" rel="noopener noreferrer" className="text-muted underline-offset-2 hover:underline">View author</a>}
          {unread.includes(post.id) && <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => markRead(post.id)}>Mark as read</button>}
        </div>
      </article>)}
      {posts.length > 20 && <button type="button" className="w-full px-4 py-3 text-left text-sm text-brand-text" onClick={() => setShowAll(value => !value)}>{showAll ? "Show recent posts" : `Show all ${posts.length} posts`}</button>}
    </div> : <p className="rounded-lg border border-border p-4 text-sm text-muted">No hiring posts saved yet. Add your Apify token, enable post search, then run a scan.</p>}

    <details className="rounded-lg border border-border p-4" id="linkedin-search-controls">
      <summary className="cursor-pointer font-medium text-foreground">LinkedIn search controls</summary>
      {settings && <div className="mt-5 space-y-7">
        <div className="grid gap-4 border-b border-border pb-6 sm:grid-cols-2">
          <label className={label}>Apify API token <span className="font-normal text-muted">({tokenSet ? "saved locally" : "not set"})</span>
            <input className={field} type="password" value={token} autoComplete="off" placeholder={tokenSet ? "Leave blank to keep saved token" : "apify_api_..."} onChange={event => setToken(event.target.value)} /></label>
          <div className="text-sm text-muted">Find your token in Apify Console, API &amp; Integrations. It is saved in this PC's private harness folder, not in Git or browser storage.</div>
        </div>
        <fieldset className="space-y-4 border-b border-border pb-6" disabled={busy}>
          <legend className="font-semibold text-foreground">Job listings into Pipeline</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.jobsEnabled} onChange={event => edit("jobsEnabled", event.target.checked)} /> Enable scheduled LinkedIn job search</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Search terms<input className={field} value={settings.jobKeywords} onChange={event => edit("jobKeywords", event.target.value)} /></label>
            <label className={label}>Location<input className={field} value={settings.jobLocation} onChange={event => edit("jobLocation", event.target.value)} /></label>
            <label className={label}>Posted within<select className={field} value={settings.jobDatePosted} onChange={event => edit("jobDatePosted", event.target.value)}><option value="past24Hours">24 hours</option><option value="pastWeek">Week</option><option value="anyTime">Any time</option></select></label>
            <label className={label}>Results per search<input className={field} type="number" min={1} max={50} value={settings.jobLimit} onChange={event => edit("jobLimit", event.target.valueAsNumber)} /></label>
            <label className={label}>Check interval (minutes)<input className={field} type="number" min={30} max={1440} value={settings.jobIntervalMinutes} onChange={event => edit("jobIntervalMinutes", event.target.valueAsNumber)} /></label>
          </div>
          <label className={label}>LinkedIn search URLs, optional, one per line<textarea className={field} rows={3} value={settings.jobSearchUrls.join("\n")} onChange={event => editLines("jobSearchUrls", event.target.value)} /></label>
          <p className="text-xs text-muted">Search URLs override the terms and location above. Use public LinkedIn Jobs URLs and set their date filter there.</p>
        </fieldset>
        <fieldset className="space-y-4 border-b border-border pb-6" disabled={busy}>
          <legend className="font-semibold text-foreground">Recruiter and hiring posts</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postsEnabled} onChange={event => edit("postsEnabled", event.target.checked)} /> Enable scheduled post search</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Search queries, one per line<textarea className={field} rows={4} value={settings.postQueries.join("\n")} onChange={event => editLines("postQueries", event.target.value)} /></label>
            <label className={label}>Author companies, one per line<textarea className={field} rows={4} value={settings.postAuthorCompanies.join("\n")} onChange={event => editLines("postAuthorCompanies", event.target.value)} /></label>
            <label className={label}>Author profile or company URLs<textarea className={field} rows={3} value={settings.postAuthorUrls.join("\n")} onChange={event => editLines("postAuthorUrls", event.target.value)} /></label>
            <label className={label}>Hiring phrases to keep<textarea className={field} rows={3} value={settings.postRequiredPhrases.join("\n")} onChange={event => editLines("postRequiredPhrases", event.target.value)} /></label>
            <label className={label}>Phrases to exclude<textarea className={field} rows={3} value={settings.postExcludePhrases.join("\n")} onChange={event => editLines("postExcludePhrases", event.target.value)} /></label>
            <div className="grid gap-4">
              <label className={label}>Posted within<select className={field} value={settings.postPostedLimit} onChange={event => edit("postPostedLimit", event.target.value)}><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="week">Week</option><option value="month">Month</option></select></label>
              <label className={label}>Posts per query<input className={field} type="number" min={1} max={50} value={settings.postMaxPerQuery} onChange={event => edit("postMaxPerQuery", event.target.valueAsNumber)} /></label>
              <label className={label}>Check interval (minutes)<input className={field} type="number" min={30} max={1440} value={settings.postIntervalMinutes} onChange={event => edit("postIntervalMinutes", event.target.valueAsNumber)} /></label>
            </div>
          </div>
          <p className="text-xs text-muted">Saved posts use your phrase filters. Check the linked post and job description before applying.</p>
        </fieldset>
        <fieldset className="space-y-4 border-b border-border pb-6" disabled={busy}>
          <legend className="font-semibold text-foreground">Top matches, profile and email lookup</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.profileEnabled} onChange={event => edit("profileEnabled", event.target.checked)} /> Look up job poster profiles after fit scoring</label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className={label}>Top percent<input className={field} type="number" min={1} max={20} value={settings.profilePercent} onChange={event => edit("profilePercent", event.target.valueAsNumber)} /></label>
            <label className={label}>Minimum fit out of 5<input className={field} type="number" min={1} max={5} step={0.1} value={settings.profileMinScore} onChange={event => edit("profileMinScore", event.target.valueAsNumber)} /></label>
            <label className={label}>Lookups per day<input className={field} type="number" min={1} max={20} value={settings.profileMaxPerDay} onChange={event => edit("profileMaxPerDay", event.target.valueAsNumber)} /></label>
          </div>
          <p className="text-xs text-muted">Only scored matches with a visible job poster can qualify. Email search is attempted on selected profiles and may return no address. No email is sent automatically.</p>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Maximum per Apify run, USD<input className={field} type="number" min={0.01} max={5} step={0.01} value={settings.perRunCapUsd} onChange={event => edit("perRunCapUsd", event.target.valueAsNumber)} /></label>
          <label className={label}>Monthly harness cap, USD<input className={field} type="number" min={0.01} max={200} step={0.01} value={settings.monthlyCapUsd} onChange={event => edit("monthlyCapUsd", event.target.valueAsNumber)} /></label>
        </div>
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={() => void action("save")}>{busy ? "Working…" : "Save controls"}</Button>
          <Button type="button" variant="outline" disabled={busy || !tokenSet || (!settings.jobsEnabled && !settings.postsEnabled)} onClick={() => void action("scan")}>Scan now</Button></div>
        <p className="text-xs text-muted">A scan can spend Apify credits. Save the controls first. Scheduled checks run with the harness worker while its host is online.</p>
      </div>}
      {!settings && !error && <p role="status" className="mt-4 text-sm text-muted">Loading controls…</p>}
      {message && <p role="status" className="mt-4 text-sm text-muted">{message}</p>}
      {error && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-rose-300">{error}</p>}
    </details>
  </section>;
}
