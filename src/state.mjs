import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { boardVacancyKey, canonicalJobUrl, jobIdentity } from './job-identity.mjs';
import { evaluationQueue } from './evaluation-queue.mjs';
export { canonicalJobUrl, jobIdentity } from './job-identity.mjs';

// Only connect aliases supplied by the source for this vacancy. Two jobs at
// the same company, or with the same title, can have different moderation.
function moderationKeys(job) {
  const keys = new Set();
  for (const value of [job?.url, job?.sourceUrl, job?.applyUrl]) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password) continue;
      const fragment = /^#\/?jobs?\/[^/?#]+(?:\?[^#]*)?$/i.test(url.hash);
      if (!fragment && (url.pathname === '/' && !url.search || /\/(?:login|signin|careers|apply)\/?$/i.test(url.pathname) && !url.search)) continue;
      const key = jobIdentity(value);
      if (key) keys.add(key);
      const boardKey = boardVacancyKey(value);
      if (boardKey) keys.add(boardKey);
    } catch { /* An absent source link has no identity. */ }
  }
  const trackerKey = String(job?.id ?? '').replace(/^saved:/, '');
  if (!keys.size && /^tracker:\d+$/.test(trackerKey)) keys.add(trackerKey);
  return [...keys];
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
    CREATE TABLE IF NOT EXISTS listing_decisions (id TEXT PRIMARY KEY, flagged INTEGER NOT NULL, rejected INTEGER NOT NULL, snapshot TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS listing_decision_keys (url TEXT PRIMARY KEY, id TEXT NOT NULL);
  `);
  const add = db.prepare('INSERT OR IGNORE INTO jobs (id,payload,status,first_seen) VALUES (?,?,?,?)');
  const selectJob = db.prepare('SELECT id,payload,status FROM jobs WHERE id=?');
  const identityOwner = db.prepare('SELECT job_id FROM employer_urls WHERE url=?');
  const knownJob = (identity, url) => selectJob.get(identity) ?? selectJob.get(canonicalJobUrl(url));
  const lookupDecision = db.prepare('SELECT d.* FROM listing_decision_keys k JOIN listing_decisions d ON d.id=k.id WHERE k.url=?');
  const oldBoardDecisions = db.prepare("SELECT k.url,d.* FROM listing_decision_keys k JOIN listing_decisions d ON d.id=k.id WHERE k.url LIKE 'https://%' AND instr(lower(k.url),?)>0");
  const decisionsFor = job => moderationKeys(job).flatMap(key => {
    const current = lookupDecision.get(key);
    if (current) return [current];
    // Existing decisions can have only the original board URL as an alias.
    if (!/^(?:irishjobs\.ie|indeed\.com):/.test(key)) return [];
    return oldBoardDecisions.all(key.split(':')[1]).filter(row => boardVacancyKey(row.url) === key);
  });
  const decisionFor = job => {
    const rows = decisionsFor(job);
    return { flagged: rows.some(row => Boolean(row.flagged)), rejected: rows.some(row => Boolean(row.rejected)) };
  };
  const isJobBlocked = job => decisionsFor(job).some(row => row.flagged || row.rejected);
  return {
    ...evaluationQueue(db),
    close: () => db.close(),
    identity: jobIdentity,
    decisionFor, isJobBlocked,
    savedDecisions() {
      return db.prepare('SELECT snapshot FROM listing_decisions').all().map(row => JSON.parse(row.snapshot));
    },
    setJobDecision(job, field, enabled) {
      const keys = moderationKeys(job);
      if (!keys.length || !['flagged', 'rejected'].includes(field) || typeof enabled !== 'boolean') throw new Error('Choose a valid posting and action.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const rows = decisionsFor(job);
        const id = rows[0]?.id ?? keys[0];
        const decision = { ...decisionFor(job), [field]: enabled };
        for (const old of new Set(rows.map(row => row.id))) {
          if (old === id) continue;
          db.prepare('UPDATE listing_decision_keys SET id=? WHERE id=?').run(id, old);
          db.prepare('DELETE FROM listing_decisions WHERE id=?').run(old);
        }
        if (decision.flagged || decision.rejected) {
          const {url, id: cardId, role, title, company, location, sourceUrl, applyUrl} = job;
          const existing = rows[0]?.snapshot ? JSON.parse(rows[0].snapshot) : {};
          const snapshot = JSON.stringify({...existing,
            ...Object.fromEntries(Object.entries({url, id: cardId, role: role || title, company, location, sourceUrl, applyUrl}).filter(([,v])=>v))});
          db.prepare('INSERT OR REPLACE INTO listing_decisions VALUES (?,?,?,?)').run(id, Number(decision.flagged), Number(decision.rejected), snapshot);
          for (const key of keys) db.prepare('INSERT OR REPLACE INTO listing_decision_keys VALUES (?,?)').run(key, id);
        } else {
          db.prepare('DELETE FROM listing_decision_keys WHERE id=?').run(id);
          db.prepare('DELETE FROM listing_decisions WHERE id=?').run(id);
        }
        db.exec('COMMIT');
        return decision;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    add(job, status = 'queued', now = Date.now()) {
      const id = jobIdentity(job.url);
      if (!id || isJobBlocked(job) || knownJob(id, job.url) || identityOwner.get(id)) return 0;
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
    settleApify({ key, reservation, perRunCapUsd }, actualUsd, pending) {
      const ledger = JSON.parse(this.get(key) ?? '{"spent":0,"reservations":{}}');
      if (!(reservation in ledger.reservations)) return;
      delete ledger.reservations[reservation];
      if (pending?.runId) {
        ledger.provisional ??= {};
        ledger.provisional[pending.runId] = {charged:perRunCapUsd, items:pending.items};
      }
      // Apify can bill platform usage in addition to the actor event limit.
      ledger.spent += Number.isFinite(actualUsd) && actualUsd >= 0 ? actualUsd : perRunCapUsd;
      this.set(key, JSON.stringify(ledger));
    },
    provisionalApify() {
      return db.prepare("SELECT key,value FROM meta WHERE key LIKE 'apify_budget:%' ORDER BY key DESC").all().flatMap(row =>
        Object.entries(JSON.parse(row.value).provisional ?? {}).map(([id,info])=>({key:row.key,id,...info}))).slice(0,12);
    },
    settleFinalCharge(key, id, price) {
      const ledger = JSON.parse(this.get(key) || '{}');
      if (!ledger.provisional?.[id] || !Number.isFinite(price) || price < 0) return;
      ledger.spent = Number((ledger.spent + price - ledger.provisional[id].charged).toFixed(8));
      delete ledger.provisional[id];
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
      const rows = db.prepare(`SELECT * FROM jobs WHERE status IN ('queued','retry','delivery')
        AND next_attempt <= ? ORDER BY CASE status WHEN 'delivery' THEN 0 ELSE 1 END,
        first_seen DESC, attempts ASC`).iterate(now);
      for (const row of rows) {
        const job = JSON.parse(row.payload);
        if (!isJobBlocked(job)) return { ...row, job };
      }
      return null;
    },
    attempt(id) {
      db.prepare('UPDATE jobs SET attempts=attempts+1 WHERE id=?').run(id);
    },
    markAlert(id) {
      db.prepare('UPDATE jobs SET alert_sent=1 WHERE id=?').run(id);
    },
    claimEmployerUrl(id, url) {
      const key = jobIdentity(url);
      if (!key || isJobBlocked({ url })) return false;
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
