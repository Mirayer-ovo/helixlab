'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

class NcbiError extends Error {
  constructor(message, status = 502, code = 'NCBI_ERROR') {
    super(message);
    this.name = 'NcbiError';
    this.status = status;
    this.code = code;
  }
}

function validateAccession(accession) {
  const value = String(accession || '').trim();
  if (!value) throw new NcbiError('请输入 NCBI 登录号。', 400, 'INVALID_ACCESSION');
  if (!/^[A-Za-z0-9_.]{2,50}$/.test(value) || !/\d/.test(value)) {
    throw new NcbiError('登录号格式不正确。示例：NM_000546.6、NC_001422.1、NP_000537.3、P69905。', 400, 'INVALID_ACCESSION');
  }
  return value.toUpperCase();
}

function guessDatabase(accession) {
  const value = accession.toUpperCase();
  if (/^(NP|XP|YP|WP|AP)_/.test(value)) return 'protein';
  // Common UniProt-style identifiers are also served by NCBI Protein.
  if (/^[OPQ][0-9][A-Z0-9]{3}[0-9](?:\.\d+)?$/.test(value)) return 'protein';
  if (/^[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2}(?:\.\d+)?$/.test(value)) return 'protein';
  return 'nuccore';
}

function extractBlock(lines, startIndex, stopPattern) {
  const result = [];
  for (let i = startIndex; i < lines.length; i += 1) {
    if (stopPattern.test(lines[i])) break;
    result.push(lines[i]);
  }
  return result;
}

function joinWrappedField(lines, prefixRegex) {
  return lines
    .map(line => line.replace(prefixRegex, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseReferences(lines) {
  const references = [];
  let current = null;
  let mode = null;
  for (const line of lines) {
    if (/^REFERENCE\s+/.test(line)) {
      if (current && (current.title || current.authors || current.pubmed)) references.push(current);
      current = { authors: '', title: '', journal: '', pubmed: '' };
      mode = null;
      continue;
    }
    if (!current) continue;
    if (/^  AUTHORS\s+/.test(line)) {
      current.authors = line.replace(/^  AUTHORS\s+/, '').trim();
      mode = 'authors';
    } else if (/^  TITLE\s+/.test(line)) {
      current.title = line.replace(/^  TITLE\s+/, '').trim();
      mode = 'title';
    } else if (/^  JOURNAL\s+/.test(line)) {
      current.journal = line.replace(/^  JOURNAL\s+/, '').trim();
      mode = 'journal';
    } else if (/^   PUBMED\s+/.test(line)) {
      current.pubmed = (line.replace(/^   PUBMED\s+/, '').match(/\d{3,9}/) || [''])[0];
      mode = null;
    } else if (/^\s{12,}\S/.test(line) && mode) {
      current[mode] = `${current[mode]} ${line.trim()}`.replace(/\s+/g, ' ').trim();
    } else if (/^\S/.test(line)) {
      break;
    }
  }
  if (current && (current.title || current.authors || current.pubmed)) references.push(current);
  return references.slice(0, 4).map(ref => ({
    authors: ref.authors.replace(/\s+/g, ' ').trim(),
    title: ref.title.replace(/\s+/g, ' ').trim(),
    journal: ref.journal.replace(/\s+/g, ' ').trim(),
    pubmed: ref.pubmed.trim()
  })).filter(ref => ref.title || ref.authors);
}

function parseGenBank(text, database) {
  if (!text || typeof text !== 'string') {
    throw new NcbiError('NCBI 返回了空记录。', 404, 'EMPTY_RECORD');
  }
  if (/^\s*(error|<html|<!doctype)/i.test(text)) {
    throw new NcbiError('NCBI 未返回可解析的 GenBank 记录，请检查登录号和数据库类型。', 404, 'BAD_RECORD');
  }
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const locusLine = lines.find(line => /^LOCUS\s+/.test(line));
  if (!locusLine) {
    throw new NcbiError('NCBI 返回内容中没有 LOCUS 记录。', 502, 'BAD_GENBANK');
  }

  const locusMatch = locusLine.match(/^LOCUS\s+(\S+)\s+([\d,]+)\s+(bp|aa)\s+(.*)$/i);
  const locusName = locusMatch ? locusMatch[1] : '';
  const locusLength = locusMatch ? Number(locusMatch[2].replace(/,/g, '')) : null;
  const locusUnit = locusMatch ? locusMatch[3].toLowerCase() : null;
  const locusTail = locusMatch ? locusMatch[4] : '';
  const topologyMatch = locusTail.match(/\b(linear|circular)\b/i);
  const topology = topologyMatch ? topologyMatch[1].toLowerCase() : 'unknown';
  let moleculeType = '';
  if (database === 'protein' || locusUnit === 'aa') {
    moleculeType = 'protein';
  } else {
    const typeMatch = locusTail.match(/\bbp\s+(\S+)/i);
    if (typeMatch) moleculeType = typeMatch[1];
    else {
      const molTypeMatch = normalized.match(/\/mol_type="([^"]+)"/i);
      moleculeType = molTypeMatch ? molTypeMatch[1] : 'DNA';
    }
  }

  const accessionLine = lines.find(line => /^ACCESSION\s+/.test(line)) || '';
  const versionLine = lines.find(line => /^VERSION\s+/.test(line)) || '';
  const accession = accessionLine.replace(/^ACCESSION\s+/, '').trim().split(/\s+/)[0] || locusName;
  const version = versionLine.replace(/^VERSION\s+/, '').trim().split(/\s+/)[0] || accession;

  const definitionStart = lines.findIndex(line => /^DEFINITION\s+/.test(line));
  let definition = '';
  if (definitionStart >= 0) {
    const defLines = [lines[definitionStart]];
    for (let i = definitionStart + 1; i < lines.length; i += 1) {
      if (/^\S/.test(lines[i])) break;
      defLines.push(lines[i]);
    }
    definition = joinWrappedField(defLines, /^DEFINITION\s*/);
  }

  const sourceLine = lines.find(line => /^SOURCE\s+/.test(line)) || '';
  const sourceName = sourceLine.replace(/^SOURCE\s+/, '').replace(/\s+/g, ' ').trim();
  const organismLine = lines.find(line => /^\s+ORGANISM\s+/.test(line)) || '';
  const organism = organismLine.replace(/^\s+ORGANISM\s+/, '').trim();
  const taxonomyIndex = lines.findIndex(line => /^\s+ORGANISM\s+/.test(line));
  let taxonomy = '';
  if (taxonomyIndex >= 0) {
    const parts = [];
    for (let i = taxonomyIndex + 1; i < lines.length; i += 1) {
      if (!/^\s{12}\S/.test(lines[i])) break;
      parts.push(lines[i].trim());
    }
    taxonomy = parts.join(' ').replace(/\.$/, '');
  }

  const featureStart = lines.findIndex(line => /^FEATURES\s+/.test(line));
  const originStart = lines.findIndex(line => /^ORIGIN\s*/.test(line));
  const references = parseReferences(
    lines.slice(Math.max(0, lines.findIndex(line => /^REFERENCE\s+/.test(line))), featureStart > 0 ? featureStart : lines.length)
  );

  const molTypeFeature = normalized.match(/\/mol_type="([^"]+)"/i)?.[1] || moleculeType;
  const taxonMatch = normalized.match(/\/db_xref="taxon:(\d+)"/i);
  const chromosomeMatch = normalized.match(/\/chromosome="([^"]+)"/i);
  const isolateMatch = normalized.match(/\/isolate="([^"]+)"/i);
  const strainMatch = normalized.match(/\/strain="([^"]+)"/i);

  let sequence = '';
  if (originStart >= 0) {
    for (let i = originStart + 1; i < lines.length; i += 1) {
      if (/^\/\//.test(lines[i])) break;
      sequence += lines[i].replace(/[^A-Za-z]/g, '');
    }
  }
  sequence = sequence.toUpperCase();
  if (!sequence) {
    throw new NcbiError('GenBank 记录中没有提取到序列。', 404, 'NO_SEQUENCE');
  }
  if (locusLength && sequence.length !== locusLength) {
    // Do not fail a valid record over a length annotation; the sequence itself is authoritative.
  }

  const isProtein = database === 'protein' || locusUnit === 'aa' || moleculeType.toLowerCase() === 'protein';
  let sequenceType = isProtein ? 'protein' : 'dna';
  if (!isProtein && sequence.includes('U') && !sequence.includes('T')) sequenceType = 'rna';
  const unit = isProtein ? 'aa' : (moleculeType && /rna/i.test(moleculeType) ? 'nt' : 'bp');
  const url = database === 'protein'
    ? `https://www.ncbi.nlm.nih.gov/protein/${version}`
    : `https://www.ncbi.nlm.nih.gov/nuccore/${version}`;

  return {
    sequence,
    type: sequenceType,
    header: `>${version} ${definition}`.trim(),
    metadata: {
      name: locusName || version,
      accession,
      version,
      title: definition || locusName || version,
      definition,
      organism: organism || sourceName,
      source: sourceName,
      taxonomy,
      moleculeType: molTypeFeature || moleculeType,
      topology,
      database: database === 'protein' ? 'NCBI Protein' : 'NCBI Nucleotide',
      databaseKey: database,
      taxonId: taxonMatch ? taxonMatch[1] : null,
      chromosome: chromosomeMatch ? chromosomeMatch[1] : null,
      isolate: isolateMatch ? isolateMatch[1] : null,
      strain: strainMatch ? strainMatch[1] : null,
      references,
      recordLength: sequence.length,
      unit
    },
    source: {
      mode: 'accession',
      accession: version,
      database: database === 'protein' ? 'NCBI Protein' : 'NCBI Nucleotide',
      url,
      fetchedAt: new Date().toISOString(),
      note: '通过 NCBI E-utilities / efetch 获取'
    }
  };
}

async function requestEfetch(accession, database, { email = '', timeoutMs = 20000 } = {}) {
  const params = new URLSearchParams({
    db: database,
    id: accession,
    rettype: 'gb',
    retmode: 'text',
    tool: 'HelixLab'
  });
  if (email) params.set('email', email);
  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?${params.toString()}`;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'HelixLab/1.0 (local bioinformatics analysis)',
          Accept: 'text/plain'
        }
      });
      clearTimeout(timeout);
      if (response.status === 429 || response.status >= 500) {
        lastError = new NcbiError(`NCBI 暂时不可用（HTTP ${response.status}）。`, 502, 'NCBI_UNAVAILABLE');
        await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
        continue;
      }
      if (!response.ok) {
        const notFound = response.status === 400 || response.status === 404;
        throw new NcbiError(
          notFound ? `没有找到登录号 ${accession} 对应的 NCBI 记录。` : `NCBI 请求失败（HTTP ${response.status}）。`,
          notFound ? 404 : 502,
          notFound ? 'ACCESSION_NOT_FOUND' : 'NCBI_REQUEST_FAILED'
        );
      }
      const text = await response.text();
      return parseGenBank(text, database);
    } catch (error) {
      if (error instanceof NcbiError && error.code === 'BAD_GENBANK') {
        lastError = error;
        break;
      }
      if (error.name === 'AbortError') {
        lastError = new NcbiError('NCBI 请求超时。请检查网络后重试，或直接粘贴序列。', 504, 'NCBI_TIMEOUT');
      } else if (error instanceof NcbiError) {
        lastError = error;
      } else {
        lastError = new NcbiError('无法连接 NCBI。请检查网络或代理设置，也可以直接粘贴序列。', 502, 'NCBI_NETWORK');
      }
      if (attempt === 0 && !(error instanceof NcbiError)) {
        await new Promise(resolve => setTimeout(resolve, 350));
      } else {
        break;
      }
    }
  }
  throw lastError || new NcbiError('NCBI 请求失败。', 502, 'NCBI_FAILED');
}

async function fetchAccession(accessionInput, options = {}) {
  const accession = validateAccession(accessionInput);
  const cacheDir = options.cacheDir;
  const cacheTtlMs = options.cacheTtlMs ?? 7 * 24 * 60 * 60 * 1000;
  let cachePath = null;

  if (cacheDir) {
    await fsp.mkdir(cacheDir, { recursive: true });
    const hash = crypto.createHash('sha1').update(accession).digest('hex');
    cachePath = path.join(cacheDir, `${accession.replace(/[^A-Za-z0-9_.-]/g, '_')}-${hash.slice(0, 8)}.json`);
    try {
      const stat = await fsp.stat(cachePath);
      if (Date.now() - stat.mtimeMs < cacheTtlMs) {
        const cached = JSON.parse(await fsp.readFile(cachePath, 'utf8'));
        if (cached?.sequence && cached?.metadata) {
          cached.source = {
            ...cached.source,
            mode: 'accession',
            accession: cached.metadata.version || accession,
            cacheHit: true,
            fetchedAt: cached.source?.fetchedAt || new Date(stat.mtimeMs).toISOString(),
            note: '来自本地 NCBI 缓存（7 天内）'
          };
          return cached;
        }
      }
    } catch {
      // Cache misses and unreadable cache entries fall through to the live request.
    }
  }

  const preferred = guessDatabase(accession);
  const order = [preferred, preferred === 'nuccore' ? 'protein' : 'nuccore'];
  let parsed = null;
  let lastError = null;

  for (const database of order) {
    try {
      parsed = await requestEfetch(accession, database, options);
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (error.code === 'NCBI_NETWORK' || error.code === 'NCBI_TIMEOUT' || error.code === 'NCBI_UNAVAILABLE' || error.code === 'NCBI_REQUEST_FAILED') {
        break;
      }
    }
  }
  if (!parsed) {
    if (lastError?.status === 404 || lastError?.code === 'EMPTY_RECORD' || lastError?.code === 'BAD_GENBANK') {
      throw new NcbiError(`没有找到登录号 ${accession} 对应的 NCBI 记录。请确认数据库和版本号。`, 404, 'ACCESSION_NOT_FOUND');
    }
    throw lastError || new NcbiError('NCBI 记录获取失败。', 502, 'NCBI_FAILED');
  }

  parsed.source.fetchedAt = new Date().toISOString();
  parsed.source.cacheHit = false;

  if (cachePath) {
    const tempPath = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fsp.writeFile(tempPath, JSON.stringify(parsed), 'utf8');
      await fsp.rename(tempPath, cachePath);
    } catch {
      try { await fsp.unlink(tempPath); } catch { /* ignore */ }
    }
  }

  return parsed;
}

module.exports = {
  NcbiError,
  validateAccession,
  parseGenBank,
  fetchAccession,
  guessDatabase
};
