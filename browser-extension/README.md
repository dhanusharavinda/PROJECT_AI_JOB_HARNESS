# Apply Companion

A local Chrome/Brave extension for reviewing and filling job application forms in your existing browser session. It does not run an AI model, call the harness server, or send your resume to a model provider. Its first version uses conservative field matching and exact remembered answers. You decide when to fill and submit.

## Install

1. In Chrome open `chrome://extensions`. In Brave open `brave://extensions`.
2. Enable **Developer mode**, choose **Load unpacked**, and select this folder:

   `C:\SecondBrain\PROJECTS\PROJECT_AI_JOB_HARNESS\browser-extension`

3. Pin **Apply Companion, local review** in your browser toolbar.
4. Open an employer application form in its own tab and click the extension icon. The side panel opens for that tab.

Use a current Chrome or Brave version with Chromium side panel support. No build, API key, local server or special browser session is needed. The bundled `vendor` files must remain alongside the extension. A release ZIP is also available under `work/releases`; extract it first, then load the extracted folder.

## Use

1. In **Profile & resume**, select your PDF or plain text resume, up to 3 MB. The original file is stored locally for attachment. PDF extraction is local and supports up to 40 pages. Image-only PDFs need external OCR or manual profile entry.
2. Review contact suggestions. A clear first-line name, explicit international phone, unique email and top-of-page links can be proposed. Click **Copy to profile** for each correct value, enter other contact fields, then **Save reviewed profile**. No extracted fact fills an application before you review and save it. First and last names are entered explicitly, since splitting names is culturally ambiguous.
3. In **Review**, click **Scan page**. The extension lists questions first, then grounded proposals, manual controls and existing answers. Nothing is changed by a scan.
4. Give unknown answers inline. Choose **Use once**, **Remember on this site**, or **Remember on all sites**, then **Use answer**. Saved answers require matching question wording, context, type and option labels. They are proposed for review on future forms.
5. Review every value. Known profile fields start selected. Resume attachment and all remembered answers start unselected and require your choice on every new page. Salary, eligibility, sponsorship and other sensitive facts are never inferred from the resume or context.
6. Choose **Fill selected fields**. The extension changes only the reviewed empty controls. It preserves existing answers, reports rejected values, and never clicks page buttons. Review the website yourself. Choose Next and Submit yourself.

Enable **Watch for new fields** for a local scan every 1.8 seconds while this Review panel is visible. Newly revealed questions appear without waiting for another manual scan. It does not fill automatically. Draft answers survive same-page rescans. Page navigation requires a fresh review; navigating to another origin can also require clicking the extension icon again to grant access. Watching stops on access failure or an excluded site. With watching off, use Scan page after revealing fields or advancing a step.

## What it supports

- Labelled, visible, editable native text inputs, textareas, single selects, radio groups with fieldset legends, and explicit resume file inputs on the top-level page.
- Exact profile label matching, exact option matching, reviewed one-time answers, resume attachments that match the input's accepted file types, and per-origin or all-site answer memory.
- React-style native value setters plus input/change events, with a retained-value check and manual recovery when the website rejects a value.

Custom ATS comboboxes, contenteditable editors, shadow DOM, every embedded frame, unlabeled controls, checkboxes, consent, account passwords, CAPTCHA, page buttons and pagination are manual. Workday and other complex ATS forms can have supported native fields mixed with unsupported widgets. This is not universal ATS automation and does not draft essays or infer work history. Context notes stay beside the form as your reference.

LinkedIn's apex domain and every subdomain are blocked, including trailing-dot hosts. All frames are excluded, so LinkedIn embeds cannot be accessed either. The worker validates the tab URL before injection, the page function checks its own URL and top-frame identity on every execution, and filling is bound to the scanned document ID, document token, full URL and field signature. No background content script, broad host permission or page message bridge is installed.

## Storage and privacy

Resume bytes, extracted text, reviewed profile, context and answers live in `chrome.storage.local`, restricted to trusted extension contexts. They persist across browser restarts and extension reloads in this browser profile. They are not synchronized to other browsers. Browser profile deletion, clearing extension data or uninstalling the extension can remove them. Browser storage is not an encrypted vault.

In **Answers**, edit or delete remembered answers and export/import a JSON backup. Backups include profile, context and answers, but exclude resume files. Import merges answers by exact question and scope, replacing matching entries, and updates profile fields from the backup. Review imported data before filling. Backups contain personal information; store them privately. Use **Remove** in Profile & resume to delete the saved resume. Profile fields and context remain independently editable.

The extension makes no model/API calls, has no keys, telemetry or local HTTP endpoint, and uses no remote scripts. Its CSP forbids extension network requests. After you choose Fill, the receiving website can read the values and upload the selected resume. Some websites save or process input immediately. The extension never invokes Submit, clicks a page control or presses Enter. It blocks synchronous HTML submit events during its fill operation, but it cannot guarantee that arbitrary website JavaScript will never autosave or send data through its own network code. Final submission remains your manual action.

## Verification and development

From this folder:

```powershell
npm ci --ignore-scripts
npm test
npm run fixture
```

The form fixture is at `http://127.0.0.1:3778/fixtures/application.html`. It uses synthetic content and a local submission counter. Load the extension in a test browser profile, enter synthetic profile data, scan this page, answer an eligibility question, choose fields, fill, and verify consent stays untouched and the submission count stays zero. Reveal another question to verify Watch mode. Manually submit afterward to confirm you retain control.

The synthetic panel preview is at `http://127.0.0.1:3778/preview?tab=1`. It previews the interface with fake browser APIs and synthetic contact data; it cannot fill a real page. The development server binds only to `127.0.0.1` and serves a fixed allowlist. It is never required for the installed extension.

Tests cover mapping, unknown answers, scoped memory, currency-sensitive option matching, consent, existing values, direct DOM filling, zero submit/click counts, synchronous submit interception, stale documents/fields, dynamic questions, file acceptance and LinkedIn/frame exclusion. The DOM suite does not prove compatibility with every ATS or installed-extension behavior in Chrome/Brave. Perform the fixture smoke check after installing.

`npm run vendor` recreates checked-in PDF.js modules and the Apache license from the pinned dependency. `vendor/provenance.json` records version and SHA-256 hashes. The legacy module build includes compatibility polyfills and avoids runtime CDNs. The ZIP packaging script includes only runtime files, README and third-party provenance/license.

Official implementation references: [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), [Chrome scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting), [Chrome storage access levels](https://developer.chrome.com/docs/extensions/reference/api/storage), [Chrome side panels](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [Mozilla PDF.js](https://mozilla.github.io/pdf.js/examples/).
