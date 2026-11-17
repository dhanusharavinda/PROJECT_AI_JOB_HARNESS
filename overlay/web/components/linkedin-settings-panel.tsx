"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Settings = {
  jobsEnabled: boolean; jobKeywords: string; jobLocation: string; jobSearchUrls: string[];
  jobGeoId: string; jobDistanceMiles: number | null; jobAutoConvertToAiSearch: boolean; jobScrapeCompany: boolean;
  jobDatePosted: string; jobLimit: number; jobIntervalMinutes: number;
  jobUnder10Applicants: boolean; jobCompanyIds: string[]; jobSplitIreland: boolean; jobExperienceLevels: string[];
  postsEnabled: boolean; postQueries: string[]; postAuthorUrls: string[]; postAuthorCompanies: string[];
  postAuthorKeywords: string; postMentioningCompanies: string[]; postSortBy: string; postContentType: string;
  postLocationKeywordFilter: boolean; postSearchByLocation: boolean; postLocationKeywords: string[];
  postRequiredPhrases: string[]; postExcludePhrases: string[]; postPostedLimit: string;
  postMaxPerQuery: number; postIntervalMinutes: number;
  postLocationScope: string; postCities: string[]; postRemoteEligibility: string; postUnknownLocation: string;
  postAiEnabled: boolean; postAiProvider: string; postAiModel: string; postKeywordPrefilter: boolean;
  profileMaxPerDay: number; perRunCapUsd: number; monthlyCapUsd: number;
};

const field = "mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50";
const label = "block text-sm font-medium text-foreground";
const cities = ["Dublin", "Galway", "Cork", "Limerick", "Waterford", "Sligo", "Kilkenny", "Athlone", "Maynooth", "Letterkenny"];
const experience = [["internship", "Internship"], ["entry", "Entry level"], ["associate", "Associate"], ["mid", "Mid level"], ["senior", "Senior"], ["director", "Director"], ["executive", "Executive"]];
const lines = (value: string) => value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
const listKeys = ["jobSearchUrls", "jobCompanyIds", "postQueries", "postAuthorUrls",
  "postAuthorCompanies", "postRequiredPhrases", "postExcludePhrases", "postMentioningCompanies", "postLocationKeywords"] as const;
type ListKey = typeof listKeys[number];
const textFields = (settings: Settings) => Object.fromEntries(
  listKeys.map(key => [key, settings[key].join("\n")]),
) as Record<ListKey, string>;

export function LinkedinSettingsPanel({ section }: { section: "jobs" | "posts" | "connection" }) {
  const group = {
    jobs: { id: "linkedin-jobs-panel", title: "LinkedIn jobs", save: "Save LinkedIn job search" },
    posts: { id: "linkedin-posts", title: "Hiring posts", save: "Save post search" },
    connection: { id: "linkedin-settings", title: "Apify connection and spending", save: "Save Apify settings" },
  }[section];
  const [settings, setSettings] = useState<Settings | null>(null);
  const [listText, setListText] = useState<Partial<Record<ListKey, string>>>({});
  const [tokenSet, setTokenSet] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/linkedin-discovery?settings=1", { signal: controller.signal, cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(result => {
        if (controller.signal.aborted) return;
        setSettings(result.settings); setListText(textFields(result.settings)); setTokenSet(result.tokenSet);
        if (result.repair) setError("Saved LinkedIn settings need repair. Review the fields and save again.");
      }).catch(() => { if (!controller.signal.aborted) setError("Could not load LinkedIn settings. Refresh Config."); });
    return () => controller.abort();
  }, []);

  function edit<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings(current => current && ({ ...current, [key]: value })); setMessage(""); setError("");
  }
  function editLines(key: ListKey, value: string) {
    setListText(current => ({ ...current, [key]: value })); setMessage(""); setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const nextSettings = { ...settings };
      for (const key of listKeys) nextSettings[key] = lines(listText[key] ?? settings[key].join("\n"));
      const response = await fetch("/api/linkedin-discovery", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", section, settings: Object.fromEntries(Object.entries(nextSettings).filter(([key]) => key !== "jobsEnabled" && key !== "postsEnabled")), token: section === "connection" ? token : "" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save LinkedIn settings.");
      setSettings(result.settings); setListText(textFields(result.settings)); setTokenSet(result.tokenSet); setToken("");
      window.dispatchEvent(new Event("harness-discovery-saved"));
      setMessage(section === "connection" ? "Apify settings saved." : section === "jobs" ? "LinkedIn job search saved." : "Hiring post search saved.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save LinkedIn settings."); }
    finally { setBusy(false); }
  }

  async function testToken() {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/linkedin-discovery", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test-token" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not connect to Apify.");
      setMessage("Apify token connected. No actor was run and no credits were spent.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not connect to Apify."); }
    finally { setBusy(false); }
  }

  const urlMode = Boolean(listText.jobSearchUrls?.trim());
  const toggle = (values: string[], value: string) => values.includes(value) ? values.filter(item => item !== value) : [...values, value];

  return <section id={group.id} aria-labelledby={group.id + "-heading"} className="mt-5">
    <h2 id={group.id + "-heading"} className="font-display text-xl text-foreground">{group.title}</h2>
    {section !== "connection" && <p className="mt-1 text-sm text-muted">{section === "jobs" ? "Listings join the shared job pipeline." : "Recruiter posts appear in Explore and run separately from job discovery."} <a href={section === "jobs" ? "#source-linkedin" : "#source-posts"} className="text-brand-text underline">Source switch and rate</a>{" · "}<a href="#apify-spend" className="text-brand-text underline">Actual spend</a></p>}
    {!settings ? <p className="mt-4 text-sm text-muted">Loading LinkedIn settings…</p> : <form onSubmit={save} className="mt-5 space-y-7">
      {section === "connection" && <div className="space-y-3 border-b border-border pb-6">
        <label className={label}>Apify API token <span className="font-normal text-muted">({tokenSet ? "saved" : "not saved"})</span>
          <input className={field} type="password" autoComplete="off" value={token} placeholder={tokenSet ? "Leave blank to keep saved token" : "apify_api_..."} onChange={event => setToken(event.target.value)} /></label>
        <p className="text-xs text-muted">Find it in Apify Console, Settings, API &amp; Integrations. It is saved on this PC, outside Git and browser storage.</p>
        <Button type="button" variant="outline" disabled={busy || !tokenSet} onClick={() => void testToken()}>Test saved token, no charge</Button>
      </div>}

      {section === "jobs" && <fieldset id="linkedin-jobs" disabled={busy} className="space-y-4">
        <legend className="sr-only">LinkedIn job search fields</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Search terms<input className={field} disabled={urlMode} value={settings.jobKeywords} onChange={event => edit("jobKeywords", event.target.value)} /></label>
          <label className={label}>Job location<select className={field} disabled={urlMode || settings.jobSplitIreland} value={settings.jobLocation} onChange={event => edit("jobLocation", event.target.value)}><option value="Ireland">Ireland, all locations</option>{cities.map(city => <option key={city} value={`${city}, Ireland`}>{city}</option>)}{settings.jobLocation !== "Ireland" && !cities.some(city => settings.jobLocation === `${city}, Ireland`) && <option value={settings.jobLocation}>{settings.jobLocation} (saved location)</option>}</select></label>
          <label className={label}>Posted within<select className={field} disabled={urlMode} value={settings.jobDatePosted} onChange={event => edit("jobDatePosted", event.target.value)}><option value="past24Hours">24 hours</option><option value="pastWeek">Week</option><option value="pastMonth">Month</option><option value="anyTime">Any time</option></select></label>
          <label id="linkedin-job-limits" className={label}>Results per search<input className={field} type="number" min={1} max={1000} value={settings.jobLimit} onChange={event => edit("jobLimit", event.target.valueAsNumber)} /></label>
          <label className={label}>Check interval (minutes)<input className={field} type="number" min={30} max={1440} value={settings.jobIntervalMinutes} onChange={event => edit("jobIntervalMinutes", event.target.valueAsNumber)} /></label>
        </div>
        <fieldset disabled={urlMode} className="space-y-2">
          <legend className="text-sm font-medium">Experience preferences, choose any</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">{experience.map(([value, text]) => <label key={value} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.jobExperienceLevels.includes(value)} onChange={() => edit("jobExperienceLevels", toggle(settings.jobExperienceLevels, value))} />{text}</label>)}</div>
          <p className="text-xs text-muted">No selection means any experience. These preferences are added to LinkedIn search terms. The actor has no dedicated experience filter, so results can vary.</p>
        </fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={urlMode} checked={settings.jobUnder10Applicants} onChange={event => edit("jobUnder10Applicants", event.target.checked)} /> Only jobs with fewer than 10 applicants</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={urlMode} checked={settings.jobSplitIreland} onChange={event => edit("jobSplitIreland", event.target.checked)} /> Split the Ireland search into city searches</label>
        <p className="text-xs text-muted">Apify chooses cities across Ireland and replaces the location above. The result limit applies to each search, so splitting may collect more jobs and reach the per-run cap sooner. The same per-run and monthly caps still apply. It does not select only Dublin or Galway.</p>
        <details className="space-y-3 rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium">More LinkedIn job filters</summary>
          <div className="mt-3 space-y-3">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={label}>LinkedIn Geo ID, optional<input className={field} disabled={urlMode || settings.jobSplitIreland} inputMode="numeric" value={settings.jobGeoId} onChange={event => edit("jobGeoId", event.target.value)} /></label>
              <label className={label}>Search radius (miles), optional<input className={field} disabled={urlMode} type="number" min={0} max={500} value={settings.jobDistanceMiles ?? ""} onChange={event => edit("jobDistanceMiles", event.target.value === "" ? null : event.target.valueAsNumber)} /></label>
            </div>
            <p className="text-xs text-muted">A Geo ID from a LinkedIn search URL takes precedence over the location name. Leave both optional fields blank for LinkedIn defaults. Jobs are still admitted only when their returned location identifies Ireland.</p>
            <label className={label}>Company IDs, one per line<textarea className={field} disabled={urlMode} rows={2} value={listText.jobCompanyIds ?? ""} onChange={event => editLines("jobCompanyIds", event.target.value)} /></label>
            <label className={label}>LinkedIn Jobs search URLs, one per line<textarea className={field} rows={3} value={listText.jobSearchUrls ?? ""} onChange={event => editLines("jobSearchUrls", event.target.value)} /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.jobAutoConvertToAiSearch} onChange={event => edit("jobAutoConvertToAiSearch", event.target.checked)} /> Convert legacy URLs to LinkedIn AI search format</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.jobScrapeCompany} onChange={event => edit("jobScrapeCompany", event.target.checked)} /> Collect company details with each job</label>
            <p className="text-xs text-muted">Company enrichment adds requests and can increase the charge. Search URLs override the structured search fields. City splitting is disabled in URL mode. Conversion rewrites unsupported legacy filters as search terms for LinkedIn, it does not call your AI provider. Experience, job type, workplace, salary and sort are not strict filters in the actor's current search format.</p>
          </div>
        </details>
      </fieldset>}

      {section === "posts" && <fieldset disabled={busy} className="space-y-4">
        <legend className="sr-only">Hiring post search fields</legend>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postSearchByLocation} onChange={event => edit("postSearchByLocation", event.target.checked)} /> Add location keywords to LinkedIn post searches</label>
          <p className="max-w-prose text-xs text-muted">Narrows collection by adding a quoted OR group of these locations to each search query. Your saved base queries stay unchanged. This uses LinkedIn query targeting, not a dedicated location filter or AI. It can miss eligible remote roles that omit these words. Turn it off for broader collection. Each combined query is limited to 1,000 characters.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postLocationKeywordFilter} onChange={event => edit("postLocationKeywordFilter", event.target.checked)} /> Filter post text by location keywords</label>
          <label className={label}>Location keywords, one per line<textarea className={field} rows={4} disabled={!settings.postLocationKeywordFilter && !settings.postSearchByLocation} value={listText.postLocationKeywords ?? ""} onChange={event => editLines("postLocationKeywords", event.target.value)} /></label>
          <p className="max-w-prose text-xs text-muted">Free local matching, case insensitive, matches any listed keyword as a complete word or phrase. Defaults: Ireland, Dublin, Galway, Cork. Missing keywords move a post to Rejected before any optional AI check. Matches show the exact word found, not a verified vacancy location. These checks run after collection and do not reduce the Apify scrape charge.</p>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postAiEnabled} onChange={event => edit("postAiEnabled", event.target.checked)} /> Use AI to additionally check openings and location</label>
        <p className="text-sm font-medium">Post AI: {settings.postAiEnabled ? `enabled, ${settings.postAiProvider}${settings.postAiModel ? ` / ${settings.postAiModel}` : ", choose a model"}` : settings.postLocationKeywordFilter ? "off, keyword matching only" : "off, location filtering disabled"}</p>
        <fieldset disabled={!settings.postAiEnabled} className="space-y-4">
        <legend className="text-sm font-medium">Optional AI eligibility policy</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Eligible job location<select className={field} value={settings.postLocationScope} onChange={event => { edit("postLocationScope", event.target.value); if (event.target.value === "cities" && !settings.postCities.length) edit("postCities", ["Dublin", "Galway"]); }}><option value="ireland">Republic of Ireland, any city</option><option value="cities">Selected Irish cities</option></select></label>
          <label className={label}>Remote roles eligible from Ireland<select className={field} value={settings.postRemoteEligibility} onChange={event => edit("postRemoteEligibility", event.target.value)}><option value="none">Exclude remote roles</option><option value="ireland">Explicitly open to Ireland</option><option value="eu">Also EU / Europe-wide remote</option><option value="worldwide">Also worldwide remote</option></select></label>
          <label className={label}>When location is unknown<select className={field} value={settings.postUnknownLocation} onChange={event => edit("postUnknownLocation", event.target.value)}><option value="review">Keep in needs review</option><option value="reject">Move to rejected</option></select></label>
        </div>
        {settings.postLocationScope === "cities" && <fieldset className="space-y-2"><legend className="text-sm font-medium">Eligible cities, choose at least one</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{cities.map(city => <label key={city} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postCities.includes(city)} onChange={() => edit("postCities", toggle(settings.postCities, city))} />{city}</label>)}</div></fieldset>}
        <p className="text-xs text-muted">Location must refer to the vacancy in the post. An author location, company headquarters or the word “remote” alone is not evidence of eligibility from Ireland. These controls classify collected posts; they do not expand the Apify search queries.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>AI provider<select className={field} value={settings.postAiProvider} onChange={event => { edit("postAiProvider", event.target.value); edit("postAiModel", ""); }}><option value="codex">Codex CLI</option><option value="ollama">Ollama, local model</option><option value="deepseek">DeepSeek API</option></select></label>
          <label className={label}>Exact model name<input className={field} required={settings.postAiEnabled} value={settings.postAiModel} placeholder={settings.postAiProvider === "ollama" ? "Installed local model, including tag" : "Model available to your selected provider"} onChange={event => edit("postAiModel", event.target.value)} /></label>
        </div>
        </fieldset>
        <p className="text-xs text-muted">AI is opt-in and sends post text to the provider you select. Codex uses your CLI sign-in, Ollama requires an installed local model, and DeepSeek uses your saved API configuration. One batch checks up to 30 new or changed posts per scan; unchanged decisions are cached. Failures stay in review without switching providers. AI usage is separate from Apify spending caps.</p>
        <p className="text-xs text-muted">Explore shows keyword matches or AI accepted posts, a review queue, and rejected posts with source excerpts. AI settings apply only while AI is enabled. Open the original post to confirm the vacancy.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Base search queries, one per line<textarea className={field} rows={4} value={listText.postQueries ?? ""} onChange={event => editLines("postQueries", event.target.value)} /></label>
          <label className={label}>Author companies, one per line<textarea className={field} rows={4} value={listText.postAuthorCompanies ?? ""} onChange={event => editLines("postAuthorCompanies", event.target.value)} /></label>
          <label className={label}>Author profile or company URLs<textarea className={field} rows={3} value={listText.postAuthorUrls ?? ""} onChange={event => editLines("postAuthorUrls", event.target.value)} /></label>
          <div className="space-y-4">
            <label className={label}>Posted within<select className={field} value={settings.postPostedLimit} onChange={event => edit("postPostedLimit", event.target.value)}><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="week">Week</option><option value="month">Month</option></select></label>
            <label id="linkedin-post-limits" className={label}>Posts per query<input className={field} type="number" min={1} max={50} value={settings.postMaxPerQuery} onChange={event => edit("postMaxPerQuery", event.target.valueAsNumber)} /></label>
            <label className={label}>Check interval (minutes)<input className={field} type="number" min={30} max={1440} value={settings.postIntervalMinutes} onChange={event => edit("postIntervalMinutes", event.target.valueAsNumber)} /></label>
          </div>
        </div>
        <details className="space-y-3 rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium">More post search controls</summary><div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className={label}>Search order<select className={field} value={settings.postSortBy} onChange={event => edit("postSortBy", event.target.value)}><option value="date">Newest first</option><option value="relevance">Most relevant</option></select></label>
          <label className={label}>Post content type<select className={field} value={settings.postContentType} onChange={event => edit("postContentType", event.target.value)}><option value="all">All posts, includes plain-text hiring posts</option><option value="jobs">Posts containing LinkedIn job content</option><option value="videos">Videos</option><option value="images">Images</option><option value="documents">Documents</option></select></label>
          <label className={label}>Author headline or job-title keywords<input className={field} value={settings.postAuthorKeywords} onChange={event => edit("postAuthorKeywords", event.target.value)} /></label>
          <label className={label}>Mentioned company names, one per line<textarea className={field} rows={3} value={listText.postMentioningCompanies ?? ""} onChange={event => editLines("postMentioningCompanies", event.target.value)} /></label>
          <p className="text-xs text-muted sm:col-span-2">The post actor has no dedicated location filter. The location search checkbox adds quoted terms to your base queries before collection; the local keyword checkbox checks returned text afterward. Author filters refer to the person posting, not the vacancy location. Company enrichment, comments and reactions stay off to limit cost.</p>
        </div></details>
        <details className="space-y-3 rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Optional keyword prefilter</summary><div className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.postKeywordPrefilter} onChange={event => edit("postKeywordPrefilter", event.target.checked)} /> Reject keyword mismatches before AI</label>
          <p className="text-xs text-muted">This is a literal word check. It can exclude real openings that use different wording. Rejected posts remain visible in Explore.</p>
          <label className={label}>Require at least one phrase<textarea className={field} rows={3} value={listText.postRequiredPhrases ?? ""} onChange={event => editLines("postRequiredPhrases", event.target.value)} /></label>
          <label className={label}>Exclude any phrase<textarea className={field} rows={3} value={listText.postExcludePhrases ?? ""} onChange={event => editLines("postExcludePhrases", event.target.value)} /></label>
        </div></details>
      </fieldset>}

      {section === "connection" && <fieldset id="apify-limits" disabled={busy} className="space-y-4">
        <legend className="font-semibold text-foreground">On-demand research and spending</legend>
        <p className="text-xs text-muted">The harness reserves the per-run limit before each actor starts. IrishJobs and Indeed also incur platform usage. <a className="text-brand-text underline" href="#lookup-controls">Manage post and research switches</a>.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label}>Poster lookups per day<input className={field} type="number" min={1} max={20} value={settings.profileMaxPerDay} onChange={event => edit("profileMaxPerDay", event.target.valueAsNumber)} /></label>
          <label className={label}>Actor charge limit per run, USD<input className={field} type="number" min={0.01} max={5} step={0.01} value={settings.perRunCapUsd} onChange={event => edit("perRunCapUsd", event.target.valueAsNumber)} /></label>
          <label className={label}>Monthly harness budget, USD<input className={field} type="number" min={0.01} max={200} step={0.01} value={settings.monthlyCapUsd} onChange={event => edit("monthlyCapUsd", event.target.valueAsNumber)} /></label>
        </div>
      </fieldset>}
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={busy}>{busy ? "Saving…" : group.save}</Button>
        <Link href="/explore" className="text-sm font-medium text-brand-text hover:underline">View discovery in Explore</Link></div>
      {message && <p role="status" className="text-sm text-muted">{message}</p>}
    </form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-rose-300">{error}</p>}
  </section>;
}
