'use strict';

const {
  GENETIC_CODE, STOP_CODONS, START_CODONS, AA_ORDER, AA_ALPHABET, AA_NAMES,
  AA_RESIDUE_MASS, WATER_MASS, DNA_RESIDUE_MASS, AA_GROUPS, AA_GROUP_BY_RESIDUE,
  NT_COMPLEMENT_DNA, NT_COMPLEMENT_RNA, NT_ALPHABET, DNA_VALID, RNA_VALID,
  KD_HYDROPATHY, CHOU_FASMAN, PKA, RESTRICTION_ENZYMES, MOTIFS
} = require('./bio-data');

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

const round = (value, digits = 2) => {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const percent = (numerator, denominator) =>
  denominator > 0 ? round((numerator / denominator) * 100, 2) : 0;

function reverseComplement(sequence, type = 'dna') {
  const table = type === 'rna' ? NT_COMPLEMENT_RNA : NT_COMPLEMENT_DNA;
  let result = '';
  for (let i = sequence.length - 1; i >= 0; i -= 1) {
    result += table[sequence[i]] || 'N';
  }
  return result;
}

function reverseComplementDNA(sequence) {
  return reverseComplement(sequence, 'dna');
}

function normalizeCodon(codon) {
  return codon.replace(/U/g, 'T');
}

function translateCodon(codon) {
  return GENETIC_CODE[normalizeCodon(codon)] || 'X';
}

function translateSequence(sequence) {
  let protein = '';
  for (let i = 0; i + 3 <= sequence.length; i += 3) {
    protein += translateCodon(sequence.slice(i, i + 3));
  }
  return protein;
}

function toRnaDisplay(codon) {
  return codon.replace(/T/g, 'U');
}

function detectSequenceType(sequence) {
  const letters = new Set(sequence.split(''));
  const allNucleotide = [...letters].every(letter => NT_ALPHABET.has(letter));
  const allProtein = [...letters].every(letter => AA_ALPHABET.has(letter) || letter === '*');

  if (!allNucleotide && !allProtein) {
    const invalid = [...letters].filter(letter => !NT_ALPHABET.has(letter) && !AA_ALPHABET.has(letter) && letter !== '*');
    throw new ValidationError(`序列包含无法识别的字符：${invalid.slice(0, 8).join(' ')}。请使用 IUPAC 核酸字母或标准氨基酸单字母代码。`);
  }

  if (allNucleotide) {
    const hasT = letters.has('T');
    const hasU = letters.has('U');
    if (hasT && hasU) {
      throw new ValidationError('序列同时含有 T 和 U。请确认这是 DNA 还是 RNA，并在类型选择器中明确指定。');
    }
    return hasU && !hasT ? 'rna' : 'dna';
  }
  return 'protein';
}

/**
 * Parse raw text or a FASTA record. Only the first FASTA record is analysed.
 */
function parseSequenceInput(raw, declaredType = 'auto') {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ValidationError('请粘贴一条序列，或输入 NCBI 登录号。');
  }

  const text = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const notes = [];
  let header = '';
  let recordCount = 0;
  let seqLines = [];

  if (lines.some(line => line.trim().startsWith('>'))) {
    let inFirstRecord = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('>')) {
        recordCount += 1;
        if (recordCount === 1) {
          inFirstRecord = true;
          header = trimmed.slice(1).trim();
          continue;
        }
        if (recordCount > 1) break;
      }
      if (inFirstRecord && !trimmed.startsWith(';')) {
        seqLines.push(trimmed);
      }
    }
    if (recordCount > 1) {
      notes.push('检测到多条 FASTA 记录，当前仅分析第一条记录。');
    }
  } else {
    seqLines = lines.filter(line => !line.trim().startsWith(';'));
    if (text.trim().startsWith('@')) {
      throw new ValidationError('暂不支持 FASTQ 文件。请上传 FASTA 或直接粘贴序列。');
    }
  }

  if (!seqLines.length) {
    throw new ValidationError('没有找到序列内容。请确认 FASTA 文件包含序列行。');
  }

  const removed = (seqLines.join('').match(/[\s\d]/g) || []).length;
  let sequence = seqLines.join('').replace(/[\s\d]/g, '').toUpperCase();
  if (!sequence) {
    throw new ValidationError('没有找到有效的序列字符。');
  }

  if (/[-.]/.test(sequence)) {
    throw new ValidationError('检测到比对间隔符（- 或 .）。本工具分析原始序列，不支持含 gap 的比对结果。');
  }
  if (sequence.length > 2000000) {
    throw new ValidationError('输入序列过长，请控制在 200,000 nt 或 100,000 aa 以内。');
  }

  const requested = String(declaredType || 'auto').toLowerCase();
  let type = requested;
  if (type === 'nucleotide' || type === 'nucleic') {
    type = 'auto';
  }

  if (!['auto', 'dna', 'rna', 'protein'].includes(type)) {
    throw new ValidationError('未知的序列类型。');
  }

  if (type === 'auto') {
    type = detectSequenceType(sequence);
  } else if (type === 'dna') {
    const invalid = [...new Set(sequence.split('').filter(letter => !NT_ALPHABET.has(letter)))];
    if (invalid.length) {
      throw new ValidationError(`按 DNA 分析时发现非核酸字符：${invalid.slice(0, 8).join(' ')}。如为蛋白质，请切换序列类型。`);
    }
    if (sequence.includes('U')) {
      throw new ValidationError('按 DNA 分析时检测到 U。请选择 RNA 或“自动识别”。');
    }
  } else if (type === 'rna') {
    const invalid = [...new Set(sequence.split('').filter(letter => !NT_ALPHABET.has(letter)))];
    if (invalid.length) {
      throw new ValidationError(`按 RNA 分析时发现非核酸字符：${invalid.slice(0, 8).join(' ')}。如为蛋白质，请切换序列类型。`);
    }
    if (sequence.includes('T')) {
      notes.push('输入的 RNA 序列含有 T；已统一表示为 U 进行分析。');
      sequence = sequence.replace(/T/g, 'U');
    }
    if (!sequence.includes('U') && sequence.replace(/[^ACGN]/g, '').length === sequence.length) {
      notes.push('序列不含 U，仍按 RNA 处理；如需按 DNA 分析，请重新选择类型。');
    }
  } else if (type === 'protein') {
    const invalid = [...new Set(sequence.split('').filter(letter => !AA_ALPHABET.has(letter) && letter !== '*'))];
    if (invalid.length) {
      throw new ValidationError(`按蛋白质分析时发现非法氨基酸字符：${invalid.slice(0, 8).join(' ')}。`);
    }
    if (sequence.endsWith('*')) {
      sequence = sequence.replace(/\*+$/, '');
      notes.push('已移除蛋白质序列末端的终止符（*）。');
    }
  }

  if (!sequence) {
    throw new ValidationError('移除终止符后没有剩余序列。');
  }

  const isNucleotide = type === 'dna' || type === 'rna';
  const maxLength = isNucleotide ? 200000 : 100000;
  const unit = isNucleotide ? 'nt' : 'aa';
  if (sequence.length > maxLength) {
    throw new ValidationError(`序列长度为 ${sequence.length.toLocaleString('en-US')} ${unit}，超过在线分析上限 ${maxLength.toLocaleString('en-US')} ${unit}。请截取目标区域后重试。`);
  }
  if (sequence.length < 3) {
    throw new ValidationError('序列过短（至少需要 3 个字符）。');
  }
  if (isNucleotide && sequence.length < 12) {
    notes.push('序列较短，基于窗口的组成图谱和 ORF 结果可能不具代表性。');
  }

  if (header) {
    header = header.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  return {
    sequence,
    type,
    header,
    notes,
    fastaRecords: recordCount || 1,
    charactersRemoved: removed
  };
}

function lowerBound(array, target) {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (array[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

function findOrfs(sequence, type, minAa = 30, limit = 120, startMode = 'atg', circular = false) {
  const n = sequence.length;
  const allowedStarts = startMode === 'extended' ? START_CODONS : new Set(['ATG']);
  // 环状序列：在末尾拼接一份副本，使跨越原点的候选也能被线性扫描发现；
  // 扫描完成后只保留起点落在原序列内的候选，并把越过原点的终点折回。
  const work = circular ? sequence + sequence : sequence;
  const total = work.length;
  let all = [];
  const strands = ['+', '-'];

  for (const strand of strands) {
    const source = strand === '+' ? work : reverseComplement(work, type);
    for (let frame = 0; frame < 3; frame += 1) {
      const codons = [];
      for (let pos = frame; pos + 3 <= source.length; pos += 3) {
        const codon = source.slice(pos, pos + 3);
        codons.push({
          nt: codon,
          aa: translateCodon(codon),
          isStart: allowedStarts.has(normalizeCodon(codon)),
          isStop: STOP_CODONS.has(normalizeCodon(codon))
        });
      }
      const stops = [];
      for (let i = 0; i < codons.length; i += 1) {
        if (codons[i].isStop) stops.push(i);
      }

      // Keep the longest start-to-stop reading frame for each stop codon.
      // This avoids flooding the result with nested ATG candidates inside one ORF.
      const bestByStop = new Map();
      for (let startIdx = 0; startIdx < codons.length; startIdx += 1) {
        if (!codons[startIdx].isStart) continue;
        const stopPos = lowerBound(stops, startIdx + 1);
        const complete = stopPos < stops.length;
        const aaLength = complete ? stops[stopPos] - startIdx : codons.length - startIdx;
        if (aaLength < minAa) continue;
        const groupKey = complete ? `stop-${stops[stopPos]}` : 'open-end';
        if (!bestByStop.has(groupKey)) {
          bestByStop.set(groupKey, { startIdx, stopIdx: complete ? stops[stopPos] : null, complete, aaLength });
        }
      }

      for (const candidate of bestByStop.values()) {
        const { startIdx, stopIdx, complete, aaLength } = candidate;
        const codingCodons = codons.slice(startIdx, complete ? stopIdx : codons.length);
        const protein = codingCodons.map(codon => codon.aa).join('');
        const ntStart0 = frame + startIdx * 3;
        const codonCount = complete ? stopIdx - startIdx + 1 : codons.length - startIdx;
        const ntLength = codonCount * 3;
        let start;
        let end;
        if (strand === '+') {
          start = ntStart0 + 1;
          end = ntStart0 + ntLength;
        } else {
          start = total - ntStart0 - ntLength + 1;
          end = total - ntStart0;
        }
        const startCodon = codons[startIdx].nt;
        const stopCodon = complete ? codons[stopIdx].nt : null;
        all.push({
          id: `${strand === '+' ? 'f' : 'r'}${frame + 1}_${start}_${end}`,
          start,
          end,
          strand,
          frame: frame + 1,
          frameLabel: `${strand}${frame + 1}`,
          ntLength,
          aaLength,
          startCodon: type === 'rna' ? toRnaDisplay(startCodon) : startCodon,
          stopCodon: stopCodon ? (type === 'rna' ? toRnaDisplay(stopCodon) : stopCodon) : null,
          complete,
          protein
        });
      }
    }
  }

  if (circular) {
    all = all.filter(orf => orf.start <= n);
    for (const orf of all) {
      if (orf.end > n) {
        orf.end -= n;
        orf.wrapsOrigin = true;
      } else {
        orf.wrapsOrigin = false;
      }
      orf.id = `${orf.strand === '+' ? 'f' : 'r'}${orf.frame}_${orf.start}_${orf.end}${orf.wrapsOrigin ? 'w' : ''}`;
    }
  } else {
    for (const orf of all) orf.wrapsOrigin = false;
  }

  all.sort((a, b) => (
    b.aaLength - a.aaLength ||
    Number(b.complete) - Number(a.complete) ||
    a.start - b.start
  ));

  const longest = all.find(orf => orf.complete) || all[0] || null;
  return {
    total: all.length,
    circular,
    complete: all.filter(orf => orf.complete).length,
    partial: all.filter(orf => !orf.complete).length,
    minAa,
    startMode,
    startCodons: [...allowedStarts],
    longest,
    top: all.slice(0, limit)
  };
}

function sixFrameTranslation(sequence, type) {
  const frames = [];
  const strands = [
    { strand: '+', source: sequence },
    { strand: '-', source: reverseComplement(sequence, type) }
  ];
  for (const { strand, source } of strands) {
    for (let frame = 0; frame < 3; frame += 1) {
      let protein = '';
      for (let pos = frame; pos + 3 <= source.length; pos += 3) {
        protein += translateCodon(source.slice(pos, pos + 3));
      }
      frames.push({
        label: `${strand}${frame + 1}`,
        strand,
        frame: frame + 1,
        length: protein.length,
        stopCount: (protein.match(/\*/g) || []).length,
        sequence: protein
      });
    }
  }
  return frames;
}

function compositionForNucleotide(sequence, type) {
  const baseLetter = type === 'rna' ? 'U' : 'T';
  const counts = { A: 0, C: 0, G: 0, T: 0, U: 0, ambiguous: 0 };
  for (const letter of sequence) {
    if (letter === 'A' || letter === 'C' || letter === 'G') {
      counts[letter] += 1;
    } else if (letter === 'T' || letter === 'U') {
      counts[letter] += 1;
    } else {
      counts.ambiguous += 1;
    }
  }
  const canonical = counts.A + counts.C + counts.G + counts[baseLetter];
  const n = sequence.length;
  const entries = [
    { key: 'A', label: type === 'rna' ? 'A · 腺嘌呤' : 'A · 腺嘌呤', count: counts.A, pct: percent(counts.A, n), color: 's1' },
    { key: baseLetter, label: baseLetter === 'U' ? 'U · 尿嘧啶' : 'T · 胸腺嘧啶', count: counts[baseLetter], pct: percent(counts[baseLetter], n), color: 's2' },
    { key: 'G', label: 'G · 鸟嘌呤', count: counts.G, pct: percent(counts.G, n), color: 's3' },
    { key: 'C', label: 'C · 胞嘧啶', count: counts.C, pct: percent(counts.C, n), color: 's4' }
  ];
  if (counts.ambiguous > 0) {
    entries.push({
      key: 'N', label: 'N / 模糊碱基', count: counts.ambiguous, pct: percent(counts.ambiguous, n), color: 'neutral'
    });
  }
  const gcCount = counts.G + counts.C;
  const atCount = counts.A + counts[baseLetter];
  return {
    kind: 'nucleotide',
    baseLetter,
    counts: entries,
    totals: {
      length: n,
      canonical,
      ambiguous: counts.ambiguous,
      ambiguousPct: percent(counts.ambiguous, n)
    },
    gc: {
      count: gcCount,
      percent: percent(gcCount, canonical)
    },
    at: {
      count: atCount,
      percent: percent(atCount, canonical)
    },
    gcSkew: counts.G + counts.C > 0 ? round((counts.G - counts.C) / (counts.G + counts.C), 4) : 0,
    atSkew: counts.A + counts[baseLetter] > 0
      ? round((counts.A - counts[baseLetter]) / (counts.A + counts[baseLetter]), 4)
      : 0
  };
}

function compositionForProtein(sequence) {
  const counts = {};
  let nonstandard = 0;
  for (const aa of sequence) {
    if (aa === '*') continue;
    if (Object.prototype.hasOwnProperty.call(AA_NAMES, aa)) {
      counts[aa] = (counts[aa] || 0) + 1;
    } else {
      nonstandard += 1;
    }
  }
  const validLength = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const entries = AA_ORDER.map(aa => {
    const group = AA_GROUP_BY_RESIDUE[aa];
    return {
      key: aa,
      label: `${aa} · ${AA_NAMES[aa].three}`,
      name: AA_NAMES[aa].cn,
      count: counts[aa] || 0,
      pct: percent(counts[aa] || 0, validLength),
      group: group ? group.key : 'other',
      groupName: group ? group.name : '其他',
      color: group ? group.color : 'neutral'
    };
  });
  for (const aa of Object.keys(counts)) {
    if (!AA_ORDER.includes(aa)) {
      entries.push({
        key: aa, label: `${aa} · ${AA_NAMES[aa]?.three || 'Xaa'}`,
        name: AA_NAMES[aa]?.cn || '非标准氨基酸',
        count: counts[aa], pct: percent(counts[aa], validLength),
        group: 'other', groupName: '非标准 / 模糊', color: 'neutral'
      });
    }
  }
  const groups = AA_GROUPS.map(group => {
    const count = group.members.reduce((sum, aa) => sum + (counts[aa] || 0), 0);
    return {
      key: group.key,
      name: group.name,
      short: group.short,
      color: group.color,
      count,
      pct: percent(count, validLength)
    };
  });
  const otherCount = Object.entries(counts)
    .filter(([aa]) => !AA_ORDER.includes(aa))
    .reduce((sum, [, count]) => sum + count, 0);
  if (otherCount > 0) {
    groups.push({
      key: 'other',
      name: '非标准 / 模糊',
      short: '其他',
      color: 'neutral',
      count: otherCount,
      pct: percent(otherCount, validLength)
    });
  }
  return {
    kind: 'aminoAcid',
    counts: entries,
    groups,
    totals: { length: sequence.length, valid: validLength, nonstandard: otherCount }
  };
}

function computeGcWindows(sequence, type) {
  const n = sequence.length;
  if (n < 10) return [];
  const prefix = {
    g: new Int32Array(n + 1),
    c: new Int32Array(n + 1),
    a: new Int32Array(n + 1),
    t: new Int32Array(n + 1),
    valid: new Int32Array(n + 1)
  };
  const baseLetter = type === 'rna' ? 'U' : 'T';
  for (let i = 0; i < n; i += 1) {
    const base = sequence[i];
    prefix.g[i + 1] = prefix.g[i] + (base === 'G' ? 1 : 0);
    prefix.c[i + 1] = prefix.c[i] + (base === 'C' ? 1 : 0);
    prefix.a[i + 1] = prefix.a[i] + (base === 'A' ? 1 : 0);
    prefix.t[i + 1] = prefix.t[i] + (base === baseLetter ? 1 : 0);
    prefix.valid[i + 1] = prefix.valid[i] + (base === 'A' || base === 'C' || base === 'G' || base === baseLetter ? 1 : 0);
  }

  const sizes = [
    Math.max(10, Math.round(n / 60)),
    Math.max(20, Math.round(n / 20)),
    Math.max(40, Math.round(n / 8))
  ].map(size => clamp(size, 10, n));
  const uniqueSizes = [...new Set(sizes)].sort((a, b) => a - b);
  const labels = uniqueSizes.length === 1 ? ['全序列'] : ['精细', '标准', '平滑'].slice(0, uniqueSizes.length);

  return uniqueSizes.map((window, index) => {
    const step = Math.max(1, Math.floor(window / 3));
    const maxStart = n - window;
    const starts = [];
    for (let start = 0; start <= maxStart; start += step) starts.push(start);
    if (starts[starts.length - 1] !== maxStart) starts.push(maxStart);
    const gc = [];
    const skew = [];
    const atSkew = [];
    for (const start of starts) {
      const end = start + window;
      const g = prefix.g[end] - prefix.g[start];
      const c = prefix.c[end] - prefix.c[start];
      const a = prefix.a[end] - prefix.a[start];
      const t = prefix.t[end] - prefix.t[start];
      const valid = prefix.valid[end] - prefix.valid[start];
      const x = Math.round(start + window / 2);
      gc.push([x, valid > 0 ? round(((g + c) / valid) * 100, 2) : null]);
      skew.push([x, g + c > 0 ? round((g - c) / (g + c), 3) : 0]);
      atSkew.push([x, a + t > 0 ? round((a - t) / (a + t), 3) : 0]);
    }
    return {
      key: `win-${index}`,
      label: labels[index] || `窗口 ${index + 1}`,
      window,
      step,
      gc,
      skew,
      atSkew
    };
  });
}

function nucleotideMolecularWeight(sequence, type) {
  let mass = 0;
  let counted = 0;
  const dnaMass = DNA_RESIDUE_MASS;
  for (const base of sequence) {
    if (base === 'A') { mass += dnaMass.A; counted += 1; }
    else if (base === 'C') { mass += dnaMass.C; counted += 1; }
    else if (base === 'G') { mass += dnaMass.G; counted += 1; }
    else if (base === 'T') { mass += dnaMass.T; counted += 1; }
    else if (base === 'U') { mass += 306.17; counted += 1; }
  }
  if (!counted) return null;
  return round(Math.max(0, mass - 61.96), 1);
}

function findRestrictionSites(sequence, circular = false) {
  const n = sequence.length;
  // 环状：末尾拼接「最长识别序列 - 1」个碱基，跨原点位点得以命中；
  // 起点必须落在原序列内，越过原点的位点标记 wrapsOrigin。
  const pad = circular ? 7 : 0;
  const work = circular ? sequence + sequence.slice(0, pad) : sequence;
  const results = [];
  let totalSites = 0;
  for (const enzyme of RESTRICTION_ENZYMES) {
    const reverse = reverseComplementDNA(enzyme.site);
    const positions = [];
    let index = work.indexOf(enzyme.site);
    while (index !== -1) {
      if (index < n) {
        positions.push({
          position: index + 1,
          strand: '+',
          wrapsOrigin: circular && index + enzyme.site.length > n
        });
      }
      index = work.indexOf(enzyme.site, index + 1);
    }
    if (reverse !== enzyme.site) {
      index = work.indexOf(reverse);
      while (index !== -1) {
        if (index < n) {
          positions.push({
            position: index + 1,
            strand: '-',
            wrapsOrigin: circular && index + enzyme.site.length > n
          });
        }
        index = work.indexOf(reverse, index + 1);
      }
    }
    positions.sort((a, b) => a.position - b.position);
    if (positions.length) {
      results.push({
        name: enzyme.name,
        site: enzyme.site,
        cut: enzyme.cut,
        note: enzyme.note,
        count: positions.length,
        positions: positions.slice(0, 400)
      });
      totalSites += positions.length;
    }
  }
  results.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return {
    enzymesScreened: RESTRICTION_ENZYMES.length,
    enzymesWithSites: results.length,
    totalSites,
    enzymes: results,
    truncatedPositions: results.some(item => item.count > item.positions.length)
  };
}

function aminoAcidResidueCounts(sequence) {
  const counts = {};
  let validLength = 0;
  for (const aa of sequence) {
    if (aa === '*') continue;
    if (Object.prototype.hasOwnProperty.call(AA_RESIDUE_MASS, aa)) validLength += 1;
    counts[aa] = (counts[aa] || 0) + 1;
  }
  return { counts, validLength };
}

function netChargeAtPH(sequence, pH) {
  const counts = {};
  for (const aa of sequence) {
    if (aa !== '*') counts[aa] = (counts[aa] || 0) + 1;
  }
  const nTerm = 1 / (1 + 10 ** (pH - PKA.nTerm));
  const cTerm = 1 / (1 + 10 ** (PKA.cTerm - pH));
  const positive =
    nTerm +
    (counts.K || 0) / (1 + 10 ** (pH - PKA.K)) +
    (counts.R || 0) / (1 + 10 ** (pH - PKA.R)) +
    (counts.H || 0) / (1 + 10 ** (pH - PKA.H));
  const negative =
    cTerm +
    (counts.D || 0) / (1 + 10 ** (PKA.D - pH)) +
    (counts.E || 0) / (1 + 10 ** (PKA.E - pH)) +
    (counts.C || 0) / (1 + 10 ** (PKA.C - pH)) +
    (counts.Y || 0) / (1 + 10 ** (PKA.Y - pH));
  return positive - negative;
}

function isoelectricPoint(sequence) {
  let low = 0;
  let high = 14;
  for (let i = 0; i < 70; i += 1) {
    const mid = (low + high) / 2;
    if (netChargeAtPH(sequence, mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function chargeCurve(sequence) {
  const points = [];
  for (let pH = 0; pH <= 14.0001; pH += 0.25) {
    points.push([round(pH, 2), round(netChargeAtPH(sequence, pH), 3)]);
  }
  return points;
}

function computeHydropathy(sequence) {
  const n = sequence.length;
  if (n < 9) return { window: 9, points: [], regions: [], threshold: 1.6 };
  const window = 9;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 1) {
    prefix[i + 1] = prefix[i] + (KD_HYDROPATHY[sequence[i]] ?? 0);
  }

  const allWindows = [];
  for (let start = 0; start + window <= n; start += 1) {
    const score = (prefix[start + window] - prefix[start]) / window;
    allWindows.push({ start, end: start + window, center: start + window / 2, score });
  }

  const above = allWindows.filter(item => item.score >= 1.6);
  const merged = [];
  for (const item of above) {
    const previous = merged[merged.length - 1];
    if (previous && item.start <= previous.end + 2) {
      previous.end = Math.max(previous.end, item.end);
      previous.maxScore = Math.max(previous.maxScore, item.score);
      previous.windowCount += 1;
    } else {
      merged.push({ ...item, maxScore: item.score, windowCount: 1 });
    }
  }
  const regions = merged
    .filter(item => item.end - item.start >= 12)
    .slice(0, 12)
    .map(item => ({
      start: Math.round(item.start + 1),
      end: Math.round(item.end),
      length: Math.round(item.end - item.start),
      maxScore: round(item.maxScore, 2)
    }));

  const stride = Math.max(1, Math.ceil(allWindows.length / 700));
  const points = allWindows
    .filter((_, index) => index % stride === 0)
    .map(item => [Math.round(item.center), round(item.score, 2)]);
  if (allWindows.length && points[points.length - 1]?.[0] !== Math.round(allWindows[allWindows.length - 1].center)) {
    const last = allWindows[allWindows.length - 1];
    points.push([Math.round(last.center), round(last.score, 2)]);
  }
  return { window, points, regions, threshold: 1.6 };
}

function predictSecondaryStructure(sequence) {
  const n = sequence.length;
  if (n < 3) {
    return { summary: { helix: 0, sheet: 0, coil: 0 }, segments: [], distances: [] };
  }
  const raw = [];
  const radius = 3;
  for (let i = 0; i < n; i += 1) {
    let pa = 0;
    let pb = 0;
    let pt = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j += 1) {
      const values = CHOU_FASMAN[sequence[j]] || [1, 1, 1];
      pa += values[0];
      pb += values[1];
      pt += values[2];
      count += 1;
    }
    pa /= count;
    pb /= count;
    pt /= count;
    let type = 'coil';
    if (pt > Math.max(pa, pb) * 1.05) type = 'coil';
    else if (pa >= pb) type = 'helix';
    else type = 'sheet';
    raw.push(type);
  }

  const segments = [];
  for (let i = 0; i < raw.length; i += 1) {
    const previous = segments[segments.length - 1];
    if (previous && previous.type === raw[i]) {
      previous.end = i + 1;
    } else {
      segments.push({ start: i + 1, end: i + 1, type: raw[i] });
    }
  }
  for (const segment of segments) segment.length = segment.end - segment.start + 1;
  const counts = { helix: 0, sheet: 0, coil: 0 };
  for (const type of raw) counts[type] += 1;
  return {
    summary: {
      helix: percent(counts.helix, n),
      sheet: percent(counts.sheet, n),
      coil: percent(counts.coil, n)
    },
    counts,
    segments
  };
}

function scanMotifs(sequence) {
  const hits = [];
  for (const motif of MOTIFS) {
    const regex = new RegExp(motif.pattern, 'g');
    let match;
    let count = 0;
    while ((match = regex.exec(sequence)) !== null && count < 20) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      hits.push({
        id: `${motif.key}-${match.index}`,
        key: motif.key,
        name: motif.name,
        category: motif.category,
        description: motif.description,
        pattern: motif.pattern,
        start: match.index + 1,
        end: match.index + match[0].length,
        sequence: match[0]
      });
      count += 1;
    }
  }
  hits.sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
  return hits;
}

function analyzeProtein(sequence, scope, context) {
  const cleanForProperties = sequence.replace(/\*/g, '');
  const n = cleanForProperties.length;
  if (!n) return null;
  const { counts } = aminoAcidResidueCounts(cleanForProperties);
  let molecularWeight = WATER_MASS;
  for (const aa of cleanForProperties) {
    molecularWeight += AA_RESIDUE_MASS[aa] ?? 0;
  }
  const pI = isoelectricPoint(cleanForProperties);
  const chargeAt7 = netChargeAtPH(cleanForProperties, 7);
  const gravy = cleanForProperties.split('').reduce((sum, aa) => sum + (KD_HYDROPATHY[aa] ?? 0), 0) / n;
  const aromaticity = percent((counts.F || 0) + (counts.W || 0) + (counts.Y || 0), n);
  const aliphaticIndex = n > 0
    ? round(100 * ((counts.A || 0) + 2.9 * (counts.V || 0) + 3.9 * ((counts.I || 0) + (counts.L || 0))) / n, 2)
    : 0;
  const extinction = (counts.W || 0) * 5500 + (counts.Y || 0) * 1490;
  const abs01 = molecularWeight > 0 ? (extinction / molecularWeight) : 0;
  const hydropathy = computeHydropathy(cleanForProperties);
  const secondary = predictSecondaryStructure(cleanForProperties);
  const motifs = scanMotifs(cleanForProperties);
  const composition = compositionForProtein(sequence);

  return {
    scope,
    context,
    sequence,
    length: sequence.length,
    properties: [
      { key: 'molecularWeight', label: '理论分子量', display: round(molecularWeight / 1000, 2).toFixed(2), value: round(molecularWeight / 1000, 2), unit: 'kDa', hint: '平均残基质量之和，仅作估算' },
      { key: 'pI', label: '理论等电点', display: round(pI, 2).toFixed(2), value: round(pI, 2), unit: 'pI', hint: '平均 pKa 下的 Henderson–Hasselbalch 估算' },
      { key: 'chargeAt7', label: '净电荷 · pH 7', display: round(chargeAt7, 2).toFixed(2), value: round(chargeAt7, 2), unit: 'e', hint: '正电荷为 +，负电荷为 −' },
      { key: 'gravy', label: 'GRAVY', display: round(gravy, 3).toFixed(3), value: round(gravy, 3), unit: '', hint: '正值偏疏水，负值偏亲水' },
      { key: 'aromaticity', label: '芳香性', display: round(aromaticity, 2).toFixed(2), value: round(aromaticity, 2), unit: '%', hint: 'F + W + Y 占比' },
      { key: 'aliphaticIndex', label: '脂肪族指数', display: round(aliphaticIndex, 2).toFixed(2), value: round(aliphaticIndex, 2), unit: '', hint: 'A、V、I、L 的脂肪族侧链贡献' },
      { key: 'extinction', label: 'ε₂₈₀（还原型）', display: extinction.toLocaleString('en-US'), value: extinction, unit: 'M⁻¹cm⁻¹', hint: 'W/Y 贡献，未计算二硫键' },
      { key: 'abs01', label: 'A₂₈₀ · 0.1%', display: round(abs01, 3).toFixed(3), value: round(abs01, 3), unit: '', hint: '1 g/L 光程 1 cm 的近似吸光度' }
    ],
    rawProperties: {
      molecularWeight: round(molecularWeight, 1),
      pI: round(pI, 2),
      chargeAt7: round(chargeAt7, 2),
      gravy: round(gravy, 3),
      aromaticity: round(aromaticity, 2),
      aliphaticIndex: round(aliphaticIndex, 2),
      extinctionCoefficient: extinction,
      absorbance01: round(abs01, 3)
    },
    composition,
    hydropathy,
    chargeCurve: chargeCurve(cleanForProperties),
    secondary,
    motifs,
    hydrophobicRegions: hydropathy.regions
  };
}

function buildCodonUsage(sequence, type, orf) {
  if (!orf) return null;
  const strandSequence = orf.strand === '+'
    ? sequence.slice(orf.start - 1, orf.end)
    : reverseComplement(sequence.slice(orf.start - 1, orf.end), type);
  const coding = orf.complete && strandSequence.length >= 3
    ? strandSequence.slice(0, -3)
    : strandSequence;
  const codons = [];
  for (let i = 0; i + 3 <= coding.length; i += 3) {
    const codon = normalizeCodon(coding.slice(i, i + 3)).toUpperCase();
    if (/^[ACGT]{3}$/.test(codon)) codons.push(codon);
  }
  if (!codons.length) return null;
  const counts = {};
  for (const codon of codons) counts[codon] = (counts[codon] || 0) + 1;
  const total = codons.length;
  const aaTotals = {};
  for (const codon of codons) {
    const aa = GENETIC_CODE[codon];
    aaTotals[aa] = (aaTotals[aa] || 0) + 1;
  }
  const synonyms = {};
  for (const [codon, aa] of Object.entries(GENETIC_CODE)) {
    if (aa === '*') continue;
    synonyms[aa] = synonyms[aa] || [];
    synonyms[aa].push(codon);
  }
  const entries = Object.entries(GENETIC_CODE)
    .filter(([, aa]) => aa !== '*')
    .map(([codon, aa]) => {
      const count = counts[codon] || 0;
      const synonymousCount = synonyms[aa]?.length || 1;
      return {
        codon,
        aa,
        aaLabel: AA_NAMES[aa]?.three || aa,
        count,
        frequency: round((count / total) * 1000, 2),
        rscu: round((count * synonymousCount) / (aaTotals[aa] || 1), 3),
        group: AA_GROUP_BY_RESIDUE[aa]?.key || 'other'
      };
    });
  const observed = entries.filter(entry => entry.count > 0).sort((a, b) => b.frequency - a.frequency);
  const top = observed.slice(0, 20);
  const gc3 = percent(codons.filter(codon => codon[2] === 'G' || codon[2] === 'C').length, total);
  const groupedMap = new Map();
  for (const entry of entries) {
    if (!groupedMap.has(entry.aa)) groupedMap.set(entry.aa, []);
    groupedMap.get(entry.aa).push(entry);
  }
  const byAA = [...groupedMap.entries()].map(([aa, list]) => ({
    aa,
    aaLabel: AA_NAMES[aa]?.three || aa,
    aaName: AA_NAMES[aa]?.cn || aa,
    group: AA_GROUP_BY_RESIDUE[aa]?.key || 'other',
    codons: list
  }));
  return {
    basis: {
      orfId: orf.id,
      start: orf.start,
      end: orf.end,
      strand: orf.strand,
      complete: orf.complete,
      aaLength: codons.length
    },
    totalCodons: total,
    gc3,
    entries,
    top,
    byAA
  };
}

function qualityChecks({ type, composition, orfs, protein, parseNotes, sequence }) {
  const checks = [];
  if (parseNotes.length) {
    checks.push({
      key: 'input', state: 'info', label: '输入已规范化',
      detail: parseNotes.join(' ')
    });
  }
  if (type === 'protein') {
    const internalStops = (sequence.match(/\*/g) || []).length;
    if (internalStops > 0) {
      checks.push({
        key: 'stops', state: 'warn', label: `${internalStops} 个内部终止符`,
        detail: '蛋白质性质按移除终止符后的序列估算；请确认输入是否为单一完整蛋白。'
      });
    }
    const nonstandard = [...sequence].filter(aa => aa !== '*' && !AA_ORDER.includes(aa)).length;
    if (nonstandard > 0) {
      checks.push({
        key: 'nonstandard', state: 'warn', label: `${nonstandard} 个非标准/模糊残基`,
        detail: '部分计算会忽略这些残基；解读时请以实验信息为准。'
      });
    }
    if (!internalStops && !nonstandard) {
      checks.push({ key: 'residues', state: 'pass', label: '氨基酸字母表有效', detail: '未发现内部终止符或非标准残基。' });
    }
    const pI = protein?.rawProperties?.pI;
    if (Number.isFinite(pI)) {
      checks.push({
        key: 'pi', state: 'info',
        label: pI < 6.5 ? '偏酸性理论蛋白' : pI > 7.5 ? '偏碱性理论蛋白' : '接近中性的理论 pI',
        detail: `理论等电点为 ${pI.toFixed(2)}；实际电荷状态会受缓冲液和修饰影响。`
      });
    }
  } else {
    const ambiguous = composition.totals.ambiguous;
    checks.push(ambiguous > 0
      ? {
        key: 'ambiguous', state: 'warn', label: `${ambiguous.toLocaleString('en-US')} 个模糊碱基`,
        detail: 'GC 含量和组成统计仅使用 A/C/G/T(U)；ORF 和酶切位点可能受模糊碱基影响。'
      }
      : {
        key: 'ambiguous', state: 'pass', label: '无模糊碱基',
        detail: '所有碱基均属于标准核酸字母表。'
      });
    const gc = composition.gc.percent;
    checks.push({
      key: 'gc', state: 'info',
      label: gc < 40 ? '低 GC 组成' : gc > 60 ? '高 GC 组成' : '中等 GC 组成',
      detail: `GC 含量为 ${gc.toFixed(1)}%，仅描述组成，不代表物种或功能分类。`
    });
    if (orfs.total === 0) {
      checks.push({
        key: 'orf', state: 'warn', label: '未发现完整 ORF',
        detail: `在标准遗传密码、最小 ${orfs.minAa} aa、${orfs.startMode === 'extended' ? 'ATG/GTG/TTG' : 'ATG'} 起始条件下未找到 ORF。短序列或非编码序列可能出现此结果。`
      });
    } else {
      checks.push({
        key: 'orf', state: 'pass', label: `${orfs.complete} 个完整 ORF`,
        detail: `最小长度 ${orfs.minAa} aa；ORF 仅为计算候选，不等于已注释基因。`
      });
    }
  }
  checks.push({
    key: 'prediction', state: 'info', label: '计算性预测',
    detail: '等电点、二级结构、疏水区与功能基序均为序列启发式推断，不能替代实验验证。'
  });
  return checks;
}

function buildSummary({ type, moleculeLength, unit, composition, orfs, restriction, protein, metadata, minAa }) {
  const badges = [];
  const stats = [];
  const insights = [];
  let headline = '';
  let subtitle = '';

  if (type === 'protein') {
    const length = moleculeLength;
    const pI = protein?.rawProperties?.pI ?? null;
    const gravy = protein?.rawProperties?.gravy ?? null;
    headline = '从序列读出蛋白质的电荷、疏水性与潜在基序。';
    subtitle = `${length.toLocaleString('en-US')} 个氨基酸 · ${protein?.motifs?.length || 0} 个模式命中 · ${protein?.hydrophobicRegions?.length || 0} 个疏水候选区`;
    stats.push(
      { key: 'length', label: '序列长度', value: length.toLocaleString('en-US'), unit: 'aa', hint: '单字母氨基酸序列', visual: 'none' },
      { key: 'mw', label: '理论分子量', value: (protein?.rawProperties?.molecularWeight / 1000 || 0).toFixed(2), unit: 'kDa', hint: '平均残基质量估算', visual: 'none' },
      { key: 'pi', label: '理论等电点', value: Number.isFinite(pI) ? pI.toFixed(2) : '—', unit: 'pI', hint: 'Henderson–Hasselbalch 估算', visual: 'charge', charge: protein?.rawProperties?.chargeAt7 ?? 0 },
      { key: 'gravy', label: '平均疏水性', value: Number.isFinite(gravy) ? gravy.toFixed(3) : '—', unit: 'GRAVY', hint: 'Kyte–Doolittle 平均值', visual: 'meter', meter: clamp(((gravy + 2) / 4) * 100, 0, 100) }
    );
    if (Number.isFinite(pI)) {
      badges.push({
        label: pI < 6.5 ? '偏酸性 pI' : pI > 7.5 ? '偏碱性 pI' : '近中性 pI',
        tone: 'neutral'
      });
    }
    if (Number.isFinite(gravy)) {
      badges.push({ label: gravy > 0 ? '整体偏疏水' : '整体偏亲水', tone: 'neutral' });
    }
    if (protein?.motifs?.length) {
      badges.push({ label: `${protein.motifs.length} 个基序命中`, tone: 'info' });
    }
    if (protein?.hydrophobicRegions?.length) {
      badges.push({ label: `${protein.hydrophobicRegions.length} 个疏水候选区`, tone: 'warning' });
    }
    if (Number.isFinite(pI)) insights.push(`理论等电点为 ${pI.toFixed(2)}，pH 7 时净电荷约为 ${protein.rawProperties.chargeAt7.toFixed(2)} e。`);
    if (Number.isFinite(gravy)) insights.push(`平均疏水性 GRAVY 为 ${gravy.toFixed(3)}，整体呈${gravy > 0 ? '疏水' : '亲水'}倾向。`);
    if (protein?.motifs?.length) {
      const topMotifs = [...new Set(protein.motifs.map(hit => hit.name))].slice(0, 3);
      insights.push(`扫描到 ${protein.motifs.length} 个基序模式，主要包括${topMotifs.join('、')}。模式命中不等同于功能验证。`);
    } else {
      insights.push('未命中当前内置的线性功能基序模式；这不表示蛋白质不具备相应功能。');
    }
  } else {
    const gc = composition.gc.percent;
    const longest = orfs.longest;
    headline = '从组成到编码结构，把核酸序列拆成可读的线索。';
    subtitle = `${moleculeLength.toLocaleString('en-US')} ${unit === 'bp' ? 'bp' : 'nt'} · GC ${gc.toFixed(1)}% · ${orfs.complete} 个完整 ORF`;
    stats.push(
      { key: 'length', label: type === 'rna' ? '序列长度' : '序列长度', value: moleculeLength.toLocaleString('en-US'), unit: type === 'rna' ? 'nt' : 'bp', hint: orfs?.circular ? '环状拓扑 · 已跨原点扫描' : 'FASTA / GenBank 记录', visual: 'none' },
      { key: 'gc', label: 'GC 含量', value: gc.toFixed(1), unit: '%', hint: `${composition.gc.count.toLocaleString('en-US')} 个 G/C 碱基`, visual: 'meter', meter: gc },
      { key: 'orfs', label: '完整 ORF', value: orfs.complete.toLocaleString('en-US'), unit: '个', hint: `最小 ${minAa} aa · ${orfs.startMode === 'extended' ? 'ATG/GTG/TTG' : 'ATG'} 起始`, visual: 'none' },
      { key: 'longest', label: longest ? (longest.complete ? '最长完整 ORF' : '最长开放 ORF') : '最长 ORF', value: longest ? longest.aaLength.toLocaleString('en-US') : '—', unit: 'aa', hint: longest ? `${longest.start.toLocaleString('en-US')}–${longest.end.toLocaleString('en-US')} · ${longest.strand} 链` : '未找到候选', visual: 'none' }
    );
    badges.push({ label: gc < 40 ? '低 GC' : gc > 60 ? '高 GC' : '中等 GC', tone: 'neutral' });
    badges.push({ label: `${orfs.complete} 个完整 ORF`, tone: orfs.complete ? 'good' : 'warning' });
    if (restriction?.totalSites) {
      badges.push({ label: `${restriction.totalSites} 个常见酶切位点`, tone: 'neutral' });
    }
    if (composition.totals.ambiguous) {
      badges.push({ label: `${composition.totals.ambiguous} 个模糊碱基`, tone: 'warning' });
    }
    insights.push(`GC 含量为 ${gc.toFixed(2)}%，${type === 'rna' ? 'A/U' : 'A/T'} 含量为 ${composition.at.percent.toFixed(2)}%。组成偏向只描述序列本身。`);
    if (longest) {
      insights.push(`最长${longest.complete ? '完整' : '开放'} ORF 位于 ${longest.strand} 链 ${longest.start.toLocaleString('en-US')}–${longest.end.toLocaleString('en-US')}，编码 ${longest.aaLength.toLocaleString('en-US')} aa。`);
    } else {
      insights.push('在默认起始/终止密码子与最小长度条件下，未找到可报告的 ORF。');
    }
    if (restriction && restriction.enzymesWithSites) {
      insights.push(`在 ${restriction.enzymesScreened} 种常见限制性内切酶中，有 ${restriction.enzymesWithSites} 种出现识别位点，共 ${restriction.totalSites} 处；未考虑甲基化状态。`);
    }
  }

  return { headline, subtitle, badges, stats, insights };
}

function buildMethods({ type, orfs, protein }) {
  const nucleotide = type !== 'protein';
  const methods = [
    '输入解析：支持纯序列或 FASTA（分析第一条记录）；去除空白和行号，统一转为大写。核酸序列按 IUPAC 字母表校验，蛋白质按 20 种标准残基及常见模糊字母校验。',
    '组成统计：核酸 GC 含量以 A/C/G/T（RNA 为 U）为分母，模糊碱基不纳入 GC 百分比；蛋白质组成按标准单字母代码计数。'
  ];
  if (nucleotide) {
    methods.push(`ORF 扫描：标准遗传密码，起始密码子 ${orfs.startMode === 'extended' ? 'ATG/GTG/TTG' : 'ATG'}，终止密码子 TAA/TAG/TGA，双链三读框；最小候选长度为 ${orfs.minAa} aa。同一终止密码子只保留最长的起始候选。`);
    if (type === 'dna') {
      methods.push(orfs.circular
        ? '限制性酶切：内置 19 种常见识别序列，在双链上扫描识别位点，并在末端拼接前导片段以捕获跨越原点的位点。结果不考虑甲基化、酶活性条件或星号活性。'
        : '限制性酶切：内置 19 种常见识别序列，在双链上扫描识别位点。结果不考虑甲基化、酶活性条件或环状序列跨原点位点。');
    }
    methods.push('翻译与密码子：六个正负链读框均按标准遗传密码翻译；密码子使用与 GC3 基于最长 ORF，RSCU 按同义密码子家族归一化。');
    if (orfs.circular) {
      methods.push('环状拓扑：在序列末端拼接一份副本后扫描，只保留起点位于原序列内的候选，越过原点的终点折回并标记为“跨原点”。组成统计、GC 曲线与六框翻译仍按线性顺序计算。');
    }
  }
  if (protein) {
    const scopeNotice = protein.scope === 'longest_orf'
      ? '以下蛋白性质基于最长 ORF 的翻译产物。'
      : '以下蛋白性质基于输入蛋白质序列。';
    methods.push(`${scopeNotice}分子量按平均残基质量估算；pI 与 pH 电荷曲线采用平均 pKa 的 Henderson–Hasselbalch 近似；GRAVY 使用 Kyte–Doolittle 标度。`);
    methods.push('二级结构倾向：使用 Chou–Fasman 残基倾向在 7 残基窗口内取平滑最大倾向，分为 α-螺旋、β-折叠和转角/无规卷曲。该结果仅用于探索，不等于实验结构。');
    methods.push('疏水候选区：Kyte–Doolittle 9 残基窗口平均值 ≥ 1.6 且连续至少 12 aa 的区间；这不是专用跨膜预测器，也不能单独用于拓扑判定。');
    methods.push('功能基序：基于内置线性正则模式的命中。模式扫描不解释三维构象、翻译后修饰或物种特异性，需结合数据库和实验验证。');
  }
  methods.push('数据来源：NCBI 记录通过 E-utilities efetch 获取，并保留登录号、版本、来源和获取时间。所有计算在本机或部署服务器完成，不调用第三方分析 API。');
  return methods;
}

function analysisWarnings({ type, composition, orfs, protein, parseNotes }) {
  const warnings = [...parseNotes];
  if (type !== 'protein') {
    if (composition.totals.ambiguous > 0) warnings.push('序列包含模糊碱基；依赖精确碱基的结果（如酶切位点、GC 窗口）可能不完整。');
    if (orfs.total === 0) warnings.push('未找到符合条件的 ORF，蛋白质层面的推算性质因此不可用。');
    if (orfs.total > 0 && !orfs.top.some(orf => orf.complete)) warnings.push('仅找到开放（无终止密码子）的 ORF，翻译结果可能是不完整的片段。');
  } else {
    if (protein?.sequence.includes('*')) warnings.push('蛋白质序列包含内部终止符；性质计算移除了终止符，但输入可能不是单一完整蛋白。');
  }
  if (type !== 'protein' && orfs.total > orfs.top.length) {
    warnings.push(`共找到 ${orfs.total.toLocaleString('en-US')} 个候选 ORF，结果中按长度展示前 ${orfs.top.length} 个。`);
  }
  return [...new Set(warnings)];
}

/**
 * Main analysis entry point.
 * @param {object} payload
 * @param {string} payload.sequence Normalised, uppercase sequence.
 * @param {'dna'|'rna'|'protein'} payload.type
 * @param {object} payload.metadata
 * @param {object} payload.source
 * @param {string[]} payload.notes
 * @param {number} payload.minOrfAa
 */
function analyzeSequence({ sequence, type, metadata = {}, source = {}, notes = [], minOrfAa = 30, startMode = 'atg', topology }) {
  const minAa = clamp(Number.parseInt(minOrfAa, 10) || 30, 10, 500);
  const normalizedStartMode = startMode === 'extended' ? 'extended' : 'atg';
  const isNucleotide = type === 'dna' || type === 'rna';
  const requestedTopology = topology === 'circular' || topology === 'linear'
    ? topology
    : (metadata.topology === 'circular' ? 'circular' : 'linear');
  const isCircular = isNucleotide && requestedTopology === 'circular';
  const resolvedMetadata = { ...metadata, topology: requestedTopology };
  let composition;
  let orfs = null;
  let restriction = null;
  let windows = [];
  let molecularWeight = null;
  let frames = null;
  let codonUsage = null;
  let protein = null;

  if (isNucleotide) {
    composition = compositionForNucleotide(sequence, type);
    orfs = findOrfs(sequence, type, minAa, 120, normalizedStartMode, isCircular);
    windows = computeGcWindows(sequence, type);
    molecularWeight = nucleotideMolecularWeight(sequence, type);
    frames = sixFrameTranslation(sequence, type);
    codonUsage = buildCodonUsage(sequence, type, orfs.longest);
    if (type === 'dna') restriction = findRestrictionSites(sequence, isCircular);
    if (orfs.longest) {
      protein = analyzeProtein(orfs.longest.protein, 'longest_orf', {
        orfId: orfs.longest.id,
        start: orfs.longest.start,
        end: orfs.longest.end,
        strand: orfs.longest.strand,
        complete: orfs.longest.complete,
        aaLength: orfs.longest.aaLength
      });
    }
  } else {
    composition = compositionForProtein(sequence);
    protein = analyzeProtein(sequence, 'input', null);
  }

  const moleculeLength = sequence.length;
  const unit = type === 'protein' ? 'aa' : type === 'rna' ? 'nt' : 'bp';
  const summary = buildSummary({
    type,
    moleculeLength,
    unit,
    composition,
    orfs,
    restriction,
    protein,
    metadata: resolvedMetadata,
    minAa
  });
  const quality = qualityChecks({ type, composition, orfs, protein, parseNotes: notes, sequence });
  const warnings = analysisWarnings({ type, composition, orfs, protein, parseNotes: notes });
  const methods = buildMethods({ type, orfs: orfs || { minAa }, protein });

  return {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    sequence,
    molecule: {
      type,
      label: type === 'dna' ? 'DNA' : type === 'rna' ? 'RNA' : '蛋白质',
      length: moleculeLength,
      unit,
      topology: requestedTopology,
      isCircular,
      recordType: resolvedMetadata.moleculeType || (type === 'protein' ? 'protein' : type.toUpperCase()),
      isNucleotide,
      analyzedAsLinear: !isCircular
    },
    metadata: resolvedMetadata,
    source,
    composition,
    orfs,
    restriction,
    windows,
    molecularWeight,
    translation: frames ? { frames } : null,
    codonUsage,
    protein,
    summary,
    quality,
    warnings,
    methods,
    limits: {
      minOrfAa: minAa,
      startMode: normalizedStartMode,
      maxNucleotide: 200000,
      maxProtein: 100000,
      orfsReturned: orfs ? orfs.top.length : 0
    }
  };
}

module.exports = {
  ValidationError,
  parseSequenceInput,
  detectSequenceType,
  analyzeSequence,
  reverseComplement,
  translateSequence,
  toRnaDisplay,
  netChargeAtPH,
  isoelectricPoint
};
