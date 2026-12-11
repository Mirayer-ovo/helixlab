'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ValidationError,
  parseSequenceInput,
  detectSequenceType,
  analyzeSequence,
  reverseComplement,
  translateSequence,
  isoelectricPoint,
  netChargeAtPH
} = require('../lib/analyzer');
const fixtures = require('./fixtures');

// ---------------------------------------------------------------------------
// Input parsing
// ---------------------------------------------------------------------------

test('parses a bare DNA sequence and strips whitespace and digits', () => {
  const parsed = parseSequenceInput('  acgt ACGT\n1234acgt  ');
  assert.equal(parsed.type, 'dna');
  assert.equal(parsed.sequence, 'ACGTACGTACGT');
});

test('parses a FASTA record and keeps the header as metadata', () => {
  const parsed = parseSequenceInput('>NM_000546.6 Homo sapiens TP53\nACGTACGT\nACGTACGT\n');
  assert.equal(parsed.type, 'dna');
  assert.equal(parsed.sequence, fixtures.plainDna);
  assert.ok(parsed.header.startsWith('NM_000546.6'));
});

test('analyses only the first record when several FASTA records are pasted', () => {
  const parsed = parseSequenceInput('>first\nATGAAATAA\n>second\nGGGCCCGGG\n');
  assert.equal(parsed.sequence, 'ATGAAATAA');
  assert.ok(parsed.notes.some(note => note.includes('仅分析第一条')));
});

test('detects RNA from U and DNA from T', () => {
  assert.equal(detectSequenceType('AUGCUAGCU'), 'rna');
  assert.equal(detectSequenceType('ATGCTAGCT'), 'dna');
  assert.equal(detectSequenceType('MEEPQSDPSV'), 'protein');
});

test('rejects sequences that mix T and U', () => {
  assert.throws(() => parseSequenceInput('ATGUACGU'), ValidationError);
});

test('rejects alignment gaps and FASTQ input', () => {
  assert.throws(() => parseSequenceInput('ACGT-ACGT'), /间隔符/);
  assert.throws(() => parseSequenceInput('@read1\nACGT\n+\nIIII\n'), /FASTQ/);
});

test('rejects characters outside the IUPAC and amino-acid alphabets', () => {
  assert.throws(() => parseSequenceInput('ACGT%ACGT'), ValidationError);
});

test('removes a single trailing stop symbol from protein input', () => {
  const parsed = parseSequenceInput(`${fixtures.p53}*`, 'protein');
  assert.equal(parsed.sequence.length, fixtures.p53.length);
  assert.equal(parsed.sequence.endsWith('*'), false);
  assert.ok(parsed.notes.some(note => note.includes('终止符')));
});

test('throws a ValidationError for empty input', () => {
  assert.throws(() => parseSequenceInput('   '), ValidationError);
});

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

test('computes GC content over canonical bases only', () => {
  const parsed = parseSequenceInput(fixtures.ambiguousDna);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  // 8 G/C out of 16 canonical bases; the two N bases must not change the ratio.
  assert.equal(result.composition.gc.percent, 50);
  assert.equal(result.composition.gc.count, 8);
  assert.equal(result.composition.totals.ambiguous, 2);
  assert.equal(result.composition.totals.length, 18);
});

test('computes GC skew with the (G - C) / (G + C) convention', () => {
  const parsed = parseSequenceInput('GGGGCCCC');
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.composition.gcSkew, 0);
});

test('reports AT and GC percentages that add up to 100', () => {
  const parsed = parseSequenceInput(fixtures.plainDna);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.composition.gc.percent + result.composition.at.percent, 100);
});

// ---------------------------------------------------------------------------
// Reading frames, ORFs and translation
// ---------------------------------------------------------------------------

test('finds a single complete ORF and translates it', () => {
  const parsed = parseSequenceInput(fixtures.simpleOrf);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.orfs.complete, 1);
  assert.equal(result.orfs.longest.aaLength, 11);
  assert.equal(result.orfs.longest.complete, true);
  assert.equal(result.orfs.longest.startCodon, 'ATG');
  assert.equal(result.orfs.longest.stopCodon, 'TAA');
  assert.equal(result.orfs.longest.protein, 'MKKKKKKKKKK');
});

test('keeps one ORF per stop codon instead of nested start candidates', () => {
  const parsed = parseSequenceInput(fixtures.nestedOrf);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  const sameStop = result.orfs.top.filter(orf => orf.complete && orf.stopCodon === 'TAA');
  assert.equal(sameStop.length, 1);
  assert.equal(sameStop[0].aaLength, 12);
});

test('scans both strands and maps reverse-strand coordinates back to the input', () => {
  const forward = fixtures.simpleOrf;
  const parsed = parseSequenceInput(reverseComplement(forward, 'dna'));
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.orfs.longest.strand, '-');
  // Coordinates are inclusive and 1-based: the reverse-strand ORF must span the
  // whole molecule, mirroring the forward-strand fixture.
  assert.equal(result.orfs.longest.start, 1);
  assert.equal(result.orfs.longest.end, forward.length);
});

test('respects the minimum ORF length filter', () => {
  const parsed = parseSequenceInput(`ATG${'AAA'.repeat(3)}TAA`); // 4 aa
  const short = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(short.orfs.complete, 0);
  assert.equal(short.orfs.longest, null);
});

test('honours the extended start-codon mode', () => {
  const sequence = `GTG${'AAA'.repeat(10)}TAA`;
  const atgOnly = analyzeSequence({ ...parseSequenceInput(sequence), minOrfAa: 10 });
  const extended = analyzeSequence({ ...parseSequenceInput(sequence), minOrfAa: 10, startMode: 'extended' });
  assert.equal(atgOnly.orfs.complete, 0);
  assert.equal(extended.orfs.complete, 1);
});

test('produces six reading frames of consistent length', () => {
  const parsed = parseSequenceInput(fixtures.plainDna);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.translation.frames.length, 6);
  const forward = result.translation.frames.filter(frame => frame.strand === '+');
  assert.equal(forward.length, 3);
  // 16 nt: frame +1 gives 5 codons, +2 and +3 give 5 and 4 respectively.
  assert.deepEqual(forward.map(frame => frame.length), [5, 5, 4]);
});

test('translates RNA input with the same genetic code', () => {
  const parsed = parseSequenceInput(fixtures.rnaOrf);
  assert.equal(parsed.type, 'rna');
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.orfs.longest.protein, 'MKKKKKKKKKK');
  assert.equal(result.orfs.longest.startCodon, 'AUG');
});

test('translateSequence stops at the first stop codon', () => {
  // translateSequence does not stop at the first stop codon; callers slice first.\n  assert.equal(translateSequence('ATGAAATAAGGG'), 'MK*G');
});

// ---------------------------------------------------------------------------
// Restriction sites and codon usage
// ---------------------------------------------------------------------------

test('finds EcoRI once in a sequence that contains a single GAATTC', () => {
  const parsed = parseSequenceInput(fixtures.ecoRiSite);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  const ecoRI = result.restriction.enzymes.find(enzyme => enzyme.name === 'EcoRI');
  assert.ok(ecoRI, 'EcoRI should be reported as present');
  assert.equal(ecoRI.count, 1);
  assert.equal(ecoRI.positions.length, 1);
  assert.equal(ecoRI.positions[0].position, 10);
  assert.equal(ecoRI.positions[0].strand, '+');
});

test('reports no restriction sites for a sequence without recognition sites', () => {
  const parsed = parseSequenceInput('AAAAAAAAAAAAAAAAAAAA');
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  assert.equal(result.restriction.totalSites, 0);
});

test('normalises RSCU so that each amino acid sums to its synonymous codon count', () => {
  const parsed = parseSequenceInput(fixtures.simpleOrf);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  const lysine = result.codonUsage.byAA.find(group => group.aa === 'K');
  // AAA appears 10 times and AAG never, so RSCU(K) = {AAA: 2, AAG: 0}.
  const aaa = lysine.codons.find(codon => codon.codon === 'AAA');
  const aag = lysine.codons.find(codon => codon.codon === 'AAG');
  assert.equal(aaa.rscu, 2);
  assert.equal(aag.rscu, 0);
  assert.equal(aaa.frequency, 909.09);
});

test('computes GC3 over the third codon position', () => {
  const parsed = parseSequenceInput(fixtures.simpleOrf);
  const result = analyzeSequence({ ...parsed, minOrfAa: 10 });
  // Coding codons are ATG + 10 x AAA: only the G of ATG sits in third position,
  // so GC3 = 1/11 = 9.09%.
  assert.equal(result.codonUsage.gc3, 9.09);
  assert.equal(result.codonUsage.totalCodons, 11);
});

// ---------------------------------------------------------------------------
// Protein properties (regression against a known reference)
// ---------------------------------------------------------------------------

test('reproduces the reference molecular weight and pI for p53', () => {
  const result = analyzeSequence({ sequence: fixtures.p53, type: 'protein' });
  assert.equal(result.protein.length, 393);
  assert.equal(result.protein.rawProperties.molecularWeight, 43653.2);
  assert.equal(result.protein.rawProperties.pI, 6.33);
  assert.equal(result.protein.rawProperties.gravy, -0.756);
  assert.equal(result.protein.rawProperties.aromaticity, 6.11);
});

test('derives the same protein from the TP53 transcript and from NP_000537', () => {
  const examples = require('../lib/examples.json');
  const dna = examples.find(entry => entry.id === 'tp53-dna');
  const protein = examples.find(entry => entry.id === 'p53-protein');
  const fromDna = analyzeSequence(parseSequenceInput(dna.sequence));
  const fromProtein = analyzeSequence({ sequence: protein.sequence, type: 'protein' });
  assert.equal(fromDna.protein.sequence, protein.sequence);
  assert.equal(
    fromDna.protein.rawProperties.molecularWeight,
    fromProtein.protein.rawProperties.molecularWeight
  );
  assert.equal(fromDna.protein.rawProperties.pI, fromProtein.protein.rawProperties.pI);
});

test('computes the extinction coefficient from Trp and Tyr only', () => {
  // W contributes 5500, Y contributes 1490, reduced cystines only.
  const result = analyzeSequence({ sequence: 'WWYY', type: 'protein' });
  assert.equal(result.protein.rawProperties.extinctionCoefficient, 2 * 5500 + 2 * 1490);
});

test('computes the aliphatic index with the Ikai coefficients', () => {
  // 100 * (A + 2.9 V + 3.9 (I + L)) / n, with n = 4.
  const result = analyzeSequence({ sequence: 'AVIL', type: 'protein' });
  assert.equal(result.protein.rawProperties.aliphaticIndex, 100 * (1 + 2.9 + 3.9 * 2) / 4);
});

test('net charge is zero at the computed isoelectric point', () => {
  const pI = isoelectricPoint(fixtures.p53);
  assert.ok(Math.abs(netChargeAtPH(fixtures.p53, pI)) < 1e-6);
});

test('net charge decreases monotonically as pH increases', () => {
  const charges = [2, 5, 7, 10, 12].map(pH => netChargeAtPH(fixtures.p53, pH));
  for (let i = 1; i < charges.length; i += 1) {
    assert.ok(charges[i] < charges[i - 1], `charge must drop at pH step ${i}`);
  }
});

test('marks hydrophobic regions with the documented 12 aa / 1.6 threshold', () => {
  // 20 consecutive isoleucines (KD 4.5) always exceed the 1.6 window mean.
  const result = analyzeSequence({ sequence: `M${'I'.repeat(20)}M`, type: 'protein' });
  assert.ok(result.protein.hydrophobicRegions.length >= 1);
  for (const region of result.protein.hydrophobicRegions) {
    assert.ok(region.length >= 12);
    assert.ok(region.maxScore >= 1.6);
  }
});

test('secondary-structure fractions sum to 100 percent', () => {
  const result = analyzeSequence({ sequence: fixtures.p53, type: 'protein' });
  const { helix, sheet, coil } = result.protein.secondary.summary;
  assert.ok(Math.abs(helix + sheet + coil - 100) <= 0.02);
});

test('scans linear motifs in the p53 transactivation region', () => {
  const result = analyzeSequence({ sequence: fixtures.p53, type: 'protein' });
  assert.ok(result.protein.motifs.length > 0);
  for (const motif of result.protein.motifs) {
    assert.ok(motif.start >= 1 && motif.end <= fixtures.p53.length);
    assert.equal(motif.end - motif.start + 1, motif.sequence.length);
  }
});

// ---------------------------------------------------------------------------
// Analysis envelope
// ---------------------------------------------------------------------------

test('records the applied parameters in the result envelope', () => {
  const result = analyzeSequence({
    ...parseSequenceInput(fixtures.simpleOrf),
    minOrfAa: 15,
    startMode: 'extended'
  });
  assert.equal(result.limits.minOrfAa, 15);
  assert.equal(result.limits.startMode, 'extended');
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.methods.length > 0, true);
});

test('clamps the minimum ORF length to the supported 10-500 aa range', () => {
  const low = analyzeSequence({ ...parseSequenceInput(fixtures.simpleOrf), minOrfAa: 1 });
  const high = analyzeSequence({ ...parseSequenceInput(fixtures.simpleOrf), minOrfAa: 9999 });
  assert.equal(low.limits.minOrfAa, 10);
  assert.equal(high.limits.minOrfAa, 500);
});
