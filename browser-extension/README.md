# Apply Companion

A Chrome/Brave side panel that understands job application questions using your reviewed role profile, resume and saved answers. CareerOps supplies the AI provider you select in Config: Codex, Ollama or DeepSeek. The extension prepares drafts in your existing browser session, learns from answers you approve, fills only selected supported fields, checks the result and can continue to a supported next step. Consent and final submission stay manual. LinkedIn is excluded.

## Install and connect

1. Open `chrome://extensions` or `brave://extensions`, enable Developer mode, choose Load unpacked, and select `C:\SecondBrain\PROJECTS\PROJECT_AI_JOB_HARNESS\browser-extension`.
2. Pin Apply Companion, local review. Open an employer application and click the extension icon to grant access to that tab.
3. Expand Form options and connection in the panel and copy its extension ID.
4. In [CareerOps Config](http://127.0.0.1:3011/config), select and configure your provider. Paste the extension ID in the application assistant connection section, pair it, and copy the pairing token.
5. Paste the token into the extension and choose Save connection. Check confirms the paired provider. Keep CareerOps running on this computer while preparing AI answers.

Use a current Chrome or Brave release with Chromium side panels. The extension needs no build or special browser session. Its bundled vendor files must remain present. After an update, reload the unpacked extension. An extracted release ZIP can also be loaded unpacked.

Version 0.3 adds Chrome's declarative network request permission for guarded Next. It can block requests from the application tab while protected. Close any protected application tabs before reloading, updating or disabling the extension, since removing an extension also removes its network protection.

The connection is fixed to `http://127.0.0.1:3011/api/application-assistant`. Chrome's loopback host permission cannot restrict a port, so the extension CSP and request code restrict network requests to that local app. Pairing binds the token to your extension's origin. Provider credentials stay in CareerOps. Disconnect removes the browser's pairing token, without deleting profile data.

## Prepare an application

1. Choose your target in Applying as. AI Engineer and Data Engineer start with no claimed skills or experience. Add, rename, switch or delete roles in Profile & resume. Choose a PDF or plain text resume for the selected role, up to 3 MB. Extraction is local, supports up to 40 pages and can miss scanned text or links. Review the extracted text and explicitly enable its use for drafting. The original file remains available for a separately selected attachment. A migrated shared resume remains available through the clearly labelled base fallback.
2. Check contact suggestions, copy accurate values into your shared profile, and save the reviewed profile. Add factual experience and projects for this role. Optional role-specific details can override an accurate shared value, such as a portfolio URL. Shared notes stay separate. Leave unknown facts blank.
3. Choose Understand this form. The panel scans questions, labels, help text, nearby role context and available choices. If enabled, it may open and close at most 12 supported dropdowns to read choices. It selects no options during inspection.
4. The chosen AI interprets the form with your reviewed facts and allowed saved memories. Read its confidence, explanation and source evidence. Unknown or unsupported facts become questions. Eligibility, salary, sponsorship, demographic and other sensitive facts are never inferred. Consent always remains on the website.
5. Review prose drafts in the editor. Correct them if needed, then choose Use reviewed answer. Learning is on by default: the editor defaults to remembering your approved answer for this role on this site. Choose Use once, Remember on all sites, or Shared across all roles when appropriate. Supported drafts become selected proposals. Unsupported controls retain a reviewed answer with Copy current answer.
6. Select any other proposals you want to use, then choose Fill selected fields. The extension checks retained values, rescans, preserves existing answers, and keeps failures available to copy. With learning enabled, successfully filled answers that you selected also become approved memories. Raw AI drafts and unapproved text never become memories.
7. Automatically continue after filling is on by default. After a successful fill and rescan, it tries one supported next step only if no required fields remain unresolved. Continue to next step also handles an already completed step. New fields are scanned but never sent automatically to AI. Review them, then choose Understand this form when needed. Final Submit always remains your action.

Nothing is filled just because a model answered. All initial proposals start unselected. A fresh form or changed field requires review again. User-edited drafts survive same-page rescans when the field identity and signature remain unchanged. If reviewed facts or the form change during AI preparation, the result is rejected and you can retry.

Watch for new fields runs a local scan every 1.8 seconds while Review is visible. It pauses during AI preparation and never calls a model or fills automatically. After revealing a new section or advancing a step, use Understand this form again to obtain contextual drafts. Local quick-fill, known fields only uses exact saved facts without AI. A provider error never silently falls back to another provider.

## Supported controls and recovery

Supported top-level controls include labelled native text fields, textareas, single and multiple selects, radio groups, labelled non-consent checkbox groups, explicit resume inputs, and conservatively associated ARIA combobox/listbox widgets. Option labels must match observed choices exactly. Native value setters and input/change events support controlled page inputs, with a retained-value check after filling.

Open shadow-root controls are included where readable; closed components may need manual entry. Complex widgets with no trustworthy option association, all embedded frames, unlabeled controls, account passwords, CAPTCHA and consent require manual interaction. A known labelled unsupported control can still receive a contextual draft to review and copy. Open a trusted embedded employer form in its own tab when possible. This is bounded assistance, not universal ATS automation.

LinkedIn's apex domain and every subdomain, including trailing-dot hosts, are blocked before injection and inside each page operation. Page identity, document ID, URL, token and field signature are checked before filling. The extension has no background content script or broad employer-site host access. A next-step action requires one clearly identified non-final control and current form validation. Ambiguous, unknown and final controls remain manual.

Next runs with outgoing requests paused for the application tab and page submit/network guards active. This supports client-side form steps. A step that needs a server may be unable to continue. Return to manual control turns off automatic continuation. For a protected tab, the panel then offers a separate Reload for manual control action with an unsaved-fields warning. That closes the guarded tab and opens a fresh application tab, discarding delayed page operations before requests resume. Unsaved fields may be lost, including completed earlier steps. Copy unsaved answers first. No blocked action is replayed and Submit is never clicked. Click the extension icon in the fresh tab to reconnect if needed. For server-backed applications or when preserving unsaved step state matters, leave automatic continuation off and navigate manually.

## Memory and privacy

Reviewed profile, resume bytes/text, context and answers are saved in this browser profile's `chrome.storage.local`, restricted to trusted extension contexts. They survive browser restarts and extension reloads until deleted, browser data is cleared, or the extension is removed. They are not synchronized to other browsers or stored in an encrypted vault.

The pairing token is kept separately in trusted extension storage and CareerOps' private local pairing configuration. It is never included in model input or exported backups. CareerOps also caches generated plans and their source quotations locally under `.harness/application-plans` in its data directory. Cached results are reused for up to 15 minutes. Cleanup during subsequent plan generation retains at most 24 files and removes expired entries, so expired files can remain on disk until another plan is generated. Raw form input is not retained in that plan cache.

Learning improves the reviewed evidence available for later answers. It does not retrain a model or infer personal facts from browsing. The visible Learn from approved answers toggle can be disabled at any time; you can still explicitly remember an individual answer. AI can reuse the meaning of an approved answer or correction for a differently worded question, within its saved role and website scope. Saved question metadata includes the label, help text, section, nearby text and choices. Only the active role and shared reviewed answers reach either local matching or the model. Role corrections take priority over shared memories for the same question and website scope. Changing role or reviewed facts invalidates current drafts and changes the provider cache input.

Sensitive answers require an exact question/options/context match and explicit selection on every form. Answers shows counts, source, approval date and whether each memory belongs to this role or all roles. Edit or delete any memory there. Saving a correction makes it reviewed evidence for future drafts. Multi-choice answers retain an array of choices. Role context, projects and resume remain separately reviewable. Switching roles retains unsaved role notes only while the current panel remains open.

Version 3 backups include all roles, profile notes, project context and scoped answers. They exclude every resume file, extracted resume text and pairing token. Versions 1 and 2 still import. Imported role profiles are added separately, preserving existing roles, answers and resumes. Shared profile fields from a backup are merged into the shared profile and must be reviewed again. Imported answers retain their website scope and stay excluded from both local matching and AI until saved as reviewed. Backups contain personal information and should be kept private.

Choosing Understand sends form context and reviewed text facts to the local CareerOps bridge. Codex and DeepSeek use their configured provider; Ollama uses your local model. Unreviewed resume text, resume file bytes and pairing credentials are excluded from model requests. No telemetry, remote scripts or automatic provider fallback are included.

Choosing Fill shares the selected values with the employer website. Websites can save or process values immediately. The extension blocks synchronous HTML submit events during filling but cannot prevent arbitrary website JavaScript from autosaving. Final submission is your manual action.

## Verification and development

From this folder:

```powershell
npm ci --ignore-scripts
npm test
npm run fixture
```

The form fixture is [local application fixture](http://127.0.0.1:3778/fixtures/application.html). Load the extension in a test profile and use synthetic facts. Check native and multiple choices, dropdown inspection, stale-field rejection, manual consent, retained values and a zero submission count. Test a newly revealed question and copying an unsupported answer. Manually submit afterward to confirm you retain control.

The [synthetic panel preview](http://127.0.0.1:3778/preview?tab=1) uses fake browser APIs, synthetic resume data and a deterministic simulated AI response. It makes no real model call and cannot fill a real application. Click Understand this form to review grounded prose, salary clarification, multiple tools and an unsupported editor. Its fill action changes only the in-memory demonstration snapshot.

The fixture server binds to `127.0.0.1` and serves a fixed allowlist. It is not required by an installed extension. Tests cover reviewed context boundaries, response merging, source/copy behavior, sensitive and consent guards, multi-choice mapping, transport restrictions, DOM controls, exact memory and stale identities. These checks do not prove compatibility with every live ATS or replace an installed-extension smoke test.

`npm run vendor` recreates pinned PDF.js modules and their Apache license. `vendor/provenance.json` records hashes. Packaging includes runtime files and third-party provenance; preview fixtures are excluded.

Official references: [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting), [Chrome storage access levels](https://developer.chrome.com/docs/extensions/reference/api/storage), [Chrome side panels](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [Mozilla PDF.js](https://mozilla.github.io/pdf.js/examples/).
