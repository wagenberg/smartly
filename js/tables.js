'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   TABLES & DEEP-DIVE RENDERERS
   - Fikset sortering med data-sort + tomme/NaN alltid nederst
   - Ingen dupliserte klikk-lyttere (dataset.sortBound)
   - Overskriver aldri <table id="..."> i DOM (bruker .empty-notice)
   - Porteføljekalkulator, CSV-eksport, Topp 5 Drawdowns, Eksponering
   ============================================================ */
Smartly.Tables = (() => {
  const U = Smartly.Utils;
  const M = Smartly.Metrics;

  function sortTableByColumn(table, colIdx, dir) {
    const tbody = table.querySelector('tbody');
    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr'));
    if (rows.length <= 1) return;

    rows.sort((a, b) => {
      const tdA = a.children[colIdx];
      const tdB = b.children[colIdx];
      const rawA = tdA ? (tdA.dataset.sort !== undefined ? tdA.dataset.sort : tdA.textContent.trim()) : '';
      const rawB = tdB ? (tdB.dataset.sort !== undefined ? tdB.dataset.sort : tdB.textContent.trim()) : '';

      const emptyA = rawA === '' || rawA === '—' || rawA === 'N/A' || rawA === 'null' || rawA === 'undefined';
      const emptyB = rawB === '' || rawB === '—' || rawB === 'N/A' || rawB === 'null' || rawB === 'undefined';
      if (emptyA && emptyB) return 0;
      if (emptyA) return 1;  // Always place missing values at the bottom
      if (emptyB) return -1;

      const numA = Number(rawA);
      const numB = Number(rawB);
      if (isFinite(numA) && isFinite(numB)) {
        return (numA - numB) * dir;
      }
      return String(rawA).localeCompare(String(rawB), 'nb') * dir;
    });

    const frag = document.createDocumentFragment();
    rows.forEach((r) => frag.appendChild(r));
    tbody.appendChild(frag);
  }

  function makeTableSortable(tableId) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const ths = table.querySelectorAll('thead th');

    ths.forEach((th, colIdx) => {
      if (th.dataset.nosort === '1') return;
      th.classList.add('sortable');
      if (th.dataset.sortBound === '1') return;
      th.dataset.sortBound = '1';

      th.addEventListener('click', () => {
        const curCol = table.dataset.sortCol !== undefined ? Number(table.dataset.sortCol) : -1;
        let curDir = table.dataset.sortDir !== undefined ? Number(table.dataset.sortDir) : -1;

        if (curCol === colIdx) {
          curDir *= -1;
        } else {
          // Default descending for numeric columns (usually col >= 1), ascending for name/date
          curDir = colIdx === 0 ? 1 : -1;
        }

        table.dataset.sortCol = String(colIdx);
        table.dataset.sortDir = String(curDir);
        table.querySelectorAll('thead th').forEach((h) => h.classList.remove('sort-asc', 'sort-desc'));
        th.classList.add(curDir === 1 ? 'sort-asc' : 'sort-desc');

        sortTableByColumn(table, colIdx, curDir);
      });
    });
  }

  function reapplyTableSort(tableId) {
    const table = document.getElementById(tableId);
    if (!table || table.dataset.sortCol === undefined) return;
    sortTableByColumn(table, Number(table.dataset.sortCol), Number(table.dataset.sortDir || -1));
  }

  function setEmptyNotice(noticeId, tableWrapEl, show, msg) {
    const notice = document.getElementById(noticeId);
    if (notice) {
      if (msg) notice.textContent = msg;
      notice.classList.toggle('show', !!show);
    }
    if (tableWrapEl) {
      tableWrapEl.style.display = show ? 'none' : '';
    }
  }

  /* 02. SUMMARY TABLE */
  function renderSummaryTable(state, range, onSelectStrategy) {
    const tbody = document.querySelector('#summary-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const isFiltered = isFinite(range.startMs) || isFinite(range.endMs);
    const rf = Number(state.rfRate) || 0;
    const benchTicker = (state.data.meta && state.data.meta.benchmark_ticker) || 'SPY';
    const bFilt = (state.data.benchmark_series && state.data.benchmark_series.length)
      ? M.filterSeriesByRange(state.data.benchmark_series, range.startMs, range.endMs)
      : [];
    const rows = [];

    const rfNote = document.getElementById('summary-rf-note');
    if (rfNote) {
      rfNote.textContent = `Rf = ${rf.toFixed(1)}% · ${range.label || 'Alt'}`;
    }

    state.strategyKeys.forEach((key) => {
      const s = state.data.strategies[key];
      const stJson = (state.data.summary_table && state.data.summary_table[key]) || {};
      const filt = M.filterSeriesByRange(s.history, range.startMs, range.endMs);
      const m = M.computeMetricsFromHistory(filt, rf);
      const rel = bFilt.length >= 2 ? M.computeBenchmarkRelativeMetrics(filt, bFilt, rf) : null;
      const useClient = isFiltered || rf > 0;

      rows.push({
        key,
        type: 'strategy',
        full_name: (!useClient && stJson.full_name) || s.full_name,
        cagr: (!useClient && stJson.cagr !== undefined) ? stJson.cagr : (m ? m.cagr : null),
        excess_spy: rel ? rel.excessCagr : null,
        volatility: (!useClient && stJson.volatility !== undefined) ? stJson.volatility : (m ? m.volatility : null),
        max_drawdown: (!useClient && stJson.max_drawdown !== undefined) ? stJson.max_drawdown : (m ? m.max_drawdown : null),
        sharpe: (!useClient && stJson.sharpe !== undefined) ? stJson.sharpe : (m ? m.sharpe : null),
        calmar: (!useClient && stJson.calmar !== undefined) ? stJson.calmar : (m ? m.calmar : null),
        beta: rel ? rel.beta : null,
        corr_spy: rel ? rel.corr : null,
        down_cap: rel ? rel.downCapture : null,
        annual_turnover: stJson.annual_turnover !== undefined ? stJson.annual_turnover : null
      });
    });

    rows.sort((a, b) => (b.calmar ?? -999) - (a.calmar ?? -999));

    // Include Meta-Portfolio row if active
    if (state.meta.showInMain && state.meta.result && state.meta.result.metrics) {
      const mm = state.meta.result.metrics;
      const mRel = bFilt.length >= 2 ? M.computeBenchmarkRelativeMetrics(state.meta.result.history, bFilt, rf) : null;
      rows.unshift({
        key: '__meta__',
        type: 'meta',
        full_name: 'Meta-Portefølje',
        cagr: mm.cagr,
        excess_spy: mRel ? mRel.excessCagr : null,
        volatility: mm.volatility,
        max_drawdown: mm.max_drawdown,
        sharpe: mm.sharpe,
        calmar: mm.calmar,
        beta: mRel ? mRel.beta : null,
        corr_spy: mRel ? mRel.corr : null,
        down_cap: mRel ? mRel.downCapture : null,
        annual_turnover: null
      });
    }

    // Include Benchmark row for context
    if (state.showSpy !== false && bFilt.length >= 2) {
      const bm = M.computeMetricsFromHistory(bFilt, rf);
      if (bm) {
        rows.push({
          key: '__benchmark__',
          type: 'bench',
          full_name: `Benchmark (${benchTicker})`,
          cagr: bm.cagr,
          excess_spy: 0,
          volatility: bm.volatility,
          max_drawdown: bm.max_drawdown,
          sharpe: bm.sharpe,
          calmar: bm.calmar,
          beta: 1.0,
          corr_spy: 1.0,
          down_cap: 100.0,
          annual_turnover: 0
        });
      }
    }

    const bestCalmar = Math.max(...rows.filter((r) => r.type === 'strategy' && isFinite(r.calmar)).map((r) => r.calmar));

    rows.forEach((r) => {
      const tr = document.createElement('tr');
      if (r.type === 'meta') tr.className = 'meta-row';
      if (r.type === 'bench') tr.className = 'bench-row';

      const swatchCol = r.type === 'meta' ? '#F3DFAC' : (r.type === 'bench' ? '#A9B4C2' : state.colorMap[r.key]);
      const badge = r.type === 'meta' ? '<span class="badge-meta">Aktiv</span>' : '';
      const calmarCls = (r.type === 'strategy' && r.calmar === bestCalmar) || r.type === 'meta' ? 'cell-gold' : '';
      const dataSort = (v) => (v !== null && v !== undefined && isFinite(v)) ? String(v) : '';
      const downCapCls = isFinite(r.down_cap) ? (r.down_cap < 75 ? 'cell-pos' : (r.down_cap > 105 ? 'cell-neg' : '')) : 'cell-faint';

      tr.innerHTML = `
        <td data-sort="${U.escapeHtml(r.full_name)}"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${swatchCol};margin-right:8px;"></span>${U.escapeHtml(r.full_name)}${badge}</td>
        <td data-sort="${dataSort(r.cagr)}" class="${U.fmt.signClass(r.cagr)}">${U.fmt.pctSigned(r.cagr)}</td>
        <td data-sort="${dataSort(r.excess_spy)}" class="${r.type === 'bench' ? 'cell-faint' : U.fmt.signClass(r.excess_spy)}">${r.type === 'bench' ? '—' : U.fmt.pctSigned(r.excess_spy)}</td>
        <td data-sort="${dataSort(r.volatility)}">${U.fmt.pct(r.volatility)}</td>
        <td data-sort="${dataSort(r.max_drawdown)}" class="cell-neg">${U.fmt.pct(r.max_drawdown)}</td>
        <td data-sort="${dataSort(r.sharpe)}">${U.fmt.num(r.sharpe)}</td>
        <td data-sort="${dataSort(r.calmar)}" class="${calmarCls}">${U.fmt.num(r.calmar)}</td>
        <td data-sort="${dataSort(r.beta)}" class="cell-faint">${U.fmt.num(r.beta)}</td>
        <td data-sort="${dataSort(r.corr_spy)}" class="cell-faint">${U.fmt.num(r.corr_spy)}</td>
        <td data-sort="${dataSort(r.down_cap)}" class="${downCapCls}">${isFinite(r.down_cap) ? r.down_cap.toFixed(0) + '%' : '—'}</td>
        <td data-sort="${dataSort(r.annual_turnover)}" class="cell-faint">${r.type === 'meta' ? '—' : U.fmt.pct(r.annual_turnover, 1)}</td>
      `;

      if (r.type === 'strategy' && onSelectStrategy) {
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', () => onSelectStrategy(r.key));
      } else if (r.type === 'meta') {
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', () => {
          const sec = document.getElementById('section-meta-builder');
          if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
      tbody.appendChild(tr);
    });

    makeTableSortable('summary-table');
    reapplyTableSort('summary-table');
  }

  /* MONTHLY HEATMAP */
  function renderMonthlyHeatmap(monthlyTable, container) {
    if (!container) return;
    if (!monthlyTable || !monthlyTable.length) {
      container.innerHTML = '<p style="color:var(--bone-faint); padding:16px 0;">Ingen månedsdata tilgjengelig.</p>';
      return;
    }

    function cellColor(v) {
      if (v === null || v === undefined || !isFinite(v)) return '';
      const clamp = Math.max(-10, Math.min(10, v));
      if (clamp >= 0) {
        return `background: ${U.hexToRgba('#5C9E76', (clamp / 10) * 0.5)};`;
      }
      return `background: ${U.hexToRgba('#B0544A', (Math.abs(clamp) / 10) * 0.5)};`;
    }

    let html = '<table class="heatmap"><thead><tr><th>År</th>';
    U.MONTHS.forEach((m) => { html += `<th>${U.MONTHS_NO[m]}</th>`; });
    html += '<th>Total</th></tr></thead><tbody>';

    monthlyTable.slice().reverse().forEach((row) => {
      html += `<tr><td class="yr">${U.escapeHtml(row.year)}</td>`;
      U.MONTHS.forEach((m) => {
        const v = row[m];
        if (v === null || v === undefined || !isFinite(v)) {
          html += '<td class="empty">·</td>';
        } else {
          html += `<td style="${cellColor(v)}">${v.toFixed(1)}</td>`;
        }
      });
      const tot = row.Total;
      const totValid = tot !== null && tot !== undefined && isFinite(tot);
      html += `<td class="total ${U.fmt.signClass(tot)}">${totValid ? tot.toFixed(1) + '%' : '—'}</td></tr>`;
    });
    html += '</tbody></table>';
    container.innerHTML = html;
  }

  /* TOP 5 DRAWDOWNS (NY) */
  function renderTopDrawdownsTable(series, container) {
    if (!container) return;
    const dds = M.computeTopDrawdowns(series, 5);
    if (!dds.length) {
      container.innerHTML = '<p style="color:var(--bone-faint); font-size:12px;">Ingen registrerte drawdowns i perioden.</p>';
      return;
    }

    let html = `<table class="data-table" style="font-size:11px;">
      <thead><tr>
        <th>#</th><th>Topp</th><th>Bunn</th><th>Innhentet</th><th>Dybde</th><th>Til bunn</th><th>Total varighet</th>
      </tr></thead><tbody>`;

    dds.forEach((d, idx) => {
      html += `<tr>
        <td>${idx + 1}</td>
        <td style="font-family:var(--font-mono); color:var(--bone-dim);">${U.escapeHtml(d.peakDate)}</td>
        <td style="font-family:var(--font-mono); color:var(--bone-dim);">${U.escapeHtml(d.troughDate)}</td>
        <td style="font-family:var(--font-mono); color:${d.ongoing ? 'var(--gold)' : 'var(--bone-dim)'};">${d.ongoing ? 'Pågår' : U.escapeHtml(d.recoveryDate)}</td>
        <td class="cell-neg">${U.fmt.pct(d.depthPct, 2)}</td>
        <td>${d.peakToTroughMonths} mnd</td>
        <td class="cell-faint">${d.totalMonths} mnd${d.ongoing ? '*' : ''}</td>
      </tr>`;
    });
    html += '</tbody></table>';
    container.innerHTML = html;
  }

  /* ASSET EXPOSURE & PROXY COVERAGE (NY) */
  function renderExposureTable(weightsHistory, proxyMap, tickerDataStart, container, assetNames) {
    if (!container) return;
    const stats = M.computeExposureAndProxyStats(weightsHistory, proxyMap, tickerDataStart);
    if (!stats.assets.length) {
      container.innerHTML = '<p style="color:var(--bone-faint); font-size:12px;">Ingen eksponeringsdata tilgjengelig.</p>';
      return;
    }

    const origPct = Math.max(0, 100 - stats.proxySharePct);
    let html = `<div class="proxy-meter">
      <span style="color:var(--bone-dim); white-space:nowrap;">Datakvalitet:</span>
      <div class="proxy-meter-track" title="Andel vekt-tid med proxy vs. original ETF">
        <div class="proxy-meter-fill" style="width:${stats.proxySharePct.toFixed(1)}%;"></div>
      </div>
      <span style="white-space:nowrap;"><span style="color:var(--signal-pos);">${origPct.toFixed(1)}% original</span> · <span style="color:var(--safir);">${stats.proxySharePct.toFixed(1)}% proxy</span></span>
    </div>`;

    html += `<div style="max-height:280px; overflow-y:auto;">
      <table class="data-table" style="font-size:11px;">
        <thead><tr>
          <th>Asset</th><th>Snittvekt</th><th>Eksponering</th><th>Tid holdt</th><th>Maks</th><th>Nå</th>
        </tr></thead><tbody>`;

    stats.assets.forEach((a) => {
      html += `<tr>
        <td>${U.assetBadgeHtml(a.asset, assetNames, { gold: a.currentWeightPct > 0.1 })}</td>
        <td>${a.avgWeightPct.toFixed(1)}%</td>
        <td style="width:110px;"><div class="exposure-bar"><div class="exposure-bar-fill" style="width:${Math.min(100, a.avgWeightPct * 1.5).toFixed(1)}%;"></div></div></td>
        <td class="cell-faint">${a.pctTimeHeld.toFixed(1)}%</td>
        <td class="cell-faint">${a.maxWeightPct.toFixed(0)}%</td>
        <td class="${a.currentWeightPct > 0.1 ? 'cell-pos' : 'cell-faint'}">${a.currentWeightPct > 0.1 ? a.currentWeightPct.toFixed(1) + '%' : '—'}</td>
      </tr>`;
    });
    html += '</tbody></table></div>';
    container.innerHTML = html;
  }

  /* PROXY CELL HTML (unified) */
  function buildProxyCellHtml(asset, date, proxyMap, tickerDataStart, assetNames) {
    if (!proxyMap || !tickerDataStart) return '<span class="cell-faint">—</span>';
    const res = M.resolveProxyChain(asset, date, proxyMap, tickerDataStart);
    if (!res.isProxy) {
      const startInfo = tickerDataStart[asset] ? `fra ${tickerDataStart[asset]}` : 'tilgjengelig';
      const fullAsset = U.formatAssetLabel(asset, assetNames);
      return `<span style="font-family:var(--font-mono); font-size:10px; color:var(--signal-pos);" title="${U.escapeHtml(fullAsset)} (${U.escapeHtml(startInfo)})">✓ Original</span>`;
    }
    const chainTitle = res.chain.map((c) => U.formatAssetLabel(c.ticker, assetNames) + (c.start ? ` (fra ${c.start})` : '')).join(' → ');
    const chainShort = res.chain.map((c) => c.ticker).join(' → ');
    return `<span class="proxy-chip" title="${U.escapeHtml(U.formatAssetLabel(asset, assetNames))} ikke tilgjengelig ${U.escapeHtml(date)}\nProxy-kjede: ${U.escapeHtml(chainTitle)}">${U.escapeHtml(res.usedTicker)}</span><span class="proxy-chain">${U.escapeHtml(chainShort)}</span>`;
  }

  /* TRANSACTION LOG + CALCULATOR + CSV EXPORT */
  function renderTransactionLog(state, weightsHistory, strategyName, container) {
    if (!container) return;
    if (!weightsHistory || !weightsHistory.length) {
      container.innerHTML = '<p style="color:var(--bone-faint); padding:12px 0;">Ingen transaksjonsdata tilgjengelig.</p>';
      return;
    }

    const proxyMap = state.data.proxy_map;
    const dataStart = state.data.ticker_data_start;
    const assetNames = state.data.asset_names;
    const byDate = {};
    weightsHistory.forEach((r) => {
      if (!r || !r.date || !r.asset) return;
      if (!byDate[r.date]) byDate[r.date] = {};
      byDate[r.date][r.asset] = Number(r.allocation) || 0;
    });

    const dates = Object.keys(byDate).sort().reverse();
    const lastDate = dates[0];
    const prevDate = dates[1];
    const lastRow = byDate[lastDate] || {};
    const prevRow = prevDate ? byDate[prevDate] : null;

    function getTxType(prev, curr) {
      if ((!prev || prev < 0.001) && curr > 0.001) return 'KJØPT';
      if (prev > 0.001 && (!curr || curr < 0.001)) return 'SOLGT';
      if (prev && curr && Math.abs(curr - prev) > 0.001) return curr > prev ? '↑ ØKT' : '↓ RED.';
      return '';
    }

    const capital = state.calcCapital || 100000;
    const currSym = state.calcCurrency || 'NOK';

    let html = '';

    // Highlighted latest rebalance + calculator
    html += `<div style="background:var(--ink-3); border:1px solid var(--gold-dim); border-radius:4px; padding:16px 18px; margin-bottom:20px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px;">
        <div style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.12em; text-transform:uppercase; color:var(--gold-dim);">⬤ Siste rebalansering — ${U.escapeHtml(lastDate)}</div>
        <div class="calc-input-row">
          <label for="tx-calc-cap">Kapital:</label>
          <input type="number" id="tx-calc-cap" class="qs-input" min="0" step="1000" value="${capital}" style="width:120px;">
          <select id="tx-calc-curr" class="qs-select">
            <option value="NOK" ${currSym === 'NOK' ? 'selected' : ''}>NOK</option>
            <option value="USD" ${currSym === 'USD' ? 'selected' : ''}>USD</option>
          </select>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table" style="font-size:12px;">
          <thead><tr><th>Asset</th><th>Proxy brukt</th><th>Allokering</th><th>Beløp</th><th>Endring</th><th>Status</th></tr></thead>
          <tbody id="tx-latest-tbody"></tbody>
        </table>
      </div>
    </div>`;

    // Full history toolbar + filter + CSV export
    html += `<div style="font-family:var(--font-mono); font-size:10px; letter-spacing:0.1em; text-transform:uppercase; color:var(--bone-faint); margin-bottom:10px;">Alle perioder (${dates.length} rebalanseringer)</div>`;
    html += `<div class="tx-toolbar">
      <div class="tx-filters">
        <input id="tx-filter-asset" class="qs-input" placeholder="Filtrer ticker/navn (XLE, Energi)..." style="width:270px;">
        <input id="tx-filter-date" class="qs-input" placeholder="Filtrer år (f.eks. 2022)..." style="width:205px;">
        <span id="tx-count" style="color:var(--bone-faint); font-family:var(--font-mono); font-size:11px;"></span>
      </div>
      <button class="toolbar-btn gold" id="btn-tx-export-csv">↓ Eksporter CSV</button>
    </div>`;

    html += `<div class="table-wrap" style="max-height:500px; overflow-y:auto;">
      <table class="data-table" id="tx-full-table" style="font-size:11px;">
        <thead><tr>
          <th>Dato</th><th>Asset</th><th>Proxy brukt</th><th>Allokering</th><th>Forrige</th><th>Endring</th><th>Status</th>
        </tr></thead>
        <tbody id="tx-tbody"></tbody>
      </table>
    </div>`;

    container.innerHTML = html;

    // Render latest rebalance table (re-run on calculator input change)
    function renderLatestRows() {
      const lTbody = container.querySelector('#tx-latest-tbody');
      if (!lTbody) return;
      const cap = state.calcCapital || 0;
      const sym = state.calcCurrency || 'NOK';

      const activeAssets = Object.keys(lastRow).filter((a) => lastRow[a] > 0.001).sort((a, b) => lastRow[b] - lastRow[a]);
      let rowsHtml = '';
      activeAssets.forEach((asset) => {
        const curr = lastRow[asset] || 0;
        const prev = prevRow ? (prevRow[asset] || 0) : null;
        const txType = prev !== null ? getTxType(prev, curr) : 'NY';
        const delta = prev !== null ? (curr - prev) : curr;
        const deltaStr = prev !== null ? (delta > 0 ? '+' + (delta * 100).toFixed(1) + '%' : (delta * 100).toFixed(1) + '%') : '—';
        const txCls = txType === 'SOLGT' ? 'cell-neg' : (txType.includes('KJ') || txType.includes('ØKT') || txType === 'NY') ? 'cell-pos' : 'cell-faint';
        rowsHtml += `<tr>
          <td>${U.assetBadgeHtml(asset, assetNames, { gold: true })}</td>
          <td>${buildProxyCellHtml(asset, lastDate, proxyMap, dataStart, assetNames)}</td>
          <td>${(curr * 100).toFixed(1)}%</td>
          <td style="color:var(--gold-bright);">${U.fmt.currency(curr * cap, sym)}</td>
          <td class="${delta > 0.001 ? 'cell-pos' : delta < -0.001 ? 'cell-neg' : 'cell-faint'}">${deltaStr}</td>
          <td class="${txCls}" style="font-weight:600;">${txType || 'HOLD'}</td>
        </tr>`;
      });

      if (prevRow) {
        const sold = Object.keys(prevRow).filter((a) => prevRow[a] > 0.001 && (!lastRow[a] || lastRow[a] < 0.001));
        sold.forEach((asset) => {
          rowsHtml += `<tr>
            <td>${U.assetBadgeHtml(asset, assetNames, { muted: true })}</td>
            <td>${buildProxyCellHtml(asset, lastDate, proxyMap, dataStart, assetNames)}</td>
            <td class="cell-faint">0.0%</td>
            <td class="cell-faint">${U.fmt.currency(0, sym)}</td>
            <td class="cell-neg">-${(prevRow[asset] * 100).toFixed(1)}%</td>
            <td class="cell-neg" style="font-weight:600;">SOLGT</td>
          </tr>`;
        });
      }
      lTbody.innerHTML = rowsHtml;
    }

    renderLatestRows();

    const capInput = container.querySelector('#tx-calc-cap');
    const currSelect = container.querySelector('#tx-calc-curr');
    if (capInput) {
      capInput.addEventListener('input', () => {
        state.calcCapital = Math.max(0, parseFloat(capInput.value) || 0);
        renderLatestRows();
      });
    }
    if (currSelect) {
      currSelect.addEventListener('change', () => {
        state.calcCurrency = currSelect.value;
        renderLatestRows();
      });
    }

    // Build all transaction rows
    const txRows = [];
    dates.forEach((date, di) => {
      const row = byDate[date];
      const prevRowH = di < dates.length - 1 ? byDate[dates[di + 1]] : null;
      const allA = new Set([...Object.keys(row), ...(prevRowH ? Object.keys(prevRowH) : [])]);
      allA.forEach((asset) => {
        const curr = row[asset] || 0;
        const prev = prevRowH ? (prevRowH[asset] || 0) : null;
        if (curr < 0.001 && (prev === null || prev < 0.001)) return;
        const delta = prev !== null ? curr - prev : null;
        const txType = prev === null ? '' : getTxType(prev, curr);
        txRows.push({ date, asset, curr, prev, delta, txType });
      });
    });

    let currentFiltered = txRows;

    function renderTxRows(filterAsset, filterDate) {
      const tbody = container.querySelector('#tx-tbody');
      const count = container.querySelector('#tx-count');
      if (!tbody) return;
      let rows = txRows;
      if (filterAsset) {
        const fa = filterAsset.toLowerCase();
        rows = rows.filter((r) => {
          const fullName = U.getAssetName(r.asset, assetNames).toLowerCase();
          const shortName = U.getAssetShort(r.asset, assetNames).toLowerCase();
          return r.asset.toLowerCase().includes(fa) || fullName.includes(fa) || shortName.includes(fa);
        });
      }
      if (filterDate) {
        rows = rows.filter((r) => r.date.includes(filterDate));
      }
      currentFiltered = rows;
      if (count) count.textContent = `${rows.length} transaksjoner`;

      tbody.innerHTML = rows.map((r) => {
        const deltaStr = r.delta !== null ? (r.delta > 0 ? '+' + (r.delta * 100).toFixed(1) + '%' : (r.delta * 100).toFixed(1) + '%') : '—';
        const deltaCls = r.delta > 0.001 ? 'cell-pos' : r.delta < -0.001 ? 'cell-neg' : 'cell-faint';
        const txCls = r.txType === 'SOLGT' ? 'cell-neg' : (r.txType.includes('KJ') || r.txType.includes('ØKT')) ? 'cell-pos' : 'cell-faint';
        const isLast = r.date === lastDate;
        return `<tr style="${isLast ? 'background:rgba(201,169,97,0.04);' : ''}">
          <td data-sort="${U.escapeHtml(r.date)}" style="font-family:var(--font-mono); color:var(--bone-dim);">${U.escapeHtml(r.date)}${isLast ? ' <span style="color:var(--gold); font-size:9px;">●</span>' : ''}</td>
          <td data-sort="${U.escapeHtml(r.asset)}">${U.assetBadgeHtml(r.asset, assetNames, { gold: isLast })}</td>
          <td data-sort="${U.escapeHtml(proxyMap && dataStart ? M.resolveProxyChain(r.asset, r.date, proxyMap, dataStart).usedTicker : '')}">${buildProxyCellHtml(r.asset, r.date, proxyMap, dataStart, assetNames)}</td>
          <td data-sort="${r.curr}">${(r.curr * 100).toFixed(1)}%</td>
          <td data-sort="${r.prev !== null ? r.prev : ''}" class="cell-faint">${r.prev !== null ? (r.prev * 100).toFixed(1) + '%' : '—'}</td>
          <td data-sort="${r.delta !== null ? r.delta : ''}" class="${deltaCls}">${deltaStr}</td>
          <td data-sort="${U.escapeHtml(r.txType)}" class="${txCls}">${U.escapeHtml(r.txType || '—')}</td>
        </tr>`;
      }).join('');

      reapplyTableSort('tx-full-table');
    }

    renderTxRows('', '');
    makeTableSortable('tx-full-table');

    const filterAsset = container.querySelector('#tx-filter-asset');
    const filterDate = container.querySelector('#tx-filter-date');
    if (filterAsset && filterDate) {
      filterAsset.addEventListener('input', () => renderTxRows(filterAsset.value, filterDate.value));
      filterDate.addEventListener('input', () => renderTxRows(filterAsset.value, filterDate.value));
    }

    const csvBtn = container.querySelector('#btn-tx-export-csv');
    if (csvBtn) {
      csvBtn.addEventListener('click', () => {
        const headers = ['Dato', 'Asset', 'Navn', 'Proxy brukt', 'Allokering (%)', 'Forrige (%)', 'Endring (%)', 'Status'];
        const csvRows = currentFiltered.map((r) => [
          r.date,
          r.asset,
          U.getAssetName(r.asset, assetNames),
          (proxyMap && dataStart) ? M.resolveProxyChain(r.asset, r.date, proxyMap, dataStart).usedTicker : r.asset,
          (r.curr * 100).toFixed(2),
          r.prev !== null ? (r.prev * 100).toFixed(2) : '',
          r.delta !== null ? (r.delta * 100).toFixed(2) : '',
          r.txType || 'HOLD'
        ]);
        const safeName = (strategyName || 'strategi').toLowerCase().replace(/[^a-z0-9]+/g, '_');
        U.downloadCSV(`transaksjoner_${safeName}.csv`, headers, csvRows);
        U.showToast(`Eksporterte ${csvRows.length} rader til CSV`, 'success');
      });
    }
  }

  /* 04. ROLLING RANK TABLE (FIXED: preserves <table> in DOM) */
  function renderRollingRank(state) {
    const table = document.getElementById('rolling-rank-table');
    const wrap = table ? table.closest('.table-wrap') : null;
    const tbody = table ? table.querySelector('tbody') : null;
    if (!table || !tbody) return;
    tbody.innerHTML = '';

    const rra = state.data.rolling_rank_analysis;
    if (!rra || !Object.keys(rra).length) {
      setEmptyNotice('rolling-rank-empty', wrap, true, 'Utilstrekkelig datagrunnlag for denne analysen (krever minst 36 måneders historikk).');
      return;
    }
    setEmptyNotice('rolling-rank-empty', wrap, false);

    const rows = Object.entries(rra)
      .map(([name, vals]) => ({ name, ...vals }))
      .sort((a, b) => (b.top_3_pct ?? -999) - (a.top_3_pct ?? -999));

    const ds = (v) => (v !== null && v !== undefined && isFinite(v)) ? String(v) : '';
    rows.forEach((r, idx) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td data-sort="${U.escapeHtml(r.name)}">${idx === 0 ? '<span class="rank-badge r1">★</span> ' : ''}${U.escapeHtml(r.name)}</td>
        <td data-sort="${ds(r.rank_1_pct)}" class="${idx === 0 ? 'cell-gold' : ''}">${U.fmt.pct(r.rank_1_pct, 1)}</td>
        <td data-sort="${ds(r.top_3_pct)}">${U.fmt.pct(r.top_3_pct, 1)}</td>
        <td data-sort="${ds(r.upper_half_pct)}" class="cell-pos">${U.fmt.pct(r.upper_half_pct, 1)}</td>
        <td data-sort="${ds(r.lower_half_pct)}" class="cell-faint">${U.fmt.pct(r.lower_half_pct, 1)}</td>
        <td data-sort="${ds(r.last_place_pct)}" class="cell-neg">${U.fmt.pct(r.last_place_pct, 1)}</td>
      `;
      tbody.appendChild(tr);
    });

    makeTableSortable('rolling-rank-table');
  }

  /* 05. DECADE TABLE (FIXED: preserves <table> in DOM) */
  function renderDecadeTable(state) {
    const table = document.getElementById('decade-table');
    const wrap = table ? table.closest('.table-wrap') : null;
    if (!table || !wrap) return;

    const decadeData = state.data.decade_analysis;
    if (!decadeData || !Object.keys(decadeData).length) {
      setEmptyNotice('decade-empty', wrap, true, 'Ingen tiårsdata tilgjengelig for dette datasettet.');
      return;
    }
    setEmptyNotice('decade-empty', wrap, false);

    // Dynamically include any decades present in data, defaulting to standard set
    const found = new Set(['1980s', '1990s', '2000s', '2010s', '2020s']);
    Object.values(decadeData).forEach((obj) => {
      if (obj) Object.keys(obj).forEach((d) => found.add(d));
    });
    const allDecades = Array.from(found).sort();
    const labelFor = (d) => d.replace(/s$/, '') + '-tallet';

    const theadRow = table.querySelector('thead tr');
    theadRow.innerHTML = '<th>Strategi</th>' + allDecades.map((d) => `<th>${U.escapeHtml(labelFor(d))}</th>`).join('');
    // Reset sort bindings on newly created headers
    theadRow.querySelectorAll('th').forEach((th) => { delete th.dataset.sortBound; });

    const tbody = table.querySelector('tbody');
    tbody.innerHTML = '';
    Object.entries(decadeData).forEach(([name, decades]) => {
      const tr = document.createElement('tr');
      let cells = `<td data-sort="${U.escapeHtml(name)}">${U.escapeHtml(name)}</td>`;
      allDecades.forEach((d) => {
        const v = decades ? decades[d] : null;
        if (v === null || v === undefined || !isFinite(v)) {
          cells += '<td data-sort="" class="cell-faint">N/A</td>';
        } else {
          cells += `<td data-sort="${v}" class="${U.fmt.signClass(v)}">${U.fmt.pctSigned(v, 1)}</td>`;
        }
      });
      tr.innerHTML = cells;
      tbody.appendChild(tr);
    });

    // Append Benchmark (SPY) decade CAGR row if available
    const benchTicker = (state.data.meta && state.data.meta.benchmark_ticker) || 'SPY';
    const hasBenchRow = Object.keys(decadeData).some((n) => n.toUpperCase().includes(benchTicker.toUpperCase()) || n.toLowerCase().includes('benchmark'));
    if (!hasBenchRow && state.data.benchmark_series && state.data.benchmark_series.length) {
      const tr = document.createElement('tr');
      tr.className = 'bench-row';
      let cells = `<td data-sort="Benchmark (${U.escapeHtml(benchTicker)})"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#A9B4C2;margin-right:8px;"></span>Benchmark (${U.escapeHtml(benchTicker)})</td>`;
      allDecades.forEach((d) => {
        const y0 = parseInt(d, 10);
        if (!isFinite(y0)) { cells += '<td data-sort="" class="cell-faint">N/A</td>'; return; }
        const filt = M.filterSeriesByRange(state.data.benchmark_series, U.parseDateMs(`${y0}-01-01`), U.parseDateMs(`${y0 + 9}-12-31`));
        const dm = M.computeMetricsFromHistory(filt, state.rfRate || 0);
        if (!dm || dm.years < 0.5) {
          cells += '<td data-sort="" class="cell-faint">N/A</td>';
        } else {
          cells += `<td data-sort="${dm.cagr}" class="${U.fmt.signClass(dm.cagr)}">${U.fmt.pctSigned(dm.cagr, 1)}</td>`;
        }
      });
      tr.innerHTML = cells;
      tbody.appendChild(tr);
    }

    makeTableSortable('decade-table');
  }

  /* 06. CORRELATION MATRIX */
  function renderCorrelationMatrix(state) {
    const wrap = document.getElementById('corr-matrix-wrap');
    if (!wrap) return;
    const cm = state.data.correlation_matrix;
    if (!cm || !cm.labels || !cm.labels.length || !cm.matrix) {
      wrap.innerHTML = '<p style="color:var(--bone-faint);">Ingen korrelasjonsdata tilgjengelig.</p>';
      return;
    }

    function corrColor(v) {
      if (v === null || v === undefined || !isFinite(v)) return '#1B1F25';
      if (v >= 0) return U.mixHex('#1B1F25', '#C9A961', Math.min(1, v));
      return U.mixHex('#1B1F25', '#5C8AAE', Math.min(1, Math.abs(v)));
    }
    function textColorFor(v) {
      return Math.abs(v) > 0.45 ? '#07080A' : '#EDE9E0';
    }

    let html = '<table class="corr-table"><thead><tr><th></th>';
    cm.labels.forEach((l) => {
      const short = l.length > 14 ? l.slice(0, 13) + '…' : l;
      html += `<th title="${U.escapeHtml(l)}">${U.escapeHtml(short)}</th>`;
    });
    html += '</tr></thead><tbody>';

    cm.labels.forEach((rowLabel, i) => {
      html += `<tr><td class="lbl">${U.escapeHtml(rowLabel)}</td>`;
      (cm.matrix[i] || []).forEach((v) => {
        const bg = corrColor(v);
        const tc = textColorFor(v ?? 0);
        html += `<td style="background:${bg}; color:${tc};">${isFinite(v) ? v.toFixed(2) : '—'}</td>`;
      });
      html += '</tr>';
    });
    html += '</tbody></table>';
    wrap.innerHTML = html;
  }

  /* 07. ENSEMBLES (click to load straight into Meta-Portfolio Builder!) */
  function renderEnsembles(state, onLoadEnsemble) {
    renderGroup('ensemble-pairs', state.data.ensembles ? state.data.ensembles.pairs : [], onLoadEnsemble);
    renderGroup('ensemble-triples', state.data.ensembles ? state.data.ensembles.triples : [], onLoadEnsemble);
  }

  function renderGroup(containerId, items, onLoadEnsemble) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    if (!items || !items.length) {
      container.innerHTML = '<p style="color:var(--bone-faint); grid-column: 1/-1;">Ingen ensemble-data tilgjengelig.</p>';
      return;
    }

    items.forEach((item, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'ensemble-card';
      card.innerHTML = `
        <div class="ensemble-head-row">
          <div class="ensemble-rank">${String(idx + 1).padStart(2, '0')}</div>
          <span class="ensemble-cta">Åpne i bygger →</span>
        </div>
        <div class="ensemble-members">${item.members.map(U.escapeHtml).join(' + ')}</div>
        <div class="ensemble-stats">
          <div><span class="k">CAGR</span><span class="${U.fmt.signClass(item.cagr)}">${U.fmt.pctSigned(item.cagr)}</span></div>
          <div><span class="k">Max DD</span><span class="cell-neg">${U.fmt.pct(item.max_dd)}</span></div>
          <div><span class="k">Calmar</span><span class="cell-gold">${U.fmt.num(item.calmar)}</span></div>
        </div>
      `;
      if (onLoadEnsemble) {
        card.addEventListener('click', () => onLoadEnsemble(item.members));
      }
      container.appendChild(card);
    });
  }

  return {
    makeTableSortable,
    reapplyTableSort,
    renderSummaryTable,
    renderMonthlyHeatmap,
    renderTopDrawdownsTable,
    renderExposureTable,
    renderTransactionLog,
    renderRollingRank,
    renderDecadeTable,
    renderCorrelationMatrix,
    renderEnsembles
  };
})();
