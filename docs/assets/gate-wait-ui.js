/* "Load programs", gate set: the two fields that say how long the random wait before "go" may be (shortest and longest,
   in seconds). The choice is remembered in this browser and goes into each gate controller together with its program,
   as one more small file in the installer (gate-wait.js builds it; gate-install.js asks this file what to add).
   Wrong times (out of range, shortest above longest) show a message and lock the controller's install button, so
   nothing with a wrong wait can be loaded. */
(function () {
  'use strict';
  var App = window.DetBMX, GW = App && App.GateWait;
  if (!App || !GW) return;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'detbmx-gate-wait';

  var minEl = $('wait-min'), maxEl = $('wait-max'), msgEl = $('wait-msg'), resetEl = $('wait-default');
  if (!minEl || !maxEl) return;

  var current = { minMs: GW.DEFAULT_MIN_MS, maxMs: GW.DEFAULT_MAX_MS };   // null while the fields hold a wrong wait
  var listeners = [];

  function secs(ms) { return String(ms / 1000); }
  function get() { return current; }
  function onChange(fn) { listeners.push(fn); }

  function showMsg() {
    if (!msgEl) return;
    msgEl.textContent = current ? '' : App.t('gw_bad', { lo: secs(GW.MIN_ALLOWED_MS), hi: secs(GW.MAX_ALLOWED_MS) });
    msgEl.className = 'msg' + (current ? '' : ' bad');
  }

  function read() {
    current = GW.check(minEl.value, maxEl.value);
    if (current) { try { localStorage.setItem(KEY, JSON.stringify(current)); } catch (e) {} }
    showMsg();
    listeners.forEach(function (fn) { fn(current); });
  }

  function put(range) {
    minEl.value = secs(range.minMs);
    maxEl.value = secs(range.maxMs);
    current = range;
  }

  var stored = null;
  try { stored = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  var saved = stored && GW.check(stored.minMs / 1000, stored.maxMs / 1000);
  put(saved || { minMs: GW.DEFAULT_MIN_MS, maxMs: GW.DEFAULT_MAX_MS });
  minEl.addEventListener('input', read);
  maxEl.addEventListener('input', read);
  if (resetEl) resetEl.addEventListener('click', function () {
    put({ minMs: GW.DEFAULT_MIN_MS, maxMs: GW.DEFAULT_MAX_MS });
    read();
  });
  if (App.onLang) App.onLang(showMsg);

  App.GateWaitChoice = { get: get, onChange: onChange };
})();
