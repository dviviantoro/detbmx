/* Gate controller, "Load programs", parts B and C: get the light indicator's address, then build the gate
   controller installer with that address inside. The address comes from the light itself (it prints
   "[BOOT] light indicator, MAC …" on USB) or is typed by hand, and is remembered in this browser until the next
   light is loaded, so that no controller is given the light of the one before. The installer is the usual one
   plus three extra files, made on the spot: the light's address (peer.js), the auto sleep time (idle-ui.js) and the
   random wait before "go" (gate-wait-ui.js), and the controller's name and hotspot for updates (net-ui.js). There can be any number of gates: A, B, C for each. */
(function () {
  'use strict';
  var App = window.DetBMX, Peer = App && App.Peer, Idle = App && App.Idle, GW = App && App.GateWait;
  if (!App || !Peer) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'detbmx-gate-light';

  var show = $('gaddr-show'), input = $('gaddr-input'), msgEl = $('gaddr-msg'), readBtn = $('gaddr-read');
  var ctrlBtn = $('ctrl-btn'), ctrlAfter = $('ctrl-after'), ctrlInstall = $('ctrl-install');
  if (!show || !ctrlInstall) return;
  ctrlAfter.removeAttribute('data-t');       // this line is written here, in the right language

  function step(letter, on) { if (App.Steps) App.Steps.mark('gate', letter, on); }

  var mac = null, manifestReady = false, urls = [], buildToken = 0, reading = false;
  var msg = { key: '', vars: null, kind: '' };

  function setMsg(key, kind, vars) { msg = { key: key, vars: vars || null, kind: kind || '' }; renderMsg(); }
  function renderMsg() {
    msgEl.textContent = msg.key ? t(msg.key, msg.vars) : '';
    msgEl.className = 'msg' + (msg.kind ? ' ' + msg.kind : '');
  }

  function render() {
    var txt = mac ? Peer.formatMac(mac) : '— : — : — : — : — : —';
    show.textContent = txt;
    show.setAttribute('data-empty', mac ? '' : '1');
    if (mac && document.activeElement !== input) input.value = txt;
    if (!mac && document.activeElement !== input) input.value = '';
    var ready = !!mac && manifestReady && !netBad();
    ctrlBtn.disabled = !ready;
    readBtn.disabled = reading;
    ctrlAfter.textContent = mac ? (waitBad() ? t('g_s4WaitBad') : netBad() ? t(App.NetChoice.wrongKey() || 'net_badName') : t('g_s4Ready', { mac: Peer.formatMac(mac) })) : t('g_s4Locked');
    ctrlAfter.className = 'after' + (ready ? ' ok' : '');
    renderMsg();
  }

  // The random wait the page asks for: null when the two fields hold a wrong wait. Without the fields: no wait file.
  function waitChoice() { return GW && App.GateWaitChoice ? App.GateWaitChoice.get() : undefined; }
  function waitBad() { return waitChoice() === null; }

  // The board's name and hotspot (net-ui.js): null while what is typed there is wrong. Without them: no update mode.
  function netChoice() { return App.NetChoice ? App.NetChoice.get('gate') : undefined; }
  function netBad() { return netChoice() === null; }

  function revokeOld() { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; }

  // The controller's manifest = gate-controller.json + a 4 KB file with the light's address, as blob: addresses.
  function buildManifest() {
    var token = ++buildToken;
    manifestReady = false;
    render();
    if (!mac || waitBad() || netBad()) return Promise.resolve();   // no address, a wrong wait or a wrong hotspot: the install stays locked
    var base = new URL('firmware/gate-controller.json', document.baseURI).href;
    var bytes = mac.slice(), sleepMin = Idle && App.IdleChoice ? App.IdleChoice.get('gate') : null;
    return fetch(base).then(function (r) { if (!r.ok) throw new Error('gate-controller.json ' + r.status); return r.json(); }).then(function (json) {
      if (token !== buildToken) return;
      revokeOld();
      var img = URL.createObjectURL(new Blob([Peer.buildLightImage(bytes)], { type: 'application/octet-stream' }));
      var man = Peer.buildManifest(json, base, img);
      man.version = (json.version || '') + ' · light ' + Peer.formatMac(bytes);
      if (sleepMin) {
        var idleImg = URL.createObjectURL(new Blob([Idle.buildImage(sleepMin)], { type: 'application/octet-stream' }));
        Idle.addPart(man, idleImg);
        man.version += ' · sleep ' + Idle.describe(sleepMin);
        urls.push(idleImg);
      }
      var wait = waitChoice();
      if (wait) {
        var waitImg = URL.createObjectURL(new Blob([GW.buildImage(wait)], { type: 'application/octet-stream' }));
        GW.addPart(man, waitImg);
        man.version += ' · wait ' + GW.describe(wait);
        urls.push(waitImg);
      }
      var net = netChoice();
      if (net && App.Net) {
        var netImg = URL.createObjectURL(new Blob([App.Net.buildImage(net, 'gate')], { type: 'application/octet-stream' }));
        App.Net.addPart(man, netImg);
        man.version += ' · ' + App.Net.describe(net);
        urls.push(netImg);
      }
      var mu = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/json' }));
      urls.push(img, mu);
      ctrlInstall.manifest = mu;
      ctrlInstall.setAttribute('manifest', mu);
      manifestReady = true;
      render();
    }).catch(function (e) {
      if (window.console) console.warn('gate controller installer not ready:', e && e.message);
    });
  }

  function setMac(bytes) {
    mac = bytes;
    try { localStorage.setItem(KEY, Peer.formatMac(bytes)); } catch (e) {}
    return buildManifest();
  }
  function drop() {                          // no address any more: the controller installer is locked again
    mac = null; manifestReady = false; buildToken++;
    try { localStorage.removeItem(KEY); } catch (e) {}
  }
  function got(bytes) {
    setMsg('g_aGot', 'good', { mac: Peer.formatMac(bytes) });
    step('B', true);
    return setMac(bytes);
  }

  // ---------- B: the address, from the light ----------
  function loadHelper() { return import(new URL('assets/serial-helper.js', document.baseURI).href); }

  function readFromLight() {
    if (reading) return Promise.resolve();
    if (!navigator.serial) { setMsg('g_aNoSerial', 'bad'); return Promise.resolve(); }
    var port = null, transport = null, H = null;
    reading = true; render();
    return navigator.serial.requestPort().then(function (p) {
      port = p;
      return port.open({ baudRate: 115200 });
    }).then(function () {
      return port.setSignals ? port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(function () {}) : null;
    }).then(loadHelper).then(function (helper) {
      H = helper;
      transport = H.openSerial(port);
      setMsg('g_aReading', '');
      return H.readLightMac(transport, { timeoutMs: 30000 });
    }).then(function (found) {
      var bytes = found && Peer.parseMac(found);
      if (bytes) return got(bytes);
      setMsg('g_aNone', 'bad');
    }).catch(function (e) {
      if (e && e.name === 'NotFoundError') setMsg('g_aCancel', '');
      else setMsg(transport ? 'g_aNone' : 'g_aBusy', 'bad');
    }).then(function () {
      if (transport) return transport.close().catch(function () {});
      if (port) return port.close().catch(function () {});
    }).then(function () { reading = false; render(); });
  }
  readBtn.addEventListener('click', readFromLight);

  // ---------- typing it ----------
  input.addEventListener('input', function () {
    var v = input.value.toUpperCase().replace(/[^0-9A-F:\-. ]/g, '');
    if (v !== input.value) input.value = v;
    var digits = v.replace(/[^0-9A-F]/g, '');
    var bytes = Peer.parseMac(v);
    if (bytes) {
      setMsg('g_aSaved', 'good', { mac: Peer.formatMac(bytes) });
      step('B', true);
      setMac(bytes);
    } else if (digits.length >= 12) {
      setMsg('g_aBad', 'bad');
      step('B', false);
      drop(); render();
    } else if (mac) {                        // started changing a saved address
      step('B', false);
      drop();
      setMsg('', '');
      render();
    } else {
      setMsg('', '');
    }
  });
  input.addEventListener('blur', function () { if (mac) input.value = Peer.formatMac(mac); });

  // ---------- the next gate ----------
  function forget() {
    drop();
    input.value = '';
    setMsg('', '');
    render();
  }
  if (App.Steps) {
    App.Steps.on('gate', {
      // a light was just loaded: it may be another gate's, so its address is asked again
      loaded: function (letter) { if (letter === 'A') { step('B', false); step('C', false); forget(); } },
      reset: forget
    });
  }

  // ---------- start ----------
  var saved = null;
  try { saved = Peer.parseMac(localStorage.getItem(KEY)); } catch (e) {}
  if (App.IdleChoice) App.IdleChoice.onChange('gate', function () { buildManifest(); });   // another sleep time: new installer
  if (App.GateWaitChoice) App.GateWaitChoice.onChange(function () { buildManifest(); });   // another random wait: new installer
  if (App.NetChoice) App.NetChoice.onChange(function () { buildManifest(); });             // another name or hotspot: new installer
  App.onLang(render);
  if (saved) { setMsg('g_aSaved', 'good', { mac: Peer.formatMac(saved) }); setMac(saved); } else render();

  App.gateInstall = {
    getMac: function () { return mac; }, ready: function () { return manifestReady; }, setMac: setMac, got: got,
    forget: forget, readFromLight: readFromLight
  };
})();
