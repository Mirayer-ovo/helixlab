'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { NcbiError, validateAccession, guessDatabase } = require('../lib/ncbi');

test('accepts common NCBI accessions and upper-cases them', () => {
  assert.equal(validateAccession('nm_000546.6'), 'NM_000546.6');
  assert.equal(validateAccession(' NP_000537.3 '), 'NP_000537.3');
  assert.equal(validateAccession('NC_001422.1'), 'NC_001422.1');
});

test('rejects accessions without digits or with unsupported characters', () => {
  assert.throws(() => validateAccession(''), NcbiError);
  assert.throws(() => validateAccession('ABCDEFG'), NcbiError);
  assert.throws(() => validateAccession('NM-000546'), NcbiError);
  assert.throws(() => validateAccession('NM 000546'), NcbiError);
});

test('routes protein accessions to the protein database', () => {
  assert.equal(guessDatabase('NP_000537.3'), 'protein');
  assert.equal(guessDatabase('XP_011520000.1'), 'protein');
  assert.equal(guessDatabase('WP_000123456.1'), 'protein');
});

test('routes transcript and genomic accessions to nuccore', () => {
  assert.equal(guessDatabase('NM_000546.6'), 'nuccore');
  assert.equal(guessDatabase('NC_001422.1'), 'nuccore');
  assert.equal(guessDatabase('NR_046018.2'), 'nuccore');
});
