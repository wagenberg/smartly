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
