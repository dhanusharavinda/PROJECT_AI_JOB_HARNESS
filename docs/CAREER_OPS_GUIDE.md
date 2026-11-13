# Career Ops user guide

Open [Career Ops](http://127.0.0.1:3011/) on the Windows PC. If the dashboard is closed, start it from PowerShell in the project folder with `npm.cmd run ui`, then open the link. The browser and the Hermes worker share your local Career Ops workspace.

## Find a job and apply

1. **Check Today.** See jobs in your inbox and applications that need attention. Paste a direct employer job URL into the evaluation form to check a role yourself. Under **Evaluation options**, choose **Essentials** for a shorter report, choose **Full** for broader research and drafting, or select the sections you want.
2. **Open Explore for more jobs.** Run a public ATS search, filter the results, and add a promising role to **Pipeline** or evaluate it directly. AI-assisted discovery is available if you configure a compatible model or CLI. Missing or partial datasets are shown in the results.
3. **Triage the Pipeline.** Use the inbox to save or skip posts and build a shortlist. Select **Score shortlist** when you are ready to run evaluations. In the application table, sort or filter by status or score. Open a report to check job legitimacy, required skills, missing evidence, fit, location and any right-to-work concerns.
4. **Prepare documents.** On an evaluated role, generate its tailored CV PDF or open **CV Studio** to review an existing tailored CV. Draft a cover letter from the same report when needed. Check the dates, figures, accountabilities, links and formatting before you send anything.
5. **Apply, then update your status.** Open the employer link or use Career Ops' **Apply** workflow where the employer form is supported. Review each answer, confirm any fields you want prefilled, and submit on the employer's site yourself. Then record the status in Pipeline. Use **Follow-ups** to see which applications are due for a check-in and prepare a draft.

## Browse the Events calendar

Select **Events** in the sidebar or open the [calendar directly](http://127.0.0.1:3011/events). It reads the same event history Hermes uses for your Telegram digest, with dates and times in **Europe/Dublin**.

- Select **Month** for a calendar grid, or **List** for an agenda. Use the month arrows to browse dates and **Today** to return to the current month. Select a day to narrow its event details, then use **Show whole month** to clear the day filter.
- Under **Period**, select **Upcoming**, **History**, or **All events**. History includes past dates alongside cancelled, postponed, restricted and registration-closed entries.
- Under **Location**, select **Galway** for the city and county, **Elsewhere or online**, or **All locations**. Under **Source**, choose **GradIreland**, **Eventbrite**, **Other organisers**, or **All sources**. An Eventbrite registration link can also belong to an event verified by the organiser.
- Select an event in the list or in the **Event** menu under the month view details. See the venue or city, time, organiser, cost and registration status where known. Follow **Registration details** or **View listing** to check current eligibility and ticket availability. **Source** opens the original listing when it differs from the registration page.
- Check **Source coverage** and the last update to see which sources Hermes checked. A successful check can contain no new events. **Refresh** reloads the saved results and leaves the Hermes schedule alone. To request an extra search, use the events command below.
- Use **Download ICS** to import the calendar export into Google Calendar, Outlook or Apple Calendar. The download contains the whole latest Hermes export regardless of the page filters. Reimport a fresh file when needed or check the dashboard for revisions.

Hermes checks GradIreland's public listings and Eventbrite organiser announcements every day at **08:30 Dublin time** when the host is online. Eventbrite coverage comes from your received announcements, saved links and indexed leads verified with organisers. Galway has its own search across local organisers and institutions. For the precise checks, the optional Gmail intake, and ways to add organisers, see the [LinkedIn and events guide](EVENTS_AND_LINKEDIN.md).

## Dashboard features

| Screen | What to use it for |
| --- | --- |
| **Today** | The action queue and quick URL evaluation form. |
| **Explore** | Find jobs using the public ATS data or configured AI discovery. Review filters, source coverage and duplicate warnings before selecting offers. |
| **Scheduled scans** | Save or run native Career Ops scans. Recurring native schedules need the upstream OS scheduler worker. The installed five-minute job and daily events job are managed by Hermes. |
| **Events** | Browse Hermes event history and upcoming dates, narrow by location and source, read details, and download an ICS file. |
| **Pipeline** | Triage new URLs, score a shortlist, track applications, review reports, and compare assessed offers. Open an evaluated row to work on its CV, letter or application. |
| **Follow-ups** | See due and upcoming follow-ups, choose application-specific cadence, prepare drafts and log your own contact activity. The nav item is tied to the profile setting. |
| **Portals** | See the employer boards and scan health. Verify board connections or resolve broken links. The automated priority scan reads the harness [Ireland watchlist](../config/ireland-watchlist.yml). |
| **Analytics** | Inspect the funnel, outcomes, role or channel breakdowns and search insights. Accurate results depend on recording applications and outcomes. |
| **CV** | Edit and preview the master CV. To replace it, select **Upload PDF / TeX**, review the CLI-converted Markdown, then select **Update cv.md**. |
| **Documents** | Browse generated application documents and locate existing CVs or letters. |
| **Config** | Choose an installed AI CLI, inspect detected options and configure document templates. The private `config/profile.yml` holds your profile and search preferences. |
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
| `node scripts/run.mjs tick --scan-only` | Checks current job sources without evaluation or Telegram delivery. |
| `node scripts/run.mjs enqueue "<job URL>"` | Adds a specific employer posting for evaluation on the next tick. A qualifying match can send a link and PDF. |

## Limitations and trade-offs

- **Coverage takes time.** A five-minute scan is a cadence, not a delivery guarantee. The posting must be visible on a monitored board, then evaluation and CV rendering take additional time. The wider sweep is budgeted and can report partial coverage or resume later. LinkedIn intake depends on when an alert arrives, whether Gmail can read it, and whether the posting can be matched to a verified employer link.
- **Event updates are scheduled.** The calendar displays the latest saved Hermes results. Opening it does not fetch new calendar data from the public web. There is no booking or live two-way calendar sync. The ICS export may omit closed, restricted or unconfirmed entries that remain in the history. Eventbrite's site terms prohibit automated extraction, so following organisers and receiving their alerts affects coverage. [Eventbrite terms](https://www.eventbrite.ie/help/en-ie/articles/251210/eventbrite-terms-of-service/)
- **Punctuation is cleaned in the dashboard and the Events download.** Editable source documents and previously generated CVs keep their original text. External registration sites have their own copy.
- **Local runtime.** The dashboard binds to this PC. The browser can close while background work continues, but Windows, WSL, Hermes, and the network must be up. Keep the project private and do not publish the dashboard port. Codex receives the inputs needed to evaluate or tailor a posting, and Telegram receives the completed alerts and PDFs you requested.
- **Native features retain their prerequisites.** Browser-assisted Apply depends on Playwright and on the employer form, which can require authentication or unsupported fields. Upstream offers richer live progress and agent-assisted workflows with Claude Code. Some plugins, alternative CLIs and external integrations require setup or credentials. Availability depends on their individual requirements.
- **AI outputs need review.** A fit score is an estimate. The workflow checks the PDF against CV evidence, and you still need to check wording and facts. Closed roles, ambiguous work location and inaccessible job descriptions may require manual review.
- **Updates require a compatibility check.** This installation uses a fixed upstream revision. The Events overlay is regenerated during setup or dashboard launch. Recheck compatibility and run the tests before changing the pinned revision. Preserve the private tracker, CV, events, and delivery records when rebuilding.
