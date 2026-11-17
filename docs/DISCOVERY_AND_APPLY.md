# Discovery and application controls

## Run the combined job search

Use **Run pipeline** in Today, Explore or Pipeline. This searches the configured employer boards and enabled LinkedIn jobs, then adds new listings to the shared inbox. Source results show skipped sources, failures and new counts. It does not start hiring-post searches, retrieve email, submit applications or send outreach.

The existing job identity registry checks employer links and canonical job URLs across sources. Two listings without a shared identifier are not merged merely because their titles look similar. Evaluation and CV generation retain their separate controls and costs.

## Find Ireland hiring posts without AI tokens

Open **Config → LinkedIn discovery → Recruiter and hiring posts**. The local location keyword check uses Ireland, Dublin, Galway and Cork by default. It is case-insensitive, so adding uppercase duplicates is unnecessary. Customize the terms there.

**Add location keywords to LinkedIn post searches** is also enabled by default. It appends a quoted OR clause to each base query before scraping. Your base queries remain editable. Turning this off widens collection while retaining the independent local check. A remote EU vacancy that omits all selected terms can be missed when location targeting is on.

A keyword match is a search aid. A post can mention Dublin while describing an overseas vacancy, a closed role or advice. The interface shows its source text and distinguishes keyword matches from AI-reviewed results. Posts with no location match stay outside the matches view.

For semantic review, enable **Use AI to additionally check openings and location**, select Codex, Ollama or DeepSeek, enter an available model name and save. AI is optional. Saved decisions are cached; a saved-post recheck does not buy another Apify scrape. AI usage and Apify scraping charges are separate.

## Useful Apify controls

The jobs actor supports location, geographic ID, radius, posting age, company IDs, fewer than 10 applicants and result limits. Saved search URLs override its keyword/location inputs. Splitting by Ireland cities widens coverage and can multiply results and cost. Legacy experience and workplace filters can become search keywords rather than strict filters. [Jobs input documentation](https://apify.com/curious_coder/linkedin-jobs-scraper/input-schema)

The post actor offers search queries, newest-first sorting, posting age, author profiles and companies, author keywords, mentioned companies and content types. It has no dedicated vacancy-location field. Use location words in queries plus the local filter. Keep content type broad if you want ordinary recruiter feed posts, not only LinkedIn's job-type content. Reactions, comments and full author profiles are unnecessary for initial discovery. [Post input documentation](https://apify.com/harvestapi/linkedin-post-search/input-schema)

## Board and documents

Tracked applications move immediately between Kanban stages, with Undo and rollback if saving fails. A move records your progress; it does not apply for you. Untracked inbox listings must first be evaluated before stage moves are available.

**Skills and tools** visualizes demand in captured job descriptions across the whole pipeline. Counts and company breakdowns link back to real postings and quoted evidence. Selecting a skill explores its evidence rather than filtering the board. Jobs without captured descriptions do not contribute invented skills.

**Generate short cover letter** uses the selected tailoring provider and saved job/CV facts without asking for a questionnaire. Review and copy the resulting draft before sending it. It does not send anything automatically.

## Local application assistant

The unpacked extension and its installation instructions live in [browser-extension](../browser-extension/README.md). Reload the extension after updating. In its **Form options and connection**, copy the extension ID. Open **Config → Application assistant**, enter the ID and create a pairing token. Paste the token back into the extension and save the connection. It uses the CV tailoring provider selected in Config: Codex, Ollama or DeepSeek. Career Ops must be running on this PC for AI preparation.

Version 0.3 adds role profiles and automatic intermediate Next. Choose **Applying as** before preparing answers. AI Engineer and Data Engineer start as empty profiles, and you can add, rename or delete roles. Each role keeps its own reviewed experience, projects, optional profile overrides, resume and answers. Shared facts remain available across roles. A role name supplies a target, never evidence that you have its skills. A role without its own resume uses the existing shared resume only when its fallback option is enabled.

Upload the resume for the selected role, review its extracted text and save accurate facts and notes. Choose **Understand this form** on an employer application. The assistant reads labels, nearby instructions, section context and real dropdown choices before preparing grounded drafts from the selected role and shared evidence. It can reuse the meaning of reviewed answers within their role and website scopes. Sensitive questions still need an explicit answer to the same question. Review drafts and evidence, edit where needed, then choose **Fill selected fields**.

**Learn from approved answers** is enabled by default. Approval and successfully verified fills can save answers for the selected role and site, including your corrections. Each answer lets you choose a website scope and whether it belongs to this role or all roles. Choose one-time use or turn learning off when an answer should not be remembered. Consent, passwords and resume attachments are excluded from answer learning. Unreviewed imports are excluded from matching and AI until you review them.

**Automatically continue after filling** is enabled by default. After every selected fill succeeds, the values are checked and the form is rescanned. If required fields are complete, the extension can click one supported intermediate Next and scan the resulting step. Newly found questions still need review before filling. **Continue to next step** runs the same guarded action when you are ready to advance separately. Submission is always manual.

Automatic Next currently supports a unique visible enabled button labelled exactly Next, Next step or Continue, explicitly marked as a non-submit button inside the current panel of a native form. The form must expose an ordered step list or tab list that explicitly links each step to a distinct panel. Final-step, submission and confirmation language, ambiguous controls, missing required answers, validation errors, active service workers and changed documents stop progression. Other steppers, embedded forms and server-dependent transitions need manual navigation. This does not establish compatibility with a live employer's application system.

During guarded Next, outgoing requests from the application tab are paused and form submission methods are blocked. The tab's network rule explicitly lists all supported resource types, including top-level page navigation (`main_frame`). An installed Chromium test verifies that a cached native form submission cannot reach its local test server. Protection stays active after progression, including on the final review screen. A guarded live page is never unblocked because a delayed page callback could still attempt submission.

To submit yourself, choose **Return to manual control**, copy any unsaved answers, then explicitly choose **Reload for manual control**. Every guarded tab requires this fresh-tab handover: the protected tab closes before a new application tab opens. Unsaved fields may be lost and form progress may reset. Your saved role profiles and answer memory remain available, and automatic continuation turns off. This constraint limits automatic Next to supported client-side wizards; it does not provide an uninterrupted automatic journey through every employer form.

Native dropdowns, multi-selects, checkbox groups and supported ARIA widgets can be filled and checked. Unsupported editors get an editable answer with **Copy answer**. Consent and CAPTCHA stay manual. Codex and DeepSeek receive the reviewed facts and form context you send; Ollama processes them locally. Short-lived local result caching avoids repeating unchanged plans. Source quotations establish provenance; check that the suggested answer actually addresses the question.

Answer memory stays in this browser profile until you edit or delete it. Version 3 backups contain all roles, facts and answers, but exclude resume files, extracted resume text and pairing tokens. Export a backup before clearing browser data or uninstalling, then reattach resumes and review imported facts and answers after importing. Existing shared facts and answer scopes are retained during the local upgrade. LinkedIn pages are blocked. Embedded forms and custom widgets without readable controls may require manual entry. Older exact-match memories need resaving because matching now includes surrounding context and multiple-choice structure.
