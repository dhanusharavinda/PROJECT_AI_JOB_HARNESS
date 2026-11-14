"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function CareerSiteForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const field = "mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm";

  async function submit(save: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/career-sites", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, url, save }),
      });
      const result = await response.json();
      setError(!response.ok);
      setMessage(result.error || result.message);
      if (save && response.ok) {
        setName("");
        setUrl("");
        router.refresh();
      }
    } catch {
      setError(true);
      setMessage("Could not reach Career Ops. Retry when the dashboard is available.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="mt-8 border-t border-border pt-6" aria-labelledby="add-career-site">
    <h2 id="add-career-site" className="font-display text-xl text-landing">Add career site</h2>
    <p className="mt-1 text-sm text-muted">Use the employer’s Greenhouse, Lever, Ashby or Workday board homepage.</p>
    <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void submit(true); }}>
      <label className="block text-sm">Company<input className={field} value={name} maxLength={120} required onChange={event => setName(event.target.value)} /></label>
      <label className="block text-sm">Careers board URL<input className={field} type="url" value={url} required onChange={event => setUrl(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || !name.trim() || !url.trim()} onClick={() => void submit(false)}>Test source</Button>
        <Button type="submit" disabled={busy}>{busy ? "Checking…" : "Add career site"}</Button>
      </div>
    </form>
    {message && <p className="mt-3 text-sm text-muted" role={error ? "alert" : "status"}>{message}</p>}
  </section>;
}
