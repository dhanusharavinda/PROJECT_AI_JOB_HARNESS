import { createHash } from "node:crypto";

export function canonicalJobUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    // Some ATS sites route vacancies within a single page. Preserve those links
    // for the browser, while an ordinary jump to a page section can be discarded.
    if (!/^#\/?jobs?\/[^/?#]+(?:\?[^#]*)?$/i.test(url.hash)) url.hash = '';
    if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
      const id = url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)\/?$/)?.[1]
        || url.searchParams.get('currentJobId');
      if (/^\d+$/.test(id ?? '')) return `https://www.linkedin.com/jobs/view/${id}`;
    }
    if (/(^|\.)greenhouse\.io$/.test(url.hostname) && /\/jobs\/\d+\/?$/.test(url.pathname)) {
      url.hostname = 'job-boards.greenhouse.io';
    }
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|gh_src|source|ref|trk|trackingId)$/i.test(key)) url.searchParams.delete(key);
    }
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    url.searchParams.sort();
    return url.href;
  } catch {
    return null;
  }
}

export function jobIdentity(value) {
  const canonical = canonicalJobUrl(value);
  if (!canonical) return null;
  const url = new URL(canonical);
  const greenhouseId = url.searchParams.get('gh_jid')
    || (/(^|\.)greenhouse\.io$/.test(url.hostname) ? url.pathname.match(/\/jobs\/(\d+)$/)?.[1] : null);
  return /^\d+$/.test(greenhouseId ?? '') ? `greenhouse:${greenhouseId}` : canonical;
}

// Board listing IDs survive a title change or a different regional host.
// Keep existing SQLite primary keys and their original, navigable URLs.
export function boardVacancyKey(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  if (/(^|\.)indeed\.com$/i.test(url.hostname)) {
    const id = url.searchParams.get('jk') || url.searchParams.get('vjk');
    return /^[\da-f]{16}$/i.test(id || '') ? 'indeed.com:' + id.toLowerCase() : null;
  }
  if (/(^|\.)irishjobs\.ie$/i.test(url.hostname)) {
    const id = url.pathname.match(/^\/job\/(?:[^/]+\/)*(?:[^/]*-job|job)?(\d+)\/?$/i)?.[1];
    return id ? 'irishjobs.ie:' + id : null;
  }
  return null;
}

export function evaluationLockName(url) {
  const id = jobIdentity(url);
  if (!id) throw new Error("Choose a valid job URL.");
  return "evaluate-" + createHash("sha256").update(id).digest("hex");
}
