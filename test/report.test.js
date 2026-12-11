'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { parseSequenceInput, analyzeSequence } = require('../lib/analyzer');
const { generateReportHtml, sequenceChecksum } = require('../lib/report');
const fixtures = require('./fixtures');

function buildJob(overrides = {}) {
  const parsed = parseSequenceInput(fixtures.plainDna);
  const analysis = analyzeSequence(parsed);
  return {
    ...analysis,
    jobId: '00000000-0000-4000-8000-000000000000',
    checksum: sequenceChecksum(analysis.sequence),
    metadata: { title: 'Test record', accession: 'TEST_0001' },
    elapsedMs: 1,
    ...overrides
  };
}

test('sequences are hashed with SHA-256 over the normalised input', () => {
  const checksum = sequenceChecksum(fixtures.plainDna);
  const expected = crypto.createHash('sha256').update(fixtures.plainDna).digest('hex');
  assert.equal(checksum, expected);
  assert.match(checksum, /^[0-9a-f]{64}$/);
});

test('the checksum ignores surrounding whitespace once parsed', () => {
  const parsed = parseSequenceInput(`  ${fixtures.plainDna}  `);
  assert.equal(sequenceChecksum(parsed.sequence), sequenceChecksum(fixtures.plainDna));
});

test('generates a standalone HTML document', () => {
  const html = generateReportHtml(buildJob());
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<\/html>/i);
  assert.ok(html.includes('Test record'));
});

test('escapes user-controlled text so pasted headers cannot inject markup', () => {
  const html = generateReportHtml(buildJob({
    metadata: { title: '<script>alert("xss")</script>', accession: '"><img src=x onerror=1>' }
  }));
  assert.equal(html.includes('<script>alert("xss")</script>'), false);
  assert.equal(html.includes('<img src=x onerror=1>'), false);
  assert.ok(html.includes('&lt;script&gt;'));
});

test('embeds the sequence checksum in the report', () => {
  const job = buildJob();
  const html = generateReportHtml(job);
  assert.ok(html.includes(job.checksum));
});

test('reports the calculated GC content', () => {
  const html = generateReportHtml(buildJob());
  assert.ok(html.includes('50'));
});

test('renders a protein report for a protein job', () => {
  const proteinJob = {
    ...analyzeSequence({ sequence: fixtures.p53, type: 'protein' }),
    jobId: '11111111-1111-4111-8111-111111111111',
    checksum: sequenceChecksum(fixtures.p53),
    metadata: { title: 'p53 protein', accession: 'NP_000537.3' },
    elapsedMs: 2
  };
  const html = generateReportHtml(proteinJob);
  assert.match(html, /^<!doctype html>/i);
  assert.ok(html.includes('43,653') || html.includes('43.65'));
  assert.ok(html.includes('6.33'));
});
