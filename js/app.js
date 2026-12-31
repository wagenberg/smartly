'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   SMARTLY / RAPTOR QS — MAIN APPLICATION CONTROLLER
   ============================================================ */
(() => {
  const Store = Smartly.Store;
  const U = Smartly.Utils;
  const M = Smartly.Metrics;
  const Charts = Smartly.Charts;
  const Tables = Smartly.Tables;
  const MetaBuilder = Smartly.MetaBuilder;

  // Standard ekstern data-URL (brukes automatisk på Google Sites embed og lokal file://)
  const DEFAULT_REMOTE_DATA_URL = 'https://touringno.github.io/smartly/data/raptor_qs_backtest_data.json';

  const ERROR_LOG = [];
  window.addEventListener('error', (e) => {
    ERROR_LOG.push({
      type: 'window.onerror',
      message: e.message,
      source: e.filename,
      line: e.lineno,
      col: e.colno,
      stack: e.error ? e.error.stack : '(ingen stack)',
      time: new Date().toISOString()
    });
  });
  window.addEventListener('unhandledrejection', (e) => {
    ERROR_LOG.push({
      type: 'unhandledrejection',
      message: e.reason ? (e.reason.message || String(e.reason)) : 'ukjent',
      stack: e.reason ? e.reason.stack : '(ingen stack)',
      time: new Date().toISOString()
    });
  });

  // Single source of truth for Chart.js readiness
  window.__chartJsReady = (typeof Chart !== 'undefined');
  window.__chartJsAdapterReady = window.__chartJsReady && typeof Chart._adapters !== 'undefined' && !!Chart._adapters._date;

  const STATE = {
    data: null,
    sourceUrl: null,
    activeStrategies: new Set(),
    strategyKeys: [],
    colorMap: {},
    scale: 'logarithmic',
    perfMode: 'value',
    showSpy: true,
    showRfLine: false,
    rfRate: 0,
    detailRollingMode: 'rolling',
    scatterX: 'vol',
    rollingYears: 3,
    timeframe: 'all',
    customStartMs: NaN,
    customEndMs: NaN,
    dataMinMs: NaN,
    dataMaxMs: NaN,
    detailActiveKey: null,
    calcCapital: 100000,
    calcCurrency: 'NOK',
    meta: {
      weights: {},
      showInMain: false,
      result: null
    },
    charts: {}
  };

  function safeRender(label, fn) {
    try {
      fn();
    } catch (e) {
      ERROR_LOG.push({
        type: 'render:' + label,
        message: e.message,
        stack: e.stack,
        time: new Date().toISOString()
      });
      console.error('[Smartly] Feil i ' + label + ':', e);
    }
  }

  function setStatus(text, mode) {
    const el = document.getElementById('status-text');
    if (el) el.textContent = text;
    const dot = document.getElementById('status-dot');
    if (dot) dot.className = 'status-dot ' + (mode || 'idle');
  }

  function getActiveRange() {
    const maxMs = STATE.dataMaxMs;
    const minMs = STATE.dataMinMs;
    if (!isFinite(maxMs) || !isFinite(minMs)) return { startMs: NaN, endMs: NaN, label: 'All historikk' };

    const endDate = new Date(maxMs);
    const yrMs = 365.25 * 86400000;

    switch (STATE.timeframe) {
      case '10y': return { startMs: Math.max(minMs, maxMs - 10 * yrMs), endMs: maxMs, label: 'Siste 10 år' };
      case '5y':  return { startMs: Math.max(minMs, maxMs - 5 * yrMs), endMs: maxMs, label: 'Siste 5 år' };
      case '3y':  return { startMs: Math.max(minMs, maxMs - 3 * yrMs), endMs: maxMs, label: 'Siste 3 år' };
      case 'ytd': return { startMs: Math.max(minMs, Date.UTC(endDate.getUTCFullYear() - 1, 11, 31)), endMs: maxMs, label: 'Hittil i år (YTD)' };
      case 'dotcom': return { startMs: U.parseDateMs('2000-03-01'), endMs: U.parseDateMs('2002-10-31'), label: 'Dot-Com (2000–2002)' };
      case 'gfc': return { startMs: U.parseDateMs('2007-10-01'), endMs: U.parseDateMs('2009-03-31'), label: 'Finanskrisen (2007–2009)' };
      case 'covid': return { startMs: U.parseDateMs('2019-12-31'), endMs: U.parseDateMs('2020-06-30'), label: 'COVID-19 (2020)' };
      case '2022': return { startMs: U.parseDateMs('2021-12-31'), endMs: U.parseDateMs('2022-12-31'), label: 'Rentesjokket (2022)' };
      case 'custom': return { startMs: STATE.customStartMs, endMs: STATE.customEndMs, label: 'Valgt periode' };
      case 'all':
      default:
        return { startMs: NaN, endMs: NaN, label: 'All historikk' };
    }
  }

  function getZoomHandlers() {
    return { onZoom: onChartZoomRange, onReset: onChartZoomReset };
  }

  function onChartZoomRange(startMs, endMs) {
    if (!STATE.data || !isFinite(startMs) || !isFinite(endMs)) return;
    const minMs = Math.max(STATE.dataMinMs, Math.min(startMs, endMs));
    const maxMs = Math.min(STATE.dataMaxMs, Math.max(startMs, endMs));
    if (maxMs - minMs < 45 * 86400000) return;
    STATE.timeframe = 'custom';
    STATE.customStartMs = minMs;
    STATE.customEndMs = maxMs;
    document.querySelectorAll('.tf-btn[data-tf]').forEach((b) => b.classList.remove('active'));
    refreshRangeViews();
  }

  function onChartZoomReset() {
    if (!STATE.data) return;
    STATE.timeframe = 'all';
    STATE.customStartMs = NaN;
    STATE.customEndMs = NaN;
    document.querySelectorAll('.tf-btn[data-tf]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tf === 'all');
    });
    refreshRangeViews();
  }

  function applyCustomYearZoom(yStart, yEnd) {
    if (!STATE.data) return;
    const minYear = new Date(STATE.dataMinMs).getUTCFullYear();
    const maxYear = new Date(STATE.dataMaxMs).getUTCFullYear();
    const sYr = Math.max(minYear, Math.min(maxYear, Number(yStart)));
    const eYr = Math.max(sYr, Math.min(maxYear, Number(yEnd)));
    STATE.timeframe = 'custom';
    STATE.customStartMs = Math.max(STATE.dataMinMs, Date.UTC(sYr, 0, 1));
    STATE.customEndMs = Math.min(STATE.dataMaxMs, Date.UTC(eYr, 11, 31, 23, 59, 59));
    document.querySelectorAll('.tf-btn[data-tf]').forEach((b) => b.classList.remove('active'));
    refreshRangeViews();
  }

  function initZoomControls() {
    const startSel = document.getElementById('zoom-start-year');
    const endSel = document.getElementById('zoom-end-year');
    const sSlider = document.getElementById('zoom-slider-start');
    const eSlider = document.getElementById('zoom-slider-end');
    if (!startSel || !endSel || !sSlider || !eSlider) return;
    if (!isFinite(STATE.dataMinMs) || !isFinite(STATE.dataMaxMs)) return;

    const minYear = new Date(STATE.dataMinMs).getUTCFullYear();
    const maxYear = new Date(STATE.dataMaxMs).getUTCFullYear();

    const opts = [];
    for (let y = minYear; y <= maxYear; y++) {
      opts.push(`<option value="${y}">${y}</option>`);
    }
    startSel.innerHTML = opts.join('');
    endSel.innerHTML = opts.join('');

    sSlider.min = String(minYear);
    sSlider.max = String(maxYear);
    sSlider.step = '1';
    eSlider.min = String(minYear);
    eSlider.max = String(maxYear);
    eSlider.step = '1';

    syncZoomControlsUI();
  }

  function syncZoomControlsUI() {
    const startSel = document.getElementById('zoom-start-year');
    const endSel = document.getElementById('zoom-end-year');
    const sSlider = document.getElementById('zoom-slider-start');
    const eSlider = document.getElementById('zoom-slider-end');
    const fill = document.getElementById('zoom-range-fill');
    const resetBtn = document.getElementById('btn-zoom-reset');
    if (!startSel || !endSel || !sSlider || !eSlider) return;
    if (!isFinite(STATE.dataMinMs) || !isFinite(STATE.dataMaxMs)) return;

    const minYear = new Date(STATE.dataMinMs).getUTCFullYear();
    const maxYear = new Date(STATE.dataMaxMs).getUTCFullYear();
    const range = getActiveRange();
    const sMs = isFinite(range.startMs) ? range.startMs : STATE.dataMinMs;
    const eMs = isFinite(range.endMs) ? range.endMs : STATE.dataMaxMs;
    const sYr = Math.max(minYear, Math.min(maxYear, new Date(sMs).getUTCFullYear()));
    const eYr = Math.max(sYr, Math.min(maxYear, new Date(eMs).getUTCFullYear()));

    startSel.value = String(sYr);
    endSel.value = String(eYr);
    sSlider.value = String(sYr);
    eSlider.value = String(eYr);

    if (fill) {
      const span = Math.max(1, maxYear - minYear);
      const leftPct = ((sYr - minYear) / span) * 100;
      const rightPct = ((eYr - minYear) / span) * 100;
      fill.style.left = leftPct + '%';
      fill.style.width = Math.max(0, rightPct - leftPct) + '%';
    }
    if (resetBtn) {
      resetBtn.style.display = STATE.timeframe === 'all' ? 'none' : 'inline-flex';
    }
  }

  function updateRangeReadout() {
    const el = document.getElementById('tf-range-readout');
    if (!el) return;
    const range = getActiveRange();
    const sMs = isFinite(range.startMs) ? range.startMs : STATE.dataMinMs;
    const eMs = isFinite(range.endMs) ? range.endMs : STATE.dataMaxMs;
    if (isFinite(sMs) && isFinite(eMs)) {
      const yrs = ((eMs - sMs) / (365.25 * 86400000)).toFixed(1);
      el.textContent = `${U.fmt.date(sMs)} – ${U.fmt.date(eMs)} (${yrs} år)`;
    } else {
      el.textContent = '—';
    }
    syncZoomControlsUI();
  }

  function computeDataBounds(json) {
    let minMs = Infinity;
    let maxMs = -Infinity;
    Object.values(json.strategies || {}).forEach((s) => {
      if (!s || !Array.isArray(s.history)) return;
      s.history.forEach((p) => {
        const ms = U.parseDateMs(p.date);
        if (isFinite(ms)) {
          if (ms < minMs) minMs = ms;
          if (ms > maxMs) maxMs = ms;
        }
      });
    });
    STATE.dataMinMs = isFinite(minMs) ? minMs : NaN;
    STATE.dataMaxMs = isFinite(maxMs) ? maxMs : NaN;
  }

  function renderStatusRange(json) {
    const rangeChip = document.getElementById('status-range');
    const rangeText = document.getElementById('status-range-text');
    const meta = json.meta || {};
    const stratCount = STATE.strategyKeys.length;

    let span = '';
    if (isFinite(STATE.dataMinMs) && isFinite(STATE.dataMaxMs)) {
      const y0 = new Date(STATE.dataMinMs).getUTCFullYear();
      const y1 = new Date(STATE.dataMaxMs).getUTCFullYear();
      const yrs = Math.round((STATE.dataMaxMs - STATE.dataMinMs) / (365.25 * 86400000));
      span = `${y0}–${y1} (${yrs} år) · `;
    }

    if (rangeChip && rangeText) {
      rangeChip.style.display = 'flex';
      rangeText.textContent = `${span}${stratCount} strategier · ${meta.benchmark_ticker || '—'}`;
    }

    const footerMeta = document.getElementById('footer-meta');
    if (footerMeta) {
      footerMeta.textContent = `Generert ${meta.generated_at || '—'} · Kostnad ${meta.transaction_cost_pct !== undefined ? meta.transaction_cost_pct : '—'}% · Benchmark ${meta.benchmark_ticker || '—'} · Lagring: ${Store.mode()}`;
    }
  }

  /* ============================================================
     DATA INGESTION (FIXED: resets state & destroys old charts!)
     ============================================================ */
  function ingestData(json, filename, opts = {}) {
    if (!json || !json.strategies || Object.keys(json.strategies).length === 0) {
      alert('JSON-filen mangler forventet struktur (strategies-objekt er tomt eller mangler).');
      setStatus('Ugyldig datastruktur', 'warn');
      return;
    }

    // Properly reset state & clean up Chart.js instances
    Charts.destroyAllCharts(STATE);
    STATE.activeStrategies.clear();
    STATE.colorMap = {};
    STATE.meta = { weights: {}, showInMain: false, result: null };
    STATE.timeframe = 'all';
    STATE.customStartMs = NaN;
    STATE.customEndMs = NaN;
    STATE.sourceUrl = opts.sourceUrl || null;

    STATE.data = json;
    STATE.strategyKeys = Object.keys(json.strategies);
    STATE.strategyKeys.forEach((k, i) => {
      STATE.colorMap[k] = U.colorForIndex(i);
      STATE.activeStrategies.add(k);
    });
    STATE.detailActiveKey = STATE.strategyKeys[0];
    computeDataBounds(json);
    initZoomControls();

    // Show refresh button only when loaded from remote Drive/URL
    const refreshBtn = document.getElementById('btn-refresh-data');
    if (refreshBtn) refreshBtn.style.display = STATE.sourceUrl ? 'inline-flex' : 'none';

    // Reset timeframe button UI
    document.querySelectorAll('.tf-btn[data-tf]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tf === 'all');
    });

    setStatus(filename, 'live');
    renderStatusRange(json);
    updateRangeReadout();

    document.getElementById('empty-state').style.display = 'none';
    const content = document.getElementById('app-content');
    content.classList.add('visible', 'fade-in');

    if (!window.__chartJsReady || !window.__chartJsAdapterReady) {
      showChartLibraryWarning();
    }

    if (!opts.skipCache) {
      Store.set('last_json', JSON.stringify(json))
        .then(() => Store.set('last_filename', filename.replace(' (lokalt)', '').replace(' (eksempel)', '')))
        .catch((e) => console.warn('[Smartly] Kunne ikke lagre til cache:', e));
    }

    Charts.initDefaults();
    buildEverything();
  }

  function showChartLibraryWarning() {
    if (document.getElementById('chartlib-warning')) return;
    const banner = document.createElement('div');
    banner.id = 'chartlib-warning';
    banner.className = 'lib-warning';
    const missing = !window.__chartJsReady
      ? 'Chart.js (vendor/chart.umd.min.js)'
      : 'dato-adapteren (vendor/chartjs-adapter-date-fns.bundle.min.js)';
    banner.innerHTML = `
      <span>⚠️ Det lokale graf-biblioteket <strong>${U.escapeHtml(missing)}</strong> ble ikke lastet korrekt. Sjekk at <code>vendor/</code>-mappen ligger ved siden av <code>index.html</code>, eller bruk <code>dist/smartly-standalone.html</code>. Tabellene fungerer som normalt.</span>
      <button class="toolbar-btn" id="btn-warn-diag" style="flex-shrink:0;">Vis diagnose</button>
    `;
    const shell = document.querySelector('.shell');
    shell.insertBefore(banner, shell.firstChild);
    const btn = banner.querySelector('#btn-warn-diag');
    if (btn) btn.addEventListener('click', () => document.getElementById('btn-diagnose').click());
  }

  /* ============================================================
     ORCHESTRATORS
     ============================================================ */
  function refreshRangeViews() {
    const range = getActiveRange();
    updateRangeReadout();
    // Recompute meta portfolio first so overlays & summary table stay synced
    safeRender('metaCompute', () => {
      STATE.meta.result = M.computeMetaPortfolio(STATE.data.strategies, STATE.meta.weights, range.startMs, range.endMs, 10000, STATE.rfRate || 0);
    });
    safeRender('renderPerformanceChart', () => Charts.renderPerformanceChart(STATE, range, getZoomHandlers()));
    safeRender('renderDrawdownChart', () => Charts.renderDrawdownChart(STATE, range));
    safeRender('renderRiskReturnScatter', () => Charts.renderRiskReturnScatter(STATE, range));
    safeRender('renderSummaryTable', () => Tables.renderSummaryTable(STATE, range, jumpToStrategy));
    safeRender('renderMetaBuilder', () => MetaBuilder.render(STATE, range, onMetaOverlayChanged));
  }

  function onMetaOverlayChanged() {
    const range = getActiveRange();
    safeRender('renderPerformanceChart', () => Charts.renderPerformanceChart(STATE, range, getZoomHandlers()));
    safeRender('renderDrawdownChart', () => Charts.renderDrawdownChart(STATE, range));
    safeRender('renderRiskReturnScatter', () => Charts.renderRiskReturnScatter(STATE, range));
    safeRender('renderSummaryTable', () => Tables.renderSummaryTable(STATE, range, jumpToStrategy));
  }

  function jumpToStrategy(key) {
    STATE.detailActiveKey = key;
    renderDetailTabs();
    renderDetailPanel(key);
    const heading = document.getElementById('detail-strategy-name');
    if (heading) heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function buildEverything() {
    const range = getActiveRange();
    safeRender('renderRankStrip', renderRankStrip);
    safeRender('renderStrategyToolbar', renderStrategyToolbar);
    safeRender('renderMetaBuilder', () => MetaBuilder.render(STATE, range, onMetaOverlayChanged));
    safeRender('renderPerformanceChart', () => Charts.renderPerformanceChart(STATE, range, getZoomHandlers()));
    safeRender('renderDrawdownChart', () => Charts.renderDrawdownChart(STATE, range));
    safeRender('renderRiskReturnScatter', () => Charts.renderRiskReturnScatter(STATE, range));
    safeRender('renderSummaryTable', () => Tables.renderSummaryTable(STATE, range, jumpToStrategy));
    safeRender('renderDetailTabs', renderDetailTabs);
    safeRender('renderDetailPanel', () => renderDetailPanel(STATE.detailActiveKey));
    safeRender('renderRollingRank', () => Tables.renderRollingRank(STATE));
    safeRender('renderDecadeTable', () => Tables.renderDecadeTable(STATE));
    safeRender('renderCorrelationMatrix', () => Tables.renderCorrelationMatrix(STATE));
    safeRender('renderEnsembles', () => Tables.renderEnsembles(STATE, (members) => {
      MetaBuilder.loadEnsemble(STATE, members, getActiveRange(), onMetaOverlayChanged);
    }));
  }

  /* ============================================================
     RANK STRIP (FIXED: clean single scroll)
     ============================================================ */
  function renderRankStrip() {
    const strip = document.getElementById('rank-strip');
    const track = document.getElementById('rank-strip-track');
    if (!strip || !track) return;
    track.innerHTML = '';

    const rows = STATE.strategyKeys.map((key) => {
      const s = STATE.data.strategies[key];
      const cagr = s.stats ? s.stats['Årlig avkastning'] : null;
      return { key, name: s.full_name, cagr };
    }).sort((a, b) => (b.cagr ?? -999) - (a.cagr ?? -999));

    rows.forEach((row, idx) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'rank-pill';
      const cls = row.cagr >= 0 ? 'pos' : 'neg';
      pill.innerHTML = `
        <span class="rk-num">#${idx + 1}</span>
        <span class="rk-name">${U.escapeHtml(row.name)}</span>
        <span class="rk-val ${cls}">${U.fmt.pctSigned(row.cagr)}</span>
      `;
      pill.addEventListener('click', () => jumpToStrategy(row.key));
      track.appendChild(pill);
    });

    // Append SPY Benchmark reference pill
    if (STATE.data.benchmark_series && STATE.data.benchmark_series.length) {
      const benchTicker = (STATE.data.meta && STATE.data.meta.benchmark_ticker) || 'SPY';
      const bFilt = M.filterSeriesByRange(STATE.data.benchmark_series, STATE.dataMinMs, STATE.dataMaxMs);
      const bm = M.computeMetricsFromHistory(bFilt, STATE.rfRate || 0);
      if (bm) {
        const bp = document.createElement('div');
        bp.className = 'rank-pill bench-pill';
        bp.title = `Referanseindikator (${benchTicker}) over hele backtest-perioden`;
        bp.innerHTML = `
          <span class="rk-num" style="color:#A9B4C2;">REF</span>
          <span class="rk-name" style="color:var(--bone);">${U.escapeHtml(benchTicker)}</span>
          <span class="rk-val ${bm.cagr >= 0 ? 'pos' : 'neg'}">${U.fmt.pctSigned(bm.cagr)}</span>
        `;
        track.appendChild(bp);
      }
    }

    strip.style.display = 'block';
  }

  /* ============================================================
     STRATEGY TOOLBAR
     ============================================================ */
  function renderStrategyToolbar() {
    const toolbar = document.getElementById('strategy-toolbar');
    if (!toolbar) return;
    toolbar.innerHTML = '';

    STATE.strategyKeys.forEach((key) => {
      const s = STATE.data.strategies[key];
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'strategy-chip active';
      chip.dataset.key = key;
      chip.innerHTML = `<span class="swatch" style="background:${STATE.colorMap[key]}"></span>${U.escapeHtml(s.full_name)}`;
      chip.addEventListener('click', () => {
        if (STATE.activeStrategies.has(key)) {
          STATE.activeStrategies.delete(key);
          chip.classList.remove('active');
          chip.classList.add('dim');
        } else {
          STATE.activeStrategies.add(key);
          chip.classList.add('active');
          chip.classList.remove('dim');
        }
        Charts.updateMainChartsVisibility(STATE);
      });
      toolbar.appendChild(chip);
    });

    const divider = document.createElement('div');
    divider.className = 'toolbar-divider';
    toolbar.appendChild(divider);

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'toolbar-btn';
    allBtn.textContent = 'Vis alle';
    allBtn.addEventListener('click', () => {
      STATE.strategyKeys.forEach((k) => STATE.activeStrategies.add(k));
      document.querySelectorAll('.strategy-chip').forEach((c) => { c.classList.add('active'); c.classList.remove('dim'); });
      Charts.updateMainChartsVisibility(STATE);
    });
    toolbar.appendChild(allBtn);

    const noneBtn = document.createElement('button');
    noneBtn.type = 'button';
    noneBtn.className = 'toolbar-btn';
    noneBtn.textContent = 'Skjul alle';
    noneBtn.addEventListener('click', () => {
      STATE.activeStrategies.clear();
      document.querySelectorAll('.strategy-chip').forEach((c) => { c.classList.remove('active'); c.classList.add('dim'); });
      Charts.updateMainChartsVisibility(STATE);
    });
    toolbar.appendChild(noneBtn);
  }

  /* ============================================================
     DETAIL TABS & PANEL
     ============================================================ */
  function renderDetailTabs() {
    const tabRow = document.getElementById('detail-tabs');
    if (!tabRow) return;
    tabRow.innerHTML = '';
    STATE.strategyKeys.forEach((key) => {
      const s = STATE.data.strategies[key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab-btn' + (key === STATE.detailActiveKey ? ' active' : '');
      btn.textContent = s.full_name;
      btn.addEventListener('click', () => {
        STATE.detailActiveKey = key;
        renderDetailTabs();
        renderDetailPanel(key);
      });
      tabRow.appendChild(btn);
    });
  }

  function renderDetailPanel(key) {
    const s = STATE.data.strategies[key];
    if (!s) return;
    const titleEl = document.getElementById('detail-strategy-name');
    if (titleEl) titleEl.textContent = s.full_name;

    const panels = document.getElementById('detail-panels');
    if (!panels) return;
    panels.innerHTML = '';

    // Clean up old detail charts
    Charts.destroyChart(STATE, 'allocation');
    Charts.destroyChart(STATE, 'detailDonut');
    Charts.destroyChart(STATE, 'rolling');

    const st = s.stats || {};
    const bs = s.benchmark_stats || {};

    // 1. Hero stats
    const hero = document.createElement('div');
    hero.className = 'hero-stats';
    const heroItems = [
      { label: 'CAGR', value: U.fmt.pctSigned(st['Årlig avkastning']), cls: st['Årlig avkastning'] >= 0 ? 'pos' : 'neg' },
      { label: 'Volatilitet', value: U.fmt.pct(st['Årlig volatilitet']), cls: '' },
      { label: 'Sharpe', value: U.fmt.num(st['Sharpe Ratio']), cls: 'gold' },
      { label: 'Sortino', value: U.fmt.num(st['Sortino Ratio']), cls: '' },
      { label: 'Max Drawdown', value: U.fmt.pct(st['Max Drawdown']), cls: 'neg', sub: U.fmt.date(st['Max Drawdown Dato']) },
      { label: 'Lengste DD', value: U.fmt.int(st['Lengste Drawdown (mnd)']) + ' mnd', cls: '' },
      { label: 'Ulcer P.I.', value: U.fmt.num(st['Ulcer Performance Index']), cls: '' },
      { label: 'Pos. måneder', value: U.fmt.pct(st['Andel positive måneder'], 1), cls: '' }
    ];
    hero.innerHTML = heroItems.map((it) => `
      <div class="hero-stat">
        <div class="label">${it.label}</div>
        <div class="value ${it.cls}">${it.value}</div>
        ${it.sub ? `<div class="sub">${U.escapeHtml(it.sub)}</div>` : ''}
      </div>
    `).join('');
    panels.appendChild(hero);

    // 2. Compare + Extra stats (with full SPY relative metrics)
    const benchTicker = (STATE.data.meta && STATE.data.meta.benchmark_ticker) || 'SPY';
    const relStats = (STATE.data.benchmark_series && STATE.data.benchmark_series.length)
      ? M.computeBenchmarkRelativeMetrics(s.history, STATE.data.benchmark_series, STATE.rfRate || 0)
      : null;

    const compareGrid = document.createElement('div');
    compareGrid.className = 'grid-2';
    compareGrid.style.marginTop = '20px';
    compareGrid.innerHTML = `
      <div class="card card-pad">
        <div class="chart-title" style="margin-bottom:14px;">Strategi vs. ${U.escapeHtml(benchTicker)} (referanse)</div>
        <table class="data-table" style="font-size:11px;">
          <thead><tr><th style="text-align:left;">Mål</th><th>Strategi</th><th>${U.escapeHtml(benchTicker)}</th></tr></thead>
          <tbody>
            <tr><td>Årlig avkastning</td><td class="${U.fmt.signClass(st['Årlig avkastning'])}">${U.fmt.pctSigned(st['Årlig avkastning'])}</td><td class="cell-faint">${U.fmt.pctSigned(bs['Årlig avkastning'])}</td></tr>
            <tr><td>Volatilitet</td><td>${U.fmt.pct(st['Årlig volatilitet'])}</td><td class="cell-faint">${U.fmt.pct(bs['Årlig volatilitet'])}</td></tr>
            <tr><td>Max Drawdown</td><td class="cell-neg">${U.fmt.pct(st['Max Drawdown'])}</td><td class="cell-faint">${U.fmt.pct(bs['Max Drawdown'])}</td></tr>
            <tr><td>Lengste Drawdown</td><td>${U.fmt.int(st['Lengste Drawdown (mnd)'])} mnd</td><td class="cell-faint">${U.fmt.int(bs['Lengste Drawdown (mnd)'])} mnd</td></tr>
            <tr><td>Meravkastning vs ${U.escapeHtml(benchTicker)}</td><td colspan="2" class="${relStats ? U.fmt.signClass(relStats.excessCagr) : 'cell-faint'}">${relStats ? U.fmt.pctSigned(relStats.excessCagr) + ' / år' : '—'}</td></tr>
            <tr><td>Jensen's Alpha (Rf ${Number(STATE.rfRate || 0).toFixed(1)}%)</td><td colspan="2" class="${relStats ? U.fmt.signClass(relStats.alpha) : 'cell-faint'}">${relStats ? U.fmt.pctSigned(relStats.alpha) : '—'}</td></tr>
            <tr><td>Beta / Korrelasjon mot ${U.escapeHtml(benchTicker)}</td><td colspan="2">${relStats ? `${U.fmt.num(relStats.beta)} / ${U.fmt.num(relStats.corr)}` : '—'}</td></tr>
            <tr><td>Up-Capture / Down-Capture</td><td colspan="2">${relStats ? `<span class="cell-pos">${isFinite(relStats.upCapture) ? relStats.upCapture.toFixed(0) + '%' : '—'}</span> / <span class="${isFinite(relStats.downCapture) && relStats.downCapture < 75 ? 'cell-pos' : 'cell-neg'}">${isFinite(relStats.downCapture) ? relStats.downCapture.toFixed(0) + '%' : '—'}</span>` : '—'}</td></tr>
            <tr><td>Information Ratio</td><td colspan="2">${relStats ? U.fmt.num(relStats.infoRatio) : '—'}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="card card-pad">
        <div class="chart-title" style="margin-bottom:14px;">Tilleggsstatistikk & kriseår</div>
        <table class="data-table" style="font-size:11px;">
          <thead><tr><th style="text-align:left;">Mål</th><th>Verdi</th></tr></thead>
          <tbody>
            <tr><td>Beste måned</td><td class="cell-pos">${U.fmt.pctSigned(st['Beste måned'])}</td></tr>
            <tr><td>Verste måned</td><td class="cell-neg">${U.fmt.pctSigned(st['Verste måned'])}</td></tr>
            <tr><td>Snitt rebalanseringer/år</td><td>${U.fmt.num(st['Snitt rebalanseringer/år'], 1)}</td></tr>
            <tr><td>Årlig omsetning</td><td>${U.fmt.pct(st['Årlig omsetning'], 1)}</td></tr>
            <tr><td>Avkastning 2000</td><td class="${U.fmt.signClass(st['Avkastning 2000'])}">${U.fmt.pctSigned(st['Avkastning 2000'])}</td></tr>
            <tr><td>Avkastning 2008</td><td class="${U.fmt.signClass(st['Avkastning 2008'])}">${U.fmt.pctSigned(st['Avkastning 2008'])}</td></tr>
            <tr><td>Avkastning 2022</td><td class="${U.fmt.signClass(st['Avkastning 2022'])}">${U.fmt.pctSigned(st['Avkastning 2022'])}</td></tr>
          </tbody>
        </table>
      </div>
    `;
    panels.appendChild(compareGrid);

    // 3. Top 5 Drawdowns + Rolling CAGR / Relative vs SPY chart
    const riskGrid = document.createElement('div');
    riskGrid.className = 'grid-2';
    riskGrid.style.marginTop = '20px';
    riskGrid.innerHTML = `
      <div class="card card-pad">
        <div class="chart-title" style="margin-bottom:14px;">Topp 5 verste drawdowns</div>
        <div class="table-wrap" id="top-dd-wrap"></div>
      </div>
      <div class="card chart-card">
        <div class="chart-head">
          <span class="chart-title" id="detail-rolling-title">${STATE.detailRollingMode === 'relative' ? `Relativ styrke / ${U.escapeHtml(benchTicker)}` : `Rullerende CAGR vs. ${U.escapeHtml(benchTicker)}`}</span>
          <div class="chart-head-controls">
            <div class="scale-toggle" id="rolling-mode-toggle">
              <button type="button" data-rmode="rolling" class="${STATE.detailRollingMode !== 'relative' ? 'active' : ''}">CAGR</button>
              <button type="button" data-rmode="relative" class="${STATE.detailRollingMode === 'relative' ? 'active' : ''}">vs ${U.escapeHtml(benchTicker)}</button>
            </div>
            <div class="scale-toggle" id="rolling-window-toggle" style="${STATE.detailRollingMode === 'relative' ? 'opacity:0.4;pointer-events:none;' : ''}">
              <button type="button" data-win="1" class="${STATE.rollingYears === 1 ? 'active' : ''}">1Y</button>
              <button type="button" data-win="3" class="${STATE.rollingYears === 3 ? 'active' : ''}">3Y</button>
              <button type="button" data-win="5" class="${STATE.rollingYears === 5 ? 'active' : ''}">5Y</button>
            </div>
          </div>
        </div>
        <div class="chart-wrap h-240"><canvas id="chart-rolling"></canvas></div>
      </div>
    `;
    panels.appendChild(riskGrid);
    safeRender('renderTopDrawdownsTable', () => Tables.renderTopDrawdownsTable(s.history, riskGrid.querySelector('#top-dd-wrap')));
    safeRender('renderRollingChart', () => Charts.renderRollingChart(STATE, key, STATE.rollingYears));

    const rModeToggle = riskGrid.querySelector('#rolling-mode-toggle');
    const winToggle = riskGrid.querySelector('#rolling-window-toggle');
    if (rModeToggle) {
      rModeToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        STATE.detailRollingMode = btn.dataset.rmode;
        rModeToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        const isRel = STATE.detailRollingMode === 'relative';
        const tEl = riskGrid.querySelector('#detail-rolling-title');
        if (tEl) tEl.textContent = isRel ? `Relativ styrke / ${benchTicker}` : `Rullerende CAGR vs. ${benchTicker}`;
        if (winToggle) {
          winToggle.style.opacity = isRel ? '0.4' : '1';
          winToggle.style.pointerEvents = isRel ? 'none' : '';
        }
        safeRender('renderRollingChart', () => Charts.renderRollingChart(STATE, key, STATE.rollingYears));
      });
    }
    if (winToggle) {
      winToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        STATE.rollingYears = Number(btn.dataset.win) || 3;
        winToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        safeRender('renderRollingChart', () => Charts.renderRollingChart(STATE, key, STATE.rollingYears));
      });
    }

    // 4. Monthly Heatmap
    const heatCard = document.createElement('div');
    heatCard.className = 'card card-pad';
    heatCard.style.marginTop = '20px';
    heatCard.innerHTML = `<div class="chart-title" style="margin-bottom:14px;">Månedlig & årlig avkastning (%)</div><div class="table-wrap" id="heatmap-wrap"></div>`;
    panels.appendChild(heatCard);
    safeRender('renderMonthlyHeatmap', () => Tables.renderMonthlyHeatmap(s.monthly_table, heatCard.querySelector('#heatmap-wrap')));

    // 5. Current Allocation Donut + Asset Exposure & Proxy Coverage
    const expGrid = document.createElement('div');
    expGrid.className = 'grid-2';
    expGrid.style.marginTop = '20px';
    const latestAlloc = M.getLatestAllocation(s.weights_history);
    const donutItems = Object.entries(latestAlloc.weights).map(([asset, weight]) => ({ asset, weight }));

    expGrid.innerHTML = `
      <div class="card card-pad">
        <div class="chart-title" style="margin-bottom:4px;">Nåværende allokering</div>
        <div style="font-family:var(--font-mono); font-size:10px; color:var(--bone-faint); margin-bottom:14px;">Siste rebalansering: ${U.escapeHtml(latestAlloc.date || '—')}</div>
        <div class="alloc-split">
          <div class="alloc-donut-wrap">
            <canvas id="chart-detail-donut"></canvas>
            <div class="alloc-donut-center">
              <span class="big">${donutItems.length}</span>
              <span class="lbl">posisjoner</span>
            </div>
          </div>
          <div class="alloc-legend" id="detail-alloc-legend"></div>
        </div>
      </div>
      <div class="card card-pad">
        <div class="chart-title" style="margin-bottom:14px;">Eksponering & proxy-dekning</div>
        <div id="exposure-wrap"></div>
      </div>
    `;
    panels.appendChild(expGrid);
    safeRender('renderDetailDonut', () => Charts.renderAllocationDonut(STATE, 'detailDonut', 'chart-detail-donut', 'detail-alloc-legend', donutItems, 0, 'NOK'));
    safeRender('renderExposureTable', () => Tables.renderExposureTable(s.weights_history, STATE.data.proxy_map, STATE.data.ticker_data_start, expGrid.querySelector('#exposure-wrap'), STATE.data.asset_names));

    // 6. Allocation over time (FIXED stacked area)
    const allocCard = document.createElement('div');
    allocCard.className = 'card card-pad';
    allocCard.style.marginTop = '20px';
    allocCard.innerHTML = `
      <div class="chart-title" style="margin-bottom:14px;">Allokeringshistorikk (stablet areal)</div>
      <div class="chart-wrap h-280"><canvas id="chart-allocation"></canvas></div>
    `;
    panels.appendChild(allocCard);
    safeRender('renderAllocationChart', () => Charts.renderAllocationChart(STATE, s.weights_history));

    // 7. Transaction log + Calculator + CSV export
    const txCard = document.createElement('div');
    txCard.className = 'card card-pad';
    txCard.style.marginTop = '20px';
    txCard.innerHTML = '<div class="chart-title" style="margin-bottom:14px;">Transaksjonslogg — alle perioders allokeringer</div><div id="tx-log-wrap"></div>';
    panels.appendChild(txCard);
    safeRender('renderTransactionLog', () => Tables.renderTransactionLog(STATE, s.weights_history, s.full_name, txCard.querySelector('#tx-log-wrap')));
  }

  /* ============================================================
     FILE & REMOTE LOADING
     ============================================================ */
  function loadFile(file) {
    if (!file.name.toLowerCase().endsWith('.json')) {
      setStatus('Feil filtype — forventet .json', 'warn');
      U.showToast('Velg en gyldig .json-fil', 'error');
      return;
    }
    setStatus('Leser ' + file.name + ' …', 'idle');
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target.result);
        ingestData(json, file.name, { sourceUrl: null });
        U.showToast(`Lastet ${Object.keys(json.strategies || {}).length} strategier fra ${file.name}`, 'success');
      } catch (err) {
        console.error(err);
        setStatus('Kunne ikke tolke JSON-filen', 'warn');
        alert('Filen kunne ikke leses som gyldig JSON.\n\nFeil: ' + err.message);
      }
    };
    reader.onerror = () => setStatus('Feil under lesing av fil', 'warn');
    reader.readAsText(file);
  }

  function isRawGoogleDriveUrl(url) {
    return /drive\.google\.com\/(file\/d\/|open\?id=)|docs\.google\.com\//.test(url);
  }

  async function fetchRemoteUrl(url, label) {
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} — ${resp.statusText}`);
    const text = await resp.text();
    let json;
    try { json = JSON.parse(text); }
    catch (e) { throw new Error('Svaret er ikke gyldig JSON (sjekk at Apps Script har tilgang: «Alle»): ' + e.message); }
    if (!json.strategies || Object.keys(json.strategies).length === 0) {
      throw new Error('JSON-filen mangler forventet struktur (strategies).');
    }
    ingestData(json, label, { sourceUrl: url });
    return json;
  }

  async function fetchDriveFromModal() {
    const input = document.getElementById('drive-url-input');
    const progress = document.getElementById('drive-fetch-progress');
    const savedInd = document.getElementById('drive-saved-indicator');
    const warnBox = document.getElementById('drive-cors-warning');
    const btn = document.getElementById('btn-drive-fetch');

    const raw = input.value.trim();
    if (!raw) {
      input.classList.add('error');
      progress.textContent = '⚠ Lim inn en URL først.';
      return;
    }
    input.classList.remove('error');

    const isRawDrive = isRawGoogleDriveUrl(raw);
    if (warnBox) warnBox.classList.toggle('show', isRawDrive);

    progress.textContent = 'Henter ' + raw.slice(0, 60) + '…';
    btn.textContent = 'Henter…';
    btn.disabled = true;

    try {
      const json = await fetchRemoteUrl(raw, 'Drive / URL');
      await Store.set('drive_url', raw);
      if (savedInd) savedInd.classList.add('show');
      const n = Object.keys(json.strategies).length;
      progress.textContent = `✓ Hentet ${n} strategier og lagret URL.`;
      U.showToast(`Hentet ${n} strategier fra URL`, 'success');
      setTimeout(() => closeDriveModal(), 500);
    } catch (err) {
      input.classList.add('error');
      progress.textContent = '⚠ ' + err.message + (isRawDrive ? ' (Vanlig Drive-lenke blokkeres av CORS — bruk Apps Script /exec URL.)' : '');
      console.error('[Smartly] Drive fetch feilet:', err);
    } finally {
      btn.textContent = 'Lagre og hent';
      btn.disabled = false;
    }
  }

  async function openDriveModal() {
    const overlay = document.getElementById('drive-modal-overlay');
    const input = document.getElementById('drive-url-input');
    const savedInd = document.getElementById('drive-saved-indicator');
    const progress = document.getElementById('drive-fetch-progress');
    const warnBox = document.getElementById('drive-cors-warning');

    const saved = (await Store.get('drive_url')) || '';
    input.value = saved;
    input.classList.remove('error');
    if (progress) progress.textContent = '';
    if (savedInd) savedInd.classList.toggle('show', !!saved);
    if (warnBox) warnBox.classList.toggle('show', isRawGoogleDriveUrl(saved));
    overlay.classList.add('open');
    setTimeout(() => input.focus(), 60);
  }

  function closeDriveModal() {
    const overlay = document.getElementById('drive-modal-overlay');
    if (overlay) overlay.classList.remove('open');
  }

  async function autoLoadOnStartup() {
    // 1. User-saved URL takes precedence over hardcoded default!
    const storedUrl = await Store.get('drive_url').catch(() => null);
    if (storedUrl && storedUrl.trim()) {
      setStatus('Henter fra lagret URL…', 'idle');
      try {
        await fetchRemoteUrl(storedUrl.trim(), 'Drive (lagret URL)');
        return;
      } catch (err) {
        console.warn('[Smartly] Lagret URL feilet:', err.message);
      }
    }

    // 2. When served over HTTP/HTTPS (e.g. GitHub Pages), try local ./data/raptor_qs_backtest_data.json
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      try {
        const localResp = await fetch('./data/raptor_qs_backtest_data.json', { cache: 'no-store' });
        if (localResp.ok) {
          const json = await localResp.json();
          if (json && json.strategies && Object.keys(json.strategies).length > 0) {
            ingestData(json, 'data/raptor_qs_backtest_data.json', { sourceUrl: './data/raptor_qs_backtest_data.json' });
            return;
          }
        }
      } catch (_) {
        // Silent fallback when no local /data file is hosted
      }
    }

    // 3. Default public GitHub Pages JSON (fungerer også i Google Sites embed og lokal file://)
    const defaultUrl = DEFAULT_REMOTE_DATA_URL.trim();
    if (defaultUrl) {
      setStatus('Henter ferske data…', 'idle');
      try {
        await fetchRemoteUrl(defaultUrl, 'GitHub Pages (auto)');
        return;
      } catch (err) {
        console.warn('[Smartly] Remote fetch feilet:', err.message);
        setStatus('Ekstern kilde utilgjengelig — sjekker lokal cache…', 'idle');
      }
    }

    // 4. Fallback: IndexedDB / localStorage cache
    try {
      const saved = await Store.get('last_json').catch(() => null);
      const savedName = (await Store.get('last_filename').catch(() => null)) || 'lagret data';
      if (saved) {
        const json = JSON.parse(saved);
        if (json && json.strategies) {
          ingestData(json, savedName + ' (lokalt)', { skipCache: true });
          return;
        }
      }
    } catch (e) {
      console.warn('[Smartly] Ingen cache tilgjengelig:', e.message);
    }

    setStatus('Ingen data lastet', 'idle');
  }

  /* ============================================================
     DIAGNOSTIC REPORT
     ============================================================ */
  function isAnyAncestorHidden(el) {
    let node = el;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (style.display === 'none') return `JA (${node.id || node.className} har display:none)`;
      node = node.parentElement;
    }
    return 'nei';
  }

  function generateDiagnosticReport() {
    const lines = [];
    const sep = '─'.repeat(70);
    const push = (s = '') => lines.push(s);

    push('SMARTLY / RAPTOR QS BACKTEST LAB — DIAGNOSERAPPORT');
    push('Generert: ' + new Date().toISOString());
    push(sep);

    push('\n[MILJØ]');
    push('User-Agent: ' + navigator.userAgent);
    push('Vindusstørrelse: ' + window.innerWidth + ' x ' + window.innerHeight);
    push('URL: ' + window.location.href);
    push('Protokoll: ' + window.location.protocol);
    push('Lagringsmotor: ' + Store.mode());

    push('\n[BIBLIOTEKER (LOKAL VENDOR / OFFLINE)]');
    push('Chart.js lastet: ' + (typeof Chart !== 'undefined' ? `JA (versjon ${Chart.version || 'ukjent'})` : 'NEI ⚠️'));
    push('window.__chartJsReady: ' + (window.__chartJsReady === true));
    push('window.__chartJsAdapterReady: ' + (window.__chartJsAdapterReady === true ? 'JA' : 'NEI ⚠️'));

    push('\n[DATA-STATUS]');
    push('STATE.data lastet: ' + (STATE.data !== null));
    if (STATE.data) {
      push('Antall strategier: ' + STATE.strategyKeys.length);
      push('Strategi-nøkler: ' + STATE.strategyKeys.join(', '));
      push('Aktiv tidsperiode: ' + STATE.timeframe);
      push('Remote kilde-URL: ' + (STATE.sourceUrl || '(lokal fil / eksempeldata)'));
      push('Har benchmark_series: ' + !!(STATE.data.benchmark_series && STATE.data.benchmark_series.length));
      push('Har proxy_map: ' + !!(STATE.data.proxy_map && Object.keys(STATE.data.proxy_map).length));
      push('Har rolling_rank_analysis: ' + !!(STATE.data.rolling_rank_analysis));
      push('Har decade_analysis: ' + !!(STATE.data.decade_analysis && Object.keys(STATE.data.decade_analysis).length));
      push('Har correlation_matrix: ' + !!(STATE.data.correlation_matrix && STATE.data.correlation_matrix.labels));
      push('Meta-portefølje aktiv i hovedgrafer: ' + !!STATE.meta.showInMain);
    } else {
      push('Ingen datasett er lastet ennå.');
    }

    push('\n[CHART-INSTANSER]');
    ['performance', 'drawdown', 'scatter', 'allocation', 'detailDonut', 'rolling', 'metaDonut'].forEach((key) => {
      const ch = STATE.charts[key];
      push(`${key}: ${ch ? 'OPPRETTET (' + (ch.data.datasets ? ch.data.datasets.length : 0) + ' serier)' : 'ikke opprettet'}`);
    });

    push('\n[CANVAS-ELEMENTER I DOM]');
    ['chart-performance', 'chart-drawdown', 'chart-scatter', 'chart-allocation', 'chart-detail-donut', 'chart-rolling', 'chart-meta-donut'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) { push(`${id}: ikke i DOM`); return; }
      const rect = el.getBoundingClientRect();
      push(`${id}: ${Math.round(rect.width)}x${Math.round(rect.height)} px | skjult forelder: ${isAnyAncestorHidden(el)}`);
    });

    push(`\n[FEIL-LOGG] (${ERROR_LOG.length} stk)`);
    if (!ERROR_LOG.length) {
      push('Ingen JavaScript-feil registrert.');
    } else {
      ERROR_LOG.forEach((err, i) => {
        push(`\n--- Feil #${i + 1} (${err.type}, ${err.time}) ---`);
        push('Melding: ' + err.message);
        if (err.source) push(`Kilde: ${err.source}:${err.line}:${err.col}`);
        push(err.stack || '');
      });
    }

    return lines.join('\n');
  }

  /* ============================================================
     EVENT WIRING
     ============================================================ */
  function bindEvents() {
    const fileInput = document.getElementById('file-input');
    const loadDropdown = document.getElementById('load-dropdown');
    const closeDropdown = () => loadDropdown.classList.remove('open');

    document.getElementById('btn-load-trigger').addEventListener('click', () => { closeDropdown(); fileInput.click(); });
    document.getElementById('btn-load-trigger-2').addEventListener('click', () => fileInput.click());

    const loadDemo = () => {
      closeDropdown();
      setStatus('Genererer eksempeldata…', 'idle');
      setTimeout(() => {
        const demo = Smartly.DemoData.generate();
        ingestData(demo, 'Eksempeldata (demo)', { skipCache: true, sourceUrl: null });
        U.showToast('Lastet syntetiske TAA-eksempeldata (1995–2026)', 'success');
      }, 20);
    };
    const demoBtn = document.getElementById('btn-load-demo');
    if (demoBtn) demoBtn.addEventListener('click', loadDemo);
    const ddDemo = document.getElementById('dd-demo');
    if (ddDemo) ddDemo.addEventListener('click', loadDemo);

    document.getElementById('btn-load-arrow').addEventListener('click', (e) => {
      e.stopPropagation();
      loadDropdown.classList.toggle('open');
    });
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('load-menu-wrap');
      if (wrap && !wrap.contains(e.target)) closeDropdown();
    });

    document.getElementById('dd-local').addEventListener('click', () => { closeDropdown(); fileInput.click(); });
    document.getElementById('dd-drive').addEventListener('click', () => { closeDropdown(); openDriveModal(); });
    document.getElementById('dd-clear-cache').addEventListener('click', async () => {
      closeDropdown();
      if (confirm('Tøm lokalt lagret datasett og lagret Drive-URL?')) {
        await Store.remove('last_json');
        await Store.remove('last_filename');
        await Store.remove('drive_url');
        U.showToast('Lagret cache og Drive-URL ble tømt', 'info');
        setStatus('Lagret data tømt', 'idle');
      }
    });

    // Refresh remote button
    const refreshBtn = document.getElementById('btn-refresh-data');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        if (!STATE.sourceUrl) return;
        refreshBtn.classList.add('spinning');
        try {
          await fetchRemoteUrl(STATE.sourceUrl, 'Drive (oppdatert)');
          U.showToast('Oppdaterte data fra Drive / URL', 'success');
        } catch (err) {
          U.showToast('Kunne ikke oppdatere: ' + err.message, 'error');
        } finally {
          refreshBtn.classList.remove('spinning');
        }
      });
    }

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) loadFile(file);
      fileInput.value = ''; // allow selecting same file again
    });

    // Drive modal
    document.getElementById('btn-drive-cancel').addEventListener('click', closeDriveModal);
    document.getElementById('drive-modal-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'drive-modal-overlay') closeDriveModal();
    });
    document.getElementById('btn-drive-fetch').addEventListener('click', fetchDriveFromModal);
    document.getElementById('drive-url-input').addEventListener('input', (e) => {
      const warnBox = document.getElementById('drive-cors-warning');
      if (warnBox) warnBox.classList.toggle('show', isRawGoogleDriveUrl(e.target.value));
    });
    document.getElementById('drive-url-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') fetchDriveFromModal();
    });

    const copyScriptBtn = document.getElementById('btn-copy-apps-script');
    if (copyScriptBtn) {
      copyScriptBtn.addEventListener('click', async () => {
        const code = document.getElementById('apps-script-code').value;
        const ok = await U.copyToClipboard(code);
        if (ok) {
          copyScriptBtn.textContent = 'Kopiert ✓';
          setTimeout(() => { copyScriptBtn.textContent = 'Kopier kode'; }, 1800);
        }
      });
    }

    // Timeframe & Crisis bar
    const tfBar = document.getElementById('timeframe-bar');
    if (tfBar) {
      tfBar.addEventListener('click', (e) => {
        const btn = e.target.closest('.tf-btn[data-tf]');
        if (!btn || !STATE.data) return;
        STATE.timeframe = btn.dataset.tf;
        STATE.customStartMs = NaN;
        STATE.customEndMs = NaN;
        tfBar.querySelectorAll('.tf-btn[data-tf]').forEach((b) => b.classList.toggle('active', b === btn));
        refreshRangeViews();
      });
    }

    // Equity Curve period zoom controls (year dropdowns + dual-range slider + reset)
    const zoomStartSel = document.getElementById('zoom-start-year');
    const zoomEndSel = document.getElementById('zoom-end-year');
    const zoomSliderStart = document.getElementById('zoom-slider-start');
    const zoomSliderEnd = document.getElementById('zoom-slider-end');
    const zoomResetBtn = document.getElementById('btn-zoom-reset');

    if (zoomStartSel && zoomEndSel) {
      zoomStartSel.addEventListener('change', () => {
        const s = Number(zoomStartSel.value);
        const e = Math.max(s, Number(zoomEndSel.value));
        applyCustomYearZoom(s, e);
      });
      zoomEndSel.addEventListener('change', () => {
        const e = Number(zoomEndSel.value);
        const s = Math.min(Number(zoomStartSel.value), e);
        applyCustomYearZoom(s, e);
      });
    }
    if (zoomSliderStart && zoomSliderEnd) {
      zoomSliderStart.addEventListener('input', () => {
        const s = Number(zoomSliderStart.value);
        const e = Math.max(s, Number(zoomSliderEnd.value));
        zoomSliderEnd.value = String(e);
        applyCustomYearZoom(s, e);
      });
      zoomSliderEnd.addEventListener('input', () => {
        const e = Number(zoomSliderEnd.value);
        const s = Math.min(Number(zoomSliderStart.value), e);
        zoomSliderStart.value = String(s);
        applyCustomYearZoom(s, e);
      });
    }
    if (zoomResetBtn) {
      zoomResetBtn.addEventListener('click', onChartZoomReset);
    }

    // SPY & Risk-Free Rate reference controls
    const spyToggleBtn = document.getElementById('btn-toggle-spy');
    if (spyToggleBtn) {
      spyToggleBtn.addEventListener('click', () => {
        STATE.showSpy = !STATE.showSpy;
        spyToggleBtn.classList.toggle('active', STATE.showSpy);
        if (STATE.data) refreshRangeViews();
      });
    }

    const rfToggleBtn = document.getElementById('btn-toggle-rf');
    const rfSelect = document.getElementById('rf-rate-select');
    if (rfToggleBtn) {
      rfToggleBtn.addEventListener('click', () => {
        STATE.showRfLine = !STATE.showRfLine;
        rfToggleBtn.classList.toggle('active', STATE.showRfLine);
        if (STATE.showRfLine && STATE.rfRate === 0 && rfSelect) {
          STATE.rfRate = 4;
          rfSelect.value = '4';
          U.showToast('Aktiverte rentelinje med Rf = 4.0% (T-Bill)', 'info');
        }
        if (STATE.data) refreshRangeViews();
      });
    }
    if (rfSelect) {
      rfSelect.addEventListener('change', () => {
        STATE.rfRate = parseFloat(rfSelect.value) || 0;
        if (STATE.rfRate === 0 && STATE.showRfLine) {
          STATE.showRfLine = false;
          if (rfToggleBtn) rfToggleBtn.classList.remove('active');
        }
        if (STATE.data) {
          refreshRangeViews();
          safeRender('renderRankStrip', renderRankStrip);
          safeRender('renderDetailPanel', () => renderDetailPanel(STATE.detailActiveKey));
          safeRender('renderDecadeTable', () => Tables.renderDecadeTable(STATE));
        }
      });
    }

    // Performance mode toggle (Value vs Relative vs SPY)
    const perfModeToggle = document.getElementById('perf-mode-toggle');
    if (perfModeToggle) {
      perfModeToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        perfModeToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
        STATE.perfMode = btn.dataset.mode;
        if (STATE.data) Charts.renderPerformanceChart(STATE, getActiveRange(), getZoomHandlers());
      });
    }

    // Equity curve scale toggle
    document.getElementById('scale-toggle').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      document.querySelectorAll('#scale-toggle button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      STATE.scale = btn.dataset.scale;
      if (STATE.data) Charts.renderPerformanceChart(STATE, getActiveRange(), getZoomHandlers());
    });

    // Scatter X-axis toggle
    const scatterToggle = document.getElementById('scatter-toggle');
    if (scatterToggle) {
      scatterToggle.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        scatterToggle.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        STATE.scatterX = btn.dataset.xmode;
        if (STATE.data) Charts.renderRiskReturnScatter(STATE, getActiveRange());
      });
    }

    // Drag & drop
    let dragCounter = 0;
    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      document.body.style.outline = '2px dashed #C9A961';
      document.body.style.outlineOffset = '-8px';
    });
    document.addEventListener('dragleave', () => {
      dragCounter--;
      if (dragCounter <= 0) {
        document.body.style.outline = 'none';
        dragCounter = 0;
      }
    });
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      document.body.style.outline = 'none';
      const file = e.dataTransfer && e.dataTransfer.files[0];
      if (file) loadFile(file);
    });

    // Diagnose modal
    const diagOverlay = document.getElementById('diagnose-overlay');
    const diagOutput = document.getElementById('diagnose-output');
    document.getElementById('btn-diagnose').addEventListener('click', () => {
      diagOutput.value = generateDiagnosticReport();
      diagOverlay.style.display = 'block';
      diagOutput.focus();
      diagOutput.select();
    });
    document.getElementById('btn-close-diagnose').addEventListener('click', () => {
      diagOverlay.style.display = 'none';
    });
    document.getElementById('btn-copy-diagnose').addEventListener('click', async () => {
      const btn = document.getElementById('btn-copy-diagnose');
      const ok = await U.copyToClipboard(diagOutput.value);
      if (ok) {
        const orig = btn.textContent;
        btn.textContent = 'Kopiert ✓';
        setTimeout(() => { btn.textContent = orig; }, 1800);
      }
    });
  }

  // Expose minimal API for debugging/testing
  Smartly.App = { STATE, ingestData, refreshRangeViews, loadFile };

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    autoLoadOnStartup();
  });
})();
