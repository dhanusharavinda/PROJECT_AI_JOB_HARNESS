// Counts use unique source postings, never CV mentions or generated evaluations.
export function skillDemand(jobs) {
  const postings = new Map();
  for (const job of jobs) {
    const key = job.postingKey || job.url?.trim().replace(/\/$/, '') || job.id;
    const existing = postings.get(key);
    if (!existing || job.skills.length > existing.skills.length) postings.set(key, job);
  }
  const captured = [...postings.values()].filter(job => job.evidenceSource !== 'No job description captured');
  const skillRows = new Map();
  const companies = new Map();
  for (const job of captured) {
    const companyKey = job.company.trim().toLocaleLowerCase();
    if (!companies.has(companyKey)) companies.set(companyKey, { name: job.company, postings: 0, skills: new Map() });
    const company = companies.get(companyKey);
    company.postings++;
    for (const name of new Set(job.skills.map(item => item.name))) {
      if (!skillRows.has(name)) skillRows.set(name, { name, postings: [], companies: new Set() });
      const row = skillRows.get(name);
      row.postings.push({ ...job, quote: job.skills.find(item => item.name === name).quote });
      row.companies.add(companyKey);
      company.skills.set(name, (company.skills.get(name) ?? 0) + 1);
    }
  }
  return {
    total: postings.size, captured: captured.length,
    skills: [...skillRows.values()].map(row => ({ ...row, companies: row.companies.size }))
      .sort((a, b) => b.postings.length - a.postings.length || a.name.localeCompare(b.name)),
    companies: [...companies.values()].sort((a, b) => b.postings - a.postings || a.name.localeCompare(b.name)),
  };
}
