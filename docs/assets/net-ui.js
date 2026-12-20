/* "Load programs" (the first load of a board, over USB), the part that prepares later updates over Wi-Fi: the hotspot of the
   phone (name, password) and the name of each board (detbmx-gate-001 ...). They go into every board together with its
   program, as one more small file in the installer (net.js builds it; idle-ui.js, pair.js and gate-install.js ask this
   file what to add). The board is told no website: a later update is a file that is downloaded on the Update page and
   chosen on the board's own page (update-ui.js).
   The fields start with the default hotspot, detbmx / detbmx123 (net.js): the phone's hotspot is set to that, or something
   else is typed. An emptied hotspot name loads the board without update mode, as before.
   The hotspot name is remembered in this browser. The password is kept only until the tab is closed. An eye next to the
   password shows or hides what is typed (on both pages at once; it is hidden again whenever the page is opened).
   Each kind of board has its own number: after a board is loaded the next number is suggested, and a number already
   loaded in this browser is warned about. */
(function () {
  'use strict';
  var App = window.DetBMX, Net = App && App.Net;
  if (!App || !Net) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'detbmx-net', PASS_KEY = 'detbmx-net-pass';
  var SETS = { timer: ['display', 'checkpoint'], gate: ['light', 'gate'] };
  var CARD = { timer: { A: 'display', C: 'checkpoint' }, gate: { A: 'light', C: 'gate' } };   // which board a step card loads

  var state = { ssid: '', pass: '', suffix: {}, used: {} };
  var showPass = false;
  var listeners = [];

  function load() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    state.ssid = Net.DEFAULT_SSID;                          // a first visit: the default hotspot ("" later means: nobody wants one)
    if (saved && typeof saved === 'object') {
      if (typeof saved.ssid === 'string') state.ssid = saved.ssid;
      state.suffix = saved.suffix && typeof saved.suffix === 'object' ? saved.suffix : {};
      state.used = saved.used && typeof saved.used === 'object' ? saved.used : {};
    }
    var tabPass = null;
    try { tabPass = sessionStorage.getItem(PASS_KEY); } catch (e) {}
    // The default password goes with the default hotspot only: another name has a password of its own, typed again each day.
    state.pass = tabPass !== null ? tabPass : state.ssid === Net.DEFAULT_SSID ? Net.DEFAULT_PASS : '';
    Net.KINDS.forEach(function (k) {
      if (!Array.isArray(state.used[k])) state.used[k] = [];
      if (Net.checkSuffix(state.suffix[k]) === null) state.suffix[k] = Net.nextSuffix(k, state.used[k]);
    });
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ssid: state.ssid, suffix: state.suffix, used: state.used })); } catch (e) {}
    try { sessionStorage.setItem(PASS_KEY, state.pass); } catch (e) {}
  }

  // undefined: nothing typed, the board is loaded without update mode. null: what is typed is wrong. Else the network.
  function get(kind) {
    if (!state.ssid) return undefined;
    var name = Net.nameFor(kind, state.suffix[kind]);
    var net = { name: name, ssid: state.ssid, pass: state.pass, ssid2: '', pass2: '', site: '' };
    return name && !Net.check(net, kind) ? net : null;
  }

  // What is wrong with the hotspot fields: a words key, or '' when they are fine.
  function wrongKey() {
    if (!state.ssid) return '';
    if (Net.checkSsid(state.ssid) === null) return 'net_badSsid';
    if (Net.checkPass(state.pass) === null) return 'net_badPass';
    return '';
  }

  function changed() { save(); render(); listeners.forEach(function (fn) { fn(); }); }

  // The eye: the password as dots, or as text. The label says what pressing it does.
  function paintEyes() {
    Object.keys(SETS).forEach(function (set) {
      var pass = $('net-' + set + '-pass'), eye = $('net-' + set + '-eye');
      if (!pass || !eye) return;
      var label = t(showPass ? 'net_hidePass' : 'net_showPass');
      pass.type = showPass ? 'text' : 'password';
      eye.setAttribute('aria-pressed', showPass ? 'true' : 'false');
      eye.setAttribute('aria-label', label);
      eye.setAttribute('title', label);
    });
  }

  function render() {
    paintEyes();
    Object.keys(SETS).forEach(function (set) {
      var msg = $('net-' + set + '-msg');
      if (msg) {
        var key = wrongKey();
        msg.textContent = key ? t(key) : '';
        msg.className = 'msg' + (key ? ' bad' : '');
      }
      SETS[set].forEach(function (kind) {
        var input = $('net-name-' + kind), note = $('net-name-' + kind + '-msg'), box = $('net-name-' + kind + '-box');
        if (!input) return;
        if (document.activeElement !== input) input.value = state.suffix[kind];
        if (box) box.classList.toggle('off', !state.ssid);
        input.disabled = !state.ssid;
        if (!note) return;
        var suffix = Net.checkSuffix(input.value), text = '', cls = '';
        if (!state.ssid) text = t('net_nameOff');
        else if (suffix === null) { text = t('net_nameBad'); cls = ' bad'; }
        else if (state.used[kind].indexOf(suffix) >= 0) { text = t('net_nameUsed'); cls = ' warn'; }
        else text = t('net_nameOk', { name: Net.nameFor(kind, suffix) });
        note.textContent = text;
        note.className = 'msg' + cls;
      });
    });
  }

  function bind(set) {
    var ssid = $('net-' + set + '-ssid'), pass = $('net-' + set + '-pass');
    if (!ssid) return;
    var eye = $('net-' + set + '-eye');
    if (eye) eye.addEventListener('click', function () { showPass = !showPass; paintEyes(); });
    ssid.addEventListener('input', function () { state.ssid = ssid.value; sync(); changed(); });
    pass.addEventListener('input', function () { state.pass = pass.value; sync(); changed(); });
    SETS[set].forEach(function (kind) {
      var input = $('net-name-' + kind);
      if (!input) return;
      input.addEventListener('input', function () {
        var s = Net.checkSuffix(input.value);
        state.suffix[kind] = s === null ? input.value : s;
        changed();
      });
      input.addEventListener('blur', function () { var s = Net.checkSuffix(input.value); if (s !== null) input.value = s; });
    });
  }
  // Both pages show the same hotspot: typing it on one fills the other.
  function sync() {
    Object.keys(SETS).forEach(function (set) {
      var a = { ssid: $('net-' + set + '-ssid'), pass: $('net-' + set + '-pass') };
      if (!a.ssid) return;
      if (document.activeElement !== a.ssid) a.ssid.value = state.ssid;
      if (document.activeElement !== a.pass) a.pass.value = state.pass;
    });
  }

  // A board of this kind was loaded: its number is used, the next one is suggested.
  function loaded(kind) {
    var s = Net.checkSuffix(state.suffix[kind]);
    if (!state.ssid || s === null) return;
    if (state.used[kind].indexOf(s) < 0) state.used[kind].push(s);
    state.suffix[kind] = Net.nextSuffix(kind, state.used[kind]);
    changed();
  }
  // "Start over": the next kit starts at 001 again.
  function forget(set) {
    SETS[set].forEach(function (kind) { state.used[kind] = []; state.suffix[kind] = Net.nextSuffix(kind, []); });
    changed();
  }

  load();
  Object.keys(SETS).forEach(bind);
  sync();
  if (App.Steps) {
    Object.keys(SETS).forEach(function (set) {
      App.Steps.on(set, { loaded: function (letter) { if (CARD[set][letter]) loaded(CARD[set][letter]); }, reset: function () { forget(set); } });
    });
  }
  App.onLang(render);
  render();

  App.NetChoice = { get: get, onChange: function (fn) { listeners.push(fn); }, wrongKey: wrongKey };
})();
