/* "Load programs", auto sleep: the dropdown that says how long a board may be quiet before it switches itself off
   (15 minutes, 30 minutes or 1 hour). Each set has its own dropdown, and the choice is remembered in this browser.
   The choice goes into the board together with its program, as one more small file in the installer (idle.js builds it):
     - display and light indicator have no other file of their own, so their installers are made here;
     - the checkpoint's (pair.js) and the gate controller's (gate-install.js) already add a file, and ask this one what to add. */
(function () {
  'use strict';
  var App = window.DetBMX, Idle = App && App.Idle;
  if (!App || !Idle) return;
  var $ = function (id) { return document.getElementById(id); };

  var SETS = {
    timer: { selectId: 'idle-timer', key: 'detbmx-idle-timer', installs: [{ id: 'display-install', manifest: 'firmware/display.json' }] },
    gate:  { selectId: 'idle-gate',  key: 'detbmx-idle-gate',  installs: [{ id: 'light-install', manifest: 'firmware/light-indicator.json' }] }
  };
  var listeners = { timer: [], gate: [] };

  function get(set) { return SETS[set].minutes; }
  function onChange(set, fn) { listeners[set].push(fn); }

  // One of the installers that has no file of its own: its manifest plus the idle file, as blob: addresses.
  function buildPlain(set, spec) {
    var el = $(spec.id);
    if (!el) return Promise.resolve();
    var token = spec.token = (spec.token || 0) + 1, minutes = get(set);
    var base = new URL(spec.manifest, document.baseURI).href;
    return fetch(base).then(function (r) { if (!r.ok) throw new Error(spec.manifest + ' ' + r.status); return r.json(); }).then(function (json) {
      if (token !== spec.token) return;                     // the dropdown changed while this was loading
      (spec.urls || []).forEach(function (u) { URL.revokeObjectURL(u); });
      var img = URL.createObjectURL(new Blob([Idle.buildImage(minutes)], { type: 'application/octet-stream' }));
      var man = Idle.buildManifest(json, base, img);
      man.version = (json.version || '') + ' · sleep ' + Idle.describe(minutes);
      var mu = URL.createObjectURL(new Blob([JSON.stringify(man)], { type: 'application/json' }));
      spec.urls = [img, mu];
      el.manifest = mu;
      el.setAttribute('manifest', mu);
    }).catch(function (e) {
      // The plain manifest in the page stays: the board is installed, but without a choice, so it never sleeps.
      if (window.console) console.warn('installer with auto sleep not ready:', e && e.message);
    });
  }

  function start(set) {
    var def = SETS[set], select = $(def.selectId);
    if (!select) return;
    var stored = null;
    try { stored = localStorage.getItem(def.key); } catch (e) {}
    var m = Idle.checkMinutes(stored);
    def.minutes = m === null ? Idle.DEFAULT_MINUTES : m;
    select.value = String(def.minutes);
    select.addEventListener('change', function () {
      var chosen = Idle.checkMinutes(select.value);
      if (chosen === null) return;
      def.minutes = chosen;
      try { localStorage.setItem(def.key, String(chosen)); } catch (e) {}
      def.installs.forEach(function (spec) { buildPlain(set, spec); });
      listeners[set].forEach(function (fn) { fn(chosen); });
    });
    def.installs.forEach(function (spec) { buildPlain(set, spec); });
  }

  // Both sets have a default before either dropdown is looked for, so pair.js and gate-install.js can always ask.
  Object.keys(SETS).forEach(function (set) { SETS[set].minutes = Idle.DEFAULT_MINUTES; });
  App.IdleChoice = { get: get, onChange: onChange };
  Object.keys(SETS).forEach(start);
})();
