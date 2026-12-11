'use strict';

// Standard genetic code (DNA alphabet; U is normalised to T before lookup).
const GENETIC_CODE = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G'
};

const STOP_CODONS = new Set(['TAA', 'TAG', 'TGA']);
const START_CODONS = new Set(['ATG', 'GTG', 'TTG']);

const AA_ORDER = ['A', 'R', 'N', 'D', 'C', 'Q', 'E', 'G', 'H', 'I', 'L', 'K', 'M', 'F', 'P', 'S', 'T', 'W', 'Y', 'V'];
const AA_ALPHABET = new Set([...AA_ORDER, 'B', 'J', 'O', 'U', 'X', 'Z']);

const AA_NAMES = {
  A: { three: 'Ala', cn: '丙氨酸' }, R: { three: 'Arg', cn: '精氨酸' },
  N: { three: 'Asn', cn: '天冬酰胺' }, D: { three: 'Asp', cn: '天冬氨酸' },
  C: { three: 'Cys', cn: '半胱氨酸' }, Q: { three: 'Gln', cn: '谷氨酰胺' },
  E: { three: 'Glu', cn: '谷氨酸' }, G: { three: 'Gly', cn: '甘氨酸' },
  H: { three: 'His', cn: '组氨酸' }, I: { three: 'Ile', cn: '异亮氨酸' },
  L: { three: 'Leu', cn: '亮氨酸' }, K: { three: 'Lys', cn: '赖氨酸' },
  M: { three: 'Met', cn: '甲硫氨酸' }, F: { three: 'Phe', cn: '苯丙氨酸' },
  P: { three: 'Pro', cn: '脯氨酸' }, S: { three: 'Ser', cn: '丝氨酸' },
  T: { three: 'Thr', cn: '苏氨酸' }, W: { three: 'Trp', cn: '色氨酸' },
  Y: { three: 'Tyr', cn: '酪氨酸' }, V: { three: 'Val', cn: '缬氨酸' },
  B: { three: 'Asx', cn: '天冬酰胺/天冬氨酸' }, Z: { three: 'Glx', cn: '谷氨酰胺/谷氨酸' },
  J: { three: 'Xle', cn: '亮氨酸/异亮氨酸' }, X: { three: 'Xaa', cn: '未知氨基酸' },
  U: { three: 'Sec', cn: '硒代半胱氨酸' }, O: { three: 'Pyl', cn: '吡咯赖氨酸' }
};

// Average residue masses (Da) used for an explicitly approximate molecular weight.
const AA_RESIDUE_MASS = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388,
  Q: 128.1307, E: 129.1155, G: 57.0519, H: 137.1411, I: 113.1594,
  L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167,
  S: 87.0782, T: 101.1051, W: 186.2132, Y: 163.1760, V: 99.1326,
  B: 114.5962, Z: 128.6231, J: 113.1594, X: 110.0, U: 150.0388, O: 237.2982
};
const WATER_MASS = 18.0153;
const DNA_RESIDUE_MASS = { A: 313.21, C: 289.18, G: 329.21, T: 304.20 };

const AA_GROUPS = [
  { key: 'nonpolar', name: '疏水 / 非极性', short: '疏水', color: 's1', members: ['A', 'V', 'I', 'L', 'M', 'F', 'W', 'P', 'G'] },
  { key: 'polar', name: '极性不带电', short: '极性', color: 's2', members: ['S', 'T', 'C', 'Y', 'N', 'Q'] },
  { key: 'acidic', name: '酸性', short: '酸性', color: 's3', members: ['D', 'E'] },
  { key: 'basic', name: '碱性', short: '碱性', color: 's4', members: ['K', 'R', 'H'] }
];
const AA_GROUP_BY_RESIDUE = Object.fromEntries(
  AA_GROUPS.flatMap(group => group.members.map(aa => [aa, group]))
);

const NT_COMPLEMENT_DNA = {
  A: 'T', T: 'A', U: 'A', C: 'G', G: 'C',
  R: 'Y', Y: 'R', K: 'M', M: 'K', S: 'S', W: 'W',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N'
};
const NT_COMPLEMENT_RNA = { ...NT_COMPLEMENT_DNA, A: 'U', T: 'A', U: 'A' };
const NT_ALPHABET = new Set(Object.keys(NT_COMPLEMENT_DNA));
const NT_CANONICAL = new Set(['A', 'C', 'G', 'T', 'U']);
const DNA_VALID = new Set(['A', 'C', 'G', 'T']);
const RNA_VALID = new Set(['A', 'C', 'G', 'U']);

// Kyte-Doolittle hydropathy scale.
const KD_HYDROPATHY = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5,
  Q: -3.5, E: -3.5, G: -0.4, H: -3.2, I: 4.5,
  L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6,
  S: -0.8, T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
  B: -2.9, Z: -2.0, J: 3.5, X: 0, U: 2.5, O: -1.5
};

// Chou-Fasman propensities (Pa, Pb, Pturn), used only as a transparent heuristic.
const CHOU_FASMAN = {
  A: [1.42, 0.83, 0.66], R: [0.98, 0.93, 0.95], N: [0.67, 0.89, 1.56],
  D: [1.01, 0.54, 1.46], C: [0.70, 1.19, 0.43], Q: [1.11, 1.10, 0.98],
  E: [1.51, 0.37, 0.74], G: [0.57, 0.75, 1.56], H: [1.00, 0.87, 0.95],
  I: [1.08, 1.60, 0.47], L: [1.21, 1.30, 0.59], K: [1.16, 0.74, 1.01],
  M: [1.45, 1.05, 0.60], F: [1.13, 1.38, 0.60], P: [0.57, 0.55, 1.52],
  S: [0.77, 0.75, 1.43], T: [0.83, 1.19, 0.96], W: [1.08, 1.37, 0.96],
  Y: [0.69, 1.47, 1.14], V: [1.06, 1.70, 0.50]
};

// Average pKa values commonly used for a first-pass isoelectric point estimate.
const PKA = {
  nTerm: 9.69, cTerm: 2.34,
  D: 3.65, E: 4.25, C: 8.18, Y: 10.07, H: 6.00, K: 10.50, R: 12.40
};

const RESTRICTION_ENZYMES = [
  { name: 'EcoRI', site: 'GAATTC', cut: 'G^AATTC', note: '5′ 突出' },
  { name: 'BamHI', site: 'GGATCC', cut: 'G^GATCC', note: '5′ 突出' },
  { name: 'HindIII', site: 'AAGCTT', cut: 'A^AGCTT', note: '5′ 突出' },
  { name: 'XhoI', site: 'CTCGAG', cut: 'C^TCGAG', note: '5′ 突出' },
  { name: 'SalI', site: 'GTCGAC', cut: 'G^TCGAC', note: '5′ 突出' },
  { name: 'PstI', site: 'CTGCAG', cut: 'CTGCA^G', note: '3′ 突出' },
  { name: 'KpnI', site: 'GGTACC', cut: 'GGTAC^C', note: '3′ 突出' },
  { name: 'SacI', site: 'GAGCTC', cut: 'GAGCT^C', note: '3′ 突出' },
  { name: 'XbaI', site: 'TCTAGA', cut: 'T^CTAGA', note: '5′ 突出' },
  { name: 'NotI', site: 'GCGGCCGC', cut: 'GC^GGCCGC', note: '5′ 突出' },
  { name: 'NdeI', site: 'CATATG', cut: 'CA^TATG', note: '5′ 突出' },
  { name: 'NcoI', site: 'CCATGG', cut: 'C^CATGG', note: '5′ 突出' },
  { name: 'SmaI', site: 'CCCGGG', cut: 'CCC^GGG', note: '平末端' },
  { name: 'BglII', site: 'AGATCT', cut: 'A^GATCT', note: '5′ 突出' },
  { name: 'BsaI', site: 'GGTCTC', cut: 'GGTCTCN^NNNN', note: 'Type IIS' },
  { name: 'BsmBI', site: 'CGTCTC', cut: 'CGTCTCN^NNNN', note: 'Type IIS' },
  { name: 'AluI', site: 'AGCT', cut: 'AG^CT', note: '平末端' },
  { name: 'HaeIII', site: 'GGCC', cut: 'GG^CC', note: '平末端' },
  { name: 'MboI', site: 'GATC', cut: '^GATC', note: '5′ 突出' }
];

const MOTIFS = [
  {
    key: 'n-glyc', name: 'N-糖基化位点', category: '翻译后修饰',
    pattern: 'N[^P][ST][^P]', description: 'N-X-S/T（X≠P）序列模式，常见于 N-连接糖基化位点；仅基于序列模式预测。'
  },
  {
    key: 'ck2', name: '酪蛋白激酶 II 位点', category: '磷酸化',
    pattern: '[ST].{2}[DE]', description: 'S/T-X-X-D/E 酸性激酶底物模式。'
  },
  {
    key: 'pkc', name: '蛋白激酶 C 位点', category: '磷酸化',
    pattern: '[ST][^P][RK]', description: 'S/T-X-R/K 碱性激酶底物模式。'
  },
  {
    key: 'rgd', name: 'RGD 细胞黏附基序', category: '相互作用',
    pattern: 'RGD', description: '整合素识别的经典三肽模式。'
  },
  {
    key: 'kdel', name: '内质网滞留信号', category: '定位信号',
    pattern: '(KDEL|HDEL)$', description: 'C 端 KDEL/HDEL，常见的内质网滞留信号。'
  },
  {
    key: 'nls', name: '碱性核定位簇', category: '定位信号',
    pattern: '[KR]{4,6}', description: '连续 4–6 个碱性残基；仅是经典 NLS 的粗略模式，不能替代实验定位。'
  },
  {
    key: 'myristoyl', name: 'N-肉豆蔻酰化模式', category: '翻译后修饰',
    pattern: '^G[^EDRKHPFYW].{2}[STAGCN][^P]', description: 'N 端 Gly 起始的近似肉豆蔻酰化模式。'
  }
];

module.exports = {
  GENETIC_CODE,
  STOP_CODONS,
  START_CODONS,
  AA_ORDER,
  AA_ALPHABET,
  AA_NAMES,
  AA_RESIDUE_MASS,
  WATER_MASS,
  DNA_RESIDUE_MASS,
  AA_GROUPS,
  AA_GROUP_BY_RESIDUE,
  NT_COMPLEMENT_DNA,
  NT_COMPLEMENT_RNA,
  NT_ALPHABET,
  NT_CANONICAL,
  DNA_VALID,
  RNA_VALID,
  KD_HYDROPATHY,
  CHOU_FASMAN,
  PKA,
  RESTRICTION_ENZYMES,
  MOTIFS
};
