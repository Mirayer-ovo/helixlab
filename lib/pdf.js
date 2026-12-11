'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const CANDIDATES = [
  process.env.PDF_BROWSER_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge'
].filter(Boolean);

let cachedBrowserPath;

function findBrowser() {
  if (cachedBrowserPath !== undefined) return cachedBrowserPath;
  for (const candidate of CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        cachedBrowserPath = candidate;
        return candidate;
      }
    } catch {
      // Keep looking.
    }
  }
  cachedBrowserPath = null;
  return null;
}

function runProcess(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch { /* ignore */ }
      reject(new Error('PDF 渲染超时。请改用“打印 / 保存为 PDF”。'));
    }, timeoutMs);

    child.stderr?.on('data', chunk => {
      if (stderr.length < 4000) stderr += chunk.toString();
    });
    child.on('error', error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new Error(`无法启动浏览器打印引擎：${error.message}`));
    });
    child.on('exit', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (code === 0) resolve({ stderr });
      else reject(new Error(`浏览器打印引擎退出（code ${code}）。${stderr ? stderr.slice(-300) : ''}`));
    });
  });
}

async function generatePdfFromUrl(url, outputPath, { timeoutMs = 45000 } = {}) {
  const browser = findBrowser();
  if (!browser) {
    const error = new Error('未找到可用于生成 PDF 的 Microsoft Edge 或 Google Chrome。请打开打印版报告并使用浏览器“打印 → 另存为 PDF”。');
    error.code = 'NO_PDF_ENGINE';
    throw error;
  }
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const profileDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'helixlab-edge-'));
  const tempPdf = `${outputPath}.${process.pid}.${Date.now()}.tmp.pdf`;

  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=3000',
    '--no-pdf-header-footer',
    `--user-data-dir=${profileDir}`,
    `--print-to-pdf=${tempPdf}`,
    url
  ];

  try {
    await runProcess(browser, args, timeoutMs);
    let lastError;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        const stat = await fsp.stat(tempPdf);
        if (stat.size > 50000) {
          const handle = await fsp.open(tempPdf, 'r');
          const header = Buffer.alloc(5);
          await handle.read(header, 0, 5, 0);
          await handle.close();
          if (header.toString() !== '%PDF-') {
            throw new Error('浏览器生成了无效的 PDF 文件。');
          }
          await fsp.rename(tempPdf, outputPath);
          return { browser, outputPath };
        }
      } catch (error) {
        lastError = error;
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error(`浏览器未能生成有效 PDF。${lastError?.message ? ` ${lastError.message}` : ''}`);
  } finally {
    try { await fsp.unlink(tempPdf); } catch { /* ignore */ }
    try { await fsp.rm(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

module.exports = { generatePdfFromUrl, findBrowser };
