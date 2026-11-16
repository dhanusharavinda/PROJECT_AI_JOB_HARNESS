"use client";

import { useEffect, useState } from "react";

type Contact = { name: string; email: string | null; profileUrl: string; checkedAt: string };

export function LinkedinContact({ report }: { report: string }) {
  const [contact, setContact] = useState<Contact | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/linkedin-contact?report=${encodeURIComponent(report)}`, { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (!controller.signal.aborted) setContact(result?.contact ?? null); })
      .catch(() => {});
    return () => controller.abort();
  }, [report]);
  if (!contact) return null;
  return <span className="inline-flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs">
    <span>Job poster: <a className="font-medium text-brand-text underline-offset-2 hover:underline" href={contact.profileUrl} target="_blank" rel="noopener noreferrer">{contact.name || "View profile"}</a></span>
    {contact.email ? <a className="font-medium text-brand-text underline-offset-2 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a>
      : <span className="text-muted">Email not found</span>}
  </span>;
}
