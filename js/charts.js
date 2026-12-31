'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   CHARTS MODULE (Chart.js v4.4.4 + date-fns adapter)
   - Bruker parsing:false, normalized:true, animation:false for ytelse
   - Fikset external tooltip (viser callbacks + viewport-clamping)
   - Fikset stacked area (fill:'stack', stepped:'after', x.stacked:false)
   - Nye grafer: Risk/Return Scatter, Allocation Donut, Rolling CAGR
   ============================================================ */
Smartly.Charts = (() => {
  const U = Smartly.Utils;
  const M = Smartly.Metrics;

  function initDefaults() {
    if (typeof Chart === 'undefined') return;
    Chart.defaults.font.family = "'JetBrains Mono', monospace";
    Chart.defaults.color = '#A9A6A0';
    Chart.defaults.borderColor = '#2A2F37';
  }

  function destroyChart(state, key) {
    if (state.charts[key]) {
      try { state.charts[key].destroy(); } catch (_) {}
      delete state.charts[key];
    }
  }

  function destroyAllCharts(state) {
    Object.keys(state.charts).forEach((k) => destroyChart(state, k));
  }

  function bindTooltipHide(canvas) {
    if (!canvas || canvas.dataset.tooltipLeaveBound) return;
    canvas.dataset.tooltipLeaveBound = '1';
    canvas.addEventListener('mouseleave', () => {
      const tip = document.getElementById('qs-tooltip');
      if (tip) tip.classList.remove('show');
    });
  }

  function externalTooltipHandler(context) {
    const tip = document.getElementById('qs-tooltip');
    if (!tip) return;
    const { chart, tooltip } = context;

    if (tooltip.opacity === 0) {
      tip.classList.remove('show');
      return;
    }

    if (tooltip.body && tooltip.body.length) {
      const titleLines = tooltip.title || [];
      let html = `<div style="color:var(--bone-faint); font-size:10px; margin-bottom:6px; letter-spacing:0.04em;">${U.escapeHtml(titleLines.join(' '))}</div>`;

      tooltip.body.forEach((b, i) => {
        const dp = tooltip.dataPoints && tooltip.dataPoints[i];
        const colors = tooltip.labelColors && tooltip.labelColors[i];
        const dotColor = (colors && (colors.borderColor || colors.backgroundColor)) || (dp && (dp.dataset.borderColor || dp.dataset.backgroundColor)) || '#C9A961';
        const line = (b.lines || []).join(' ');

        // Split "Label: Value" cleanly if present
        const colonIdx = line.lastIndexOf(':');
        if (colonIdx > 0) {
          const lbl = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          html += `<div style="display:flex; align-items:center; gap:7px; padding:2px 0;">
            <span style="width:8px;height:8px;border-radius:50%;background:${U.escapeHtml(dotColor)};flex-shrink:0;"></span>
            <span style="color:var(--bone-dim); flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:170px;">${U.escapeHtml(lbl)}</span>
            <span style="color:var(--bone); font-weight:600; margin-left:8px; white-space:nowrap;">${U.escapeHtml(val)}</span>
          </div>`;
        } else {
          html += `<div style="display:flex; align-items:center; gap:7px; padding:2px 0;">
            <span style="width:8px;height:8px;border-radius:50%;background:${U.escapeHtml(dotColor)};flex-shrink:0;"></span>
            <span style="color:var(--bone);">${U.escapeHtml(line)}</span>
          </div>`;
        }
      });
      tip.innerHTML = html;
    }

    const rect = chart.canvas.getBoundingClientRect();
    tip.classList.add('show');

    // Measure actual tooltip dimensions after updating content
    const tipW = tip.offsetWidth || 260;
    const tipH = tip.offsetHeight || 100;
    let left = rect.left + tooltip.caretX + 16;
    let top = rect.top + tooltip.caretY - Math.round(tipH / 2);

    if (left + tipW + 12 > window.innerWidth) {
      left = rect.left + tooltip.caretX - tipW - 16;
    }
    left = Math.max(8, Math.min(window.innerWidth - tipW - 8, left));
    top = Math.max(8, Math.min(window.innerHeight - tipH - 8, top));

    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  /* Helper plugin for horizontal reference line (e.g. y=100 or y=0) */
  function makeRefLinePlugin(yVal, labelText, strokeColor) {
    return {
      id: 'refLine_' + yVal,
      afterDraw(chart) {
        const yScale = chart.scales.y;
        if (!yScale || yScale.min > yVal || yScale.max < yVal) return;
        const y = yScale.getPixelForValue(yVal);
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = strokeColor || 'rgba(169,180,194,0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(chart.chartArea.left, y);
        ctx.lineTo(chart.chartArea.right, y);
        ctx.stroke();
        if (labelText) {
          ctx.setLineDash([]);
          ctx.fillStyle = strokeColor || '#A9B4C2';
          ctx.font = "10px 'JetBrains Mono', monospace";
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(labelText, chart.chartArea.right - 4, y - 4);
        }
        ctx.restore();
      }
    };
  }

  function getTimeUnitForRange(range) {
    if (!range || !isFinite(range.startMs) || !isFinite(range.endMs)) return 'year';
    const spanYears = (range.endMs - range.startMs) / (365.25 * 86400000);
    if (spanYears < 2) return 'month';
    if (spanYears < 5) return 'quarter';
    return 'year';
  }

  function makeDragSelectPlugin() {
    return {
      id: 'dragSelectOverlay',
      afterDraw(chart) {
        const ds = chart.canvas && chart.canvas._dragState;
        if (!ds || !ds.active || Math.abs(ds.currX - ds.startX) < 4) return;
        const area = chart.chartArea;
        if (!area) return;
        const x1 = Math.max(area.left, Math.min(ds.startX, ds.currX));
        const x2 = Math.min(area.right, Math.max(ds.startX, ds.currX));
        const ctx = chart.ctx;
        ctx.save();
        ctx.fillStyle = 'rgba(201, 169, 97, 0.14)';
        ctx.fillRect(x1, area.top, x2 - x1, area.bottom - area.top);
        ctx.strokeStyle = 'rgba(201, 169, 97, 0.78)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x1, area.top);
        ctx.lineTo(x1, area.bottom);
        ctx.moveTo(x2, area.top);
        ctx.lineTo(x2, area.bottom);
        ctx.stroke();

        const xScale = chart.scales && chart.scales.x;
        if (xScale && x2 - x1 >= 36) {
          const dStart = U.fmt.date(xScale.getValueForPixel(x1));
          const dEnd = U.fmt.date(xScale.getValueForPixel(x2));
          const txt = `${dStart} – ${dEnd}`;
          ctx.font = "10px 'JetBrains Mono', monospace";
          const tw = ctx.measureText(txt).width;
          const labelW = tw + 12;
          const labelX = Math.max(area.left + 2, Math.min(area.right - labelW - 2, (x1 + x2 - labelW) / 2));
          const labelY = area.top + 8;
          ctx.fillStyle = 'rgba(11, 13, 16, 0.9)';
          ctx.fillRect(labelX, labelY, labelW, 18);
          ctx.strokeStyle = 'rgba(201, 169, 97, 0.65)';
          ctx.strokeRect(labelX, labelY, labelW, 18);
          ctx.fillStyle = '#E0C589';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, labelX + labelW / 2, labelY + 9);
        }
        ctx.restore();
      }
    };
  }

  function bindPerformanceDragZoom(canvas, state, zoomHandlers) {
    canvas._zoomHandlers = zoomHandlers || null;
    if (!canvas._dragState) {
      canvas._dragState = { active: false, startX: 0, currX: 0 };
    }
    if (canvas.dataset.dragZoomBound === '1') return;
    canvas.dataset.dragZoomBound = '1';

    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const chart = state.charts.performance;
      if (!chart || !chart.chartArea) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const a = chart.chartArea;
      if (x < a.left || x > a.right || y < a.top || y > a.bottom) return;
      canvas._dragState = { active: true, startX: x, currX: x };
      const tip = document.getElementById('qs-tooltip');
      if (tip) tip.classList.remove('show');
    });

    window.addEventListener('mousemove', (e) => {
      const ds = canvas._dragState;
      if (!ds || !ds.active) return;
      const chart = state.charts.performance;
      if (!chart || !chart.chartArea) { ds.active = false; return; }
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      ds.currX = Math.max(chart.chartArea.left, Math.min(chart.chartArea.right, x));
      chart.draw();
    });

    window.addEventListener('mouseup', () => {
      const ds = canvas._dragState;
      if (!ds || !ds.active) return;
      const chart = state.charts.performance;
      const startX = ds.startX;
      const currX = ds.currX;
      ds.active = false;
      if (!chart || !chart.scales || !chart.scales.x) return;
      if (Math.abs(currX - startX) < 14) {
        chart.draw();
        return;
      }
      const x1 = Math.min(startX, currX);
      const x2 = Math.max(startX, currX);
      const startMs = chart.scales.x.getValueForPixel(x1);
      const endMs = chart.scales.x.getValueForPixel(x2);
      chart.draw();
      if (isFinite(startMs) && isFinite(endMs) && (endMs - startMs) >= 45 * 86400000) {
        if (canvas._zoomHandlers && typeof canvas._zoomHandlers.onZoom === 'function') {
          canvas._zoomHandlers.onZoom(startMs, endMs);
        }
      }
    });

    canvas.addEventListener('dblclick', () => {
      if (canvas._zoomHandlers && typeof canvas._zoomHandlers.onReset === 'function') {
        canvas._zoomHandlers.onReset();
      }
    });
  }

  /* 1. EQUITY CURVE / RELATIVE STRENGTH VS SPY */
  function renderPerformanceChart(state, range, zoomHandlers) {
    const canvas = document.getElementById('chart-performance');
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, 'performance');
    bindTooltipHide(canvas);
    bindPerformanceDragZoom(canvas, state, zoomHandlers);

    const isRelative = state.perfMode === 'relative' && state.data.benchmark_series && state.data.benchmark_series.length;
    const isLog = !isRelative && state.scale === 'logarithmic';
    const benchTicker = (state.data.meta && state.data.meta.benchmark_ticker) || 'SPY';
    const titleEl = document.getElementById('perf-chart-title');
    if (titleEl) {
      titleEl.textContent = isRelative
        ? `Relativ styrke vs ${benchTicker} (Indeks = 100)`
        : 'Equity Curve';
    }
    const scaleToggle = document.getElementById('scale-toggle');
    if (scaleToggle) {
      scaleToggle.style.opacity = isRelative ? '0.4' : '1';
      scaleToggle.style.pointerEvents = isRelative ? 'none' : '';
    }

    const datasets = [];
    let firstStratStartMs = null;
    let firstStratFiltered = null;
    const benchFiltered = (state.data.benchmark_series && state.data.benchmark_series.length)
      ? M.filterSeriesByRange(state.data.benchmark_series, range.startMs, range.endMs)
      : [];

    state.strategyKeys.forEach((key) => {
      const s = state.data.strategies[key];
      const filtered = M.filterSeriesByRange(s.history, range.startMs, range.endMs);
      if (filtered.length && firstStratStartMs === null) {
        firstStratStartMs = filtered[0].x;
        firstStratFiltered = filtered;
      }

      let pts;
      if (isRelative) {
        const rel = M.computeBenchmarkRelativeMetrics(filtered, benchFiltered, state.rfRate || 0);
        pts = rel ? rel.relativeStrengthSeries : [];
      } else {
        pts = M.normalizeSeries(filtered, 10000);
        if (isLog) pts = pts.filter((p) => p.y > 0);
      }

      datasets.push({
        label: s.full_name,
        data: pts.map((p) => ({ x: p.x, y: p.y })),
        borderColor: state.colorMap[key],
        backgroundColor: U.hexToRgba(state.colorMap[key], 0.06),
        borderWidth: 1.6,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHoverBackgroundColor: state.colorMap[key],
        pointHoverBorderColor: '#0B0D10',
        pointHoverBorderWidth: 2,
        tension: 0.04,
        fill: false,
        hidden: !state.activeStrategies.has(key),
        _key: key
      });
    });

    // Meta-portfolio overlay (if enabled and computed)
    if (state.meta.showInMain && state.meta.result && state.meta.result.history) {
      let mPts;
      if (isRelative) {
        const relM = M.computeBenchmarkRelativeMetrics(state.meta.result.history, benchFiltered, state.rfRate || 0);
        mPts = relM ? relM.relativeStrengthSeries : [];
      } else {
        mPts = M.normalizeSeries(state.meta.result.history, 10000);
        if (isLog) mPts = mPts.filter((p) => p.y > 0);
      }
      datasets.push({
        label: 'Meta-Portefølje',
        data: mPts.map((p) => ({ x: p.x, y: p.y })),
        borderColor: '#F3DFAC',
        backgroundColor: 'rgba(243,223,172,0.08)',
        borderWidth: 2.6,
        borderDash: [6, 3],
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: '#F3DFAC',
        pointHoverBorderColor: '#07080A',
        pointHoverBorderWidth: 2,
        tension: 0.04,
        fill: false,
        order: -1,
        _key: '__meta__'
      });
    }

    // Benchmark (SPY) overlay in normal mode
    if (!isRelative && state.showSpy !== false && state.data.benchmark_series && state.data.benchmark_series.length) {
      const benchStart = isFinite(range.startMs) ? range.startMs : firstStratStartMs;
      const bFiltered = M.filterSeriesByRange(state.data.benchmark_series, benchStart, range.endMs);
      let bNorm = M.normalizeSeries(bFiltered, 10000);
      if (isLog) bNorm = bNorm.filter((p) => p.y > 0);
      if (bNorm.length) {
        datasets.push({
          label: `Benchmark (${benchTicker})`,
          data: bNorm.map((p) => ({ x: p.x, y: p.y })),
          borderColor: '#A9B4C2',
          borderDash: [5, 3],
          borderWidth: 1.8,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.04,
          fill: false,
          order: -2,
          _key: '__benchmark__'
        });
      }
    }

    // Risk-free rate compounding line (value mode only)
    if (!isRelative && state.showRfLine && (state.rfRate || 0) > 0 && firstStratFiltered && firstStratFiltered.length) {
      const rfPts = M.buildRiskFreeSeries(firstStratFiltered, state.rfRate, 10000);
      datasets.push({
        label: `Risikofri rente (${Number(state.rfRate).toFixed(1)}%)`,
        data: rfPts.map((p) => ({ x: p.x, y: p.y })),
        borderColor: '#5C9E76',
        borderDash: [2, 4],
        borderWidth: 1.5,
        pointRadius: 0,
        pointHoverRadius: 2,
        tension: 0,
        fill: false,
        order: 1,
        _key: '__rf__'
      });
    }

    const plugins = isRelative
      ? [makeRefLinePlugin(100, `${benchTicker} = 100`, 'rgba(169,180,194,0.6)'), makeDragSelectPlugin()]
      : [makeDragSelectPlugin()];

    state.charts.performance = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: { datasets },
      plugins,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        normalized: true,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            type: 'time',
            time: { unit: getTimeUnitForRange(range) },
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, maxRotation: 0, maxTicksLimit: 12 },
            border: { color: '#2A2F37' }
          },
          y: {
            type: isLog ? 'logarithmic' : 'linear',
            grid: { color: '#1E2227', drawTicks: false },
            ticks: {
              color: '#6E6C68',
              font: { size: 10 },
              callback: (v) => {
                if (isRelative) return Number(v).toFixed(0);
                if (isLog) {
                  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, v))));
                  const mult = Math.round((v / pow) * 10) / 10;
                  if (![1, 2, 5, 10].includes(mult)) return '';
                }
                return U.fmt.axisMoney(v);
              }
            },
            border: { color: '#2A2F37' }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            callbacks: {
              title: (items) => items.length ? U.fmt.date(items[0].parsed.x) : '',
              label: (item) => {
                if (isRelative) {
                  const diff = item.parsed.y - 100;
                  const sgn = diff >= 0 ? '+' : '';
                  return `${item.dataset.label}: ${item.parsed.y.toFixed(1)} (${sgn}${diff.toFixed(1)}% vs ${benchTicker})`;
                }
                return `${item.dataset.label}: ${U.fmt.money(item.parsed.y)}`;
              }
            }
          }
        }
      }
    });
  }

  /* 2. DRAWDOWN CHART (inkl. SPY-referanse) */
  function renderDrawdownChart(state, range) {
    const canvas = document.getElementById('chart-drawdown');
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, 'drawdown');
    bindTooltipHide(canvas);

    let firstStratStartMs = null;
    const datasets = state.strategyKeys.map((key) => {
      const s = state.data.strategies[key];
      const filtered = M.filterSeriesByRange(s.history, range.startMs, range.endMs);
      if (filtered.length && firstStratStartMs === null) firstStratStartMs = filtered[0].x;
      const metrics = M.computeMetricsFromHistory(filtered, state.rfRate || 0);
      const ddPts = metrics ? metrics.drawdownSeries : [];
      return {
        label: s.full_name,
        data: ddPts.map((p) => ({ x: p.x, y: p.y })),
        borderColor: state.colorMap[key],
        backgroundColor: U.hexToRgba(state.colorMap[key], 0.08),
        borderWidth: 1.2,
        pointRadius: 0,
        pointHoverRadius: 3,
        tension: 0.04,
        fill: true,
        hidden: !state.activeStrategies.has(key),
        _key: key
      };
    });

    if (state.showSpy !== false && state.data.benchmark_series && state.data.benchmark_series.length) {
      const bStart = isFinite(range.startMs) ? range.startMs : firstStratStartMs;
      const bFilt = M.filterSeriesByRange(state.data.benchmark_series, bStart, range.endMs);
      const bm = M.computeMetricsFromHistory(bFilt, state.rfRate || 0);
      if (bm && bm.drawdownSeries.length) {
        datasets.push({
          label: `Benchmark (${(state.data.meta && state.data.meta.benchmark_ticker) || 'SPY'})`,
          data: bm.drawdownSeries.map((p) => ({ x: p.x, y: p.y })),
          borderColor: '#A9B4C2',
          borderDash: [5, 3],
          borderWidth: 1.6,
          pointRadius: 0,
          pointHoverRadius: 3,
          tension: 0.04,
          fill: false,
          order: -2,
          _key: '__benchmark__'
        });
      }
    }

    if (state.meta.showInMain && state.meta.result && state.meta.result.metrics) {
      datasets.push({
        label: 'Meta-Portefølje',
        data: state.meta.result.metrics.drawdownSeries.map((p) => ({ x: p.x, y: p.y })),
        borderColor: '#F3DFAC',
        backgroundColor: 'rgba(243,223,172,0.10)',
        borderWidth: 2.2,
        borderDash: [6, 3],
        pointRadius: 0,
        pointHoverRadius: 4,
        tension: 0.04,
        fill: false,
        order: -1,
        _key: '__meta__'
      });
    }

    state.charts.drawdown = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        normalized: true,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            type: 'time',
            time: { unit: getTimeUnitForRange(range) },
            grid: { display: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, maxRotation: 0, maxTicksLimit: 12 },
            border: { color: '#2A2F37' }
          },
          y: {
            max: 0,
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => v + '%' },
            border: { color: '#2A2F37' }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            callbacks: {
              title: (items) => items.length ? U.fmt.date(items[0].parsed.x) : '',
              label: (item) => `${item.dataset.label}: ${item.parsed.y.toFixed(2)}%`
            }
          }
        }
      }
    });
  }

  /* 3. RISK / RETURN SCATTER (inkl. SPY og Rf-punkt) */
  function renderRiskReturnScatter(state, range) {
    const canvas = document.getElementById('chart-scatter');
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, 'scatter');
    bindTooltipHide(canvas);

    const xMode = state.scatterX || 'vol';
    const rf = state.rfRate || 0;
    const datasets = [];

    state.strategyKeys.forEach((key) => {
      const s = state.data.strategies[key];
      const filtered = M.filterSeriesByRange(s.history, range.startMs, range.endMs);
      const m = M.computeMetricsFromHistory(filtered, rf);
      if (!m) return;
      const xVal = xMode === 'dd' ? Math.abs(m.max_drawdown) : m.volatility;
      datasets.push({
        label: s.full_name,
        data: [{ x: xVal, y: m.cagr }],
        backgroundColor: state.colorMap[key],
        borderColor: '#07080A',
        borderWidth: 1.5,
        pointRadius: state.activeStrategies.has(key) ? 8 : 5,
        pointHoverRadius: 11,
        _meta: { calmar: m.calmar, sharpe: m.sharpe, maxDd: m.max_drawdown, vol: m.volatility }
      });
    });

    if (state.showSpy !== false && state.data.benchmark_series && state.data.benchmark_series.length) {
      const bFiltered = M.filterSeriesByRange(state.data.benchmark_series, range.startMs, range.endMs);
      const bm = M.computeMetricsFromHistory(bFiltered, rf);
      if (bm) {
        datasets.push({
          label: `Benchmark (${(state.data.meta && state.data.meta.benchmark_ticker) || 'SPY'})`,
          data: [{ x: xMode === 'dd' ? Math.abs(bm.max_drawdown) : bm.volatility, y: bm.cagr }],
          backgroundColor: '#A9B4C2',
          borderColor: '#EDE9E0',
          borderWidth: 1.2,
          pointStyle: 'rectRot',
          pointRadius: 8,
          pointHoverRadius: 11,
          _meta: { calmar: bm.calmar, sharpe: bm.sharpe, maxDd: bm.max_drawdown, vol: bm.volatility }
        });
      }
    }

    if (rf > 0) {
      datasets.push({
        label: `Risikofri rente (${rf.toFixed(1)}%)`,
        data: [{ x: 0, y: rf }],
        backgroundColor: '#5C9E76',
        borderColor: '#EDE9E0',
        borderWidth: 1,
        pointStyle: 'triangle',
        pointRadius: 7,
        pointHoverRadius: 10,
        _meta: { calmar: null, sharpe: 0, maxDd: 0, vol: 0 }
      });
    }

    if (state.meta.result && state.meta.result.metrics) {
      const mm = state.meta.result.metrics;
      datasets.push({
        label: 'Meta-Portefølje',
        data: [{ x: xMode === 'dd' ? Math.abs(mm.max_drawdown) : mm.volatility, y: mm.cagr }],
        backgroundColor: '#F3DFAC',
        borderColor: '#C9A961',
        borderWidth: 2,
        pointStyle: 'star',
        pointRadius: 11,
        pointHoverRadius: 14,
        _meta: { calmar: mm.calmar, sharpe: mm.sharpe, maxDd: mm.max_drawdown, vol: mm.volatility }
      });
    }

    state.charts.scatter = new Chart(canvas.getContext('2d'), {
      type: 'scatter',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: {
            beginAtZero: rf > 0,
            title: {
              display: true,
              text: xMode === 'dd' ? 'Max Drawdown (abs %)' : 'Årlig volatilitet (%)',
              color: '#A9A6A0',
              font: { size: 10 }
            },
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => v + '%' },
            border: { color: '#2A2F37' }
          },
          y: {
            title: {
              display: true,
              text: 'CAGR (%)',
              color: '#A9A6A0',
              font: { size: 10 }
            },
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => v + '%' },
            border: { color: '#2A2F37' }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            callbacks: {
              title: (items) => items.length ? items[0].dataset.label : '',
              label: (item) => {
                const m = item.dataset._meta || {};
                const xLbl = xMode === 'dd' ? 'Max DD' : 'Vol';
                return `${xLbl}: ${item.parsed.x.toFixed(2)}% · CAGR: ${item.parsed.y.toFixed(2)}% (Sharpe ${U.fmt.num(m.sharpe)})`;
              }
            }
          }
        }
      }
    });
  }

  /* 4. ALLOCATION HISTORY (FIXED: fill:'stack', stepped:'after', x.stacked:false) */
  function renderAllocationChart(state, weightsHistory) {
    const canvas = document.getElementById('chart-allocation');
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, 'allocation');
    bindTooltipHide(canvas);

    if (!weightsHistory || !weightsHistory.length) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = '12px Inter, sans-serif';
      ctx.fillStyle = '#6E6C68';
      ctx.fillText('Ingen allokeringsdata tilgjengelig', 20, 40);
      return;
    }

    const dateSet = new Set();
    const assetTotals = {};
    const lookup = {};

    weightsHistory.forEach((r) => {
      if (!r || !r.date || !r.asset) return;
      dateSet.add(r.date);
      const w = Number(r.allocation) || 0;
      assetTotals[r.asset] = (assetTotals[r.asset] || 0) + w;
      if (!lookup[r.date]) lookup[r.date] = {};
      lookup[r.date][r.asset] = (lookup[r.date][r.asset] || 0) + w;
    });

    const dates = Array.from(dateSet).sort();
    // Sort assets by total average exposure so largest layers sit cleanly at the bottom
    const assets = Object.keys(assetTotals).sort((a, b) => assetTotals[b] - assetTotals[a]);

    const assetNames = state.data && state.data.asset_names;
    const datasets = assets.map((asset, i) => {
      const col = U.colorForIndex(i);
      const shortName = U.getAssetShort(asset, assetNames);
      const legendLabel = shortName && shortName !== asset ? `${asset} (${shortName})` : asset;
      return {
        label: legendLabel,
        _fullLabel: U.formatAssetLabel(asset, assetNames),
        data: dates.map((d) => ({
          x: U.parseDateMs(d),
          y: ((lookup[d] && lookup[d][asset]) ? lookup[d][asset] : 0) * 100
        })),
        backgroundColor: U.hexToRgba(col, 0.72),
        borderColor: col,
        borderWidth: 0.5,
        pointRadius: 0,
        pointHoverRadius: 2,
        fill: i === 0 ? 'origin' : 'stack',
        stepped: 'after',
        tension: 0
      };
    });

    state.charts.allocation = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        normalized: true,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            type: 'time',
            stacked: false, // Critical Chart.js v4 fix: never stack a time x-axis
            time: { unit: 'year' },
            grid: { display: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, maxRotation: 0, maxTicksLimit: 12 },
            border: { color: '#2A2F37' }
          },
          y: {
            stacked: true,
            min: 0,
            max: 100,
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => v + '%' },
            border: { color: '#2A2F37' }
          }
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#A9A6A0',
              font: { size: 10, family: "'JetBrains Mono', monospace" },
              boxWidth: 8,
              boxHeight: 8,
              padding: 12
            }
          },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            filter: (item) => item.parsed.y > 0.05,
            callbacks: {
              title: (items) => items.length ? U.fmt.date(items[0].parsed.x) : '',
              label: (item) => `${item.dataset._fullLabel || item.dataset.label}: ${item.parsed.y.toFixed(1)}%`
            }
          }
        }
      }
    });
  }

  /* 5. ALLOCATION DONUT (GJENOPPLIVET) */
  function renderAllocationDonut(state, chartKey, canvasId, legendId, items, totalCapital, currencySym) {
    const canvas = document.getElementById(canvasId);
    const legendEl = document.getElementById(legendId);
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, chartKey);
    bindTooltipHide(canvas);

    const clean = (items || []).filter((it) => it.weight > 0.0005).sort((a, b) => b.weight - a.weight);
    if (!clean.length) {
      if (legendEl) legendEl.innerHTML = '<div class="cell-faint" style="font-size:12px;">Ingen aktive posisjoner.</div>';
      return;
    }

    const assetNames = state.data && state.data.asset_names;
    const colors = clean.map((_, i) => U.colorForIndex(i));
    state.charts[chartKey] = new Chart(canvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: clean.map((it) => U.formatAssetLabel(it.asset, assetNames)),
        datasets: [{
          data: clean.map((it) => it.weight * 100),
          backgroundColor: colors,
          borderColor: '#14171B',
          borderWidth: 2,
          hoverOffset: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        cutout: '66%',
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            callbacks: {
              title: (items) => items.length ? items[0].label : '',
              label: (item) => `${item.dataset.label || 'Vekt'}: ${item.parsed.toFixed(1)}%`
            }
          }
        }
      }
    });

    if (legendEl) {
      legendEl.innerHTML = clean.map((it, i) => {
        const amtHtml = (totalCapital && totalCapital > 0)
          ? `<span class="amt">${U.fmt.currency(it.weight * totalCapital, currencySym || 'NOK')}</span>`
          : '';
        return `<div class="alloc-legend-row">
          <span class="sw" style="background:${colors[i]};"></span>
          <span class="nm">${U.assetBadgeHtml(it.asset, assetNames)}</span>
          <span class="pc">${(it.weight * 100).toFixed(1)}%</span>
          ${amtHtml}
        </div>`;
      }).join('');
    }
  }

  /* 6. ROLLING CAGR VS BENCHMARK / RELATIVE STRENGTH */
  function renderRollingChart(state, strategyKey, windowYears) {
    const canvas = document.getElementById('chart-rolling');
    if (!canvas || typeof Chart === 'undefined') return;
    destroyChart(state, 'rolling');
    bindTooltipHide(canvas);

    const s = state.data.strategies[strategyKey];
    if (!s) return;

    const benchTicker = (state.data.meta && state.data.meta.benchmark_ticker) || 'SPY';
    const isRelMode = state.detailRollingMode === 'relative';

    if (isRelMode) {
      const benchSeries = state.data.benchmark_series || [];
      const rel = M.computeBenchmarkRelativeMetrics(s.history, benchSeries, state.rfRate || 0);
      if (!rel || !rel.relativeStrengthSeries.length) {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.font = '12px Inter, sans-serif';
        ctx.fillStyle = '#6E6C68';
        ctx.fillText(`Ingen overlappende ${benchTicker}-data tilgjengelig`, 20, 40);
        return;
      }

      state.charts.rolling = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          datasets: [{
            label: `${s.full_name} / ${benchTicker}`,
            data: rel.relativeStrengthSeries.map((p) => ({ x: p.x, y: p.y })),
            borderColor: state.colorMap[strategyKey] || '#C9A961',
            borderWidth: 1.8,
            pointRadius: 0,
            pointHoverRadius: 3,
            fill: {
              target: { value: 100 },
              above: U.hexToRgba('#5C9E76', 0.14),
              below: U.hexToRgba('#B0544A', 0.18)
            },
            tension: 0.04
          }]
        },
        plugins: [makeRefLinePlugin(100, `${benchTicker} = 100`, 'rgba(169,180,194,0.6)')],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          parsing: false,
          normalized: true,
          animation: false,
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: {
              type: 'time',
              time: { unit: 'year' },
              grid: { display: false },
              ticks: { color: '#6E6C68', font: { size: 10 }, maxRotation: 0, maxTicksLimit: 12 },
              border: { color: '#2A2F37' }
            },
            y: {
              grid: { color: '#1E2227', drawTicks: false },
              ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => Number(v).toFixed(0) },
              border: { color: '#2A2F37' }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              enabled: false,
              external: externalTooltipHandler,
              callbacks: {
                title: (items) => items.length ? U.fmt.date(items[0].parsed.x) : '',
                label: (item) => {
                  const diff = item.parsed.y - 100;
                  return `${item.dataset.label}: ${item.parsed.y.toFixed(1)} (${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%)`;
                }
              }
            }
          }
        }
      });
      return;
    }

    const stratRoll = M.computeRollingCAGR(s.history, windowYears);
    const datasets = [];

    if (stratRoll.length) {
      datasets.push({
        label: `${s.full_name} (${windowYears}Y)`,
        data: stratRoll.map((p) => ({ x: p.x, y: p.y })),
        borderColor: state.colorMap[strategyKey] || '#C9A961',
        backgroundColor: U.hexToRgba(state.colorMap[strategyKey] || '#C9A961', 0.12),
        borderWidth: 1.8,
        pointRadius: 0,
        pointHoverRadius: 3,
        fill: {
          target: 'origin',
          above: U.hexToRgba('#5C9E76', 0.14),
          below: U.hexToRgba('#B0544A', 0.18)
        },
        tension: 0.05
      });
    }

    if (state.data.benchmark_series && state.data.benchmark_series.length) {
      const startMs = s.history && s.history.length ? U.parseDateMs(s.history[0].date) : NaN;
      const bFilt = M.filterSeriesByRange(state.data.benchmark_series, startMs, NaN);
      const bRoll = M.computeRollingCAGR(bFilt, windowYears);
      if (bRoll.length) {
        datasets.push({
          label: `Benchmark (${benchTicker})`,
          data: bRoll.map((p) => ({ x: p.x, y: p.y })),
          borderColor: '#A9B4C2',
          borderDash: [5, 3],
          borderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 3,
          fill: false,
          tension: 0.05
        });
      }
    }

    if (!datasets.length) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = '12px Inter, sans-serif';
      ctx.fillStyle = '#6E6C68';
      ctx.fillText(`Krever minst ${windowYears} års historikk for rullerende graf`, 20, 40);
      return;
    }

    state.charts.rolling = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: { datasets },
      plugins: [makeRefLinePlugin(0, '0%', 'rgba(237,233,224,0.32)')],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        normalized: true,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            type: 'time',
            time: { unit: 'year' },
            grid: { display: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, maxRotation: 0, maxTicksLimit: 12 },
            border: { color: '#2A2F37' }
          },
          y: {
            grid: { color: '#1E2227', drawTicks: false },
            ticks: { color: '#6E6C68', font: { size: 10 }, callback: (v) => v + '%' },
            border: { color: '#2A2F37' }
          }
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#A9A6A0', font: { size: 10, family: "'JetBrains Mono', monospace" }, boxWidth: 10, boxHeight: 2, padding: 12 }
          },
          tooltip: {
            enabled: false,
            external: externalTooltipHandler,
            callbacks: {
              title: (items) => items.length ? U.fmt.date(items[0].parsed.x) : '',
              label: (item) => `${item.dataset.label}: ${item.parsed.y >= 0 ? '+' : ''}${item.parsed.y.toFixed(2)}% / år`
            }
          }
        }
      }
    });
  }

  function updateMainChartsVisibility(state) {
    ['performance', 'drawdown'].forEach((ck) => {
      const ch = state.charts[ck];
      if (!ch) return;
      ch.data.datasets.forEach((ds) => {
        if (ds._key === '__benchmark__' || ds._key === '__meta__' || ds._key === '__rf__') return;
        ds.hidden = !state.activeStrategies.has(ds._key);
      });
      ch.update('none');
    });
    if (state.charts.scatter) {
      state.charts.scatter.data.datasets.forEach((ds) => {
        const key = state.strategyKeys.find((k) => state.data.strategies[k].full_name === ds.label);
        if (key) {
          ds.pointRadius = state.activeStrategies.has(key) ? 8 : 5;
        }
      });
      state.charts.scatter.update('none');
    }
  }

  return {
    initDefaults,
    destroyChart,
    destroyAllCharts,
    externalTooltipHandler,
    renderPerformanceChart,
    renderDrawdownChart,
    renderRiskReturnScatter,
    renderAllocationChart,
    renderAllocationDonut,
    renderRollingChart,
    updateMainChartsVisibility
  };
})();
