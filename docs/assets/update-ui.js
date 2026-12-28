/* The Update pages (#update for the timer set, #gate-update for the gate set): updating a board that already has a program,
   with no cable. A card per kind of board:
     - the technical settings (sleep time; the random wait of the gate controller; the range of the checkpoint). They go into
       every update file, unless the person unticks them. The first values are the ones of the USB pages;
     - the basic settings (a new name, a new hotspot, the partner's address), hidden at first: they change who the board is,
       and a wrong value can cut it off from the hotspot. The button that opens them first shows a warning in a pop-up, and
       the form opens only if the person says yes. An empty field keeps what the board has, so a file made with the form left
       empty changes none of them. Nothing is typed there by default and none of it is remembered (it holds a password);
     - "Download the update file": the program that is published on this website (firmware/ota/<kind>.bin) with a header in
       front of it that carries the settings (bundle.js, lib/board_update/board_bundle.h). It is made here in the browser,
       and checked against the checksum the website publishes before it is handed over;
     - a link to the board's own page, http://detbmx-<kind>-<number>.local, where the file is sent. The file is sent from
       there (lib/board_update/update_page.h): a page on https cannot send to an http address, and a board on a hotspot has no
       internet of its own. The number typed here is only for the link; it is remembered. */
(function () {
  'use strict';
  var App = window.DetBMX;
  var Net = App && App.Net, Bundle = App && App.Bundle, Idle = App && App.Idle, GateWait = App && App.GateWait, Peer = App && App.Peer;
  if (!App || !Net || !Bundle || !Idle || !GateWait || !Peer) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var NUM_KEY = 'detbmx-ota-number', TECH_KEY = 'detbmx-ota-tech';
  var SLEEP_KEY = { timer: 'detbmx-idle-timer', gate: 'detbmx-idle-gate' };   // idle-ui.js: what the USB page has chosen
  var RANGE_KEY = 'detbmx-settings-2';                                          // pair.js
  var SET_OF = { display: 'timer', checkpoint: 'timer', light: 'gate', gate: 'gate' };

  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

  var saved = read(NUM_KEY) || {};
  var latest = {};     // kind -> the manifest of the program published on this website, once it is read
  var tech = {};       // kind -> the technical settings as typed
  var made = {};       // kind -> what the last download held, to say it again in another language
  var opened = {};     // kind -> the basic settings were opened (after the warning); only then do they count

  function megabytes(n) { return (n / 1048576).toFixed(2); }
  function el(what, kind) { return $('ota-' + what + '-' + kind); }

  // ---- the technical settings: the first values are the USB pages' ----
  function firstValues(kind) {
    var v = { on: true, sleep: Idle.DEFAULT_MINUTES, wmin: String(GateWait.DEFAULT_MIN_MS / 1000), wmax: String(GateWait.DEFAULT_MAX_MS / 1000),
              cmin: String(Peer.DEFAULTS.minCm), cmax: String(Peer.DEFAULTS.maxCm), cpct: '70', cauto: Peer.DEFAULTS.pct === Peer.AUTO };
    try {
      var m = Idle.checkMinutes(localStorage.getItem(SLEEP_KEY[SET_OF[kind]]));
      if (m !== null) v.sleep = m;
    } catch (e) {}
    var r = kind === 'checkpoint' ? read(RANGE_KEY) : null;
    if (r && typeof r === 'object' && !Peer.checkSettings(r)) {
      v.cmin = String(r.minCm); v.cmax = String(r.maxCm);
      v.cauto = Number(r.pct) === Peer.AUTO;
      if (!v.cauto) v.cpct = String(r.pct);
    }
    return v;
  }
  function loadTech() {
    var all = read(TECH_KEY) || {};
    Net.KINDS.forEach(function (kind) {
      var v = firstValues(kind), s = all && typeof all === 'object' ? all[kind] : null;
      if (s && typeof s === 'object') {
        if (typeof s.on === 'boolean') v.on = s.on;
        if (Idle.checkMinutes(s.sleep) !== null) v.sleep = Idle.checkMinutes(s.sleep);
        ['wmin', 'wmax', 'cmin', 'cmax', 'cpct'].forEach(function (k) { if (typeof s[k] === 'string' && s[k].length < 12) v[k] = s[k]; });
        if (typeof s.cauto === 'boolean') v.cauto = s.cauto;
        else if (typeof s.cpct === 'string') v.cauto = false;      // saved before there was an automatic: that share was chosen
      }
      tech[kind] = v;
    });
  }
  function putTech(kind) {
    var v = tech[kind], has = Bundle.HAS[kind];
    el('tech', kind).checked = v.on;
    el('sleep', kind).value = String(v.sleep);
    if (has.wait) { el('wmin', kind).value = v.wmin; el('wmax', kind).value = v.wmax; }
    if (has.range) { el('cmin', kind).value = v.cmin; el('cmax', kind).value = v.cmax; el('cpct', kind).value = v.cpct; el('cauto', kind).checked = v.cauto; }
  }
  function takeTech(kind) {
    var v = tech[kind], has = Bundle.HAS[kind];
    v.on = !!el('tech', kind).checked;
    var m = Idle.checkMinutes(el('sleep', kind).value);
    if (m !== null) v.sleep = m;
    if (has.wait) { v.wmin = el('wmin', kind).value; v.wmax = el('wmax', kind).value; }
    if (has.range) { v.cmin = el('cmin', kind).value; v.cmax = el('cmax', kind).value; v.cpct = el('cpct', kind).value; v.cauto = !!el('cauto', kind).checked; }
    var all = {};
    Net.KINDS.forEach(function (k) { all[k] = tech[k]; });
    write(TECH_KEY, all);
  }

  // ---- what goes into the file ----
  // { error: a words key } or { items: [...], summary: [[words key, variables], ...] (everything in the file),
  //   basic: the part of the summary that is a basic setting }
  function collect(kind) {
    var has = Bundle.HAS[kind], v = tech[kind], items = [], summary = [];
    if (el('tech', kind).checked) {
      items.push(Bundle.sleepItem(v.sleep));
      summary.push(['ota_w_sleep', { x: Idle.describe(v.sleep) }]);
      if (has.wait) {
        var w = GateWait.check(v.wmin, v.wmax);
        if (!w) return { error: 'ota_badWait' };
        items.push(Bundle.waitItem(w.minMs, w.maxMs));
        summary.push(['ota_w_wait', { x: GateWait.describe(w) }]);
      }
      if (has.range) {
        var r = { minCm: v.cmin, maxCm: v.cmax, pct: v.cauto ? String(Peer.AUTO) : v.cpct };
        if (Peer.checkSettings(r)) return { error: 'ota_badRange' };
        items.push(Bundle.rangeItem(v.cmin, v.cmax, r.pct));
        summary.push(v.cauto ? ['ota_w_rangeAuto', { a: Number(v.cmin), b: Number(v.cmax) }]
                             : ['ota_w_range', { a: Number(v.cmin), b: Number(v.cmax), c: Number(v.cpct) }]);
      }
    }
    var basic = [];                                   // what the basic settings of this file change, to be shown
    if (!opened[kind]) return { items: items, summary: summary, basic: basic };
    var numText = el('newnum', kind).value.trim(), ssidText = el('ssid', kind).value, pass = el('pass', kind).value;
    var peerText = has.partner ? el('peer', kind).value.trim() : '', unpair = !!(has.partner && el('unpair', kind).checked), backup = !!el('backup', kind).checked;
    var suffix = numText === '' ? '' : Net.checkSuffix(numText), ssid = ssidText === '' ? '' : Net.checkSsid(ssidText);
    if (suffix === null) return { error: 'net_nameBad' };
    if (ssid === null) return { error: 'net_badSsid' };
    if (ssid === '' && pass !== '') return { error: 'ota_passNoSsid' };
    if (Net.checkPass(pass) === null) return { error: 'net_badPass' };
    var mac = null;
    if (peerText !== '' && !unpair) { mac = Peer.parseMac(peerText); if (!mac) return { error: 'ota_badPeer' }; }
    if (suffix !== '' || ssid !== '') {
      items.push(Bundle.netItem({ suffix: suffix, ssid: ssid, pass: pass, backup: ssid !== '' && backup }));   // a backup only means something with a new hotspot
      if (suffix !== '') basic.push(['ota_w_name', { x: Net.nameFor(kind, suffix) }]);
      if (ssid !== '') { basic.push(['ota_w_ssid', { x: ssid }]); if (backup) basic.push(['ota_w_backup', {}]); }
    }
    if (unpair) { items.push(Bundle.partnerItem(null)); basic.push(['ota_w_unpair', {}]); }
    else if (mac) { items.push(Bundle.partnerItem(mac)); basic.push(['ota_w_peer', { x: Peer.formatMac(mac) }]); }
    return { items: items, summary: summary.concat(basic), basic: basic };
  }

  function list(summary) {
    return summary.length ? summary.map(function (s) { return t(s[0], s[1]); }).join(', ') : t('ota_madeNone');
  }

  // ---- showing it ----
  function showMade(kind) {
    var m = made[kind], out = el('made', kind);
    if (!out) return;
    out.textContent = m ? t('ota_made', { name: m.name, list: list(m.summary) }) : '';
    out.className = 'msg' + (m ? ' good' : '');
  }

  function refreshCard(kind, keepMade) {
    var input = el('num', kind), open = el('open', kind), msg = el('msg', kind), info = el('info', kind), plain = el('plain', kind);
    var suffix = Net.checkSuffix(input.value);
    if (suffix === null) {
      open.removeAttribute('href');
      open.setAttribute('aria-disabled', 'true');
      msg.textContent = t('net_nameBad');
      msg.className = 'msg bad';
    } else {
      var name = Net.nameFor(kind, suffix);
      open.setAttribute('href', 'http://' + name + '.local/');
      open.removeAttribute('aria-disabled');
      msg.textContent = t('ota_address', { name: name });
      msg.className = 'msg';
    }
    var m = latest[kind];
    if (m) {
      info.textContent = t('ota_info', { version: m.version, build: m.build, mb: megabytes(m.size) });
      plain.setAttribute('download', 'detbmx-' + kind + '-' + m.version + '.bin');
    } else {
      info.textContent = t('ota_infoNone');
    }

    // the settings: the fields follow the ticks
    var has = Bundle.HAS[kind], on = !!el('tech', kind).checked;
    ['sleep', 'wmin', 'wmax', 'cmin', 'cmax', 'cpct', 'cauto'].forEach(function (f) { var e = el(f, kind); if (e) e.disabled = !on; });
    if (has.range && el('cauto', kind).checked) el('cpct', kind).disabled = true;      // automatic: there is no share to type
    if (has.partner) el('peer', kind).disabled = !!el('unpair', kind).checked;
    el('basicbox', kind).hidden = !opened[kind];
    el('basic', kind).hidden = !!opened[kind];
    el('backup', kind).disabled = el('ssid', kind).value === '';          // a backup only means something with a new hotspot
    var c = collect(kind), set = el('setmsg', kind), dl = el('dl', kind);
    set.textContent = c.error ? t(c.error) : c.basic.length ? t('ota_willChange', { list: list(c.basic) }) : '';
    set.className = 'msg' + (c.error ? ' bad' : c.basic.length ? ' warn' : '');
    dl.disabled = !!c.error || !m;
    if (!keepMade) made[kind] = null;
    showMade(kind);
  }

  // ---- the file ----
  // Is this what a program's description on the website must look like?
  function goodManifest(kind, m) {
    return !!m && m.kind === kind && typeof m.version === 'string' && m.build > 0 && m.size > 0 && m.file === kind + '.bin' && /^[0-9a-f]{64}$/.test(m.sha256 || '');
  }

  function hex(buffer) {
    return Array.prototype.map.call(new Uint8Array(buffer), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  }

  // What the website says about a program (its size and checksum), read from the server each time it is asked.
  function published(kind) {
    return fetch(new URL('firmware/ota/' + kind + '.json', document.baseURI).href, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (m) { return goodManifest(kind, m) ? m : null; }, function () { return null; });
  }

  function download(kind) {
    var c = collect(kind), out = el('made', kind), m;
    if (!latest[kind] || c.error) return;
    out.textContent = t('ota_working');
    out.className = 'msg';
    // The numbers are read again now: a page that was opened before a new upload still holds the old size and checksum.
    published(kind).then(function (fresh) {
      if (fresh && (fresh.build !== latest[kind].build || fresh.sha256 !== latest[kind].sha256 || fresh.size !== latest[kind].size)) {
        latest[kind] = fresh;
        refreshCard(kind, true);
        out.textContent = t('ota_working');
        out.className = 'msg';
      }
      m = latest[kind];
      return fetch(new URL('firmware/ota/' + m.file, document.baseURI).href, { cache: 'no-store' });
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (buffer) {
      if (buffer.byteLength !== m.size) throw new Error(t('ota_badSize'));
      // The track has no internet: a copy that is not the published one is found here, not there.
      var subtle = typeof crypto !== 'undefined' && crypto.subtle;
      return (subtle ? crypto.subtle.digest('SHA-256', buffer).then(function (d) {
        if (hex(d) !== m.sha256) throw new Error(t('ota_badSum'));
      }) : Promise.resolve()).then(function () { return buffer; });
    }).then(function (buffer) {
      var head = Bundle.header({ kind: kind, size: buffer.byteLength, sha256: m.sha256, items: c.items });
      var blob = new Blob([head, buffer], { type: 'application/octet-stream' });
      var name = Bundle.fileName(kind, m.version), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      made[kind] = { name: name, summary: c.summary };
      showMade(kind);
    }).catch(function (e) {
      out.textContent = t('ota_dlFail', { why: e && e.message ? e.message : String(e) });
      out.className = 'msg bad';
    });
  }

  // ---- start ----
  loadTech();
  Net.KINDS.forEach(function (kind) {
    var input = el('num', kind);
    if (!input) return;
    putTech(kind);
    input.value = Net.checkSuffix(saved[kind]) || '001';
    input.addEventListener('input', function () {
      var s = Net.checkSuffix(input.value);
      if (s !== null) { saved[kind] = s; write(NUM_KEY, saved); }
      refreshCard(kind, true);
    });
    input.addEventListener('blur', function () { var s = Net.checkSuffix(input.value); if (s !== null) input.value = s; });
    var fields = ['tech', 'sleep', 'wmin', 'wmax', 'cmin', 'cmax', 'cpct', 'cauto'];
    fields.forEach(function (f) {
      var e = el(f, kind);
      if (!e) return;
      var go = function () { takeTech(kind); refreshCard(kind); };
      e.addEventListener('input', go);
      e.addEventListener('change', go);
    });
    ['newnum', 'ssid', 'pass', 'backup', 'peer', 'unpair'].forEach(function (f) {
      var e = el(f, kind);
      if (!e) return;
      e.addEventListener('input', function () { refreshCard(kind); });
      e.addEventListener('change', function () { refreshCard(kind); });
    });
    // The basic settings are the dangerous ones: they open only after the warning has been read and accepted.
    el('basic', kind).addEventListener('click', function () {
      if (!window.confirm(t('ota_openConfirm'))) return;
      opened[kind] = true;
      refreshCard(kind, true);
      el('newnum', kind).focus();
    });
    el('dl', kind).addEventListener('click', function () { download(kind); });
    var done = function (m) {
      if (m) latest[kind] = m;
      refreshCard(kind);
    };
    refreshCard(kind);
    published(kind).then(done);
  });
  App.onLang(function () { Net.KINDS.forEach(function (kind) { if (el('num', kind)) refreshCard(kind, true); }); });
})();
