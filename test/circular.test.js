'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseSequenceInput, analyzeSequence } = require('../lib/analyzer');

// 跨越原点的 ORF：末尾 ATG 起，接回开头的 10 个 AAA，再到 TAA 终止。
// 线性分析时它只是末尾的一个开放候选（1 aa，低于最小长度）；
// 环状分析时应得到一个 11 aa 的完整 ORF，起点 49、终点折回 33（含终止密码子）。
const CIRCULAR_ORF = `${'AAA'.repeat(10)}TAA${'CCC'.repeat(5)}ATG`;

// EcoRI 识别序列 GAATTC：开头 TC + 末尾 GAAT，只有环状才连成完整位点。
const CIRCULAR_SITE = `TC${'AAAA'.repeat(10)}GAAT`;

function analyze(sequence, options = {}) {
  const parsed = parseSequenceInput(sequence);
  return analyzeSequence({ ...parsed, minOrfAa: 10, ...options });
}

test('linear analysis misses an ORF that spans the origin', () => {
  const result = analyze(CIRCULAR_ORF, { topology: 'linear' });
  assert.equal(result.orfs.circular, false);
  assert.equal(result.orfs.complete, 0);
  assert.equal(result.orfs.longest?.complete ?? false, false);
});

test('circular analysis finds the same ORF across the origin', () => {
  const result = analyze(CIRCULAR_ORF, { topology: 'circular' });
  assert.equal(result.orfs.circular, true);
  assert.equal(result.orfs.complete, 1);
  const longest = result.orfs.longest;
  assert.equal(longest.complete, true);
  assert.equal(longest.wrapsOrigin, true);
  assert.equal(longest.start, 49);
  // 端点包含终止密码子：49..51 + 1..33，长度 36 nt
  assert.equal(longest.end, 33);
  assert.equal(longest.aaLength, 11);
  assert.equal(longest.protein, `M${'K'.repeat(10)}`);
  assert.ok(longest.id.endsWith('w'), 'cross-origin ORFs carry a w suffix');
});

test('circular analysis drops duplicated copies introduced by the doubled scan', () => {
  const result = analyze(CIRCULAR_ORF, { topology: 'circular' });
  const starts = result.orfs.top.map(orf => orf.start);
  assert.equal(new Set(starts).size, starts.length);
  assert.ok(starts.every(start => start >= 1 && start <= CIRCULAR_ORF.length));
});

test('circular restriction scan catches a site that spans the origin', () => {
  const linear = analyze(CIRCULAR_SITE, { topology: 'linear' });
  const ecoRI = linear.restriction.enzymes.find(enzyme => enzyme.name === 'EcoRI');
  assert.equal(ecoRI, undefined);

  const circular = analyze(CIRCULAR_SITE, { topology: 'circular' });
  const site = circular.restriction.enzymes.find(enzyme => enzyme.name === 'EcoRI');
  assert.ok(site, 'EcoRI should be found on the circular molecule');
  assert.equal(site.count, 1);
  assert.equal(site.positions[0].position, 43);
  assert.equal(site.positions[0].wrapsOrigin, true);
});

test('a site fully inside the sequence is not marked as crossing the origin', () => {
  const result = analyze(`AAAA${'GAATTC'}AAAA`, { topology: 'circular' });
  const site = result.restriction.enzymes.find(enzyme => enzyme.name === 'EcoRI');
  assert.ok(site);
  assert.equal(site.positions[0].position, 5);
  assert.equal(site.positions[0].wrapsOrigin, false);
});

test('topology defaults to the record metadata and can be overridden', () => {
  const parsed = parseSequenceInput(CIRCULAR_ORF);
  const fromMetadata = analyzeSequence({
    ...parsed,
    minOrfAa: 10,
    metadata: { topology: 'circular' }
  });
  assert.equal(fromMetadata.molecule.topology, 'circular');
  assert.equal(fromMetadata.molecule.isCircular, true);
  assert.equal(fromMetadata.molecule.analyzedAsLinear, false);
  assert.equal(fromMetadata.metadata.topology, 'circular');

  const overridden = analyzeSequence({
    ...parsed,
    minOrfAa: 10,
    metadata: { topology: 'circular' },
    topology: 'linear'
  });
  assert.equal(overridden.molecule.topology, 'linear');
  assert.equal(overridden.molecule.isCircular, false);
});

test('protein input ignores the circular flag', () => {
  const result = analyzeSequence({
    sequence: 'MKKKKKKKKKK',
    type: 'protein',
    topology: 'circular'
  });
  assert.equal(result.molecule.isCircular, false);
  assert.equal(result.orfs, null);
});

test('circular analysis reports the topology in the method notes', () => {
  const result = analyze(CIRCULAR_ORF, { topology: 'circular' });
  assert.ok(result.methods.some(line => line.includes('环状拓扑')));
  assert.ok(result.summary.stats.some(stat => stat.key === 'length' && stat.hint.includes('环状')));
  assert.equal(result.molecule.analyzedAsLinear, false);
});
