# Run job discovery while your PC is off

## Dots and Gmail

Open ChatGPT on the web or mobile and check whether your account offers Dots or Gmail event-triggered tasks. If available, connect the Gmail account receiving LinkedIn alerts. In a web or mobile chat, ask for a new-message trigger filtered to `jobalerts-noreply@linkedin.com`. Give it your target roles, Ireland work-location criteria and an instruction to notify you in ChatGPT only for new matches. Check the saved trigger in Scheduled. Use a separate time-based task for public employer boards if your workspace supports the required recurrence.

Gmail's sender or subject trigger is a rule. You can then ask Dots to judge the context of matching messages, such as whether an AI role actually involves engineering or whether remote work includes Ireland. That second decision is contextual. LinkedIn sends alerts on its own timetable.

A Dots result can contain a job link while the PC is off. The dashboard's CV, project bank and local Ollama are on the PC. Generating the same Career Ops PDFs and sending them through a bot while it is off needs a separate cloud worker, a private copy of the required Career Ops data, and provider access on that host. Dots and Career Ops have separate inboxes until a shared source or import path is configured.

[Dots access](https://learn.chatgpt.com/docs/dots#access) · [Connect Gmail to Dots](https://learn.chatgpt.com/docs/dots/computers-and-apps) · [Gmail triggers](https://learn.chatgpt.com/docs/automations#trigger-tasks-from-app-events)

## Always-on Career Ops worker

On a Linux host or other machine that stays on, clone this private harness, install Node 22.18 or later and Git, and run `node scripts/setup-cloud.mjs`. Install Chromium system dependencies if Playwright reports that they are missing.

Set up the existing private workspace and `private/harness.json` on that host. State and the workspace should be on persistent storage. Copy the master CV, profile and optional approved project bank privately. Keep a single writer for the live tracker. If you administer the dashboard on the host, use an SSH tunnel or other private access to its loopback port. Use the Config page on that host to edit scan windows and document settings. A Windows configuration that references Windows-only paths must be updated for the host.

1. Run `node scripts/run.mjs cloud-tick --scan-only` to check the boards and establish an initial baseline. It needs no Gmail or Telegram credentials.
2. For Gmail, enable the relevant sources in the host's private configuration. Set `CAREER_OPS_GMAIL_ADDRESS`, `CAREER_OPS_GMAIL_CLIENT_ID`, `CAREER_OPS_GMAIL_CLIENT_SECRET` if applicable, and a refresh token issued with `gmail.readonly` in `CAREER_OPS_GMAIL_REFRESH_TOKEN`. The worker verifies the account address before it queries messages. Enable Daily and Email for your saved LinkedIn searches. [Gmail OAuth](https://developers.google.com/workspace/gmail/api/auth/web-server)
3. For Telegram, create or choose a private bot, start its private chat on Telegram, then set `CAREER_OPS_TELEGRAM_BOT_TOKEN` and `CAREER_OPS_TELEGRAM_CHAT_ID` as host secrets. The worker sends directly through the Bot API. [Telegram bots](https://core.telegram.org/bots/tutorial)
4. Use a signed-in Codex CLI on that host for evaluations and cover letters. For CVs, choose from the providers configured on the host. Ollama uses the host's loopback service.
5. Invoke `node scripts/run.mjs cloud-tick` once with credentials available. On a successful run, schedule the same command every five minutes on the host. The worker applies your Dublin-time scan windows internally, with the default peak interval of ten minutes and off-peak interval of one hour. Use the scheduler's service account and secret store. The status command shows the last worker, scan and Gmail attempts.

For the first live verification, send or receive a genuine LinkedIn job alert, confirm it was imported, and verify one Telegram delivery with the PC off. This setup has no dependency on Hermes.
