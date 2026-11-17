import { jobIdentity } from './job-identity.mjs';

export function evaluationQueue(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS discovery_evaluations (
      id TEXT PRIMARY KEY, url TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
      run_started_at TEXT, queued_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt INTEGER NOT NULL DEFAULT 0, score REAL, reason TEXT NOT NULL DEFAULT '',
      model_calls INTEGER NOT NULL DEFAULT 0, unknown_usage INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, cached_tokens INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS discovery_evaluation_pending ON discovery_evaluations(status, next_attempt, queued_at);
  `);
  return {
    evaluationFor(url) {
      const id = jobIdentity(url);
      return id ? db.prepare('SELECT status,reason FROM discovery_evaluations WHERE id=?').get(id) : null;
    },
    queueEvaluation(url, runStartedAt, now = Date.now()) {
      const id = jobIdentity(url);
      if (!id) return 0;
      return db.prepare(`INSERT INTO discovery_evaluations(id,url,run_started_at,queued_at) VALUES(?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET
          run_started_at=COALESCE(discovery_evaluations.run_started_at,excluded.run_started_at),
          status=CASE WHEN discovery_evaluations.status='skipped' AND reason='This posting was flagged or rejected.' THEN 'queued' ELSE discovery_evaluations.status END
        WHERE (discovery_evaluations.run_started_at IS NULL AND excluded.run_started_at IS NOT NULL)
          OR (discovery_evaluations.status='skipped' AND reason='This posting was flagged or rejected.')`).run(id, url, runStartedAt || null, now).changes;
    },
    captureForEvaluation(url) {
      const id = jobIdentity(url);
      if (!id) return null;
      const row = db.prepare('SELECT payload FROM jobs WHERE id=? OR id=? LIMIT 1').get(id, url);
      return row ? JSON.parse(row.payload) : null;
    },
    nextEvaluation(now = Date.now()) {
      return db.prepare(`SELECT * FROM discovery_evaluations WHERE status IN ('queued','running','retry') AND next_attempt<=?
        ORDER BY CASE WHEN status='running' THEN 0 WHEN run_started_at IS NOT NULL THEN 1 ELSE 2 END,queued_at,id LIMIT 1`).get(now);
    },
    beginEvaluation(id) {
      db.prepare("UPDATE discovery_evaluations SET status='running', attempts=attempts+1, reason='' WHERE id=?").run(id);
    },
    finishEvaluation(id, status, reason, score, nextAttempt = 0) {
      db.prepare('UPDATE discovery_evaluations SET status=?,reason=?,score=?,next_attempt=? WHERE id=?')
        .run(status, reason || '', Number.isFinite(score) ? score : null, nextAttempt, id);
    },
    deferEvaluationLock(id, now) {
      db.prepare("UPDATE discovery_evaluations SET status='retry',reason='Another worker is evaluating this posting.',next_attempt=?,attempts=MAX(0,attempts-1) WHERE id=?")
        .run(now + 15_000, id);
    },
    startEvaluationModelCall(id) {
      db.prepare('UPDATE discovery_evaluations SET model_calls=model_calls+1, unknown_usage=unknown_usage+1 WHERE id=?').run(id);
    },
    recordEvaluationTokens(id, usage) {
      db.prepare(`UPDATE discovery_evaluations SET input_tokens=input_tokens+?, output_tokens=output_tokens+?,
        cached_tokens=cached_tokens+?, unknown_usage=MAX(0,unknown_usage-1) WHERE id=?`)
        .run(usage.input, usage.output, usage.cached, id);
    },
  };
}
