'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   DEMO DATA GENERATOR (100% deterministisk, realistisk TAA)
   Lar deg teste hele dashbordet inkl. Meta-Portefølje Bygger,
   proxy-kjeder, kriseperioder, korrelasjon og ensembler
   uten å måtte laste opp JSON først.
   ============================================================ */
Smartly.DemoData = (() => {
  const M = Smartly.Metrics;
  const U = Smartly.Utils;

  function generate() {
    // Seeded PRNG
    let seed = 20261231;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const randn = () => {
      const u1 = Math.max(1e-7, rand());
      const u2 = rand();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };

    // Monthly dates from 1995-01-31 to 2026-11-30
    const dates = [];
    for (let y = 1995; y <= 2026; y++) {
      const maxM = y === 2026 ? 11 : 12;
      for (let m = 1; m <= maxM; m++) {
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        dates.push(`${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
      }
    }

    // Regime-aware synthetic market benchmark (SPY-like)
    const benchRets = [];
    const benchHistory = [];
    let bVal = 10000;
    dates.forEach((d, i) => {
      const yr = Number(d.slice(0, 4));
      const mo = Number(d.slice(5, 7));
      let mu = 0.0082;
      let sigma = 0.038;
      if (yr === 2000 && mo >= 4) { mu = -0.015; sigma = 0.05; }
      else if (yr === 2001) { mu = -0.010; sigma = 0.052; }
      else if (yr === 2002 && mo <= 10) { mu = -0.022; sigma = 0.058; }
      else if (yr === 2008) { mu = -0.036; sigma = 0.068; }
      else if (yr === 2009 && mo <= 2) { mu = -0.055; sigma = 0.07; }
      else if (yr === 2009 && mo >= 3) { mu = 0.042; sigma = 0.048; }
      else if (yr === 2020 && (mo === 2 || mo === 3)) { mu = -0.095; sigma = 0.085; }
      else if (yr === 2020 && mo >= 4) { mu = 0.038; sigma = 0.042; }
      else if (yr === 2022 && mo <= 10) { mu = -0.019; sigma = 0.054; }

      const r = i === 0 ? 0 : Math.max(-0.22, Math.min(0.18, mu + sigma * randn()));
      benchRets.push(r);
      if (i > 0) bVal *= (1 + r);
      benchHistory.push({ date: d, value: Math.round(bVal * 100) / 100 });
    });

    const benchMetrics = M.computeMetricsFromHistory(benchHistory);

    const defs = [
      {
        key: 'gdm',
        full_name: 'Global Dual Momentum',
        turnover: 78.4,
        rebalsPerYear: 2.6,
        alpha: 0.0022,
        betaUp: 0.92,
        betaDown: 0.25,
        noise: 0.014,
        assets: ['SPY', 'EFA', 'AGG', 'BIL']
      },
      {
        key: 'vaa',
        full_name: 'Vigilant Asset Allocation',
        turnover: 164.0,
        rebalsPerYear: 5.8,
        alpha: 0.0031,
        betaUp: 0.88,
        betaDown: 0.10,
        noise: 0.012,
        assets: ['SPY', 'EFA', 'EEM', 'AGG', 'IEF', 'SHY']
      },
      {
        key: 'paa',
        full_name: 'Protective Asset Allocation',
        turnover: 112.5,
        rebalsPerYear: 4.1,
        alpha: 0.0020,
        betaUp: 0.72,
        betaDown: 0.08,
        noise: 0.010,
        assets: ['SPY', 'QQQ', 'IWM', 'VGK', 'GLD', 'IEF', 'SHY']
      },
      {
        key: 'aaa',
        full_name: 'Adaptive Asset Allocation',
        turnover: 142.0,
        rebalsPerYear: 6.2,
        alpha: 0.0025,
        betaUp: 0.78,
        betaDown: 0.16,
        noise: 0.013,
        assets: ['SPY', 'EFA', 'EEM', 'VNQ', 'TLT', 'IEF', 'GLD', 'DBC']
      },
      {
        key: 'bal6040',
        full_name: 'Klassisk 60/40',
        turnover: 12.0,
        rebalsPerYear: 1.0,
        alpha: 0.0005,
        betaUp: 0.62,
        betaDown: 0.56,
        noise: 0.007,
        assets: ['SPY', 'AGG']
      }
    ];

    const proxyMap = {
      EEM: 'VEIEX',
      VEIEX: 'EFA',
      EFA: 'VFINX',
      AGG: 'VBMFX',
      IEF: 'VFITX',
      TLT: 'VUSTX',
      SHY: 'VFISX',
      BIL: 'VFISX',
      GLD: 'GOLDX',
      DBC: 'PCRAX',
      VNQ: 'VGSIX',
      QQQ: 'NDX'
    };

    const tickerDataStart = {
      SPY: '1993-01-29',
      QQQ: '1999-03-10',
      IWM: '2000-05-26',
      EFA: '2001-08-27',
      EEM: '2003-04-14',
      AGG: '2003-09-29',
      IEF: '2002-07-30',
      TLT: '2002-07-30',
      SHY: '2002-07-30',
      BIL: '2007-05-30',
      GLD: '2004-11-18',
      VNQ: '2004-09-29',
      DBC: '2006-02-06',
      VGK: '2005-03-10',
      VEIEX: '1994-05-04',
      VBMFX: '1986-12-11',
      VFITX: '1991-12-31',
      VUSTX: '1986-05-19',
      VFISX: '1991-12-31',
      VGSIX: '1996-05-13',
      VFINX: '1980-01-02',
      GOLDX: '1980-01-02',
      PCRAX: '1994-01-01',
      NDX: '1985-10-01'
    };

    const strategies = {};
    const summary_table = {};
    const stratMonthlyRets = {};

    defs.forEach((def) => {
      let val = 10000;
      const history = [];
      const rets = [];
      const weights_history = [];

      let currentWeights = {};
      if (def.key === 'bal6040') {
        currentWeights = { SPY: 0.6, AGG: 0.4 };
      } else {
        currentWeights = { [def.assets[0]]: 0.5, [def.assets[1]]: 0.5 };
      }

      dates.forEach((d, i) => {
        const br = benchRets[i];
        const yr = Number(d.slice(0, 4));
        const inCrisis = (yr === 2001 || yr === 2002 || yr === 2008 || (yr === 2020 && d.slice(5, 7) <= '03') || yr === 2022);

        let r = 0;
        if (i > 0) {
          const beta = br >= 0 ? def.betaUp : def.betaDown;
          r = def.alpha + beta * br + def.noise * randn();
          // Extra realistic rate-shock dip in 2022 for bond-heavy TAA
          if (yr === 2022 && def.key === 'vaa') r -= 0.004;
          if (yr === 2022 && def.key === 'bal6040') r -= 0.008;
          r = Math.max(-0.16, Math.min(0.14, r));
          val *= (1 + r);
        }
        rets.push(r);
        history.push({ date: d, value: Math.round(val * 100) / 100 });

        // Generate realistic periodic rebalances (every quarter for demo compactness, plus last date)
        const mo = Number(d.slice(5, 7));
        if (i === 0 || mo % 3 === 0 || i === dates.length - 1) {
          if (def.key === 'bal6040') {
            currentWeights = { SPY: 0.6, AGG: 0.4 };
          } else if (inCrisis && def.key !== 'gdm') {
            const safe = def.assets.filter((a) => ['IEF', 'SHY', 'BIL', 'AGG', 'GLD', 'TLT'].includes(a));
            const pick1 = safe[i % safe.length] || def.assets[def.assets.length - 1];
            const pick2 = safe[(i + 1) % safe.length] || pick1;
            currentWeights = pick1 === pick2 ? { [pick1]: 1.0 } : { [pick1]: 0.6, [pick2]: 0.4 };
          } else if (inCrisis && def.key === 'gdm') {
            currentWeights = { AGG: 1.0 };
          } else {
            const eq = def.assets.filter((a) => !['IEF', 'SHY', 'BIL', 'AGG', 'TLT'].includes(a));
            const safe = def.assets.filter((a) => ['IEF', 'SHY', 'BIL', 'AGG', 'TLT'].includes(a));
            const picks = [];
            const k = Math.min(def.key === 'aaa' ? 4 : 3, eq.length);
            for (let p = 0; p < k; p++) {
              const idx = (Math.floor(i / 6) + p + def.key.length) % eq.length;
              if (!picks.includes(eq[idx])) picks.push(eq[idx]);
            }
            const wObj = {};
            if (def.key === 'gdm') {
              wObj[picks[0] || 'SPY'] = 1.0;
            } else {
              const eqShare = 0.75;
              picks.forEach((a) => { wObj[a] = Math.round((eqShare / picks.length) * 100) / 100; });
              const used = Object.values(wObj).reduce((a, b) => a + b, 0);
              const safePick = safe[0] || 'IEF';
              wObj[safePick] = Math.round((1 - used) * 100) / 100;
            }
            currentWeights = wObj;
          }

          Object.entries(currentWeights).forEach(([asset, alloc]) => {
            if (alloc > 0.001) {
              weights_history.push({ date: d, asset, allocation: alloc });
            }
          });
        }
      });

      const m = M.computeMetricsFromHistory(history);
      const yrReturn = (yr) => {
        const row = m.monthlyTable.find((r) => r.year === yr);
        return row ? row.Total : null;
      };

      const stats = {
        'Årlig avkastning': m.cagr,
        'Årlig volatilitet': m.volatility,
        'Sharpe Ratio': m.sharpe,
        'Sortino Ratio': m.sortino,
        'Calmar Ratio': m.calmar,
        'Max Drawdown': m.max_drawdown,
        'Max Drawdown Dato': m.max_drawdown_date,
        'Lengste Drawdown (mnd)': m.longest_dd_months,
        'Ulcer Performance Index': m.upi,
        'Andel positive måneder': m.positive_months_pct,
        'Beste måned': m.best_month,
        'Verste måned': m.worst_month,
        'Snitt rebalanseringer/år': def.rebalsPerYear,
        'Årlig omsetning': def.turnover,
        'Avkastning 2000': yrReturn(2000),
        'Avkastning 2008': yrReturn(2008),
        'Avkastning 2022': yrReturn(2022)
      };

      strategies[def.key] = {
        full_name: def.full_name,
        history,
        drawdown: m.drawdownSeries.map((p) => ({ date: p.date, value: p.y / 100 })),
        monthly_table: m.monthlyTable,
        weights_history,
        stats,
        benchmark_stats: {
          'Årlig avkastning': benchMetrics.cagr,
          'Årlig volatilitet': benchMetrics.volatility,
          'Max Drawdown': benchMetrics.max_drawdown,
          'Lengste Drawdown (mnd)': benchMetrics.longest_dd_months
        }
      };

      summary_table[def.key] = {
        full_name: def.full_name,
        cagr: m.cagr,
        volatility: m.volatility,
        max_drawdown: m.max_drawdown,
        sharpe: m.sharpe,
        sortino: m.sortino,
        calmar: m.calmar,
        annual_turnover: def.turnover
      };

      stratMonthlyRets[def.key] = rets.slice(1);
    });

    // Rolling 3-year rank analysis
    const keys = defs.map((d) => d.key);
    const rankCounts = {};
    keys.forEach((k) => {
      rankCounts[strategies[k].full_name] = { r1: 0, top3: 0, upper: 0, lower: 0, last: 0, total: 0 };
    });
    const win = 36;
    for (let i = win; i < dates.length; i++) {
      const scored = keys.map((k) => {
        const h = strategies[k].history;
        return { name: strategies[k].full_name, ret: h[i].value / h[i - win].value - 1 };
      }).sort((a, b) => b.ret - a.ret);
      scored.forEach((s, idx) => {
        const c = rankCounts[s.name];
        c.total++;
        if (idx === 0) c.r1++;
        if (idx < 3) c.top3++;
        if (idx < Math.ceil(scored.length / 2)) c.upper++;
        else c.lower++;
        if (idx === scored.length - 1) c.last++;
      });
    }
    const rolling_rank_analysis = {};
    Object.entries(rankCounts).forEach(([name, c]) => {
      rolling_rank_analysis[name] = {
        rank_1_pct: (c.r1 / c.total) * 100,
        top_3_pct: (c.top3 / c.total) * 100,
        upper_half_pct: (c.upper / c.total) * 100,
        lower_half_pct: (c.lower / c.total) * 100,
        last_place_pct: (c.last / c.total) * 100
      };
    });

    // Decade analysis
    const decade_analysis = {};
    const decadeRanges = { '1990s': [1995, 1999], '2000s': [2000, 2009], '2010s': [2010, 2019], '2020s': [2020, 2026] };
    keys.forEach((k) => {
      const s = strategies[k];
      const out = { '1980s': null };
      Object.entries(decadeRanges).forEach(([lbl, [y0, y1]]) => {
        const filt = M.filterSeriesByRange(s.history, U.parseDateMs(`${y0}-01-01`), U.parseDateMs(`${y1}-12-31`));
        const dm = M.computeMetricsFromHistory(filt);
        out[lbl] = dm ? dm.cagr : null;
      });
      decade_analysis[s.full_name] = out;
    });

    // Correlation matrix
    function corr(a, b) {
      const n = Math.min(a.length, b.length);
      if (n < 2) return 0;
      let ma = 0, mb = 0;
      for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
      ma /= n; mb /= n;
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < n; i++) {
        const xa = a[i] - ma;
        const xb = b[i] - mb;
        num += xa * xb;
        da += xa * xa;
        db += xb * xb;
      }
      return (da > 0 && db > 0) ? num / Math.sqrt(da * db) : 0;
    }
    const labels = keys.map((k) => strategies[k].full_name);
    const matrix = keys.map((ka) => keys.map((kb) => Math.round(corr(stratMonthlyRets[ka], stratMonthlyRets[kb]) * 1000) / 1000));

    // Ensembles (pairs & triples)
    const pairs = [];
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const res = M.computeMetaPortfolio(strategies, { [keys[i]]: 50, [keys[j]]: 50 }, NaN, NaN);
        if (res && res.metrics) {
          pairs.push({
            members: [strategies[keys[i]].full_name, strategies[keys[j]].full_name],
            cagr: res.metrics.cagr,
            max_dd: res.metrics.max_drawdown,
            calmar: res.metrics.calmar
          });
        }
      }
    }
    pairs.sort((a, b) => (b.calmar ?? -999) - (a.calmar ?? -999));

    const triples = [];
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        for (let k = j + 1; k < keys.length; k++) {
          const res = M.computeMetaPortfolio(strategies, { [keys[i]]: 1, [keys[j]]: 1, [keys[k]]: 1 }, NaN, NaN);
          if (res && res.metrics) {
            triples.push({
              members: [strategies[keys[i]].full_name, strategies[keys[j]].full_name, strategies[keys[k]].full_name],
              cagr: res.metrics.cagr,
              max_dd: res.metrics.max_drawdown,
              calmar: res.metrics.calmar
            });
          }
        }
      }
    }
    triples.sort((a, b) => (b.calmar ?? -999) - (a.calmar ?? -999));

    return {
      meta: {
        generated_at: 'Eksempeldata (syntetisk TAA 1995–2026)',
        transaction_cost_pct: 0.10,
        benchmark_ticker: 'SPY',
        strategies: keys
      },
      benchmark_series: benchHistory,
      proxy_map: proxyMap,
      ticker_data_start: tickerDataStart,
      strategies,
      summary_table,
      rolling_rank_analysis,
      decade_analysis,
      correlation_matrix: { labels, matrix },
      ensembles: {
        pairs: pairs.slice(0, 6),
        triples: triples.slice(0, 6)
      }
    };
  }

  return { generate };
})();
