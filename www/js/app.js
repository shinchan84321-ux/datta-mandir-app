/* Datta Mandir donation book - UI. Offline, data kept in localStorage on the device. */
(function () {
  'use strict';
  var C = window.Core, T = window.I18N, Receipt = window.Receipt;
  var esc = C.esc;

  /* ---------------- state ---------------- */
  var store = C.loadStore();
  var lang = 'mr';
  try { lang = localStorage.getItem('dm_lang') || 'mr'; } catch (e) { }
  if (!T[lang]) lang = 'mr';
  var tab = 'add';
  var hist = { q: '', preset: 'all', from: '', to: '', type: 'all', mode: 'all', open: false, limit: 40 };
  var ana = { preset: 'month', from: '', to: '', dailyLimit: 10 };
  var xp = { mode: 'day', day: C.todayStr(), from: C.presetRange('month').from, to: C.todayStr() };
  var sheetOpen = false;
  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  /* ---------------- helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function t(k) { var v = T[lang][k]; return v != null ? v : (T.en[k] != null ? T.en[k] : k); }
  function typeLabel(d) { return d.type === 'other' ? (d.otherType || t('type_other')) : t('type_' + d.type); }
  function modeLabel(m) { return t('mode_' + m); }
  function persist() {
    if (!C.saveStore(store)) toast('Storage error: could not save data');
  }
  var toastTimer = null;
  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function busy(btn, on) {
    if (!btn) return;
    if (on) { btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.textContent = t('working'); }
    else { btn.disabled = false; if (btn.dataset.html != null) btn.innerHTML = btn.dataset.html; }
  }
  function safeName(s) { return String(s).replace(/[^A-Za-z0-9_-]/g, '_'); }
  /* short ASCII tag for backup file names: receipt prefix + operator name (when it has Latin letters/digits) */
  function fileTag() {
    var parts = [store.settings.prefix, safeName(store.settings.operator || '').replace(/_+/g, '_').replace(/^_|_$/g, '')]
      .filter(function (x) { return x && /[A-Za-z0-9]/.test(x); });
    return parts.length ? parts.join('_') + '_' : '';
  }
  function compact(n) {
    if (n >= 1e7) return (n / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
    if (n >= 1e5) return (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(Math.round(n));
  }
  function monthLabel(ym) { var p = ym.split('-'); return t('months')[Number(p[1]) - 1] + ' ' + p[0].slice(2); }
  function dayLabel(s) { var p = s.split('-'); return Number(p[2]) + ' ' + t('months')[Number(p[1]) - 1]; }
  function periodText(from, to) { return (from && to) ? C.fmtDate(from) + ' - ' + C.fmtDate(to) : t('p_all'); }

  var ICON = {
    add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    analytics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18M6 20v-8M12 20V5M18 20v-5"/></svg>',
    data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
    filter: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>',
    tick: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
  };

  /* ---------------- platform: save / share files ---------------- */
  function cap() { return window.Capacitor; }
  function isNative() { var c = cap(); return !!(c && c.isNativePlatform && c.isNativePlatform()); }
  function plugin(n) {
    var c = cap(); if (!c) return null;
    if (c.Plugins && c.Plugins[n]) return c.Plugins[n];
    try { return c.registerPlugin ? c.registerPlugin(n) : null; } catch (e) { return null; }
  }

  async function saveFile(filename, bytes, mime) {
    var FS = plugin('Filesystem'), SH = plugin('Share');
    if (isNative() && FS && SH) {
      var res = await FS.writeFile({ path: filename, data: C.bytesToBase64(bytes), directory: 'CACHE' });
      try {
        await SH.share({ title: filename, dialogTitle: filename, url: res.uri });
      } catch (e) {
        if (/cancel/i.test(String(e && e.message))) return false; // user closed the share sheet
        throw e;
      }
      return true;
    }
    // Browser fallback (useful for testing on a PC)
    var blob = new Blob([bytes], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    return true;
  }

  /* ---------------- sheet (bottom modal) ---------------- */
  function openSheet(html, bind) {
    var sh = $('sheet');
    sh.innerHTML = '<div class="grab"></div>' + html;
    $('scrim').classList.add('open'); sheetOpen = true; sh.scrollTop = 0;
    if (bind) bind(sh);
  }
  function closeSheet() { $('scrim').classList.remove('open'); sheetOpen = false; }
  $('scrim').addEventListener('click', function (e) { if (e.target === $('scrim')) closeSheet(); });

  /* ---------------- header + tabs ---------------- */
  function renderHeader() {
    $('templeName').textContent = store.settings.templeName[lang];
    $('templePlace').textContent = store.settings.place[lang];
    document.documentElement.lang = lang;
    [].forEach.call(document.querySelectorAll('#langSwitch button'), function (b) {
      b.classList.toggle('on', b.dataset.lang === lang);
    });
  }
  function renderTabs() {
    var items = [['add', 'nav_add'], ['history', 'nav_history'], ['analytics', 'nav_analytics'], ['data', 'nav_data']];
    $('tabs').innerHTML = items.map(function (i) {
      return '<button data-tab="' + i[0] + '" class="' + (tab === i[0] ? 'on' : '') + '">' + ICON[i[0]] + '<span>' + esc(t(i[1])) + '</span></button>';
    }).join('');
  }
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tab]'); if (b) go(b.dataset.tab);
  });
  $('langSwitch').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-lang]'); if (!b) return;
    lang = b.dataset.lang;
    try { localStorage.setItem('dm_lang', lang); } catch (x) { }
    closeSheet(); render();
  });
  function go(name) { tab = name; closeSheet(); render(); window.scrollTo(0, 0); }

  function render() {
    renderHeader(); renderTabs();
    var v = $('view');
    if (tab === 'add') { v.innerHTML = viewAdd(); bindAdd(); }
    else if (tab === 'history') { v.innerHTML = viewHistory(); bindHistory(); }
    else if (tab === 'analytics') { v.innerHTML = viewAnalytics(); bindAnalytics(); }
    else { v.innerHTML = viewData(); bindData(); }
  }

  /* ---------------- donation form (shared by add + edit) ---------------- */
  function formHTML(p, d, quick) {
    d = d || { name: '', mobile: '', type: 'donation', otherType: '', amount: '', mode: 'cash', date: C.todayStr() };
    var types = C.TYPES.map(function (k) {
      return '<button type="button" class="chip' + (d.type === k ? ' on' : '') + '" data-type="' + k + '">' + esc(t('type_' + k)) + '</button>';
    }).join('');
    var quickBtns = quick ? '<div class="quick">' + [101, 251, 501, 1001, 5001].map(function (n) {
      return '<button type="button" data-q="' + n + '">' + C.fmtAmount(n) + '</button>';
    }).join('') + '</div>' : '';
    return '' +
      '<div class="field" id="' + p + '-fname"><label for="' + p + '-name">' + esc(t('donor_name')) + '</label>' +
      '<input type="text" id="' + p + '-name" placeholder="' + esc(t('donor_ph')) + '" value="' + esc(d.name) + '" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="next">' +
      '<div class="errmsg">' + esc(t('err_name')) + '</div></div>' +

      '<div class="field" id="' + p + '-fmobile"><label for="' + p + '-mobile">' + esc(t('donor_mobile')) + '</label>' +
      '<input type="text" inputmode="tel" id="' + p + '-mobile" maxlength="16" placeholder="' + esc(t('mobile_ph')) + '" value="' + esc(d.mobile || '') + '" autocomplete="off">' +
      '<div class="errmsg">' + esc(t('err_mobile')) + '</div></div>' +

      '<div class="field"><span class="lbl">' + esc(t('donation_type')) + '</span>' +
      '<div class="chips" id="' + p + '-types" data-val="' + d.type + '">' + types + '</div></div>' +
      '<div class="field" id="' + p + '-fother" style="display:' + (d.type === 'other' ? 'block' : 'none') + '">' +
      '<label for="' + p + '-other">' + esc(t('other_type')) + '</label>' +
      '<input type="text" id="' + p + '-other" placeholder="' + esc(t('other_ph')) + '" value="' + esc(d.otherType) + '" autocomplete="off" spellcheck="false">' +
      '<div class="errmsg">' + esc(t('err_other')) + '</div></div>' +

      '<div class="field" id="' + p + '-famount"><label for="' + p + '-amount">' + esc(t('amount')) + '</label>' +
      '<div class="amount-wrap"><span>₹</span><input type="text" inputmode="decimal" id="' + p + '-amount" placeholder="0" value="' + esc(d.amount) + '" autocomplete="off"></div>' +
      quickBtns + '<div class="words" id="' + p + '-words"></div>' +
      '<div class="errmsg">' + esc(t('err_amount')) + '</div></div>' +

      '<div class="field"><span class="lbl">' + esc(t('payment_mode')) + '</span>' +
      '<div class="seg" id="' + p + '-modes" data-val="' + d.mode + '">' +
      '<button type="button" data-mode="cash" class="' + (d.mode === 'cash' ? 'on' : '') + '">' + esc(t('mode_cash')) + '</button>' +
      '<button type="button" data-mode="upi" class="' + (d.mode === 'upi' ? 'on' : '') + '">' + esc(t('mode_upi')) + '</button></div></div>' +

      '<div class="field" id="' + p + '-fdate"><label for="' + p + '-date">' + esc(t('date')) + '</label>' +
      '<input type="date" id="' + p + '-date" value="' + esc(d.date) + '">' +
      '<div class="errmsg">' + esc(t('err_date')) + '</div></div>';
  }

  function bindForm(p) {
    var types = $(p + '-types'), modes = $(p + '-modes'), other = $(p + '-fother'), amt = $(p + '-amount');
    var mob = $(p + '-mobile');
    mob.addEventListener('input', function () {
      var raw = C.toAsciiDigits(mob.value), clean = (raw.charAt(0) === '+' ? '+' : '') + raw.replace(/\D/g, '').slice(0, 15);
      if (clean !== mob.value) mob.value = clean;
    });
    types.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-type]'); if (!b) return;
      types.dataset.val = b.dataset.type;
      [].forEach.call(types.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
      other.style.display = b.dataset.type === 'other' ? 'block' : 'none';
      if (b.dataset.type === 'other') $(p + '-other').focus();
    });
    modes.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-mode]'); if (!b) return;
      modes.dataset.val = b.dataset.mode;
      [].forEach.call(modes.querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
    });
    function words() {
      var v = C.parseAmount(amt.value), w = $(p + '-words');
      w.innerHTML = (isNaN(v) || v <= 0) ? '' : '<b>' + esc(C.fmtINR(v)) + '</b> — ' + esc(C.amountToWords(v));
    }
    amt.addEventListener('input', function () {
      var raw = C.toAsciiDigits(amt.value).replace(/[^\d.]/g, '');
      var i = raw.indexOf('.');
      if (i >= 0) raw = raw.slice(0, i).slice(0, 10) + '.' + raw.slice(i + 1).replace(/\./g, '').slice(0, 2);
      else raw = raw.slice(0, 10);
      if (raw !== amt.value) amt.value = raw;
      words();
    });
    var qs = document.querySelectorAll('#' + p + '-famount .quick button');
    [].forEach.call(qs, function (b) { b.addEventListener('click', function () { amt.value = b.dataset.q; words(); }); });
    words();
  }

  function readForm(p) {
    return {
      name: $(p + '-name').value,
      mobile: C.normalizeMobile($(p + '-mobile').value),
      type: $(p + '-types').dataset.val,
      otherType: $(p + '-other').value,
      amount: C.parseAmount($(p + '-amount').value),
      mode: $(p + '-modes').dataset.val,
      date: $(p + '-date').value
    };
  }
  function showErrors(p, errs) {
    var map = { name: 'fname', mobile: 'fmobile', otherType: 'fother', amount: 'famount', date: 'fdate' }, first = null;
    Object.keys(map).forEach(function (k) {
      var el = $(p + '-' + map[k]); if (!el) return;
      el.classList.toggle('err', !!errs[k]);
      if (errs[k] && !first) first = el;
    });
    if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* ---------------- receipts ---------------- */
  async function receiptAction(d, kind, btn) {
    busy(btn, true);
    try {
      var r = await Receipt.render(d, store.settings);
      var base = 'Receipt_' + safeName(d.receiptNo);
      if (kind === 'pdf') await saveFile(base + '.pdf', r.pdf, 'application/pdf');
      else await saveFile(base + '.jpg', r.jpeg, 'image/jpeg');
    } catch (e) {
      toast(t('share_failed'));
    } finally { busy(btn, false); }
  }
  function receiptButtons(d) {
    var has = !!(d.mobile && C.isValidMobile(d.mobile));
    return '<div class="stack">' +
      (has ? '<button class="btn" data-act="wa">' + esc(t('wa_send')) + '</button><p class="hint">' + esc(t('wa_hint')) + ' (' + esc(d.mobile) + ')</p>' : '') +
      '<button class="btn' + (has ? ' alt' : '') + '" data-act="pdf">' + esc(t('download_receipt')) + '</button>' +
      '<button class="btn alt" data-act="img">' + esc(t('share_image')) + '</button></div>';
  }
  function bindReceiptButtons(root, d) {
    root.querySelector('[data-act=pdf]').addEventListener('click', function (e) { receiptAction(d, 'pdf', e.currentTarget); });
    root.querySelector('[data-act=img]').addEventListener('click', function (e) { receiptAction(d, 'img', e.currentTarget); });
    var wa = root.querySelector('[data-act=wa]');
    if (wa) wa.addEventListener('click', function (e) { sendWhatsApp(d, e.currentTarget); });
  }

  /* ---------------- WhatsApp: send the PDF receipt to the donor's number ----------------
     The PDF goes into a temporary folder in the app's private cache (not Downloads / Gallery).
     WhatsApp opens on the donor's chat with the file attached; the operator taps Send there.
     Temporary copies are deleted automatically (on app start, and 10+ minutes after sending). */
  var WA_KEEP_MS = 10 * 60 * 1000;

  async function cleanupWa(keepMs) {
    var FS = plugin('Filesystem');
    if (!isNative() || !FS) return;
    var ls;
    try { ls = await FS.readdir({ path: 'wa', directory: 'CACHE' }); } catch (e) { return; }
    var files = (ls && ls.files) || [];
    for (var i = 0; i < files.length; i++) {
      var name = typeof files[i] === 'string' ? files[i] : files[i].name;
      var ts = Number(name);
      if (!(ts > 0) || Date.now() - ts >= keepMs) {
        try { await FS.rmdir({ path: 'wa/' + name, directory: 'CACHE', recursive: true }); } catch (e) { }
      }
    }
  }

  function waText(d) {
    var s = store.settings;
    return s.templeName.en + ', ' + s.place.en + '\nDonation receipt no. ' + d.receiptNo + '\nधन्यवाद | ಧನ್ಯವಾದಗಳು | Thank you';
  }

  async function sendWhatsApp(d, btn) {
    busy(btn, true);
    try {
      var r = await Receipt.render(d, store.settings);
      var FS = plugin('Filesystem'), WA = plugin('WhatsAppShare');
      var file = 'Receipt_' + safeName(d.receiptNo) + '.pdf';
      if (isNative() && FS && WA) {
        await cleanupWa(WA_KEEP_MS);
        var res = await FS.writeFile({ path: 'wa/' + Date.now() + '/' + file, data: C.bytesToBase64(r.pdf), directory: 'CACHE', recursive: true });
        try {
          await WA.send({ path: res.uri, phone: C.waNumber(d.mobile), text: waText(d), mime: 'application/pdf' });
        } catch (err) {
          if (/not implemented|unimplemented/i.test(String(err && (err.message || err)))) {
            await saveFile(file, r.pdf, 'application/pdf'); // native part missing: normal share sheet
          } else { throw err; }
        }
      } else {
        await saveFile(file, r.pdf, 'application/pdf'); // browser testing
      }
    } catch (e) {
      toast(/not installed/i.test(String(e && (e.message || e))) ? t('wa_missing') : t('wa_failed'));
    } finally { busy(btn, false); }
  }

  /* ---------------- ADD ---------------- */
  function backupDue() {
    if (!store.donations.length) return false;
    var lb = store.meta.lastBackup;
    if (!lb) return true;
    return (Date.now() - new Date(lb).getTime()) > 7 * 86400000;
  }
  function viewAdd() {
    return (store.settings.operator ? '' : '<div class="banner">' + esc(t('op_missing')) + '</div>') +
      (backupDue() ? '<div class="banner">' + esc(t('backup_due')) + '</div>' : '') +
      '<div class="card"><h2>' + esc(t('new_donation')) + '</h2>' + formHTML('a', null, true) +
      '<button class="btn" id="a-save">' + esc(t('save_receipt')) + '</button></div>';
  }
  function bindAdd() {
    bindForm('a');
    $('a-save').addEventListener('click', function () {
      var v = readForm('a'), errs = C.validateInput(v);
      if (Object.keys(errs).length) { showErrors('a', errs); return; }
      var d = C.addDonation(store, v); persist();
      render();
      showSaved(d);
    });
  }
  function showSaved(d) {
    openSheet('<div class="success"><div class="tick">' + ICON.tick + '</div><h2>' + esc(t('saved')) + '</h2>' +
      '<div class="hint">' + esc(t('receipt_no')) + '</div><div class="rn">' + esc(d.receiptNo) + '</div>' +
      '<div class="hint">' + esc(d.name) + ' · ' + esc(C.fmtINR(d.amount)) + ' · ' + esc(modeLabel(d.mode)) + '</div></div>' +
      receiptButtons(d) + '<div class="btn-row"><button class="btn alt" id="s-new">' + esc(t('new_entry')) + '</button></div>',
      function (sh) {
        bindReceiptButtons(sh, d);
        $('s-new').addEventListener('click', function () { closeSheet(); window.scrollTo(0, 0); });
      });
  }

  /* ---------------- HISTORY ---------------- */
  function presetChips(cur, withAll) {
    var list = ['all', 'today', 'month', 'year', 'custom'];
    return list.map(function (k) {
      return '<button class="chip sm' + (cur === k ? ' on' : '') + '" data-preset="' + k + '">' + esc(t('p_' + k)) + '</button>';
    }).join('');
  }
  function typeOptions(cur) {
    return ['all'].concat(C.TYPES).map(function (k) {
      return '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(k === 'all' ? t('all') : t('type_' + k)) + '</option>';
    }).join('');
  }
  function modeOptions(cur) {
    return ['all'].concat(C.MODES).map(function (k) {
      return '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(k === 'all' ? t('all') : t('mode_' + k)) + '</option>';
    }).join('');
  }
  function viewHistory() {
    return '<div class="toolbar"><input type="search" id="h-q" placeholder="' + esc(t('search_ph')) + '" value="' + esc(hist.q) + '" autocomplete="off">' +
      '<button class="iconbtn' + (hist.open ? ' on' : '') + '" id="h-ftoggle" aria-label="' + esc(t('filters')) + '">' + ICON.filter + '</button></div>' +
      '<div class="presets" id="h-presets">' + presetChips(hist.preset) + '</div>' +
      '<div class="panel" id="h-panel" style="display:' + (hist.open ? 'block' : 'none') + '">' +
      '<div class="grid2"><div class="field"><label for="h-from">' + esc(t('from')) + '</label><input type="date" id="h-from" value="' + hist.from + '"></div>' +
      '<div class="field"><label for="h-to">' + esc(t('to')) + '</label><input type="date" id="h-to" value="' + hist.to + '"></div></div>' +
      '<div class="grid2"><div class="field"><label for="h-type">' + esc(t('type')) + '</label><select id="h-type">' + typeOptions(hist.type) + '</select></div>' +
      '<div class="field"><label for="h-mode">' + esc(t('mode')) + '</label><select id="h-mode">' + modeOptions(hist.mode) + '</select></div></div>' +
      '<button class="btn alt small" id="h-clear">' + esc(t('clear')) + '</button></div>' +
      '<div id="h-sum"></div><div id="h-list"></div>';
  }
  function histFiltered() { return C.sortNewestFirst(C.filterDonations(store.donations, hist)); }

  function renderHistList() {
    var list = histFiltered(), sum = C.summarize(list);
    $('h-sum').innerHTML = list.length ?
      '<div class="sumstrip"><div><div class="sm">' + list.length + ' ' + esc(t('entries')) + ' · ' + esc(t('total')) + '</div>' +
      '<div class="big">' + esc(C.fmtINR(sum.total)) + '</div>' +
      '<div class="sm">' + esc(t('cash')) + ' ' + esc(C.fmtINR(sum.cash.total)) + ' · ' + esc(t('upi')) + ' ' + esc(C.fmtINR(sum.upi.total)) + '</div></div>' +
      '<button class="btn small" id="h-export" style="flex-shrink:0">' + esc(t('export_excel')) + '</button></div>' : '';
    var html;
    if (!list.length) {
      html = '<div class="empty"><b>' + esc(t('no_records')) + '</b>' + esc(t('no_records_hint')) + '</div>';
    } else {
      html = list.slice(0, hist.limit).map(function (d) {
        return '<button class="row" data-id="' + esc(d.id) + '"><div class="l"><div class="nm">' + esc(d.name) + '</div>' +
          '<div class="sub">' + esc(d.receiptNo) + ' · ' + C.fmtDate(d.date) + ' · ' + esc(typeLabel(d)) + '</div></div>' +
          '<div class="r"><div class="amt">' + esc(C.fmtINR(d.amount)) + '</div><span class="badge ' + d.mode + '">' + esc(modeLabel(d.mode)) + '</span></div></button>';
      }).join('');
      if (list.length > hist.limit) html += '<button class="btn alt" id="h-more">' + esc(t('show_more')) + '</button>';
    }
    $('h-list').innerHTML = html;
    var ex = $('h-export');
    if (ex) ex.addEventListener('click', function () { exportExcel(list, hist.from, hist.to, ex); });
    var more = $('h-more');
    if (more) more.addEventListener('click', function () { hist.limit += 40; renderHistList(); });
  }

  function bindHistory() {
    renderHistList();
    $('h-q').addEventListener('input', function (e) { hist.q = e.target.value; hist.limit = 40; renderHistList(); });
    $('h-ftoggle').addEventListener('click', function () {
      hist.open = !hist.open;
      $('h-panel').style.display = hist.open ? 'block' : 'none';
      $('h-ftoggle').classList.toggle('on', hist.open);
    });
    $('h-presets').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-preset]'); if (!b) return;
      hist.preset = b.dataset.preset;
      if (hist.preset !== 'custom') { var r = C.presetRange(hist.preset); hist.from = r.from; hist.to = r.to; }
      else { hist.open = true; $('h-panel').style.display = 'block'; $('h-ftoggle').classList.add('on'); }
      $('h-from').value = hist.from; $('h-to').value = hist.to;
      $('h-presets').innerHTML = presetChips(hist.preset);
      hist.limit = 40; renderHistList();
    });
    function dateChanged() {
      hist.from = $('h-from').value; hist.to = $('h-to').value; hist.preset = 'custom';
      $('h-presets').innerHTML = presetChips('custom'); hist.limit = 40; renderHistList();
    }
    $('h-from').addEventListener('change', dateChanged);
    $('h-to').addEventListener('change', dateChanged);
    $('h-type').addEventListener('change', function (e) { hist.type = e.target.value; renderHistList(); });
    $('h-mode').addEventListener('change', function (e) { hist.mode = e.target.value; renderHistList(); });
    $('h-clear').addEventListener('click', function () {
      hist = { q: '', preset: 'all', from: '', to: '', type: 'all', mode: 'all', open: true, limit: 40 };
      render();
    });
    $('h-list').addEventListener('click', function (e) {
      var b = e.target.closest('button.row'); if (!b) return;
      var d = findDonation(b.dataset.id); if (d) showDetail(d);
    });
  }
  function findDonation(id) {
    for (var i = 0; i < store.donations.length; i++) if (store.donations[i].id === id) return store.donations[i];
    return null;
  }

  function showDetail(d) {
    openSheet('<h2>' + esc(t('donation_details')) + '</h2><div class="kv">' +
      '<div class="k">' + esc(t('receipt_no')) + '</div><div class="v">' + esc(d.receiptNo) + '</div>' +
      '<div class="k">' + esc(t('date')) + '</div><div class="v">' + C.fmtDate(d.date) + '</div>' +
      '<div class="k">' + esc(t('donor')) + '</div><div class="v">' + esc(d.name) + '</div>' +
      (d.mobile ? '<div class="k">' + esc(t('mobile')) + '</div><div class="v">' + esc(d.mobile) + '</div>' : '') +
      '<div class="k">' + esc(t('type')) + '</div><div class="v">' + esc(typeLabel(d)) + '</div>' +
      '<div class="k">' + esc(t('amount')) + '</div><div class="v big">' + esc(C.fmtINR(d.amount)) + '</div>' +
      '<div class="k">' + esc(t('in_words')) + '</div><div class="v">' + esc(C.amountToWords(d.amount)) + '</div>' +
      '<div class="k">' + esc(t('mode')) + '</div><div class="v">' + esc(modeLabel(d.mode)) + '</div>' +
      (d.operator ? '<div class="k">' + esc(t('operator')) + '</div><div class="v">' + esc(d.operator) + '</div>' : '') + '</div>' +
      receiptButtons(d) +
      '<div class="btn-row"><button class="btn alt" data-act="edit">' + esc(t('edit')) + '</button>' +
      '<button class="btn danger" data-act="del">' + esc(t('delete')) + '</button></div>',
      function (sh) {
        bindReceiptButtons(sh, d);
        sh.querySelector('[data-act=edit]').addEventListener('click', function () { showEdit(d); });
        sh.querySelector('[data-act=del]').addEventListener('click', function () { showDelete(d); });
      });
  }
  function showEdit(d) {
    openSheet('<h2>' + esc(t('edit_donation')) + ' · ' + esc(d.receiptNo) + '</h2>' + formHTML('e', d, false) +
      '<div class="btn-row"><button class="btn alt" id="e-cancel">' + esc(t('cancel')) + '</button>' +
      '<button class="btn" id="e-save">' + esc(t('save_changes')) + '</button></div>',
      function () {
        bindForm('e');
        $('e-cancel').addEventListener('click', function () { showDetail(d); });
        $('e-save').addEventListener('click', function () {
          var v = readForm('e'), errs = C.validateInput(v);
          if (Object.keys(errs).length) { showErrors('e', errs); return; }
          var nd = C.updateDonation(store, d.id, v); persist();
          closeSheet(); toast(t('updated')); render();
          if (nd) { /* stay on current tab */ }
        });
      });
  }
  function showDelete(d) {
    openSheet('<h2>' + esc(t('delete')) + '</h2><p>' + esc(t('confirm_delete')) + '</p>' +
      '<div class="kv"><div class="k">' + esc(d.receiptNo) + '</div><div class="v">' + esc(d.name) + ' · ' + esc(C.fmtINR(d.amount)) + '</div></div>' +
      '<div class="btn-row"><button class="btn alt" id="d-cancel">' + esc(t('cancel')) + '</button>' +
      '<button class="btn danger" id="d-ok">' + esc(t('delete')) + '</button></div>',
      function () {
        $('d-cancel').addEventListener('click', function () { showDetail(d); });
        $('d-ok').addEventListener('click', function () {
          C.deleteDonation(store, d.id); persist(); closeSheet(); toast(t('deleted')); render();
        });
      });
  }

  /* ---------------- ANALYTICS ---------------- */
  function anaRange() { return ana.preset === 'custom' ? { from: ana.from, to: ana.to } : C.presetRange(ana.preset); }
  function viewAnalytics() {
    var chips = ['today', 'month', 'year', 'all', 'custom'].map(function (k) {
      return '<button class="chip sm' + (ana.preset === k ? ' on' : '') + '" data-preset="' + k + '">' + esc(t('p_' + k)) + '</button>';
    }).join('');
    return '<div class="presets" id="a-presets">' + chips + '</div>' +
      '<div class="panel" id="a-panel" style="display:' + (ana.preset === 'custom' ? 'block' : 'none') + '"><div class="grid2">' +
      '<div class="field"><label for="an-from">' + esc(t('from')) + '</label><input type="date" id="an-from" value="' + ana.from + '"></div>' +
      '<div class="field"><label for="an-to">' + esc(t('to')) + '</label><input type="date" id="an-to" value="' + ana.to + '"></div></div></div>' +
      '<div id="a-body"></div>';
  }
  function trendHTML(sum) {
    var useMonths = sum.months.length > 1;
    var items = useMonths
      ? sum.months.slice(-12).map(function (m) { return { label: monthLabel(m.month), cash: m.cash, upi: m.upi, total: m.total }; })
      : sum.days.slice(-31).map(function (d) { return { label: dayLabel(d.date), cash: d.cash, upi: d.upi, total: d.total }; });
    var max = Math.max.apply(null, items.map(function (i) { return i.total; })) || 1, H = 110;
    var cols = items.map(function (i) {
      var hc = i.cash > 0 ? Math.max(3, Math.round(i.cash / max * H)) : 0;
      var hu = i.upi > 0 ? Math.max(3, Math.round(i.upi / max * H)) : 0;
      return '<div class="col"><div class="val">' + compact(i.total) + '</div><div class="stackbar">' +
        '<i class="c-cash" style="height:' + hc + 'px"></i><i class="c-upi" style="height:' + hu + 'px"></i></div>' +
        '<div class="lab">' + esc(i.label) + '</div></div>';
    }).join('');
    return '<div class="trend">' + cols + '</div>' +
      '<div class="legend mt" style="flex-direction:row;gap:16px"><span class="li"><i class="dot c-cash"></i>' + esc(t('cash')) + '</span><span class="li"><i class="dot c-upi"></i>' + esc(t('upi')) + '</span></div>';
  }
  function renderAnalytics() {
    var r = anaRange(), list = C.filterDonations(store.donations, { from: r.from, to: r.to }), sum = C.summarize(list), body = $('a-body');
    if (!list.length) { body.innerHTML = '<div class="empty"><b>' + esc(t('a_none')) + '</b></div>'; return; }
    var cashPct = sum.total ? Math.round(sum.cash.total / sum.total * 100) : 0, upiPct = 100 - cashPct;
    var maxType = sum.types.length ? sum.types[0].total : 1;
    var typeBars = sum.types.map(function (x) {
      var name = x.type === 'other' ? t('type_other') : t('type_' + x.type);
      return '<div class="hbar"><div class="t"><span>' + esc(name) + ' <small style="color:var(--muted)">(' + x.n + ')</small></span><span>' + esc(C.fmtINR(x.total)) + '</span></div>' +
        '<div class="track"><i style="width:' + Math.max(3, Math.round(x.total / maxType * 100)) + '%"></i></div></div>';
    }).join('');
    var maxTop = sum.top.length ? sum.top[0].total : 1;
    var topBars = sum.top.map(function (x) {
      return '<div class="hbar"><div class="t"><span>' + esc(x.name) + ' <small style="color:var(--muted)">(' + x.n + ')</small></span><span>' + esc(C.fmtINR(x.total)) + '</span></div>' +
        '<div class="track"><i style="width:' + Math.max(3, Math.round(x.total / maxTop * 100)) + '%"></i></div></div>';
    }).join('');
    var daysDesc = sum.days.slice().reverse(), shown = daysDesc.slice(0, ana.dailyLimit);
    var rows = shown.map(function (d) {
      return '<tr><td>' + C.fmtDate(d.date) + '</td><td class="n">' + esc(C.fmtAmount(d.cash)) + '</td><td class="n">' + esc(C.fmtAmount(d.upi)) + '</td><td class="n"><b>' + esc(C.fmtAmount(d.total)) + '</b></td></tr>';
    }).join('');
    body.innerHTML =
      '<div class="kpis"><div class="kpi wide"><div class="k">' + esc(t('a_collected')) + '</div><div class="v">' + esc(C.fmtINR(sum.total)) + '</div></div>' +
      '<div class="kpi"><div class="k">' + esc(t('a_count')) + '</div><div class="v">' + sum.count + '</div></div>' +
      '<div class="kpi"><div class="k">' + esc(t('a_avg')) + '</div><div class="v">' + esc(C.fmtINR(sum.average)) + '</div></div></div>' +

      '<div class="card"><h3>' + esc(t('a_by_mode')) + '</h3>' +
      '<div class="splitbar"><i class="c-cash" style="width:' + cashPct + '%"></i><i class="c-upi" style="width:' + upiPct + '%"></i></div>' +
      '<div class="legend">' +
      '<div class="li"><i class="dot c-cash"></i><span class="nm">' + esc(t('cash')) + '</span><span class="vv"><b>' + esc(C.fmtINR(sum.cash.total)) + '</b><small>' + sum.cash.n + ' · ' + cashPct + '%</small></span></div>' +
      '<div class="li"><i class="dot c-upi"></i><span class="nm">' + esc(t('upi')) + '</span><span class="vv"><b>' + esc(C.fmtINR(sum.upi.total)) + '</b><small>' + sum.upi.n + ' · ' + upiPct + '%</small></span></div>' +
      '</div></div>' +

      '<div class="card"><h3>' + esc(t('a_by_type')) + '</h3>' + typeBars + '</div>' +
      '<div class="card"><h3>' + esc(t('a_trend')) + '</h3>' + trendHTML(sum) + '</div>' +
      '<div class="card"><h3>' + esc(t('a_daily')) + '</h3><table class="tbl"><thead><tr><th>' + esc(t('date')) + '</th><th class="n">' + esc(t('cash')) + '</th><th class="n">' + esc(t('upi')) + '</th><th class="n">' + esc(t('total')) + '</th></tr></thead><tbody>' + rows +
      '</tbody></table>' + (daysDesc.length > ana.dailyLimit ? '<button class="btn alt small mt" id="a-more">' + esc(t('show_more')) + '</button>' : '') + '</div>' +
      '<div class="card"><h3>' + esc(t('a_top')) + '</h3>' + topBars + '</div>';
    var more = $('a-more');
    if (more) more.addEventListener('click', function () { ana.dailyLimit += 15; renderAnalytics(); });
  }
  function bindAnalytics() {
    renderAnalytics();
    $('a-presets').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-preset]'); if (!b) return;
      ana.preset = b.dataset.preset; ana.dailyLimit = 10;
      [].forEach.call($('a-presets').querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
      $('a-panel').style.display = ana.preset === 'custom' ? 'block' : 'none';
      renderAnalytics();
    });
    function ch() { ana.from = $('an-from').value; ana.to = $('an-to').value; renderAnalytics(); }
    $('an-from').addEventListener('change', ch); $('an-to').addEventListener('change', ch);
  }

  /* ---------------- DATA: export / backup / settings ---------------- */
  function viewData() {
    var s = store.settings, lb = store.meta.lastBackup;
    var lastText = lb ? C.fmtDate(C.ymd(new Date(lb))) : t('b_never');
    var langs = ['mr', 'kn', 'en'];
    var setFields = langs.map(function (l) {
      return '<div class="grid2"><div class="field"><label for="s-n-' + l + '">' + esc(t('s_name')) + ' (' + esc(T[l].langName) + ')</label><input type="text" id="s-n-' + l + '" value="' + esc(s.templeName[l]) + '"></div>' +
        '<div class="field"><label for="s-p-' + l + '">' + esc(t('s_place')) + ' (' + esc(T[l].langName) + ')</label><input type="text" id="s-p-' + l + '" value="' + esc(s.place[l]) + '"></div></div>';
    }).join('');
    return '' +
      '<div class="card"><h2>' + esc(t('x_title')) + '</h2><p class="hint">' + esc(t('x_hint')) + '</p>' +
      '<div class="seg" id="x-mode"><button data-m="day" class="' + (xp.mode === 'day' ? 'on' : '') + '">' + esc(t('x_day')) + '</button><button data-m="range" class="' + (xp.mode === 'range' ? 'on' : '') + '">' + esc(t('x_range')) + '</button></div>' +
      '<div class="mt" id="x-day" style="display:' + (xp.mode === 'day' ? 'block' : 'none') + '"><div class="field"><label for="x-d">' + esc(t('date')) + '</label><input type="date" id="x-d" value="' + xp.day + '"></div></div>' +
      '<div class="mt" id="x-range" style="display:' + (xp.mode === 'range' ? 'block' : 'none') + '"><div class="grid2"><div class="field"><label for="x-f">' + esc(t('from')) + '</label><input type="date" id="x-f" value="' + xp.from + '"></div>' +
      '<div class="field"><label for="x-t">' + esc(t('to')) + '</label><input type="date" id="x-t" value="' + xp.to + '"></div></div></div>' +
      '<button class="btn" id="x-go">' + esc(t('x_btn')) + '</button></div>' +

      '<div class="card"><h2>' + esc(t('b_title')) + '</h2><p class="hint">' + esc(t('b_hint')) + '</p>' +
      '<p class="hint">' + esc(t('imp_tip')) + '</p>' +
      '<p class="hint"><b>' + esc(t('b_last')) + ':</b> ' + esc(lastText) + ' · ' + store.donations.length + ' ' + esc(t('records')) + '</p>' +
      '<div class="stack"><button class="btn" id="b-export">' + esc(t('b_export')) + '</button>' +
      '<button class="btn alt" id="b-import">' + esc(t('b_import')) + '</button></div></div>' +

      '<div class="card"><h2>' + esc(t('s_title')) + '</h2>' + setFields +
      '<div class="field"><label for="s-operator">' + esc(t('s_operator')) + '</label><input type="text" id="s-operator" maxlength="60" value="' + esc(s.operator || '') + '" autocomplete="off"></div>' +
      '<div class="field"><label for="s-contact">' + esc(t('s_contact')) + '</label><input type="text" id="s-contact" maxlength="60" value="' + esc(s.contact || '') + '" autocomplete="off"></div>' +
      '<div class="field"><label for="s-phone">' + esc(t('s_phone')) + '</label><input type="text" inputmode="tel" id="s-phone" maxlength="20" value="' + esc(s.phone || '') + '"></div>' +
      '<div class="field"><label for="s-prefix">' + esc(t('s_prefix')) + '</label><input type="text" id="s-prefix" maxlength="4" value="' + esc(s.prefix) + '" autocapitalize="characters"><p class="hint">' + esc(t('s_prefix_hint')) + '</p></div>' +
      '<button class="btn" id="s-save">' + esc(t('s_save')) + '</button></div>';
  }

  function bindData() {
    $('x-mode').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-m]'); if (!b) return;
      xp.mode = b.dataset.m;
      [].forEach.call($('x-mode').querySelectorAll('button'), function (x) { x.classList.toggle('on', x === b); });
      $('x-day').style.display = xp.mode === 'day' ? 'block' : 'none';
      $('x-range').style.display = xp.mode === 'range' ? 'block' : 'none';
    });
    $('x-d').addEventListener('change', function (e) { xp.day = e.target.value; });
    $('x-f').addEventListener('change', function (e) { xp.from = e.target.value; });
    $('x-t').addEventListener('change', function (e) { xp.to = e.target.value; });
    $('x-go').addEventListener('click', function (e) {
      var from = xp.mode === 'day' ? xp.day : xp.from, to = xp.mode === 'day' ? xp.day : xp.to;
      if (!C.isValidYMD(from) || !C.isValidYMD(to)) { toast(t('err_date')); return; }
      if (from > to) { var x = from; from = to; to = x; }
      exportExcel(C.filterDonations(store.donations, { from: from, to: to }), from, to, e.currentTarget);
    });
    $('b-export').addEventListener('click', function (e) { exportBackup(e.currentTarget); });
    $('b-import').addEventListener('click', startImport);
    $('s-save').addEventListener('click', saveSettings);
  }

  async function exportExcel(list, from, to, btn) {
    if (!list.length) { toast(t('x_none')); return; }
    busy(btn, true);
    try {
      var labels = {
        sr: t('x_sr'), receipt: t('receipt_no'), date: t('date'), name: t('donor_name'), type: t('donation_type'),
        amount: t('amount'), mode: t('payment_mode'), words: t('x_words'), total: t('total'),
        title: t('x_report') + ' - ' + store.settings.templeName[lang] + ', ' + store.settings.place[lang],
        period: t('a_period'), item: t('x_item'), count: t('x_count'), byType: t('a_by_type'), daily: t('a_daily'),
        sheetData: t('x_sheet_data'), sheetSummary: t('x_sheet_sum'),
        mobile: t('x_mobile'), operator: t('operator'), byOperator: t('x_by_operator'), noOperator: '-'
      };
      var bytes = C.buildDonationsWorkbook(list, labels, typeLabel, modeLabel, periodText(from, to));
      var name = (from && to) ? (from === to ? 'Donations_' + from : 'Donations_' + from + '_to_' + to) : 'Donations_All_' + C.todayStr();
      await saveFile(name + '.xlsx', bytes, XLSX_MIME);
    } catch (e) { toast(t('share_failed')); }
    finally { busy(btn, false); }
  }

  async function exportBackup(btn) {
    busy(btn, true);
    try {
      var ok = await saveFile('DattaMandir_Backup_' + fileTag() + C.todayStr() + '.json', C.utf8(C.makeBackup(store)), 'application/json');
      if (ok) { store.meta.lastBackup = new Date().toISOString(); persist(); toast(t('b_exported')); }
    } catch (e) { toast(t('share_failed')); }
    finally { busy(btn, false); if (tab === 'data') render(); }
  }

  /* ---------------- import: one backup file, or many files from several operators ---------------- */
  function readWebFile(f) {
    return new Promise(function (resolve) {
      var rd = new FileReader();
      rd.onload = function () { resolve({ name: f.name, text: String(rd.result) }); };
      rd.onerror = function () { resolve({ name: f.name, error: 'read error' }); };
      rd.readAsText(f);
    });
  }
  function webPickFiles() { // fallback: the WebView's own file chooser
    return new Promise(function (resolve) {
      var inp = $('filePick');
      inp.multiple = true; inp.value = '';
      inp.onchange = function () {
        var list = [].slice.call(inp.files || []);
        Promise.all(list.map(readWebFile)).then(function (arr) { inp.value = ''; resolve(arr); });
      };
      inp.click();
    });
  }
  async function pickBackupFiles() {
    var BP = plugin('BackupPicker');
    if (isNative() && BP) {
      try {
        var res = await BP.pick();
        return (res && res.files) || [];
      } catch (e) {
        if (!/not implemented|unimplemented/i.test(String(e && (e.message || e)))) throw e;
      }
    }
    return webPickFiles();
  }
  async function startImport() {
    var files;
    try { files = await pickBackupFiles(); }
    catch (e) { toast(t('imp_picker_failed') + ': ' + String(e && (e.message || e))); return; }
    if (files && files.length) showImport(files);
  }

  function showImport(files) {
    var tmp = JSON.parse(JSON.stringify(store)); // dry run on a copy, so the numbers shown are exactly what will happen
    var rows = [], valid = [];
    files.forEach(function (f) {
      var p = (f.text != null) ? C.parseBackup(f.text) : { ok: false };
      if (!p.ok) { rows.push({ name: f.name, bad: true }); return; }
      var r = C.applyImport(tmp, p, 'merge');
      valid.push(p);
      rows.push({ name: f.name, operator: p.operator, n: p.donations.length, r: r, skipped: p.skipped });
    });
    var tot = { added: 0, updated: 0, same: 0 };
    rows.forEach(function (x) { if (!x.bad) { tot.added += x.r.added; tot.updated += x.r.updated; tot.same += x.r.same; } });
    var clashes = C.countReceiptClashes(tmp.donations);
    var cell = 'padding:8px 0;border-bottom:1px dashed var(--line)';
    var list = rows.map(function (x) {
      if (x.bad) return '<div style="' + cell + '"><b style="word-break:break-all">' + esc(x.name) + '</b><div style="color:var(--danger);font-size:14px">' + esc(t('b_bad')) + '</div></div>';
      return '<div style="' + cell + '"><b style="word-break:break-all">' + esc(x.name) + '</b><div style="color:var(--muted);font-size:14px">' +
        (x.operator ? esc(x.operator) + ' · ' : '') + x.n + ' ' + esc(t('entries')) + ' → ' + x.r.added + ' ' + esc(t('b_new')) + ', ' + x.r.updated + ' ' + esc(t('b_upd')) + ', ' + x.r.same + ' ' + esc(t('b_dup')) +
        (x.skipped ? ', ' + x.skipped + ' ' + esc(t('imp_skipped')) : '') + '</div></div>';
    }).join('');
    var armed = false;
    var html = '<h2>' + esc(t('b_import_title')) + '</h2>' +
      '<p class="hint">' + esc(t('imp_summary').replace('{ok}', valid.length).replace('{n}', files.length)) + '</p>' + list;
    if (valid.length) {
      html += '<div class="sumstrip mt"><div><div class="sm">' + esc(t('total')) + '</div><div class="big">' + tot.added + ' ' + esc(t('b_new')) + '</div>' +
        '<div class="sm">' + tot.updated + ' ' + esc(t('b_upd')) + ' · ' + tot.same + ' ' + esc(t('b_dup')) + '</div></div></div>';
      if (clashes) html += '<div class="banner">' + esc(t('imp_clash').replace('{n}', clashes)) + '</div>';
      html += '<div class="stack"><button class="btn" id="i-merge">' + esc(t('imp_merge_all')) + '</button>' +
        (valid.length === 1 ? '<button class="btn danger" id="i-replace">' + esc(t('b_replace')) + '</button>' : '') +
        '<button class="btn alt" id="i-cancel">' + esc(t('cancel')) + '</button></div>';
    } else {
      html += '<div class="stack mt"><button class="btn alt" id="i-cancel">' + esc(t('close')) + '</button></div>';
    }
    openSheet(html, function () {
      $('i-cancel').addEventListener('click', closeSheet);
      var m = $('i-merge');
      if (m) m.addEventListener('click', function () {
        var added = 0, updated = 0, same = 0;
        valid.forEach(function (p) { var r = C.applyImport(store, p, 'merge'); added += r.added; updated += r.updated; same += r.same; });
        persist(); closeSheet();
        toast(t('b_done_merge') + ': ' + added + ' ' + t('b_new') + ', ' + updated + ' ' + t('b_upd') + ', ' + same + ' ' + t('b_dup'));
        render();
      });
      var rp = $('i-replace');
      if (rp) rp.addEventListener('click', function () {
        if (!armed) { armed = true; rp.textContent = t('b_confirm_replace'); return; }
        C.applyImport(store, valid[0], 'replace'); persist(); closeSheet(); toast(t('b_done_replace')); render();
      });
    });
  }

  function saveSettings() {
    var s = { templeName: {}, place: {}, prefix: $('s-prefix').value, phone: $('s-phone').value, contact: $('s-contact').value, operator: $('s-operator').value };
    ['mr', 'kn', 'en'].forEach(function (l) { s.templeName[l] = $('s-n-' + l).value; s.place[l] = $('s-p-' + l).value; });
    store.settings = C.normalizeStore({ settings: s }).settings;
    persist(); renderHeader(); toast(t('s_saved'));
  }

  /* ---------------- files shared into the app ---------------- */
  var incomingBusy = false;
  async function checkIncoming() {
    var BP = plugin('BackupPicker');
    if (!isNative() || !BP || !BP.takeIncoming || incomingBusy) return;
    incomingBusy = true;
    try {
      var res = await BP.takeIncoming();
      var files = (res && res.files) || [];
      if (files.length) { tab = 'data'; closeSheet(); render(); window.scrollTo(0, 0); showImport(files); }
    } catch (e) { }
    incomingBusy = false;
  }

  /* ---------------- boot ---------------- */
  render();
  cleanupWa(0);
  checkIncoming();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  var AppPlugin = plugin('App');
  if (AppPlugin && AppPlugin.addListener) {
    AppPlugin.addListener('appStateChange', function (st) { if (st && st.isActive) { cleanupWa(WA_KEEP_MS); checkIncoming(); } });
    var BPl = plugin('BackupPicker');
    if (BPl && BPl.addListener) BPl.addListener('incomingFiles', function () { checkIncoming(); });
    AppPlugin.addListener('backButton', function () {
      if (sheetOpen) closeSheet();
      else if (tab !== 'add') go('add');
      else if (AppPlugin.exitApp) AppPlugin.exitApp();
    });
  }
})();
