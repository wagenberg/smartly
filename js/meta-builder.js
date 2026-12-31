'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   META-PORTFOLIO BUILDER (Allocate Smartly-stil)
   Kombiner strategier med egne vekter eller optimalisering
   (Likevekt, Invers volatilitet, Maks Calmar), se aggregert
   ETF-eksponering, beregn handleliste i NOK/USD og legg
   porteføljen rett inn i hovedgrafene.
   ============================================================ */
Smartly.MetaBuilder = (() => {
  const U = Smartly.Utils;
  const M = Smartly.Metrics;
  const C = Smartly.Charts;

  function ensureDefaultWeights(state) {
    if (!state.meta.weights || !Object.keys(state.meta.weights).length) {
      const equal = M.optimizeMetaWeights(state.data.strategies, state.strategyKeys, 'equal', NaN, NaN);
      state.meta.weights = equal;
    } else {
      // Remove stale keys and add missing keys as 0
      const clean = {};
      state.strategyKeys.forEach((k) => {
        clean[k] = Number(state.meta.weights[k]) || 0;
      });
      state.meta.weights = clean;
    }
  }

  function render(state, range, onOverlayChanged) {
    const controlsEl = document.getElementById('meta-controls');
    const outputEl = document.getElementById('meta-output');
    if (!controlsEl || !outputEl || !state.data) return;

    ensureDefaultWeights(state);

    // Controls column
    const totalRaw = state.strategyKeys.reduce((acc, k) => acc + (Number(state.meta.weights[k]) || 0), 0);
    controlsEl.innerHTML = `
      <div class="chart-title" style="margin-bottom:12px;">Strategi-vekter</div>
      <div class="meta-preset-bar">
        <button class="toolbar-btn gold" data-preset="equal">Likevekt</button>
        <button class="toolbar-btn gold" data-preset="inv_vol">Invers vol</button>
        <button class="toolbar-btn gold" data-preset="max_calmar">Maks Calmar</button>
        <button class="toolbar-btn" data-preset="clear">Nullstill</button>
      </div>
      <div class="meta-slider-list" id="meta-slider-list"></div>
      <div class="meta-toggle-row">
        <label>
          <input type="checkbox" id="meta-show-main" ${state.meta.showInMain ? 'checked' : ''}>
          <span>Vis i hovedgrafene & tabellen</span>
        </label>
        <span class="meta-weight-sum" id="meta-weight-sum">Sum: ${totalRaw.toFixed(0)}%</span>
      </div>
      <div style="margin-top:8px; font-family:var(--font-mono); font-size:9.5px; color:var(--bone-faint); line-height:1.5;">
        Vektene normaliseres automatisk til 100 % ved beregning. Rebalanseres periodevis over felles datogrunnlag.
      </div>
    `;

    const listEl = controlsEl.querySelector('#meta-slider-list');
    state.strategyKeys.forEach((key) => {
      const s = state.data.strategies[key];
      const w = Number(state.meta.weights[key]) || 0;
      const row = document.createElement('div');
      row.className = 'meta-slider-row';
      row.innerHTML = `
        <div class="nm" title="${U.escapeHtml(s.full_name)}">
          <span class="sw" style="background:${state.colorMap[key]};"></span>
          <span class="txt">${U.escapeHtml(s.full_name)}</span>
        </div>
        <div class="num-wrap">
          <input type="number" min="0" max="100" step="1" value="${w}" data-key="${U.escapeHtml(key)}"><span>%</span>
        </div>
        <input type="range" min="0" max="100" step="1" value="${w}" data-key="${U.escapeHtml(key)}">
      `;
      const rangeInput = row.querySelector('input[type="range"]');
      const numInput = row.querySelector('input[type="number"]');

      const handleUpdate = (val) => {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(val) || 0)));
        state.meta.weights[key] = clamped;
        rangeInput.value = clamped;
        numInput.value = clamped;
        updateResultsOnly(state, range, onOverlayChanged);
      };

      rangeInput.addEventListener('input', (e) => handleUpdate(e.target.value));
      numInput.addEventListener('input', (e) => handleUpdate(e.target.value));
      listEl.appendChild(row);
    });

    // Presets
    controlsEl.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.preset;
        if (preset === 'clear') {
          state.strategyKeys.forEach((k) => { state.meta.weights[k] = 0; });
        } else {
          const opt = M.optimizeMetaWeights(state.data.strategies, state.strategyKeys, preset, range.startMs, range.endMs);
          state.meta.weights = opt;
        }
        render(state, range, onOverlayChanged);
        if (onOverlayChanged) onOverlayChanged();
        const labels = { equal: 'Likevekt', inv_vol: 'Invers volatilitet', max_calmar: 'Maks Calmar', clear: 'Nullstilt' };
        U.showToast(`Meta-portefølje: ${labels[preset]}`, 'success');
      });
    });

    // Show in main toggle
    const showMainCb = controlsEl.querySelector('#meta-show-main');
    if (showMainCb) {
      showMainCb.addEventListener('change', () => {
        state.meta.showInMain = showMainCb.checked;
        if (onOverlayChanged) onOverlayChanged();
      });
    }

    // Build output scaffold once
    outputEl.innerHTML = `
      <div class="hero-stats" id="meta-hero-stats" style="margin-bottom:0;"></div>
      <div class="card card-pad">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px;">
          <div>
            <div class="chart-title">Aggregert nåværende ETF-allokering</div>
            <div id="meta-alloc-date" style="font-family:var(--font-mono); font-size:10px; color:var(--bone-faint); margin-top:3px;">—</div>
          </div>
          <div class="calc-input-row">
            <label for="meta-calc-cap">Kapital:</label>
            <input type="number" id="meta-calc-cap" class="qs-input" min="0" step="1000" value="${state.calcCapital || 100000}" style="width:115px;">
            <select id="meta-calc-curr" class="qs-select">
              <option value="NOK" ${state.calcCurrency === 'NOK' ? 'selected' : ''}>NOK</option>
              <option value="USD" ${state.calcCurrency === 'USD' ? 'selected' : ''}>USD</option>
            </select>
            <button class="toolbar-btn gold" id="btn-meta-export-csv">↓ Handleliste CSV</button>
          </div>
        </div>
        <div class="alloc-split">
          <div class="alloc-donut-wrap">
            <canvas id="chart-meta-donut"></canvas>
            <div class="alloc-donut-center">
              <span class="big" id="meta-donut-big">—</span>
              <span class="lbl">posisjoner</span>
            </div>
          </div>
          <div class="alloc-legend" id="meta-alloc-legend"></div>
        </div>
      </div>
    `;

    const capEl = outputEl.querySelector('#meta-calc-cap');
    const currEl = outputEl.querySelector('#meta-calc-curr');
    if (capEl) {
      capEl.addEventListener('input', () => {
        state.calcCapital = Math.max(0, parseFloat(capEl.value) || 0);
        updateAllocationDonutOnly(state);
      });
    }
    if (currEl) {
      currEl.addEventListener('change', () => {
        state.calcCurrency = currEl.value;
        updateAllocationDonutOnly(state);
      });
    }

    const exportBtn = outputEl.querySelector('#btn-meta-export-csv');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        if (!state.meta.result || !state.meta.result.allocationList.length) {
          U.showToast('Ingen allokering å eksportere', 'error');
          return;
        }
        const cap = state.calcCapital || 0;
        const sym = state.calcCurrency || 'NOK';
        const assetNames = state.data && state.data.asset_names;
        const headers = ['Asset', 'Navn', 'Vekt (%)', `Beløp (${sym})`, 'Dato'];
        const rows = state.meta.result.allocationList.map((it) => [
          it.asset,
          U.getAssetName(it.asset, assetNames),
          (it.weight * 100).toFixed(2),
          (it.weight * cap).toFixed(2),
          state.meta.result.allocationDate || ''
        ]);
        U.downloadCSV('smartly_meta_handleliste.csv', headers, rows);
        U.showToast('Eksporterte handleliste til CSV', 'success');
      });
    }

    updateResultsOnly(state, range, null);
  }

  function updateAllocationDonutOnly(state) {
    const res = state.meta.result;
    const bigEl = document.getElementById('meta-donut-big');
    const dateEl = document.getElementById('meta-alloc-date');
    if (!res || !res.allocationList.length) {
      C.destroyChart(state, 'metaDonut');
      const legendEl = document.getElementById('meta-alloc-legend');
      if (legendEl) legendEl.innerHTML = '<div class="cell-faint" style="font-size:12px;">Sett minst én strategi > 0 % for å se aggregert allokering.</div>';
      if (bigEl) bigEl.textContent = '0';
      if (dateEl) dateEl.textContent = '—';
      return;
    }

    if (bigEl) bigEl.textContent = String(res.allocationList.length);
    if (dateEl) dateEl.textContent = `Basert på siste rebalansering (${res.allocationDate || '—'})`;
    C.renderAllocationDonut(
      state,
      'metaDonut',
      'chart-meta-donut',
      'meta-alloc-legend',
      res.allocationList,
      state.calcCapital || 100000,
      state.calcCurrency || 'NOK'
    );
  }

  function updateResultsOnly(state, range, onOverlayChanged) {
    const totalRaw = state.strategyKeys.reduce((acc, k) => acc + (Number(state.meta.weights[k]) || 0), 0);
    const sumEl = document.getElementById('meta-weight-sum');
    if (sumEl) {
      sumEl.textContent = totalRaw === 100 ? 'Sum: 100%' : `Sum: ${totalRaw.toFixed(0)}% (norm.)`;
    }

    const rf = Number(state.rfRate) || 0;
    const res = M.computeMetaPortfolio(state.data.strategies, state.meta.weights, range.startMs, range.endMs, 10000, rf);
    state.meta.result = res;

    const heroEl = document.getElementById('meta-hero-stats');
    if (heroEl) {
      if (!res || !res.metrics) {
        heroEl.innerHTML = '<div class="hero-stat"><div class="label">Status</div><div class="value" style="font-size:16px; color:var(--bone-faint);">Ingen vekter valgt eller mangler overlappende historikk.</div></div>';
      } else {
        const m = res.metrics;
        const bFilt = state.data.benchmark_series ? M.filterSeriesByRange(state.data.benchmark_series, range.startMs, range.endMs) : [];
        const bm = bFilt.length >= 2 ? M.computeMetricsFromHistory(bFilt, rf) : null;
        const rel = bFilt.length >= 2 ? M.computeBenchmarkRelativeMetrics(res.history, bFilt, rf) : null;
        const benchTicker = (state.data.meta && state.data.meta.benchmark_ticker) || 'SPY';
        const items = [
          { label: 'CAGR', value: U.fmt.pctSigned(m.cagr), cls: m.cagr >= 0 ? 'pos' : 'neg', sub: rel ? `${benchTicker}: ${U.fmt.pctSigned(rel.benchCagr)} (${U.fmt.pctSigned(rel.excessCagr)})` : (bm ? `BM: ${U.fmt.pctSigned(bm.cagr)}` : '') },
          { label: 'Volatilitet', value: U.fmt.pct(m.volatility), cls: '', sub: rel && isFinite(rel.beta) ? `Beta: ${rel.beta.toFixed(2)}` : (bm ? `BM: ${U.fmt.pct(bm.volatility)}` : '') },
          { label: 'Max DD', value: U.fmt.pct(m.max_drawdown), cls: 'neg', sub: rel && isFinite(rel.downCapture) ? `Down Cap: ${rel.downCapture.toFixed(0)}%` : (bm ? `BM: ${U.fmt.pct(bm.max_drawdown)}` : '') },
          { label: 'Sharpe', value: U.fmt.num(m.sharpe), cls: 'gold', sub: `Rf: ${rf.toFixed(1)}%` + (bm ? ` · BM: ${U.fmt.num(bm.sharpe)}` : '') },
          { label: 'Sortino', value: U.fmt.num(m.sortino), cls: '', sub: rel && isFinite(rel.alpha) ? `Alpha: ${U.fmt.pctSigned(rel.alpha)}` : '' },
          { label: 'Calmar', value: U.fmt.num(m.calmar), cls: 'gold', sub: bm ? `BM: ${U.fmt.num(bm.calmar)}` : '' },
          { label: 'UPI', value: U.fmt.num(m.upi), cls: '', sub: `Periode: ${m.years.toFixed(1)} år` }
        ];
        heroEl.innerHTML = items.map((it) => `
          <div class="hero-stat">
            <div class="label">${it.label}</div>
            <div class="value ${it.cls}">${it.value}</div>
            ${it.sub ? `<div class="sub">${U.escapeHtml(it.sub)}</div>` : ''}
          </div>
        `).join('');
      }
    }

    updateAllocationDonutOnly(state);

    if (onOverlayChanged) {
      onOverlayChanged();
    }
  }

  function loadEnsemble(state, memberNames, range, onOverlayChanged) {
    const matchedKeys = [];
    (memberNames || []).forEach((name) => {
      const k = state.strategyKeys.find((sk) => state.data.strategies[sk].full_name === name || sk === name);
      if (k) matchedKeys.push(k);
    });
    if (!matchedKeys.length) {
      U.showToast('Fant ikke strategiene i dette ensemblet', 'error');
      return;
    }

    const newW = {};
    state.strategyKeys.forEach((k) => { newW[k] = 0; });
    const base = Math.floor(100 / matchedKeys.length);
    matchedKeys.forEach((k, i) => {
      newW[k] = i === 0 ? 100 - base * (matchedKeys.length - 1) : base;
    });
    state.meta.weights = newW;
    state.meta.showInMain = true;

    render(state, range, onOverlayChanged);
    if (onOverlayChanged) onOverlayChanged();

    const sec = document.getElementById('section-meta-builder');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    U.showToast(`Lastet ensemble (${matchedKeys.length} strategier) i bygger`, 'success');
  }

  return {
    render,
    loadEnsemble,
    updateResultsOnly
  };
})();
