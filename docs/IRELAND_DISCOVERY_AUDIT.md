# Ireland job discovery audit, 17 November 2026

## What the pipeline missed

The previous employer run read nine boards and 2,530 postings. Title filters removed 2,471, location filters removed 47, and the remaining 12 were duplicates. LinkedIn separately returned 30 postings, of which 28 were already known. Its dataset labelled one posting entry level, 12 mid-senior and 17 not applicable. Six titles explicitly mentioned senior, lead or a similar level. The applicant's LinkedIn search and this narrow, 24-hour API query covered different pools.

The revised search reserves space for an early-career LinkedIn query, uses structured experience filters when supported and checks the actual job description for required experience. Explicit inclusion and exclusion terms remain configurable. An adjacent software or data title can qualify under the default AI search when its duties provide evidence of relevant work. A company mentioning AI in passing gives insufficient evidence. Pinterest was added to the direct watchlist after its live board returned a Dublin ML internship.

A live LinkedIn collection returned 30 results for $0.06005. Replaying those same results through the revised admission check recovered two new postings, a Junior Data Scientist and an AI training internship. Thirteen other eligible listings were already known. Nine records failed the role check and six failed the experience check. The test covered a finite result window. An open role outside that window can remain available for applications. For example, Arm's Galway Graduate ML Software Engineer listing was posted on 3 November with a stated 22 November deadline. [Employer listing](https://careers.arm.com/job/galway/graduate-ml-software-engineer/33099/102806620832)

## Active software and verification

| Job source in Config | Verification | Use |
| --- | --- | --- |
| Career Ops employer boards | All nine original Greenhouse endpoints returned jobs. The expanded ten-board scan returned 2,704 postings before filtering. | Monitor selected employers directly. Edit title and location terms and set the result limit. |
| Career Ops broad ATS | Live provider checks returned postings from Greenhouse, Lever, Ashby, Workday, iCIMS, BambooHR, Paylocity and JOIN. Two records were decoded from the public Workable feed. Some individual boards failed or returned HTTP 429. | Select ATS platforms, a time and board budget, freshness window and result limit. Check the receipt for partial sweeps. |
| LinkedIn Jobs | Confirmed real authenticated actor output, pricing receipt and comparisons with a public early-career LinkedIn search. | Find listings on LinkedIn. Use the 24-hour window for monitoring or a week/month for older openings. Custom LinkedIn search URLs take precedence over generated queries. |
| Fantastic.jobs career sites | The seven-day Irish pilot returned three valid, previously unseen jobs at $0.046 total. | Expand employer coverage. It overlaps the broad ATS search. Its index delay makes it more useful for coverage than immediate alerts. It is optional in Config. |

Four job sources can feed the board. Separately, the hiring-post search returned ten posts in its latest verified Apify run. Company and recruiter/profile lookup are on demand. The account showed no completed runs for those two actors during verification. Gmail imports and GradIreland/Eventbrite event discovery have their own receipts. The event digest recorded successful GradIreland and public Eventbrite coverage, and marked Eventbrite email intake stale.

## Which source is worth adding

| Optional actor | What it would add | Price on the Apify Free tier |
| --- | --- | --- |
| Fantastic.jobs | Employer career-site aggregation, direct job URLs, country and estimated experience bands. A useful second pass on a wider market. | The pilot's three results cost $0.036 plus $0.01 to start. [Actor](https://apify.com/fantastic-jobs/career-site-job-listing-api) |
| IrishJobs | Ireland-specific inventory, county/radius filters, batch queries and incremental new/updated results. The vendor says IrishJobs ignores the experience filter, so the local JD check matters. | $1.45 per 1,000 results, plus startup and platform usage. [Inputs](https://apify.com/blackfalcondata/irishjobs-scraper/input-schema) · [Prices](https://apify.com/blackfalcondata/irishjobs-scraper/pricing) |
| Indeed | Broad listings with country set to IE and recent-first sorting. Its overlap with the user's existing board has yet to be measured. | $0.05 per 1,000 jobs, plus startup and platform usage. [Inputs](https://apify.com/kaix/indeed-scraper/input-schema) · [Prices](https://apify.com/kaix/indeed-scraper/pricing) |

On 17 November 2026, IrishJobs and Indeed Ireland joined the job pipeline. Both use the shared Apify token and send results through the same relevance, duplicate and evaluation checks. In the first live run, IrishJobs returned 10 listings and added 3. Indeed returned 5, of which 4 were excluded on experience and 1 on title. Apify reported $0.02276 for the two runs combined. Both sources have independent switches, result limits and optional recurring schedules in Config.

The video's author saves a filtered Apify search, schedules it, and imports an XML dataset into Job Boardly. Career Ops can use the search and scheduling pattern directly. The harness consumes JSON and already has a board. [Video, search setup](https://www.youtube.com/watch?v=p96zMGQdKUU&t=110s) · [Scheduling](https://www.youtube.com/watch?v=p96zMGQdKUU&t=311s) · [Field mapping](https://www.youtube.com/watch?v=p96zMGQdKUU&t=632s)

## Using the dashboard

1. Open **Config → Jobs**. Enable the sources you want, set their individual limits and choose all enabled sources or a selection at run time. The other Config sections cover hiring posts, events and schedules, models, and connections.
2. Open **Pipeline → Run pipeline**. Review the source counters and run history for exclusions, duplicates, added jobs and cost. The harness reserves the actor fee limit until Apify reports a charge. Some actors also incur platform usage. **Config → Jobs → Apify spending this billing cycle** shows reported charges by actor across your account, including runs started outside Career Ops.
3. Use **Early career first** to prioritize early titles and evidence of a stated minimum of three years or less. The adjacent checkbox narrows the view. Older cards remain accessible.
4. Each accepted, deduplicated posting enters the fit-evaluation queue. The dashboard launcher or worker must be running for it to advance. The evaluator can reuse a prior report, record a score, or mark a posting for review when it cannot establish a required fact. Evaluation token counts appear separately from collection charges. Codex does not supply an invoice price to this harness.
5. Click a card for the score, fit, gap, blockers, full report and available documents. Drag to **Rejected** to set a posting aside. **Flagged** suppresses that listing and known URL aliases in future searches. Use **Restore posting** or **Remove flag** to reverse your choice. Flags apply to individual vacancies. Different requisitions with similar titles stay separate.
6. **Fit columns to window** fits the desktop board and wraps it on narrow screens. Clear it for wider, horizontally scrollable columns.
