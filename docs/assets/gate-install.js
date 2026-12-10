/* Gate install page: which gate you are doing (1 or 2), part B (get that gate's light address) and the pair button
   in part C. The address comes from the light itself, over a USB-to-serial adapter, or is typed by hand. It is kept
   in this browser, one per gate. Pairing sends "pair <address>" to the gate controller over its USB serial port.
   The serial work is done by serial-helper.js, which is loaded only when a button needs it. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var show = $('gaddr-show'), input = $('gaddr-input'), msgEl = $('gaddr-msg'), readBtn = $('gaddr-read');
  var pairBox = $('gpair-box'), pairBtn = $('gpair-btn'), pairMsg = $('gpair-msg'), pairNote = $('gpair-note');
  if (!show || !input || !pairBtn) return;
  pairNote.removeAttribute('data-t');           // written here, in the right language

  var KEY_MAC = 'detbmx-gate-mac-', KEY_PICK = 'detbmx-gate-pick';
  var gate = 1;
  var macs = { 1: null, 2: null };
  var busy = false;
  var aMsg = { key: '', vars: null, kind: '' }, pMsg = { key: '', vars: null, kind: '' }, pDone = false;

  // "a4-cf-12-9b-7e-01" -> "A4:CF:12:9B:7E:01"; null when it is not twelve hex digits
  function parseMac(text) {
    var m = /^\s*([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})[:-]?([0-9A-Fa-f]{2})\s*$/.exec(String(text || ''));
    return m ? m.slice(1, 7).join(':').toUpperCase() : null;
  }

  var helper = null;
  function loadHelper() {
    if (!helper) helper = import(new URL('assets/serial-helper.js', document.baseURI).href);
    return helper;
  }

  function setA(key, kind, vars) { aMsg = { key: key, vars: vars || null, kind: kind || '' }; renderA(); }
  function setP(key, kind, vars) { pMsg = { key: key, vars: vars || null, kind: kind || '' }; renderP(); }
  function renderA() {
    msgEl.textContent = aMsg.key ? t(aMsg.key, aMsg.vars) : '';
    msgEl.className = 'msg' + (aMsg.kind ? ' ' + aMsg.kind : '');
  }
  function renderP() {
    var mac = macs[gate];
    pairMsg.textContent = pMsg.key ? t(pMsg.key, pMsg.vars) : '';
    pairMsg.className = 'msg' + (pMsg.kind ? ' ' + pMsg.kind : '');
    pairNote.textContent = pDone ? t('g_pairNote') : (mac ? t('g_pairReady', { mac: mac }) : t('g_pairLocked'));
    pairNote.className = 'small' + (mac ? '' : ' warn');
  }

  function render() {
    var mac = macs[gate];
    show.textContent = mac || '— : — : — : — : — : —';
    show.setAttribute('data-empty', mac ? '' : '1');
    if (mac && document.activeElement !== input) input.value = mac;
    if (!mac && document.activeElement !== input) input.value = '';
    pairBox.classList.toggle('locked', !mac);
    pairBtn.disabled = !mac || busy;
    readBtn.disabled = busy;
    document.querySelectorAll('[data-gpick]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-gpick')) === String(gate) ? 'true' : 'false');
    });
    renderA();
    renderP();
  }

  function saveMac(n, mac) {
    macs[n] = mac;
    try { if (mac) localStorage.setItem(KEY_MAC + n, mac); else localStorage.removeItem(KEY_MAC + n); } catch (e) {}
  }

  // the ticks of the step cards belong to one gate: they follow the pick. n is the gate the action was started for.
  function step(letter, on, n) {
    if (!App.Steps || (n && n !== gate)) return;
    App.Steps.mark('gate', letter, on);
  }

  function pick(n) {
    gate = n === 2 ? 2 : 1;
    if (App.Steps) App.Steps.scope('gate', 'gate' + gate);
    try { localStorage.setItem(KEY_PICK, String(gate)); } catch (e) {}
    pDone = false; pMsg = { key: '', vars: null, kind: '' };
    aMsg = macs[gate] ? { key: 'g_aSaved', vars: { n: gate, mac: macs[gate] }, kind: 'good' } : { key: '', vars: null, kind: '' };
    input.value = macs[gate] || '';
    render();
  }

  // ---------- opening the serial port ----------
  function openPort() {
    var port;
    return navigator.serial.requestPort().then(function (p) {
      port = p;
      return port.open({ baudRate: 115200 });
    }).then(function () {
      var ctl = port.setSignals ? port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(function () {}) : null;
      return Promise.resolve(ctl);
    }).then(function () { return loadHelper(); }).then(function (H) {
      return { port: port, H: H, transport: H.openSerial(port) };
    }, function (e) {
      if (port) port.close().catch(function () {});
      throw e;
    });
  }
  function isCancel(e) { return e && e.name === 'NotFoundError'; }

  // ---------- B: the address, from the light ----------
  function readFromLight() {
    if (busy) return Promise.resolve();
    if (!navigator.serial) { setA('g_aNoSerial', 'bad'); return Promise.resolve(); }
    var n = gate, link = null;
    busy = true; render();
    return openPort().then(function (c) {
      link = c;
      setA('g_aReading', '');
      return c.H.readLightMac(c.transport, { timeoutMs: 30000 });
    }).then(function (mac) {
      if (mac) { saveMac(n, mac); setA('g_aGot', 'good', { mac: mac, n: n }); step('B', true, n); } else setA('g_aNone', 'bad');
    }).catch(function (e) {
      if (isCancel(e)) setA('g_aCancel', '');
      else if (link) setA('g_aNone', 'bad');
      else setA('g_aBusy', 'bad');
    }).then(function () {
      return link ? link.transport.close().catch(function () {}) : null;
    }).then(function () { busy = false; render(); });
  }

  // ---------- D: tell the controller which light is its own ----------
  function pair() {
    var n = gate, mac = macs[n];
    if (busy || !mac) return Promise.resolve();
    if (!navigator.serial) { setP('g_aNoSerial', 'bad'); return Promise.resolve(); }
    var link = null;
    pDone = false;
    busy = true; render();
    return openPort().then(function (c) {
      link = c;
      setP('g_pSending', '');
      return c.H.pairGate(c.transport, mac, {
        onProgress: function (what) { if (what === 'waiting-for-light') setP('g_pWaitLight', ''); else setP('g_pSending', ''); }
      });
    }).then(function (r) {
      if (r.status === 'connected') { pDone = true; setP('g_pConnected', 'good', { mac: mac }); step('D', true, n); }
      else if (r.status === 'saved') { pDone = true; setP('g_pSavedOnly', 'warn', { mac: mac }); }
      else if (r.status === 'rejected') setP('g_pRejected', 'bad');
      else setP('g_pNoAnswer', 'bad');
    }).catch(function (e) {
      if (isCancel(e)) setP('g_pCancel', '');
      else if (link) setP('g_pNoAnswer', 'bad');
      else setP('g_aBusy', 'bad');
    }).then(function () {
      return link ? link.transport.close().catch(function () {}) : null;
    }).then(function () { busy = false; render(); });
  }

  // ---------- wiring ----------
  document.querySelectorAll('[data-gpick]').forEach(function (b) {
    b.addEventListener('click', function () { pick(Number(b.getAttribute('data-gpick'))); });
  });
  readBtn.addEventListener('click', readFromLight);
  pairBtn.addEventListener('click', pair);

  input.addEventListener('input', function () {
    var v = input.value.toUpperCase().replace(/[^0-9A-F:\-. ]/g, '');
    if (v !== input.value) input.value = v;
    var digits = v.replace(/[^0-9A-F]/g, '');
    var mac = parseMac(v);
    if (mac && digits.length === 12) {
      saveMac(gate, mac); pDone = false; pMsg = { key: '', vars: null, kind: '' };
      setA('g_aSaved', 'good', { n: gate, mac: mac });
      step('B', true, gate);
      render();
    } else if (digits.length >= 12) {
      saveMac(gate, null);
      step('B', false, gate);
      setA('g_aBad', 'bad'); render();
    } else if (macs[gate]) {                  // started changing a saved address
      saveMac(gate, null); pDone = false;
      step('B', false, gate);
      aMsg = { key: '', vars: null, kind: '' };
      render();
    } else {
      aMsg = { key: '', vars: null, kind: '' };
      renderA();
    }
  });
  input.addEventListener('blur', function () { if (macs[gate]) input.value = macs[gate]; });

  // ---------- start ----------
  [1, 2].forEach(function (n) {
    try { macs[n] = parseMac(localStorage.getItem(KEY_MAC + n)); } catch (e) {}
  });
  try { gate = localStorage.getItem(KEY_PICK) === '2' ? 2 : 1; } catch (e) {}
  if (macs[gate]) aMsg = { key: 'g_aSaved', vars: { n: gate, mac: macs[gate] }, kind: 'good' };
  if (App.Steps) App.Steps.scope('gate', 'gate' + gate);
  App.onLang(render);
  render();

  App.gateInstall = {
    gate: function () { return gate; },
    pick: pick,
    mac: function (n) { return macs[n || gate]; },
    setMac: function (n, mac) { saveMac(n, parseMac(mac)); render(); },
    readFromLight: readFromLight,
    pair: pair,
    busy: function () { return busy; }
  };
})();
