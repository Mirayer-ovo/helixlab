'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const I = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;

  const state = {
    sourceMode: 'sequence',
    sequenceType: 'auto',
    analyzing: false,
    pdfBusy: false,
    job: null,
    activeTab: 'overview',
    examples: [],
    charts: new Map(),
    selectedWindow: 1,
    selectedOrfId: null,
    selectedFrame: null,
    selectedEnzyme: 'all',
    viewer: {
      page: 0,
      pageSize: 600,
      query: '',
      matches: [],
      matchIndex: 0,
      timer: null
    },
    lastRouteKey: ''
  };

  const els = {};
  const AA_GROUP_MEMBERS = {
    nonpolar: new Set(['A', 'V', 'I', 'L', 'M', 'F', 'W', 'P', 'G']),
    polar: new Set(['S', 'T', 'C', 'Y', 'N', 'Q']),
    acidic: new Set(['D', 'E']),
    basic: new Set(['K', 'R', 'H'])
  };
  const NT_CHARS = new Set(['A', 'C', 'G', 'T', 'U', 'R', 'Y', 'K', 'M', 'S', 'W', 'B', 'D', 'H', 'V', 'N']);
  const AA_CHARS = new Set(['A', 'R', 'N', 'D', 'C', 'Q', 'E', 'G', 'H', 'I', 'L', 'K', 'M', 'F', 'P', 'S', 'T', 'W', 'Y', 'V', 'B', 'J', 'O', 'U', 'X', 'Z', '*']);
  const TAB_CONFIG = {
    nucleic: [
      { id: 'overview', label: '概览', icon: 'layout-dashboard' },
      { id: 'sequence', label: '序列浏览', icon: 'align-left' },
      { id: 'coding', label: 'ORF 与翻译', icon: 'scan-line' },
      { id: 'biophys', label: '结构性质', icon: 'activity' },
      { id: 'report', label: '报告', icon: 'file-text' }
    ],
    protein: [
      { id: 'overview', label: '概览', icon: 'layout-dashboard' },
      { id: 'sequence', label: '氨基酸图谱', icon: 'align-left' },
      { id: 'coding', label: '功能基序', icon: 'target' },
      { id: 'biophys', label: '物理性质', icon: 'activity' },
      { id: 'report', label: '报告', icon: 'file-text' }
    ]
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
  }

  function attr(value) {
    return escapeHtml(value);
  }

  function formatNumber(value, digits = 0) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return number.toLocaleString('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }

  function formatFlexible(value, digits = 2) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return number.toLocaleString('en-US', { maximumFractionDigits: digits });
  }

  function compactNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    if (Math.abs(number) >= 1000000) return `${(number / 1000000).toFixed(number % 1000000 ? 1 : 0)}M`;
    if (Math.abs(number) >= 10000) return `${(number / 1000).toFixed(0)}k`;
    if (Math.abs(number) >= 1000) return `${(number / 1000).toFixed(1)}k`;
    return formatFlexible(number, 0);
  }

  function formatDate(iso, withTime = true) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {})
    }).format(date);
  }

  function relativeDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    if (sameDay) {
      return `今天 ${new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date)}`;
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return '昨天';
    return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date);
  }

  function titleForJob(job) {
    return job?.metadata?.title || job?.header || '未命名序列';
  }

  function typeLabel(job) {
    if (!job) return '序列';
    if (job.molecule?.type === 'protein') return '蛋白质';
    return job.molecule?.label || '核酸';
  }

  function isProteinJob(job = state.job) {
    return job?.molecule?.type === 'protein';
  }

  function refreshIcons() {
    if (window.lucide?.createIcons) {
      window.lucide.createIcons({ attrs: { 'stroke-width': 1.75 } });
    }
  }

  function toast(message, type = 'success', timeout = 3800) {
    const stack = els.toastStack;
    if (!stack) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const icon = type === 'error' ? 'alert-circle' : type === 'warning' ? 'alert-triangle' : 'check';
    el.innerHTML = `${I(icon)}<span></span>`;
    $('span', el).textContent = message;
    stack.appendChild(el);
    refreshIcons();
    window.setTimeout(() => {
      el.classList.add('is-leaving');
      window.setTimeout(() => el.remove(), 250);
    }, timeout);
  }

  function fallbackCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }

  async function copyText(text, successMessage = '已复制到剪贴板') {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        toast(successMessage);
        return true;
      }
    } catch {
      // Fall through to the legacy path.
    }
    if (fallbackCopy(text)) {
      toast(successMessage);
      return true;
    }
    toast('复制失败，请手动选择文本。', 'error');
    return false;
  }

  async function apiJson(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    let data = null;
    try { data = await response.json(); } catch { /* non-JSON error */ }
    if (!response.ok) {
      const error = new Error(data?.error?.message || `请求失败（HTTP ${response.status}）。`);
      error.code = data?.error?.code || 'REQUEST_FAILED';
      error.status = response.status;
      throw error;
    }
    return data;
  }

  /* --------------------------------------------------------------------------
     Boot & theme
     -------------------------------------------------------------------------- */
  function boot() {
    els.homeView = $('#home-view');
    els.resultView = $('#result-view');
    els.analysisForm = $('#analysis-form');
    els.sequenceInput = $('#sequence-input');
    els.accessionInput = $('#accession-input');
    els.sequenceDetection = $('#sequence-detection');
    els.sequenceCounter = $('#sequence-counter');
    els.formError = $('#form-error');
    els.analyzeButton = $('#analyze-button');
    els.themeToggle = $('#theme-toggle');
    els.toastStack = $('#toast-stack');
    els.pdfModal = $('#pdf-modal');
    els.recentGrid = $('#recent-grid');
    els.resultTabs = $('#result-tabs');
    els.resultPanels = $('#result-panels');
    els.resultTitle = $('#result-title');
    els.resultMeta = $('#result-meta');
    els.resultTypeBadge = $('#result-type-badge');
    els.resultTime = $('#result-time');
    els.resultStats = $('#result-stats');
    els.resultKicker = $('#result-kicker');
    els.analyzeLabel = $('.submit-label', els.analyzeButton);
    els.advancedOptions = $('#advanced-options');
    els.fileInput = $('#file-input');
    els.sequenceDrop = $('#sequence-drop');

    updateThemeButton();
    updateYear();
    bindEvents();
    collectExamples();
    refreshIcons();
    route();
    refreshRecent({ silent: true });
  }

  function updateYear() {
    const year = $('#footer-year');
    if (year) year.textContent = new Date().getFullYear();
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function updateThemeButton() {
    if (!els.themeToggle) return;
    const dark = currentTheme() === 'dark';
    els.themeToggle.innerHTML = `${I(dark ? 'sun' : 'moon')}`;
    els.themeToggle.setAttribute('aria-label', dark ? '切换到浅色主题' : '切换到深色主题');
    els.themeToggle.setAttribute('title', dark ? '切换到浅色主题' : '切换到深色主题');
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0a100e' : '#f4f5ef');
    refreshIcons();
  }

  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    try { localStorage.setItem('helixlab-theme', next); } catch { /* storage unavailable */ }
    updateThemeButton();
    if (typeof refreshChartTheme === 'function') {
      window.requestAnimationFrame(() => refreshChartTheme());
    }
  }

  /* --------------------------------------------------------------------------
     Source tabs and form behaviour
     -------------------------------------------------------------------------- */
  function setSourceMode(mode, { focusPanel = true } = {}) {
    if (!['sequence', 'accession'].includes(mode)) return;
    state.sourceMode = mode;
    $$('.source-tab').forEach(tab => {
      const active = tab.dataset.sourceTab === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.setAttribute('tabindex', active ? '0' : '-1');
    });
    $$('[data-source-pane]').forEach(pane => {
      const active = pane.dataset.sourcePane === mode;
      pane.hidden = !active;
      pane.classList.toggle('is-active', active);
    });
    hideFormError();
    if (focusPanel) {
      window.setTimeout(() => {
        if (mode === 'sequence') els.sequenceInput.focus({ preventScroll: true });
        else els.accessionInput.focus({ preventScroll: true });
      }, 30);
    }
  }

  function setSequenceType(type) {
    state.sequenceType = type;
    $$('[data-seq-type]').forEach(button => {
      const active = button.dataset.seqType === type;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    updateSequenceMeta();
  }

  function inspectSequence(raw) {
    const text = String(raw || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return { type: null, length: 0 };
    let sequence = '';
    const lines = text.split('\n');
    let headerCount = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('>')) {
        headerCount += 1;
        if (headerCount > 1) break;
        continue;
      }
      sequence += trimmed;
    }
    sequence = sequence.replace(/[\s\d]/g, '').toUpperCase();
    if (!sequence) return { type: null, length: 0 };
    const letters = new Set(sequence.split(''));
    if ([...letters].every(char => NT_CHARS.has(char))) {
      return {
        type: letters.has('U') && !letters.has('T') ? 'rna' : 'dna',
        length: sequence.length
      };
    }
    if ([...letters].every(char => AA_CHARS.has(char))) {
      return { type: 'protein', length: sequence.length };
    }
    return { type: 'unknown', length: sequence.length };
  }

  function updateSequenceMeta() {
    if (!els.sequenceInput) return;
    const raw = els.sequenceInput.value;
    const info = inspectSequence(raw);
    const typeNames = { dna: 'DNA', rna: 'RNA', protein: '蛋白质', unknown: '无法识别' };
    const specified = state.sequenceType !== 'auto';
    let label = '等待序列';
    if (specified) {
      label = `已指定：${{ dna: 'DNA', rna: 'RNA', protein: '蛋白质' }[state.sequenceType]}`;
    } else if (info.type) {
      label = `自动识别：${typeNames[info.type]}`;
    }
    const span = $('span', els.sequenceDetection);
    if (span) span.textContent = label;
    const charCount = info.length;
    els.sequenceCounter.textContent = `${formatNumber(charCount)} ${charCount ? '字符' : ''}`.trim();
    hideFormError();
  }

  function showFormError(message) {
    if (!els.formError) return;
    const span = $('span', els.formError);
    if (span) span.textContent = message;
    els.formError.hidden = false;
    refreshIcons();
    els.formError.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function hideFormError() {
    if (els.formError) els.formError.hidden = true;
  }

  function setAnalyzing(value) {
    state.analyzing = value;
    if (!els.analyzeButton) return;
    els.analyzeButton.disabled = value;
    els.analyzeButton.classList.toggle('is-loading', value);
    els.analyzeButton.setAttribute('aria-busy', value ? 'true' : 'false');
    els.analyzeLabel.textContent = value ? '正在分析…' : '运行完整分析';
    const form = els.analysisForm;
    if (form) form.setAttribute('aria-busy', value ? 'true' : 'false');
  }

  function collectExamples() {
    state.examples = $$('[data-example-id]').map(button => button.dataset.exampleId);
  }

  async function runAnalysis(payload, source = 'form') {
    if (state.analyzing) return;
    setAnalyzing(true);
    hideFormError();
    try {
      const job = await apiJson('/api/analyze', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setAnalyzing(false);
      openJob(job, { pushHistory: true });
      refreshRecent({ silent: true });
    } catch (error) {
      setAnalyzing(false);
      if (error.status === 404 && source === 'route') {
        showResultError(error.message);
        return;
      }
      showFormError(error.message || '分析失败，请稍后重试。');
      if (document.body.classList.contains('result-mode')) toast(error.message, 'error');
    }
  }

  function readTopology() {
    const value = $('#sequence-topology')?.value || 'auto';
    if (value === 'circular') return 'circular';
    if (value === 'linear') return 'linear';
    return undefined;
  }

  function submitForm(event) {
    event.preventDefault();
    if (state.analyzing) return;
    hideFormError();
    const minOrfAa = Number($('#min-orf-length')?.value || 30);
    const startMode = $('#start-mode')?.value === 'extended' ? 'extended' : 'atg';
    const topology = readTopology();
    if (state.sourceMode === 'accession') {
      const accession = els.accessionInput.value.trim();
      if (!accession) {
        showFormError('请输入 NCBI 登录号，例如 NM_000546.6。');
        els.accessionInput.focus();
        return;
      }
      if (!/^[A-Za-z0-9_.]{2,50}$/.test(accession)) {
        showFormError('登录号只能包含字母、数字、下划线和点。');
        els.accessionInput.focus();
        return;
      }
      runAnalysis({ mode: 'accession', accession, minOrfAa, startMode, topology });
      return;
    }
    const sequence = els.sequenceInput.value;
    if (!sequence.trim()) {
      showFormError('请先粘贴一条核酸或蛋白质序列，或切换至 NCBI 登录号。');
      els.sequenceInput.focus();
      return;
    }
    runAnalysis({
      mode: 'sequence',
      sequence,
      sequenceType: state.sequenceType,
      minOrfAa,
      startMode,
      topology
    });
  }

  function runExample(exampleId) {
    if (state.analyzing) return;
    const minOrfAa = Number($('#min-orf-length')?.value || 30);
    const startMode = $('#start-mode')?.value === 'extended' ? 'extended' : 'atg';
    runAnalysis({ mode: 'example', exampleId, minOrfAa, startMode }, 'example');
  }

  async function importFile(file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showFormError('文件过大。请上传小于 4 MB 的 FASTA 或文本文件。');
      return;
    }
    try {
      const text = await file.text();
      if (text.length > 2500000) {
        showFormError('文件内容过长，超过在线分析上限。');
        return;
      }
      els.sequenceInput.value = text;
      updateSequenceMeta();
      els.sequenceInput.focus();
      toast(`已载入 ${file.name}`, 'success');
    } catch {
      showFormError('无法读取该文件，请确认它是纯文本或 FASTA 文件。');
    }
  }

  /* --------------------------------------------------------------------------
     Routing and result shell
     -------------------------------------------------------------------------- */
  function route() {
    const match = window.location.pathname.match(/^\/result\/([0-9a-f-]{36})$/i);
    if (match) {
      loadResultRoute(match[1]);
    } else {
      showHome({ scrollToTop: false });
    }
  }

  function showHome({ scrollToTop = true } = {}) {
    const wasResult = document.body.classList.contains('result-mode');
    document.body.classList.remove('result-mode');
    if (els.homeView) els.homeView.hidden = false;
    if (els.resultView) els.resultView.hidden = true;
    if (els.pdfModal) els.pdfModal.hidden = true;
    document.title = 'HelixLab · 生物序列分析工作台';
    if (typeof teardownCharts === 'function') teardownCharts();
    state.job = null;
    state.activeTab = 'overview';
    if (scrollToTop) window.scrollTo({ top: 0, behavior: wasResult ? 'smooth' : 'auto' });
    if (wasResult) refreshRecent({ silent: true });
  }

  async function loadResultRoute(jobId) {
    showResultLoadingState();
    if (typeof teardownCharts === 'function') teardownCharts();
    try {
      const job = await apiJson(`/api/jobs/${encodeURIComponent(jobId)}`);
      renderJob(job, { pushHistory: false });
    } catch (error) {
      showResultError(error.message || '无法载入该分析记录。');
    }
  }

  function showResultLoadingState() {
    document.body.classList.add('result-mode');
    if (els.homeView) els.homeView.hidden = true;
    if (els.resultView) els.resultView.hidden = false;
    document.title = '正在载入分析 · HelixLab';
    if (els.resultTypeBadge) {
      els.resultTypeBadge.className = 'result-type-badge';
      els.resultTypeBadge.innerHTML = `${I('dna')}<span>SEQUENCE</span>`;
    }
    if (els.resultTitle) els.resultTitle.textContent = '正在载入分析…';
    if (els.resultMeta) els.resultMeta.innerHTML = '<span class="meta-item">读取本地分析记录</span>';
    if (els.resultTime) els.resultTime.textContent = '';
    if (els.resultStats) els.resultStats.innerHTML = '';
    if (els.resultTabs) els.resultTabs.innerHTML = '';
    if (els.resultPanels) {
      els.resultPanels.innerHTML = '<div class="result-loading"><div class="loader-ring" aria-hidden="true"></div><p>正在载入分析结果…</p></div>';
    }
    refreshIcons();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function showResultError(message) {
    document.body.classList.add('result-mode');
    if (els.homeView) els.homeView.hidden = true;
    if (els.resultView) els.resultView.hidden = false;
    if (els.resultTitle) els.resultTitle.textContent = '无法显示分析记录';
    if (els.resultMeta) els.resultMeta.innerHTML = '';
    if (els.resultStats) els.resultStats.innerHTML = '';
    if (els.resultTabs) els.resultTabs.innerHTML = '';
    if (els.resultPanels) {
      els.resultPanels.innerHTML = `<div class="result-error">
        <span class="result-type-badge">${I('alert-triangle')}<span>NOT FOUND</span></span>
        <h2>这条记录暂时无法读取</h2>
        <p>${escapeHtml(message)}</p>
        <button class="button button-dark" type="button" data-go-home>返回工作台</button>
      </div>`;
    }
    refreshIcons();
  }

  function openJob(job, { pushHistory = true } = {}) {
    renderJob(job, { pushHistory });
  }

  /* --------------------------------------------------------------------------
     Recent jobs
     -------------------------------------------------------------------------- */
  async function refreshRecent({ silent = false } = {}) {
    if (!els.recentGrid) return;
    try {
      const data = await apiJson('/api/jobs?limit=6');
      renderRecentJobs(data.jobs || []);
    } catch (error) {
      if (!silent) toast('无法获取历史记录。', 'error');
    }
  }

  function renderRecentJobs(jobs) {
    if (!els.recentGrid) return;
    if (!jobs.length) {
      els.recentGrid.innerHTML = `<div class="recent-empty">
        ${I('flask-conical')}
        <div><strong>还没有分析记录</strong><span>提交第一条序列后，它会出现在这里。</span></div>
      </div>`;
      refreshIcons();
      return;
    }
    els.recentGrid.innerHTML = jobs.map(job => {
      const type = job.type === 'protein' ? 'protein' : 'dna';
      const icon = type === 'protein' ? 'atom' : 'dna';
      const metaBits = [];
      if (job.sourceLabel) metaBits.push(escapeHtml(job.sourceLabel));
      if (job.accession) metaBits.push(`<span class="mono">${escapeHtml(job.accession)}</span>`);
      if (job.summary?.subtitle) metaBits.push(escapeHtml(job.summary.subtitle));
      return `<a class="recent-job" href="/result/${encodeURIComponent(job.jobId)}" data-recent-job="${escapeHtml(job.jobId)}">
        <div class="recent-job-top">
          <span class="recent-type">${I(icon)} ${job.type === 'protein' ? 'PROTEIN' : escapeHtml(job.typeLabel || 'DNA')}</span>
          <span class="recent-date">${escapeHtml(relativeDate(job.createdAt))}</span>
        </div>
        <h3>${escapeHtml(job.title || '未命名序列')}</h3>
        <div class="recent-meta">${metaBits.map(item => `<span>${item}</span>`).join('')}</div>
        <div class="recent-go"><span>打开分析结果</span>${I('arrow-right')}</div>
      </a>`;
    }).join('');
    refreshIcons();
  }

  /* --------------------------------------------------------------------------
     PDF / link actions
     -------------------------------------------------------------------------- */
  function updatePdfButtons(busy) {
    $$('[data-download-pdf]').forEach(button => {
      button.classList.toggle('is-loading', busy);
      button.disabled = busy;
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    });
  }

  function showPdfModal(show) {
    if (!els.pdfModal) return;
    els.pdfModal.hidden = !show;
    if (show) refreshIcons();
  }

  function filenameFromDisposition(disposition, fallback) {
    if (!disposition) return fallback;
    const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    if (utf8) {
      try { return decodeURIComponent(utf8[1]); } catch { /* ignore */ }
    }
    const plain = /filename="?([^";]+)"?/i.exec(disposition);
    return plain ? plain[1] : fallback;
  }

  async function downloadPdf() {
    if (!state.job || state.pdfBusy) return;
    state.pdfBusy = true;
    updatePdfButtons(true);
    showPdfModal(true);
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(state.job.jobId)}/report.pdf`, {
        headers: { Accept: 'application/pdf' }
      });
      if (!response.ok) {
        let data = null;
        try { data = await response.json(); } catch { /* ignore */ }
        throw new Error(data?.error?.message || `PDF 生成失败（HTTP ${response.status}）。`);
      }
      const blob = await response.blob();
      const fallback = `HelixLab_${(state.job.metadata?.version || 'sequence').replace(/[^A-Za-z0-9_.-]/g, '_')}.pdf`;
      const filename = filenameFromDisposition(response.headers.get('Content-Disposition'), fallback);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('PDF 报告已生成。', 'success');
    } catch (error) {
      toast(error.message || '无法生成 PDF 报告。', 'error', 6000);
    } finally {
      state.pdfBusy = false;
      updatePdfButtons(false);
      showPdfModal(false);
    }
  }

  async function copyCurrentLink() {
    await copyText(window.location.href, '分析链接已复制');
  }

  /* --------------------------------------------------------------------------
     Core event binding
     -------------------------------------------------------------------------- */
  function bindEvents() {
    els.themeToggle?.addEventListener('click', toggleTheme);
    els.analysisForm?.addEventListener('submit', submitForm);
    els.sequenceInput?.addEventListener('input', updateSequenceMeta);
    els.sequenceInput?.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        els.analysisForm.requestSubmit();
      }
    });
    els.accessionInput?.addEventListener('input', hideFormError);
    els.accessionInput?.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        els.analysisForm.requestSubmit();
      }
    });

    $$('.source-tab').forEach(tab => {
      tab.addEventListener('click', () => setSourceMode(tab.dataset.sourceTab));
    });
    $('.source-tabs')?.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = $$('.source-tab');
      const current = tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true');
      if (current < 0) return;
      event.preventDefault();
      let next = current;
      if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      const target = tabs[next];
      setSourceMode(target.dataset.sourceTab, { focusPanel: false });
      target.focus();
    });
    $$('[data-seq-type]').forEach(button => {
      button.addEventListener('click', () => setSequenceType(button.dataset.seqType));
    });
    $$('[data-accession-example]').forEach(button => {
      button.addEventListener('click', () => {
        setSourceMode('accession');
        els.accessionInput.value = button.dataset.accessionExample;
        els.accessionInput.focus();
        hideFormError();
      });
    });
    $('#clear-sequence')?.addEventListener('click', () => {
      els.sequenceInput.value = '';
      updateSequenceMeta();
      hideFormError();
      els.sequenceInput.focus();
    });
    $('#import-file')?.addEventListener('click', () => els.fileInput?.click());
    els.fileInput?.addEventListener('change', () => {
      const file = els.fileInput.files?.[0];
      importFile(file);
      els.fileInput.value = '';
    });
    els.sequenceDrop?.addEventListener('dragover', event => {
      event.preventDefault();
      els.sequenceDrop.classList.add('is-dragging');
    });
    els.sequenceDrop?.addEventListener('dragleave', () => els.sequenceDrop.classList.remove('is-dragging'));
    els.sequenceDrop?.addEventListener('drop', event => {
      event.preventDefault();
      els.sequenceDrop.classList.remove('is-dragging');
      const file = event.dataTransfer?.files?.[0];
      if (file) importFile(file);
    });

    $('#refresh-recent')?.addEventListener('click', () => refreshRecent());
    $('#back-home')?.addEventListener('click', () => {
      if (window.location.pathname !== '/') window.history.pushState({}, '', '/');
      showHome();
    });
    $('#copy-link')?.addEventListener('click', copyCurrentLink);

    document.addEventListener('click', async event => {
      const example = event.target.closest('[data-example-id]');
      if (example) {
        event.preventDefault();
        runExample(example.dataset.exampleId);
        return;
      }
      const recent = event.target.closest('[data-recent-job]');
      if (recent) {
        event.preventDefault();
        const jobId = recent.dataset.recentJob;
        window.history.pushState({}, '', `/result/${encodeURIComponent(jobId)}`);
        loadResultRoute(jobId);
        return;
      }
      const goHome = event.target.closest('[data-go-home]');
      if (goHome) {
        event.preventDefault();
        window.history.pushState({}, '', '/');
        showHome();
        return;
      }
      const homeLink = event.target.closest('[data-home-link]');
      if (homeLink) {
        if (document.body.classList.contains('result-mode')) {
          event.preventDefault();
          window.history.pushState({}, '', '/');
          showHome();
        }
        return;
      }
      const pdf = event.target.closest('[data-download-pdf]');
      if (pdf) {
        event.preventDefault();
        downloadPdf();
        return;
      }
      const goto = event.target.closest('[data-goto-tab]');
      if (goto && state.job) {
        event.preventDefault();
        switchResultTab(goto.dataset.gotoTab);
        return;
      }
      const copyLink = event.target.closest('[data-copy-link]');
      if (copyLink) {
        event.preventDefault();
        copyCurrentLink();
      }
    });

    window.addEventListener('popstate', () => route());
    window.addEventListener('resize', debounce(() => {
      state.charts.forEach(def => {
        if (def.instance) def.instance.resize();
      });
    }, 140));
  }

  function debounce(fn, wait) {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => fn(...args), wait);
    };
  }

  document.addEventListener('DOMContentLoaded', boot);

  /* --------------------------------------------------------------------------
     Result shell
     -------------------------------------------------------------------------- */
  function tabsForJob(job) {
    return isProteinJob(job) ? TAB_CONFIG.protein : TAB_CONFIG.nucleic;
  }

  function resetResultState(job) {
    state.selectedWindow = Math.max(0, Math.min(1, Math.max(0, (job.windows?.length || 1) - 1)));
    state.selectedOrfId = job.orfs?.longest?.id || job.orfs?.top?.[0]?.id || null;
    state.selectedFrame = job.translation?.frames?.[0]?.label || null;
    state.selectedEnzyme = 'all';
    state.viewer = { page: 0, pageSize: 600, query: '', matches: [], matchIndex: 0, timer: null };
    state.activeTab = 'overview';
  }

  function renderJob(job, { pushHistory = true } = {}) {
    if (!job || !job.jobId) {
      showResultError('分析数据不完整。');
      return;
    }
    teardownCharts();
    state.job = job;
    resetResultState(job);
    document.body.classList.add('result-mode');
    els.homeView.hidden = true;
    els.resultView.hidden = false;
    els.pdfModal.hidden = true;
    updatePdfButtons(false);

    const type = job.molecule?.type === 'protein' ? 'protein' : job.molecule?.type === 'rna' ? 'rna' : 'dna';
    const typeText = type === 'protein' ? 'PROTEIN' : type === 'rna' ? 'RNA' : 'DNA';
    const typeIcon = type === 'protein' ? 'atom' : 'dna';
    els.resultTypeBadge.className = `result-type-badge ${type === 'rna' ? 'is-rna' : type === 'protein' ? 'is-protein' : ''}`;
    els.resultTypeBadge.innerHTML = `${I(typeIcon)}<span>${typeText}</span>`;
    els.resultTitle.textContent = titleForJob(job);
    els.resultKicker.textContent = `ANALYSIS RESULT / ${(job.metadata?.database || 'HELIXLAB').toUpperCase()}`;
    els.resultMeta.innerHTML = renderResultMeta(job);
    const analysisMs = Number(job.analysisMs || job.elapsedMs || 0);
    els.resultTime.innerHTML = `分析耗时 <strong>${formatNumber(analysisMs)} ms</strong><div>JOB ${escapeHtml(String(job.jobId).slice(0, 8).toUpperCase())}</div>`;
    els.resultStats.innerHTML = renderStats(job);
    renderResultTabs(job);

    const tabs = tabsForJob(job);
    els.resultPanels.innerHTML = tabs.map(tab =>
      `<section class="result-panel" id="panel-${tab.id}" role="tabpanel" aria-labelledby="result-tab-${tab.id}" data-result-panel="${tab.id}"></section>`
    ).join('');

    const renderers = {
      overview: renderOverviewPanel,
      sequence: renderSequencePanel,
      coding: renderCodingPanel,
      biophys: renderBiophysPanel,
      report: renderReportPanel
    };
    for (const tab of tabs) {
      const panel = $(`[data-result-panel="${tab.id}"]`, els.resultPanels);
      try {
        renderers[tab.id]?.(panel, job);
      } catch (error) {
        console.error(`Failed to render ${tab.id}`, error);
        panel.innerHTML = `<div class="result-error"><h2>这个视图无法生成</h2><p>结果数据中缺少必要字段，或渲染时出现了错误。</p></div>`;
      }
    }

    $('#open-report').href = `/report/${encodeURIComponent(job.jobId)}`;
    $('#open-report').target = '_blank';
    document.title = `${titleForJob(job)} · HelixLab 分析结果`;
    if (pushHistory) {
      window.history.pushState({}, '', `/result/${encodeURIComponent(job.jobId)}`);
    }
    refreshIcons();
    const hashTab = window.location.hash.replace(/^#/, '');
    const initialTab = tabs.some(tab => tab.id === hashTab) ? hashTab : 'overview';
    switchResultTab(initialTab, { updateHash: false, scroll: false });
    window.scrollTo({ top: 0, behavior: 'auto' });
    try {
      els.resultTitle.focus({ preventScroll: true });
    } catch {
      // Focus is an enhancement; rendering is complete regardless.
    }
  }

  function renderResultMeta(job) {
    const meta = job.metadata || {};
    const items = [];
    const sourceLabel = meta.database || job.source?.database || (job.source?.mode === 'example' ? '内置示例' : '用户序列');
    const accession = meta.version || meta.accession || job.source?.accession;
    const organism = meta.organism || meta.source;
    const recordType = meta.moleculeType;
    const topologyRaw = meta.topology && meta.topology !== 'unknown' ? meta.topology : '';
    const topologyLabel = topologyRaw === 'circular' ? '环状拓扑' : topologyRaw === 'linear' ? '线性序列' : topologyRaw;
    items.push(`<span class="meta-item">${I('database')}${escapeHtml(sourceLabel)}</span>`);
    if (accession) items.push(`<span class="meta-item">${I('circle-dot')}<span class="mono">${escapeHtml(accession)}</span></span>`);
    if (organism) items.push(`<span class="meta-item">${I('microscope')}${escapeHtml(organism)}</span>`);
    if (recordType) items.push(`<span class="meta-item">${I('file-text')}${escapeHtml(recordType)}</span>`);
    if (topologyLabel) items.push(`<span class="meta-item">${I('route')}${escapeHtml(topologyLabel)}</span>`);
    return items.join('');
  }

  function renderResultTabs(job) {
    const tabs = tabsForJob(job);
    els.resultTabs.innerHTML = tabs.map(tab => `<button class="result-tab" type="button" role="tab" id="result-tab-${tab.id}" data-result-tab="${tab.id}" aria-controls="panel-${tab.id}" aria-selected="false" tabindex="-1">${I(tab.icon)}<span>${escapeHtml(tab.label)}</span></button>`).join('');
    els.resultTabs.onclick = event => {
      const button = event.target.closest('[data-result-tab]');
      if (!button) return;
      switchResultTab(button.dataset.resultTab, { updateHash: true, scroll: true });
    };
    els.resultTabs.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const buttons = $$('[data-result-tab]', els.resultTabs);
      const current = buttons.findIndex(button => button.getAttribute('aria-selected') === 'true');
      if (current < 0) return;
      event.preventDefault();
      let next = current;
      if (event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
      if (event.key === 'ArrowRight') next = (current + 1) % buttons.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = buttons.length - 1;
      buttons[next].focus();
      switchResultTab(buttons[next].dataset.resultTab, { updateHash: true, scroll: true });
    };
  }

  function switchResultTab(tabId, { updateHash = true, scroll = false } = {}) {
    if (!state.job) return;
    const tabs = tabsForJob(state.job);
    if (!tabs.some(tab => tab.id === tabId)) tabId = 'overview';
    state.activeTab = tabId;
    $$('[data-result-tab]', els.resultTabs).forEach(button => {
      const active = button.dataset.resultTab === tabId;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('tabindex', active ? '0' : '-1');
    });
    $$('[data-result-panel]', els.resultPanels).forEach(panel => {
      panel.classList.toggle('is-active', panel.dataset.resultPanel === tabId);
    });
    const panel = $(`[data-result-panel="${tabId}"]`, els.resultPanels);
    if (panel) {
      window.requestAnimationFrame(() => {
        initChartsIn(panel);
        state.charts.forEach(def => {
          if (def.instance && panel.contains(def.instance.getDom())) def.instance.resize();
        });
      });
    }
    if (updateHash) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#${tabId}`);
    }
    if (scroll) {
      const shell = $('.result-tabs-shell');
      if (shell) {
        const top = shell.getBoundingClientRect().top;
        if (top < 0 || window.scrollY > shell.offsetTop + 100) {
          shell.scrollIntoView({ behavior: 'smooth', block: 'start' });
          window.scrollBy({ top: -82, behavior: 'smooth' });
        }
      }
    }
  }

  function renderStats(job) {
    const stats = job.summary?.stats || [];
    const icons = {
      length: 'ruler',
      gc: 'pie-chart',
      orfs: 'scan-line',
      longest: 'route',
      mw: 'scale',
      pi: 'gauge',
      gravy: 'droplets'
    };
    return stats.slice(0, 4).map(stat => {
      const icon = icons[stat.key] || 'activity';
      const meter = stat.visual === 'meter' && Number.isFinite(Number(stat.meter))
        ? `<div class="stat-meter" title="${formatFlexible(stat.meter, 1)}%"><span style="width:${Math.max(0, Math.min(100, Number(stat.meter))).toFixed(1)}%"></span></div>`
        : '';
      const charge = stat.visual === 'charge' && Number.isFinite(Number(stat.charge))
        ? `<span class="stat-charge">pH 7 净电荷 ${Number(stat.charge) > 0 ? '+' : ''}${formatFlexible(stat.charge, 2)} e</span>`
        : '';
      return `<article class="stat-card" data-stat="${escapeHtml(stat.key)}">
        <div class="stat-top"><span class="stat-label">${escapeHtml(stat.label)}</span><span class="stat-icon">${I(icon)}</span></div>
        <div class="stat-value">${escapeHtml(stat.value)}${stat.unit ? `<span class="stat-unit">${escapeHtml(stat.unit)}</span>` : ''}</div>
        ${meter}${charge}
        <div class="stat-hint">${escapeHtml(stat.hint || '')}</div>
      </article>`;
    }).join('');
  }

  /* --------------------------------------------------------------------------
     Chart infrastructure
     -------------------------------------------------------------------------- */
  function getChartTheme() {
    const styles = window.getComputedStyle(document.documentElement);
    const token = name => styles.getPropertyValue(name).trim();
    return {
      surface: token('--surface'),
      ink: token('--ink'),
      soft: token('--ink-soft'),
      muted: token('--muted'),
      faint: token('--faint'),
      line: token('--line'),
      lineStrong: token('--line-strong'),
      accent: token('--accent'),
      accentStrong: token('--accent-strong'),
      warning: token('--warning'),
      s1: token('--series-1'),
      s2: token('--series-2'),
      s3: token('--series-3'),
      s4: token('--series-4'),
      s5: token('--series-5'),
      neutral: token('--neutral-data'),
      font: `'Manrope Variable', 'Microsoft YaHei', 'PingFang SC', sans-serif`
    };
  }

  function clampNumber(value, min, max) {
    return Math.max(min, Math.min(max, Number(value)));
  }

  function chartAria(description) {
    return { enabled: true, decal: { show: false }, label: { description } };
  }

  function makeAxisTooltip({ theme, xLabel = '位置', yLabel = '', valueSuffix = '', valueFormatter, titleFormatter }) {
    const formatValue = valueFormatter || (value => formatFlexible(value, 2));
    return {
      trigger: 'axis',
      confine: true,
      backgroundColor: theme.surface,
      borderColor: theme.line,
      borderWidth: 1,
      padding: 0,
      textStyle: { fontFamily: theme.font, color: theme.ink },
      extraCssText: 'box-shadow: 0 14px 35px -20px rgba(10,26,18,.4); border-radius: 8px; overflow: hidden;',
      axisPointer: {
        type: 'line',
        snap: true,
        lineStyle: { color: theme.lineStrong, width: 1, type: 'solid' }
      },
      formatter(params) {
        const first = Array.isArray(params) ? params[0] : params;
        if (!first) return '';
        const pair = Array.isArray(first.value) ? first.value : [first.axisValue, first.value];
        const x = pair[0];
        const y = pair[1];
        const title = titleFormatter ? titleFormatter(x) : `${xLabel} ${escapeHtml(formatFlexible(x, 0))}`;
        return `<div style="padding:9px 11px;min-width:136px;background:${theme.surface};font-family:${theme.font}">
          <div style="font-size:9px;color:${theme.muted};margin-bottom:5px;white-space:nowrap">${title}</div>
          <div style="display:flex;align-items:baseline;gap:7px;white-space:nowrap">
            <span style="display:inline-block;width:10px;height:2px;border-radius:2px;background:${theme.s1};align-self:center"></span>
            <span style="font-size:14px;line-height:1.2;font-weight:700;color:${theme.ink};font-variant-numeric:tabular-nums">${escapeHtml(formatValue(y))}${escapeHtml(valueSuffix)}</span>
            <span style="font-size:9px;color:${theme.muted}">${escapeHtml(yLabel)}</span>
          </div>
        </div>`;
      }
    };
  }

  function makeItemTooltip({ theme, renderer }) {
    return {
      trigger: 'item',
      confine: true,
      backgroundColor: theme.surface,
      borderColor: theme.line,
      borderWidth: 1,
      padding: 0,
      textStyle: { fontFamily: theme.font, color: theme.ink },
      extraCssText: 'box-shadow: 0 14px 35px -20px rgba(10,26,18,.4); border-radius: 8px; overflow: hidden;',
      formatter: params => `<div style="padding:9px 11px;min-width:136px;background:${theme.surface};font-family:${theme.font}">${renderer(params, theme)}</div>`
    };
  }

  function baseValueAxis(theme, overrides = {}) {
    return {
      type: 'value',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: theme.muted, fontSize: 10, fontFamily: theme.font },
      splitLine: { show: true, lineStyle: { color: theme.line, width: 1, type: 'solid' } },
      ...overrides
    };
  }

  function baseCategoryAxis(theme, overrides = {}) {
    return {
      type: 'category',
      axisLine: { lineStyle: { color: theme.line } },
      axisTick: { show: false },
      axisLabel: { color: theme.soft, fontSize: 10, fontFamily: theme.font },
      ...overrides
    };
  }

  function baseValueXAxis(theme, overrides = {}) {
    return {
      type: 'value',
      boundaryGap: false,
      axisLine: { lineStyle: { color: theme.line } },
      axisTick: { show: false },
      axisLabel: { color: theme.muted, fontSize: 10, fontFamily: theme.font },
      splitLine: { show: false },
      ...overrides
    };
  }

  function chartTextStyle(theme) {
    return { fontFamily: theme.font, color: theme.ink };
  }

  function renderChartCard({ id, kicker = 'LIVE DATA', title, subtitle = '', controls = '', height = 280, note = '' }) {
    return `<section class="chart-card" id="${escapeHtml(id)}-card">
      <div class="card-head">
        <div class="card-title-wrap">
          <span class="card-kicker">${escapeHtml(kicker)}</span>
          <h3 class="card-title">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="card-sub">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <div class="card-tools">
          ${controls}
          <button class="tool-button" type="button" data-chart-table="${escapeHtml(id)}" aria-expanded="false" aria-controls="${escapeHtml(id)}-table">${I('table-2')} 数据表</button>
        </div>
      </div>
      <div class="chart-holder">
        <div class="chart js-chart" id="${escapeHtml(id)}" data-chart-id="${escapeHtml(id)}" style="height:${Number(height)}px"></div>
      </div>
      ${note ? `<p class="chart-note">${escapeHtml(note)}</p>` : ''}
      <div class="chart-table" id="${escapeHtml(id)}-table" hidden></div>
    </section>`;
  }

  function registerChart(id, buildOption, tableFactory) {
    state.charts.set(id, { id, buildOption, tableFactory, instance: null, observer: null });
  }

  function initChartsIn(root) {
    if (!window.echarts) return;
    $$('.js-chart', root).forEach(container => {
      const id = container.dataset.chartId;
      const def = state.charts.get(id);
      if (!def || def.instance) return;
      if (!container.clientWidth || container.clientHeight < 40) return;
      try {
        const instance = window.echarts.init(container, null, { renderer: 'canvas' });
        const option = def.buildOption();
        if (!option) {
          container.innerHTML = '<div class="chart-empty">当前数据不足以绘制图表。</div>';
          return;
        }
        instance.setOption(option);
        if (typeof ResizeObserver !== 'undefined') {
          const observer = new ResizeObserver(debounce(() => instance.resize(), 80));
          observer.observe(container);
          def.observer = observer;
        }
        def.instance = instance;
      } catch (error) {
        console.error('Chart initialization failed', id, error);
        container.innerHTML = '<div class="chart-empty">图表暂时无法显示，请展开数据表查看数值。</div>';
      }
    });
  }

  function teardownCharts() {
    state.charts.forEach(def => {
      try { def.observer?.disconnect(); } catch { /* ignore */ }
      try { def.instance?.dispose(); } catch { /* ignore */ }
    });
    state.charts.clear();
  }

  function refreshChartTheme() {
    state.charts.forEach(def => {
      if (!def.instance) return;
      try {
        const option = def.buildOption();
        if (option) def.instance.setOption(option, true);
      } catch (error) {
        console.error('Unable to update chart theme', error);
      }
    });
  }

  function refreshChart(id) {
    const def = state.charts.get(id);
    if (!def) return;
    if (def.instance) {
      try {
        const option = def.buildOption();
        if (option) def.instance.setOption(option, true);
        def.instance.resize();
      } catch (error) {
        console.error('Unable to refresh chart', error);
      }
    }
    const table = document.getElementById(`${id}-table`);
    if (table && !table.hidden) buildChartTable(table, def);
  }

  function buildChartTable(container, def) {
    const data = def.tableFactory?.();
    if (!data) return;
    container.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'chart-table-head';
    const title = document.createElement('span');
    title.className = 'chart-table-title';
    title.textContent = data.title || '图表数据';
    const count = document.createElement('span');
    count.className = 'chart-table-title';
    count.textContent = `${formatNumber(data.rows?.length || 0)} 行`;
    head.append(title, count);
    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    const table = document.createElement('table');
    table.className = 'data-table';
    const caption = document.createElement('caption');
    caption.className = 'sr-only';
    caption.textContent = data.title || '图表数据';
    table.appendChild(caption);
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const column of data.columns || []) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = column.label;
      if (column.numeric) th.className = 'num';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const row of data.rows || []) {
      const tr = document.createElement('tr');
      row.forEach((value, index) => {
        const td = document.createElement('td');
        td.textContent = String(value ?? '—');
        if (data.columns?.[index]?.numeric) td.className = 'num';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    container.append(head, scroll);
    if (data.caption) {
      const captionEl = document.createElement('p');
      captionEl.className = 'chart-note';
      captionEl.textContent = data.caption;
      container.appendChild(captionEl);
    }
  }

  function updateChartTableIfOpen(id) {
    const def = state.charts.get(id);
    const table = document.getElementById(`${id}-table`);
    if (def && table && !table.hidden) buildChartTable(table, def);
  }

  /* --------------------------------------------------------------------------
     Chart option builders
     -------------------------------------------------------------------------- */
  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return `rgba(42,120,214,${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function areaGradient(hex) {
    if (!window.echarts) return hexToRgba(hex, 0.1);
    return new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: hexToRgba(hex, 0.2) },
      { offset: 1, color: hexToRgba(hex, 0.012) }
    ]);
  }

  function getWindowData(job) {
    const windows = job.windows || [];
    if (!windows.length) return null;
    return windows[clampNumber(state.selectedWindow, 0, windows.length - 1)] || windows[0];
  }

  function sumRange(points) {
    const values = (points || []).map(point => Number(point[1])).filter(Number.isFinite);
    if (!values.length) return { mean: null, min: null, max: null };
    return {
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      min: Math.min(...values),
      max: Math.max(...values)
    };
  }

  function gcChartOption(job) {
    const theme = getChartTheme();
    const windowData = getWindowData(job);
    if (!windowData?.gc?.length) return null;
    const unit = job.molecule?.unit || 'bp';
    const range = sumRange(windowData.gc);
    return {
      animationDuration: 420,
      animationDurationUpdate: 220,
      textStyle: chartTextStyle(theme),
      aria: chartAria(`GC 含量沿序列分布的折线图，${windowData.window} ${unit} 滑动窗口，均值 ${formatFlexible(range.mean, 1)}%。`),
      grid: { left: 43, right: 23, top: 19, bottom: 34 },
      tooltip: makeAxisTooltip({
        theme,
        yLabel: 'GC 含量',
        valueSuffix: '%',
        valueFormatter: value => formatFlexible(value, 1),
        titleFormatter: value => `序列位置 ${formatNumber(value)} ${unit}`
      }),
      xAxis: baseValueXAxis(theme, {
        min: 1,
        max: job.molecule.length,
        axisLabel: { color: theme.muted, fontSize: 10, formatter: value => compactNumber(value) }
      }),
      yAxis: baseValueAxis(theme, {
        min: 0,
        max: 100,
        interval: 25,
        axisLabel: { color: theme.muted, fontSize: 10, formatter: '{value}%' }
      }),
      series: [{
        name: 'GC 含量',
        type: 'line',
        data: windowData.gc,
        showSymbol: false,
        smooth: false,
        connectNulls: true,
        lineStyle: { width: 2, color: theme.s1 },
        itemStyle: { color: theme.s1 },
        areaStyle: { color: areaGradient(theme.s1) },
        emphasis: { focus: 'series' }
      }]
    };
  }

  function gcTable(job) {
    const windowData = getWindowData(job);
    if (!windowData?.gc?.length) return null;
    const unit = job.molecule?.unit || 'bp';
    return {
      title: `GC 含量数据 · ${windowData.window} ${unit} 窗口`,
      columns: [
        { label: `位置 (${unit})` },
        { label: 'GC 含量 (%)', numeric: true }
      ],
      rows: windowData.gc.map(point => [formatNumber(point[0]), formatFlexible(point[1], 2)])
    };
  }

  function chargeChartOption(protein) {
    const theme = getChartTheme();
    const data = protein?.chargeCurve || [];
    if (!data.length) return null;
    const values = data.map(point => Number(point[1])).filter(Number.isFinite);
    const pI = Number(protein?.rawProperties?.pI);
    const dataMin = Math.min(...values);
    const dataMax = Math.max(...values);
    const span = Math.max(1, dataMax - dataMin);
    const step = span > 120 ? 25 : span > 60 ? 20 : span > 30 ? 10 : span > 12 ? 5 : span > 5 ? 2 : 1;
    const min = Math.min(-step, Math.floor(dataMin / step) * step);
    const max = Math.max(step, Math.ceil(dataMax / step) * step);
    return {
      animationDuration: 420,
      textStyle: chartTextStyle(theme),
      aria: chartAria(`蛋白质净电荷随 pH 变化的折线图，理论等电点 ${formatFlexible(pI, 2)}。`),
      grid: { left: 43, right: 24, top: 22, bottom: 34 },
      tooltip: makeAxisTooltip({
        theme,
        yLabel: '净电荷',
        valueSuffix: ' e',
        valueFormatter: value => formatFlexible(value, 2),
        titleFormatter: value => `pH ${formatFlexible(value, 2)}`
      }),
      xAxis: baseValueXAxis(theme, {
        min: 0,
        max: 14,
        interval: 2,
        axisLabel: { color: theme.muted, fontSize: 10, formatter: value => `pH ${value}` }
      }),
      yAxis: baseValueAxis(theme, {
        min,
        max,
        interval: step
      }),
      series: [{
        name: '净电荷',
        type: 'line',
        data,
        showSymbol: false,
        smooth: false,
        lineStyle: { width: 2, color: theme.s1 },
        itemStyle: { color: theme.s1 },
        areaStyle: { color: areaGradient(theme.s1) },
        markLine: Number.isFinite(pI) ? {
          silent: true,
          symbol: 'none',
          lineStyle: { color: theme.accent, width: 1.2, type: 'solid' },
          label: {
            formatter: `pI ${formatFlexible(pI, 2)}`,
            position: 'insideEndTop',
            rotate: 0,
            color: theme.soft,
            fontSize: 10,
            fontFamily: theme.font,
            backgroundColor: theme.surface,
            padding: [2, 4],
            borderRadius: 3
          },
          data: [{ xAxis: pI }]
        } : undefined
      }]
    };
  }

  function chargeTable(protein) {
    const data = protein?.chargeCurve || [];
    if (!data.length) return null;
    return {
      title: '净电荷随 pH 变化',
      columns: [
        { label: 'pH' },
        { label: '净电荷 (e)', numeric: true }
      ],
      rows: data.map(point => [formatFlexible(point[0], 2), formatFlexible(point[1], 3)])
    };
  }

  function hydropathyChartOption(protein) {
    const theme = getChartTheme();
    const data = protein?.hydropathy?.points || [];
    if (!data.length) return null;
    const regions = protein?.hydropathy?.regions || [];
    return {
      animationDuration: 420,
      textStyle: chartTextStyle(theme),
      aria: chartAria(`蛋白质 Kyte-Doolittle 疏水性分布折线图，9 残基窗口，阈值 1.6。`),
      grid: { left: 43, right: 23, top: 25, bottom: 34 },
      tooltip: makeAxisTooltip({
        theme,
        yLabel: 'KD 疏水性',
        valueFormatter: value => formatFlexible(value, 2),
        titleFormatter: value => `残基位置 ${formatNumber(value)}`
      }),
      xAxis: baseValueXAxis(theme, {
        min: 1,
        max: protein.length,
        axisLabel: { color: theme.muted, fontSize: 10, formatter: value => compactNumber(value) }
      }),
      yAxis: baseValueAxis(theme, {
        min: -4.5,
        max: 4.5,
        splitNumber: 6
      }),
      series: [{
        name: 'KD 疏水性',
        type: 'line',
        data,
        showSymbol: false,
        smooth: false,
        lineStyle: { width: 2, color: theme.s1 },
        itemStyle: { color: theme.s1 },
        areaStyle: { color: areaGradient(theme.s1) },
        markArea: regions.length ? {
          silent: true,
          itemStyle: { color: theme.s4, opacity: 0.12 },
          data: regions.map(region => [{ xAxis: region.start }, { xAxis: region.end }])
        } : undefined,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { color: theme.s4, width: 1, type: 'dashed', opacity: 0.9 },
          label: {
            formatter: '阈值 1.6',
            position: 'insideStartTop',
            color: theme.muted,
            fontSize: 9,
            fontFamily: theme.font
          },
          data: [{ yAxis: 1.6 }]
        }
      }]
    };
  }

  function hydropathyTable(protein) {
    const data = protein?.hydropathy?.points || [];
    if (!data.length) return null;
    return {
      title: 'Kyte–Doolittle 疏水性数据',
      columns: [
        { label: '残基位置' },
        { label: 'KD 疏水性', numeric: true }
      ],
      rows: data.map(point => [formatNumber(point[0]), formatFlexible(point[1], 2)])
    };
  }

  function aaCompositionChartOption(composition) {
    const theme = getChartTheme();
    const rows = [...(composition?.counts || [])]
      .filter(entry => entry.count > 0)
      .sort((a, b) => b.pct - a.pct);
    if (!rows.length) return null;
    const maxPct = Math.max(...rows.map(entry => Number(entry.pct) || 0), 1);
    const labels = rows.map(entry => `${entry.key} · ${(entry.label || '').split('·')[1]?.trim() || ''}`);
    const data = rows.map((entry, index) => ({
      value: entry.pct,
      itemStyle: { color: theme.s1 },
      label: {
        show: index < 2,
        position: 'right',
        formatter: `${formatFlexible(entry.pct, 1)}%`,
        color: theme.soft,
        fontSize: 9,
        fontFamily: theme.font
      }
    }));
    return {
      animationDuration: 420,
      textStyle: chartTextStyle(theme),
      aria: chartAria('氨基酸组成横向柱状图，按出现百分比排序。'),
      grid: { left: 72, right: 38, top: 12, bottom: 31 },
      tooltip: makeItemTooltip({
        theme,
        renderer: params => {
          const entry = rows[params.dataIndex];
          if (!entry) return '';
          return `<div style="font-size:9px;color:${theme.muted};margin-bottom:5px">${escapeHtml(entry.name)} · ${escapeHtml(entry.groupName || '')}</div>
            <div style="display:flex;align-items:baseline;gap:7px"><span style="font-size:14px;font-weight:700;color:${theme.ink}">${escapeHtml(formatFlexible(entry.pct, 2))}%</span><span style="font-size:9px;color:${theme.muted}">${formatNumber(entry.count)} 个残基</span></div>`;
        }
      }),
      xAxis: baseValueAxis(theme, {
        min: 0,
        max: Math.ceil(maxPct * 1.15),
        axisLabel: { color: theme.muted, fontSize: 10, formatter: '{value}%' }
      }),
      yAxis: baseCategoryAxis(theme, {
        data: labels,
        inverse: true,
        axisLine: { show: false },
        axisLabel: { color: theme.soft, fontSize: 10, fontFamily: theme.font }
      }),
      series: [{
        type: 'bar',
        data,
        barWidth: 9,
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        emphasis: { itemStyle: { color: theme.accent } }
      }]
    };
  }

  function aaCompositionTable(composition) {
    const rows = [...(composition?.counts || [])].sort((a, b) => b.pct - a.pct);
    return {
      title: '氨基酸组成',
      columns: [
        { label: '残基' },
        { label: '名称' },
        { label: '类别' },
        { label: '数量', numeric: true },
        { label: '占比 (%)', numeric: true }
      ],
      rows: rows.map(entry => [
        `${entry.key} · ${(entry.label || '').split('·')[1]?.trim() || ''}`,
        entry.name || '',
        entry.groupName || '其他',
        formatNumber(entry.count),
        formatFlexible(entry.pct, 2)
      ])
    };
  }

  function codonChartOption(codonUsage) {
    const theme = getChartTheme();
    const rows = (codonUsage?.top || []).slice(0, 14);
    if (!rows.length) return null;
    const labels = rows.map(entry => `${entry.codon} · ${entry.aaLabel}`);
    const max = Math.max(...rows.map(entry => Number(entry.frequency) || 0), 1);
    const data = rows.map((entry, index) => ({
      value: entry.frequency,
      itemStyle: { color: index === 0 ? theme.accent : theme.s1 },
      label: {
        show: index < 2,
        position: 'right',
        formatter: formatFlexible(entry.frequency, 1),
        color: theme.soft,
        fontSize: 9,
        fontFamily: theme.font
      }
    }));
    return {
      animationDuration: 420,
      textStyle: chartTextStyle(theme),
      aria: chartAria('密码子使用频率横向柱状图，显示最常出现的密码子。'),
      grid: { left: 76, right: 37, top: 12, bottom: 32 },
      tooltip: makeItemTooltip({
        theme,
        renderer: params => {
          const entry = rows[params.dataIndex];
          if (!entry) return '';
          return `<div style="font-size:9px;color:${theme.muted};margin-bottom:5px">${escapeHtml(entry.codon)} · ${escapeHtml(entry.aaLabel)}</div>
            <div style="display:flex;align-items:baseline;gap:7px"><span style="font-size:14px;font-weight:700;color:${theme.ink}">${formatFlexible(entry.frequency, 2)}</span><span style="font-size:9px;color:${theme.muted}">每千密码子 · ${formatNumber(entry.count)} 次</span></div>
            <div style="font-size:8px;color:${theme.faint};margin-top:3px">RSCU ${formatFlexible(entry.rscu, 2)}</div>`;
        }
      }),
      xAxis: baseValueAxis(theme, {
        min: 0,
        max: Math.ceil(max * 1.15),
        axisLabel: { color: theme.muted, fontSize: 10, formatter: '{value}' }
      }),
      yAxis: baseCategoryAxis(theme, {
        data: labels,
        inverse: true,
        axisLine: { show: false },
        axisLabel: { color: theme.soft, fontSize: 10, fontFamily: theme.font }
      }),
      series: [{
        type: 'bar',
        data,
        barWidth: 10,
        itemStyle: { borderRadius: [0, 4, 4, 0] },
        emphasis: { itemStyle: { color: theme.accent } }
      }]
    };
  }

  function codonTable(codonUsage) {
    const rows = (codonUsage?.entries || [])
      .filter(entry => entry.count > 0)
      .sort((a, b) => b.frequency - a.frequency);
    return {
      title: '密码子使用数据',
      columns: [
        { label: '密码子' },
        { label: '氨基酸' },
        { label: '次数', numeric: true },
        { label: '每千密码子', numeric: true },
        { label: 'RSCU', numeric: true }
      ],
      rows: rows.map(entry => [entry.codon, entry.aaLabel, formatNumber(entry.count), formatFlexible(entry.frequency, 2), formatFlexible(entry.rscu, 3)])
    };
  }

  /* --------------------------------------------------------------------------
     Overview panel
     -------------------------------------------------------------------------- */
  function residueClass(char, type) {
    if (type === 'protein') {
      if (char === '*') return 'aa-stop';
      for (const [group, set] of Object.entries(AA_GROUP_MEMBERS)) {
        if (set.has(char)) return `aa-${group}`;
      }
      return 'aa-other';
    }
    const nt = char.toUpperCase();
    if (nt === 'A') return 'nt-a';
    if (nt === 'T') return 'nt-t';
    if (nt === 'U') return 'nt-u';
    if (nt === 'G') return 'nt-g';
    if (nt === 'C') return 'nt-c';
    return 'nt-n';
  }

  function sequencePreviewMarkup(sequence, type, limit = 240) {
    const shown = sequence.slice(0, limit);
    let result = '';
    for (let i = 0; i < shown.length; i += 1) {
      const char = shown[i];
      result += `<span class="seq-cell ${residueClass(char, type)}">${escapeHtml(char)}</span>`;
      if ((i + 1) % 60 === 0 && i < shown.length - 1) result += '<br>';
    }
    if (sequence.length > limit) result += `<span class="muted"> …</span>`;
    return result;
  }

  function compositionLegendItems(type, job) {
    if (type === 'protein') {
      const composition = job.protein?.composition?.groups || [];
      return composition.map(group => ({
        label: group.short || group.name,
        color: group.color,
        value: `${formatFlexible(group.pct, 1)}%`
      }));
    }
    return (job.composition?.counts || []).map(entry => ({
      label: entry.key,
      color: entry.color,
      value: `${formatFlexible(entry.pct, 1)}%`
    }));
  }

  function renderOverviewPanel(panel, job) {
    const protein = isProteinJob(job);
    const overrideProtein = job.protein;
    const chartId = protein ? 'overview-charge' : 'overview-gc';
    let chartMarkup = '';
    let chartHasData = false;

    if (protein && overrideProtein?.chargeCurve?.length) {
      chartHasData = true;
      chartMarkup = renderChartCard({
        id: chartId,
        kicker: 'MOLECULAR PROFILE',
        title: '净电荷随 pH 变化',
        subtitle: `理论等电点 pI ${formatFlexible(overrideProtein.rawProperties?.pI, 2)} · pH 7 净电荷 ${formatFlexible(overrideProtein.rawProperties?.chargeAt7, 2)} e`,
        controls: '',
        height: 271,
        note: '基于平均 pKa 的 Henderson–Hasselbalch 近似；绿色竖线为理论等电点，实际值随缓冲环境变化。'
      });
      registerChart(chartId, () => chargeChartOption(overrideProtein), () => chargeTable(overrideProtein));
    } else if (!protein && (job.windows?.length)) {
      chartHasData = true;
      const selected = getWindowData(job) || job.windows[0];
      const unit = job.molecule?.unit || 'bp';
      const range = sumRange(selected.gc);
      const controls = `<div class="segmented" data-window-control role="group" aria-label="GC 窗口大小">${job.windows.map((windowData, index) =>
        `<button type="button" data-window-index="${index}" class="${index === state.selectedWindow ? 'is-active' : ''}" aria-pressed="${index === state.selectedWindow}" title="窗口 ${formatNumber(windowData.window)} ${unit}">${escapeHtml(windowData.label)}</button>`
      ).join('')}</div>`;
      chartMarkup = renderChartCard({
        id: chartId,
        kicker: 'SEQUENCE LANDSCAPE',
        title: 'GC 含量景观',
        subtitle: '',
        controls,
        height: 271,
        note: 'GC 含量仅使用 A/C/G/T(U) 计算；模糊碱基不纳入分母。窗口越大，曲线越平滑。'
      });
      registerChart(chartId, () => gcChartOption(job), () => gcTable(job));
    }

    const previewSequence = sequencePreviewMarkup(job.sequence, protein ? 'protein' : job.molecule.type, 240);
    const legend = compositionLegendItems(protein ? 'protein' : 'nucleic', job);
    const compositionSource = protein
      ? (job.protein?.composition?.groups || [])
      : (job.composition?.counts || []);
    const compositionTotal = compositionSource.reduce((sum, entry) => sum + (Number(entry.count) || 0), 0) || 1;
    const compositionRail = compositionSource
      .filter(entry => entry.count > 0)
      .map(entry => {
        const percent = (Number(entry.count) / compositionTotal) * 100;
        return `<span class="comp-seg data-${escapeHtml(entry.color || 'neutral')}" style="flex:${Math.max(percent, 0.2)} 1 0" title="${escapeHtml(entry.label || entry.name)} ${formatFlexible(percent, 1)}%"></span>`;
      }).join('');
    const compositionList = compositionSource
      .filter(entry => entry.count > 0)
      .map(entry => `<span class="comp-item"><i class="comp-dot data-${escapeHtml(entry.color || 'neutral')}"></i><span class="comp-name">${escapeHtml(entry.label || entry.name)}</span><span class="comp-value">${formatFlexible(entry.pct, 1)}%</span></span>`)
      .join('');

    const qualityOrdered = [...(job.quality || [])].sort((a, b) => {
      const rank = { warn: 0, pass: 1, info: 2 };
      return (rank[a.state] ?? 3) - (rank[b.state] ?? 3);
    }).slice(0, 3);
    const qualityMarkup = qualityOrdered.map(item => {
      const stateClass = item.state === 'warn' ? 'is-warn' : item.state === 'pass' ? 'is-pass' : 'is-info';
      const icon = item.state === 'warn' ? 'alert-triangle' : item.state === 'pass' ? 'check' : 'info';
      return `<div class="quality-row">
        <span class="quality-mark ${stateClass}">${I(icon)}</span>
        <div class="quality-body"><strong>${escapeHtml(item.label)}</strong><span>${escapeHtml(item.detail)}</span></div>
      </div>`;
    }).join('');

    const quickRows = [];
    if (protein) {
      quickRows.push(['scale', '理论分子量', `${formatFlexible((overrideProtein?.rawProperties?.molecularWeight || 0) / 1000, 2)} kDa`]);
      quickRows.push(['droplets', 'GRAVY', formatFlexible(overrideProtein?.rawProperties?.gravy, 3)]);
      quickRows.push(['target', '基序命中', `${formatNumber(overrideProtein?.motifs?.length || 0)} 个`]);
      quickRows.push(['activity', '疏水候选区', `${formatNumber(overrideProtein?.hydrophobicRegions?.length || 0)} 个`]);
    } else {
      quickRows.push(['scan-line', '完整 ORF', `${formatNumber(job.orfs?.complete || 0)} 个`]);
      quickRows.push(['route', job.orfs?.longest ? (job.orfs.longest.complete ? '最长完整 ORF' : '最长开放 ORF') : '最长 ORF', job.orfs?.longest ? `${formatNumber(job.orfs.longest.aaLength)} aa · ${job.orfs.longest.strand} 链` : '未找到']);
      if (job.protein?.rawProperties) {
        quickRows.push(['gauge', '推定蛋白 pI', formatFlexible(job.protein.rawProperties.pI, 2)]);
        quickRows.push(['droplets', '推定蛋白 GRAVY', formatFlexible(job.protein.rawProperties.gravy, 3)]);
      } else {
        quickRows.push(['droplets', 'GC skew', formatFlexible(job.composition?.gcSkew, 3)]);
        quickRows.push(['circle-help', '模糊碱基', formatNumber(job.composition?.totals?.ambiguous || 0)]);
      }
    }
    const quickMarkup = quickRows.map(([icon, key, value]) =>
      `<div class="quick-row"><span class="quick-key">${I(icon)}${escapeHtml(key)}</span><span class="quick-value">${escapeHtml(value)}</span></div>`
    ).join('');

    const subtitle = job.summary?.subtitle || `${formatNumber(job.molecule?.length)} ${job.molecule?.unit || ''}`;
    const insights = (job.summary?.insights || []).slice(0, 3);
    const badges = (job.summary?.badges || []).map(badge => {
      const tone = ['good', 'warning', 'info'].includes(badge.tone) ? badge.tone : '';
      return `<span class="badge ${tone}">${escapeHtml(badge.label)}</span>`;
    }).join('');

    const windowUnit = job.molecule?.unit || 'bp';
    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">AT A GLANCE</span><h2>序列概览</h2><p>先看组成与结构，再沿着具体证据向下阅读。</p></div>
      <div class="panel-actions"><button class="button button-ghost button-small" type="button" data-goto-tab="report">${I('file-text')} 查看报告</button></div>
    </div>
    <div class="overview-grid">
      <div class="overview-main">
        <article class="insight-card">
          <div class="insight-art" aria-hidden="true">
            <svg viewBox="0 0 140 140" fill="none">
              <circle cx="70" cy="70" r="50" stroke="rgba(124,236,198,.42)" stroke-width="1"/>
              <circle cx="70" cy="70" r="33" stroke="rgba(124,236,198,.26)" stroke-width="1" stroke-dasharray="3 5"/>
              <path d="M49 27c32 19 32 41 0 60s-32 41 0 60M91 27c-32 19-32 41 0 60s32 41 0 60M53 44h34M47 62h46M47 83h46M53 102h34" stroke="rgba(147,248,214,.7)" stroke-width="1.4" stroke-linecap="round"/>
              <circle cx="111" cy="43" r="3.5" fill="#5ee0b4"/>
            </svg>
          </div>
          <span class="insight-label">HELIXLAB SUMMARY</span>
          <h3 class="insight-title">${escapeHtml(job.summary?.headline || '序列分析已完成。')}</h3>
          <p class="insight-lead">${escapeHtml(subtitle)}</p>
          <ul class="insight-points">${insights.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
          <div class="insight-badges">${badges}</div>
        </article>
        ${chartMarkup || `<article class="chart-card"><div class="chart-empty">没有可用于绘图的组成数据。</div></article>`}
        <article class="card preview-card">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">SEQUENCE PREVIEW</span><h3 class="card-title">序列速览</h3><p class="card-sub">${escapeHtml(typeLabel(job))} · ${formatNumber(job.molecule?.length)} ${escapeHtml(job.molecule?.unit || '')}</p></div><button class="icon-text" type="button" data-goto-tab="sequence">打开序列浏览器 ${I('arrow-right')}</button></div>
          <div class="preview-sequence">${previewSequence}</div>
          <div class="preview-footer">
            <div class="preview-legend">${legend.map(item => `<span class="legend-key"><i class="legend-dot ${item.color === 's4' ? 'data-s4' : `data-${escapeHtml(item.color)}`}"></i>${escapeHtml(item.label)}</span>`).join('')}</div>
            <span>前 ${formatNumber(Math.min(240, job.molecule?.length || 0))} 个字符</span>
          </div>
        </article>
      </div>
      <aside class="overview-side">
        <article class="card comp-card">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">${protein ? 'AMINO ACID CLASSES' : 'BASE COMPOSITION'}</span><h3 class="card-title">组成构成</h3></div><span class="card-sub">${protein ? '侧链性质分组' : '全长占比'}</span></div>
          <div class="comp-rail">${compositionRail}</div>
          <div class="comp-list">${compositionList}</div>
          <div class="comp-foot">
            ${protein ? `<span>有效残基 <strong>${formatNumber(job.protein?.composition?.totals?.valid)} aa</strong></span><span>非标准 <strong>${formatNumber(job.protein?.composition?.totals?.nonstandard || 0)}</strong></span>` :
              `<span>GC 含量 <strong>${formatFlexible(job.composition?.gc?.percent, 2)}%</strong></span><span>${job.molecule.type === 'rna' ? 'AU' : 'AT'} <strong>${formatFlexible(job.composition?.at?.percent, 2)}%</strong></span>`}
          </div>
        </article>
        <article class="card quality-card">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">QUALITY FLAGS</span><h3 class="card-title">质量标记</h3></div><span class="card-sub">${formatNumber(qualityOrdered.length)} 项</span></div>
          <div class="quality-list">${qualityMarkup || '<p class="card-sub">暂无质量标记。</p>'}</div>
        </article>
        <article class="card card-pad quick-card">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">KEY READOUTS</span><h3 class="card-title">关键读数</h3></div><button class="copy-button" type="button" data-goto-tab="biophys">详情 ${I('chevron-right')}</button></div>
          <div class="quick-list">${quickMarkup}</div>
        </article>
      </aside>
    </div>`;

    const windowLabel = getWindowData(job);
    const sub = panel.querySelector('.chart-card .card-sub');
    if (!protein && windowLabel && chartHasData) {
      const range = sumRange(windowLabel.gc);
      if (sub) sub.innerHTML = `<span id="overview-window-label">窗口 ${formatNumber(windowLabel.window)} ${escapeHtml(windowUnit)} · 步长 ${formatNumber(windowLabel.step)}</span> · 均值 <strong id="overview-gc-mean">${formatFlexible(range.mean, 1)}%</strong> · 范围 ${formatFlexible(range.min, 1)}–${formatFlexible(range.max, 1)}%`;
    }

    $$('[data-window-index]', panel).forEach(button => {
      button.addEventListener('click', () => {
        state.selectedWindow = Number(button.dataset.windowIndex);
        $$('[data-window-index]', panel).forEach(btn => {
          const active = btn === button;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const selected = getWindowData(job);
        const range = sumRange(selected?.gc);
        if (sub && selected) {
          sub.innerHTML = `<span id="overview-window-label">窗口 ${formatNumber(selected.window)} ${escapeHtml(windowUnit)} · 步长 ${formatNumber(selected.step)}</span> · 均值 <strong id="overview-gc-mean">${formatFlexible(range.mean, 1)}%</strong> · 范围 ${formatFlexible(range.min, 1)}–${formatFlexible(range.max, 1)}%`;
        }
        refreshChart(chartId);
      });
    });
  }

  /* --------------------------------------------------------------------------
     Sequence browser and restriction map
     -------------------------------------------------------------------------- */
  function renderSequencePanel(panel, job) {
    const protein = isProteinJob(job);
    let aaSection = '';
    if (protein && job.protein?.composition) {
      const chartId = 'aa-composition';
      const composition = job.protein.composition;
      const groups = composition.groups || [];
      const groupTotal = groups.reduce((sum, group) => sum + group.count, 0) || 1;
      const side = `<article class="card aa-group-card">
        <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">SIDE-CHAIN CLASSES</span><h3 class="card-title">残基类别构成</h3></div><span class="card-sub">${formatNumber(composition.totals?.valid)} aa</span></div>
        <div class="comp-rail">${groups.map(group => `<span class="comp-seg data-${escapeHtml(group.color)}" style="flex:${Math.max(group.pct, 0.2)} 1 0" title="${escapeHtml(group.name)} ${formatFlexible(group.pct, 1)}%"></span>`).join('')}</div>
        <div class="comp-list">${groups.map(group => `<span class="comp-item"><i class="comp-dot data-${escapeHtml(group.color)}"></i><span class="comp-name">${escapeHtml(group.name)}</span><span class="comp-value">${formatFlexible(group.pct, 1)}%</span></span>`).join('')}</div>
        <div class="comp-foot"><span>标准残基 <strong>${formatNumber(composition.totals?.valid)}</strong></span><span>非标准 <strong>${formatNumber(composition.totals?.nonstandard || 0)}</strong></span></div>
      </article>
      <article class="card card-pad">
        <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">HOW TO READ</span><h3 class="card-title">读取这张图谱</h3></div></div>
        <p class="card-sub" style="line-height:1.7;margin-top:8px">横条按氨基酸出现频率排序。颜色只是序列字符上的性质标记，不代表数量大小。</p>
        <div class="quick-list" style="margin-top:9px">
          <div class="quick-row"><span class="quick-key">${I('gauge')}理论 pI</span><span class="quick-value">${formatFlexible(job.protein.rawProperties?.pI, 2)}</span></div>
          <div class="quick-row"><span class="quick-key">${I('scale')}分子量</span><span class="quick-value">${formatFlexible((job.protein.rawProperties?.molecularWeight || 0) / 1000, 2)} kDa</span></div>
          <div class="quick-row"><span class="quick-key">${I('target')}基序命中</span><span class="quick-value">${formatNumber(job.protein.motifs?.length || 0)}</span></div>
        </div>
      </article>`;
      aaSection = `<div class="aa-chart-layout">
        <div>${renderChartCard({
          id: chartId,
          kicker: 'AMINO ACID PROFILE',
          title: '氨基酸组成',
          subtitle: '按出现频率排序 · 每一条对应一个标准残基',
          height: 500,
          note: '组成百分比以有效氨基酸残基为分母。悬停柱条可查看计数；也可展开数据表。'
        })}</div>
        <aside class="aa-chart-side">${side}</aside>
      </div>`;
      registerChart(chartId, () => aaCompositionChartOption(composition), () => aaCompositionTable(composition));
    }

    let restrictionSection = '';
    if (!protein) {
      restrictionSection = renderRestrictionMarkup(job);
    }

    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">${protein ? 'RESIDUE MAP' : 'SEQUENCE EXPLORER'}</span><h2>${protein ? '氨基酸图谱' : '序列浏览器'}</h2><p>${protein ? '以颜色区分侧链性质，逐段查看整条蛋白质序列。' : '逐段浏览碱基，搜索并定位任何片段；酶切位点单独标记。'}</p></div>
      <div class="panel-actions"><a class="button button-ghost button-small" href="/api/jobs/${encodeURIComponent(job.jobId)}/sequence.fasta">${I('download')} FASTA</a></div>
    </div>
    ${aaSection}
    ${buildViewerMarkup(job)}
    ${restrictionSection}`;

    bindViewer(panel, job);
    if (!protein) bindRestriction(panel, job);
    updateViewer(job);
  }

  function buildViewerMarkup(job) {
    const protein = isProteinJob(job);
    const legends = protein
      ? [
        ['s1', '疏水 / 非极性'],
        ['s2', '极性不带电'],
        ['s3', '酸性'],
        ['s4', '碱性'],
        ['neutral', '其他 / 终止']
      ]
      : [
        ['s1', 'A'],
        ['s2', job.molecule.type === 'rna' ? 'U' : 'T'],
        ['s3', 'G'],
        ['s4', 'C'],
        ['neutral', 'N / 模糊']
      ];
    return `<article class="card viewer-card" data-viewer-card>
      <div class="viewer-toolbar">
        <div class="card-title-wrap">
          <span class="card-kicker">SEQUENCE READER</span>
          <h3 class="card-title">逐字符查看</h3>
          <div class="viewer-title-meta"><span>${formatNumber(job.molecule?.length)} ${escapeHtml(job.molecule?.unit || '')}</span><span>·</span><span>每行 60 字符</span><span>·</span><span>每页 600 字符</span></div>
        </div>
        <div class="viewer-tools">
          <label class="search-field" aria-label="在序列中搜索">
            ${I('search')}
            <input id="viewer-search" type="search" autocomplete="off" spellcheck="false" placeholder="搜索片段…" title="输入后按 Enter 跳到下一个匹配">
            <span class="search-count" id="viewer-search-count"></span>
          </label>
          <button class="tool-button" type="button" data-copy-sequence>${I('copy')} 复制全长</button>
          <a class="tool-button" href="/api/jobs/${encodeURIComponent(job.jobId)}/sequence.fasta" download>${I('download')} FASTA</a>
        </div>
      </div>
      <div class="viewer-frame" id="viewer-frame" tabindex="0" aria-label="序列内容"></div>
      <div class="viewer-footer">
        <div class="viewer-legend">${legends.map(([color, label]) => `<span class="legend-key"><i class="legend-dot data-${color}"></i>${escapeHtml(label)}</span>`).join('')}</div>
        <div class="viewer-nav">
          <span class="page-readout" id="viewer-page-readout" aria-live="polite">—</span>
          <button class="page-button" type="button" id="viewer-prev" aria-label="上一页">${I('chevron-left')}</button>
          <button class="page-button" type="button" id="viewer-next" aria-label="下一页">${I('chevron-right')}</button>
        </div>
      </div>
    </article>`;
  }

  function bindViewer(panel, job) {
    const card = $('[data-viewer-card]', panel);
    if (!card) return;
    const search = $('#viewer-search', card);
    const previous = $('#viewer-prev', card);
    const next = $('#viewer-next', card);
    previous?.addEventListener('click', () => {
      setViewerPage(state.viewer.page - 1, job);
    });
    next?.addEventListener('click', () => {
      setViewerPage(state.viewer.page + 1, job);
    });
    search?.addEventListener('input', () => {
      window.clearTimeout(state.viewer.timer);
      state.viewer.timer = window.setTimeout(() => {
        runViewerSearch(search.value, job);
      }, 180);
    });
    search?.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      window.clearTimeout(state.viewer.timer);
      const currentQuery = search.value.toUpperCase().replace(/\s+/g, '');
      if (currentQuery !== state.viewer.query || !state.viewer.matches.length) {
        runViewerSearch(search.value, job);
        return;
      }
      state.viewer.matchIndex = (state.viewer.matchIndex + 1) % state.viewer.matches.length;
      const position = state.viewer.matches[state.viewer.matchIndex];
      state.viewer.page = Math.floor(position / state.viewer.pageSize);
      updateViewer(job);
    });
  }

  function runViewerSearch(rawQuery, job) {
    const query = String(rawQuery || '').toUpperCase().replace(/\s+/g, '');
    state.viewer.query = query;
    state.viewer.matches = [];
    state.viewer.matchIndex = 0;
    if (query.length >= 2) {
      const sequence = String(job.sequence || '').toUpperCase();
      let index = sequence.indexOf(query);
      while (index !== -1 && state.viewer.matches.length < 2000) {
        state.viewer.matches.push(index);
        index = sequence.indexOf(query, index + 1);
      }
      if (state.viewer.matches.length) {
        state.viewer.page = Math.floor(state.viewer.matches[0] / state.viewer.pageSize);
      } else {
        state.viewer.page = 0;
      }
    }
    updateViewer(job);
  }

  function setViewerPage(page, job) {
    const count = Math.max(1, Math.ceil((job.sequence?.length || 0) / state.viewer.pageSize));
    state.viewer.page = clampNumber(page, 0, count - 1);
    updateViewer(job);
  }

  function buildViewerRows(job) {
    const sequence = job.sequence || '';
    const start = state.viewer.page * state.viewer.pageSize;
    const end = Math.min(sequence.length, start + state.viewer.pageSize);
    const protein = isProteinJob(job);
    const query = state.viewer.query;
    const highlights = new Set();
    if (query.length >= 2 && state.viewer.matches.length) {
      for (const match of state.viewer.matches) {
        const matchEnd = match + query.length;
        if (matchEnd <= start || match >= end) continue;
        for (let i = Math.max(match, start); i < Math.min(matchEnd, end); i += 1) {
          highlights.add(i - start);
        }
      }
    }
    const lines = [];
    for (let rowStart = start; rowStart < end; rowStart += 60) {
      const rowEnd = Math.min(rowStart + 60, end);
      let bases = '';
      for (let i = rowStart; i < rowEnd; i += 1) {
        const char = sequence[i];
        const marked = highlights.has(i - start) ? ' is-match' : '';
        bases += `<span class="seq-base ${residueClass(char, protein ? 'protein' : job.molecule.type)}${marked}">${escapeHtml(char)}</span>`;
      }
      lines.push(`<div class="seq-row"><span class="seq-pos">${formatNumber(rowStart + 1)}</span><div class="seq-bases">${bases}</div></div>`);
    }
    return { html: lines.join(''), start, end };
  }

  function updateViewer(job) {
    const panel = $('[data-result-panel="sequence"]', els.resultPanels);
    if (!panel) return;
    const frame = $('#viewer-frame', panel);
    if (!frame) return;
    const total = job.sequence?.length || 0;
    const pageCount = Math.max(1, Math.ceil(total / state.viewer.pageSize));
    state.viewer.page = clampNumber(state.viewer.page, 0, pageCount - 1);
    const { html, start, end } = buildViewerRows(job);
    frame.innerHTML = html || '<div class="viewer-empty">没有可显示的序列字符。</div>';
    const readout = $('#viewer-page-readout', panel);
    if (readout) readout.textContent = total ? `${formatNumber(start + 1)}–${formatNumber(end)} / ${formatNumber(total)}` : '—';
    const prev = $('#viewer-prev', panel);
    const next = $('#viewer-next', panel);
    if (prev) prev.disabled = state.viewer.page <= 0;
    if (next) next.disabled = state.viewer.page >= pageCount - 1;
    const searchCount = $('#viewer-search-count', panel);
    if (searchCount) {
      if (!state.viewer.query || state.viewer.query.length < 2) {
        searchCount.textContent = '';
      } else if (!state.viewer.matches.length) {
        searchCount.textContent = '0';
        searchCount.title = '没有匹配';
      } else {
        searchCount.textContent = `${state.viewer.matchIndex + 1}/${state.viewer.matches.length >= 2000 ? '2000+' : state.viewer.matches.length}`;
        searchCount.title = '按 Enter 跳到下一个匹配';
      }
    }
    if (total) frame.scrollTop = 0;
  }

  function renderRestrictionMarkup(job) {
    if (job.molecule?.type === 'rna') {
      return `<article class="card card-pad" style="margin-top:13px">
        <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">RESTRICTION MAP</span><h3 class="card-title">限制性酶切位点</h3></div></div>
        <div class="scope-banner is-warning" style="margin:14px 0 0">${I('info')}<span><strong>RNA 序列不适用双链限制性酶切分析。</strong> 当前视图保留序列本身的组成与编码结果；酶切图谱只对 DNA 生成。</span></div>
      </article>`;
    }
    const restriction = job.restriction;
    const hasSites = restriction?.enzymes?.length;
    return `<article class="card restriction-card" data-restriction-card style="margin-top:13px">
      <div class="card-head">
        <div class="card-title-wrap"><span class="card-kicker">RESTRICTION MAP</span><h3 class="card-title">限制性内切酶位点</h3><p class="card-sub">${formatNumber(restriction?.totalSites || 0)} 个位点 · ${formatNumber(restriction?.enzymesWithSites || 0)} 种酶出现识别序列</p></div>
        <div class="restriction-tools">
          <label class="control-label" for="enzyme-filter">筛选</label>
          <select class="select-control" id="enzyme-filter" data-enzyme-filter>
            <option value="all">全部酶</option>
            ${(restriction?.enzymes || []).map(enzyme => `<option value="${escapeHtml(enzyme.name)}" ${state.selectedEnzyme === enzyme.name ? 'selected' : ''}>${escapeHtml(enzyme.name)} · ${enzyme.count}</option>`).join('')}
          </select>
        </div>
      </div>
      <div data-restriction-dynamic>${hasSites ? buildRestrictionContent(job) : '<div class="restriction-empty">在这条序列中没有找到内置的常见识别位点。</div>'}</div>
      <p class="chart-note">仅扫描 ${formatNumber(restriction?.enzymesScreened || 0)} 种常见酶的识别序列；未考虑甲基化、反应条件、星号活性或环状序列跨原点位点。</p>
    </article>`;
  }

  function buildRestrictionContent(job) {
    const restriction = job.restriction;
    const length = job.molecule?.length || 1;
    if (!restriction?.enzymes?.length) return '<div class="restriction-empty">没有可展示的酶切位点。</div>';
    const selected = state.selectedEnzyme;
    const enzymes = selected === 'all' ? restriction.enzymes : restriction.enzymes.filter(enzyme => enzyme.name === selected);
    const sites = [];
    for (const enzyme of enzymes) {
      for (const site of enzyme.positions || []) {
        sites.push({ enzyme: enzyme.name, position: site.position, strand: site.strand });
      }
    }
    sites.sort((a, b) => a.position - b.position);
    const maxMarkers = 90;
    const usedSites = sites.slice(0, maxMarkers);
    const markerHtml = usedSites.map(site =>
      `<span class="track-marker ${site.strand === '-' ? 'is-reverse' : ''}" style="left:${clampNumber((site.position / length) * 100, 0, 100).toFixed(3)}%" title="${escapeHtml(site.enzyme)} · ${formatNumber(site.position)} ${escapeHtml(job.molecule.unit)} · ${site.strand === '-' ? '负链' : '正链'}"></span>`
    ).join('');
    const total = sites.length;
    const tables = enzymes.map(enzyme => `<tr>
      <td class="strong">${escapeHtml(enzyme.name)}</td>
      <td class="mono">${escapeHtml(enzyme.site)}</td>
      <td class="mono">${escapeHtml(enzyme.cut)}</td>
      <td class="num">${formatNumber(enzyme.count)}</td>
      <td class="mono">${enzyme.positions.slice(0, 8).map(site => `${formatNumber(site.position)}${site.strand === '-' ? '⁻' : ''}`).join(', ')}${enzyme.count > 8 ? ' …' : ''}</td>
    </tr>`).join('');
    return `<div class="restriction-track" role="img" aria-label="限制性酶切位点沿序列的位置示意">
      <span class="track-start-label">位点分布 · ${selected === 'all' ? '全部酶' : escapeHtml(selected)}</span>
      <div class="track-field">
        <div class="track-line"></div>
        ${markerHtml}
      </div>
      <div class="track-scale"><span>1</span><span>${formatNumber(Math.round(length / 4))}</span><span>${formatNumber(Math.round(length / 2))}</span><span>${formatNumber(Math.round(length * 0.75))}</span><span>${formatNumber(length)} ${escapeHtml(job.molecule.unit || 'bp')}</span></div>
    </div>
    <div class="track-legend"><span><i class="data-s1"></i>正链位点</span><span><i class="data-s2"></i>负链位点</span>${sites.length > maxMarkers ? `<span>仅显示前 ${maxMarkers} 个，共 ${formatNumber(sites.length)} 个</span>` : ''}</div>
    <div class="restriction-table">
      <table class="data-table">
        <thead><tr><th>酶</th><th>识别序列</th><th>切割</th><th class="num">位点数</th><th>位置（前 8 个）</th></tr></thead>
        <tbody>${tables || '<tr><td colspan="5" class="muted">没有位点。</td></tr>'}</tbody>
      </table>
    </div>`;
  }

  function bindRestriction(panel, job) {
    const select = $('[data-enzyme-filter]', panel);
    select?.addEventListener('change', () => {
      state.selectedEnzyme = select.value;
      const host = $('[data-restriction-dynamic]', panel);
      if (host) host.innerHTML = buildRestrictionContent(job);
    });
  }

  /* --------------------------------------------------------------------------
     Coding panel / ORF analysis
     -------------------------------------------------------------------------- */
  function buildOrfMapMarkup(job) {
    const items = (job.orfs?.top || []).slice(0, 16);
    if (!items.length) {
      return '<div class="empty-state"><div class="empty-icon">' + I('scan-line') + '</div><h3>没有 ORF 可展示</h3><p>在当前起始密码子与最小长度参数下，没有找到符合条件的双链开放阅读框。</p></div>';
    }
    const length = job.molecule?.length || 1;
    const width = 1000;
    const left = 52;
    const right = 28;
    const plotW = width - left - right;
    const laneH = 15;
    const gap = 4;
    const xFor = value => left + ((clampNumber(value, 0, length)) / length) * plotW;
    const plusEnds = [];
    const minusEnds = [];
    const placed = [];
    [...items].sort((a, b) => a.start - b.start).forEach(orf => {
      const startX = xFor(Math.max(0, orf.start - 1));
      const endX = xFor(Math.max(0, orf.end));
      const wraps = Boolean(orf.wrapsOrigin);
      const x1 = startX;
      // 跨原点候选先画到序列末端，再用一段淡色续段表示从头部接回终点
      const x2 = wraps ? xFor(length) : Math.max(startX + 3, endX);
      const ends = orf.strand === '+' ? plusEnds : minusEnds;
      let lane = ends.findIndex(end => x1 > end + 4);
      if (lane === -1) {
        lane = ends.length;
        ends.push(x2);
      } else {
        ends[lane] = x2;
      }
      placed.push({ ...orf, x1, x2, lane, wrapEndX: wraps ? endX : null });
    });
    const maxPlus = Math.max(-1, plusEnds.length - 1);
    const maxMinus = Math.max(-1, minusEnds.length - 1);
    const plusCount = placed.filter(orf => orf.strand === '+').length;
    const minusCount = placed.filter(orf => orf.strand === '-').length;
    const axisY = 22 + laneH + 24 + (maxPlus + 1) * (laneH + gap);
    const height = Math.max(150, axisY + 28 + (maxMinus + 1) * (laneH + gap) + 36);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(fraction => ({
      x: left + plotW * fraction,
      value: Math.round(length * fraction)
    }));
    const axisHtml = ticks.map(tick => `<line x1="${tick.x.toFixed(1)}" y1="${axisY}" x2="${tick.x.toFixed(1)}" y2="${axisY + 5}" stroke="var(--line-strong)" stroke-width="1"/><text x="${tick.x.toFixed(1)}" y="${height - 12}" text-anchor="${tick.x === left ? 'start' : tick.x === left + plotW ? 'end' : 'middle'}" class="orf-axis-text">${formatNumber(tick.value)}</text>`).join('');
    const arrows = placed.map(orf => {
      const y = orf.strand === '+' ? axisY - 24 - orf.lane * (laneH + gap) - laneH : axisY + 24 + orf.lane * (laneH + gap);
      const selected = orf.id === state.selectedOrfId;
      const arrow = Math.min(7, Math.max(3, orf.x2 - orf.x1 - 2));
      const bodyW = Math.max(1, orf.x2 - orf.x1 - arrow);
      const path = orf.strand === '+'
        ? `M${orf.x1.toFixed(1)},${y} h${bodyW.toFixed(1)} l${arrow.toFixed(1)},${(laneH / 2).toFixed(1)} l${(-arrow).toFixed(1)},${(laneH / 2).toFixed(1)} h${(-bodyW).toFixed(1)} Z`
        : `M${orf.x2.toFixed(1)},${y} h${(-bodyW).toFixed(1)} l${(-arrow).toFixed(1)},${(laneH / 2).toFixed(1)} l${arrow.toFixed(1)},${(laneH / 2).toFixed(1)} h${bodyW.toFixed(1)} Z`;
      const wrapWidth = orf.wrapEndX == null ? 0 : Math.max(2, orf.wrapEndX - left);
      let wrapPath = '';
      if (wrapWidth) {
        const wrapArrow = Math.min(7, Math.max(3, wrapWidth - 2));
        const wrapBody = Math.max(1, wrapWidth - wrapArrow);
        wrapPath = orf.strand === '+'
          ? `M${left},${y} h${wrapBody.toFixed(1)} l${wrapArrow.toFixed(1)},${(laneH / 2).toFixed(1)} l${(-wrapArrow).toFixed(1)},${(laneH / 2).toFixed(1)} h${(-wrapBody).toFixed(1)} Z`
          : `M${(left + wrapWidth).toFixed(1)},${y} h${(-wrapBody).toFixed(1)} l${(-wrapArrow).toFixed(1)},${(laneH / 2).toFixed(1)} l${wrapArrow.toFixed(1)},${(laneH / 2).toFixed(1)} h${wrapBody.toFixed(1)} Z`;
      }
      const label = orf.x2 - orf.x1 > 56 ? `${formatNumber(orf.aaLength)} aa` : '';
      return `<g class="orf-hit ${orf.strand === '-' ? 'is-minus' : ''} ${selected ? 'is-selected' : ''}" data-orf-id="${escapeHtml(orf.id)}" role="button" tabindex="0" aria-label="ORF ${escapeHtml(orf.id)}，位置 ${formatNumber(orf.start)} 到 ${formatNumber(orf.end)}${orf.wrapsOrigin ? '（跨原点）' : ''}，${orf.aaLength} 个氨基酸" aria-pressed="${selected}">
        <title>${escapeHtml(orf.id)} · ${formatNumber(orf.start)}–${formatNumber(orf.end)} · ${orf.strand} 链 · ${formatNumber(orf.aaLength)} aa${orf.wrapsOrigin ? ' · 跨原点' : ''}</title>
        <path class="hit-shape" d="${path}"/>
        ${wrapPath ? `<path class="hit-shape hit-shape-wrap" d="${wrapPath}"/>` : ''}
        ${label ? `<text class="hit-label" x="${(orf.x1 + 5).toFixed(1)}" y="${(y + laneH / 2 + 2.6).toFixed(1)}">${escapeHtml(label)}</text>` : ''}
      </g>`;
    }).join('');
    return `<div class="orf-svg-wrap"><svg class="orf-svg" viewBox="0 0 ${width} ${height}" role="group" aria-label="ORF 位置示意图，可点击选择候选">
      <text x="${left}" y="${axisY - 10}" class="orf-strand-label">+ 链 · ${formatNumber(plusCount)} 个候选</text>
      <text x="${left}" y="${axisY + 44 + (maxMinus >= 0 ? (maxMinus + 1) * (laneH + gap) : 0)}" class="orf-strand-label">− 链 · ${formatNumber(minusCount)} 个候选</text>
      <line x1="${left}" y1="${axisY}" x2="${width - right}" y2="${axisY}" class="orf-axis-line"/>
      ${axisHtml}
      ${arrows}
    </svg></div>`;
  }

  function buildOrfTable(job) {
    const orfs = job.orfs?.top || [];
    if (!orfs.length) {
      return '<div class="orf-table-scroll"><div class="motif-empty">没有符合当前参数的 ORF。</div></div>';
    }
    return `<div class="orf-table-scroll">
      <table class="data-table" aria-label="候选 ORF 列表">
        <thead><tr><th>候选</th><th>位置</th><th>链</th><th class="num">长度</th><th>起始 / 终止</th><th>状态</th><th></th></tr></thead>
        <tbody>${orfs.map(orf => `<tr class="is-selectable ${orf.id === state.selectedOrfId ? 'is-selected' : ''}" data-orf-id="${escapeHtml(orf.id)}">
          <td class="mono"><span class="strong">${escapeHtml(orf.id)}</span></td>
          <td class="mono">${formatNumber(orf.start)}–${formatNumber(orf.end)}</td>
          <td class="mono">${escapeHtml(orf.strand)}</td>
          <td class="num">${formatNumber(orf.aaLength)} aa</td>
          <td class="mono">${escapeHtml(orf.startCodon)} / ${escapeHtml(orf.stopCodon || '—')}</td>
          <td>${orf.complete ? '完整' : '开放'}${orf.wrapsOrigin ? ' · <span class="orf-wrap-flag">跨原点</span>' : ''}</td>
          <td><button class="mini-action" type="button" data-orf-select="${escapeHtml(orf.id)}" aria-label="查看 ${escapeHtml(orf.id)}">查看</button></td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  }

  function formatWrapped(text, width = 60, limit = Infinity) {
    const shown = String(text || '').slice(0, limit);
    const lines = [];
    for (let i = 0; i < shown.length; i += width) lines.push(shown.slice(i, i + width));
    return lines.map(escapeHtml).join('<br>') + (String(text || '').length > limit ? '<br><span class="muted">… 序列已截断</span>' : '');
  }

  function renderOrfDetail(orf, job) {
    if (!orf) {
      return '<div class="empty-state" style="padding:26px 16px"><div class="empty-icon">' + I('route') + '</div><h3>选择一个 ORF</h3><p>点击上方的候选条或表格中的“查看”，这里会显示坐标与翻译产物。</p></div>';
    }
    return `<div class="orf-detail-coords">
      <span class="coord-chip">${I('ruler')}${formatNumber(orf.start)}–${formatNumber(orf.end)}</span>
      <span class="coord-chip">${I('route')}${escapeHtml(orf.strand)} 链 · ${escapeHtml(orf.frameLabel)}</span>
      <span class="coord-chip">${I('scan-line')}${formatNumber(orf.aaLength)} aa</span>
      <span class="coord-chip">${orf.complete ? I('check') + '完整' : I('alert-triangle') + '开放'}</span>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:13px">
      <span class="card-sub">推导氨基酸序列（不含终止密码子）</span>
      <button class="copy-button" type="button" data-copy-orf>${I('copy')}复制序列</button>
    </div>
    <div class="translation-block">${formatWrapped(orf.protein, 60, 8000)}</div>
    <p class="orf-detail-note">起始 ${escapeHtml(orf.startCodon)} · 终止 ${escapeHtml(orf.stopCodon || '未遇到终止密码子')} · 在标准遗传密码下翻译。ORF 是序列层面的候选，不等于已注释的蛋白编码基因。</p>`;
  }

  function selectOrf(orfId, job) {
    const panel = $('[data-result-panel="coding"]', els.resultPanels);
    if (!panel) return;
    const orf = (job.orfs?.top || []).find(item => item.id === orfId);
    if (!orf) return;
    state.selectedOrfId = orfId;
    $$('.orf-hit', panel).forEach(group => {
      const active = group.dataset.orfId === orfId;
      group.classList.toggle('is-selected', active);
      group.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $$('tr[data-orf-id]', panel).forEach(row => row.classList.toggle('is-selected', row.dataset.orfId === orfId));
    const body = $('#orf-detail-body', panel);
    if (body) {
      body.innerHTML = renderOrfDetail(orf, job);
      refreshIcons();
    }
  }

  function frameSequence(job, label) {
    return (job.translation?.frames || []).find(frame => frame.label === label) || null;
  }

  function formatFrameSequence(sequence) {
    const limit = 3600;
    const shown = String(sequence || '').slice(0, limit);
    let html = '';
    for (let i = 0; i < shown.length; i += 60) {
      const line = shown.slice(i, i + 60);
      html += [...line].map(char => char === '*' ? '<span class="stop">*</span>' : escapeHtml(char)).join('') + '<br>';
    }
    if (String(sequence || '').length > limit) html += '<span class="muted">… 已截断显示</span>';
    return html || '<span class="muted">该读框没有可显示的翻译产物。</span>';
  }

  function renderFramesCard(job) {
    const frames = job.translation?.frames || [];
    if (!frames.length) return '<article class="card frames-card"><div class="empty-state"><h3>没有六框翻译</h3><p>这条序列不生成核酸六框翻译。</p></div></article>';
    if (!state.selectedFrame || !frames.some(frame => frame.label === state.selectedFrame)) state.selectedFrame = frames[0].label;
    const current = frameSequence(job, state.selectedFrame);
    return `<article class="card frames-card">
      <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">SIX-FRAME TRANSLATION</span><h3 class="card-title">六框翻译</h3><p class="card-sub">标准遗传密码 · * 为终止密码子</p></div><button class="copy-button" type="button" data-copy-frame>${I('copy')}复制当前读框</button></div>
      <div class="frame-tabs">${frames.map(frame => `<button type="button" class="frame-tab ${frame.label === state.selectedFrame ? 'is-active' : ''}" data-frame="${escapeHtml(frame.label)}">${escapeHtml(frame.label)}</button>`).join('')}</div>
      <div class="frame-top" style="margin-top:10px"><span class="frame-meta" id="frame-meta">${escapeHtml(current ? `${current.length} aa · ${current.stopCount} 个终止密码子` : '无翻译')}</span><span class="frame-meta">前 3,600 aa</span></div>
      <div class="frame-output" id="frame-output">${formatFrameSequence(current?.sequence || '')}</div>
      <p class="frames-note">六框翻译展示所有正负链读框，仅用于探索潜在编码区；最终功能仍需实验或数据库注释验证。</p>
    </article>`;
  }

  function updateFrameOutput(job) {
    const panel = $('[data-result-panel="coding"]', els.resultPanels);
    if (!panel) return;
    const current = frameSequence(job, state.selectedFrame);
    $$('[data-frame]', panel).forEach(button => button.classList.toggle('is-active', button.dataset.frame === state.selectedFrame));
    const output = $('#frame-output', panel);
    if (output) output.innerHTML = formatFrameSequence(current?.sequence || '');
    const meta = $('#frame-meta', panel);
    if (meta) meta.textContent = current ? `${formatNumber(current.length)} aa · ${formatNumber(current.stopCount)} 个终止密码子` : '无翻译';
  }

  function renderCodingPanel(panel, job) {
    if (isProteinJob(job)) {
      renderMotifPanel(panel, job);
      return;
    }
    const orfs = job.orfs || {};
    const longest = orfs.longest;
    const codonId = 'codon-usage';
    let codonCard = '';
    if (job.codonUsage) {
      const codonUsage = job.codonUsage;
      codonCard = renderChartCard({
        id: codonId,
        kicker: 'CODON USAGE',
        title: '密码子使用',
        subtitle: `基于最长 ORF · 共 ${formatNumber(codonUsage.totalCodons)} 个密码子 · GC3 ${formatFlexible(codonUsage.gc3, 1)}%`,
        height: 330,
        note: '横轴为每千个密码子中的出现次数；RSCU 表示相对同义密码子使用度，展开数据表可查看完整统计。'
      });
      registerChart(codonId, () => codonChartOption(codonUsage), () => codonTable(codonUsage));
    } else {
      codonCard = '<article class="card codon-chart-card"><div class="empty-state"><div class="empty-icon">' + I('table-2') + '</div><h3>没有可统计的编码序列</h3><p>密码子使用需要一条完整的 ORF。调整最小长度或起始密码子后重新分析。</p></div></article>';
    }
    const selected = longest || orfs.top?.[0] || null;
    if (selected) state.selectedOrfId = selected.id;

    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">CODING ARCHITECTURE</span><h2>ORF 与翻译</h2><p>双链三读框扫描；同一终止密码子下保留最长的起始候选。</p></div>
      <div class="panel-actions"><span class="data-pill">${formatNumber(orfs.complete)} 完整 / ${formatNumber(orfs.total)} 候选</span></div>
    </div>
    <div class="orf-summary-strip">
      <div class="orf-summary-item"><span class="orf-summary-key">完整 ORF</span><span class="orf-summary-value">${formatNumber(orfs.complete)}<span> 个</span></span></div>
      <div class="orf-summary-item"><span class="orf-summary-key">全部候选</span><span class="orf-summary-value">${formatNumber(orfs.total)}<span> 个</span></span></div>
      <div class="orf-summary-item"><span class="orf-summary-key">最小长度</span><span class="orf-summary-value">${formatNumber(orfs.minAa)}<span> aa</span></span></div>
      <div class="orf-summary-item"><span class="orf-summary-key">起始密码子</span><span class="orf-summary-value">${orfs.startMode === 'extended' ? 'ATG+' : 'ATG'}<span> ${orfs.startMode === 'extended' ? '扩展' : '常规'}</span></span></div>
      <div class="orf-summary-item"><span class="orf-summary-key">最长候选</span><span class="orf-summary-value">${longest ? formatNumber(longest.aaLength) : '—'}<span> aa</span></span></div>
    </div>
    <article class="card orf-map-card">
      <div class="orf-map-header"><div class="card-title-wrap"><span class="card-kicker">ORF ARCHITECTURE</span><h3 class="card-title">ORF 位置地图</h3><p class="card-sub">展示按长度排序的前 ${Math.min(16, orfs.top?.length || 0)} 个候选 · 点击图形或表格可切换</p></div><div class="orf-map-legend"><span><i></i>+ 链</span><span><i class="minus"></i>− 链</span><span><i class="selected"></i>当前选择</span></div></div>
      ${buildOrfMapMarkup(job)}
      <p class="orf-map-note">箭头方向表示 ORF 的 5′→3′ 方向；仅展示前 16 个候选，完整列表见下方表格。共 ${formatNumber(orfs.total)} 个候选，已按长度保留前 ${formatNumber(orfs.top?.length || 0)} 个用于交互浏览。</p>
    </article>
    <div class="orf-layout">
      <article class="card orf-table-card">
        <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">CANDIDATE LIST</span><h3 class="card-title">候选 ORF</h3><p class="card-sub">${formatNumber(orfs.top?.length || 0)} 行 · 滚动查看</p></div></div>
        ${buildOrfTable(job)}
      </article>
      <article class="card orf-detail-card">
        <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">SELECTED ORF</span><h3 class="card-title">候选详情</h3></div></div>
        <div id="orf-detail-body">${renderOrfDetail(selected, job)}</div>
      </article>
    </div>
    <div class="orf-lower-grid">
      ${codonCard}
      ${renderFramesCard(job)}
    </div>`;

    panel.addEventListener('click', event => {
      const mapHit = event.target.closest('.orf-hit');
      if (mapHit) {
        selectOrf(mapHit.dataset.orfId, job);
        return;
      }
      const button = event.target.closest('[data-orf-select]');
      if (button) {
        selectOrf(button.dataset.orfSelect, job);
        return;
      }
      const row = event.target.closest('tr[data-orf-id]');
      if (row) {
        selectOrf(row.dataset.orfId, job);
        return;
      }
      const frameButton = event.target.closest('[data-frame]');
      if (frameButton) {
        state.selectedFrame = frameButton.dataset.frame;
        updateFrameOutput(job);
      }
    });
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const mapHit = event.target.closest('.orf-hit');
      if (mapHit) {
        event.preventDefault();
        selectOrf(mapHit.dataset.orfId, job);
      }
    });
  }

  function renderMotifPanel(panel, job) {
    const protein = job.protein;
    const motifs = protein?.motifs || [];
    const categories = new Map();
    motifs.forEach(hit => {
      categories.set(hit.category, (categories.get(hit.category) || 0) + 1);
    });
    const categoryEntries = [...categories.entries()].sort((a, b) => b[1] - a[1]);
    const length = job.molecule?.length || 1;
    const markerSites = motifs.slice(0, 80);
    const markerHtml = markerSites.map(hit =>
      `<span class="motif-marker" style="left:${clampNumber((hit.start / length) * 100, 0, 100).toFixed(3)}%" title="${escapeHtml(hit.name)} · ${formatNumber(hit.start)}–${formatNumber(hit.end)} · ${escapeHtml(hit.sequence)}"></span>`
    ).join('');
    const table = motifs.length ? `<div class="motif-table-wrap"><table class="data-table">
      <thead><tr><th>模式</th><th>类别</th><th>位置</th><th>命中序列</th></tr></thead>
      <tbody>${motifs.map(hit => `<tr><td><span class="strong">${escapeHtml(hit.name)}</span><span class="sub">${escapeHtml(hit.pattern)}</span></td><td><span class="motif-category">${escapeHtml(hit.category)}</span></td><td class="mono">${formatNumber(hit.start)}–${formatNumber(hit.end)}</td><td class="motif-seq">${escapeHtml(hit.sequence)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<div class="motif-empty">没有命中内置的线性基序模式。</div>';

    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">SEQUENCE PATTERNS</span><h2>功能基序</h2><p>用可解释的线性模式扫描翻译后修饰、定位与相互作用相关位点。</p></div>
      <div class="panel-actions"><button class="button button-ghost button-small" type="button" data-goto-tab="biophys">${I('activity')} 物理性质</button></div>
    </div>
    <div class="scope-banner is-warning">${I('info')}<span><strong>这是模式扫描，不是功能注释。</strong> 命中只说明序列符合某个简化的线性模式；是否真实存在该修饰或功能，需要实验、结构或数据库证据。</span></div>
    <div class="motif-summary">
      <div class="motif-count"><strong>${formatNumber(motifs.length)}</strong><span>总命中</span></div>
      <div class="motif-count"><strong>${formatNumber(categoryEntries.length)}</strong><span>涉及类别</span></div>
      <div class="motif-count"><strong>${formatNumber(new Set(motifs.map(hit => hit.key)).size)}</strong><span>模式种类</span></div>
      <div class="motif-count"><strong>${formatNumber(job.protein?.length || 0)}</strong><span>aa 扫描长度</span></div>
    </div>
    <article class="card motif-card">
      <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">MOTIF MAP</span><h3 class="card-title">沿序列的命中分布</h3><p class="card-sub">最多展示前 80 个命中 · 表格内可滚动</p></div><button class="tool-button" type="button" data-goto-tab="sequence">${I('align-left')} 打开序列</button></div>
      <div class="motif-map" role="img" aria-label="功能基序沿蛋白质序列的位置示意">
        <span class="motif-axis-text" style="left:14px">1</span>
        <div class="motif-axis-line"></div>
        ${markerHtml}
        <span class="motif-axis-text" style="right:14px">${formatNumber(length)} aa</span>
      </div>
      ${table}
      <p class="chart-note">滑动模式不包含三维结构上下文、物种特异性或酶活性条件，因此不应仅凭命中判断生物学功能。</p>
    </article>`;
  }

  /* --------------------------------------------------------------------------
     Biophysics panel
     -------------------------------------------------------------------------- */
  function renderBiophysPanel(panel, job) {
    const protein = job.protein;
    if (!protein) {
      panel.innerHTML = `<div class="panel-heading">
        <div><span class="panel-kicker">MOLECULAR PROPERTIES</span><h2>${isProteinJob(job) ? '物理性质' : '结构性质'}</h2></div>
      </div>
      <div class="empty-state"><div class="empty-icon">${I('activity')}</div><h3>没有可推算的蛋白质序列</h3><p>当前核酸序列中没有符合参数的可用 ORF，因此无法基于推导翻译产物估算 pI、疏水性与结构倾向。</p><button class="button button-dark" type="button" data-goto-tab="coding">查看 ORF 与翻译</button></div>`;
      return;
    }
    const isDerived = protein.scope === 'longest_orf';
    const scope = protein.context;
    const scopeText = isDerived && scope
      ? `以下性质基于最长 ORF（${formatNumber(scope.start)}–${formatNumber(scope.end)}，${escapeHtml(scope.strand)} 链）的翻译产物，而不是对原始核酸序列本身的直接测量。`
      : '以下性质基于输入的蛋白质序列计算，所有数值都是序列层面的理论估算。';
    const secondary = protein.secondary;
    const summary = secondary?.summary || { helix: 0, sheet: 0, coil: 0 };
    const typeNames = { helix: 'α-螺旋', sheet: 'β-折叠', coil: '转角 / 无规' };
    const typeClasses = { helix: 'helix-color', sheet: 'sheet-color', coil: 'coil-color' };
    const segments = secondary?.segments || [];
    const structureTableRows = segments.map(segment => `<tr><td class="mono">${formatNumber(segment.start)}–${formatNumber(segment.end)}</td><td>${typeNames[segment.type] || segment.type}</td><td class="num">${formatNumber(segment.length)} aa</td></tr>`).join('');
    const structureTable = segments.length
      ? `<button class="tool-button" type="button" data-block-toggle="structure-table" aria-expanded="false" aria-controls="structure-table">${I('table-2')} 分段表</button>
        <div class="chart-table" id="structure-table" hidden>
          <div class="chart-table-head"><span class="chart-table-title">二级结构倾向分段</span><span class="chart-table-title">${formatNumber(segments.length)} 段</span></div>
          <div class="table-scroll"><table class="data-table"><caption class="sr-only">二级结构倾向分段数据</caption><thead><tr><th>位置</th><th>倾向</th><th class="num">长度</th></tr></thead><tbody>${structureTableRows}</tbody></table></div>
        </div>`
      : '';
    const secondaryRail = `<div class="structure-rail" role="img" aria-label="二级结构倾向组成">
      ${Object.keys(summary).map(key => `<span class="structure-seg ${typeClasses[key]}" style="flex:${Math.max(summary[key], 0.1)} 1 0" title="${typeNames[key]} ${formatFlexible(summary[key], 1)}%"></span>`).join('')}
    </div>`;
    const secondaryTrack = segments.length
      ? `<div class="structure-track" role="img" aria-label="按残基位置排列的二级结构倾向">
          ${segments.map(segment => `<span class="structure-track-seg ${typeClasses[segment.type] || 'coil-color'}" style="flex:${Math.max(segment.length, 0.5)} 1 0" title="${formatNumber(segment.start)}–${formatNumber(segment.end)} · ${typeNames[segment.type] || segment.type}"></span>`).join('')}
        </div>`
      : '';
    const regionCards = (protein.hydrophobicRegions || []).map(region =>
      `<span class="region-chip"><strong>${formatNumber(region.start)}–${formatNumber(region.end)}</strong> · ${formatNumber(region.length)} aa · 峰值 ${formatFlexible(region.maxScore, 2)}</span>`
    ).join('');
    const derivedMotifs = isDerived && (protein.motifs || []).length
      ? `<article class="card card-pad" style="margin-top:13px">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">LINEAR PATTERNS</span><h3 class="card-title">推定蛋白的基序命中</h3><p class="card-sub">模式扫描，不能替代功能验证</p></div><span class="card-sub">${formatNumber(protein.motifs.length)} 个</span></div>
          <div class="quick-list">${protein.motifs.slice(0, 5).map(hit => `<div class="quick-row"><span class="quick-key">${I('target')}${escapeHtml(hit.name)}</span><span class="quick-value">${formatNumber(hit.start)}–${formatNumber(hit.end)}</span></div>`).join('')}</div>
        </article>`
      : '';

    const chargeId = 'bio-charge';
    const hydroId = 'bio-hydropathy';
    const chargeCard = renderChartCard({
      id: chargeId,
      kicker: 'ELECTROSTATICS',
      title: '净电荷曲线',
      subtitle: `理论 pI ${formatFlexible(protein.rawProperties?.pI, 2)} · pH 7 净电荷 ${formatFlexible(protein.rawProperties?.chargeAt7, 2)} e`,
      height: 260,
      note: '由平均 pKa 的 Henderson–Hasselbalch 近似计算；竖直标线表示理论等电点。'
    });
    const hydroCard = renderChartCard({
      id: hydroId,
      kicker: 'HYDROPATHY',
      title: 'Kyte–Doolittle 疏水性',
      subtitle: `9 残基窗口 · 阈值 1.6 · ${formatNumber(protein.hydrophobicRegions?.length || 0)} 个候选区`,
      height: 260,
      note: '浅色带表示连续超过阈值的疏水候选区，不代表跨膜结构或拓扑预测。'
    });
    registerChart(chargeId, () => chargeChartOption(protein), () => chargeTable(protein));
    registerChart(hydroId, () => hydropathyChartOption(protein), () => hydropathyTable(protein));

    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">MOLECULAR PROPERTIES</span><h2>${isDerived ? '推导蛋白性质' : '蛋白质物理性质'}</h2><p>分子量、电荷、疏水性与结构倾向，均以可复现的一维序列规则估算。</p></div>
      <div class="panel-actions">${isDerived ? `<button class="button button-ghost button-small" type="button" data-goto-tab="coding">${I('scan-line')} 返回 ORF</button>` : `<button class="button button-ghost button-small" type="button" data-goto-tab="coding">${I('target')} 功能基序</button>`}</div>
    </div>
    <div class="scope-banner">${I(isDerived ? 'route' : 'atom')}<span><strong>${isDerived ? '计算范围：最长 ORF 翻译产物。' : '计算范围：输入蛋白质。'}</strong> ${escapeHtml(scopeText)}</span></div>
    <article class="card protein-props-wrap">
      <div class="card-head" style="padding-top:2px"><div class="card-title-wrap"><span class="card-kicker">PROPERTY GRID</span><h3 class="card-title">理化性质一览</h3></div><span class="card-sub">${formatNumber(protein.length)} aa · 序列长度</span></div>
      <div class="property-grid">${(protein.properties || []).map(property => `<div class="property-tile">
        <span class="property-label">${escapeHtml(property.label)}</span>
        <div class="property-value">${escapeHtml(property.display)}${property.unit ? `<span class="property-unit">${escapeHtml(property.unit)}</span>` : ''}</div>
        <div class="property-hint">${escapeHtml(property.hint || '')}</div>
      </div>`).join('')}</div>
    </article>
    <div class="biophys-grid">${chargeCard}${hydroCard}</div>
    <article class="card structure-card">
      <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">SECONDARY STRUCTURE</span><h3 class="card-title">二级结构倾向</h3><p class="card-sub">Chou–Fasman 启发式 · 7 残基平滑</p></div><div class="card-tools">${structureTable}</div></div>
      <div class="structure-summary-row">
        <span class="structure-pct"><i class="structure-legend-dot helix-color"></i><strong>${formatFlexible(summary.helix, 1)}%</strong><span>α-螺旋</span></span>
        <span class="structure-pct"><i class="structure-legend-dot sheet-color"></i><strong>${formatFlexible(summary.sheet, 1)}%</strong><span>β-折叠</span></span>
        <span class="structure-pct"><i class="structure-legend-dot coil-color"></i><strong>${formatFlexible(summary.coil, 1)}%</strong><span>转角 / 无规</span></span>
        <span class="structure-pct"><strong>${formatNumber(segments.length)}</strong><span>分段</span></span>
      </div>
      ${secondaryRail}
      ${secondaryTrack}
      <div class="structure-legend"><span><i class="helix-color"></i>α-螺旋</span><span><i class="sheet-color"></i>β-折叠</span><span><i class="coil-color"></i>转角 / 无规卷曲</span></div>
      <p class="structure-note">这是基于残基倾向的序列层面分类，不是结构预测。真实二级结构由三维折叠、配体、修饰和环境共同决定。</p>
    </article>
    <article class="card regions-card">
      <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">HYDROPHOBIC CANDIDATES</span><h3 class="card-title">疏水候选区</h3><p class="card-sub">KD 窗口 ≥ 1.6，连续至少 12 aa</p></div><span class="card-sub">${formatNumber(protein.hydrophobicRegions?.length || 0)} 个</span></div>
      ${regionCards ? `<div class="regions-list">${regionCards}</div>` : '<div class="motif-empty" style="padding:15px 0 3px">没有发现连续疏水候选区。</div>'}
      <p class="chart-note">这些区间可能对应疏水核心、跨膜片段或表面疏水斑块；仅凭疏水性无法区分，必须结合拓扑预测或实验。</p>
    </article>
    ${derivedMotifs}
    <div class="limitations-card">${I('info')}<span><strong>解读边界：</strong>本页全部数值来自一维序列的近似计算。等电点、二级结构和疏水区会受修饰、配体、膜环境与三维构象影响，不能作为实验结论的替代。</span></div>`;
  }

  /* --------------------------------------------------------------------------
     Report panel
     -------------------------------------------------------------------------- */
  function renderReportPanel(panel, job) {
    const type = isProteinJob(job) ? 'protein' : 'nucleic';
    const title = titleForJob(job);
    const stats = (job.summary?.stats || []).slice(0, 4);
    const metrics = stats.map(stat => `<div class="rp-metric"><span>${escapeHtml(stat.label)}</span><strong>${escapeHtml(stat.value)}${stat.unit ? `<span style="font-size:6px;color:#8b968d;margin-left:2px">${escapeHtml(stat.unit)}</span>` : ''}</strong></div>`).join('');
    const insight = (job.summary?.insights || [])[0] || job.summary?.subtitle || '';
    const previewBars = [];
    if (!isProteinJob(job) && job.windows?.length) {
      const windowData = getWindowData(job);
      const points = (windowData?.gc || []).slice(0, 36);
      for (const point of points) {
        const value = Number(point[1]);
        previewBars.push(Number.isFinite(value) ? Math.max(12, Math.min(100, value)) : 12);
      }
    } else if (job.protein?.hydropathy?.points?.length) {
      const points = job.protein.hydropathy.points.slice(0, 36);
      for (const point of points) {
        const value = Number(point[1]);
        previewBars.push(Number.isFinite(value) ? Math.max(12, Math.min(100, ((value + 4.5) / 9) * 100)) : 12);
      }
    }
    while (previewBars.length < 24) previewBars.push(12);
    const barHtml = previewBars.map(height => `<i style="height:${height.toFixed(1)}%"></i>`).join('');
    const sourceLabel = job.metadata?.database || job.source?.database || '用户序列';
    const accession = job.metadata?.version || job.metadata?.accession || '—';
    const generated = formatDate(job.createdAt);
    const warnings = job.warnings || [];
    const methods = job.methods || [];
    const checksum = job.checksum || '';
    const contentItems = [
      '样本与来源元数据',
      '组成与 GC 景观',
      '编码结构 / 蛋白性质',
      '质量标记与限制',
      '可复现的计算方法',
      '序列 SHA-256 校验值'
    ];
    panel.innerHTML = `<div class="panel-heading">
      <div><span class="panel-kicker">READY TO EXPORT</span><h2>分析报告</h2><p>把本次结果连同方法、来源和质量边界整理成一份可以直接提交的文档。</p></div>
      <div class="panel-actions"><button class="button button-dark button-small" type="button" data-download-pdf>${I('download')} 下载 PDF</button></div>
    </div>
    <div class="report-layout">
      <article class="card report-preview-panel">
        <div class="report-preview-label"><span>REPORT PREVIEW</span><span>A4 · PRINT READY</span></div>
        <div class="report-preview-wrap">
          <div class="report-preview-page" aria-hidden="true">
            <div class="rp-brand"><span class="rp-mark"><svg viewBox="0 0 24 24" fill="none"><path d="M8.2 3.2c4.2 3.1 4.2 6.1 0 9.2s-4.2 6.1 0 9.2M15.8 3.2c-4.2 3.1-4.2 6.1 0 9.2s4.2 6.1 0 9.2M9.4 6.6h5.2M8.3 10.2h7.4M8.3 14.5h7.4M9.4 18.1h5.2" stroke="white" stroke-width="1.6" stroke-linecap="round"/></svg></span><strong>HelixLab</strong><span>STANDARD SEQUENCE ANALYSIS / ${escapeHtml(String(job.jobId).slice(0, 8).toUpperCase())}</span></div>
            <div class="rp-label">STANDARD SEQUENCE ANALYSIS</div>
            <div class="rp-title">${escapeHtml(title)}</div>
            <div class="rp-meta"><span>${escapeHtml(sourceLabel)}</span><span class="mono">${escapeHtml(accession)}</span><span>${formatNumber(job.molecule?.length)} ${escapeHtml(job.molecule?.unit || '')}</span><span>${escapeHtml(generated)}</span></div>
            <div class="rp-metrics">${metrics}</div>
            <div class="rp-insight"><span>EXECUTIVE SUMMARY</span><p>${escapeHtml(insight)}</p></div>
            <div class="rp-mini-chart">${barHtml}</div>
            <div class="rp-lines"><span></span><span></span><span></span></div>
            <div class="rp-foot"><span>HELIXLAB / SEQUENCE ANALYSIS REPORT</span><span>${escapeHtml(String(job.jobId).slice(0, 8).toUpperCase())}</span></div>
          </div>
        </div>
      </article>
      <aside class="report-side">
        <article class="card report-action-card">
          <div class="report-action-head"><h3>一份可追溯的交付物。</h3><p>报告会自动嵌入数据来源、分析参数、图表、方法和限制声明，并带唯一任务编号与序列校验值。</p></div>
          <div class="download-list">
            <button class="download-action primary" type="button" data-download-pdf><span class="download-icon">${I('download')}</span><span class="download-copy"><strong>下载 PDF 报告</strong><span>A4 印刷版 · 首次生成约 2–5 秒</span></span>${I('arrow-right')}</button>
            <a class="download-action" href="/report/${encodeURIComponent(job.jobId)}" target="_blank" rel="noopener"><span class="download-icon">${I('file-text')}</span><span class="download-copy"><strong>打开报告预览</strong><span>浏览器内查看完整排版</span></span>${I('external-link')}</a>
            <a class="download-action" href="/api/jobs/${encodeURIComponent(job.jobId)}/report.html"><span class="download-icon">${I('file-down')}</span><span class="download-copy"><strong>下载独立 HTML</strong><span>自包含样式与图表</span></span>${I('download')}</a>
            <a class="download-action" href="/api/jobs/${encodeURIComponent(job.jobId)}/sequence.fasta"><span class="download-icon">${I('dna')}</span><span class="download-copy"><strong>下载 FASTA</strong><span>原始序列 · 80 字符换行</span></span>${I('download')}</a>
            <a class="download-action" href="/api/jobs/${encodeURIComponent(job.jobId)}/export.json"><span class="download-icon">${I('braces')}</span><span class="download-copy"><strong>下载 JSON 数据</strong><span>全部计算结果，机器可读</span></span>${I('download')}</a>
          </div>
          <div class="report-contents">${contentItems.map(item => `<span class="report-content-item">${I('check')}${item}</span>`).join('')}</div>
        </article>
        <article class="card report-action-card">
          <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">REPORT METADATA</span><h3 class="card-title">报告元数据</h3></div></div>
          <div class="report-meta-list">
            <div class="report-meta-row"><span>任务编号</span><span>${escapeHtml(job.jobId)}</span></div>
            <div class="report-meta-row"><span>数据来源</span><span>${escapeHtml(sourceLabel)}</span></div>
            <div class="report-meta-row"><span>登录号</span><span>${escapeHtml(accession)}</span></div>
            <div class="report-meta-row"><span>生成时间</span><span>${escapeHtml(generated)}</span></div>
            <div class="report-meta-row"><span>序列 SHA-256</span><span>${escapeHtml(checksum.slice(0, 32))}…</span></div>
          </div>
        </article>
      </aside>
    </div>
    <article class="card methods-card">
      <div class="card-head"><div class="card-title-wrap"><span class="card-kicker">REPRODUCIBLE RULES</span><h3 class="card-title">方法与可复现性</h3></div><span class="card-sub">${formatNumber(methods.length)} 条方法说明</span></div>
      <ol class="methods-list">${methods.map(method => `<li><span>${escapeHtml(method)}</span></li>`).join('')}</ol>
    </article>
    <div class="limitations-card">${I('alert-triangle')}<span><strong>结果边界：</strong>本页是计算性分析。ORF、二级结构、疏水区、限制性酶切与功能基序均基于一维序列规则和内置模式；不能替代实验验证、临床判断或正式基因注释。${warnings.length ? ` 另外：${escapeHtml(warnings.slice(0, 2).join(' '))}` : ''}</span></div>`;
  }

  /* --------------------------------------------------------------------------
     Result-level interactions and copy actions
     -------------------------------------------------------------------------- */
  function toggleChartTable(button) {
    const id = button.dataset.chartTable;
    const container = document.getElementById(`${id}-table`);
    const def = state.charts.get(id);
    if (!container || !def) return;
    const open = button.getAttribute('aria-expanded') === 'true';
    if (open) {
      button.setAttribute('aria-expanded', 'false');
      container.hidden = true;
      container.classList.remove('is-open');
      return;
    }
    buildChartTable(container, def);
    container.hidden = false;
    container.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
  }

  function toggleBlockTable(button) {
    const id = button.getAttribute('aria-controls') || button.dataset.blockToggle;
    const container = document.getElementById(id);
    if (!container) return;
    const open = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', open ? 'false' : 'true');
    container.hidden = open;
    container.classList.toggle('is-open', !open);
  }

  function copySelectedOrf() {
    if (!state.job) return;
    const orf = (state.job.orfs?.top || []).find(item => item.id === state.selectedOrfId);
    if (!orf) {
      toast('请先选择一个 ORF。', 'warning');
      return;
    }
    copyText(orf.protein, `已复制 ${orf.id} 的翻译序列`);
  }

  function copyCurrentFrame() {
    if (!state.job) return;
    const frame = (state.job.translation?.frames || []).find(item => item.label === state.selectedFrame);
    if (!frame) {
      toast('没有可复制的翻译读框。', 'warning');
      return;
    }
    copyText(frame.sequence, `已复制 ${frame.label} 读框的翻译`);
  }

  document.addEventListener('click', event => {
    const chartTableButton = event.target.closest('[data-chart-table]');
    if (chartTableButton) {
      event.preventDefault();
      toggleChartTable(chartTableButton);
      return;
    }
    const blockButton = event.target.closest('[data-block-toggle]');
    if (blockButton) {
      event.preventDefault();
      toggleBlockTable(blockButton);
      return;
    }
    if (event.target.closest('[data-copy-sequence]')) {
      if (!state.job) return;
      copyText(state.job.sequence, '完整序列已复制');
      return;
    }
    if (event.target.closest('[data-copy-orf]')) {
      copySelectedOrf();
      return;
    }
    if (event.target.closest('[data-copy-frame]')) {
      copyCurrentFrame();
    }
  });

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (state.job) refreshChartTheme();
    }).catch(() => {});
  }


})();
