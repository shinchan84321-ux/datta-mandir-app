/* Core logic: storage, money, dates, filters, analytics, XLSX writer, PDF writer.
   Pure JS, no dependencies. Works in the Android WebView and in Node (for tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Constants                                                           */
  /* ------------------------------------------------------------------ */
  var APP_ID = 'datta-mandir-donations';
  var STORE_KEY = 'dm_store_v1';
  var TYPES = ['donation', 'food', 'abhishek', 'other'];
  var MODES = ['cash', 'upi'];
  var MAX_AMOUNT = 9999999999.99;

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */
  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Convert Devanagari / Kannada digits to ASCII so amounts are always English digits */
  function toAsciiDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[०-९]/g, function (c) { return String(c.charCodeAt(0) - 0x0966); })
      .replace(/[೦-೯]/g, function (c) { return String(c.charCodeAt(0) - 0x0CE6); });
  }

  /* Donor mobile numbers: English digits, optional leading + */
  function normalizeMobile(s) {
    var t = toAsciiDigits(s).trim();
    var plus = t.charAt(0) === '+';
    t = t.replace(/\D/g, '');
    return t ? (plus ? '+' : '') + t.slice(0, 15) : '';
  }
  function isValidMobile(s) { return /^\+?\d{10,15}$/.test(String(s || '')); }
  /* Number for WhatsApp: digits with country code (91 is added for 10-digit Indian numbers) */
  function waNumber(s) {
    var m = normalizeMobile(s), digits = m.replace(/\D/g, '');
    if (m.charAt(0) === '+') return digits;
    if (digits.length === 10) return '91' + digits;
    if (digits.length === 11 && digits.charAt(0) === '0') return '91' + digits.slice(1);
    return digits;
  }

  /* Returns a number (max 2 decimals) or NaN */
  function parseAmount(s) {
    var t = toAsciiDigits(s).replace(/,/g, '').replace(/[^\d.]/g, '').trim();
    if (!t || t === '.') return NaN;
    var parts = t.split('.');
    if (parts.length > 2) return NaN;
    var n = Number(parts[0] + (parts[1] ? '.' + parts[1].slice(0, 2) : ''));
    if (!isFinite(n)) return NaN;
    return Math.round(n * 100) / 100;
  }

  function toPaise(a) { return Math.round(Number(a) * 100); }

  var inr = null;
  function fmtAmount(n) {
    n = Number(n) || 0;
    if (!inr) {
      try { inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
      catch (e) { inr = { format: function (x) { return String(x); } }; }
    }
    var whole = Math.round(n * 100) % 100 === 0;
    if (whole) return inr.format(Math.round(n));
    return inr.format(n).replace(/(\.\d)$/, '$10');
  }
  function fmtINR(n) { return '₹' + fmtAmount(n); }

  /* ------------------------------------------------------------------ */
  /* Amount in words (Indian numbering, English)                         */
  /* ------------------------------------------------------------------ */
  var ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  var TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function below100(n) {
    if (n < 20) return ONES[n];
    return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  }
  function below1000(n) {
    var h = Math.floor(n / 100), r = n % 100, out = [];
    if (h) out.push(ONES[h] + ' Hundred');
    if (r) out.push(below100(r));
    return out.join(' ');
  }
  function intToWords(n) {
    if (n === 0) return 'Zero';
    var parts = [];
    var crore = Math.floor(n / 10000000); n %= 10000000;
    var lakh = Math.floor(n / 100000); n %= 100000;
    var thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(intToWords(crore) + ' Crore');
    if (lakh) parts.push(below100(lakh) + ' Lakh');
    if (thousand) parts.push(below100(thousand) + ' Thousand');
    if (n) parts.push(below1000(n));
    return parts.join(' ');
  }
  function amountToWords(amount) {
    var paise = toPaise(amount);
    if (!isFinite(paise) || paise <= 0) return '';
    var rupees = Math.floor(paise / 100), ps = paise % 100;
    var out = '';
    if (rupees > 0) out = 'Rupees ' + intToWords(rupees);
    if (ps > 0) out += (out ? ' and ' : '') + intToWords(ps) + ' Paise';
    return out + ' Only';
  }

  /* ------------------------------------------------------------------ */
  /* Dates (all local time; dates are stored as 'YYYY-MM-DD')            */
  /* ------------------------------------------------------------------ */
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function isValidYMD(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    var p = s.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }
  function fmtDate(s) { // dd/mm/yyyy
    if (!isValidYMD(s)) return s || '';
    var p = s.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }
  function dateToSerial(s) {
    var p = s.split('-').map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000) + 25569;
  }
  function presetRange(preset, now) {
    now = now || new Date();
    var t = ymd(now);
    if (preset === 'today') return { from: t, to: t };
    if (preset === 'month') return { from: now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-01', to: t };
    if (preset === 'year') return { from: now.getFullYear() + '-01-01', to: t };
    return { from: '', to: '' };
  }

  /* ------------------------------------------------------------------ */
  /* Store                                                               */
  /* ------------------------------------------------------------------ */
  function defaultSettings() {
    return {
      templeName: { en: 'Datta Mandir', mr: 'दत्त मंदिर', kn: 'ದತ್ತ ಮಂದಿರ' },
      place: { en: 'Ugar Khurd', mr: 'उगार खुर्द', kn: 'ಉಗಾರ ಖುರ್ದ' },
      prefix: '', phone: '', contact: '', operator: ''
    };
  }
  function defaultStore() {
    return {
      app: APP_ID, version: 1, donations: [],
      settings: defaultSettings(),
      meta: { counters: {}, lastBackup: null }
    };
  }

  function normalizeStore(s) {
    var d = defaultStore();
    if (!s || typeof s !== 'object') return d;
    d.donations = Array.isArray(s.donations) ? s.donations : [];
    var st = s.settings || {};
    ['templeName', 'place'].forEach(function (k) {
      ['en', 'mr', 'kn'].forEach(function (l) {
        if (st[k] && typeof st[k][l] === 'string' && st[k][l].trim()) d.settings[k][l] = st[k][l].trim();
      });
    });
    if (typeof st.prefix === 'string') d.settings.prefix = st.prefix.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
    if (typeof st.phone === 'string') d.settings.phone = toAsciiDigits(st.phone).replace(/[^0-9+ \-]/g, '').slice(0, 20);
    if (typeof st.contact === 'string') d.settings.contact = st.contact.trim().slice(0, 60);
    if (typeof st.operator === 'string') d.settings.operator = st.operator.trim().slice(0, 60);
    if (s.meta && typeof s.meta === 'object') {
      if (s.meta.counters && typeof s.meta.counters === 'object') d.meta.counters = s.meta.counters;
      if (s.meta.lastBackup) d.meta.lastBackup = s.meta.lastBackup;
    }
    return d;
  }

  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) return normalizeStore(JSON.parse(raw));
    } catch (e) { /* fall through */ }
    return defaultStore();
  }
  function saveStore(store) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); return true; }
    catch (e) { return false; }
  }

  function fmtReceiptNo(prefix, no) {
    return (prefix ? prefix + '-' : '') + pad(no, 4);
  }

  function nextReceiptNumber(store) {
    var prefix = store.settings.prefix || '';
    var max = 0;
    store.donations.forEach(function (d) {
      if ((d.prefix || '') === prefix && d.no > max) max = d.no;
    });
    var counter = Math.max(store.meta.counters[prefix] || 0, max) + 1;
    return { prefix: prefix, no: counter };
  }

  function validateInput(v) {
    var errors = {};
    if (!v.name || !String(v.name).trim()) errors.name = true;
    if (TYPES.indexOf(v.type) < 0) errors.type = true;
    if (v.type === 'other' && !String(v.otherType || '').trim()) errors.otherType = true;
    if (!isFinite(v.amount) || v.amount <= 0 || v.amount > MAX_AMOUNT) errors.amount = true;
    if (MODES.indexOf(v.mode) < 0) errors.mode = true;
    if (!isValidYMD(v.date)) errors.date = true;
    if (v.mobile && !isValidMobile(v.mobile)) errors.mobile = true;
    return errors;
  }

  function addDonation(store, v) {
    var n = nextReceiptNumber(store);
    var now = new Date().toISOString();
    var d = {
      id: uid(), prefix: n.prefix, no: n.no, receiptNo: fmtReceiptNo(n.prefix, n.no),
      name: String(v.name).trim().replace(/\s+/g, ' '),
      mobile: v.mobile || '', operator: store.settings.operator || '',
      type: v.type, otherType: v.type === 'other' ? String(v.otherType).trim() : '',
      amount: v.amount, mode: v.mode, date: v.date,
      createdAt: now, updatedAt: now
    };
    store.meta.counters[n.prefix] = n.no;
    store.donations.push(d);
    return d;
  }

  function updateDonation(store, id, v) {
    for (var i = 0; i < store.donations.length; i++) {
      var d = store.donations[i];
      if (d.id === id) {
        d.name = String(v.name).trim().replace(/\s+/g, ' ');
        d.mobile = v.mobile || '';
        d.type = v.type; d.otherType = v.type === 'other' ? String(v.otherType).trim() : '';
        d.amount = v.amount; d.mode = v.mode; d.date = v.date;
        d.updatedAt = new Date().toISOString();
        return d;
      }
    }
    return null;
  }

  function deleteDonation(store, id) {
    var n = store.donations.length;
    store.donations = store.donations.filter(function (d) { return d.id !== id; });
    return store.donations.length < n;
  }

  /* ------------------------------------------------------------------ */
  /* Backup / import                                                     */
  /* ------------------------------------------------------------------ */
  function makeBackup(store) {
    return JSON.stringify({
      app: APP_ID, version: 1, exportedAt: new Date().toISOString(),
      settings: store.settings, meta: { counters: store.meta.counters },
      donations: store.donations
    });
  }

  function sanitizeDonation(r) {
    if (!r || typeof r !== 'object') return null;
    var amount = Number(r.amount);
    if (!r.id || !isFinite(amount) || amount <= 0) return null;
    if (!isValidYMD(r.date)) return null;
    if (TYPES.indexOf(r.type) < 0 || MODES.indexOf(r.mode) < 0) return null;
    var no = Number(r.no) || 0;
    var prefix = typeof r.prefix === 'string' ? r.prefix : '';
    return {
      id: String(r.id), prefix: prefix, no: no,
      receiptNo: typeof r.receiptNo === 'string' && r.receiptNo ? r.receiptNo : fmtReceiptNo(prefix, no),
      name: String(r.name || '').trim(), mobile: normalizeMobile(r.mobile), operator: String(r.operator || '').trim().slice(0, 60), type: r.type,
      otherType: r.type === 'other' ? String(r.otherType || '').trim() : '',
      amount: Math.round(amount * 100) / 100, mode: r.mode, date: r.date,
      createdAt: r.createdAt || new Date().toISOString(),
      updatedAt: r.updatedAt || r.createdAt || new Date().toISOString()
    };
  }

  /* Parses a backup file's text. Returns {ok, donations, settings, counters, skipped} or {ok:false} */
  function parseBackup(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return { ok: false }; }
    if (!j || j.app !== APP_ID || !Array.isArray(j.donations)) return { ok: false };
    var list = [], skipped = 0;
    j.donations.forEach(function (r) {
      var s = sanitizeDonation(r);
      if (s) list.push(s); else skipped++;
    });
    return { ok: true, donations: list, settings: j.settings || null, counters: (j.meta && j.meta.counters) || {}, skipped: skipped,
      exportedAt: j.exportedAt || '', operator: (j.settings && typeof j.settings.operator === 'string') ? j.settings.operator : '' };
  }

  /* mode: 'merge' (add new / take newer) or 'replace' */
  function applyImport(store, parsed, mode) {
    var res = { added: 0, updated: 0, same: 0, total: 0 };
    if (mode === 'replace') {
      store.donations = parsed.donations.slice();
      res.added = parsed.donations.length;
      if (parsed.settings) {
        // keep this phone's own receipt prefix and operator name when restoring someone else's file
        var keepPrefix = store.settings.prefix, keepOperator = store.settings.operator;
        store.settings = normalizeStore({ settings: parsed.settings }).settings;
        if (keepPrefix) store.settings.prefix = keepPrefix;
        if (keepOperator) store.settings.operator = keepOperator;
      }
      store.meta.counters = {};
    } else {
      var byId = {};
      store.donations.forEach(function (d, i) { byId[d.id] = i; });
      parsed.donations.forEach(function (r) {
        if (byId.hasOwnProperty(r.id)) {
          var cur = store.donations[byId[r.id]];
          if (String(r.updatedAt) > String(cur.updatedAt)) { store.donations[byId[r.id]] = r; res.updated++; }
          else res.same++;
        } else { store.donations.push(r); byId[r.id] = store.donations.length - 1; res.added++; }
      });
    }
    var counters = store.meta.counters;
    Object.keys(parsed.counters || {}).forEach(function (k) {
      counters[k] = Math.max(counters[k] || 0, Number(parsed.counters[k]) || 0);
    });
    store.donations.forEach(function (d) {
      var p = d.prefix || '';
      if (d.no > (counters[p] || 0)) counters[p] = d.no;
    });
    res.total = store.donations.length;
    return res;
  }

  /* ------------------------------------------------------------------ */
  /* Filters + analytics                                                 */
  /* ------------------------------------------------------------------ */
  /* How many receipt numbers are used by more than one (different) entry */
  function countReceiptClashes(list) {
    var seen = {}, clash = {};
    list.forEach(function (d) {
      var k = d.receiptNo;
      if (seen.hasOwnProperty(k) && seen[k] !== d.id) clash[k] = true; else seen[k] = d.id;
    });
    return Object.keys(clash).length;
  }

  function normName(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }

  function filterDonations(list, f) {
    f = f || {};
    var q = normName(f.q);
    return list.filter(function (d) {
      if (f.from && d.date < f.from) return false;
      if (f.to && d.date > f.to) return false;
      if (f.type && f.type !== 'all' && d.type !== f.type) return false;
      if (f.mode && f.mode !== 'all' && d.mode !== f.mode) return false;
      if (q) {
        var hay = normName(d.name) + ' ' + d.receiptNo.toLowerCase() + ' ' + normName(d.otherType) + ' ' + String(d.mobile || '') + ' ' + normName(d.operator);
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function sortNewestFirst(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      if ((a.createdAt || '') !== (b.createdAt || '')) return a.createdAt < b.createdAt ? 1 : -1;
      return 0;
    });
  }
  function sortOldestFirst(list) {
    return list.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if ((a.createdAt || '') !== (b.createdAt || '')) return a.createdAt < b.createdAt ? -1 : 1;
      return 0;
    });
  }

  /* Money in the result is returned in rupees (numbers), computed through integer paise */
  function summarize(list) {
    var totalP = 0, byMode = { cash: { p: 0, n: 0 }, upi: { p: 0, n: 0 } };
    var byType = {}, byDay = {}, byMonth = {}, donors = {};
    list.forEach(function (d) {
      var p = toPaise(d.amount);
      totalP += p;
      byMode[d.mode].p += p; byMode[d.mode].n++;
      var t = byType[d.type] || (byType[d.type] = { p: 0, n: 0 });
      t.p += p; t.n++;
      var day = byDay[d.date] || (byDay[d.date] = { cash: 0, upi: 0, n: 0 });
      day[d.mode] += p; day.n++;
      var mk = d.date.slice(0, 7);
      var m = byMonth[mk] || (byMonth[mk] = { cash: 0, upi: 0, n: 0 });
      m[d.mode] += p; m.n++;
      var key = normName(d.name);
      var dn = donors[key] || (donors[key] = { name: d.name, p: 0, n: 0 });
      dn.p += p; dn.n++;
    });
    function r(p) { return p / 100; }
    var days = Object.keys(byDay).sort().map(function (k) {
      return { date: k, cash: r(byDay[k].cash), upi: r(byDay[k].upi), total: r(byDay[k].cash + byDay[k].upi), n: byDay[k].n };
    });
    var months = Object.keys(byMonth).sort().map(function (k) {
      return { month: k, cash: r(byMonth[k].cash), upi: r(byMonth[k].upi), total: r(byMonth[k].cash + byMonth[k].upi), n: byMonth[k].n };
    });
    var types = Object.keys(byType).map(function (k) { return { type: k, total: r(byType[k].p), n: byType[k].n }; })
      .sort(function (a, b) { return b.total - a.total; });
    var top = Object.keys(donors).map(function (k) { return { name: donors[k].name, total: r(donors[k].p), n: donors[k].n }; })
      .sort(function (a, b) { return b.total - a.total; }).slice(0, 5);
    return {
      total: r(totalP), count: list.length, average: list.length ? r(Math.round(totalP / list.length)) : 0,
      cash: { total: r(byMode.cash.p), n: byMode.cash.n },
      upi: { total: r(byMode.upi.p), n: byMode.upi.n },
      types: types, days: days, months: months, top: top
    };
  }

  /* ------------------------------------------------------------------ */
  /* XLSX writer (no dependencies; stored zip + SpreadsheetML)           */
  /* ------------------------------------------------------------------ */
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return new Uint8Array(Buffer.from(str, 'utf8'));
  }
  function concatBytes(parts) {
    var len = 0, i;
    for (i = 0; i < parts.length; i++) len += parts[i].length;
    var out = new Uint8Array(len), off = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], off); off += parts[i].length; }
    return out;
  }

  /* files: [{name:'a/b.xml', data:Uint8Array}] -> Uint8Array (.zip, no compression) */
  function zipStore(files) {
    var local = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8(f.name), crc = crc32(f.data), size = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x0021, true);
      h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      local.push(new Uint8Array(h.buffer), name, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x0021, true);
      c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
      c.setUint16(28, name.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true);
      c.setUint16(34, 0, true); c.setUint16(36, 0, true); c.setUint32(38, 0, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + size;
    });
    var centralBytes = concatBytes(central);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(4, 0, true); e.setUint16(6, 0, true);
    e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, centralBytes.length, true); e.setUint32(16, offset, true); e.setUint16(20, 0, true);
    return concatBytes(local.concat([centralBytes, new Uint8Array(e.buffer)]));
  }

  function colName(i) { // 0 -> A
    var s = '';
    i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function xmlEsc(s) {
    return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* Style ids (see STYLES_XML) */
  var S = { DEF: 0, HEAD: 1, TEXT: 2, DATE: 3, AMT: 4, TOT_L: 5, TOT_A: 6, TITLE: 7, INT: 8, NOTE: 9 };

  /* cell: {v, s, f}; v is number or string; f is a formula (optional) */
  function sheetXml(rows, opts) {
    opts = opts || {};
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    x += '<sheetViews><sheetView workbookViewId="0"' + (opts.freeze ? '' : '') + '>';
    if (opts.freeze) x += '<pane ySplit="' + opts.freeze + '" topLeftCell="A' + (opts.freeze + 1) + '" activePane="bottomLeft" state="frozen"/>';
    x += '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>';
    if (opts.widths) {
      x += '<cols>';
      opts.widths.forEach(function (w, i) { x += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; });
      x += '</cols>';
    }
    x += '<sheetData>';
    rows.forEach(function (row, r) {
      if (!row) return;
      x += '<row r="' + (r + 1) + '">';
      row.forEach(function (c, i) {
        if (c == null) return;
        if (typeof c !== 'object') c = { v: c };
        var ref = colName(i) + (r + 1), s = c.s != null ? ' s="' + c.s + '"' : '';
        if (c.f) x += '<c r="' + ref + '"' + s + '><f>' + xmlEsc(c.f) + '</f><v>' + Number(c.v) + '</v></c>';
        else if (typeof c.v === 'number') x += '<c r="' + ref + '"' + s + '><v>' + c.v + '</v></c>';
        else if (c.v === '' || c.v == null) x += '<c r="' + ref + '"' + s + '/>';
        else x += '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(c.v) + '</t></is></c>';
      });
      x += '</row>';
    });
    x += '</sheetData></worksheet>';
    return x;
  }

  var STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>' +
    '<fonts count="4">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF7B6450"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFA9501E"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF6E6CC"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFDCC8A6"/></left><right style="thin"><color rgb="FFDCC8A6"/></right>' +
    '<top style="thin"><color rgb="FFDCC8A6"/></top><bottom style="thin"><color rgb="FFDCC8A6"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="10">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="165" fontId="1" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function safeSheetName(n, fallback) {
    n = String(n || '').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31);
    return n || fallback;
  }

  /* sheets: [{name, rows, freeze, widths}] -> Uint8Array */
  function buildXlsx(sheets) {
    var files = [];
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    sheets.forEach(function (s, i) {
      ct += '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    });
    ct += '</Types>';
    files.push({ name: '[Content_Types].xml', data: utf8(ct) });
    files.push({ name: '_rels/.rels', data: utf8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') });
    var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    var used = {};
    sheets.forEach(function (s, i) {
      var nm = safeSheetName(s.name, 'Sheet' + (i + 1));
      while (used[nm.toLowerCase()]) nm = nm.slice(0, 28) + ' ' + (i + 1);
      used[nm.toLowerCase()] = true;
      wb += '<sheet name="' + xmlEsc(nm) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
      rels += '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: utf8(sheetXml(s.rows, s)) });
    });
    wb += '</sheets></workbook>';
    rels += '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    files.push({ name: 'xl/workbook.xml', data: utf8(wb) });
    files.push({ name: 'xl/_rels/workbook.xml.rels', data: utf8(rels) });
    files.push({ name: 'xl/styles.xml', data: utf8(STYLES_XML) });
    return zipStore(files);
  }

  /*
   * Builds the donation workbook.
   * labels: localized strings {sr, receipt, date, name, type, amount, mode, total, summary, sheetData, ...}
   * typeLabel(d) / modeLabel(m): localized text for each row
   */
  function buildDonationsWorkbook(list, labels, typeLabel, modeLabel, periodText) {
    var rows = [];
    var sorted = sortOldestFirst(list);
    var head = ['sr', 'receipt', 'date', 'name', 'mobile', 'type', 'amount', 'mode', 'operator', 'words'];
    rows.push(head.map(function (k) { return { v: labels[k], s: S.HEAD }; }));
    sorted.forEach(function (d, i) {
      rows.push([
        { v: i + 1, s: S.INT }, { v: d.receiptNo, s: S.TEXT }, { v: dateToSerial(d.date), s: S.DATE },
        { v: d.name, s: S.TEXT }, { v: d.mobile || '', s: S.TEXT }, { v: typeLabel(d), s: S.TEXT },
        { v: d.amount, s: S.AMT }, { v: modeLabel(d.mode), s: S.TEXT },
        { v: d.operator || '', s: S.TEXT }, { v: amountToWords(d.amount), s: S.TEXT }
      ]);
    });
    var sum = summarize(list);
    if (sorted.length) {
      rows.push([null, null, null, null, null,
        { v: labels.total, s: S.TOT_L },
        { v: sum.total, s: S.TOT_A, f: 'SUM(G2:G' + (sorted.length + 1) + ')' },
        { v: '', s: S.TOT_L }, { v: '', s: S.TOT_L }, { v: '', s: S.TOT_L }]);
    }
    var sheet1 = { name: labels.sheetData, rows: rows, freeze: 1, widths: [7, 13, 13, 30, 16, 22, 15, 12, 20, 55] };

    var r2 = [];
    r2.push([{ v: labels.title, s: S.TITLE }]);
    r2.push([{ v: labels.period + ': ' + periodText, s: S.NOTE }]);
    r2.push([]);
    r2.push([{ v: labels.item, s: S.HEAD }, { v: labels.count, s: S.HEAD }, { v: labels.amount, s: S.HEAD }]);
    r2.push([{ v: labels.total, s: S.TOT_L }, { v: sum.count, s: S.TOT_L }, { v: sum.total, s: S.TOT_A }]);
    r2.push([{ v: modeLabel('cash'), s: S.TEXT }, { v: sum.cash.n, s: S.INT }, { v: sum.cash.total, s: S.AMT }]);
    r2.push([{ v: modeLabel('upi'), s: S.TEXT }, { v: sum.upi.n, s: S.INT }, { v: sum.upi.total, s: S.AMT }]);
    r2.push([]);
    r2.push([{ v: labels.byType, s: S.TITLE }]);
    r2.push([{ v: labels.type, s: S.HEAD }, { v: labels.count, s: S.HEAD }, { v: labels.amount, s: S.HEAD }]);
    var typeRows = {};
    sorted.forEach(function (d) {
      var k = typeLabel(d);
      var o = typeRows[k] || (typeRows[k] = { p: 0, n: 0 });
      o.p += toPaise(d.amount); o.n++;
    });
    Object.keys(typeRows).forEach(function (k) {
      r2.push([{ v: k, s: S.TEXT }, { v: typeRows[k].n, s: S.INT }, { v: typeRows[k].p / 100, s: S.AMT }]);
    });
    r2.push([]);
    r2.push([{ v: labels.byOperator, s: S.TITLE }]);
    r2.push([{ v: labels.operator, s: S.HEAD }, { v: labels.count, s: S.HEAD }, { v: modeLabel('cash'), s: S.HEAD }, { v: modeLabel('upi'), s: S.HEAD }, { v: labels.total, s: S.HEAD }]);
    var opRows = {};
    sorted.forEach(function (d) {
      var k = d.operator || labels.noOperator || '-';
      var o = opRows[k] || (opRows[k] = { cash: 0, upi: 0, n: 0 });
      o[d.mode] += toPaise(d.amount); o.n++;
    });
    Object.keys(opRows).sort().forEach(function (k) {
      var o = opRows[k];
      r2.push([{ v: k, s: S.TEXT }, { v: o.n, s: S.INT }, { v: o.cash / 100, s: S.AMT }, { v: o.upi / 100, s: S.AMT }, { v: (o.cash + o.upi) / 100, s: S.AMT }]);
    });
    r2.push([]);
    r2.push([{ v: labels.daily, s: S.TITLE }]);
    r2.push([{ v: labels.date, s: S.HEAD }, { v: labels.count, s: S.HEAD }, { v: modeLabel('cash'), s: S.HEAD }, { v: modeLabel('upi'), s: S.HEAD }, { v: labels.total, s: S.HEAD }]);
    sum.days.forEach(function (dd) {
      r2.push([{ v: dateToSerial(dd.date), s: S.DATE }, { v: dd.n, s: S.INT }, { v: dd.cash, s: S.AMT }, { v: dd.upi, s: S.AMT }, { v: dd.total, s: S.AMT }]);
    });
    var sheet2 = { name: labels.sheetSummary, rows: r2, widths: [30, 12, 16, 16, 16] };
    return buildXlsx([sheet1, sheet2]);
  }

  /* ------------------------------------------------------------------ */
  /* PDF writer: one page, one JPEG image                                */
  /* ------------------------------------------------------------------ */
  function jpegToPdf(jpeg, imgW, imgH, pageW, pageH) {
    pageW = pageW || 419.53; pageH = pageH || 595.28; // A5 in points
    var parts = [], offsets = [], pos = 0;
    function push(b) { if (typeof b === 'string') b = utf8(b); parts.push(b); pos += b.length; }
    function obj(n, body) { offsets[n] = pos; push(n + ' 0 obj\n'); push(body); push('\nendobj\n'); }
    push('%PDF-1.4\n%âãÏÓ\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = pos;
    push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
    push(jpeg);
    push('\nendstream\nendobj\n');
    var content = 'q ' + pageW + ' 0 0 ' + pageH + ' 0 0 cm /Im0 Do Q';
    obj(5, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    var xref = pos;
    var x = 'xref\n0 6\n0000000000 65535 f \n';
    for (var i = 1; i <= 5; i++) x += pad(offsets[i], 10) + ' 00000 n \n';
    x += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    push(x);
    return concatBytes(parts);
  }

  function bytesToBase64(u8) {
    var CH = 0x8000, s = '';
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return (typeof btoa === 'function') ? btoa(s) : Buffer.from(s, 'binary').toString('base64');
  }
  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      var bin = atob(b64), out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  return {
    TYPES: TYPES, MODES: MODES, MAX_AMOUNT: MAX_AMOUNT,
    esc: esc, uid: uid, pad: pad, toAsciiDigits: toAsciiDigits, parseAmount: parseAmount, toPaise: toPaise,
    normalizeMobile: normalizeMobile, isValidMobile: isValidMobile, waNumber: waNumber, countReceiptClashes: countReceiptClashes,
    fmtAmount: fmtAmount, fmtINR: fmtINR, amountToWords: amountToWords,
    ymd: ymd, todayStr: todayStr, isValidYMD: isValidYMD, fmtDate: fmtDate, presetRange: presetRange,
    defaultStore: defaultStore, normalizeStore: normalizeStore, loadStore: loadStore, saveStore: saveStore,
    fmtReceiptNo: fmtReceiptNo, nextReceiptNumber: nextReceiptNumber,
    validateInput: validateInput, addDonation: addDonation, updateDonation: updateDonation, deleteDonation: deleteDonation,
    makeBackup: makeBackup, parseBackup: parseBackup, applyImport: applyImport,
    filterDonations: filterDonations, sortNewestFirst: sortNewestFirst, sortOldestFirst: sortOldestFirst, summarize: summarize,
    buildXlsx: buildXlsx, buildDonationsWorkbook: buildDonationsWorkbook, zipStore: zipStore,
    jpegToPdf: jpegToPdf, bytesToBase64: bytesToBase64, base64ToBytes: base64ToBytes, utf8: utf8
  };
});
