import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonicalEvaluationInput, evaluationPromptWithSources, findCapturedEvaluationJd } from '../overlay/web/lib/harness-evaluation-input.mjs';

function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'evaluation-input-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('Codex receives candidate sources and only the requested instructions', t => {
  const root = temporary(t);
  mkdirSync(join(root, 'modes'));
  mkdirSync(join(root, 'batch'));
  writeFileSync(join(root, 'cv.md'), 'Candidate built a routing service.');
  writeFileSync(join(root, 'profile-alt.yml'), 'location: Ireland');
  writeFileSync(join(root, 'modes/oferta.md'), 'All official sections');
  writeFileSync(join(root, 'modes/_shared.md'), 'Shared scoring');
  writeFileSync(join(root, 'modes/_writing.md'), 'Clear prose');
  writeFileSync(join(root, 'batch/batch-prompt.md'), '#### Global Score\nScore rubric\n#### Machine Summary\nCanonical summary\n#### Unrelated\nPrivate batch instructions\n');
  const input = { prompt: 'Selected evaluation instructions, archive full JD', userData: root, codeRoot: root,
    profilePath: join(root, 'profile-alt.yml'), lang: { modesDir: 'modes', evalModeFile: 'modes/oferta.md' } };
  const focused = evaluationPromptWithSources({ ...input, focused: true, captured: true });
  assert.match(focused, /Candidate built a routing service/);
  assert.match(focused, /location: Ireland/);
  assert.match(focused, /saved LinkedIn capture/);
  assert.match(focused, /Selected evaluation instructions, archive full JD/);
  assert.doesNotMatch(focused, /All official sections/);
  const full = evaluationPromptWithSources({ ...input, focused: false });
  assert.match(full, /All official sections/);
  assert.match(full, /Canonical summary/);
  assert.doesNotMatch(full, /Private batch instructions/);
});

test('canonical posting keys match only a complete captured JD belonging to the selected job', t => {
  const root = temporary(t);
  const key = url => url?.includes('linkedin.com/jobs/view/123') ? 'linkedin.com:123' : url;
  const linked = 'https://www.linkedin.com/jobs/view/123';
  const employer = 'https://example.org/jobs/456';
  assert.equal(canonicalEvaluationInput(linked + '?trackingId=x', key), linked);
  const db = new DatabaseSync(join(root, 'state.sqlite'));
  db.exec('CREATE TABLE jobs(payload TEXT)');
  const insert = job => db.prepare('INSERT INTO jobs VALUES (?)').run(JSON.stringify(job));
  const jd = 'A verified responsibility and qualification from this posting. '.repeat(12).trim();
  insert({source: 'apify-linkedin-job', url: employer, sourceUrl: linked, jd});
  insert({source: 'apify-linkedin-job', url: linked, jd: 'title only'});
  insert({source: 'apify-linkedin-post', url: linked, jd: 'invalid '.repeat(100)});
  insert({source: 'apify-linkedin-job', url: 'https://example.org/other', jd: 'truncated '.repeat(3000)});
  db.close();
  assert.equal(findCapturedEvaluationJd(linked, root, key), jd);
  assert.equal(findCapturedEvaluationJd(employer, root, key), jd);
  assert.equal(findCapturedEvaluationJd('https://example.org/other', root, key), null);
  assert.equal(findCapturedEvaluationJd('https://example.org/unknown', root, key), null);
});
