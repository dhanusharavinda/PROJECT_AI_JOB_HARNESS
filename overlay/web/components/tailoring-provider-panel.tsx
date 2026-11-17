"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

type Provider = "codex" | "ollama" | "deepseek";
type Settings = {
  provider: Provider;
  ollamaModel: string;
  deepseekModel: string;
  deepseekConfigured: boolean;
};

const fieldClass = "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-brand focus:outline-none disabled:opacity-60";

async function readSettings(response: Response): Promise<Settings> {
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Could not read CV provider settings.");
  return body;
}

export function TailoringProviderPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/tailoring-provider", { signal: controller.signal, cache: "no-store" })
      .then(readSettings)
      .then(value => { if (!controller.signal.aborted) setSettings(value); })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  function edit(patch: Partial<Settings>) {
    setSettings(current => current ? { ...current, ...patch } : current);
    setSaved(false);
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving) return;
    const { provider, ollamaModel, deepseekModel } = settings;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const response = await fetch("/api/tailoring-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, ollamaModel, deepseekModel }),
      });
      setSettings(await readSettings(response));
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save CV provider settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="tailoring-provider-heading" className="mt-8 border-t border-border pt-6">
      <h2 id="tailoring-provider-heading" className="font-display text-xl tracking-tight text-landing">CV tailoring provider</h2>
      <p className="mt-1 text-sm text-muted">Applies to CV tailoring, short cover letters and the connected application assistant. Job evaluation continues to use its configured AI.</p>
      {!settings && (loadFailed ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-700 dark:text-rose-300">Could not load CV provider settings.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { setLoadFailed(false); setAttempt(value => value + 1); }}>Retry</Button>
        </div>
      ) : <p className="mt-4 text-sm text-muted" role="status">Loading CV provider settings…</p>)}
      {settings && (
        <form onSubmit={save} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="tailoring-provider" className="block text-sm font-medium text-foreground">Provider</label>
            <select id="tailoring-provider" className={fieldClass} value={settings.provider} disabled={saving}
              onChange={event => edit({ provider: event.target.value as Provider })}>
              <option value="codex">Codex</option>
              <option value="ollama">Ollama (local)</option>
              <option value="deepseek">DeepSeek API</option>
            </select>
          </div>
          {settings.provider === "codex" && <p className="text-sm text-muted">Uses the Codex CLI signed in on this PC.</p>}
          {settings.provider === "ollama" && (
            <div className="space-y-1.5">
              <label htmlFor="tailoring-ollama-model" className="block text-sm font-medium text-foreground">Ollama model</label>
              <input id="tailoring-ollama-model" className={fieldClass} value={settings.ollamaModel} maxLength={160} required disabled={saving}
                onChange={event => edit({ ollamaModel: event.target.value })} />
              <p className="text-sm text-muted">Ollama must be running on this PC with the named model installed locally.</p>
            </div>
          )}
          {settings.provider === "deepseek" && (
            <div className="space-y-1.5">
              <label htmlFor="tailoring-deepseek-model" className="block text-sm font-medium text-foreground">DeepSeek model</label>
              <input id="tailoring-deepseek-model" className={fieldClass} value={settings.deepseekModel} maxLength={160} required disabled={saving}
                onChange={event => edit({ deepseekModel: event.target.value })} />
              <p className="text-sm text-muted">Selecting DeepSeek sends your full CV and relevant job details to the DeepSeek API when tailoring runs.</p>
              <p className="text-sm text-muted">{settings.deepseekConfigured ? "DeepSeek API key configured on the server." : "DeepSeek needs an API key in the harness’s private configuration or DEEPSEEK_API_KEY before it can tailor."}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving || (settings.provider === "deepseek" && !settings.deepseekConfigured)}>
              {saving ? "Saving…" : "Save CV provider"}
            </Button>
            {saved && <p role="status" className="text-sm text-muted">CV provider saved.</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-rose-300">{error}</p>}
          </div>
        </form>
      )}
    </section>
  );
}
