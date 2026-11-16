import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseProjectBank } from '../src/job-settings.mjs';
import { parseProjectSelection, prepareProjectBank, projectDigest, readProjectBank, resolveProjectSelection } from '../src/project-selection.mjs';
import { makeCareerOps } from '../src/career-ops.mjs';

const projects = [
  { name: 'Clinic retrieval', domain: 'Healthcare', tech: 'Python, PostgreSQL', description: 'Built a retrieval prototype for clinical document search.', evidence: 'Evaluated retrieval against a reviewed clinical question set.', url: 'https://example.org/clinic' },
  { name: 'Transaction review', domain: 'Fintech', tech: 'Python, SQL', description: 'Built a transaction anomaly review pipeline.', evidence: 'A repository contains the reproducible transaction analysis.', url: 'https://example.org/transactions' },
];
const healthcare = 'Responsibilities: Develop healthcare document retrieval in Python. Requirements: Evaluate search quality with clinicians.';
const fintech = 'Responsibilities: Develop transaction anomaly review in Python. Requirements: Explain financial transaction analysis.';
const auto = { mode: 'auto', projects: [] };
const supportedPayload = (project, jdQuote, projectQuote) => ({ projects: [{ name: project.name, description: 'Fabricated model rewrite' }],
  project_selection: [{ name: project.name, reason: 'The approved project demonstrates work on the quoted responsibility.', jd_quote: jdQuote, project_quote: projectQuote }] });

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'project-selection-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.harness'));
  return root;
}

test('structured project fields round-trip without changing the legacy format or existing approved wording', async t => {
  const root = await temporary(t);
  const saved = prepareProjectBank(projects, 2);
  await writeFile(join(root, '.harness', 'project-bank.txt'), saved.text);
  assert.deepEqual(readProjectBank(root).entries.map(({ domain, evidence, ...project }) => project), parseProjectBank(saved.text));
  await writeFile(join(root, '.harness', 'project-bank-settings.json'), JSON.stringify(saved.settings));
  assert.deepEqual(readProjectBank(root).entries, projects);
  assert.equal(readProjectBank(root).maxProjects, 2);
  assert.deepEqual(parseProjectBank(saved.text).map(entry => entry.description), projects.map(entry => entry.description));
  await writeFile(join(root, '.harness', 'project-bank.txt'), saved.text.replace('clinical document search', 'different source documents'));
  assert.equal(readProjectBank(root).entries[0].domain, '');
  assert.equal(readProjectBank(root).entries[0].evidence, '');
  assert.equal(readProjectBank(root).entries[1].domain, 'Fintech');
});

test('bank validation blocks duplicate names, unsupported links and invalid slot limits', () => {
  assert.throws(() => prepareProjectBank([projects[0], projects[0]], 3), /unique/);
  assert.throws(() => prepareProjectBank([{ ...projects[0], url: 'javascript:alert(1)' }], 3), /HTTPS/);
  assert.throws(() => prepareProjectBank([{ ...projects[0], name: 'Clinic | injection' }], 3), /pipe/);
  for (const limit of [0, 6, 1.5, '3']) assert.throws(() => prepareProjectBank(projects, limit), /limit/);
});

test('old selections migrate while explicit manual empty selection remains distinct from automatic', () => {
  assert.deepEqual(parseProjectSelection([], projects), auto);
  assert.deepEqual(parseProjectSelection(null, projects), auto);
  assert.deepEqual(parseProjectSelection([projects[1].name], projects), { mode: 'manual', projects: [projects[1].name] });
  assert.deepEqual(parseProjectSelection({ mode: 'manual', projects: [] }, projects), { mode: 'manual', projects: [] });
  for (const value of [{ mode: 'auto', projects: [projects[0].name] }, ['Missing'], [projects[0].name, projects[0].name], 'broken']) {
    assert.throws(() => parseProjectSelection(value, projects), /Choose/);
  }
  assert.throws(() => parseProjectSelection(projects.map(entry => entry.name), projects, 1), /up to 1/);
});

test('healthcare and fintech model choices use different approved projects with exact supporting quotes', () => {
  const cases = [
    [projects[0], healthcare, 'healthcare document retrieval', 'clinical document search'],
    [projects[1], fintech, 'transaction anomaly review', 'transaction anomaly review'],
  ];
  const selected = cases.map(([project, jd, jdQuote, projectQuote]) => {
    const result = resolveProjectSelection(supportedPayload(project, jdQuote, projectQuote), { entries: projects, selection: auto, maxProjects: 1, jd });
    const { domain, evidence, ...expected } = project;
    assert.deepEqual(result.projects, [expected]);
    assert.equal(result.chosen[0].jdQuote, jdQuote);
    assert.equal(result.chosen[0].projectQuote, projectQuote);
    assert.equal(result.chosen[0].basis, 'model');
    return result.projects[0].name;
  });
  assert.notEqual(selected[0], selected[1]);
});

test('automatic selection fails closed on missing, unknown, duplicate, excessive or ungrounded model choices', () => {
  const good = supportedPayload(projects[0], 'healthcare document retrieval', 'clinical document search');
  const cases = [
    { ...good, projects: [] },
    { ...good, projects: [{ name: 'Made-up project' }] },
    { ...good, projects: [good.projects[0], good.projects[0]] },
    { ...good, projects: projects.map(({ name }) => ({ name })) },
    { ...good, project_selection: [] },
    { ...good, project_selection: [{ ...good.project_selection[0], jd_quote: 'Invented requirement' }] },
    { ...good, project_selection: [{ ...good.project_selection[0], project_quote: 'Invented achievement' }] },
    { ...good, project_selection: [{ ...good.project_selection[0], name: projects[1].name }] },
  ];
  for (const payload of cases) assert.throws(() => resolveProjectSelection(payload, { entries: projects, selection: auto, maxProjects: 1, jd: healthcare }));
});

test('manual override keeps exact selected order and content, including explicitly no projects', () => {
  const selection = parseProjectSelection({ mode: 'manual', projects: [projects[1].name, projects[0].name] }, projects);
  const result = resolveProjectSelection({ projects: [{ name: 'Made up' }] }, { entries: projects, selection, maxProjects: 3, jd: healthcare });
  assert.deepEqual(result.projects.map(project => project.name), selection.projects);
  assert.deepEqual(result.projects.map(project => project.description), [projects[1].description, projects[0].description]);
  assert.ok(result.chosen.every(project => project.basis === 'manual' && project.jdQuote === null));
  const empty = resolveProjectSelection({ projects: [{ name: 'Made up' }] }, { entries: [], selection: { mode: 'manual', projects: [] }, maxProjects: 3, jd: healthcare });
  assert.deepEqual(empty.projects, []);
});

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const careerOps = process.env.CAREER_OPS_TEST_ROOT ?? join(projectRoot, 'private', 'career-ops');
const upstreamPresent = existsSync(join(careerOps, 'node_modules', 'js-yaml'));

test('one tailoring call produces an audited PDF project payload; a failed retry preserves the prior receipt', { skip: !upstreamPresent }, async t => {
  const root = await temporary(t);
  await Promise.all(['config', 'reports', 'modes', 'output'].map(folder => mkdir(join(root, folder))));
  const jd = (healthcare + ' ').repeat(8);
  const reportPath = join(root, 'reports', '001-clinic-2026-11-16.md');
  const saved = prepareProjectBank(projects, 1);
  await Promise.all([
    writeFile(join(root, 'cv.md'), '# Fixture Candidate\n\nDublin, Ireland\n\n## Skills\n\nPython'),
    writeFile(join(root, 'config', 'profile.yml'), 'candidate:\n  full_name: Fixture Candidate\ncv:\n  page_format: a4\n'),
    writeFile(reportPath, `# Clinic - AI Engineer\n\n## Job Description (archived verbatim)\n\n${jd}`),
    writeFile(join(root, '.harness', 'project-bank.txt'), saved.text),
    writeFile(join(root, '.harness', 'project-bank-settings.json'), JSON.stringify(saved.settings)),
  ]);
  let calls = 0;
  let invalid = false;
  let actualPayload;
  const adapter = makeCareerOps({ careerOps, dataRoot: root, modelProvider: 'codex' }, async (_executable, args, options) => {
    const file = basename(args[0]);
    if (file === 'jd-skill-gap.mjs') return { code: 0, stdout: '{}', stderr: '' };
    if (args.includes('--output-last-message')) {
      calls++;
      assert.ok(options.input.includes('PROJECT SELECTION RULES'));
      assert.ok(options.input.includes('project-selection.json'));
      assert.ok(options.input.includes('Healthcare'));
      const payload = { candidate: { name: 'Fixture Candidate' }, summary: 'Python developer in Dublin.',
        ...supportedPayload(projects[0], 'healthcare document retrieval', 'clinical document search') };
      if (invalid) payload.projects = [{ name: 'Unknown project' }];
      await writeFile(args[args.indexOf('--output-last-message') + 1], JSON.stringify(payload));
      return { code: 0, stdout: '', stderr: '' };
    }
    if (file === 'cv-title-check.mjs') return { code: 0, stdout: '{"matched":[],"mismatches":[],"ambiguous":[]}', stderr: '' };
    if (file === 'verify-cv-structure.mjs') return { code: 0, stdout: '{}', stderr: '' };
    if (file === 'build-cv-html.mjs') {
      actualPayload = JSON.parse(await readFile(args[1], 'utf8'));
      await writeFile(args[2], '<html><body>Test render fixture</body></html>');
      return { code: 0, stdout: '{"valid":true}', stderr: '' };
    }
    if (file === 'generate-pdf.mjs') {
      assert.ok(args.includes('--strict-fact-check'));
      await writeFile(args[2], '%PDF-1.4\n' + '0'.repeat(1100) + '\n%%EOF\n');
      return { code: 0, stdout: '', stderr: '' };
    }
    if (file === 'mark-pdf-ready.mjs') return { code: 0, stdout: '{}', stderr: '' };
    assert.fail(`Unexpected command: ${file}`);
  });
  const result = await adapter.tailorReport({ input: '001', reportPath });
  assert.equal(calls, 1);
  assert.equal(actualPayload.projects[0].description, projects[0].description);
  assert.equal(actualPayload.project_selection, undefined);
  assert.equal(actualPayload.projects[0].domain, undefined);
  const receiptPath = join(root, '.harness', 'report-projects-used-1.json');
  const receiptText = await readFile(receiptPath, 'utf8');
  const receipt = JSON.parse(receiptText);
  assert.equal(receipt.projects[0].name, projects[0].name);
  assert.equal(receipt.provider, 'codex');
  assert.equal(receipt.mode, 'auto');
  assert.equal(receipt.projects[0].jdQuote, 'healthcare document retrieval');
  assert.equal(receipt.pdfDigest, projectDigest(await readFile(result.pdfPath)));
  invalid = true;
  await assert.rejects(adapter.tailorReport({ input: '001', reportPath }), /unknown/);
  assert.equal(calls, 2);
  assert.equal(await readFile(receiptPath, 'utf8'), receiptText);
});
