"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

type Status = { paired: boolean; extensionOrigin?: string; provider?: string; model?: string };
const endpoint = "/api/application-assistant";
const fieldClass = "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-brand focus:outline-none disabled:opacity-60";

async function readResponse(response: Response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Could not connect the application assistant.");
  return body;
}

export function ApplicationAssistantPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [extensionId, setExtensionId] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      const data = await readResponse(await fetch(endpoint, { cache: "no-store" }));
      setStatus(data);
      setExtensionId(data.extensionOrigin?.replace("chrome-extension://", "") || "");
      setError("");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load connection settings."); }
  }
  useEffect(() => { void load(); }, []);

  async function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice(""); setToken("");
    try {
      const data = await readResponse(await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pair", extensionOrigin: `chrome-extension://${extensionId.trim()}` }) }));
      setToken(data.token);
      await load();
      setNotice("Copy this token into Apply Companion, then save and test the connection. Any previous token was replaced.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not pair the extension."); }
    finally { setBusy(false); }
  }

  async function revoke() {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await readResponse(await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "revoke" }) }));
      setToken(""); await load(); setNotice("Extension connection revoked. Saved answers in your browser remain available.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not revoke the connection."); }
    finally { setBusy(false); }
  }

  return <section id="application-assistant" aria-labelledby="application-assistant-heading" className="mt-8 border-t border-border pt-6">
    <h2 id="application-assistant-heading" className="font-display text-xl tracking-tight text-landing">Application assistant</h2>
    <p className="mt-1 text-sm text-muted">Connect Apply Companion to understand application questions with the CV tailoring provider selected above. The extension reviews answers with you, fills supported fields and leaves submission to you.</p>
    <p className="mt-2 text-sm text-muted">Codex and DeepSeek receive the reviewed resume text, saved facts and form questions you send for analysis. Ollama processes them locally. Career Ops must be running on this PC. LinkedIn pages are excluded.</p>
    {status && <p className="mt-3 text-sm text-foreground">{status.paired ? "Extension paired" : "No extension paired"}{status.provider ? ` · ${status.provider}${status.model ? ` / ${status.model}` : ""}` : ""}</p>}
    <form onSubmit={pair} className="mt-4 space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="application-extension-id" className="block text-sm font-medium text-foreground">Extension ID</label>
        <input id="application-extension-id" className={fieldClass} value={extensionId} onChange={event => setExtensionId(event.target.value.trim())}
          required pattern="[a-p]{32}" maxLength={32} autoComplete="off" spellCheck={false} disabled={busy} />
        <p className="text-sm text-muted">Copy the ID from Form options and connection in the extension after loading the browser-extension folder in Chrome or Brave.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="outline" disabled={busy || !/^[a-p]{32}$/.test(extensionId)}>{busy ? "Updating…" : status?.paired ? "Create replacement token" : "Create pairing token"}</Button>
        {status?.paired && <Button type="button" variant="outline" disabled={busy} onClick={revoke}>Disconnect extension</Button>}
      </div>
    </form>
    {token && <div className="mt-4 space-y-2">
      <label htmlFor="application-pairing-token" className="block text-sm font-medium text-foreground">Pairing token</label>
      <input id="application-pairing-token" className={fieldClass} type="password" value={token} readOnly autoComplete="off" onFocus={event => event.target.select()} />
      <Button type="button" variant="outline" size="sm" onClick={async () => {
        try { await navigator.clipboard.writeText(token); setNotice("Token copied. Paste it into Form options and connection in Apply Companion."); }
        catch { setNotice("Clipboard access is unavailable. Select the token above and copy it manually."); }
      }}>Copy pairing token</Button>
    </div>}
    {notice && <p role="status" className="mt-3 text-sm text-muted">{notice}</p>}
    {error && <div className="mt-3 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p><Button type="button" variant="outline" size="sm" onClick={load}>Retry connection settings</Button></div>}
  </section>;
}
