/**
 * AI_allocation.js
 * SRF 配料優化系統 — 前端模組
 * 職責：
 *   1. 初始化橫向長條圖 & 折線圖
 *   2. 呼叫後端 POST /api/optimize，動態更新 UI
 *   3. 呼叫後端 POST /api/batches 儲存確認方案
 *   4. 呼叫後端 GET  /api/batches 渲染歷史紀錄 modal
 */

'use strict';

/* ════════════════════════════════════════════════════════════
   常數
════════════════════════════════════════════════════════════ */
const API_BASE   = 'http://127.0.0.1:8000';
const SRC_LABELS = ['來源一', '來源二', '來源三'];
const BAR_COLORS = ['#1e88e5', '#ff9800', '#26a69a'];

/* ════════════════════════════════════════════════════════════
   圖表實例（module-level，方便後續 update）
════════════════════════════════════════════════════════════ */
let chartLeft  = null;
let chartRight = null;

/* ════════════════════════════════════════════════════════════
   最近一次優化結果（供「確認儲存」使用）
════════════════════════════════════════════════════════════ */
let lastOptimizeResult = null;
let lastSources        = null;

/* ════════════════════════════════════════════════════════════
   工具函式
════════════════════════════════════════════════════════════ */

/** 顯示 Toast 通知 */
function showToast(msg, type = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast toast--${type} toast--show`;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('toast--show'), 4000);
}

/** 格式化數字，加千分位 */
function fmt(n, decimals = 0) {
  return Number(n).toLocaleString('zh-TW', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** 依數值決定 badge class */
function badgeClass(indicator, value, limits) {
  switch (indicator) {
    case 'ncv':
      return value >= (limits?.ncv_min ?? 3500) ? 'good' : 'bad';
    case 'moisture':
      return value <= (limits?.moisture_max ?? 20) ? 'good' : (value <= 25 ? 'warn' : 'bad');
    case 'hydrogen':
      return value >= (limits?.hydrogen_min ?? 5) ? 'good' : 'warn';
    case 'mercury':
      return value <= (limits?.mercury_max ?? 0.20) ? 'good' : 'bad';
    default:
      return 'good';
  }
}

/** 依 badge class 取中文標籤 */
function badgeLabel(cls) {
  return { good: '達標', warn: '偏高', bad: '超標' }[cls] ?? '—';
}

/** 設定品質表格某列的值與 badge */
function setQualityRow(tdId, badgeTd, value, badgeCls) {
  const td = document.getElementById(tdId);
  if (td) td.textContent = value;
  if (badgeTd) {
    badgeTd.className = `badge ${badgeCls}`;
    badgeTd.textContent = badgeLabel(badgeCls);
  }
}

/** 取得所有 badge <span>（品質表格的第 4 欄）*/
function getBadgeSpan(tableId, rowIndex) {
  const table = document.getElementById(tableId);
  if (!table) return null;
  const row = table.querySelectorAll('tbody tr')[rowIndex];
  return row ? row.querySelector('td:last-child span') : null;
}

/* ════════════════════════════════════════════════════════════
   橫向長條圖
════════════════════════════════════════════════════════════ */
function makeHBar(canvasId, ratios, weights) {
  const ctx = document.getElementById(canvasId)?.getContext('2d');
  if (!ctx) return null;

  return new Chart(ctx, {
    type: 'bar',
    data: {
      labels: SRC_LABELS,
      datasets: [{
        data: ratios,
        backgroundColor: BAR_COLORS,
        borderRadius: 6,
        borderSkipped: false,
        barThickness: 28,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 52 } },
      scales: {
        x: { display: false, max: 115, grid: { display: false } },
        y: {
          grid: { display: false },
          border: { display: false },
          ticks: { font: { size: 17, weight: '600' }, color: '#163554' },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c => ` ${c.label}：${weights[c.dataIndex].toFixed(1)} t`,
          },
        },
        datalabels: {
          anchor: 'end',
          align: 'end',
          formatter: v => v.toFixed(1) + '%',
          font: { size: 17, weight: '700' },
          color: '#163554',
          clip: false,
        },
      },
    },
  });
}

/** 以新資料更新長條圖（避免重建 canvas）*/
function updateHBar(chart, ratios, weights) {
  chart.data.datasets[0].data = ratios;
  chart.options.plugins.tooltip.callbacks.label =
    c => ` ${c.label}：${weights[c.dataIndex].toFixed(1)} t`;
  chart.update();
}

/* ════════════════════════════════════════════════════════════
   折線圖
════════════════════════════════════════════════════════════ */
function initLineCharts() {
  const lineDefaults = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      datalabels: { display: false },
    },
  };

  // 當日逐時
  const hours = Array.from({ length: 24 }, (_, i) =>
    `${String(i).padStart(2, '0')}:00`
  );
  const dailyValues = [
    0,0,0,5,12,18,24,31,28,35,40,38,42,45,43,48,50,47,52,55,49,40,30,15,
  ];

  new Chart(document.getElementById('chartDaily'), {
    type: 'line',
    data: {
      labels: hours,
      datasets: [{
        label: 'SRF 出貨量 (t)',
        data: dailyValues,
        borderColor: '#1565c0',
        backgroundColor: 'rgba(21,101,192,.08)',
        fill: true, tension: 0.42,
        pointRadius: 3, pointHoverRadius: 5,
        pointBackgroundColor: '#1565c0', borderWidth: 2,
      }],
    },
    options: {
      ...lineDefaults,
      scales: {
        x: {
          title: { display: true, text: '時間', color: '#4a5568', font: { size: 16 } },
          ticks: { maxRotation: 45, color: '#8898a6', font: { size: 15 } },
          grid: { color: '#edf1f7' },
        },
        y: {
          title: { display: true, text: 'SRF 出貨量 (t)', color: '#4a5568', font: { size: 16 } },
          beginAtZero: true,
          grid: { color: '#edf1f7' },
          ticks: { color: '#8898a6', font: { size: 15 } },
        },
      },
    },
  });

  // 當月逐日
  const today = new Date();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const dayLabels = Array.from({ length: daysInMonth }, (_, i) => `${i + 1}日`);
  const monthlyValues = dayLabels.map((_, i) => {
    if (i > today.getDate() - 1) return null;
    return Math.floor(80 + Math.random() * 80);
  });
  monthlyValues[today.getDate() - 1] = 128;

  new Chart(document.getElementById('chartMonthly'), {
    type: 'line',
    data: {
      labels: dayLabels,
      datasets: [{
        label: 'SRF 出貨量 (t)',
        data: monthlyValues,
        borderColor: '#00838f',
        backgroundColor: 'rgba(0,131,143,.08)',
        fill: true, tension: 0.42,
        pointRadius: 3, pointHoverRadius: 5,
        pointBackgroundColor: '#00838f', borderWidth: 2, spanGaps: false,
      }],
    },
    options: {
      ...lineDefaults,
      scales: {
        x: {
          title: { display: true, text: '日期', color: '#4a5568', font: { size: 16 } },
          ticks: { maxRotation: 45, color: '#8898a6', font: { size: 15 } },
          grid: { color: '#edf1f7' },
        },
        y: {
          title: { display: true, text: 'SRF 出貨量 (t)', color: '#4a5568', font: { size: 16 } },
          beginAtZero: true,
          grid: { color: '#edf1f7' },
          ticks: { color: '#8898a6', font: { size: 15 } },
        },
      },
    },
  });
}

/* ════════════════════════════════════════════════════════════
   讀取輸入表單
════════════════════════════════════════════════════════════ */
function readSources() {
  const get = id => parseFloat(document.getElementById(id)?.value ?? '0');
  return [
    { weight: get('s1_weight'), ncv: get('s1_ncv'), moisture: get('s1_moisture'), hydrogen: get('s1_hydrogen'), mercury: get('s1_mercury') },
    { weight: get('s2_weight'), ncv: get('s2_ncv'), moisture: get('s2_moisture'), hydrogen: get('s2_hydrogen'), mercury: get('s2_mercury') },
    { weight: get('s3_weight'), ncv: get('s3_ncv'), moisture: get('s3_moisture'), hydrogen: get('s3_hydrogen'), mercury: get('s3_mercury') },
  ];
}

function readLimits() {
  const get = id => parseFloat(document.getElementById(id)?.value ?? '');
  const limits = {};
  const map = {
    ncv_min: 'lim_ncv_min', moisture_max: 'lim_moisture_max',
    hydrogen_min: 'lim_hydrogen_min', mercury_max: 'lim_mercury_max',
  };
  for (const [key, id] of Object.entries(map)) {
    const v = get(id);
    if (!isNaN(v)) limits[key] = v;
  }
  return Object.keys(limits).length ? limits : null;
}

/** 基本驗證：所有值必須為正數 */
function validateSources(sources) {
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    if (s.weight <= 0)   return `來源${i+1} 可用重量必須大於 0`;
    if (s.ncv    <= 0)   return `來源${i+1} 熱值必須大於 0`;
    if (s.moisture < 0 || s.moisture > 100) return `來源${i+1} 水分需介於 0~100%`;
    if (s.hydrogen < 0 || s.hydrogen > 100) return `來源${i+1} 氫含量需介於 0~100%`;
    if (s.mercury < 0)   return `來源${i+1} 汞含量不得為負`;
  }
  return null;
}

/* ════════════════════════════════════════════════════════════
   更新 UI（優化結果）
════════════════════════════════════════════════════════════ */
function updateResultUI(sources, result) {
  const totalWeight = sources.reduce((s, src) => s + src.weight, 0);

  // ── 原始配比圖 ─────────────────────────────────────────────
  const origWeights = result.orig_ratios.map(r => totalWeight * r / 100);
  updateHBar(chartLeft, result.orig_ratios, origWeights);

  // ── AI 配比圖 ──────────────────────────────────────────────
  const aiWeights = result.ai_ratios.map(r => totalWeight * r / 100);
  updateHBar(chartRight, result.ai_ratios, aiWeights);

  // ── SRF 數值框 ──────────────────────────────────────────────
  document.getElementById('srfLeft').textContent  = fmt(result.orig_ncv);
  document.getElementById('srfRight').textContent = fmt(result.ai_ncv);

  // ── 品質表格（原始）────────────────────────────────────────
  const lim = readLimits();
  document.getElementById('origHeat').textContent     = fmt(result.orig_ncv);
  document.getElementById('origMoisture').textContent = fmt(result.orig_moisture, 1);
  document.getElementById('origHydrogen').textContent = fmt(result.orig_hydrogen, 2);
  document.getElementById('origMercury').textContent  = fmt(result.orig_mercury, 3);
  const origBadges = [
    [getBadgeSpan('origTable', 0), 'ncv',      result.orig_ncv],
    [getBadgeSpan('origTable', 1), 'moisture', result.orig_moisture],
    [getBadgeSpan('origTable', 2), 'hydrogen', result.orig_hydrogen],
    [getBadgeSpan('origTable', 3), 'mercury',  result.orig_mercury],
  ];
  for (const [span, key, val] of origBadges) {
    if (!span) continue;
    const cls = badgeClass(key, val, lim);
    span.className = `badge ${cls}`;
    span.textContent = badgeLabel(cls);
  }

  // ── 品質表格（AI）──────────────────────────────────────────
  document.getElementById('aiHeat').textContent     = fmt(result.ai_ncv);
  document.getElementById('aiMoisture').textContent = fmt(result.ai_moisture, 1);
  document.getElementById('aiHydrogen').textContent = fmt(result.ai_hydrogen, 2);
  document.getElementById('aiMercury').textContent  = fmt(result.ai_mercury, 3);
  const aiBadges = [
    [getBadgeSpan('aiTable', 0), 'ncv',      result.ai_ncv],
    [getBadgeSpan('aiTable', 1), 'moisture', result.ai_moisture],
    [getBadgeSpan('aiTable', 2), 'hydrogen', result.ai_hydrogen],
    [getBadgeSpan('aiTable', 3), 'mercury',  result.ai_mercury],
  ];
  for (const [span, key, val] of aiBadges) {
    if (!span) continue;
    const cls = badgeClass(key, val, lim);
    span.className = `badge ${cls}`;
    span.textContent = badgeLabel(cls);
  }

  // ── AI 說明卡 ───────────────────────────────────────────────
  updateExplainCard(result);
}

/** 差異指示器 helper */
function makeDelta(current, original, higherIsBetter = true) {
  const diff = current - original;
  const pct  = original !== 0 ? diff / Math.abs(original) * 100 : 0;
  const up   = diff >= 0;
  const good = higherIsBetter ? up : !up;
  const arrow = up ? '▲' : '▼';
  return {
    text:  `${arrow} ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`,
    good,
  };
}

function updateExplainCard(result) {
  const section = document.getElementById('section-ai-explain');
  if (!section) return;
  section.style.display = '';

  const deltas = [
    { id: 'deltaNcv',      ...makeDelta(result.ai_ncv,      result.orig_ncv,      true)  },
    { id: 'deltaMoisture', ...makeDelta(result.ai_moisture, result.orig_moisture, false) },
    { id: 'deltaHydrogen', ...makeDelta(result.ai_hydrogen, result.orig_hydrogen, true)  },
    { id: 'deltaMercury',  ...makeDelta(result.ai_mercury,  result.orig_mercury,  false) },
  ];
  for (const d of deltas) {
    const el = document.getElementById(d.id);
    if (!el) continue;
    el.textContent = d.text;
    el.className = `delta-value ${d.good ? 'delta-good' : 'delta-bad'}`;
  }

  const textEl = document.getElementById('aiExplanationText');
  if (textEl) textEl.textContent = result.explanation;

  const warnEl = document.getElementById('aiWarnings');
  if (warnEl) {
    if (result.warnings?.length) {
      warnEl.innerHTML = result.warnings.map(w => `<p>⚠️ ${w}</p>`).join('');
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }
  }

  // 捲動至說明卡
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ════════════════════════════════════════════════════════════
   API 呼叫：優化
════════════════════════════════════════════════════════════ */
async function runOptimize() {
  const sources = readSources();
  const err = validateSources(sources);
  if (err) { showToast(err, 'error'); return; }

  const spinner   = document.getElementById('spinner');
  const btnOptimize = document.getElementById('btnOptimize');
  spinner?.classList.remove('hidden');
  if (btnOptimize) btnOptimize.disabled = true;

  try {
    const body = { sources, limits: readLimits() };
    const res  = await fetch(`${API_BASE}/api/optimize`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(detail.detail ?? `HTTP ${res.status}`);
    }

    const result = await res.json();
    lastOptimizeResult = result;
    lastSources        = sources;

    updateResultUI(sources, result);
    showToast('AI 優化完成！', 'success');
  } catch (e) {
    console.error(e);
    if (e instanceof TypeError) {
      showToast('無法連接後端，請確認 uvicorn 服務已啟動（port 8000）', 'error');
    } else {
      showToast(`優化失敗：${e.message}`, 'error');
    }
  } finally {
    spinner?.classList.add('hidden');
    if (btnOptimize) btnOptimize.disabled = false;
  }
}

/* ════════════════════════════════════════════════════════════
   API 呼叫：確認儲存
════════════════════════════════════════════════════════════ */
async function confirmSave() {
  if (!lastOptimizeResult || !lastSources) {
    showToast('請先執行 AI 優化', 'warn');
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const btnConfirm = document.getElementById('btnConfirm');
  if (btnConfirm) btnConfirm.disabled = true;

  try {
    const body = {
      batch_date:     today,
      sources:        lastSources,
      orig_ratios:    lastOptimizeResult.orig_ratios,
      orig_ncv:       lastOptimizeResult.orig_ncv,
      orig_moisture:  lastOptimizeResult.orig_moisture,
      orig_hydrogen:  lastOptimizeResult.orig_hydrogen,
      orig_mercury:   lastOptimizeResult.orig_mercury,
      ai_ratios:      lastOptimizeResult.ai_ratios,
      ai_ncv:         lastOptimizeResult.ai_ncv,
      ai_moisture:    lastOptimizeResult.ai_moisture,
      ai_hydrogen:    lastOptimizeResult.ai_hydrogen,
      ai_mercury:     lastOptimizeResult.ai_mercury,
      ai_explanation: lastOptimizeResult.explanation,
    };

    const res = await fetch(`${API_BASE}/api/batches`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    });

    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(detail.detail ?? `HTTP ${res.status}`);
    }

    showToast('方案已儲存！可於歷史紀錄查詢。', 'success');
  } catch (e) {
    console.error(e);
    showToast(`儲存失敗：${e.message}`, 'error');
  } finally {
    if (btnConfirm) btnConfirm.disabled = false;
  }
}

/* ════════════════════════════════════════════════════════════
   歷史紀錄 Modal
════════════════════════════════════════════════════════════ */
function openHistoryModal() {
  const modal = document.getElementById('historyModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  fetchHistory();
}

function closeHistoryModal() {
  const modal = document.getElementById('historyModal');
  if (!modal) return;
  modal.classList.add('hidden');
  document.body.style.overflow = '';
}

async function fetchHistory() {
  const dateFrom   = document.getElementById('histDateFrom')?.value;
  const dateTo     = document.getElementById('histDateTo')?.value;
  const spinner    = document.getElementById('histSpinner');
  const btnSearch  = document.getElementById('btnHistSearch');
  const tbody      = document.getElementById('historyTbody');

  spinner?.classList.remove('hidden');
  if (btnSearch) btnSearch.disabled = true;

  let url = `${API_BASE}/api/batches?limit=200`;
  if (dateFrom) url += `&date_from=${dateFrom}`;
  if (dateTo)   url += `&date_to=${dateTo}`;

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();

    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML = '<tr class="hist-empty"><td colspan="9">查無資料。</td></tr>';
      return;
    }

    tbody.innerHTML = rows.map(r => {
      const ai_r  = r.ai_ratios;
      const ncvDiff    = (r.ai_ncv  - r.orig_ncv).toFixed(0);
      const moistDiff  = (r.ai_moisture - r.orig_moisture).toFixed(1);
      const ncvSign    = ncvDiff  >= 0 ? '+' : '';
      const moistSign  = moistDiff >= 0 ? '+' : '';
      const ncvClass   = ncvDiff  >= 0 ? 'delta-good' : 'delta-bad';
      const moistClass = moistDiff <= 0 ? 'delta-good' : 'delta-bad';
      return `<tr>
        <td>${r.batch_date}</td>
        <td>${ai_r[0]?.toFixed(1) ?? '—'}%</td>
        <td>${ai_r[1]?.toFixed(1) ?? '—'}%</td>
        <td>${ai_r[2]?.toFixed(1) ?? '—'}%</td>
        <td>${fmt(r.orig_ncv)}</td>
        <td>${fmt(r.ai_ncv)}</td>
        <td class="${ncvClass}">${ncvSign}${ncvDiff}</td>
        <td class="${moistClass}">${moistSign}${moistDiff}%</td>
        <td class="hist-explain">${r.ai_explanation ?? '—'}</td>
      </tr>`;
    }).join('');
  } catch (e) {
    console.error(e);
    if (tbody) tbody.innerHTML = `<tr class="hist-empty"><td colspan="9">載入失敗：${e.message}</td></tr>`;
  } finally {
    spinner?.classList.add('hidden');
    if (btnSearch) btnSearch.disabled = false;
  }
}

/* ════════════════════════════════════════════════════════════
   初始化
════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  // 必須先 register plugin
  Chart.register(ChartDataLabels);

  // 初始化長條圖（使用預設值）
  chartLeft  = makeHBar('chartLeft',  [45, 35, 20], [57.6, 44.8, 25.6]);
  chartRight = makeHBar('chartRight', [38, 42, 20], [48.6, 53.8, 25.6]);

  // 折線圖
  initLineCharts();

  // 按鈕事件
  document.getElementById('btnOptimize')?.addEventListener('click', runOptimize);
  document.getElementById('btnConfirm')?.addEventListener('click', confirmSave);
  document.getElementById('btnOpenHistory')?.addEventListener('click', openHistoryModal);
  document.getElementById('btnCloseHistory')?.addEventListener('click', closeHistoryModal);
  document.getElementById('btnHistSearch')?.addEventListener('click', fetchHistory);

  // Modal 背景點擊關閉
  document.getElementById('historyModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeHistoryModal();
  });

  // ESC 關閉 Modal
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeHistoryModal();
  });
});
