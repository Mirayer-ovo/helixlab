'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'report.css'), 'utf8');
let FONT_BASE64 = '';
try {
  FONT_BASE64 = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'fonts', 'manrope-latin-variable.woff2')).toString('base64');
} catch {
  FONT_BASE64 = '';
}
const REPORT_CSS = CSS.replace('__MANROPE_WOFF2__', FONT_BASE64);

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const fmt = (value, digits = 0) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
};

const shortNum = value => {
  if (!Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const safeUrl = url => {
  if (!url || typeof url !== 'string') return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (!/(^|\.)ncbi\.nlm\.nih\.gov$/i.test(parsed.hostname) && !/(^|\.)uniprot\.org$/i.test(parsed.hostname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
};

const dateTime = iso => {
  const date = iso ? new Date(iso) : new Date();
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
      timeZone: 'Asia/Shanghai'
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
};

const sequenceChecksum = sequence =>
  crypto.createHash('sha256').update(String(sequence || '')).digest('hex');

const logoMark = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M8.2 3.2c4.2 3.1 4.2 6.1 0 9.2s-4.2 6.1 0 9.2" stroke="white" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M15.8 3.2c-4.2 3.1-4.2 6.1 0 9.2s4.2 6.1 0 9.2" stroke="white" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M9.3 6.5h5.4M8.2 10.1h7.6M8.2 14.6h7.6M9.3 18.1h5.4" stroke="white" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>
</svg>`;

function renderBadges(badges = []) {
  return badges.slice(0, 5).map(badge =>
    `<span class="badge ${esc(badge.tone || '')}">${esc(badge.label)}</span>`
  ).join('');
}

function renderMetrics(stats = []) {
  return stats.slice(0, 4).map(stat => `
    <div class="metric">
      <div class="label">${esc(stat.label)}</div>
      <div class="value">${esc(stat.value)}${stat.unit ? `<span class="unit">${esc(stat.unit)}</span>` : ''}</div>
      ${stat.visual === 'meter' && Number.isFinite(stat.meter) ? `<div class="meter"><span style="width:${Math.max(0, Math.min(100, stat.meter)).toFixed(1)}%"></span></div>` : ''}
      ${stat.hint ? `<div class="hint">${esc(stat.hint)}</div>` : ''}
    </div>
  `).join('');
}

function renderInsights(insights = []) {
  return `<ul class="insight-list">${insights.slice(0, 4).map(text => `<li>${esc(text)}</li>`).join('')}</ul>`;
}

function renderQuality(quality = []) {
  const selected = [
    ...quality.filter(item => item.state === 'warn'),
    ...quality.filter(item => item.state === 'pass'),
    ...quality.filter(item => item.state === 'info')
  ].slice(0, 3);
  return selected.map(item => `
    <div class="quality-line">
      <span class="quality-dot ${item.state === 'warn' ? 'warn' : item.state === 'info' ? 'info' : ''}"></span>
      <div><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></div>
    </div>
  `).join('');
}

function compSegmentLabel(pct) {
  if (pct >= 8) return `${Number(pct).toFixed(pct >= 10 ? 0 : 1)}%`;
  return '';
}

function renderCompositionBar(entries, kind) {
  const filtered = entries.filter(entry => entry.count > 0 || entry.pct > 0);
  return `
    <div class="composition-bar" role="img" aria-label="${kind === 'protein' ? '氨基酸类别组成' : '碱基组成'}">
      ${filtered.map(entry => `<div class="seg seg-${esc(entry.color || 'neutral')}" style="flex:${Math.max(entry.pct, 0.05)} 1 0" title="${esc(entry.label || entry.name)} ${esc(entry.pct)}%">${esc(compSegmentLabel(entry.pct))}</div>`).join('')}
    </div>
    <div class="legend">
      ${filtered.map(entry => `<span class="legend-item"><i class="legend-dot seg-${esc(entry.color || 'neutral')}"></i>${esc(entry.label || entry.name)} <span class="legend-value">${esc(entry.pct)}%</span></span>`).join('')}
    </div>
  `;
}

function renderNtCompositionTable(composition) {
  return `
    <table class="data">
      <thead><tr><th>字符</th><th class="num">计数</th><th class="num">占全长</th><th>说明</th></tr></thead>
      <tbody>
        ${composition.counts.map(entry => {
          const note = entry.key === composition.baseLetter
            ? (entry.key === 'U' ? 'RNA 中的尿嘧啶' : 'DNA 中的胸腺嘧啶')
            : entry.key === 'N' ? 'IUPAC 模糊碱基' : '标准碱基';
          return `<tr><td class="mono">${esc(entry.key)}</td><td class="num">${fmt(entry.count)}</td><td class="num">${fmt(entry.pct, 2)}%</td><td>${note}</td></tr>`;
        }).join('')}
      </tbody>
    </table>
  `;
}

function renderAaGroupTable(groups) {
  if (!groups) return '';
  return `
    <table class="data">
      <thead><tr><th>残基类别</th><th class="num">数量</th><th class="num">占比</th><th>组成</th></tr></thead>
      <tbody>
        ${groups.map(group => `<tr><td>${esc(group.name)}</td><td class="num">${fmt(group.count)}</td><td class="num">${fmt(group.pct, 2)}%</td><td><span class="legend-dot seg-${esc(group.color)}" style="display:inline-block;vertical-align:-1px"></span></td></tr>`).join('')}
      </tbody>
    </table>
  `;
}

function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [min || 0];
  const rough = (max - min) / Math.max(1, count - 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / power;
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * power;
  const start = Math.ceil(min / step) * step;
  const ticks = [];
  for (let value = start; value <= max + step * 0.001; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }
  return ticks;
}

function lineChartSvg(points, options = {}) {
  const valid = (points || []).filter(point => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]));
  if (valid.length < 2) return '<p class="caption">数据点不足以绘制该图。</p>';
  const {
    width = 800,
    height = 230,
    color = '#2a78d6',
    yMin,
    yMax,
    xLabel = '',
    yLabel = '',
    threshold = null,
    thresholdLabel = '',
    bands = [],
    markerX = null,
    markerLabel = '',
    xFormatter = value => shortNum(value),
    yFormatter = value => shortNum(value),
    area = true,
    unitSuffix = '',
    id = 'chart'
  } = options;

  const margin = { left: 55, right: 22, top: 18, bottom: 37 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const xs = valid.map(point => point[0]);
  const ys = valid.map(point => point[1]);
  let lo = Number.isFinite(yMin) ? yMin : Math.min(...ys);
  let hi = Number.isFinite(yMax) ? yMax : Math.max(...ys);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  if (!Number.isFinite(yMin)) lo -= pad;
  if (!Number.isFinite(yMax)) hi += pad;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const xScale = x => margin.left + ((x - minX) / (maxX - minX || 1)) * plotW;
  const yScale = y => margin.top + (1 - ((y - lo) / (hi - lo || 1))) * plotH;
  const ticks = niceTicks(lo, hi, 5);
  const xTicks = [minX, Math.round((minX + maxX) / 2), maxX];

  const path = valid.map((point, index) => `${index === 0 ? 'M' : 'L'}${xScale(point[0]).toFixed(1)},${yScale(point[1]).toFixed(1)}`).join(' ');
  const areaPath = `${path} L${xScale(valid[valid.length - 1][0]).toFixed(1)},${(margin.top + plotH).toFixed(1)} L${xScale(valid[0][0]).toFixed(1)},${(margin.top + plotH).toFixed(1)} Z`;
  const last = valid[valid.length - 1];
  const labelX = Math.min(xScale(last[0]), width - margin.right - 12);
  const labelY = Math.max(margin.top + 9, Math.min(yScale(last[1]) - 8, margin.top + plotH - 5));

  const bandRects = (bands || []).slice(0, 14).map(band => {
    const x1 = xScale(Math.max(minX, band.start));
    const x2 = xScale(Math.min(maxX, band.end));
    return `<rect x="${x1.toFixed(1)}" y="${margin.top}" width="${Math.max(1, x2 - x1).toFixed(1)}" height="${plotH}" fill="#f3c96a" opacity=".14"/>`;
  }).join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(options.ariaLabel || '序列分析折线图')}" xmlns="http://www.w3.org/2000/svg">
      <title>${esc(options.ariaLabel || '序列分析折线图')}</title>
      <desc>${esc(options.description || '单序列折线图')}</desc>
      <rect x="0" y="0" width="${width}" height="${height}" fill="#fffdf8"/>
      ${bandRects}
      ${ticks.map(tick => {
        const y = yScale(tick);
        return `<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${width - margin.right}" y2="${y.toFixed(1)}" stroke="#e5e8e2" stroke-width="1"/>
          <text x="${margin.left - 9}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#78847d" font-family="Report Sans, Segoe UI, sans-serif" font-size="10">${esc(yFormatter(tick))}${esc(unitSuffix)}</text>`;
      }).join('')}
      ${Number.isFinite(threshold) ? `
        <line x1="${margin.left}" y1="${yScale(threshold).toFixed(1)}" x2="${width - margin.right}" y2="${yScale(threshold).toFixed(1)}" stroke="#b17500" stroke-width="1.2" stroke-dasharray="4 4" opacity=".75"/>
        <text x="${width - margin.right}" y="${(yScale(threshold) - 5).toFixed(1)}" text-anchor="end" fill="#9b6900" font-size="9">${esc(thresholdLabel || `阈值 ${threshold}`)}</text>
      ` : ''}
      ${Number.isFinite(markerX) ? `
        <line x1="${xScale(markerX).toFixed(1)}" y1="${margin.top}" x2="${xScale(markerX).toFixed(1)}" y2="${margin.top + plotH}" stroke="#0e7a5f" stroke-width="1.2"/>
        <text x="${(xScale(markerX) + 5).toFixed(1)}" y="${margin.top + 11}" fill="#075541" font-size="9" font-weight="600">${esc(markerLabel)}</text>
      ` : ''}
      ${area ? `<path d="${areaPath}" fill="${color}" opacity=".08"/>` : ''}
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <line x1="${margin.left}" y1="${margin.top + plotH}" x2="${width - margin.right}" y2="${margin.top + plotH}" stroke="#c5cec4" stroke-width="1"/>
      <circle cx="${xScale(last[0]).toFixed(1)}" cy="${yScale(last[1]).toFixed(1)}" r="4" fill="${color}" stroke="#fffdf8" stroke-width="2"/>
      <text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="end" fill="#12231c" font-size="10" font-weight="650">${esc(yFormatter(last[1]))}${esc(unitSuffix)}</text>
      ${xTicks.map((tick, index) => `<text x="${xScale(tick).toFixed(1)}" y="${height - 13}" text-anchor="${index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}" fill="#78847d" font-size="10">${esc(xFormatter(tick))}</text>`).join('')}
      ${xLabel ? `<text x="${margin.left + plotW / 2}" y="${height - 1}" text-anchor="middle" fill="#78847d" font-size="9">${esc(xLabel)}</text>` : ''}
      ${yLabel ? `<text x="13" y="${margin.top + plotH / 2}" text-anchor="middle" fill="#78847d" font-size="9" transform="rotate(-90 13 ${margin.top + plotH / 2})">${esc(yLabel)}</text>` : ''}
    </svg>
  `;
}

function orfMapSvg(orfs, sequenceLength, unit) {
  const items = (orfs || []).slice(0, 5);
  if (!items.length) return '<p class="caption">没有可展示的 ORF。</p>';
  const width = 800;
  const left = 52;
  const right = 28;
  const plotW = width - left - right;
  const arrow = 7;
  const scale = value => left + (value / Math.max(1, sequenceLength)) * plotW;
  const lanes = { '+': [], '-': [] };
  const laneHeight = 15;
  const gap = 4;
  const placed = items.map((orf, index) => {
    const x1 = scale(orf.start - 1);
    const x2 = Math.max(x1 + 3, scale(orf.end));
    const laneList = lanes[orf.strand] || lanes['+'];
    let lane = 0;
    while (laneList[lane] !== undefined && x1 < laneList[lane] + 8) lane += 1;
    laneList[lane] = x2;
    return { ...orf, x1, x2, lane, index };
  });
  const maxPlus = Math.max(0, ...placed.filter(o => o.strand === '+').map(o => o.lane));
  const maxMinus = Math.max(0, ...placed.filter(o => o.strand === '-').map(o => o.lane));
  const yBasePlus = 30 + (maxPlus + 1) * (laneHeight + gap) + 8;
  const yBaseMinus = yBasePlus + 34;
  const footY = yBaseMinus + (maxMinus + 1) * (laneHeight + gap) + 13;
  const svgHeight = footY + 14;

  const paths = placed.map(orf => {
    const y0 = orf.strand === '+' ? yBasePlus - (orf.lane + 1) * (laneHeight + gap) : yBaseMinus + orf.lane * (laneHeight + gap);
    const h = laneHeight;
    const arrowWidth = Math.min(arrow, Math.max(3, orf.x2 - orf.x1 - 2));
    const highlighted = orf.id === items[0].id;
    const fill = highlighted ? '#2a78d6' : orf.strand === '+' ? '#2a78d6' : '#eb6834';
    const opacity = highlighted ? '1' : '.72';
    const text = orf.x2 - orf.x1 > 50 ? `${orf.id.replace(/^[fr]\d+_/, '')}` : '';
    const labelColor = orf.strand === '+' ? '#ffffff' : '#2a160d';
    if (orf.strand === '+') {
      return `
        <g>
          <path d="M${orf.x1.toFixed(1)},${y0} h${Math.max(1, orf.x2 - orf.x1 - arrowWidth).toFixed(1)} l${arrowWidth.toFixed(1)},${(h / 2).toFixed(1)} l${(-arrowWidth).toFixed(1)},${(h / 2).toFixed(1)} h${(-Math.max(1, orf.x2 - orf.x1 - arrowWidth)).toFixed(1)} Z" fill="${fill}" opacity="${opacity}"/>
          ${text ? `<text x="${(orf.x1 + 4).toFixed(1)}" y="${(y0 + h / 2 + 3).toFixed(1)}" fill="${labelColor}" font-size="7.4" font-family="Report Sans, Segoe UI, sans-serif" font-weight="620">${esc(text)}</text>` : ''}
        </g>`;
    }
    return `
      <g>
        <path d="M${orf.x2.toFixed(1)},${y0} h${(-Math.max(1, orf.x2 - orf.x1 - arrowWidth)).toFixed(1)} l${(-arrowWidth).toFixed(1)},${(h / 2).toFixed(1)} l${arrowWidth.toFixed(1)},${(h / 2).toFixed(1)} h${Math.max(1, orf.x2 - orf.x1 - arrowWidth).toFixed(1)} Z" fill="${fill}" opacity="${opacity}"/>
        ${text ? `<text x="${(orf.x1 + 4).toFixed(1)}" y="${(y0 + h / 2 + 3).toFixed(1)}" fill="${labelColor}" font-size="7.4" font-family="Report Sans, Segoe UI, sans-serif" font-weight="620">${esc(text)}</text>` : ''}
      </g>`;
  }).join('');

  return `
    <svg viewBox="0 0 ${width} ${svgHeight}" role="img" aria-label="ORF 位置示意图" xmlns="http://www.w3.org/2000/svg">
      <title>ORF 位置示意图</title>
      <rect width="${width}" height="${svgHeight}" fill="#fffdf8"/>
      <text x="${left}" y="18" fill="#78847d" font-size="9" font-family="Report Sans, Segoe UI, sans-serif">${esc(unit === 'nt' ? 'RNA' : 'DNA')} 序列坐标</text>
      <text x="${width - right}" y="18" text-anchor="end" fill="#78847d" font-size="9" font-family="Report Sans, Segoe UI, sans-serif">${fmt(sequenceLength)} ${esc(unit)}</text>
      <line x1="${left}" y1="${yBasePlus}" x2="${width - right}" y2="${yBasePlus}" stroke="#dce2da" stroke-width="1"/>
      <line x1="${left}" y1="${yBaseMinus}" x2="${width - right}" y2="${yBaseMinus}" stroke="#dce2da" stroke-width="1"/>
      <text x="${left - 8}" y="${yBasePlus + 3}" text-anchor="end" fill="#2a78d6" font-size="8.5" font-family="Report Sans, Segoe UI, sans-serif">+ 链</text>
      <text x="${left - 8}" y="${yBaseMinus + 3}" text-anchor="end" fill="#eb6834" font-size="8.5" font-family="Report Sans, Segoe UI, sans-serif">− 链</text>
      <text x="${left}" y="${footY}" fill="#78847d" font-size="8" font-family="Report Sans, Segoe UI, sans-serif">5′</text>
      <text x="${width - right}" y="${footY}" text-anchor="end" fill="#78847d" font-size="8" font-family="Report Sans, Segoe UI, sans-serif">3′</text>
      ${paths}
    </svg>
  `;
}

function renderOrfTable(orfs) {
  const items = (orfs?.top || []).slice(0, 5);
  if (!items.length) return '<p class="caption">当前参数下没有发现符合条件的 ORF。</p>';
  return `
    <table class="data">
      <thead><tr><th>编号</th><th>位置</th><th>链</th><th class="num">长度</th><th>起始</th><th>终止</th><th>状态</th></tr></thead>
      <tbody>
        ${items.map((orf, index) => `<tr class="${index === 0 ? 'emphasis' : ''}">
          <td class="mono">${esc(orf.id)}</td>
          <td class="mono">${fmt(orf.start)}–${fmt(orf.end)}</td>
          <td class="mono">${esc(orf.strand)}</td>
          <td class="num">${fmt(orf.aaLength)} aa</td>
          <td class="mono">${esc(orf.startCodon)}</td>
          <td class="mono">${esc(orf.stopCodon || '—')}</td>
          <td>${orf.complete ? '完整' : '开放'}${orf.id === orfs.longest?.id ? ' · 主候选' : ''}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  `;
}

function renderRestrictionTable(restriction) {
  if (!restriction) return '';
  const items = (restriction.enzymes || []).slice(0, 8);
  if (!items.length) return '<p class="caption">未发现内置酶切位点。</p>';
  return `
    <table class="data">
      <thead><tr><th>酶</th><th>识别序列</th><th>切割</th><th class="num">位点数</th><th>位点（前 5 个）</th></tr></thead>
      <tbody>
        ${items.map(enzyme => `<tr>
          <td><strong>${esc(enzyme.name)}</strong><span class="sub">${esc(enzyme.note)}</span></td>
          <td class="mono">${esc(enzyme.site)}</td>
          <td class="mono">${esc(enzyme.cut)}</td>
          <td class="num">${fmt(enzyme.count)}</td>
          <td class="mono">${(enzyme.positions || []).slice(0, 5).map(pos => `${fmt(pos.position)}${pos.strand === '-' ? '↓' : ''}`).join(', ')}${enzyme.count > 5 ? ' …' : ''}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  `;
}

function renderCodonTable(codonUsage) {
  if (!codonUsage?.top?.length) return '<p class="caption">没有足够的编码序列用于密码子统计。</p>';
  const max = Math.max(...codonUsage.top.map(item => item.frequency), 1);
  return `
    <table class="data">
      <thead><tr><th>密码子</th><th>氨基酸</th><th class="num">计数</th><th class="num">每千密码子</th><th class="num">RSCU</th><th>相对频率</th></tr></thead>
      <tbody>
        ${codonUsage.top.slice(0, 8).map(item => `<tr>
          <td class="mono">${esc(item.codon)}</td>
          <td>${esc(item.aaLabel)}</td>
          <td class="num">${fmt(item.count)}</td>
          <td class="num">${fmt(item.frequency, 1)}</td>
          <td class="num">${fmt(item.rscu, 2)}</td>
          <td><div class="mini-bar"><span style="width:${Math.max(2, (item.frequency / max) * 100).toFixed(1)}%"></span></div></td>
        </tr>`).join('')}
      </tbody>
    </table>
  `;
}

function renderMotifsTable(motifs) {
  if (!motifs?.length) return '<p class="caption">未命中内置线性基序模式。</p>';
  return `
    <table class="data">
      <thead><tr><th>模式</th><th>类别</th><th>位置</th><th>命中序列</th></tr></thead>
      <tbody>
        ${motifs.slice(0, 10).map(hit => `<tr>
          <td><strong>${esc(hit.name)}</strong><span class="sub">${esc(hit.pattern)}</span></td>
          <td>${esc(hit.category)}</td>
          <td class="mono">${fmt(hit.start)}–${fmt(hit.end)}</td>
          <td class="mono">${esc(hit.sequence)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
    ${motifs.length > 10 ? `<p class="caption">共 ${fmt(motifs.length)} 个命中，报告展示前 10 个；完整列表见工作台。</p>` : ''}
  `;
}

function renderSecondary(secondary) {
  if (!secondary?.summary) return '';
  const summary = secondary.summary;
  const segments = [
    { key: 'helix', label: 'α-螺旋', pct: summary.helix || 0 },
    { key: 'sheet', label: 'β-折叠', pct: summary.sheet || 0 },
    { key: 'coil', label: '转角 / 无规', pct: summary.coil || 0 }
  ];
  return `
    <div class="structure-summary" role="img" aria-label="二级结构倾向组成">
      ${segments.map(segment => `<div class="${segment.key}" style="flex:${Math.max(0.05, segment.pct)} 1 0">${segment.pct >= 8 ? segment.pct.toFixed(0) + '%' : ''}</div>`).join('')}
    </div>
    <div class="structure-legend">
      ${segments.map(segment => `<span><i class="seg-${segment.key === 'helix' ? 's1' : segment.key === 'sheet' ? 's2' : 's3'}"></i>${segment.label} · ${fmt(segment.pct, 1)}%</span>`).join('')}
    </div>
    <p class="caption">根据 Chou–Fasman 残基倾向在 7 残基窗口内平滑取最大值得到，仅用于序列层面的探索，不代表实验解析的二级结构。</p>
  `;
}

function propertyGrid(properties) {
  return `<dl class="kv-grid">
    ${properties.map(prop => `<div><dt>${esc(prop.label)}</dt><dd><strong>${esc(prop.display)}</strong> <span class="small muted">${esc(prop.unit || '')}</span></dd><span class="tiny muted">${esc(prop.hint || '')}</span></div>`).join('')}
  </dl>`;
}

function sequencePreview(sequence, max = 220) {
  if (!sequence) return '';
  const shown = sequence.slice(0, max);
  const formatted = shown.match(/.{1,60}/g)?.join('\n') || shown;
  return `<div class="sequence-block">${esc(formatted).replace(/\n/g, '<br>')}${sequence.length > max ? `<br><span class="muted">… 共 ${fmt(sequence.length)} aa</span>` : ''}</div>`;
}

function buildFooter(job, generatedAt) {
  return `
    <footer class="report-footer">
      <div>
        <div class="footer-brand">HelixLab · Sequence Analysis Report</div>
        <div>本报告由 HelixLab 自动生成。计算性结果不构成临床诊断、功能验证或发表级结论。</div>
      </div>
      <div class="footer-meta">
        Job ${esc(job.jobId || '—')}<br>
        生成时间 ${esc(dateTime(generatedAt))}<br>
        标准序列分析 · v${esc(job.schemaVersion || 1)}
      </div>
    </footer>
  `;
}

function generateReportHtml(job) {
  if (!job) throw new Error('Report job is required');
  const isProtein = job.molecule?.type === 'protein';
  const metadata = job.metadata || {};
  const title = metadata.title || job.header || '未命名序列';
  const organism = metadata.organism || metadata.source || '';
  const sourceLabel = metadata.database || (job.source?.mode === 'example' ? '内置示例' : '用户粘贴序列');
  const accession = metadata.version || metadata.accession || job.source?.accession || '';
  const unit = job.molecule?.unit || (isProtein ? 'aa' : 'bp');
  const generatedAt = job.createdAt || new Date().toISOString();
  const checksum = job.checksum || sequenceChecksum(job.sequence || '');
  const sourceUrl = safeUrl(job.source?.url || metadata.url);
  const recordType = metadata.moleculeType || job.molecule?.recordType || '';
  const typeText = isProtein ? '蛋白质序列' : (recordType && !/^(dna|rna)$/i.test(recordType) ? `核酸 · ${recordType}` : (job.molecule?.label || '核酸'));
  const proteinParams = '理论 pI · 电荷曲线 · GRAVY · Chou–Fasman 倾向';
  const composition = job.composition || {};
  const compositionEntries = isProtein ? (composition.groups || []) : (composition.counts || []);
  const analysisParams = isProtein
    ? proteinParams
    : `最小 ORF ${job.orfs?.minAa || 30} aa · ${job.orfs?.startMode === 'extended' ? 'ATG/GTG/TTG' : 'ATG'} 起始 · 标准遗传密码`;
  const window = !isProtein ? (job.windows?.[Math.min(1, Math.max(0, (job.windows?.length || 1) - 1))] || job.windows?.[0]) : null;
  const gcPoints = window?.gc || [];
  const gcValues = gcPoints.map(point => point[1]).filter(Number.isFinite);
  const gcMean = gcValues.length ? gcValues.reduce((a, b) => a + b, 0) / gcValues.length : 0;
  const gcMin = gcValues.length ? Math.min(...gcValues) : 0;
  const gcMax = gcValues.length ? Math.max(...gcValues) : 0;
  const hydro = job.protein?.hydropathy;
  const hydroValues = (hydro?.points || []).map(point => point[1]).filter(Number.isFinite);
  const hydroMean = hydroValues.length ? hydroValues.reduce((a, b) => a + b, 0) / hydroValues.length : 0;
  const secondary = job.protein?.secondary;
  const motifs = job.protein?.motifs || [];
  const proteinScope = job.protein?.scope === 'longest_orf' ? '最长 ORF 翻译产物' : '输入蛋白质';
  const analysisTarget = isProtein ? '输入蛋白质' : (job.molecule?.type === 'rna' ? 'RNA 序列' : '核酸序列');
  const reference = metadata.references?.[0];
  const referencePmid = reference?.pubmed ? (String(reference.pubmed).match(/\d{3,9}/) || [])[0] : null;
  const longestOrf = job.orfs?.longest;
  const derivedProtein = job.protein;
  const quality = job.quality || [];
  const warnings = job.warnings || [];
  const sourceAccession = accession || metadata.name || '—';

  const factItems = [
    ['登录 / 名称', sourceAccession],
    ['数据类型', job.molecule?.label || (isProtein ? '蛋白质' : '核酸')],
    ['序列长度', `${fmt(job.molecule?.length)} ${unit}`],
    ['拓扑结构', metadata.topology && metadata.topology !== 'unknown' ? metadata.topology : '未注明'],
    ['GC 含量', isProtein ? '不适用' : `${fmt(composition.gc?.percent, 2)}%`],
    ['序列校验', checksum.slice(0, 20) + '…'],
    ['数据来源', sourceLabel],
    ['分析时间', dateTime(generatedAt)]
  ];

  const executiveChecks = renderQuality(quality);

  const seqLandscape = isProtein
    ? (hydro?.points?.length
      ? `<div class="card avoid-break">
          <div class="figure-meta">
            <div><div class="figure-title">Kyte–Doolittle 疏水性分布</div><div class="caption">9 残基滑动窗口 · 阴影为 ≥ 1.6 的疏水候选区</div></div>
            <div class="figure-value">均值 ${fmt(hydroMean, 2)}<br>${fmt(hydroValues.length ? Math.min(...hydroValues) : 0, 2)} 至 ${fmt(hydroValues.length ? Math.max(...hydroValues) : 0, 2)}</div>
          </div>
          <div class="chart-wrap">${lineChartSvg(hydro.points, {
            ariaLabel: '蛋白质疏水性分布图', description: 'Kyte-Doolittle 疏水性随残基位置变化',
            yMin: Math.min(-4.5, Math.floor(Math.min(...(hydroValues.length ? hydroValues : [0])))), yMax: Math.max(4.5, Math.ceil(Math.max(...(hydroValues.length ? hydroValues : [0])))),
            color: '#2a78d6', xLabel: '残基位置 (aa)', yLabel: 'GRAVY', threshold: 1.6, thresholdLabel: '疏水阈值 1.6',
            bands: hydro.regions || [], xFormatter: value => `${fmt(value)}`, markerX: null
          })}</div>
          <div class="caption">疏水产区的边界由序列窗口阈值决定；该图不是跨膜拓扑预测，不应单独用于功能判定。</div>
        </div>`
      : '<p class="caption">蛋白质过短，无法生成疏水性滑动窗口图。</p>')
    : (gcPoints.length
      ? `<div class="card avoid-break">
          <div class="figure-meta">
            <div><div class="figure-title">GC 含量沿序列分布</div><div class="caption">窗口 ${fmt(window?.window)} ${esc(unit)} · 步长 ${fmt(window?.step)} ${esc(unit)}</div></div>
            <div class="figure-value">均值 ${fmt(gcMean, 1)}%<br>${fmt(gcMin, 1)}–${fmt(gcMax, 1)}%</div>
          </div>
          <div class="chart-wrap">${lineChartSvg(gcPoints, {
            ariaLabel: 'GC 含量沿序列分布图', description: 'GC 含量滑动窗口曲线',
            yMin: 0, yMax: 100, color: '#2a78d6', xLabel: `序列位置 (${unit})`, yLabel: 'GC %',
            threshold: null, thresholdLabel: '', xFormatter: value => fmt(value), unitSuffix: '%'
          })}</div>
          <div class="caption">GC 含量只统计 A/C/G/T${job.molecule?.type === 'rna' ? '(U)' : ''}；模糊碱基未纳入分母。曲线平滑程度取决于窗口大小。</div>
        </div>`
      : '<p class="caption">序列过短，无法生成 GC 滑动窗口图。</p>');

  const compositionPage = `
    <section class="page page-break">
      <div class="page-kicker">HelixLab · ${esc(sourceAccession)} · ${esc(typeText)}</div>
      <div class="section-head">
        <div><div class="eyebrow">01 · Composition</div><h2>组成与序列景观</h2><p>从碱基或氨基酸组成，定位序列的宏观偏向。</p></div>
        <div class="section-number">01</div>
      </div>
      <div class="grid-2">
        <div class="card avoid-break">
          <div class="card-title"><h3>${isProtein ? '氨基酸类别组成' : '碱基组成'}</h3><span class="cap">全长占比</span></div>
          ${renderCompositionBar(compositionEntries, isProtein ? 'protein' : 'nucleotide')}
          <div class="composition-note">
            ${isProtein ? `
              <div><span class="k">有效残基数</span><span class="v">${fmt(composition.totals?.valid)} aa</span></div>
              <div><span class="k">非标准 / 模糊</span><span class="v">${fmt(composition.totals?.nonstandard)}</span></div>
            ` : `
              <div><span class="k">GC 含量</span><span class="v">${fmt(composition.gc?.percent, 2)}%</span></div>
              <div><span class="k">${job.molecule?.type === 'rna' ? 'AU' : 'AT'} 含量</span><span class="v">${fmt(composition.at?.percent, 2)}%</span></div>
              <div><span class="k">GC skew</span><span class="v">${fmt(composition.gcSkew, 3)}</span></div>
            `}
          </div>
          <div class="caption">${isProtein ? '分类采用常用侧链性质分组。' : 'GC 含量仅使用 A/C/G/T(U) 计算，不包含模糊碱基。'}</div>
        </div>
        <div class="card avoid-break">
          <div class="card-title"><h3>${isProtein ? '氨基酸组成明细' : '组成计数'}</h3><span class="cap">${isProtein ? '前 8 位残基' : '全序列'}</span></div>
          ${isProtein
            ? `<table class="data"><thead><tr><th>残基</th><th>名称</th><th class="num">计数</th><th class="num">占比</th></tr></thead><tbody>
                ${(composition.counts || []).slice().sort((a, b) => b.count - a.count).slice(0, 8).map(entry => `<tr><td class="mono">${esc(entry.key)}</td><td>${esc(entry.name)} <span class="muted">${esc(entry.label.split('·')[1] || '')}</span></td><td class="num">${fmt(entry.count)}</td><td class="num">${fmt(entry.pct, 2)}%</td></tr>`).join('')}
              </tbody></table>`
            : renderNtCompositionTable(composition)}
        </div>
      </div>
      <div class="section">
        ${seqLandscape}
      </div>
      <div class="grid-2" style="margin-top:6mm">
        <div class="card avoid-break">
          <div class="card-title"><h3>序列事实</h3><span class="cap">PROVENANCE</span></div>
          <dl class="kv-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            ${factItems.slice(0, 8).map(([key, value]) => `<div><dt>${esc(key)}</dt><dd class="${key === '序列校验' || key === '登录 / 名称' ? 'mono' : ''}">${esc(value)}</dd></div>`).join('')}
          </dl>
        </div>
        <div class="card avoid-break">
          <div class="card-title"><h3>质量提示</h3><span class="cap">QUALITY FLAGS</span></div>
          ${executiveChecks || '<p class="caption">未生成质量提示。</p>'}
          ${warnings.length ? `<div class="warning-box" style="margin-top:4mm"><strong>需要注意</strong>${esc(warnings.slice(0, 3).join(' '))}</div>` : ''}
        </div>
      </div>
    </section>
  `;

  let middlePage = '';
  if (isProtein) {
    middlePage = `
      <section class="page">
        <div class="page-kicker">HelixLab · Physicochemical profile</div>
        <div class="section-head">
          <div><div class="eyebrow">02 · Protein biophysics</div><h2>蛋白质理化性质</h2><p>基于一维序列的电荷、疏水性和结构倾向推算。</p></div>
          <div class="section-number">02</div>
        </div>
        <div class="card">
          <div class="card-title"><h3>ProtParam 风格性质估算</h3><span class="cap">${esc(proteinScope)} · ${fmt(job.protein?.length)} aa</span></div>
          ${propertyGrid(job.protein?.properties || [])}
        </div>
        <div class="grid-2" style="margin-top:6mm">
          <div class="card avoid-break">
            <div class="card-title"><h3>电荷随 pH 变化</h3><span class="cap">pI = ${fmt(job.protein?.rawProperties?.pI, 2)}</span></div>
            <div class="chart-wrap">${lineChartSvg(job.protein?.chargeCurve || [], {
              ariaLabel: '蛋白质净电荷随 pH 变化图', description: '净电荷随 pH 的 Henderson-Hasselbalch 估算',
              color: '#2a78d6', xLabel: 'pH', yLabel: '净电荷 (e)', markerX: job.protein?.rawProperties?.pI, markerLabel: `pI ${fmt(job.protein?.rawProperties?.pI, 2)}`,
              xFormatter: value => Number(value).toFixed(0)
            })}</div>
            <div class="caption">使用平均 pKa 估算；实际电离状态会随缓冲环境与修饰改变。</div>
          </div>
          <div class="card avoid-break">
            <div class="card-title"><h3>二级结构倾向</h3><span class="cap">Chou–Fasman heuristic</span></div>
            ${renderSecondary(secondary)}
            <div class="warning-box" style="margin-top:5mm"><strong>解读边界</strong>该图表示残基层面的倾向分类，准确的三维结构和二级结构需要实验解析或独立的结构预测工具。</div>
          </div>
        </div>
        ${job.protein?.hydrophobicRegions?.length ? `
        <div class="card avoid-break" style="margin-top:6mm">
          <div class="card-title"><h3>疏水候选区</h3><span class="cap">KD window 9 · threshold 1.6</span></div>
          <table class="data"><thead><tr><th>区间</th><th class="num">长度</th><th class="num">最高窗口分数</th><th>说明</th></tr></thead><tbody>
            ${job.protein.hydrophobicRegions.map(region => `<tr><td class="mono">${fmt(region.start)}–${fmt(region.end)}</td><td class="num">${fmt(region.length)} aa</td><td class="num">${fmt(region.maxScore, 2)}</td><td>连续疏水窗口，可能是跨膜或疏水核心候选</td></tr>`).join('')}
          </tbody></table>
        </div>` : ''}
      </section>
    `;
  } else {
    middlePage = `
      <section class="page">
        <div class="page-kicker">HelixLab · Coding architecture</div>
        <div class="section-head">
          <div><div class="eyebrow">02 · Coding architecture</div><h2>ORF 与编码结构</h2><p>双链、三读框扫描；同终止子保留最长起始候选。</p></div>
          <div class="section-number">02</div>
        </div>
        <div class="card orf-block">
          <div class="orf-summary">
            <div><span class="k">完整 ORF</span><span class="v">${fmt(job.orfs?.complete)}</span></div>
            <div><span class="k">候选总数</span><span class="v">${fmt(job.orfs?.total)}</span></div>
            <div><span class="k">最小长度</span><span class="v">${fmt(job.orfs?.minAa)} aa</span></div>
            <div><span class="k">起始密码子</span><span class="v">${job.orfs?.startMode === 'extended' ? 'ATG / GTG / TTG' : 'ATG'}</span></div>
            <div><span class="k">主候选</span><span class="v">${longestOrf ? `${fmt(longestOrf.aaLength)} aa` : '—'}</span></div>
          </div>
          <div class="chart-wrap">${orfMapSvg(job.orfs?.top || [], job.molecule?.length || 0, unit)}</div>
          <div class="caption">箭头表示 ORF 的 5′→3′ 方向与相对长度。展示按 aa 长度排序的前 ${Math.min(5, job.orfs?.top?.length || 0)} 个候选；完整结果见工作台。</div>
        </div>
        <div class="card" style="margin-top:6mm">
          <div class="card-title"><h3>候选 ORF</h3><span class="cap">TOP ${Math.min(5, job.orfs?.top?.length || 0)}</span></div>
          ${renderOrfTable(job.orfs)}
        </div>
        <div class="grid-2" style="margin-top:6mm">
          <div class="card avoid-break">
            <div class="card-title"><h3>最长 ORF 翻译</h3><span class="cap">${longestOrf ? `${fmt(longestOrf.start)}–${fmt(longestOrf.end)} · ${longestOrf.strand} 链` : '—'}</span></div>
            ${longestOrf ? `<dl class="kv-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:2mm">
              <div><dt>起止</dt><dd class="mono">${fmt(longestOrf.start)}–${fmt(longestOrf.end)}</dd></div>
              <div><dt>起始 / 终止</dt><dd class="mono">${esc(longestOrf.startCodon)} / ${esc(longestOrf.stopCodon || '—')}</dd></div>
            </dl>${sequencePreview(longestOrf.protein, 160)}` : '<p class="caption">无可用 ORF 翻译。</p>'}
          </div>
          <div class="card avoid-break">
            <div class="card-title"><h3>密码子使用</h3><span class="cap">${job.codonUsage ? `GC3 ${fmt(job.codonUsage.gc3, 1)}% · n=${fmt(job.codonUsage.totalCodons)}` : '无编码序列'}</span></div>
            ${renderCodonTable(job.codonUsage)}
          </div>
        </div>
      </section>
    `;
  }

  const patternsSection = isProtein
    ? `
      <div class="grid-2">
        <div class="card avoid-break">
          <div class="card-title"><h3>功能基序命中</h3><span class="cap">${motifs.length} HITS</span></div>
          ${renderMotifsTable(motifs)}
        </div>
        <div class="stack">
          <div class="card avoid-break">
            <div class="card-title"><h3>模式类别概览</h3><span class="cap">LINEAR PATTERNS</span></div>
            <div class="kv-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              ${[...new Map((motifs || []).map(hit => [hit.category, 0])).keys()].map(category => {
                const count = (motifs || []).filter(hit => hit.category === category).length;
                return `<div><dt>${esc(category)}</dt><dd>${fmt(count)} 个命中</dd></div>`;
              }).join('') || '<div><dt>结果</dt><dd>无命中</dd></div>'}
            </div>
            <p class="caption" style="margin-top:3mm">模式类别仅是序列规则的归组，不代表实验确认的功能或修饰。</p>
          </div>
          <div class="card avoid-break">
            <div class="card-title"><h3>主要疏水区</h3><span class="cap">${job.protein?.hydrophobicRegions?.length || 0} REGIONS</span></div>
            ${job.protein?.hydrophobicRegions?.length
              ? `<table class="data"><thead><tr><th>区间</th><th class="num">长度</th><th class="num">峰值</th></tr></thead><tbody>${job.protein.hydrophobicRegions.slice(0, 6).map(region => `<tr><td class="mono">${fmt(region.start)}–${fmt(region.end)}</td><td class="num">${fmt(region.length)} aa</td><td class="num">${fmt(region.maxScore, 2)}</td></tr>`).join('')}</tbody></table>`
              : '<p class="caption">未发现连续疏水候选区。</p>'}
          </div>
        </div>
      </div>`
    : `
      <div class="grid-2">
        <div class="card avoid-break">
          <div class="card-title"><h3>常见限制性内切酶</h3><span class="cap">${fmt(job.restriction?.totalSites)} SITES · ${fmt(job.restriction?.enzymesWithSites)} ENZYMES</span></div>
          ${renderRestrictionTable(job.restriction)}
          <p class="caption">仅扫描双链上的识别序列；位点不包含甲基化状态、反应条件、星号活性或环状跨原点情况。</p>
        </div>
        <div class="stack">
          <div class="card avoid-break">
            <div class="card-title"><h3>最长 ORF 推断蛋白</h3><span class="cap">${derivedProtein ? `${fmt(derivedProtein.length)} aa` : '不可用'}</span></div>
            ${derivedProtein ? `
              <dl class="kv-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
                <div><dt>理论 pI</dt><dd><strong>${fmt(derivedProtein.rawProperties?.pI, 2)}</strong></dd></div>
                <div><dt>GRAVY</dt><dd><strong>${fmt(derivedProtein.rawProperties?.gravy, 3)}</strong></dd></div>
              </dl>
              ${renderSecondary(secondary)}
            ` : '<p class="caption">没有完整 ORF，无法推算蛋白性质。</p>'}
          </div>
        </div>
      </div>`;

  const methodsPage = `
    <section class="page">
      <div class="page-kicker">HelixLab · ${esc(sourceAccession)} · Methods</div>
      <div class="section-head">
        <div><div class="eyebrow">03 · Interpretation</div><h2>序列模式与解读边界</h2><p>所有结果均可追溯到输入序列、参数与公开算法规则。</p></div>
        <div class="section-number">03</div>
      </div>
      ${patternsSection}
      <div class="grid-2" style="margin-top:6mm">
        <div class="card avoid-break">
          <div class="card-title"><h3>质量提示与解读边界</h3><span class="cap">QUALITY FLAGS</span></div>
          ${(quality || []).slice(0, 4).map(item => `
            <div class="quality-line">
              <span class="quality-dot ${item.state === 'warn' ? 'warn' : item.state === 'info' ? 'info' : ''}"></span>
              <div><strong>${esc(item.label)}</strong><span>${esc(item.detail)}</span></div>
            </div>
          `).join('') || '<p class="caption">未生成质量提示。</p>'}
          ${warnings.length ? `<div class="warning-box" style="margin-top:3.5mm"><strong>需要注意</strong>${esc(warnings.slice(0, 3).join(' '))}</div>` : ''}
        </div>
        <div class="card avoid-break">
          <div class="card-title"><h3>分析快照</h3><span class="cap">REPRODUCIBILITY</span></div>
          <dl class="detail-list" style="grid-template-columns:1fr 1fr">
            <div><dt>分析对象</dt><dd>${esc(analysisTarget)}</dd></div>
            <div><dt>数据来源</dt><dd>${esc(sourceLabel)}</dd></div>
            <div><dt>登录号</dt><dd class="mono">${esc(sourceAccession)}</dd></div>
            <div><dt>记录拓扑</dt><dd>${esc(metadata.topology || '未注明')}</dd></div>
            <div><dt>分析参数</dt><dd>${esc(analysisParams)}</dd></div>
            <div><dt>分析时间</dt><dd>${esc(dateTime(generatedAt))}</dd></div>
            <div><dt>序列校验</dt><dd class="mono" style="grid-column:1/-1">SHA-256 ${esc(checksum)}</dd></div>
          </dl>
          <p class="caption" style="margin-top:3mm">完整方法与来源链接见下文。报告中的图表和数值均可由输入序列及上述参数复算。</p>
        </div>
      </div>
      <div class="section avoid-break">
        <div class="section-head" style="padding-bottom:2.5mm;margin-bottom:4mm">
          <div><div class="eyebrow">04 · Methods & limitations</div><h3 style="font-size:13pt">方法、质量声明与数据溯源</h3></div>
          <div class="section-number">04</div>
        </div>
        <div class="method-grid">
          <div class="card">
            <div class="card-title"><h3>计算方法</h3><span class="cap">REPRODUCIBLE RULES</span></div>
            <ol class="method-list">
              ${(job.methods || []).map(method => `<li><span>${esc(method)}</span></li>`).join('')}
            </ol>
            <p class="reference" style="margin-top:4mm;padding-top:3mm;border-top:1px solid var(--line)">
              <strong>方法学参考：</strong>Kyte &amp; Doolittle, <em>J Mol Biol</em> 1982; Chou &amp; Fasman, <em>Adv Enzymol</em> 1978; NCBI E-utilities / GenBank。
            </p>
            <p class="reference" style="margin-top:2mm;color:var(--ink-soft);font-weight:600">— 报告结束 / END OF REPORT —</p>
          </div>
          <div class="stack">
            <div class="warning-box"><strong>结果解读限制</strong>本报告是序列层面的计算性预测，不替代实验验证、临床判断、系统发育分析或功能注释。二级结构、疏水区与基序命中尤其需要独立证据支持。</div>
            <div class="card">
              <div class="card-title"><h3>数据溯源</h3><span class="cap">PROVENANCE</span></div>
              <dl class="detail-list">
                <div><dt>数据库</dt><dd>${esc(sourceLabel)}</dd></div>
                <div><dt>登录号</dt><dd class="mono">${esc(sourceAccession)}</dd></div>
                <div><dt>分析对象</dt><dd>${esc(analysisTarget)}</dd></div>
                <div><dt>采样时间</dt><dd>${esc(dateTime(job.source?.fetchedAt || generatedAt))}</dd></div>
                <div><dt>分析参数</dt><dd>${esc(analysisParams)}</dd></div>
                <div><dt>记录拓扑</dt><dd>${esc(metadata.topology || '未注明')}</dd></div>
                <div><dt>序列 SHA-256</dt><dd class="mono" style="grid-column:1/-1">${esc(checksum)}</dd></div>
              </dl>
              ${sourceUrl ? `<p class="reference" style="margin-top:3mm">来源链接：<span class="source-link">${esc(sourceUrl)}</span></p>` : ''}
              ${reference ? `<p class="reference" style="margin-top:2mm">记录参考：${esc(reference.title)}${reference.journal ? ` · ${esc(reference.journal)}` : ''}${referencePmid ? ` · PMID ${esc(referencePmid)}` : ''}</p>` : ''}
            </div>
          </div>
        </div>
      </div>
      ${buildFooter(job, generatedAt)}
    </section>
  `;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>${esc(title)} · HelixLab 分析报告</title>
  <style>${REPORT_CSS}</style>
</head>
<body>
  <div class="report-tools">
    <div class="tool-group">
      <a href="/result/${esc(job.jobId || '')}">← 返回分析工作台</a>
      <span class="tiny muted">浏览器中按 Ctrl/⌘ + P 也可打印</span>
    </div>
    <div class="tool-group">
      <a class="primary" href="/api/jobs/${esc(job.jobId || '')}/report.pdf">下载 PDF</a>
    </div>
  </div>
  <article class="report">
    <section class="page">
      <header class="masthead">
        <div class="brand">
          <span class="brand-mark">${logoMark}</span>
          <div><div class="brand-name">HelixLab</div><div class="brand-sub">Sequence intelligence, made visible</div></div>
        </div>
        <div class="mast-meta">
          <div><strong>BIOINFORMATICS REPORT</strong></div>
          <div>REPORT / ${esc(String(job.jobId || '').slice(0, 8).toUpperCase() || '—')}</div>
          <div>${esc(dateTime(generatedAt))}</div>
        </div>
      </header>
      <div class="cover-title">
        <div class="report-label">Standard sequence analysis · 标准序列分析报告</div>
        <div class="type-line">
          <span class="type-chip">${esc(typeText)}</span>
          ${metadata.topology && metadata.topology !== 'unknown' ? `<span class="type-chip outline">${esc(metadata.topology)}</span>` : ''}
          ${job.molecule?.analyzedAsLinear ? '<span class="type-chip outline">按线性起点分析</span>' : ''}
        </div>
        <h1>${esc(title)}</h1>
        <div class="cover-sub">
          ${organism ? `<span class="organism">${esc(organism)}</span>` : ''}
          ${accession ? `<span class="accession">${esc(accession)}</span>` : ''}
          <span>${fmt(job.molecule?.length)} ${esc(unit)}</span>
        </div>
        <div class="cover-rule"></div>
      </div>
      <div class="metrics">${renderMetrics(job.summary?.stats || [])}</div>
      <section class="executive avoid-break">
        <div>
          <h3>Executive summary / 分析摘要</h3>
          ${renderInsights(job.summary?.insights || [])}
          <div class="badge-row">${renderBadges(job.summary?.badges || [])}</div>
        </div>
        <div class="quality-panel">
          <div class="quality-title">Quality flags</div>
          ${executiveChecks || '<p class="caption">未生成质量标记。</p>'}
        </div>
      </section>
      <div class="source-grid">
        <div>
          <div class="quality-title" style="margin-bottom:2.5mm">Record overview</div>
          <dl class="detail-list">
            <div><dt>分析对象</dt><dd>${esc(analysisTarget)}</dd></div>
            <div><dt>数据来源</dt><dd>${esc(sourceLabel)}</dd></div>
            <div><dt>登录号</dt><dd class="mono">${esc(sourceAccession)}</dd></div>
            <div><dt>记录类型</dt><dd>${esc(job.metadata?.moleculeType || job.molecule?.recordType || typeText)}</dd></div>
            <div><dt>分析参数</dt><dd>${esc(analysisParams)}</dd></div>
            <div><dt>序列长度</dt><dd>${fmt(job.molecule?.length)} ${esc(unit)}</dd></div>
          </dl>
        </div>
        <div class="provenance">
          <div class="quality-title" style="margin-bottom:2.5mm">Data provenance</div>
          <p>${esc(job.source?.note || '由用户在本地提交序列进行分析。')}${job.source?.cacheHit ? ' 本次使用本地缓存记录。' : ''}</p>
          ${sourceUrl ? `<p class="source-link">${esc(sourceUrl)}</p>` : ''}
          <p>序列 SHA-256：<span class="mono" style="font-size:6.8pt">${esc(checksum.slice(0, 32))}…</span></p>
          <p>本报告不包含患者信息或临床结论。</p>
        </div>
      </div>
      <div class="notice">报告自动生成于 ${esc(dateTime(generatedAt))}。所有计算均基于所提交的序列文本和本报告注明的方法；任何依赖序列之外实验条件的结论均不属于本报告的推断范围。</div>
      ${buildFooter(job, generatedAt)}
    </section>
    ${compositionPage}
    ${middlePage}
    ${methodsPage}
  </article>
</body>
</html>`;
}

module.exports = { generateReportHtml, sequenceChecksum, dateTime };
