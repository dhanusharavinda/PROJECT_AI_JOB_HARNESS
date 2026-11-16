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

The unpacked extension and its installation instructions live in [browser-extension](../browser-extension/README.md). Import your resume, review its extracted details and open the assistant on an employer application page. Review proposed answers, fill supported fields and answer unknown questions in the side panel. You submit the application manually.

Answer memory stays in this browser profile until you edit or delete it. Export a backup if you need it to survive clearing browser data or uninstalling the extension. LinkedIn pages are blocked. Custom widgets and embedded forms may require manual entry; the assistant must report them rather than guess.
