/* Step 2, parts B and C: get the timer's address, then build the checkpoint installer with that address inside.
   The address comes from the timer itself (it prints "DETBMX timer=..." on USB) or is typed by hand, and is
   remembered in this browser. The checkpoint installer is the usual one plus one extra file, made on the spot. */
(function () {
  'use strict';
  var App = window.DetBMX, Peer = App && App.Peer;
  if (!App || !Peer) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'detbmx-timer';

  var show = $('addr-show'), input = $('addr-input'), msgEl = $('addr-msg'), readBtn = $('addr-read');
  var cpBtn = $('cp-btn'), cpAfter = $('cp-after'), cpInstall = $('cp-install');
  if (!show || !cpInstall) return;
  cpAfter.removeAttribute('data-t');        // this line is written here, in the right language

  function step(letter, on) { if (App.Steps) App.Steps.mark('timer', letter, on); }

  var mac = null, manifestReady = false, urls = [], buildToken = 0;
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
    var ready = !!mac && manifestReady;
    cpBtn.disabled = !ready;
    cpAfter.textContent = mac ? t('s3Ready', { mac: Peer.formatMac(mac) }) : t('s3Locked');
    cpAfter.className = 'after' + (ready ? ' ok' : '');
    renderMsg();
  }

  function revokeOld() { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; }

  // The checkpoint's manifest = checkpoint.json + a 4 KB address file, both handed to the installer as blob: addresses.
  function buildManifest() {
    var token = ++buildToken;
    manifestReady = false;
    render();
    if (!mac) return Promise.resolve();
    var base = new URL('firmware/checkpoint.json', document.baseURI).href;
    var bytes = mac.slice();
    return fetch(base).then(function (r) { if (!r.ok) throw new Error('checkpoint.json ' + r.status); return r.json(); }).then(function (json) {
      if (token !== buildToken) return;
      revokeOld();
      var img = URL.createObjectURL(new Blob([Peer.buildImage(bytes)], { type: 'application/octet-stream' }));
      var man = Peer.buildManifest(json, base, img);
      man.version = (json.version || '') + ' · timer ' + Peer.formatMac(bytes);
      var mu = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/json' }));
      urls.push(img, mu);
      cpInstall.manifest = mu;
      cpInstall.setAttribute('manifest', mu);
      manifestReady = true;
      render();
    }).catch(function (e) {
      if (window.console) console.warn('checkpoint installer not ready:', e && e.message);
    });
  }

  function setMac(bytes) {
    mac = bytes;
    try { localStorage.setItem(KEY, Peer.formatMac(bytes)); } catch (e) {}
    return buildManifest();
  }

  // ---------- reading it from the timer over USB ----------
  var reading = false;
  function readFromTimer() {
    if (reading) return;
    if (!('serial' in navigator)) { setMsg('aNoSerial', 'bad'); return; }
    reading = true;
    var port, found = null;
    navigator.serial.requestPort().then(function (p) {
      port = p;
      setMsg('aReading', '');
      return port.open({ baudRate: 115200 });
    }).then(function () {
      var ctl = port.setSignals ? port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(function () {}) : Promise.resolve();
      return ctl;
    }).then(function () {
      var reader = port.readable.getReader(), dec = new TextDecoder(), buf = '';
      var timer = setTimeout(function () { reader.cancel().catch(function () {}); }, 9000);
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return;
          buf += dec.decode(r.value, { stream: true });
          if (buf.length > 4000) buf = buf.slice(-2000);
          found = Peer.findAddress(buf);
          if (found) return;
          return pump();
        });
      }
      return pump().catch(function () {}).then(function () {
        clearTimeout(timer);
        return reader.cancel().catch(function () {});
      }).then(function () { reader.releaseLock(); });
    }).then(function () {
      return port.close().catch(function () {});
    }).then(function () {
      if (found) { setMsg('aGot', 'good', { mac: Peer.formatMac(found) }); step('B', true); return setMac(found); }
      setMsg('aNone', 'bad');
    }).catch(function (e) {
      if (port && !port.readable) { /* closed already */ }
      if (e && e.name === 'NotFoundError') setMsg('aCancel', '');
      else setMsg('aNone', 'bad');
      if (port) return port.close().catch(function () {});
    }).then(function () { reading = false; });
  }
  readBtn.addEventListener('click', readFromTimer);

  // ---------- typing it ----------
  input.addEventListener('input', function () {
    var v = input.value.toUpperCase().replace(/[^0-9A-F:\-. ]/g, '');
    if (v !== input.value) input.value = v;
    var digits = v.replace(/[^0-9A-F]/g, '');
    var bytes = Peer.parseMac(v);
    if (bytes) {
      setMsg('aSaved', 'good', { mac: Peer.formatMac(bytes) });
      step('B', true);
      setMac(bytes);
    } else if (digits.length >= 12) {
      setMsg('aBad', 'bad');
      step('B', false);
      mac = null; manifestReady = false; buildToken++; render();
    } else if (mac) {                       // started changing a saved address
      step('B', false);
      mac = null; manifestReady = false; buildToken++;
      setMsg('', '');
      render();
    } else {
      setMsg('', '');
    }
  });
  input.addEventListener('blur', function () { if (mac) input.value = Peer.formatMac(mac); });

  // ---------- start ----------
  var saved = null;
  try { saved = Peer.parseMac(localStorage.getItem(KEY)); } catch (e) {}
  App.onLang(render);
  if (saved) { setMsg('aSaved', 'good', { mac: Peer.formatMac(saved) }); setMac(saved); } else render();

  App.pair = { getMac: function () { return mac; }, ready: function () { return manifestReady; }, setMac: setMac };
})();
