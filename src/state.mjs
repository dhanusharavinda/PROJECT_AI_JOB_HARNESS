import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function canonicalJobUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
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

export function openState(dir) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'state.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL, status TEXT NOT NULL,
      first_seen INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt INTEGER NOT NULL DEFAULT 0, alert_sent INTEGER NOT NULL DEFAULT 0,
      pdf TEXT, score REAL, reason TEXT
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS locks (name TEXT PRIMARY KEY, pid INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS employer_urls (url TEXT PRIMARY KEY, job_id TEXT NOT NULL);
  `);
  const add = db.prepare('INSERT OR IGNORE INTO jobs (id,payload,status,first_seen) VALUES (?,?,?,?)');
  const selectJob = db.prepare('SELECT id,payload,status FROM jobs WHERE id=?');
  const identityOwner = db.prepare('SELECT job_id FROM employer_urls WHERE url=?');
  const knownJob = (identity, url) => selectJob.get(identity) ?? selectJob.get(canonicalJobUrl(url));
  return {
    close: () => db.close(),
    identity: jobIdentity,
    add(job, status = 'queued', now = Date.now()) {
      const id = jobIdentity(job.url);
      if (!id || knownJob(id, job.url) || identityOwner.get(id)) return 0;
      return id ? add.run(id, JSON.stringify(job), status, now).changes : 0;
    },
    attachJob(job) {
      const id = jobIdentity(job.url);
      const existing = id && knownJob(id, job.url);
      if (!existing) return;
      const current = JSON.parse(db.prepare('SELECT payload FROM jobs WHERE id=?').get(existing.id).payload);
      db.prepare('UPDATE jobs SET payload=? WHERE id=?').run(JSON.stringify({ ...current, ...job }), existing.id);
    },
    reserveApify(monthlyCapUsd, perRunCapUsd) {
      const month = new Date().toISOString().slice(0, 7);
      const key = `apify_budget:${month}`;
      const ledger = JSON.parse(this.get(key) ?? '{"spent":0,"reservations":{}}');
      const reserved = Object.values(ledger.reservations).reduce((sum, amount) => sum + amount, 0);
      if (ledger.spent + reserved + perRunCapUsd > monthlyCapUsd + 0.000001) return null;
      const reservation = randomUUID();
      ledger.reservations[reservation] = perRunCapUsd;
      this.set(key, JSON.stringify(ledger));
      return { key, reservation, perRunCapUsd };
    },
    settleApify({ key, reservation, perRunCapUsd }, actualUsd) {
      const ledger = JSON.parse(this.get(key) ?? '{"spent":0,"reservations":{}}');
      if (!(reservation in ledger.reservations)) return;
      delete ledger.reservations[reservation];
      ledger.spent += Number.isFinite(actualUsd) && actualUsd >= 0 ? Math.min(perRunCapUsd, actualUsd) : perRunCapUsd;
      this.set(key, JSON.stringify(ledger));
    },
    apifyBudget() {
      const month = new Date().toISOString().slice(0, 7);
      const ledger = JSON.parse(this.get(`apify_budget:${month}`) ?? '{"spent":0,"reservations":{}}');
      return { month, spentUsd: ledger.spent, reservedUsd: Object.values(ledger.reservations).reduce((sum, amount) => sum + amount, 0) };
    },
    topProfileCandidate(percent, minScore, maxPerDay, now = Date.now()) {
      const day = new Date(now).toISOString().slice(0, 10);
      const todayCount = Number(this.get(`profile_count:${day}`) ?? 0);
      if (todayCount >= maxPerDay) return null;
      const rows = db.prepare(`SELECT id,payload,score,first_seen FROM jobs
        WHERE status IN ('matched','delivery','sent') AND score >= ? AND first_seen >= ?
        ORDER BY score DESC, first_seen ASC`).all(minScore, now - 30 * 86_400_000);
      const quota = Math.ceil(rows.length * percent / 100);
      const enriched = rows.filter(row => this.get(`profile_enriched:${row.id}`)).length;
      if (enriched >= quota) return null;
      return rows.slice(0, quota).find(row => JSON.parse(row.payload).posterProfileUrl
        && !this.get(`profile_enriched:${row.id}`)) ?? null;
    },
    markProfileEnriched(id, now = Date.now()) {
      this.set(`profile_enriched:${id}`, now);
      const day = new Date(now).toISOString().slice(0, 10);
      this.set(`profile_count:${day}`, Number(this.get(`profile_count:${day}`) ?? 0) + 1);
    },
    enqueue(job) {
      const key = jobIdentity(job.url);
      const id = key && (knownJob(key, job.url)?.id ?? key);
      if (!id) throw new Error('Provide a valid HTTPS job URL');
      const existing = identityOwner.get(key) ?? identityOwner.get(canonicalJobUrl(job.url));
      if (existing && existing.job_id !== id) throw new Error('This employer job is already tracked through another source');
      add.run(id, JSON.stringify(job), 'queued', Date.now());
      db.prepare(`UPDATE jobs SET status='queued', next_attempt=0, attempts=0
        WHERE id=? AND status IN ('baseline','review','skip','failed')`).run(id);
    },
    next(now = Date.now()) {
      const row = db.prepare(`SELECT * FROM jobs WHERE status IN ('queued','retry','delivery')
        AND next_attempt <= ? ORDER BY CASE status WHEN 'delivery' THEN 0 ELSE 1 END,
        first_seen DESC, attempts ASC LIMIT 1`).get(now);
      return row ? { ...row, job: JSON.parse(row.payload) } : null;
    },
    attempt(id) {
      db.prepare('UPDATE jobs SET attempts=attempts+1 WHERE id=?').run(id);
    },
    markAlert(id) {
      db.prepare('UPDATE jobs SET alert_sent=1 WHERE id=?').run(id);
    },
    claimEmployerUrl(id, url) {
      const key = jobIdentity(url);
      if (!key) return false;
      const direct = knownJob(key, url);
      if (direct && direct.id !== id && direct.status !== 'baseline') return false;
      const priorOwner = identityOwner.get(canonicalJobUrl(url));
      if (priorOwner && priorOwner.job_id !== id) return false;
      db.prepare('INSERT OR IGNORE INTO employer_urls VALUES (?,?)').run(key, id);
      if (identityOwner.get(key).job_id !== id) return false;
      this.set(`link:${id}`, canonicalJobUrl(url));
      return true;
    },
    employerUrl(id) {
      return this.get(`link:${id}`);
    },
    result(id, { status, pdf = null, score = null, reason = null, nextAttempt = 0 }) {
      db.prepare('UPDATE jobs SET status=?,pdf=?,score=?,reason=?,next_attempt=? WHERE id=?')
        .run(status, pdf, score, reason, nextAttempt, id);
    },
    get(key) {
      return db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value;
    },
    set(key, value) {
      db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)').run(key, String(value));
    },
    count() {
      return db.prepare('SELECT status, count(*) AS count FROM jobs GROUP BY status ORDER BY status').all();
    },
    recent(limit = 12) {
      return db.prepare('SELECT id,status,score,reason,attempts FROM jobs ORDER BY rowid DESC LIMIT ?').all(limit);
    },
    acquire(name) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const current = db.prepare('SELECT pid FROM locks WHERE name=?').get(name)?.pid;
        if (current !== undefined) {
          try {
            process.kill(current, 0);
            return false;
          } catch (error) {
            if (error.code !== 'ESRCH') throw error;
          }
        }
        db.prepare('INSERT OR REPLACE INTO locks VALUES (?,?)').run(name, process.pid);
        return true;
      } finally {
        db.exec('COMMIT');
      }
    },
    release(name) {
      db.prepare('DELETE FROM locks WHERE name=? AND pid=?').run(name, process.pid);
    }
  };
}
