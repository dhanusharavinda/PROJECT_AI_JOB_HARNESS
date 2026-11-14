"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export function ProjectBank() {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/project-bank", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const loaded = await response.json();
      if (!controller.signal.aborted) setText(loaded.text);
    }).catch(() => { if (!controller.signal.aborted) setError("Could not load projects. Reload this page."); });
    return () => controller.abort();
  }, []);

  return <section aria-labelledby="project-bank" className="mt-8 border-t border-border pt-6">
    <h2 id="project-bank" className="font-display text-xl text-landing">Project bank</h2>
    <p id="project-bank-help" className="mt-1 text-sm text-muted">Add work you can back up. Career Ops picks up to three projects that fit the job description.</p>
    {text !== null && <form className="mt-3 space-y-3" onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      setStatus("");
      setError("");
      try {
        const response = await fetch("/api/project-bank", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setText(result.text);
        setStatus(`Saved ${result.count} projects.`);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Could not save projects.");
      } finally { setBusy(false); }
    }}>
      <label className="block text-sm">One project per line
        <textarea rows={5} maxLength={25000} disabled={busy} value={text} aria-describedby="project-bank-help"
          placeholder="Project name | Technology stack | Your contribution and outcome | HTTPS evidence link"
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          onChange={event => { setText(event.target.value); setStatus(""); }} />
      </label>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save projects"}</Button>
    </form>}
    {!error && text === null && <p role="status" className="mt-3 text-sm text-muted">Loading projects…</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-rose-300">{error}</p>}
    {status && <p role="status" className="mt-3 text-sm text-muted">{status}</p>}
  </section>;
}
