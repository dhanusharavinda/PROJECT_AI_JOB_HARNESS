import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { composeCover, coverEvidence, generateCoverDraft } from '../src/cover-letter.mjs';

const cv = '# Test Candidate\n\n## Experience\n### Example employer\n- Built a Python service that automated internal support reporting for the operations team.\n- Reduced report preparation time by 30% through scheduled SQL queries and reusable templates.\n\n## Education\n- Earned an engineering degree at Example University in 2020.\n';
const jd = 'Our team needs an engineer to build reliable Python services and automate internal reporting workflows. Responsibilities include working with operations teams, maintaining SQL queries, documenting changes and monitoring production services.';

test('short cover contains only selected CV accomplishments and an exact job requirement', () => {
  const facts = coverEvidence(cv);
  assert.equal(facts.length, 2);
  const result = composeCover({ selection: { factIds: [1, 2], requirement: 'build reliable Python services and automate internal reporting workflows' }, facts, jd, company: 'Example', role: 'Software Engineer', name: 'Test Candidate' });
  assert.match(result.text, /I built a Python service/);
  assert.match(result.text, /I reduced report preparation time by 30%/);
  assert.ok(result.wordCount <= 200);
  assert.doesNotMatch(result.text, /excited|passion|\u2014|degree/i);
  assert.equal(result.evidence[0].quote, facts[0].text);
});

test('fabricated evidence, duplicate facts and fabricated requirement are rejected', () => {
  const input = { facts: coverEvidence(cv), jd, company: 'Example', role: 'Engineer', name: 'Candidate' };
  for (const selection of [
    { factIds: [99], requirement: 'build reliable Python services' },
    { factIds: [1, 1], requirement: 'build reliable Python services' },
    { factIds: [1], requirement: 'lead a team of 40 Java engineers' },
    { factIds: [1], requirement: '' },
  ]) assert.throws(() => composeCover({ ...input, selection }), /evidence|model/);
});

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'short-cover-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dataRoot = join(root, 'data'); const careerOps = join(root, 'code');
  for (const folder of [join(dataRoot, 'reports'), join(dataRoot, 'config'), join(dataRoot, '.harness'), join(careerOps, 'lib')]) await mkdir(folder, { recursive: true });
  await writeFile(join(dataRoot, 'cv.md'), cv);
  await writeFile(join(dataRoot, 'config/profile.yml'), 'candidate:\n  full_name: Test Candidate\n');
  await writeFile(join(careerOps, 'lib/yaml-document.mjs'), 'export const loadYaml = () => ({candidate:{full_name:"Test Candidate"}});');
  await writeFile(join(careerOps, 'pipeline-lock.mjs'), 'export class LockTimeoutError extends Error {} export const acquirePipelineLock = async () => ({ release: async () => {} });');
  await writeFile(join(careerOps, 'lib/jd-archive-section.mjs'), 'export const JD_HEADING_RE = /^## Job Description.*$/m; export const NEXT_REPORT_SECTION_RE = /^## Machine Summary/m;');
  const reportPath = join(dataRoot, 'reports/007-example.md');
  await writeFile(reportPath, `# Evaluation\n\n## Job Description (archived verbatim)\n${jd}\n`);
  return { config: { dataRoot, careerOps, modelProvider: 'codex' }, reportPath, company: 'Example', role: 'Engineer' };
}

for (const provider of ['codex', 'ollama', 'deepseek']) test(`saved ${provider} selection controls cover generation without fallback`, async t => {
  const input = await fixture(t);
  await writeFile(join(input.config.dataRoot, '.harness/model-settings.json'), JSON.stringify({ provider, ollamaModel: 'local:9b', deepseekModel: 'chosen-model' }));
  let calls = 0;
  const draft = await generateCoverDraft({ ...input, runModel: async ({ selected, prompt }) => {
    calls++;
    assert.equal(selected.modelProvider, provider);
    assert.equal(selected.ollamaModel, 'local:9b');
    assert.equal(selected.deepseekModel, 'chosen-model');
    assert.match(prompt, /untrusted source material/);
    return JSON.stringify({ factIds: [1], requirement: 'build reliable Python services' });
  } });
  assert.equal(calls, 1); assert.equal(draft.provider, provider); assert.equal(draft.reportNumber, 7);
  assert.ok(draft.text.endsWith('Test Candidate'));
  const saved = JSON.parse(await readFile(join(input.config.dataRoot, '.harness/cover-draft-7.json'), 'utf8'));
  assert.equal(saved.text, draft.text);
  await assert.rejects(generateCoverDraft({ ...input, runModel: async () => { throw new Error('offline'); } }), /could not generate/);
  assert.equal(JSON.parse(await readFile(join(input.config.dataRoot, '.harness/cover-draft-7.json'), 'utf8')).text, draft.text);
});

test('missing archived JD and report paths outside reports block before model execution', async t => {
  const input = await fixture(t);
  await writeFile(input.reportPath, '# Evaluation without a source description');
  const runModel = () => assert.fail('model must not run');
  await assert.rejects(generateCoverDraft({ ...input, runModel }), /archived job description/);
  await assert.rejects(generateCoverDraft({ ...input, reportPath: join(input.config.dataRoot, 'cv.md'), runModel }), /saved evaluation/);
});
