import assert from 'node:assert/strict';
import test from 'node:test';
import { archivedJd, cleanCopy, explicitSeniority, extractSkills, shortVerdict, stageFor } from '../overlay/web/lib/job-evidence.mjs';

test('skill chips require a literal source mention with an attributable excerpt', () => {
  const source = 'Requirements\nBuild services with Python, C++ and PostgreSQL. Deploy using Docker.\nNice to have: PyTorch.';
  const skills = extractSkills(source);
  assert.deepEqual(skills.map(s=>s.name), ['Python','SQL','C++','PyTorch','Docker']);
  for (const skill of skills) assert.ok(source.includes(skill.quote));
  assert.deepEqual(extractSkills('Excellent opportunity at DigitalWorks. We react to client needs quickly.'), []);
  assert.deepEqual(extractSkills('DigitalWorks offers excellent opportunities.'), []);
  assert.deepEqual(extractSkills(''), []);
});

test('archived JD extraction excludes model evaluation claims and unrelated sections', () => {
  const patterns = { JD_HEADING_RE: /^## Job Description.*$/m, NEXT_REPORT_SECTION_RE: /^## Machine Summary/m };
  const report = '# Evaluation\n## Verdict (lead)\nGood Python fit.\n## Job Description (archived verbatim)\n## Requirements\nRequired: SQL.\n## Machine Summary\nLearn Docker.';
  assert.equal(archivedJd(report, patterns), '## Requirements\nRequired: SQL.');
  assert.deepEqual(extractSkills(archivedJd(report, patterns)).map(s=>s.name), ['SQL']);
  assert.equal(archivedJd('## Verdict\nPython', patterns), '');
  assert.equal(shortVerdict(report), 'Good Python fit.');
  assert.equal(shortVerdict('No saved evaluation'), '');
  assert.equal(cleanCopy('Good\u2014fit'), 'Good, fit');
  assert.equal(shortVerdict('## Verdict\n**C#** and C++ match.'), 'C# and C++ match.');
});

test('board mapping retains terminal and unknown stages, and never invents seniority', () => {
  const statuses = {Evaluated:'Evaluated',Applied:'Applied',Responded:'Responded',Assessment:'Interview',Interview:'Interview',Offer:'Offer',Hired:'Hired',Rejected:'Rejected',Discarded:'Rejected',SKIP:'Closed',Custom:'Other'};
  for(const [value,stage] of Object.entries(statuses)) assert.equal(stageFor(value),stage);
  assert.equal(stageFor('',true),'Inbox');
  assert.equal(explicitSeniority('Associate Director, AI Engineering'), 'Director / Executive');
  for(const [title,level] of [['AI Engineer','Not stated'],['Graduate AI Engineer','Entry'],['Senior Engineer','Senior'],['Principal Engineer','Lead / Staff'],['Engineer II','Mid'],['Director of AI','Director / Executive']]) assert.equal(explicitSeniority(title),level);
});
