/** A tracker row selector, never a file path or a report-number guess. */
export function cvStatusApplication(value) {
  if (typeof value !== 'string' || !/^\d{1,10}$/.test(value)) return null;
  const row = Number(value);
  return Number.isSafeInteger(row) && row > 0 ? String(row) : null;
}

/** A previous request must not override newer server-rendered file evidence. */
export function currentSavedCv(saved, revision) {
  return saved?.revision === revision ? saved : null;
}

/**
 * Keep the historical failure in the job log. Only its point-of-action notice
 * becomes obsolete when the actual saved PDF is newer than that failed attempt.
 * @param {{status: string, startedAt?: number, endedAt?: number, steps?: {ts?: number}[]} | undefined} job
 * @param {{exists: boolean, modifiedAt: number | null} | null} saved
 */
export function savedCvSupersedesFailure(job, saved) {
  if (job?.status !== 'error' || !saved?.exists || !Number.isFinite(saved.modifiedAt) || saved.modifiedAt <= 0) return false;
  const times = [job.endedAt, job.steps?.at(-1)?.ts, job.startedAt].filter(value => Number.isFinite(value) && value > 0);
  return times.length > 0 && saved.modifiedAt >= Math.max(...times);
}

export function pdfFailureMessage(reason) {
  return reason === 'Connection error'
    ? 'Lost connection to the local server. Check the saved CV, then retry if needed.'
    : reason;
}
