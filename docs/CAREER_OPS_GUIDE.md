# Career Ops user guide

For the combined job search, keyword post filtering, skills demand view, short cover letters and local filling extension, see [Discovery and application controls](DISCOVERY_AND_APPLY.md).

## Start here in two minutes

1. **Open [Career Ops](http://127.0.0.1:3011/).** If it is offline, run `npm.cmd run ui` in PowerShell from this project folder, then reopen the link.
2. **Open [CV](http://127.0.0.1:3011/cv)** and check your contact details, Galway location, experience and project evidence. This is the master CV that the dashboard and background worker use.
3. **Evaluate one job.** In [Pipeline](http://127.0.0.1:3011/pipeline), open a pending employer listing to check that it is still open and matches your level and location. Or paste a direct employer URL into **Today**, select **Evaluation options → Essentials**, then select **Evaluate**. For a first test, [Fin's GTM Engineer (Applied AI) posting](https://job-boards.greenhouse.io/intercom/jobs/7749323) describes work building agents and LLM tools in Dublin or London. It asks for four or more years of relevant experience and at least three office days a week. Pick a Galway or remote role if that commute would not work for you. The first scan put existing roles in the inbox quietly. Start with one evaluation and use **Score shortlist** when you have picked several roles.
4. **Open the saved report in Pipeline.** Check the score, missing requirements and location. Select **Generate tailored CV (PDF)**, then check the progress in **Workers**. When it finishes, open the PDF in **Documents** or edit the tailored copy in **CV Studio**. Open the employer form, verify the answers and submit it yourself. Update the application status in Pipeline after submitting.

**Codex is connected on this installation.** The dashboard and Hermes worker use the signed-in Codex CLI by default. The Codex desktop app can stay closed. The dashboard and background worker share the same master CV, reports and tracker.

## Choose the CV tailoring provider

Open [Config](http://127.0.0.1:3011/config), choose **Codex**, **Ollama** or **DeepSeek** under **CV tailoring provider**, then select **Save CV provider**. This choice applies to manual and newly generated background CVs. Manual generation works from an existing report at any score. Background generation still needs the Ireland and fit checks below. The short cover-letter action uses this same provider choice. The separate CLI setting controls other Career Ops AI actions, such as dashboard evaluation.

- **Codex** uses the signed-in CLI on this PC. It is already connected here.
- **Ollama** uses the local Ollama service and the exact name of an installed local model. Start Ollama first and check names with `ollama list`.
- **DeepSeek** needs a funded API key in the dashboard launch environment as `DEEPSEEK_API_KEY`, or in this project's ignored `private/harness.json` as `deepseekApiKey` if both the dashboard and Hermes should use it. Restart the dashboard to refresh its key status. Selecting DeepSeek sends the CV, relevant profile context and job details to DeepSeek, and API charges can apply. [DeepSeek API setup](https://api-docs.deepseek.com/)

The selected provider must complete the request. If it fails, the worker reports the error and you can retry or choose a different provider manually. Career Ops checks job titles and facts before marking the PDF ready.

## What runs automatically

| Check | Cadence on this installation | What happens |
| --- | --- | --- |
| Priority employer boards | Cloud worker, configurable | Configure the peak and off-peak intervals and optional weekday restriction under **Config → Job automation**. The former local Hermes job watcher is paused on this installation. |
| Wider employer sweep | Every six hours when the worker runs | A time-limited Ireland-filtered sweep extends coverage and can save progress for another run. |
| LinkedIn job alert emails | Dots or the cloud worker, after Gmail authorization | Dots can use a Gmail trigger where available. The cloud worker checks the selected sender and needs a verifiable employer posting before it can tailor. LinkedIn controls when it sends alerts. |
| Apify LinkedIn jobs and hiring posts | Every 30 minutes by default, when the harness worker runs | The jobs actor adds Irish postings to the existing Pipeline inbox. Hiring posts appear in Explore. Both sources are disabled until you save an Apify token and enable them in Config. |
| Company and poster contact lookup | On demand only | Open an evaluated job and press its company research or poster email button. It never sends an email. |
| Eventbrite organiser emails | Optional cloud Gmail intake | The worker can save public event details from relevant announcements for the events digest after Gmail is authorized. |
| Events and hackathons | Daily at 08:30 Dublin time | The same Hermes schedule checks GradIreland, received Eventbrite alerts and publicly verifiable organiser listings, with a dedicated Galway search and a Hackathons section for new or changed hackathon results. |

The offline job watcher needs account setup. In LinkedIn Jobs, open a saved search or create one, switch **Set alert** on, then select **Daily** and enable **Email** in **Manage alerts**. Verify that the alerts arrive in the intended Gmail account, then connect that account to Dots or the cloud worker. The Hermes events digest still needs its host online. [Cloud setup](CLOUD_JOB_WATCH.md) · [LinkedIn job alerts](https://www.linkedin.com/help/linkedin/answer/a511279)

Use **Today → Find jobs for my CV** to review your saved profile roles and run a free search. Use **Portals → Add career site** to test and save supported employer board URLs. In **Config**, set the score, CV and cover letter toggles, daily draft limit and scan windows. Add approved project facts under **Project bank**, then use **CV projects** on an evaluated job to choose automatic or manual selection. Import your LinkedIn Connections CSV under **Referral contacts** to find employer matches on the report. Verify the current employer in LinkedIn before manually asking for a referral.

## Kanban and evidence

**Pipeline opens the Kanban board.** Its cards combine the existing Career Ops inbox and application tracker. No tracker migration is needed. Inbox contains jobs awaiting evaluation; saved evaluations appear in Evaluated unless you already recorded another application status. Assessment and Interview share a column; Rejected, Discarded and SKIP share Closed. Custom statuses remain visible under Other.

- Select a card for its short saved fit verdict, posting link, generated documents and source skills. If it is unscored, select **Evaluate this job** first. On an evaluated card, **Generate tailored CV** uses your configured CV provider. **Draft cover letter** retains the native brief questions and CLI workflow.
- Sort by posting date, fit or title-derived seniority. Missing dates stay last. Multi-select experience levels, search a company or role, filter location, or choose a minimum fit. Titles without an explicit level remain **Not stated**.
- **Skills and tools** counts known technology mentions in captured or archived JDs. Select a skill to find roles, then open **Skills and source evidence** for the quoted text. This uses a finite vocabulary, so it is not an exhaustive extraction. An explicit mention may be required, preferred or contextual. A role name alone never creates a skill claim. The board refreshes after completed jobs and every 30 seconds.
- Move tracked cards by dragging or choosing **Application status**, then confirm. This records your progress without submitting an application. Inbox jobs must first be evaluated. **Table and bulk actions** retains the original shortlist, skip, comparison and bulk workflows.
- Expand **Source checks** to inspect the latest employer scan counts, exclusions, duplicates and individual source reachability. A zero-new-jobs result does not mean no boards were checked. LinkedIn scan receipts appear after a run with this version.

## Project bank and proof of selection

In **Config → Project bank**, use the separate fields for project name, tools, contribution, domain, evidence notes and optional HTTPS link. Save only facts you can support. Set the maximum projects per CV. If you want one project chosen from healthcare and fintech alternatives, set one slot.

On the job card, expand **CV projects**. **Automatic** asks the same tailoring model to compare the JD with the approved bank and select relevant projects. It returns exact JD and project evidence excerpts. The host validates those excerpts and inserts your approved project text, tools and links; it does not accept invented project claims. **Manual** lets you override the selection, including explicitly choosing no projects. An empty bank keeps the master CV projects.

After successful PDF generation, **Last generated CV** shows the actual included projects, provider, reasons, source excerpts and generation time. The receipt is checked against the saved PDF hash. Changed settings or a replaced PDF are marked as such; a failed generation does not replace the last successful receipt.

## Assistant and model cost

The embedded Codex assistant receives saved CV/profile facts, current Pipeline counts, a bounded relevant selection of jobs and up to three relevant reports. It answers directly from that context. It does not need shell access to search for those files. Profile and status actions still use the dashboard's confirmation controls.

Long prompts travel through stdin, avoiding Windows command-length errors. Only structured model messages reach the chat; process diagnostics and failed action envelopes stay out. The selected Codex model and reasoning are preserved. The assistant does not silently choose a cheaper model.

Stable prompt prefixes support provider-side prompt caching where available. Post decisions have a separate content-and-settings cache, and project selection shares the existing CV model call. These reduce unnecessary work without claiming guaranteed cache hits or a measured billing discount. Assistant responses are not replayed from a cache because they can contain actions.

## Find a job and apply

1. **Check Today.** See jobs in your inbox and applications that need attention. Paste a direct employer job URL into the evaluation form to check a role yourself. Under **Evaluation options**, choose **Essentials** for a shorter report, choose **Full** for broader research and drafting, or select the sections you want.
2. **Open Explore for more jobs.** Run a public ATS search, filter the results, and add a promising role to **Pipeline** or evaluate it directly. New searches start with the Ireland watchlist's role and location terms and a 14-day window. If the result says **No matches in the slice we searched**, select **Search deeper** to increase coverage up to 500 companies per source. At that limit, **Search another sample** rechecks a shuffled set that can overlap with earlier scans. Select **See Ireland watchlist results** to open the existing inbox in Pipeline. You can adjust role terms, locations, and the date window in **Refine search**. AI-assisted discovery is available with a compatible model or CLI.
3. **Triage the Pipeline.** Use the inbox to save or skip posts and build a shortlist. Select **Score shortlist** when you are ready to run evaluations. In the application table, sort or filter by status or score. Open a report to check job legitimacy, required skills, missing evidence, fit, location and any right-to-work concerns.
4. **Prepare documents.** On an evaluated role, generate its tailored CV PDF or open **CV Studio** to review an existing tailored CV. Draft a cover letter from the same report when needed. Check the dates, figures, accountabilities, links and formatting before you send anything.
5. **Apply, then update your status.** Open the employer link or use Career Ops' **Apply** workflow where the employer form is supported. Review each answer, confirm any fields you want prefilled, and submit on the employer's site yourself. Then record the status in Pipeline. Use **Follow-ups** to see which applications are due for a check-in and prepare a draft.

## Browse the Events calendar

Select **Events** in the sidebar or open the [calendar directly](http://127.0.0.1:3011/events). It reads the same event history Hermes uses for your Telegram digest, with dates and times in **Europe/Dublin**.

- Select **Month** for a calendar grid, or **List** for an agenda. Use the month arrows to browse dates and **Today** to return to the current month. Select a day to narrow its event details, then use **Show whole month** to clear the day filter.
- Under **Period**, select **Upcoming**, **New**, **History**, or **All events**. New shows upcoming events discovered after your first calendar visit in this browser. Opening an event or selecting **Mark as read** clears its New badge, and **Mark all new as read** clears the unread list. The first visit treats existing events as read. This state is stored in the browser, so another browser or phone starts its own baseline. Future events stay visible even if tickets are sold out or registration has closed. History includes past events and listings marked cancelled, postponed or restricted.
- Under **Location**, select **Galway** for the city and county, **Elsewhere or online**, or **All locations**. Under **Source**, choose **GradIreland**, **Eventbrite**, **Other organisers**, or **All sources**. An Eventbrite registration link can also belong to an event verified by the organiser.
- Select **Type → Hackathons** to focus on build events. Hackathons are highlighted in the calendar and appear under **Hackathons** in Telegram when there are new or changed results. Check the event details for registration availability, eligibility and any published waitlist.
- Select an event in the list or in the **Event** menu under the month view details. See the venue or city, time, organiser, cost and registration status where known. Follow **Registration details** or **View listing** to check current eligibility and ticket availability. **Source** opens the original listing when it differs from the registration page.
- Check **Source coverage** and the last update to see which sources Hermes checked. A successful check can contain no new events. **Refresh** reloads the saved results and leaves the Hermes schedule alone. To request an extra search, use the events command below.
- Use **Download ICS** to import the calendar export into Google Calendar, Outlook or Apple Calendar. The download contains the whole latest Hermes export regardless of the page filters. Reimport a fresh file when needed or check the dashboard for revisions.

Hermes checks GradIreland's public listings and Eventbrite organiser announcements every day at **08:30 Dublin time** when the host is online. Eventbrite coverage comes from your received announcements, saved links and indexed leads verified with organisers. Galway has its own search across local organisers and institutions. For the precise checks, the optional Gmail intake, and ways to add organisers, see the [LinkedIn and events guide](EVENTS_AND_LINKEDIN.md).

## Set up Apify LinkedIn discovery

1. Open [Config](http://127.0.0.1:3011/config#linkedin-settings) and find **LinkedIn discovery**.
2. In Apify Console, open **Settings → API & Integrations**, copy your token, paste it into **Apify API token**, and select **Save LinkedIn settings**. Use **Test saved token, no charge** to verify it. The token is stored in the private `.harness/apify-token` file under the Career Ops data folder. It does not enter Git or browser storage. You can also set `APIFY_TOKEN` in the dashboard and worker environment instead.
3. Enable **Include LinkedIn jobs in Pipeline**. Set the search terms, location, posting age, result limit and interval. You can require fewer than 10 applicants, restrict company IDs, or split the Ireland search by city. Multi-select experience preferences are added as search keywords because this actor has no dedicated experience-level API field. They are not guaranteed exact filters. **Split the Ireland search into city searches** asks Apify to choose cities across Ireland; it can increase results and cost per run. Optional LinkedIn Jobs search URLs override the individual filters and disable splitting to preserve the URL locations. New jobs enter the existing Pipeline inbox and scoring queue, including on the first scan.
4. Enable **Search recruiter and hiring posts**. Set queries, author companies or URLs, age window, result limit and interval. Under the location controls, choose all Ireland or selected cities (including Galway), remote eligibility and whether unknown locations need review or rejection. Enable **Use AI to check openings and location**, choose Codex, DeepSeek or Ollama, enter the exact model available to that provider, then save. AI checks only the vacancy location stated in the post, not the author's location or company headquarters. A bare “remote” is insufficient. Blogs, advice and job-seeker posts are separated from genuine openings. **Explore** shows Accepted, Needs review and Rejected queues with evidence. The optional keyword prefilter is off by default because it can exclude relevant posts with different wording. The first visit treats existing posts as read in that browser.
5. Set **Maximum per Apify run** and **Monthly harness cap**, then save. The defaults are USD 0.10 per run and USD 5 per month. In Explore, select **Check LinkedIn now** for a manual jobs and posts check. This can spend Apify credits and does not score jobs immediately; the next worker tick evaluates newly queued jobs.
6. Open a scored job in Pipeline and select **Research company with Apify** when useful. If the job actor captured a poster profile, you can select **Find job poster email with Apify**. These paid lookups run only on demand. An email may not be found, and no outreach is sent automatically.

The installed Hermes LinkedIn task wakes every 30 minutes and checks whether each actor's saved interval is due. The two scans can run in parallel, with separate run reservations against the shared monthly harness cap. The Apify run request also carries the per-run charge ceiling. The harness cap only counts runs started through this installation; set account billing limits in Apify too. This task collects jobs and posts but does not evaluate queued jobs. The separate five-minute Career Ops worker is currently paused. Use **Pipeline → Score shortlist** for manual evaluation, or start the worker with `./scripts/hermes.ps1 start` after checking its configuration if you want automatic fit scoring and document delivery while this PC is online. On the current PC, nothing runs while it is shut down. For 24/7 checks and scoring, move the worker, private Career Ops data, model access and Telegram delivery to an always-on host, then schedule `node scripts/run.mjs cloud-tick` there. The daily Hermes events task also requires an online host.

LinkedIn results pass through the existing Career Ops history, tracker and Pipeline duplicate checks. When LinkedIn supplies a usable direct application URL, that URL is used for admission and the LinkedIn URL is retained as its source. This lets the shared scanner recognize an employer posting already in Pipeline. Without a shared URL, two listings can still require manual review; matching titles alone are not enough to merge different vacancies. A separate worker state record keeps the scorer from evaluating the same admitted job twice. Direct employer postings are read and verified before scoring; LinkedIn-only postings use the captured job description.

Hiring posts stay in the Explore feed because a post may lack a verifiable job description or application URL. Open a post to review it. Apify charges may apply to the jobs, posts, company and profile actors, including searches that return no useful result. All four use the same Apify token. [Jobs actor](https://apify.com/curious_coder/linkedin-jobs-scraper) · [Post actor](https://apify.com/harvestapi/linkedin-post-search) · [Company actor](https://apify.com/harvestapi/linkedin-company) · [Profile actor](https://apify.com/harvestapi/linkedin-profile-scraper)

**Recheck saved posts with AI** classifies the saved feed without another Apify scrape. Each invocation processes up to 30 uncached posts within an input limit. Existing valid decisions are reused; changing text, location policy, provider or model invalidates the decision. Larger backlogs stay in review for another batch. Provider failures stay in review without switching models. With AI off, opening and location remain unverified. AI usage is separate from Apify's USD limits. A small monthly cap can stop frequent paid scans well before month-end.

## Dashboard features

| Screen | What to use it for |
| --- | --- |
| **Today** | The action queue and quick URL evaluation form. |
| **Explore** | Find jobs using the public ATS data or configured AI discovery. Start with the Ireland defaults, review coverage, use **Search deeper** on capped results, and review LinkedIn hiring posts. |
| **Scheduled scans** | Save or run native Career Ops scans. Recurring native schedules need the upstream OS scheduler worker. The installed five-minute job and daily events job are managed by Hermes. |
| **Events** | Browse Hermes event history and download an ICS file. |
| **Pipeline** | The Kanban board combines discovered jobs and tracked applications. Open a card for source evidence, documents and on-demand research. **Table and bulk actions** retains shortlisting, batch evaluation and comparison. |
| **Follow-ups** | See due and upcoming follow-ups, choose application-specific cadence, prepare drafts and log your own contact activity. The nav item is tied to the profile setting. |
| **Portals** | See the employer boards and scan health. Verify board connections or resolve broken links. The automated priority scan reads the harness [Ireland watchlist](../config/ireland-watchlist.yml). |
| **Analytics** | Inspect the funnel, outcomes, role or channel breakdowns and search insights. Accurate results depend on recording applications and outcomes. |
| **CV** | Edit and preview the master CV. To replace it, select **Upload PDF / TeX**, review the CLI-converted Markdown, then select **Update cv.md**. |
| **Documents** | Browse generated application documents and locate existing CVs or letters. |
| **Config** | Choose the CV tailoring provider and installed CLI, set the fit and document controls, manage the project bank and referral contacts, configure LinkedIn jobs and posts, save the Apify token and spending limits, and configure document templates. The private `config/profile.yml` holds your profile and search preferences. |
| **Apply** | Open assisted prefilling from a job, or go to [Apply](http://127.0.0.1:3011/apply). Check the employer form and submit yourself. |
| **Workers** | Open [Workers](http://127.0.0.1:3011/jobs) or select a worker indicator to inspect progress and error output for UI jobs. |
| **Assistant and search** | Use the assistant for questions about your workflow, or press **Ctrl+K** in the dashboard to find a screen or tracked application. |

[Pinned Career Ops web features](https://github.com/career-ops-hq/career-ops/blob/3c376d26af2fd5b89b73458b17af7321352b6e21/web/README.md#what-works-today)

## Other Career Ops workflows

The native Career Ops modes can also be run from its checkout with a supported agent CLI. From the harness folder in PowerShell, set the private data root before opening the agent so it reads the same profile and tracker as the dashboard.

```powershell
$env:CAREER_OPS_ROOT = (Resolve-Path private/career-ops-data).Path
$env:CAREER_OPS_PORTALS = (Resolve-Path config/ireland-watchlist.yml).Path
Set-Location private/career-ops
codex
```

Ask in plain language, for example, `Run Career Ops interview-prep for my latest application`. Under this pinned revision the native modes include:

| Goal | Modes and actions |
| --- | --- |
| **Find and triage roles** | `scan` checks configured portals, `discover` previews new company boards, `pipeline` processes pending URLs, `triage` does a first-pass fit check, `batch` evaluates a set, and `titles` suggests adjacent job titles. |
| **Evaluate and compare** | Paste a job URL or description for the auto-pipeline, use `oferta` for an evaluation only, `ofertas` to compare offers, `deep` for company research, and `eu-swe` to calibrate for a European market. |
| **Create documents or outreach** | `pdf`, `ats`, `text`, `latex`, and `latex-tex` generate or check documents. `cover` drafts a letter, `email` drafts an application email, and `contacto` finds a relevant contact and drafts a LinkedIn note. Review and send outreach yourself. |
| **Prepare for interviews and offers** | `interview-prep` prepares research and stories, `interview/plan` builds a prep schedule, `interview/practice` rehearses, `interview/debrief` captures feedback, `interview-redflag` examines employer risks, and `offer-prep` helps review an offer and prepare questions. |
| **Manage applications** | `apply` assists with the employer form, `tracker` shows status, `followup` prepares follow-up drafts, `reply-watch` classifies replies where configured, and `outcome` records the result. |
| **Build a factual profile** | `interview` sets up the profile, `intake` reads source documents, `master-profile` validates evidence, `add` and `expand` gather relevant source facts, and `retro` proposes rules based on session feedback. |
| **Improve targeting** | `patterns` looks for recurring outcomes, `calibrate` compares fit predictions with results, `upskill` finds skill gaps, and `training` or `project` evaluate learning and portfolio ideas. |
| **Maintenance and integrations** | `agent-inbox` queues agent requests. `update` previews upstream upgrades. The native terminal dashboard and optional plugins are documented upstream and may need separate installation or setup. |

[Complete pinned CLI reference](https://github.com/career-ops-hq/career-ops/blob/3c376d26af2fd5b89b73458b17af7321352b6e21/README.md#usage) · [Apply support and troubleshooting](https://github.com/career-ops-hq/career-ops/blob/3c376d26af2fd5b89b73458b17af7321352b6e21/docs/APPLY_AUTOFILL.md) · [Plugins](https://github.com/career-ops-hq/career-ops/blob/3c376d26af2fd5b89b73458b17af7321352b6e21/docs/PLUGINS.md)

## Background jobs and troubleshooting

Run these from the harness folder:

| Command | What it does |
| --- | --- |
| `npm.cmd run ui` | Starts the local dashboard. |
| `npm.cmd run doctor` | Checks local dependencies, your private inputs and configured connections. |
| `npm.cmd run status` | Shows scan, intake, queue and delivery status. |
| `./scripts/hermes.ps1 status` | Shows the five-minute job schedule and most recent run result. |
| `./scripts/events.ps1 status` | Shows the event schedule, latest run and delivery status. |
| `./scripts/events.ps1 run` | Starts an extra event check when the schedule is active. It can send a Telegram update when there is news. |
| `./scripts/linkedin.ps1 status` | Shows the separate 30-minute LinkedIn jobs and hiring posts schedule. |
| `./scripts/linkedin.ps1 stop` | Pauses its recurring Apify checks without removing saved settings or posts. |
| `node scripts/run.mjs tick --scan-only` | Checks current job sources without evaluation or Telegram delivery. |
| `node scripts/run.mjs enqueue "<job URL>"` | Adds a specific employer posting for evaluation on the next tick. A qualifying match can send a link and PDF. |
| `node scripts/run.mjs linkedin-once` | Runs the enabled Apify LinkedIn job and post actors immediately, subject to saved spend limits. |
| `node scripts/run.mjs linkedin-filter` | Rechecks one batch of saved posts using the selected AI, with no Apify run. |

## Limitations and trade-offs

- **Coverage takes time.** The five-minute schedule checks the priority employer watchlist. Evaluation and CV rendering take additional time. Explore searches a sample of public boards and can skip postings without reliable dates. The wider sweep is budgeted and can report partial coverage or resume later. LinkedIn intake depends on when an alert arrives, whether Gmail can read it, and whether the posting can be matched to a verified employer link.
- **Event updates are scheduled.** The calendar displays the latest saved Hermes results. Opening it does not fetch new calendar data from the public web. Registration is handled by the organiser and ICS import is one-way. Restricted entries and events without confirmed times can remain in the dashboard without appearing in the export. Ticket availability can change between runs, so check the organiser's page before travelling. Eventbrite's site terms prohibit automated extraction, so following organisers and receiving their alerts affects coverage. [Eventbrite terms](https://www.eventbrite.ie/help/en-ie/articles/251210/eventbrite-terms-of-service/)
- **Punctuation is cleaned in the dashboard and the Events download.** Editable source documents and previously generated CVs keep their original text. External registration sites have their own copy.
- **Local runtime.** The dashboard binds to this PC. The browser can close while background work continues, but Windows, WSL, Hermes, and the network must be up. Keep the project private and do not publish the dashboard port. Codex receives the inputs needed to evaluate or tailor a posting, and Telegram receives the completed alerts and PDFs you requested.
- **Native features retain their prerequisites.** Browser-assisted Apply depends on Playwright and on the employer form, which can require authentication or unsupported fields. Upstream offers richer live progress and agent-assisted workflows with Claude Code. Some plugins, alternative CLIs and external integrations require setup or credentials. Availability depends on their individual requirements.
- **AI outputs need review.** A fit score is an estimate. The workflow checks the PDF against CV evidence, and you still need to check wording and facts. Closed roles, ambiguous work location and inaccessible job descriptions may require manual review.
- **Updates require a compatibility check.** This installation uses a fixed upstream revision. The Events overlay is regenerated during setup or dashboard launch. Recheck compatibility and run the tests before changing the pinned revision. Preserve the private tracker, CV, events, and delivery records when rebuilding.
