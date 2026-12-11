'use strict';

const express = require('express');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const {
  ValidationError, parseSequenceInput, analyzeSequence
} = require('./lib/analyzer');
const { NcbiError, fetchAccession } = require('./lib/ncbi');
const { generateReportHtml, sequenceChecksum } = require('./lib/report');
const { generatePdfFromUrl, findBrowser } = require('./lib/pdf');
const EXAMPLES = require('./lib/examples.json');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const REPORTS_DIR = path.join(DATA_DIR, 'reports');
const INDEX_PATH = path.join(PUBLIC_DIR, 'index.html');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const APP_VERSION = '1.0.0';
const pdfJobs = new Map();

function jobPath(jobId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
    throw new ValidationError('无效的分析编号。');
  }
  return path.join(JOBS_DIR, `${jobId}.json`);
}

async function loadJob(jobId) {
  const file = jobPath(jobId);
  try {
    const text = await fsp.readFile(file, 'utf8');
    return JSON.parse(text);
  } catch (error) {
    if (error.code === 'ENOENT') {
      const notFound = new Error('没有找到这条分析记录，它可能已被删除。');
      notFound.status = 404;
      notFound.code = 'JOB_NOT_FOUND';
      throw notFound;
    }
    throw error;
  }
}

async function saveJob(job) {
  const file = jobPath(job.jobId);
  const temp = path.join(JOBS_DIR, `.${job.jobId}.${process.pid}.${Date.now()}.tmp`);
  await fsp.writeFile(temp, JSON.stringify(job), 'utf8');
  await fsp.rename(temp, file);
}

function formatTitleFromHeader(header, type) {
  if (header) return header.replace(/\s+/g, ' ').trim();
  return `自定义 ${type === 'protein' ? '蛋白质' : type === 'rna' ? 'RNA' : 'DNA'} 序列`;
}

function guessHeaderAccession(header) {
  if (!header) return null;
  const first = header.trim().split(/\s+/)[0];
  if (/^[A-Za-z]{1,6}_?\d{3,}(?:\.\d+)?$/.test(first) || /^[A-Za-z0-9_.]{3,20}$/.test(first) && /\d/.test(first) && first.includes('_')) {
    return first;
  }
  return null;
}

function rawMetadata(parsed) {
  const title = formatTitleFromHeader(parsed.header, parsed.type);
  return {
    name: parsed.header ? parsed.header.split(/\s+/)[0] : '自定义序列',
    accession: guessHeaderAccession(parsed.header),
    version: guessHeaderAccession(parsed.header),
    title,
    definition: parsed.header || title,
    organism: null,
    source: null,
    taxonomy: '',
    moleculeType: parsed.type === 'protein' ? 'protein' : parsed.type.toUpperCase(),
    topology: 'unknown',
    database: '用户粘贴序列',
    references: [],
    recordLength: parsed.sequence.length,
    unit: parsed.type === 'protein' ? 'aa' : parsed.type === 'rna' ? 'nt' : 'bp'
  };
}

function enforceLength(sequence, type) {
  const max = type === 'protein' ? 100000 : 200000;
  if (sequence.length > max) {
    throw new ValidationError(
      `该记录长度为 ${sequence.length.toLocaleString('en-US')} ${type === 'protein' ? 'aa' : 'nt'}，超过在线分析上限 ${max.toLocaleString('en-US')}。请改用单个转录本、CDS 或目标区段。`
    );
  }
  if (sequence.length < 3) {
    throw new ValidationError('序列过短。');
  }
}

function exampleSummary(example) {
  return {
    id: example.id,
    label: example.label,
    hint: example.hint,
    accession: example.accession,
    type: example.type,
    length: example.sequence.length
  };
}

function publicJobSummary(job, mtimeMs) {
  return {
    jobId: job.jobId,
    createdAt: job.createdAt,
    analyzedAt: job.createdAt,
    title: job.metadata?.title || job.header || '未命名序列',
    organism: job.metadata?.organism || null,
    accession: job.metadata?.version || job.metadata?.accession || null,
    type: job.molecule?.type,
    typeLabel: job.molecule?.label,
    length: job.molecule?.length,
    unit: job.molecule?.unit,
    sourceMode: job.source?.mode,
    sourceLabel: job.metadata?.database || job.source?.database || '用户序列',
    summary: { headline: job.summary?.headline, subtitle: job.summary?.subtitle },
    stats: (job.summary?.stats || []).slice(0, 2),
    elapsedMs: job.elapsedMs,
    mtime: mtimeMs
  };
}

async function listJobs(limit = 8) {
  let names = [];
  try {
    names = await fsp.readdir(JOBS_DIR);
  } catch {
    return [];
  }
  const entries = [];
  for (const name of names.filter(item => item.endsWith('.json'))) {
    const file = path.join(JOBS_DIR, name);
    try {
      const stat = await fsp.stat(file);
      entries.push({ file, mtimeMs: stat.mtimeMs });
    } catch {
      // Skip an unreadable job.
    }
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const result = [];
  for (const entry of entries.slice(0, limit)) {
    try {
      const job = JSON.parse(await fsp.readFile(entry.file, 'utf8'));
      result.push(publicJobSummary(job, entry.mtimeMs));
    } catch {
      // Corrupt or partially written job files are ignored.
    }
  }
  return result;
}

function makeDownloadDisposition(asciiName, utf8Name) {
  return `attachment; filename="${asciiName.replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}

function safeFilenamePart(value, fallback = 'sequence') {
  const cleaned = String(value || '')
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function wrapSequence(sequence, width = 80) {
  const chunks = [];
  for (let i = 0; i < sequence.length; i += width) chunks.push(sequence.slice(i, i + width));
  return chunks.join('\n');
}

function makeFasta(job) {
  const title = (job.metadata?.title || 'HelixLab sequence').replace(/\s+/g, ' ').slice(0, 180);
  const id = job.metadata?.version || job.metadata?.accession || job.jobId;
  return `>${id} ${title}\n${wrapSequence(job.sequence)}\n`;
}

async function buildAnalysis(body) {
  const mode = body.mode || (body.exampleId ? 'example' : body.accession ? 'accession' : 'sequence');
  const requestStarted = performance.now();
  const minOrfAa = body.minOrfAa;
  const startMode = body.startMode;
  const topology = body.topology === 'circular' || body.topology === 'linear' ? body.topology : undefined;
  let parsed;
  let metadata;
  let source;
  let notes = [];
  let fetchMs = 0;

  if (mode === 'example') {
    const example = EXAMPLES.find(item => item.id === body.exampleId);
    if (!example) throw new ValidationError('未找到这个内置示例。');
    parsed = {
      sequence: example.sequence,
      type: example.type,
      header: example.header,
      notes: []
    };
    metadata = { ...example.metadata };
    source = {
      mode: 'example',
      accession: example.accession,
      database: example.metadata.database,
      url: example.originalUrl,
      fetchedAt: new Date().toISOString(),
      note: '内置示例记录（来自 NCBI，已随应用离线保存）'
    };
    notes = [];
  } else if (mode === 'accession') {
    const fetchStart = performance.now();
    const record = await fetchAccession(body.accession, {
      cacheDir: CACHE_DIR,
      email: process.env.NCBI_EMAIL || ''
    });
    fetchMs = performance.now() - fetchStart;
    parsed = record;
    metadata = record.metadata;
    source = record.source;
    notes = [];
  } else if (mode === 'sequence') {
    parsed = parseSequenceInput(body.sequence, body.sequenceType || 'auto');
    metadata = rawMetadata(parsed);
    source = {
      mode: 'paste',
      accession: null,
      database: '用户粘贴序列',
      url: null,
      fetchedAt: new Date().toISOString(),
      note: '由用户直接提交并在本站分析。'
    };
    notes = parsed.notes || [];
  } else {
    throw new ValidationError('未知的输入方式。');
  }

  enforceLength(parsed.sequence, parsed.type);
  const analysisStart = performance.now();
  const result = analyzeSequence({
    sequence: parsed.sequence,
    type: parsed.type,
    metadata,
    source,
    notes,
    minOrfAa,
    startMode,
    topology
  });
  const analysisMs = performance.now() - analysisStart;
  const jobId = crypto.randomUUID();
  const totalMs = performance.now() - requestStarted;

  return {
    ...result,
    jobId,
    checksum: sequenceChecksum(result.sequence),
    elapsedMs: Math.max(1, Math.round(totalMs)),
    analysisMs: Math.max(1, Math.round(analysisMs)),
    fetchMs: Math.round(fetchMs),
    engine: { name: 'HelixLab', version: APP_VERSION }
  };
}

async function ensurePdf(job) {
  const output = path.join(REPORTS_DIR, `${job.jobId}.pdf`);
  try {
    const stat = await fsp.stat(output);
    if (stat.size > 50000) return output;
    await fsp.unlink(output);
  } catch {
    // Generate below.
  }
  if (pdfJobs.has(job.jobId)) return pdfJobs.get(job.jobId);

  const promise = (async () => {
    // Surface template errors before launching a headless browser, otherwise
    // an error response might be printed into a small, invalid "PDF".
    generateReportHtml(job);
    await fsp.mkdir(REPORTS_DIR, { recursive: true });
    const url = `http://127.0.0.1:${PORT}/report/${job.jobId}?print=1`;
    await generatePdfFromUrl(url, output);
    return output;
  })().finally(() => {
    pdfJobs.delete(job.jobId);
  });
  pdfJobs.set(job.jobId, promise);
  return promise;
}

async function createServer() {
  await Promise.all([
    fsp.mkdir(JOBS_DIR, { recursive: true }),
    fsp.mkdir(CACHE_DIR, { recursive: true }),
    fsp.mkdir(REPORTS_DIR, { recursive: true })
  ]);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    next();
  });

  app.use(express.json({ limit: '3mb' }));
  app.use(express.static(PUBLIC_DIR, {
    etag: true,
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    }
  }));

  app.get('/api/health', (req, res) => {
    const browser = findBrowser();
    res.json({
      ok: true,
      service: 'HelixLab',
      version: APP_VERSION,
      pdfEngine: browser ? path.basename(browser) : null,
      limits: { nucleotide: 200000, protein: 100000 }
    });
  });

  app.get('/api/examples', (req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ examples: EXAMPLES.map(exampleSummary) });
  });

  app.get('/api/jobs', async (req, res, next) => {
    try {
      const limit = Math.max(1, Math.min(24, Number.parseInt(req.query.limit, 10) || 8));
      const jobs = await listJobs(limit);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ jobs });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/analyze', async (req, res, next) => {
    try {
      const body = req.body || {};
      if (body.sequence && String(body.sequence).length > 2_500_000) {
        throw new ValidationError('提交内容过大。请将序列控制在 200,000 nt 或 100,000 aa 以内。');
      }
      const job = await buildAnalysis(body);
      await saveJob(job);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(job);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      res.setHeader('Cache-Control', 'no-store');
      res.json(job);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/export.json', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      const name = `HelixLab_${safeFilenamePart(job.metadata?.version || job.metadata?.name || job.jobId)}.json`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', makeDownloadDisposition(name, name));
      res.send(JSON.stringify(job, null, 2));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/sequence.fasta', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      const name = `HelixLab_${safeFilenamePart(job.metadata?.version || job.metadata?.accession || job.jobId)}.fasta`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', makeDownloadDisposition(name, name));
      res.send(makeFasta(job));
    } catch (error) {
      next(error);
    }
  });

  app.get('/report/:id', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      const html = generateReportHtml(job);
      res.setHeader('Cache-Control', 'no-store');
      res.type('html').send(html);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/report.html', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      const html = generateReportHtml(job);
      const name = `HelixLab_${safeFilenamePart(job.metadata?.version || job.metadata?.accession || job.jobId)}_report.html`;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', makeDownloadDisposition(name, name));
      res.send(html);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/jobs/:id/report.pdf', async (req, res, next) => {
    try {
      const job = await loadJob(req.params.id);
      const pdfPath = await ensurePdf(job);
      const base = safeFilenamePart(job.metadata?.version || job.metadata?.accession || job.jobId);
      const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const name = `HelixLab_${base}_${day}.pdf`;
      res.setHeader('Cache-Control', 'no-store');
      res.download(pdfPath, name, error => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      if (error.code === 'NO_PDF_ENGINE') error.status = 503;
      next(error);
    }
  });

  app.get('/result/:id', (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).send('Analysis not found');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(INDEX_PATH);
  });

  app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(INDEX_PATH);
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: { message: '接口不存在。', code: 'NOT_FOUND' } });
  });

  app.use((req, res) => {
    res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>404 · HelixLab</title><body style="font-family:system-ui;background:#f4f6f2;padding:48px;color:#12231c"><h1 style="font-weight:650">页面不存在</h1><p><a href="/" style="color:#0e7a5f">返回 HelixLab 工作台</a></p></body>');
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    let status = Number(error.status) || 500;
    if (error.type === 'entity.too.large') {
      status = 413;
      error.message = '提交的数据过大，请缩短序列后重试。';
    }
    const isKnown = error instanceof ValidationError || error instanceof NcbiError || status < 500;
    if (status >= 500) console.error('[HelixLab]', error);
    res.status(status).json({
      error: {
        message: isKnown ? error.message : '服务器处理分析时出现异常，请稍后重试。',
        code: error.code || (status === 400 ? 'BAD_REQUEST' : 'SERVER_ERROR')
      }
    });
  });

  return { app };
}

async function startServer() {
  const { app } = await createServer();
  const server = app.listen(PORT, HOST, () => {
    const url = `http://${HOST}:${PORT}`;
    console.log('');
    console.log('  HelixLab · 生物序列分析工作台');
    console.log(`  ${url}`);
    console.log(`  PDF engine: ${findBrowser() || '未找到 (可使用打印版报告)'}`);
    console.log('  按 Ctrl+C 停止服务。');
    console.log('');
    if (process.env.OPEN_BROWSER === '1' && process.platform === 'win32') {
      try {
        spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      } catch {
        // The URL is printed above if automatic opening is unavailable.
      }
    }
  });
  server.on('error', error => {
    if (error.code === 'EADDRINUSE') {
      console.error(`端口 ${PORT} 已被占用。可以设置 PORT=另一个端口 后重新启动。`);
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  });
  return server;
}

if (require.main === module) {
  startServer().catch(error => {
    console.error('HelixLab 启动失败：', error);
    process.exit(1);
  });
}

module.exports = { createServer, startServer, buildAnalysis, loadJob, ensurePdf };
