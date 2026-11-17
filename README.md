# Ireland AI Job Harness

Career Ops finds and tracks AI jobs, Codex scores postings and tailors CVs, and Hermes runs the search and sends private Telegram updates. You review every application and submit it yourself.

## Open the dashboard

Double-click **Career Ops** on the Windows desktop. The PowerShell launcher starts the local dashboard in the background, waits for it to respond, and opens the Kanban board. Repeated clicks reuse the running server. Startup logs are saved in `private/launcher-logs`. Opening the dashboard also resumes evaluation of queued jobs. Job searches follow the saved schedules or your **Run pipeline** action.

To install the shortcut in another checkout, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/start-career-ops.ps1 -InstallShortcut`. The launcher uses the port saved in `private/harness.json`.

With the local server running, open [Career Ops](http://127.0.0.1:3011). Use **Explore** for discovery, **Pipeline** for pending jobs and evaluated applications, **CV** to review your master CV, and **Apply** for assisted form filling. Open **Events** for the Hermes calendar, Galway filters, and calendar export. Career Ops can draft cover letters, recruiter messages, and follow-up emails on request. You send any outreach yourself.

If this is your first visit, follow [Start here in two minutes](docs/CAREER_OPS_GUIDE.md#start-here-in-two-minutes). The guide also lists the [running schedules](docs/CAREER_OPS_GUIDE.md#what-runs-automatically), dashboard features, native modes and limitations.

To see events on your Android home screen, follow the [Omalauncher widget setup](docs/OMALAUNCHER_EVENTS.md).

Run these from PowerShell to launch the dashboard or inspect the overnight worker.

```powershell
Set-Location C:\SecondBrain\PROJECTS\PROJECT_AI_JOB_HARNESS
npm.cmd run ui
# Use a second PowerShell window for these checks.
npm.cmd run doctor
npm.cmd run status
./scripts/hermes.ps1 status
./scripts/events.ps1 status
```

## From posting to Telegram

1. Every five minutes, Hermes calls the existing Career Ops employer scanner and imports any saved LinkedIn alert files. The priority watchlist revalidates the employer responses each time. A broader Ireland-filtered sweep runs every six hours by default and saves a resume checkpoint when it reaches its time budget.
2. Career Ops records new jobs. The first scan establishes a silent baseline so older postings are available in the dashboard without flooding Telegram. The worker avoids duplicates when a LinkedIn alert can be matched to a direct employer posting.
3. Codex evaluates a live job description against the private master CV. For a verified Ireland-eligible match with at least **4/5** and an apply verdict, Hermes sends the employer link. Unclear locations, unreadable descriptions, and ambiguous LinkedIn matches are available for manual review.
4. Career Ops tailors and renders an A4 CV, checks claims against the source material, and saves the PDF and report. Hermes sends the verified PDF with the direct application link. Select the job in **Pipeline** to read the assessment or tailor a cover letter. Review the CV and submit on the employer site.

The worker runs with the dashboard and Codex desktop closed, provided Windows, WSL, Hermes and the network are available. The normal scan wait is up to five minutes after a watched board exposes the role, plus the time to check and score it. CV generation adds another step. LinkedIn controls its own email cadence. Some postings appear first on employer boards, and coverage varies by source.

## Setup from a fresh checkout

Requirements are Windows with Node.js 22.18 or later, Git, a signed-in Codex CLI, and an existing Hermes WSL gateway with a private Telegram recipient in its allowlist. The default distribution is Ubuntu-24.04. Desktop Python 3 runs the bridge tests. Runtime uses WSL Python. Internet access is required for live sources, the model, and Telegram.

```powershell
./scripts/setup.ps1
codex login status
npm.cmd run doctor
npm.cmd test
```

Setup installs a pinned Career Ops checkout, Playwright Chromium, and the dashboard. Add a factual master CV at `private/career-ops-data/cv.md`. The upstream profile example is copied to `private/career-ops-data/config/profile.example.yml` when needed. Copy it to `profile.yml` and replace the example details with your own verified information. For Ireland, set the output language to English and include work authorisation only if documented. The CV and profile in this installation were seeded from the local two-page AI Engineer CV. Review them in **CV** before reusing any tailored PDF.

```powershell
# Confirm detection and baseline without calling Codex or delivering jobs.
node scripts/run.mjs tick --scan-only
# Optional private Telegram text test.
node scripts/run.mjs test-telegram
# Install and start the five-minute schedule.
./scripts/hermes.ps1 install
./scripts/hermes.ps1 start
./scripts/hermes.ps1 status
```

Use `./scripts/hermes.ps1 run` to queue an immediate run, `stop` to pause, or `uninstall` to remove the schedule. Uninstall keeps your CV, tracker and delivery history. To explicitly evaluate one existing role, run `node scripts/run.mjs enqueue "<employer job URL>"`, then wait for the next tick or call `npm.cmd run tick`. A strong match can send a real alert and CV.

## Sources, events and settings

- **Priority employers.** Edit [the Ireland watchlist](config/ireland-watchlist.yml) to add supported public careers boards and refine titles or locations. The watchlist includes Applied AI, ML, LLM, MLOps, AI platform and forward-deployed engineering roles where the employer lists Ireland. Manually review roles that say only EMEA or Remote and do not specify where you can work.
- **LinkedIn and PC-off monitoring.** Use Dots with authorized Gmail where eligible, or deploy the Career Ops worker on an always-on host. The cloud worker verifies the intended Gmail address and searches by sender. Career Ops scores verified job descriptions separately. You can also paste existing alerts manually. [Cloud job watch](docs/CLOUD_JOB_WATCH.md)
- **Irish events and hackathons.** At 08:30 Dublin time, Hermes checks GradIreland, Eventbrite alerts and organiser pages, including a dedicated search for Galway and Ireland-eligible hackathons. It highlights hackathons in Events and includes a separate Hackathons section in Telegram when there are new or materially changed listings. Future events remain visible with their ticket status even after registration closes. Hermes writes an ICS file for precisely timed events and records required source coverage.
- **Configuration.** Defaults live in [harness.example.json](config/harness.example.json). Copy it to `private/harness.json` to set a different port, threshold, batch size, path or broad-scan cadence. Relative paths are resolved from the project directory. Run status after each change. Keep the Windows account that signed in to Codex as the account running the schedule.
- **Model usage.** Discovery and email import do not use inference. Evaluation and CV tailoring use your Codex access. The optional events task uses the model already configured in Hermes. DeepSeek Harness is outside the runtime. A DeepSeek API comparison can be done separately through Career Ops' existing OpenAI-compatible scripts.

## Inspect and recover

| Symptom | What to check |
|---|---|
| Dashboard will not open | Double-click the Career Ops desktop shortcut. If it reports an error, check `private/launcher-logs` and the port in `private/harness.json`. The dashboard uses loopback only. |
| Jobs are missing | Check the watchlist and `npm.cmd run status`. An unreachable board, broad timeout or dataset error is recorded in the scan summary. |
| Job appears with no PDF | Check Pipeline and worker status for `baseline`, `review`, `skip`, or `failed`. A strong fit needs a readable job description and a valid PDF. Use `enqueue` to retry a reviewed or failed URL after fixing the cause. |
| Telegram is quiet | A normal empty or baseline scan is silent. Check the five-minute job status, the private destination with `doctor`, and the optional text test. |
| Telegram link arrived but PDF did not | Check Career Ops output and worker status. A failed upload can retry without rerunning the model if its PDF exists. If Telegram accepted a send just before a timeout, a retry can result in a duplicate. |
| Nothing arrived overnight | Check the Dots schedule or cloud worker, Gmail authorization and the last scan receipt. The legacy Hermes job watcher needs Windows awake. |
| Worker says `spawn codex ENOENT` | In PowerShell locate it with `(Get-Command codex.exe).Source` and set `codex` to that absolute executable path in `private/harness.json`. Update it if a Codex desktop upgrade changes its install path. |

Canonical CV, reports, tracker and PDFs live in `private/career-ops-data`. Delivery state lives in `private/harness-state/state.sqlite`. Event history lives in `private/events`. These directories are ignored by Git. Back them up privately. Keep credentials in the existing Codex and Hermes installations. [Architecture and file ownership](docs/ARCHITECTURE.md) explains which component owns each step.

## Git

The local checkout tracks the private GitHub repository on `main`. To enable its optional commit hook in a fresh clone, run `git config --local core.hooksPath scripts/git-hooks`. It pushes successful commits on `main` when the branch tracks `origin/main`. A failed push leaves your commit local. Run `git config --local --unset core.hooksPath` to disable this in the checkout.
