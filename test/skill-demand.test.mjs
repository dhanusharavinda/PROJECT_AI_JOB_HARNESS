import assert from 'node:assert/strict';
import test from 'node:test';
import { skillDemand } from '../overlay/web/lib/skill-demand.mjs';

test('skill demand counts unique source postings and companies with evidence drilldown', () => {
  const jobs = [
    { id: 'one', url: 'https://example.org/job/1', company: 'Example', evidenceSource: 'Archived job description', skills: [{ name: 'Python', quote: 'Build Python services' }, { name: 'Python', quote: 'Python again' }, { name: 'SQL', quote: 'Query SQL' }] },
    { id: 'duplicate', url: 'https://example.org/job/1/', company: 'Example', evidenceSource: 'Captured job description', skills: [{ name: 'Python', quote: 'Build Python services' }] },
    { id: 'two', url: 'https://example.org/job/2', company: 'EXAMPLE', evidenceSource: 'Captured job description', skills: [{ name: 'Python', quote: 'Use Python for reporting' }] },
    { id: 'three', url: 'https://second.org/job/3', company: 'Second', evidenceSource: 'Captured job description', skills: [{ name: 'SQL', quote: 'Develop SQL pipelines' }] },
    { id: 'missing', url: 'https://third.org/job/4', company: 'Third', evidenceSource: 'No job description captured', skills: [] },
  ];
  const result = skillDemand(jobs);
  assert.equal(result.total, 4); assert.equal(result.captured, 3);
  const python = result.skills.find(row => row.name === 'Python');
  assert.equal(python.postings.length, 2); assert.equal(python.companies, 1);
  assert.equal(python.postings[0].quote, 'Build Python services');
  assert.equal(result.skills.find(row => row.name === 'SQL').companies, 2);
  assert.equal(result.companies[0].postings, 2);
  assert.equal(result.companies[0].skills.get('Python'), 2);
});
