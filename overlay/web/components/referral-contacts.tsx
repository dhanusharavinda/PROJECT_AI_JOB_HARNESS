"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type Contact = { name: string; company: string; role: string; url: string };

export function ReferralContacts({ company }: { company?: string }) {
  const [matches, setMatches] = useState<Contact[] | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function request(file?: File) {
    setBusy(true);
    setError("");
    try {
      if (file && file.size > 2_000_000) throw new Error("Choose a Connections CSV under 2 MB.");
      const response = file
        ? await fetch("/api/referral-contacts", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csv: await file.text() }) })
        : await fetch("/api/referral-contacts?company=" + encodeURIComponent(company ?? ""));
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (file) setMessage(`Imported ${result.count} connections with companies.`);
      else setMatches(result.matches);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load referral contacts.");
    } finally { setBusy(false); }
  }
  if (company) return <span className="inline-flex flex-col gap-2">
    <Button type="button" variant="outline" size="sm" disabled={busy} aria-expanded={matches !== null}
      onClick={() => { if (matches) setMatches(null); else void request(); }}>Find referral contacts</Button>
    {matches && <span className="space-y-2 rounded-lg border border-border p-3 text-sm">
      {matches.length === 0
        ? <span>No matches in your export. <a className="underline" href="/config#referral-contacts">Import connections</a></span>
        : matches.map(contact => <span key={contact.url || contact.name} className="block">
          {contact.url ? <a href={contact.url} target="_blank" rel="noreferrer" className="underline">{contact.name}</a> : contact.name}
          {contact.role && <span className="text-muted"> · {contact.role}</span>}
        </span>)}
      {matches.length > 0 && <span className="block text-muted">Confirm their current employer before asking for a referral.</span>}
    </span>}
    {error && <span role="alert">{error}</span>}
  </span>;
  return <section className="mt-8 border-t border-border pt-6">
    <h2 id="referral-contacts" className="font-display text-xl text-landing">Referral contacts</h2>
    <p className="mt-1 text-sm text-muted">Import the Connections CSV from LinkedIn to match first-degree contacts to an employer. The import stays in the Career Ops workspace and keeps names, companies, roles and profile links.</p>
    <label className="mt-3 block text-sm">LinkedIn Connections CSV
      <input type="file" accept=".csv,text/csv" className="mt-1 block max-w-full text-sm" disabled={busy}
        onChange={event => { const file = event.target.files?.[0]; if (file) void request(file); }} />
    </label>
    {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
  </section>;
}
