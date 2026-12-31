'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   QUANTITATIVE METRICS & PORTFOLIO MATH ENGINE
   Fungerer både i nettleseren (via Smartly.Metrics) og kan
   enkelt testes direkte i Node.js for matematisk verifisering.
   ============================================================ */
Smartly.Metrics = (() => {
  const U = (typeof window !== 'undefined' && window.Smartly && window.Smartly.Utils)
    ? window.Smartly.Utils
    : {
        MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        parseDateMs: (s) => {
          if (typeof s === 'number' && isFinite(s)) return s;
          if (!s) return NaN;
          const t = String(s).trim();
          return /^\d{4}-\d{2}-\d{2}$/.test(t) ? Date.parse(t + 'T00:00:00Z') : Date.parse(t);
        },
        toIsoDate: (ms) => new Date(ms).toISOString().slice(0, 10)
      };

  const MS_PER_DAY = 86400000;
  const CASH_TICKERS = new Set(['CASH', 'BIL', 'SHY', 'SGOV', 'TBILL', 'TBIL', 'USFR', 'CLIP', 'SHV', 'VFISX']);

  function toCleanPoints(series) {
    if (!Array.isArray(series)) return [];
    const pts = [];
    for (let i = 0; i < series.length; i++) {
      const p = series[i];
      if (!p) continue;
      const rawDate = p.date !== undefined ? p.date : p.x;
      const rawVal = p.value !== undefined ? p.value : p.y;
      const ms = U.parseDateMs(rawDate);
      const val = Number(rawVal);
      if (!isFinite(ms) || !isFinite(val)) continue;
      pts.push({ x: ms, y: val, date: typeof rawDate === 'string' ? rawDate.slice(0, 10) : U.toIsoDate(ms) });
    }
    pts.sort((a, b) => a.x - b.x);
    return pts;
  }

  function filterSeriesByRange(series, startMs, endMs) {
    const pts = toCleanPoints(series);
    if (!isFinite(startMs) && !isFinite(endMs)) return pts;
    return pts.filter((p) => {
      if (isFinite(startMs) && p.x < startMs) return false;
      if (isFinite(endMs) && p.x > endMs) return false;
      return true;
    });
  }

  function normalizeSeries(series, baseValue = 10000) {
    const pts = toCleanPoints(series);
    if (!pts.length) return [];
    const startVal = pts[0].y;
    if (!startVal || !isFinite(startVal)) return [];
    return pts.map((p) => ({
      x: p.x,
      y: (p.y / startVal) * baseValue,
      date: p.date
    }));
  }

  function detectPeriodsPerYear(series) {
    const pts = toCleanPoints(series);
    if (pts.length < 3) return 12;
    const diffs = [];
    for (let i = 1; i < pts.length; i++) {
      const d = (pts[i].x - pts[i - 1].x) / MS_PER_DAY;
      if (d > 0) diffs.push(d);
    }
    if (!diffs.length) return 12;
    diffs.sort((a, b) => a - b);
    const median = diffs[Math.floor(diffs.length / 2)];
    if (median <= 5) return 252;
    if (median <= 10) return 52;
    if (median <= 45) return 12;
    return Math.max(1, 365.25 / median);
  }

  function sampleStd(arr) {
    if (!arr || arr.length < 2) return 0;
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    const mean = sum / arr.length;
    let sq = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i] - mean;
      sq += d * d;
    }
    return Math.sqrt(sq / (arr.length - 1));
  }

  function computeMonthlyReturnsAndTable(pts) {
    // Group by YYYY-MM keeping the last observation of each month
    const monthEnd = new Map();
    for (let i = 0; i < pts.length; i++) {
      const key = pts[i].date.slice(0, 7);
      monthEnd.set(key, pts[i]);
    }
    const keys = Array.from(monthEnd.keys()).sort();
    const monthlyRets = [];
    const byYear = {};

    for (let i = 1; i < keys.length; i++) {
      const prev = monthEnd.get(keys[i - 1]).y;
      const curr = monthEnd.get(keys[i]).y;
      if (!prev || prev <= 0) continue;
      const r = (curr / prev - 1) * 100;
      monthlyRets.push({ ym: keys[i], ret: r });
      const yr = parseInt(keys[i].slice(0, 4), 10);
      const mIdx = parseInt(keys[i].slice(5, 7), 10) - 1;
      if (!byYear[yr]) byYear[yr] = { year: yr };
      byYear[yr][U.MONTHS[mIdx]] = r;
    }

    const years = Object.keys(byYear).map(Number).sort((a, b) => a - b);
    const monthlyTable = years.map((yr) => {
      const row = { year: yr };
      let prod = 1;
      let count = 0;
      U.MONTHS.forEach((m) => {
        const v = byYear[yr][m];
        if (v !== undefined && isFinite(v)) {
          row[m] = v;
          prod *= (1 + v / 100);
          count++;
        } else {
          row[m] = null;
        }
      });
      row.Total = count > 0 ? (prod - 1) * 100 : null;
      return row;
    });

    return { monthlyRets, monthlyTable };
  }

  function computeMetricsFromHistory(series, rfAnnualPct = 0) {
    const pts = toCleanPoints(series);
    if (pts.length < 2) return null;

    const ppy = detectPeriodsPerYear(pts);
    const rets = [];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i - 1].y > 0) {
        rets.push(pts[i].y / pts[i - 1].y - 1);
      }
    }
    if (!rets.length) return null;

    const years = (pts[pts.length - 1].x - pts[0].x) / (365.25 * MS_PER_DAY);
    const startVal = pts[0].y;
    const endVal = pts[pts.length - 1].y;
    const cagr = (years > 0 && startVal > 0 && endVal > 0)
      ? (Math.pow(endVal / startVal, 1 / years) - 1) * 100
      : 0;

    // Sample standard deviation (n-1) annualized
    const vol = sampleStd(rets) * Math.sqrt(ppy) * 100;

    // Drawdown series & max drawdown
    let peak = pts[0].y;
    let peakMs = pts[0].x;
    let maxDdPct = 0;
    let maxDdDate = pts[0].date;
    let longestDdMs = 0;
    let ddSqSum = 0;
    const drawdownSeries = [];

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.y >= peak) {
        peak = p.y;
        const dur = p.x - peakMs;
        if (dur > longestDdMs) longestDdMs = dur;
        peakMs = p.x;
      } else {
        const dur = p.x - peakMs;
        if (dur > longestDdMs) longestDdMs = dur;
      }
      const ddPct = peak > 0 ? ((p.y / peak) - 1) * 100 : 0;
      ddSqSum += ddPct * ddPct;
      if (ddPct < maxDdPct) {
        maxDdPct = ddPct;
        maxDdDate = p.date;
      }
      drawdownSeries.push({ x: p.x, y: ddPct, date: p.date });
    }

    const longestDdMonths = Math.round(longestDdMs / (30.4375 * MS_PER_DAY));
    const ulcerIndex = Math.sqrt(ddSqSum / pts.length);
    const upi = ulcerIndex > 0 ? (cagr - rfAnnualPct) / ulcerIndex : null;

    // Sharpe: annualized arithmetic excess return / volatility (industry standard)
    // Sortino: Sortino & Price (1994) full-N downside deviation
    const rfPerPeriod = (rfAnnualPct / 100) / ppy;
    const meanRet = rets.reduce((a, b) => a + b, 0) / rets.length;
    const excessMeanAnnual = (meanRet - rfPerPeriod) * ppy * 100;
    const sharpe = vol > 0 ? excessMeanAnnual / vol : null;

    let downSqSum = 0;
    for (let i = 0; i < rets.length; i++) {
      const diff = rets[i] - rfPerPeriod;
      if (diff < 0) downSqSum += diff * diff;
    }
    const downDevAnnual = Math.sqrt(downSqSum / rets.length) * Math.sqrt(ppy) * 100;
    const sortino = downDevAnnual > 0 ? excessMeanAnnual / downDevAnnual : null;

    const calmar = maxDdPct < 0 ? cagr / Math.abs(maxDdPct) : null;

    // Monthly statistics
    const { monthlyRets, monthlyTable } = computeMonthlyReturnsAndTable(pts);
    const posCount = monthlyRets.filter((m) => m.ret > 0).length;
    const positiveMonthsPct = monthlyRets.length > 0 ? (posCount / monthlyRets.length) * 100 : null;
    const bestMonth = monthlyRets.length > 0 ? Math.max(...monthlyRets.map((m) => m.ret)) : null;
    const worstMonth = monthlyRets.length > 0 ? Math.min(...monthlyRets.map((m) => m.ret)) : null;

    return {
      cagr,
      volatility: vol,
      max_drawdown: maxDdPct,
      max_drawdown_date: maxDdDate,
      longest_dd_months: longestDdMonths,
      sharpe,
      sortino,
      calmar,
      ulcer_index: ulcerIndex,
      upi,
      positive_months_pct: positiveMonthsPct,
      best_month: bestMonth,
      worst_month: worstMonth,
      years,
      start_date: pts[0].date,
      end_date: pts[pts.length - 1].date,
      end_value: endVal,
      drawdownSeries,
      monthlyTable,
      points: pts
    };
  }

  function computeTopDrawdowns(series, topN = 5) {
    const pts = toCleanPoints(series);
    if (pts.length < 2) return [];

    const drawdowns = [];
    let peakVal = pts[0].y;
    let peakIdx = 0;
    let inDd = false;
    let troughVal = pts[0].y;
    let troughIdx = 0;

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.y >= peakVal) {
        if (inDd && troughVal < peakVal) {
          drawdowns.push({
            peakDate: pts[peakIdx].date,
            troughDate: pts[troughIdx].date,
            recoveryDate: p.date,
            depthPct: ((troughVal / peakVal) - 1) * 100,
            peakToTroughMonths: Math.max(1, Math.round((pts[troughIdx].x - pts[peakIdx].x) / (30.4375 * MS_PER_DAY))),
            totalMonths: Math.max(1, Math.round((p.x - pts[peakIdx].x) / (30.4375 * MS_PER_DAY))),
            ongoing: false
          });
        }
        peakVal = p.y;
        peakIdx = i;
        inDd = false;
        troughVal = p.y;
        troughIdx = i;
      } else {
        inDd = true;
        if (p.y < troughVal) {
          troughVal = p.y;
          troughIdx = i;
        }
      }
    }

    if (inDd && troughVal < peakVal) {
      const last = pts[pts.length - 1];
      drawdowns.push({
        peakDate: pts[peakIdx].date,
        troughDate: pts[troughIdx].date,
        recoveryDate: null,
        depthPct: ((troughVal / peakVal) - 1) * 100,
        peakToTroughMonths: Math.max(1, Math.round((pts[troughIdx].x - pts[peakIdx].x) / (30.4375 * MS_PER_DAY))),
        totalMonths: Math.max(1, Math.round((last.x - pts[peakIdx].x) / (30.4375 * MS_PER_DAY))),
        ongoing: true
      });
    }

    drawdowns.sort((a, b) => a.depthPct - b.depthPct);
    return drawdowns.slice(0, topN);
  }

  function computeRollingCAGR(series, windowYears = 3) {
    const pts = toCleanPoints(series);
    if (pts.length < 3) return [];
    const targetMs = windowYears * 365.25 * MS_PER_DAY;
    const out = [];
    let j = 0;

    for (let i = 0; i < pts.length; i++) {
      const cutoff = pts[i].x - targetMs;
      if (pts[i].x - pts[0].x < targetMs * 0.95) continue;
      while (j + 1 < i && pts[j + 1].x <= cutoff) j++;
      const actualYears = (pts[i].x - pts[j].x) / (365.25 * MS_PER_DAY);
      if (actualYears <= 0 || pts[j].y <= 0 || pts[i].y <= 0) continue;
      const cagr = (Math.pow(pts[i].y / pts[j].y, 1 / actualYears) - 1) * 100;
      out.push({ x: pts[i].x, y: cagr, date: pts[i].date });
    }
    return out;
  }

  /* Én samlet proxy-oppslagsfunksjon (erstatter duplisert kode i originalen) */
  function resolveProxyChain(asset, date, proxyMap, tickerDataStart) {
    const pm = proxyMap || {};
    const ds = tickerDataStart || {};
    const chain = [];
    const visited = new Set();
    let current = asset;
    let depth = 0;

    while (current && depth < 10 && !visited.has(current)) {
      visited.add(current);
      const start = ds[current] || null;
      const available = start ? (date >= start) : true;
      chain.push({ ticker: current, available, start });
      if (available) break;
      const next = pm[current];
      if (!next || next === current) break;
      current = next;
      depth++;
    }

    const used = chain.find((c) => c.available) || chain[chain.length - 1] || { ticker: asset, available: true, start: null };
    const isProxy = used.ticker !== asset;
    return { asset, usedTicker: used.ticker, isProxy, chain };
  }

  function computeExposureAndProxyStats(weightsHistory, proxyMap, tickerDataStart) {
    if (!Array.isArray(weightsHistory) || !weightsHistory.length) {
      return { assets: [], proxySharePct: 0, cashSharePct: 0, periods: 0, latestDate: null };
    }

    const byDate = {};
    weightsHistory.forEach((r) => {
      if (!r || !r.date || !r.asset) return;
      if (!byDate[r.date]) byDate[r.date] = {};
      byDate[r.date][r.asset] = Number(r.allocation) || 0;
    });

    const dates = Object.keys(byDate).sort();
    const latestDate = dates[dates.length - 1];
    const assetStats = {};
    let totalWeightSum = 0;
    let proxyWeightSum = 0;
    let cashWeightSum = 0;

    dates.forEach((date) => {
      const row = byDate[date];
      let periodTotal = 0;
      Object.entries(row).forEach(([asset, w]) => {
        if (!assetStats[asset]) {
          assetStats[asset] = { asset, sumW: 0, maxW: 0, heldCount: 0, currentW: 0 };
        }
        assetStats[asset].sumW += w;
        if (w > assetStats[asset].maxW) assetStats[asset].maxW = w;
        if (w > 0.001) {
          assetStats[asset].heldCount++;
          const resolved = resolveProxyChain(asset, date, proxyMap, tickerDataStart);
          if (resolved.isProxy) proxyWeightSum += w;
        }
        if (CASH_TICKERS.has(asset.toUpperCase())) cashWeightSum += w;
        totalWeightSum += w;
        periodTotal += w;
      });
      if (periodTotal < 0.995) {
        const unallocated = 1 - periodTotal;
        cashWeightSum += unallocated;
        totalWeightSum += unallocated;
      }
    });

    Object.entries(byDate[latestDate] || {}).forEach(([asset, w]) => {
      if (assetStats[asset]) assetStats[asset].currentW = w;
    });

    const n = dates.length;
    const assets = Object.values(assetStats)
      .map((a) => ({
        asset: a.asset,
        avgWeightPct: (a.sumW / n) * 100,
        pctTimeHeld: (a.heldCount / n) * 100,
        maxWeightPct: a.maxW * 100,
        currentWeightPct: a.currentW * 100
      }))
      .sort((a, b) => b.avgWeightPct - a.avgWeightPct);

    const proxySharePct = totalWeightSum > 0 ? (proxyWeightSum / totalWeightSum) * 100 : 0;
    const cashSharePct = totalWeightSum > 0 ? (cashWeightSum / totalWeightSum) * 100 : 0;

    return { assets, proxySharePct, cashSharePct, periods: n, latestDate };
  }

  function getLatestAllocation(weightsHistory) {
    if (!Array.isArray(weightsHistory) || !weightsHistory.length) return { date: null, weights: {} };
    let latestDate = '';
    weightsHistory.forEach((r) => {
      if (r && r.date && r.date > latestDate) latestDate = r.date;
    });
    const weights = {};
    weightsHistory.forEach((r) => {
      if (r && r.date === latestDate && Number(r.allocation) > 0.0001) {
        weights[r.asset] = (weights[r.asset] || 0) + Number(r.allocation);
      }
    });
    return { date: latestDate, weights };
  }

  function buildRiskFreeSeries(referenceSeries, rfAnnualPct, baseValue = 10000) {
    const pts = toCleanPoints(referenceSeries);
    if (!pts.length) return [];
    const startMs = pts[0].x;
    const rate = (Number(rfAnnualPct) || 0) / 100;
    return pts.map((p) => {
      const yrs = (p.x - startMs) / (365.25 * MS_PER_DAY);
      return {
        x: p.x,
        y: baseValue * Math.pow(1 + rate, Math.max(0, yrs)),
        date: p.date
      };
    });
  }

  function computeBenchmarkRelativeMetrics(stratSeries, benchSeries, rfAnnualPct = 0) {
    const sPts = toCleanPoints(stratSeries);
    const bPts = toCleanPoints(benchSeries);
    if (sPts.length < 2 || bPts.length < 2) return null;

    const bMap = new Map();
    for (let i = 0; i < bPts.length; i++) bMap.set(bPts[i].date, bPts[i]);

    const aligned = [];
    for (let i = 0; i < sPts.length; i++) {
      const bp = bMap.get(sPts[i].date);
      if (bp && sPts[i].y > 0 && bp.y > 0) {
        aligned.push({ x: sPts[i].x, date: sPts[i].date, s: sPts[i].y, b: bp.y });
      }
    }
    if (aligned.length < 2) return null;

    const years = (aligned[aligned.length - 1].x - aligned[0].x) / (365.25 * MS_PER_DAY);
    const ppy = detectPeriodsPerYear(aligned.map((a) => ({ x: a.x, y: a.s, date: a.date })));

    const sCagr = years > 0 ? (Math.pow(aligned[aligned.length - 1].s / aligned[0].s, 1 / years) - 1) * 100 : 0;
    const bCagr = years > 0 ? (Math.pow(aligned[aligned.length - 1].b / aligned[0].b, 1 / years) - 1) * 100 : 0;
    const excessCagr = sCagr - bCagr;

    const sRets = [];
    const bRets = [];
    const diffRets = [];
    let upS = 1, upB = 1, hasUp = false;
    let dnS = 1, dnB = 1, hasDn = false;

    for (let i = 1; i < aligned.length; i++) {
      const rs = aligned[i].s / aligned[i - 1].s - 1;
      const rb = aligned[i].b / aligned[i - 1].b - 1;
      sRets.push(rs);
      bRets.push(rb);
      diffRets.push(rs - rb);
      if (rb > 0) { upS *= (1 + rs); upB *= (1 + rb); hasUp = true; }
      else if (rb < 0) { dnS *= (1 + rs); dnB *= (1 + rb); hasDn = true; }
    }

    const n = sRets.length;
    const meanS = sRets.reduce((a, b) => a + b, 0) / n;
    const meanB = bRets.reduce((a, b) => a + b, 0) / n;
    let cov = 0, varS = 0, varB = 0;
    for (let i = 0; i < n; i++) {
      const ds = sRets[i] - meanS;
      const db = bRets[i] - meanB;
      cov += ds * db;
      varS += ds * ds;
      varB += db * db;
    }

    const beta = varB > 0 ? cov / varB : null;
    const corr = (varS > 0 && varB > 0) ? cov / Math.sqrt(varS * varB) : null;
    const rfPerPeriod = (Number(rfAnnualPct) || 0) / 100 / ppy;
    const alpha = beta !== null
      ? ((meanS - rfPerPeriod) - beta * (meanB - rfPerPeriod)) * ppy * 100
      : null;

    const trackingError = sampleStd(diffRets) * Math.sqrt(ppy) * 100;
    const infoRatio = trackingError > 1e-6 ? excessCagr / trackingError : null;

    const upDen = upB - 1;
    const dnDen = dnB - 1;
    const upCapture = (hasUp && Math.abs(upDen) > 1e-6) ? ((upS - 1) / upDen) * 100 : null;
    const downCapture = (hasDn && Math.abs(dnDen) > 1e-6) ? ((dnS - 1) / dnDen) * 100 : null;

    const s0 = aligned[0].s;
    const b0 = aligned[0].b;
    const relativeStrengthSeries = aligned.map((a) => ({
      x: a.x,
      y: ((a.s / s0) / (a.b / b0)) * 100,
      date: a.date
    }));

    return {
      excessCagr,
      beta,
      alpha,
      corr,
      trackingError,
      infoRatio,
      upCapture,
      downCapture,
      relativeStrengthSeries,
      stratCagr: sCagr,
      benchCagr: bCagr,
      periods: n
    };
  }

  function computeMetaPortfolio(strategiesMap, weightsByKey, startMs, endMs, baseValue = 10000, rfAnnualPct = 0) {
    const entries = Object.entries(weightsByKey || {}).filter(([k, w]) => w > 0 && strategiesMap[k] && strategiesMap[k].history);
    if (!entries.length) return null;

    const totalW = entries.reduce((acc, [, w]) => acc + w, 0);
    if (totalW <= 0) return null;
    const normWeights = entries.map(([k, w]) => ({ key: k, w: w / totalW }));

    // Build date->value lookup per strategy filtered to range
    const maps = normWeights.map(({ key }) => {
      const pts = filterSeriesByRange(strategiesMap[key].history, startMs, endMs);
      const m = new Map();
      pts.forEach((p) => m.set(p.date, p));
      return m;
    });

    // Intersection of dates across all weighted strategies
    let commonDates = Array.from(maps[0].keys());
    for (let i = 1; i < maps.length; i++) {
      commonDates = commonDates.filter((d) => maps[i].has(d));
    }
    commonDates.sort();
    if (commonDates.length < 2) return null;

    const history = [{ date: commonDates[0], value: baseValue }];
    let portfolioVal = baseValue;

    for (let t = 1; t < commonDates.length; t++) {
      const dPrev = commonDates[t - 1];
      const dCurr = commonDates[t];
      let portRet = 0;
      for (let i = 0; i < normWeights.length; i++) {
        const vPrev = maps[i].get(dPrev).y;
        const vCurr = maps[i].get(dCurr).y;
        if (vPrev > 0) {
          portRet += normWeights[i].w * (vCurr / vPrev - 1);
        }
      }
      portfolioVal *= (1 + portRet);
      history.push({ date: dCurr, value: portfolioVal });
    }

    const metrics = computeMetricsFromHistory(history, rfAnnualPct);

    // Aggregate latest ETF allocation
    const aggAlloc = {};
    let latestAllocDate = null;
    normWeights.forEach(({ key, w }) => {
      const la = getLatestAllocation(strategiesMap[key].weights_history);
      if (la.date && (!latestAllocDate || la.date > latestAllocDate)) latestAllocDate = la.date;
      Object.entries(la.weights).forEach(([asset, aw]) => {
        aggAlloc[asset] = (aggAlloc[asset] || 0) + w * aw;
      });
    });

    const allocationList = Object.entries(aggAlloc)
      .filter(([, w]) => w > 0.0005)
      .map(([asset, weight]) => ({ asset, weight }))
      .sort((a, b) => b.weight - a.weight);

    return {
      history,
      metrics,
      weights: Object.fromEntries(normWeights.map((nw) => [nw.key, nw.w])),
      allocationDate: latestAllocDate,
      allocationList
    };
  }

  function optimizeMetaWeights(strategiesMap, selectedKeys, mode, startMs, endMs) {
    const keys = (selectedKeys || []).filter((k) => strategiesMap[k] && strategiesMap[k].history);
    if (!keys.length) return {};
    if (keys.length === 1) return { [keys[0]]: 100 };

    if (mode === 'equal') {
      const base = Math.floor(100 / keys.length);
      const out = {};
      keys.forEach((k, i) => {
        out[k] = i === 0 ? 100 - base * (keys.length - 1) : base;
      });
      return out;
    }

    if (mode === 'inv_vol') {
      const invVols = keys.map((k) => {
        const pts = filterSeriesByRange(strategiesMap[k].history, startMs, endMs);
        const m = computeMetricsFromHistory(pts);
        const vol = m && m.volatility > 0 ? m.volatility : 15;
        return 1 / vol;
      });
      const sum = invVols.reduce((a, b) => a + b, 0);
      const out = {};
      let assigned = 0;
      keys.forEach((k, i) => {
        if (i === keys.length - 1) {
          out[k] = Math.max(0, 100 - assigned);
        } else {
          const v = Math.round((invVols[i] / sum) * 100);
          out[k] = v;
          assigned += v;
        }
      });
      return out;
    }

    // max_calmar: fast deterministic pseudo-random simplex search
    // Build aligned return matrix once for speed
    const maps = keys.map((k) => {
      const pts = filterSeriesByRange(strategiesMap[k].history, startMs, endMs);
      const m = new Map();
      pts.forEach((p) => m.set(p.date, p.y));
      return m;
    });
    let commonDates = Array.from(maps[0].keys());
    for (let i = 1; i < maps.length; i++) {
      commonDates = commonDates.filter((d) => maps[i].has(d));
    }
    commonDates.sort();
    if (commonDates.length < 12) {
      return optimizeMetaWeights(strategiesMap, keys, 'equal', startMs, endMs);
    }

    const retMatrix = [];
    for (let t = 1; t < commonDates.length; t++) {
      const row = new Float64Array(keys.length);
      for (let i = 0; i < keys.length; i++) {
        const v0 = maps[i].get(commonDates[t - 1]);
        const v1 = maps[i].get(commonDates[t]);
        row[i] = v0 > 0 ? (v1 / v0 - 1) : 0;
      }
      retMatrix.push(row);
    }

    const years = Math.max(0.25, (U.parseDateMs(commonDates[commonDates.length - 1]) - U.parseDateMs(commonDates[0])) / (365.25 * MS_PER_DAY));

    function scoreWeights(wArr) {
      let val = 1;
      let peak = 1;
      let maxDd = 0;
      for (let t = 0; t < retMatrix.length; t++) {
        const rRow = retMatrix[t];
        let pr = 0;
        for (let i = 0; i < keys.length; i++) pr += wArr[i] * rRow[i];
        val *= (1 + pr);
        if (val > peak) peak = val;
        const dd = (val / peak) - 1;
        if (dd < maxDd) maxDd = dd;
      }
      if (val <= 0) return -999;
      const cagr = (Math.pow(val, 1 / years) - 1) * 100;
      const ddAbs = Math.abs(maxDd * 100);
      return ddAbs > 0.1 ? cagr / ddAbs : cagr;
    }

    // Seeded LCG for reproducible results
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    let bestW = keys.map(() => 1 / keys.length);
    let bestScore = scoreWeights(bestW);

    // Also evaluate pure single-strategy corners and equal-weight
    for (let i = 0; i < keys.length; i++) {
      const cw = keys.map((_, j) => (j === i ? 1 : 0));
      const sc = scoreWeights(cw);
      if (sc > bestScore) { bestScore = sc; bestW = cw; }
    }

    // 450 random Dirichlet-like candidates
    for (let iter = 0; iter < 450; iter++) {
      const raw = keys.map(() => -Math.log(Math.max(1e-6, rand())));
      const sum = raw.reduce((a, b) => a + b, 0);
      const cand = raw.map((x) => x / sum);
      const sc = scoreWeights(cand);
      if (sc > bestScore) { bestScore = sc; bestW = cand; }
    }

    // Round nicely to integer percentages summing to 100
    const ints = bestW.map((w) => Math.round(w * 100));
    const diff = 100 - ints.reduce((a, b) => a + b, 0);
    if (diff !== 0) {
      let maxIdx = 0;
      for (let i = 1; i < ints.length; i++) {
        if (ints[i] > ints[maxIdx]) maxIdx = i;
      }
      ints[maxIdx] = Math.max(0, ints[maxIdx] + diff);
    }
    const out = {};
    keys.forEach((k, i) => { out[k] = ints[i]; });
    return out;
  }

  return {
    CASH_TICKERS,
    toCleanPoints,
    filterSeriesByRange,
    normalizeSeries,
    detectPeriodsPerYear,
    computeMetricsFromHistory,
    computeTopDrawdowns,
    computeRollingCAGR,
    resolveProxyChain,
    computeExposureAndProxyStats,
    getLatestAllocation,
    computeMetaPortfolio,
    optimizeMetaWeights,
    computeBenchmarkRelativeMetrics,
    buildRiskFreeSeries
  };
})();
