import test from 'node:test';
import assert from 'node:assert/strict';
import { preserveProfileLinks } from '../src/cv-contact-links.mjs';

test('configured links survive model omissions and substitutions', () => {
  const payload = { candidate: { name: 'Candidate', linkedin: { url: 'https://wrong.example' } } };
  const profile = { candidate: { portfolio: 'https://portfolio.example/work', linkedin: 'https://linkedin.com/in/candidate', github: { url: 'https://github.com/candidate', display: 'GitHub' } } };
  preserveProfileLinks(payload, profile);
  assert.equal(payload.candidate.portfolio.url, profile.candidate.portfolio);
  assert.equal(payload.candidate.portfolio.display, 'portfolio.example/work');
  assert.equal(payload.candidate.linkedin.url, profile.candidate.linkedin);
  assert.equal(payload.candidate.github.display, 'GitHub');
  assert.equal(payload.candidate.name, 'Candidate');
});

test('missing links are not invented and invalid configured links fail clearly', () => {
  assert.deepEqual(preserveProfileLinks({ candidate: {} }, {}), { candidate: {} });
  for (const portfolio of ['javascript:alert(1)', 'not a URL', 'https://user:secret@example.com']) {
    assert.throws(() => preserveProfileLinks({ candidate: {} }, { candidate: { portfolio } }), /profile portfolio link/);
  }
});
