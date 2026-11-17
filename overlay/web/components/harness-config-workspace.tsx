"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ApifySpendPanel } from "@/components/apify-spend-panel";
import { ScraperControls } from "@/components/scraper-controls";
import { JobSourceSettingsPanel } from "@/components/job-source-settings-panel";
import { JobSettingsPanel } from "@/components/job-settings-panel";
import { LinkedinSettingsPanel } from "@/components/linkedin-settings-panel";
import { ApplicationAssistantPanel } from "@/components/application-assistant-panel";
import { TailoringProviderPanel } from "@/components/tailoring-provider-panel";
import { ProjectBank } from "@/components/project-bank";
import { ReferralContacts } from "@/components/referral-contacts";
import { CadenceSettings } from "@/components/followups/cadence-settings";
import { TemplatesSection } from "@/components/templates/templates-section";

const tasks = [
  { id: "jobs", label: "Jobs", links: ["job-sources", "discovery-controls", "lookup-controls", "source-linkedin", "source-posts", "source-company", "source-profile", "source-employer", "source-broad", "source-fantastic", "source-irishjobs", "source-indeed", "apify-spend", "employer-options", "broad-options", "fantastic-options", "irishjobs-options", "indeed-options", "linkedin-job-limits", "linkedin-jobs", "linkedin-jobs-panel", "project-bank", "job-automation-heading", "templates"] },
  { id: "posts", label: "Hiring posts", links: ["linkedin-posts", "linkedin-post-limits"] },
  { id: "schedule", label: "Events & schedule", links: ["events", "employer-scan-windows", "followup-cadence"] },
  { id: "models", label: "Models", links: ["tailoring-provider", "tailoring-provider-heading", "assistant-engine"] },
  { id: "extensions", label: "Connections & extensions", links: ["application-assistant", "linkedin-settings", "apify-limits", "referral-contacts", "apify"] },
] as const;
type Task = typeof tasks[number]["id"];

function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  return <details className="border-t border-border py-4"><summary className="cursor-pointer text-sm font-semibold text-foreground">{label}</summary><div className="pt-4">{children}</div></details>;
}

export function HarnessConfigWorkspace({ nativeSettings }: { nativeSettings: ReactNode }) {
  const [selection, setSelection] = useState({ task: "jobs" as Task, anchor: "" });
  const [visited, setVisited] = useState<Set<Task>>(() => new Set(["jobs"]));
  useEffect(() => {
    function readHash() {
      const anchor = window.location.hash.slice(1);
      const task = tasks.find(item => item.id === anchor || item.links.some(link => link === anchor))?.id ?? "jobs";
      setSelection({ task, anchor });
      setVisited(previous => previous.has(task) ? previous : new Set([...previous, task]));
    }
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);
  useEffect(() => {
    const { anchor, task } = selection;
    if (!anchor) return;
    if (anchor === task) {
      document.querySelector("nav[aria-label='Settings categories']")?.scrollIntoView({ block: "nearest" });
      return;
    }
    const reveal = () => {
      const node = document.getElementById(anchor);
      if (!node || node.closest("[hidden]")) return false;
      let parent: HTMLElement | null = node;
      while (parent) { if (parent instanceof HTMLDetailsElement) parent.open = true; parent = parent.parentElement; }
      node.scrollIntoView({ block: "start" });
      return true;
    };
    if (reveal()) return;
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    observer.observe(document.querySelector("main[data-settings]") ?? document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [selection]);

  function area(id: Task, children: ReactNode) {
    return visited.has(id) && <section id={id} hidden={selection.task !== id} aria-label={tasks.find(task => task.id === id)?.label} className="space-y-6">{children}</section>;
  }
  const link = "text-sm font-medium text-brand-text underline decoration-brand-text/40 underline-offset-4 hover:decoration-current";
  return <main data-settings className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
    <h1 className="font-display text-3xl tracking-tight text-landing">Config</h1>
    <nav aria-label="Settings categories" className="sticky top-0 z-10 mt-4 flex flex-wrap gap-x-4 gap-y-1 border-b border-border bg-background">
      {tasks.map(task => <a key={task.id} href={"#" + task.id}
        aria-current={task.id === selection.task ? "page" : undefined}
        className={"border-b-2 py-2 text-sm font-medium focus-visible:outline-brand " + (task.id === selection.task ? "border-brand text-foreground" : "border-transparent text-muted hover:text-foreground")}>{task.label}</a>)}
    </nav>
    <div className="max-w-3xl pt-5 pb-10 [&_[id]]:scroll-mt-24">
      {area("jobs", <>
        <ScraperControls />
        <div id="apify-spend"><ApifySpendPanel /></div>
        <JobSourceSettingsPanel />
        <Disclosure label="LinkedIn job search"><LinkedinSettingsPanel section="jobs" /></Disclosure>
        <Disclosure label="Automatic CVs and cover letters"><JobSettingsPanel section="drafts" /></Disclosure>
        <Disclosure label="Project bank"><ProjectBank /></Disclosure>
        <Disclosure label="Document templates"><div id="templates"><TemplatesSection kind="cv" /><TemplatesSection kind="cover" /></div></Disclosure>
      </>)}
      {area("posts", <LinkedinSettingsPanel section="posts" />)}
      {area("schedule", <>
        <section id="events"><h2 className="font-display text-xl text-foreground">Events and hackathons</h2>
          <p className="mt-2 text-sm text-muted">See upcoming events, Galway listings, hackathons and coverage for Eventbrite and GradIreland.</p>
          <Link className={link + " mt-2 inline-block"} href="/events">Open events calendar</Link></section>
        <JobSettingsPanel section="schedule" />
        <Link className={link} href="/scheduled-scans">Open saved scan schedules</Link>
        <Disclosure label="Follow-up reminders"><div id="followup-cadence"><CadenceSettings /></div></Disclosure>
      </>)}
      {area("models", <>
        <TailoringProviderPanel />
        <section id="assistant-engine">{nativeSettings}</section>
        <a className={link} href="#linkedin-posts">Hiring post classifier settings</a>
      </>)}
      {area("extensions", <>
        <a className={link} href="#apify-spend">View actual Apify spend by scraper</a>
        <div id="apify"><LinkedinSettingsPanel section="connection" /></div>
        <ApplicationAssistantPanel />
        <Disclosure label="Referral contacts"><ReferralContacts /></Disclosure>
      </>)}
    </div>
  </main>;
}
