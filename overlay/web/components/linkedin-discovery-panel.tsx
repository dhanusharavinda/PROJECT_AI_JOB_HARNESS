"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Post = { id: string; url: string; content: string; authorName: string; authorUrl: string | null;
  authorHeadline: string; postedAt: string | null; firstSeen: string;
  classification?: { status: "accepted" | "review" | "rejected"; reason: string; location: string;
    hiringEvidence?: string; locationEvidence?: string; explanation?: string; provider?: string | null;
    model?: string | null; checkedAt?: string; method?: string } };

const statusLabels = { accepted: "Matches", review: "Needs review", rejected: "Rejected" };
const locationLabels: Record<string, string> = { ireland: "Ireland", remote_ireland: "Remote, Ireland eligible",
  remote_eu: "Remote, EU / Europe-wide", remote_worldwide: "Remote, worldwide", outside: "Outside selected area", unknown: "Location unknown", keyword_match: "Location keyword match, eligibility unverified" };

export function LinkedinPostsFeed() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiLabel, setAiLabel] = useState("");
  const [keywordLabel, setKeywordLabel] = useState("");
  const [unread, setUnread] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [view, setView] = useState<"accepted" | "review" | "rejected">("accepted");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/linkedin-discovery", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (active) { setPosts(result.posts); setLoaded(true); setEnabled(result.tokenSet && result.settings.postsEnabled); setAiEnabled(Boolean(result.settings.postAiEnabled && result.settings.postAiModel));
          setAiLabel(result.settings.postAiEnabled ? `${result.settings.postAiProvider} / ${result.settings.postAiModel}` : "Off");
          setKeywordLabel(result.settings.postLocationKeywordFilter ? result.settings.postLocationKeywords.join(", ") : "Off"); }
      } catch { if (active) setError("Could not load LinkedIn discovery. Refresh Explore."); }
    };
    void load();
    const timer = setInterval(() => { void load(); }, 120_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      const saved = JSON.parse(localStorage.getItem("career-ops-posts-read-v1") ?? "null");
      const known = new Set<string>(Array.isArray(saved?.known) ? saved.known : posts.map(post => post.id));
      const newIds = new Set<string>(Array.isArray(saved?.unread) ? saved.unread : []);
      for (const post of posts) { if (!known.has(post.id)) newIds.add(post.id); known.add(post.id); }
      localStorage.setItem("career-ops-posts-read-v1", JSON.stringify({ known: [...known], unread: [...newIds] }));
      setUnread([...newIds]);
    } catch { setUnread([]); }
  }, [posts, loaded]);

  function markRead(id: string) {
    const next = unread.filter(item => item !== id);
    setUnread(next);
    try {
      const saved = JSON.parse(localStorage.getItem("career-ops-posts-read-v1") ?? "null");
      localStorage.setItem("career-ops-posts-read-v1", JSON.stringify({ known: saved?.known ?? posts.map(post => post.id), unread: next }));
    } catch { /* Browser storage may be disabled. */ }
  }

  async function scan() {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/linkedin-discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "scan" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "LinkedIn scan failed.");
      setPosts(result.posts);
      setLoaded(true);
      setMessage(`Post scan finished: ${result.result.posts} new posts collected.${result.result.warnings.length ? ` ${result.result.warnings.join(" ")}` : ""}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "LinkedIn scan failed."); }
    finally { setBusy(false); }
  }

  async function recheck() {
    setBusy(true); setFiltering(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/linkedin-discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "filter" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Saved-post filtering failed.");
      setPosts(result.posts); setLoaded(true);
      const warnings = (result.result.warnings ?? []).map((warning: { message: string }) => warning.message).join(" ");
      setMessage(result.result.blocked ? warnings : `Saved-post check: ${result.result.attempted} sent to AI, ${result.result.reused} cached. ${result.result.accepted} match, ${result.result.review} need review, ${result.result.rejected} rejected. No Apify scrape ran.${warnings ? ` ${warnings}` : ""}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Saved-post filtering failed."); }
    finally { setBusy(false); setFiltering(false); }
  }

  const counts = posts.reduce((total, post) => { total[post.classification?.status ?? "review"]++; return total; }, { accepted: 0, review: 0, rejected: 0 });
  const filtered = posts.filter(post => (post.classification?.status ?? "review") === view);
  const visible = showAll ? filtered : filtered.slice(0, 20);
  return <section aria-labelledby="linkedin-posts-heading" className="mt-10 space-y-5 border-t border-border pt-7">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="linkedin-posts-heading" className="font-display text-2xl text-foreground">LinkedIn hiring posts</h2>
        <p className="mt-1 text-sm text-muted">Location keywords narrow collected posts. Optional AI checks openings and eligibility. Review the source before applying.</p></div>
      <span className="text-sm text-muted">{unread.length} new · {posts.length} saved</span>
    </div>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button type="button" disabled={busy || !enabled} onClick={() => void scan()}>{busy && !filtering ? "Scanning…" : "Search hiring posts"}</Button>
      <Button type="button" variant="outline" disabled={busy || !posts.length} onClick={() => void recheck()}>{filtering ? "Checking saved posts…" : aiEnabled ? "Recheck saved posts with AI" : "Recheck saved posts locally"}</Button>
      <Link href="/config#linkedin-posts" className="font-medium text-brand-text underline-offset-2 hover:underline">Post search settings</Link>
      <Link href="/pipeline?tab=INBOX" className="font-medium text-brand-text underline-offset-2 hover:underline">Pipeline inbox</Link>
    </div>
    {!enabled && <p className="text-sm text-muted">Save your Apify token and enable hiring posts in Config to start collecting posts.</p>}
    <p className="text-sm text-muted">Location keywords: {keywordLabel || "Loading…"}. Post AI: {aiLabel || "Loading…"}.</p>
    <p className="text-xs text-muted">Saved-post rechecks have no Apify charge. {aiEnabled ? "Each check sends up to 30 uncached keyword matches to the selected AI provider, with separate provider usage." : "Local keyword matching is free and sends no post text to AI."}</p>
    {message && <p role="status" className="text-sm text-muted">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
    <div className="flex flex-wrap gap-2" aria-label="Post classification filters">{(["accepted", "review", "rejected"] as const).map(status => <button key={status} type="button" aria-pressed={view === status} onClick={() => { setView(status); setShowAll(false); }} className={`rounded-md px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 ${view === status ? "bg-surface-hover font-semibold text-foreground" : "text-muted hover:text-foreground"}`}>{statusLabels[status]} ({counts[status]})</button>)}</div>
    <p className="text-xs text-muted">Up to 500 recent posts are retained across all outcomes. A keyword match only confirms the listed word appears in the post. Each result names the method used.</p>
    {visible.length ? <div className="divide-y divide-border overflow-hidden rounded-lg border border-border">
      {visible.map(post => <article key={post.id} className="space-y-2 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {unread.includes(post.id) && <span className="rounded-sm bg-brand-soft px-1.5 py-0.5 font-semibold text-brand-text">New</span>}
          <strong className="text-foreground">{post.authorName || "LinkedIn member"}</strong>
          {post.postedAt && <time dateTime={post.postedAt}>{new Date(post.postedAt).toLocaleString("en-IE", { timeZone: "Europe/Dublin", dateStyle: "medium", timeStyle: "short" })}</time>}
        </div>
        {post.authorHeadline && <p className="text-xs text-muted">{post.authorHeadline}</p>}
        <p className="text-sm font-medium">{locationLabels[post.classification?.location ?? "unknown"] ?? "Location unknown"}</p>
        <p className="text-sm text-muted">{post.classification?.reason ?? "Opening and location have not been checked."}</p>
        {post.classification?.locationEvidence && <blockquote className="max-w-prose break-words bg-surface-hover px-3 py-2 text-sm"><span className="font-medium">{post.classification.method === "location-keyword" ? "Matched keyword: " : "Location evidence: "}</span>“{post.classification.locationEvidence}”</blockquote>}
        {post.classification?.method === "location-keyword" && <p className="text-xs text-muted">Checked locally with keywords. No AI used.</p>}
        {post.classification?.hiringEvidence && <blockquote className="max-w-prose break-words bg-surface-hover px-3 py-2 text-sm"><span className="font-medium">Opening evidence: </span>“{post.classification.hiringEvidence}”</blockquote>}
        {post.classification?.explanation && <p className="max-w-prose text-xs text-muted">AI interpretation: {post.classification.explanation}</p>}
        {post.classification?.provider && <p className="text-xs text-muted">Checked with {post.classification.provider}, {post.classification.model}{post.classification.checkedAt ? ` on ${new Date(post.classification.checkedAt).toLocaleDateString("en-IE", { timeZone: "Europe/Dublin" })}` : ""}.</p>}
        <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">Read collected post</summary><p className="max-w-prose whitespace-pre-wrap break-words pt-2 text-sm leading-relaxed">{post.content}</p></details>
        <div className="flex flex-wrap gap-4 text-sm">
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-text underline-offset-2 hover:underline" onClick={() => markRead(post.id)}>Open post</a>
          {post.authorUrl && <a href={post.authorUrl} target="_blank" rel="noopener noreferrer" className="text-muted underline-offset-2 hover:underline">View author</a>}
          {unread.includes(post.id) && <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => markRead(post.id)}>Mark as read</button>}
        </div>
      </article>)}
      {filtered.length > 20 && <button type="button" className="w-full px-4 py-3 text-left text-sm text-brand-text" onClick={() => setShowAll(value => !value)}>{showAll ? "Show recent posts" : `Show all ${filtered.length} posts`}</button>}
    </div> : <p className="rounded-lg border border-border p-4 text-sm text-muted">{!loaded ? "Loading posts…" : posts.length ? `No posts in ${statusLabels[view].toLowerCase()}. ${view === "accepted" && counts.review ? "Recheck saved posts to apply your current Config filters, or open Needs review." : ""}` : "No posts collected yet. Enable hiring posts in Config and search."}</p>}
  </section>;
}
