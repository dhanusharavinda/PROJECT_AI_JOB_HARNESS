"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Post = { id: string; url: string; content: string; authorName: string; authorUrl: string | null;
  authorHeadline: string; postedAt: string | null; firstSeen: string };

export function LinkedinPostsFeed() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [unread, setUnread] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/linkedin-discovery", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (active) { setPosts(result.posts); setEnabled(result.tokenSet && (result.settings.jobsEnabled || result.settings.postsEnabled)); }
      } catch { if (active) setError("Could not load LinkedIn discovery. Refresh Explore."); }
    };
    void load();
    const timer = setInterval(() => { void load(); }, 120_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("career-ops-posts-read-v1") ?? "null");
      const known = new Set<string>(Array.isArray(saved?.known) ? saved.known : posts.map(post => post.id));
      const newIds = new Set<string>(Array.isArray(saved?.unread) ? saved.unread : []);
      for (const post of posts) { if (!known.has(post.id)) newIds.add(post.id); known.add(post.id); }
      localStorage.setItem("career-ops-posts-read-v1", JSON.stringify({ known: [...known], unread: [...newIds] }));
      setUnread([...newIds]);
    } catch { setUnread([]); }
  }, [posts]);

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
      setMessage(`Scan finished: ${result.result.jobs} new jobs in Pipeline, ${result.result.posts} new hiring posts.${result.result.warnings.length ? ` ${result.result.warnings.join(" ")}` : ""}`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "LinkedIn scan failed."); }
    finally { setBusy(false); }
  }

  const visible = showAll ? posts : posts.slice(0, 20);
  return <section aria-labelledby="linkedin-posts-heading" className="mt-10 space-y-5 border-t border-border pt-7">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 id="linkedin-posts-heading" className="font-display text-2xl text-foreground">LinkedIn hiring posts</h2>
        <p className="mt-1 text-sm text-muted">Recruiter posts found by the searches saved in Config.</p></div>
      <span className="text-sm text-muted">{unread.length} new · {posts.length} saved</span>
    </div>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button type="button" disabled={busy || !enabled} onClick={() => void scan()}>{busy ? "Scanning…" : "Check LinkedIn now"}</Button>
      <Link href="/config#linkedin-settings" className="font-medium text-brand-text underline-offset-2 hover:underline">Search settings</Link>
      <Link href="/pipeline?tab=INBOX" className="font-medium text-brand-text underline-offset-2 hover:underline">Pipeline inbox</Link>
    </div>
    {!enabled && <p className="text-sm text-muted">Save your Apify token and enable a LinkedIn source in Config to start scanning.</p>}
    {message && <p role="status" className="text-sm text-muted">{message}</p>}
    {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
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
    </div> : <p className="rounded-lg border border-border p-4 text-sm text-muted">No hiring posts saved yet.</p>}
  </section>;
}
