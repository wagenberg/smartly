'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   UTILITIES, PALETTE, FORMATTERS, CSV, CLIPBOARD, TOASTS
   ============================================================ */
Smartly.Utils = (() => {
  const PALETTE = [
    '#C9A961', // gold (primary)
    '#5C8AAE', // safir
    '#8E7BAE', // amethyst
    '#5C9E76', // jade
    '#B0544A', // sienna
    '#A99B6E', // bronze
    '#6E9BAE', // teal-slate
    '#A8728F', // mauve
    '#7D9456', // olive
    '#B3895C', // copper
    '#6B7FA8', // periwinkle
    '#9E6B6B'  // brick
  ];

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_NO = {
    Jan: 'Jan', Feb: 'Feb', Mar: 'Mar', Apr: 'Apr', May: 'Mai', Jun: 'Jun',
    Jul: 'Jul', Aug: 'Aug', Sep: 'Sep', Oct: 'Okt', Nov: 'Nov', Dec: 'Des'
  };

  const ASSET_META = {
    // ETFs
    SPY: { name: 'SPDR S&P 500 ETF Trust', short: 'S&P 500' },
    QQQ: { name: 'Invesco QQQ Trust', short: 'Nasdaq-100' },
    IWM: { name: 'iShares Russell 2000 ETF', short: 'USA Småselskaper' },
    IWD: { name: 'iShares Russell 1000 Value ETF', short: 'USA Verdi' },
    IWN: { name: 'iShares Russell 2000 Value ETF', short: 'USA Små Verdi' },
    IVE: { name: 'iShares S&P 500 Value ETF', short: 'S&P 500 Verdi' },
    MTUM: { name: 'iShares MSCI USA Momentum Factor ETF', short: 'USA Momentum' },
    SCHD: { name: 'Schwab U.S. Dividend Equity ETF', short: 'USA Utbytte' },
    EFA: { name: 'iShares MSCI EAFE ETF', short: 'Utviklede eks. USA' },
    VGK: { name: 'Vanguard FTSE Europe ETF', short: 'Europa' },
    EWJ: { name: 'iShares MSCI Japan ETF', short: 'Japan' },
    SCZ: { name: 'iShares MSCI EAFE Small-Cap ETF', short: 'Intl. Småselskaper' },
    EEM: { name: 'iShares MSCI Emerging Markets ETF', short: 'Fremvoksende' },
    VNQ: { name: 'Vanguard Real Estate ETF', short: 'USA Eiendom' },
    IYR: { name: 'iShares U.S. Real Estate ETF', short: 'USA Eiendom' },
    REM: { name: 'iShares Mortgage Real Estate ETF', short: 'Boliglån-REIT' },
    RWX: { name: 'SPDR Dow Jones Intl. Real Estate ETF', short: 'Intl. Eiendom' },
    XLRE: { name: 'Real Estate Select Sector SPDR Fund', short: 'Eiendom' },
    XLE: { name: 'Energy Select Sector SPDR Fund', short: 'Energi' },
    XLK: { name: 'Technology Select Sector SPDR Fund', short: 'Teknologi' },
    XLU: { name: 'Utilities Select Sector SPDR Fund', short: 'Forsyning' },
    XLP: { name: 'Consumer Staples Select Sector SPDR Fund', short: 'Dagligvarer' },
    XLY: { name: 'Consumer Discretionary Select Sector SPDR Fund', short: 'Syklisk Konsum' },
    XLI: { name: 'Industrial Select Sector SPDR Fund', short: 'Industri' },
    XLF: { name: 'Financial Select Sector SPDR Fund', short: 'Finans' },
    XLB: { name: 'Materials Select Sector SPDR Fund', short: 'Materialer' },
    XLV: { name: 'Health Care Select Sector SPDR Fund', short: 'Helse' },
    AGG: { name: 'iShares Core U.S. Aggregate Bond ETF', short: 'USA Obligasjoner' },
    LQD: { name: 'iShares iBoxx $ IG Corporate Bond ETF', short: 'Selskapsobl. IG' },
    HYG: { name: 'iShares iBoxx $ High Yield Corporate Bond ETF', short: 'Høyrenteobl.' },
    TLT: { name: 'iShares 20+ Year Treasury Bond ETF', short: 'USA Stat 20+ år' },
    IEF: { name: 'iShares 7-10 Year Treasury Bond ETF', short: 'USA Stat 7–10 år' },
    TIP: { name: 'iShares TIPS Bond ETF', short: 'Inflasjonsobl. TIPS' },
    BWX: { name: 'SPDR Bloomberg Intl. Treasury Bond ETF', short: 'Intl. Statsobl.' },
    SHV: { name: 'iShares Short Treasury Bond ETF', short: 'Korte Statsobl. / Cash' },
    SHY: { name: 'iShares 1-3 Year Treasury Bond ETF', short: 'USA Stat 1–3 år' },
    BIL: { name: 'SPDR Bloomberg 1-3 Month T-Bill ETF', short: 'T-Bills 1–3 mnd' },
    SGOV: { name: 'iShares 0-3 Month Treasury Bond ETF', short: 'T-Bills 0–3 mnd' },
    GLD: { name: 'SPDR Gold Shares', short: 'Gull' },
    DBC: { name: 'Invesco DB Commodity Index Fund', short: 'Råvarer' },
    PDBC: { name: 'Invesco Optimum Yield Diversified Commodity ETF', short: 'Råvarer' },
    // Proxies & mutual funds
    VFINX: { name: 'Vanguard 500 Index Fund', short: 'S&P 500 (Proxy)' },
    FOCPX: { name: 'Fidelity OTC Portfolio', short: 'Vekst/Tek (Proxy)' },
    NAESX: { name: 'Vanguard Small-Cap Index Fund', short: 'Småselskaper (Proxy)' },
    VIVAX: { name: 'Vanguard Value Index Fund', short: 'Verdi (Proxy)' },
    PRITX: { name: 'T. Rowe Price Intl. Stock Fund', short: 'Intl. Aksjer (Proxy)' },
    PRMSX: { name: 'T. Rowe Price Emerging Markets Fund', short: 'Fremvoksende (Proxy)' },
    VBMFX: { name: 'Vanguard Total Bond Market Fund', short: 'Obligasjoner (Proxy)' },
    VWESX: { name: 'Vanguard Long-Term Investment-Grade Fund', short: 'Selskapsobl. (Proxy)' },
    VWEHX: { name: 'Vanguard High-Yield Corporate Fund', short: 'Høyrente (Proxy)' },
    VUSTX: { name: 'Vanguard Long-Term Treasury Fund', short: 'Stat 20+ år (Proxy)' },
    VFITX: { name: 'Vanguard Intermediate-Term Treasury Fund', short: 'Stat 7–10 år (Proxy)' },
    VFISX: { name: 'Vanguard Short-Term Treasury Fund', short: 'Korte Stat (Proxy)' },
    VIPSX: { name: 'Vanguard Inflation-Protected Securities Fund', short: 'TIPS (Proxy)' },
    VGSIX: { name: 'Vanguard Real Estate Index Fund', short: 'Eiendom (Proxy)' },
    CSRSX: { name: 'Cohen & Steers Realty Shares', short: 'Eiendom (Proxy)' },
    FKRCX: { name: 'Franklin Gold & Precious Metals Fund', short: 'Gull (Proxy)' },
    PRNEX: { name: 'T. Rowe Price New Era Fund', short: 'Råvarer (Proxy)' },
    VGENX: { name: 'Vanguard Energy Fund', short: 'Energi (Proxy)' },
    FKUTX: { name: 'Franklin Utilities Fund', short: 'Forsyning (Proxy)' },
    VGHCX: { name: 'Vanguard Health Care Fund', short: 'Helse (Proxy)' },
    BEPEX: { name: 'BrandywineGLOBAL Intl. Bond Fund', short: 'Intl. Obl. (Proxy)' },
    VEIEX: { name: 'Vanguard Emerging Markets Stock Index', short: 'Fremvoksende (Proxy)' },
    GOLDX: { name: 'Gold Proxy', short: 'Gull (Proxy)' },
    PCRAX: { name: 'PIMCO CommodityRealReturn Fund', short: 'Råvarer (Proxy)' },
    NDX: { name: 'Nasdaq-100 Index', short: 'Nasdaq-100 (Indeks)' },
    CASH: { name: 'Kontanter', short: 'Kontanter' }
  };

  function getAssetName(ticker, extraMap) {
    if (!ticker) return '';
    const key = String(ticker).toUpperCase();
    if (extraMap && (extraMap[ticker] || extraMap[key])) {
      return String(extraMap[ticker] || extraMap[key]);
    }
    return ASSET_META[key] ? ASSET_META[key].name : '';
  }

  function getAssetShort(ticker, extraMap) {
    if (!ticker) return '';
    const key = String(ticker).toUpperCase();
    if (ASSET_META[key] && ASSET_META[key].short) return ASSET_META[key].short;
    return getAssetName(ticker, extraMap);
  }

  function formatAssetLabel(ticker, extraMap) {
    if (!ticker) return '—';
    const full = getAssetName(ticker, extraMap);
    return full ? `${ticker} — ${full}` : String(ticker);
  }

  function assetBadgeHtml(ticker, extraMap, opts = {}) {
    if (!ticker) return '—';
    const full = getAssetName(ticker, extraMap);
    const short = getAssetShort(ticker, extraMap);
    const sub = opts.compact ? (short || full) : full;
    const titleAttr = full ? `${ticker} — ${full}` : String(ticker);
    const cls = opts.compact ? 'asset-cell compact' : 'asset-cell';
    const tickCls = opts.gold ? 'asset-ticker gold' : (opts.muted ? 'asset-ticker muted' : 'asset-ticker');
    return `<div class="${cls}" title="${escapeHtml(titleAttr)}">
      <span class="${tickCls}">${escapeHtml(ticker)}</span>
      ${sub ? `<span class="asset-fullname">${escapeHtml(sub)}</span>` : ''}
    </div>`;
  }

  function colorForIndex(i) {
    return PALETTE[Math.abs(i) % PALETTE.length];
  }

  function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== 'string' || !hex.startsWith('#')) return `rgba(201,169,97,${alpha})`;
    const clean = hex.length === 4
      ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
      : hex;
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function mixHex(hex1, hex2, t) {
    const k = Math.max(0, Math.min(1, t));
    const c1 = [parseInt(hex1.slice(1, 3), 16), parseInt(hex1.slice(3, 5), 16), parseInt(hex1.slice(5, 7), 16)];
    const c2 = [parseInt(hex2.slice(1, 3), 16), parseInt(hex2.slice(3, 5), 16), parseInt(hex2.slice(5, 7), 16)];
    const mixed = c1.map((c, i) => Math.round(c + (c2[i] - c) * k));
    return `rgb(${mixed[0]},${mixed[1]},${mixed[2]})`;
  }

  function parseDateMs(input) {
    if (typeof input === 'number' && isFinite(input)) return input;
    if (!input || typeof input !== 'string') return NaN;
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return Date.parse(trimmed + 'T00:00:00Z');
    }
    return Date.parse(trimmed);
  }

  function toIsoDate(ms) {
    if (!isFinite(ms)) return '';
    return new Date(ms).toISOString().slice(0, 10);
  }

  const fmt = {
    pct: (v, dp = 2) => (v === null || v === undefined || !isFinite(v)) ? '—' : `${v.toFixed(dp)}%`,
    pctSigned: (v, dp = 2) => {
      if (v === null || v === undefined || !isFinite(v)) return '—';
      const s = v > 0 ? '+' : '';
      return `${s}${v.toFixed(dp)}%`;
    },
    num: (v, dp = 2) => (v === null || v === undefined || !isFinite(v)) ? '—' : v.toFixed(dp),
    int: (v) => (v === null || v === undefined || !isFinite(v)) ? '—' : Math.round(v).toString(),
    money: (v) => (v === null || v === undefined || !isFinite(v)) ? '—' : Math.round(v).toLocaleString('nb-NO'),
    currency: (v, sym = 'NOK') => {
      if (v === null || v === undefined || !isFinite(v)) return '—';
      const rounded = Math.round(v).toLocaleString('nb-NO');
      return sym === 'USD' ? `$${rounded}` : `${rounded} kr`;
    },
    axisMoney: (v) => {
      if (!isFinite(v)) return '';
      const abs = Math.abs(v);
      const sign = v < 0 ? '-' : '';
      if (abs >= 1e9) {
        const n = abs / 1e9;
        return sign + (n % 1 === 0 ? n.toFixed(0) : n.toFixed(1)) + 'B';
      }
      if (abs >= 1e6) {
        const n = abs / 1e6;
        return sign + (n >= 10 || n % 1 === 0 ? n.toFixed(0) : n.toFixed(1)) + 'M';
      }
      if (abs >= 1e3) {
        const n = abs / 1e3;
        return sign + (n >= 10 || n % 1 === 0 ? n.toFixed(0) : n.toFixed(1)) + 'k';
      }
      return sign + Math.round(abs).toString();
    },
    date: (s) => {
      if (s === null || s === undefined || s === '') return '—';
      const ms = parseDateMs(s);
      if (!isFinite(ms)) return String(s);
      return new Date(ms).toLocaleDateString('nb-NO', { year: 'numeric', month: 'short', timeZone: 'UTC' });
    },
    dateFull: (s) => {
      if (s === null || s === undefined || s === '') return '—';
      const ms = parseDateMs(s);
      if (!isFinite(ms)) return String(s);
      return new Date(ms).toISOString().slice(0, 10);
    },
    signClass: (v) => (v === null || v === undefined || !isFinite(v)) ? '' : (v >= 0 ? 'cell-pos' : 'cell-neg')
  };

  function downloadCSV(filename, headers, rows) {
    const csvEscape = (cell) => {
      const s = cell === null || cell === undefined ? '' : String(cell);
      if (/[";\n\r,]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    const lines = [headers.map(csvEscape).join(';')];
    rows.forEach((r) => lines.push(r.map(csvEscape).join(';')));
    // UTF-8 BOM for proper æøå display in Norwegian Excel
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      // Fallback below (e.g. file:// protocol)
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function showToast(msg, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  return {
    PALETTE,
    MONTHS,
    MONTHS_NO,
    ASSET_META,
    getAssetName,
    getAssetShort,
    formatAssetLabel,
    assetBadgeHtml,
    colorForIndex,
    escapeHtml,
    hexToRgba,
    mixHex,
    parseDateMs,
    toIsoDate,
    fmt,
    downloadCSV,
    copyToClipboard,
    showToast
  };
})();
