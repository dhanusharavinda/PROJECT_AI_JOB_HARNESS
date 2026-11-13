# Architecture

Career Ops discovers jobs, evaluates fit, produces tailored CVs, and holds the application tracker. The harness adds scheduling, a durable processing queue, and Telegram delivery. The dashboard and automation use the same Career Ops data root.

```mermaid
flowchart LR
    subgraph sources["Job sources"]
        Boards["Employer ATS boards"]
        Mail["LinkedIn alert email"]
    end
    subgraph windows["Windows PC"]
        Worker["Node worker"]
        State[("Private SQLite queue")]
        Core["Career Ops scanner, importer and CV renderer"]
        Files[("Private Career Ops data")]
        UI["Career Ops dashboard<br/>localhost port 3011"]
        Inbox["Saved alert inbox"]
    end
    subgraph wsl["Existing Hermes on WSL"]
        Cron["Five-minute script-only cron"]
        Send["Hermes Telegram sender"]
    end

    Mail -->|"Read-only Gmail bridge, optional Dot or manual save"| Inbox
    Inbox --> Core
    Boards --> Core
    Cron --> Worker
    Worker <-->|"Checkpoints and delivery state"| State
    Worker <-->|"Invoke stock scripts and helpers"| Core
    Core <--> Files
    UI <--> Files
    Worker <-->|"Evaluation and CV drafts"| Codex["Codex CLI"]
    Worker -->|"Job link, then CV PDF"| Send
    Send --> Telegram["Your private Telegram chat"]
    Telegram --> You["You review and submit"]
    UI --> You
```

## What happens on a tick

1. **Start.** A Hermes cron launcher invokes Windows Node 22.18 or newer through WSL interop. SQLite holds a tick lock so overlapping runs do not process the same queue concurrently. Closing the dashboard leaves the scheduler available while the PC, WSL service, and network stay running.
2. **Import and scan.** The worker checks the LinkedIn file inbox with Career Ops `linkedin-watch.mjs`, then runs the employer watchlist using `scan.mjs` with cache revalidation at each tick. The first successful scan establishes a baseline so existing postings do not create a burst of notifications. The broader Career Ops `scan-ats-full.mjs` sweep runs after the priority work when due, every six hours by default, with a two-minute default budget. Dataset and board limits can produce partial coverage. Five-minute polling starts from when a role becomes visible at a monitored source, with evaluation time added before notification.
3. **Evaluate.** Queued employer URLs go through Career Ops public job-description retrieval and its Essentials evaluation with Codex. The agent runs in a read-only sandbox. The adapter validates the returned report and writes it through Career Ops helpers. By default, a score of at least 4 out of 5, an apply verdict, and evidence of an Ireland-eligible location are required for automatic delivery. A LinkedIn alert can proceed when it uniquely matches a known, live employer listing by company, exact title and location. Unresolved alerts stay available for manual review.
4. **Notify and prepare.** Hermes sends a high-fit job link to the owner's private Telegram chat. Career Ops then builds the CV draft using its stock tailoring prompt, renders the A4 PDF with strict fact checks, validates the PDF, and marks it ready in the tracker. Hermes sends a separate message with that job's PDF and link. The owner reviews the CV and submits the application.
5. **Recover.** SQLite stores canonical URLs, queue states, attempts, and delivery status. The worker uses bounded backoff for failed jobs. A PDF waiting for delivery is retried from disk. Acknowledged link alerts are recorded to avoid resending them during a retry. If a send times out after Telegram accepts it, a retry can still produce a duplicate.

## Code and data ownership

| Path or service | Responsibility |
| --- | --- |
| [`scripts/run.mjs`](../scripts/run.mjs) and [`scripts/hermes-cron.py`](../scripts/hermes-cron.py) | Run commands, start the dashboard, and manage the Hermes schedule. |
| [`src/worker.mjs`](../src/worker.mjs) and [`src/state.mjs`](../src/state.mjs) | Coordinate scans, priority work, retry timing, and delivery state. |
| [`src/career-ops.mjs`](../src/career-ops.mjs) | Reuse the upstream scanner, saved-alert importer, evaluation and tracker helpers, and CV renderer. |
| [`src/gmail.mjs`](../src/gmail.mjs) | Use read-only Codex Gmail calls for LinkedIn alerts and Eventbrite announcements. Write only sanitised intake and source coverage receipts. |
| [`src/telegram.mjs`](../src/telegram.mjs) and [`scripts/hermes-telegram.py`](../scripts/hermes-telegram.py) | Send messages and PDFs via the existing Hermes Telegram account. The destination comes from the configured private Telegram home. |
| `private/career-ops-data/` | Holds the master CV and profile, pipeline, tracker, reports, tailored output, and saved LinkedIn alerts. The UI and worker share this directory. |
| `private/harness-state/` | Holds the SQLite queue, discovery timestamps, and delivery records. Career Ops remains the place to update application statuses. |

The dashboard binds to loopback by default. The CV, profile, reports, and queue stay out of Git. The configured Codex session receives the material it needs to score and draft, and Telegram receives the delivered alerts and PDF copies. Keep the existing account credentials in Codex and Hermes. See [the example settings](../config/harness.example.json) and [ignored paths](../.gitignore).

## Optional sources and model choices

ChatGPT Dots can assist with incoming Gmail and a separate GradIreland and Eventbrite organiser digest on eligible accounts. A connected-PC handoff can put saved LinkedIn alerts in Career Ops' watched folder. Hermes can also run an independent daily events task against GradIreland, public organiser pages and saved organiser updates. It uses a separate private events history with optional calendar export. See [LinkedIn alerts and Irish tech events](EVENTS_AND_LINKEDIN.md).

The installed agent path uses Codex. If a model comparison becomes useful, test the DeepSeek API with Career Ops' existing OpenAI-compatible scripts. DeepSeek Harness is a separate agent runtime and is outside this deployment. [Career Ops model scripts](https://github.com/career-ops-hq/career-ops/blob/main/docs/SCRIPTS.md)
