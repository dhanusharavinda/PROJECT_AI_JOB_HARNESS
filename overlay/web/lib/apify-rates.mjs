// Apify Store Free-tier published event rates, verified 2026-11-17.
// Actor IDs are stable across display name and Store title changes.
const actor = (id, slug, label, priceLabel, extra) => ({
  id, label, priceLabel, extra, url: 'https://apify.com/' + slug + '/pricing',
});

export const scraperRates = {
  employer: { label: 'Employer watchlist', priceLabel: 'No Apify fee', extra: 'Direct employer boards.' },
  broad: { label: 'Broad ATS search', priceLabel: 'No Apify fee', extra: 'Direct ATS directories.' },
  linkedin: actor('hKByXkMQaC5Qt9UMN', 'curious_coder/linkedin-jobs-scraper', 'LinkedIn Jobs',
    '$2 / 1,000 jobs', '$0.00005 per start at default memory.'),
  irishjobs: actor('esJlt3ZtqBG4lPKOj', 'blackfalcondata/irishjobs-scraper', 'IrishJobs',
    '$1.45 / 1,000 results', '$0.005 per start per GB of memory, plus platform usage.'),
  indeed: actor('BIeK7ZcYUrdxDgOEQ', 'kaix/indeed-scraper', 'Indeed',
    '$0.05 / 1,000 jobs', '$0.00001 per start at default memory, plus platform usage.'),
  fantastic: actor('s3dtSTZSZWFtAVLn5', 'fantastic-jobs/career-site-job-listing-api', 'Fantastic.jobs',
    '$12 / 1,000 jobs', '$0.01 per start at default memory.'),
  posts: actor('buIWk2uOUzTmcLsuB', 'harvestapi/linkedin-post-search', 'LinkedIn hiring posts',
    '$2 / 1,000 posts', '$0.001 per empty search and $0.00005 per start at default memory.'),
  company: actor('UwSdACBp7ymaGUJjS', 'harvestapi/linkedin-company', 'LinkedIn company lookup',
    '$4 / 1,000 companies', '$0.00005 per start at default memory.'),
  profile: actor('LpVuK3Zozwuipa5bp', 'harvestapi/linkedin-profile-scraper', 'LinkedIn recruiter lookup',
    '$10 / 1,000 profiles with email search', 'On demand. An email address is not guaranteed.'),
};
