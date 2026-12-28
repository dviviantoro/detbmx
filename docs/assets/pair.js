/* Step 2, parts B and C: get the timer's address, then build the checkpoint installer with that address inside.
   The address comes from detbmx-display itself (it prints "detbmx-display=..." on USB) or is typed by hand, and is
   remembered in this browser, like the checkpoint settings chosen in the settings form. The checkpoint installer is the
   usual one plus two extra files, made on the spot: address and settings, and the auto sleep time (idle-ui.js). */
(function () {
  'use strict';
  var App = window.DetBMX, Peer = App && App.Peer, Idle = App && App.Idle;
  if (!App || !Peer) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'detbmx-timer', SETTINGS_KEY = 'detbmx-settings-2';   // -2: the range changed meaning, old values are not reused

  var show = $('addr-show'), input = $('addr-input'), msgEl = $('addr-msg'), readBtn = $('addr-read');
  var cpBtn = $('cp-btn'), cpAfter = $('cp-after'), cpInstall = $('cp-install');
  if (!show || !cpInstall) return;
  cpAfter.removeAttribute('data-t');        // this line is written here, in the right language
  var fields = { minCm: $('set-min'), maxCm: $('set-max'), pct: $('set-pct') };
  var autoBox = $('set-auto');     // ticked = the checkpoint works out its trigger distance itself (percent 0); the share box is then not used
  var setMsgEl = $('set-msg'), settings = null, settingsWrong = null;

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
    var ready = !!mac && !!settings && !netBad() && manifestReady;
    cpBtn.disabled = !ready;
    cpAfter.textContent = !mac ? t('s3Locked') : !settings ? t('setFix') : netBad() ? t(App.NetChoice.wrongKey() || 'net_badName') : t('s3Ready', { mac: Peer.formatMac(mac) });
    cpAfter.className = 'after' + (ready ? ' ok' : '');
    renderSettings();
    renderMsg();
  }

  // ---------- settings ----------
  var WRONG = { number: 'setBadNumber', range: 'setBadRange', order: 'setBadOrder', pct: 'setBadPct' };

  function readSettings() {
    fields.pct.disabled = autoBox.checked;
    var typed = { minCm: fields.minCm.value, maxCm: fields.maxCm.value, pct: autoBox.checked ? String(Peer.AUTO) : fields.pct.value };
    settingsWrong = Peer.checkSettings(typed);
    settings = settingsWrong ? null : { minCm: Number(typed.minCm), maxCm: Number(typed.maxCm), pct: Number(typed.pct) };
  }
  // The share box keeps the last share when "automatic" is ticked, so unticking brings it back.
  function fillSettings(s) {
    fields.minCm.value = s.minCm;
    fields.maxCm.value = s.maxCm;
    autoBox.checked = s.pct === Peer.AUTO;
    if (s.pct !== Peer.AUTO) fields.pct.value = s.pct;
    else if (!fields.pct.value) fields.pct.value = 70;
  }

  // Under the boxes: what the numbers mean, or why they are refused.
  function renderSettings() {
    if (settingsWrong) {
      setMsgEl.textContent = t(WRONG[settingsWrong]);
      setMsgEl.className = 'msg bad';
      return;
    }
    var board = Math.round((settings.minCm + settings.maxCm) / 2);
    setMsgEl.textContent = settings.pct === Peer.AUTO
      ? t('setExampleAuto', { board: board, limit: Math.round(board - Math.min(10, board / 2)) })     // the smallest margin: 10 cm (triggerlimit.h)
      : t('setExample', { board: board, limit: Math.round(board * settings.pct / 100) });
    setMsgEl.className = 'msg';
  }

  function settingsChanged() {
    readSettings();
    if (settings) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {} }
    buildManifest();
  }
  Object.keys(fields).forEach(function (k) { fields[k].addEventListener('input', settingsChanged); });
  autoBox.addEventListener('change', settingsChanged);
  $('set-default').addEventListener('click', function () { fillSettings(Peer.DEFAULTS); settingsChanged(); });

  function revokeOld() { urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = []; }

  // The board's name and hotspot (net-ui.js): null while what is typed there is wrong. Without them: no update mode.
  function netChoice() { return App.NetChoice ? App.NetChoice.get('checkpoint') : undefined; }
  function netBad() { return netChoice() === null; }

  // The checkpoint's manifest = detbmx-checkpoint.json + a 4 KB file with address and settings, as blob: addresses.
  function buildManifest() {
    var token = ++buildToken;
    manifestReady = false;
    render();
    if (!mac || !settings || netBad()) return Promise.resolve();
    var base = new URL('firmware/detbmx-checkpoint.json', document.baseURI).href;
    var bytes = mac.slice(), chosen = settings, sleepMin = Idle && App.IdleChoice ? App.IdleChoice.get('timer') : null, net = netChoice();
    return fetch(base).then(function (r) { if (!r.ok) throw new Error('detbmx-checkpoint.json ' + r.status); return r.json(); }).then(function (json) {
      if (token !== buildToken) return;
      revokeOld();
      var img = URL.createObjectURL(new Blob([Peer.buildImage(bytes, chosen)], { type: 'application/octet-stream' }));
      var man = Peer.buildManifest(json, base, img);
      man.version = (json.version || '') + ' · timer ' + Peer.formatMac(bytes) + ' · ' + chosen.minCm + '-' + chosen.maxCm + ' cm, ' + (chosen.pct === Peer.AUTO ? 'auto' : chosen.pct + ' %');
      if (sleepMin) {
        var idleImg = URL.createObjectURL(new Blob([Idle.buildImage(sleepMin)], { type: 'application/octet-stream' }));
        Idle.addPart(man, idleImg);
        man.version += ' · sleep ' + Idle.describe(sleepMin);
        urls.push(idleImg);
      }
      if (net && App.Net) {
        var netImg = URL.createObjectURL(new Blob([App.Net.buildImage(net, 'checkpoint')], { type: 'application/octet-stream' }));
        App.Net.addPart(man, netImg);
        man.version += ' · ' + App.Net.describe(net);
        urls.push(netImg);
      }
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
      if (found) return got(found);
      setMsg('aNone', 'bad');
    }).catch(function (e) {
      if (port && !port.readable) { /* closed already */ }
      if (e && e.name === 'NotFoundError') setMsg('aCancel', '');
      else setMsg('aNone', 'bad');
      if (port) return port.close().catch(function () {});
    }).then(function () { reading = false; });
  }
  readBtn.addEventListener('click', readFromTimer);

  // the timer told us its address
  function got(bytes) {
    setMsg('aGot', 'good', { mac: Peer.formatMac(bytes) });
    step('B', true);
    return setMac(bytes);
  }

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
  var stored = null;
  try { stored = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch (e) {}
  fillSettings(stored && !Peer.checkSettings(stored) ? stored : Peer.DEFAULTS);
  readSettings();
  var saved = null;
  try { saved = Peer.parseMac(localStorage.getItem(KEY)); } catch (e) {}
  if (App.IdleChoice) App.IdleChoice.onChange('timer', function () { buildManifest(); });   // another sleep time: new installer
  if (App.NetChoice) App.NetChoice.onChange(function () { buildManifest(); });             // another name or hotspot: new installer
  App.onLang(render);
  if (saved) { setMsg('aSaved', 'good', { mac: Peer.formatMac(saved) }); setMac(saved); } else render();

  App.pair = {
    getMac: function () { return mac; }, ready: function () { return manifestReady; }, setMac: setMac, got: got,
    getSettings: function () { return settings; }     // null while what is typed makes no sense
  };
})();
