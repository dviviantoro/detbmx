/* The "try it" page: the real timer logic (sim-core.js) in a 3D model (sim3d.js), plus a side panel that says in plain
   words what the display means. If the 3D model cannot start, the side panel still works on its own. */
(function () {
  'use strict';
  var Core = window.RaceSimCore, App = window.DetBMX;
  if (!Core || !App) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var svg = $('sim-display');
  if (!svg) return;

  var disp = App.LedDisplay(svg);
  var sim = new Core.Sim({ onLog: function () {} });
  var vnow = 0, speed = 1;
  var scene = null, sceneState = 'idle';   // idle | loading | ready | failed

  // Power both checkpoints. A first, so A becomes "checkpoint 1" on the display.
  sim.setCpPower(0, true);
  sim.at(400, function () { sim.setCpPower(1, true); });

  function num(v, digits) {
    var s = Number(v).toFixed(digits);
    return App.getLang() === 'id' ? s.replace('.', ',') : s;
  }
  function timerOn() { return scene ? scene.timerOn() : true; }

  // a short message that replaces the explanation for a few seconds
  var note = { text: '', until: 0 };
  function flash(text) { note.text = text; note.until = performance.now() + 3500; readout(); }

  // ---------- the side panel controls ----------
  var cpBox = [];
  document.querySelectorAll('[data-cp]').forEach(function (box) {
    var i = +box.getAttribute('data-cp');
    var q = function (r) { return box.querySelector('[data-role=' + r + ']'); };
    var c = { power: q('power'), sensor: q('sensor'), mv: q('mv'), mvLabel: q('mvlabel') };
    cpBox[i] = c;
    c.show = function () {
      var v = +c.mv.value;
      c.mvLabel.textContent = num(v / 1000, 2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
      sim.cps[i].mv = v;
    };
    c.mv.addEventListener('input', c.show);
    c.show();
    c.power.addEventListener('change', function () { if (scene) scene.setPower(i, c.power.checked, true); else sim.setCpPower(i, c.power.checked); });
    c.sensor.addEventListener('change', function () { if (scene) scene.setPlug(i, c.sensor.checked, true); else sim.setSensor(i, c.sensor.checked); });
  });

  var own = $('own-mv'), ownLabel = $('own-label'), ownPower = $('own-power');
  function showOwn() {
    var v = +own.value;
    sim.ownMv = v;
    ownLabel.textContent = num(v / 1000, 2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
  }
  own.addEventListener('input', showOwn);
  showOwn();
  ownPower.addEventListener('change', function () { if (scene) scene.setTimerPower(ownPower.checked, true); });
  App.onLang(function () { cpBox.forEach(function (c) { c.show(); }); showOwn(); });

  $('sim-speed').addEventListener('change', function (e) { speed = +e.target.value; });

  // the 3D model tells us when the user clicked a switch in the scene
  function onSceneEvent(e) {
    if (e.type === 'power') cpBox[e.i].power.checked = e.on;
    else if (e.type === 'sensor') cpBox[e.i].sensor.checked = e.ok;
    else if (e.type === 'timer') ownPower.checked = e.on;
  }

  $('sim-tap').addEventListener('click', function () {
    if (!timerOn()) { flash(t('sayTimerOff')); return; }
    sim.shortPress();
  });
  $('sim-hold').addEventListener('click', function () {
    if (!timerOn()) { flash(t('sayTimerOff')); return; }
    sim.longPress();
  });
  $('sim-ride').addEventListener('click', function () {
    if (scene) {
      if (!sim.cps[0].on || !sim.cps[1].on) flash(t('needOn'));
      scene.sendRider();
      return;
    }
    // no 3D: just walk through both checkpoints
    if (!sim.cps[0].on || !sim.cps[1].on) { flash(t('needOn')); return; }
    if (sim.state !== Core.ST_READY || sim.mode === Core.MODE_TEST) {
      if (sim.mode === Core.MODE_TEST) sim.serialNextMode(); else sim.serialReset();
    }
    sim.at(sim.now + 600, function () { sim.cross(0); });
    sim.at(sim.now + 600 + 4200 + 60, function () { sim.cross(1); });
  });
  $('sim-home').addEventListener('click', function () { if (scene) scene.riderHome(); });
  $('sim-reset-all').addEventListener('click', function () {
    if (scene) scene.resetAll();
    cpBox.forEach(function (c) { c.power.checked = true; c.sensor.checked = true; });
    ownPower.checked = true;
  });
  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () { if (scene) scene.setView(b.getAttribute('data-view')); });
  });

  // ---------- the sentence beside the display ----------
  var WHY = { offline: 'whyOffline', fault: 'whyFault', range: 'whyRange' };

  function explain() {
    if (!timerOn()) return t('sayTimerOff');
    if (sim.now < sim.bootEnd) return t('sayBoot');
    if (sim.now < sim.bannerUntil) return t('sayMode', { n: sim.mode + 1, name: t('modeName' + sim.mode) });
    if (sim.mode === Core.MODE_TEST) return t('sayTest');
    if (sim.state === Core.ST_RUNNING) return t('sayRun');
    if (sim.state === Core.ST_STOPPED) return sim.timeUp ? t('sayUp') : t('sayDone');
    if (!sim.sources[0].used && !sim.sources[1].used) return t('sayNobody');
    var parts = [];
    for (var s = 0; s < 2; s++) {
      var st = sim.sensorState(s);
      if (st === Core.SS_READY) continue;
      var vars = { n: s + 1, name: sim.sources[s].label, why: t(WHY[st]), d: s === 0 ? '1–2' : '3–4' };
      parts.push(t(sim.sources[s].used ? 'sayNot' : 'sayNotUnknown', vars));
    }
    return parts.length ? parts.join(' ') : t('sayReady');
  }

  // as the display writes it: 0 - 99, "--" without a reading
  function percent(mv, pct) { return mv >= Core.CFG.NO_BATTERY_MV ? Math.min(99, pct) : '--'; }

  function pageNote() {
    if (!timerOn() || sim.state !== Core.ST_READY || sim.now < sim.bannerUntil || sim.mode === Core.MODE_TEST) return '';
    switch (sim.page) {
      case 'link': return t('pgLink');
      case 'bat0': return t('pgBat0', { p: percent(sim.ownMv, sim.ownPct) });
      case 'bat1': return t('pgBat1', { p: percent(sim.connected(0) ? sim.sources[0].mv : 0, sim.sources[0].pct) });
      case 'bat2': return t('pgBat2', { p: percent(sim.connected(1) ? sim.sources[1].mv : 0, sim.sources[1].pct) });
      case 'ready': return t('pgReady');
      default: return '';
    }
  }

  var STATE_KEY = { ready: 'stReady', range: 'stRange', fault: 'stFault', offline: 'stOff' };
  var sayEl = $('sim-say'), nowEl = $('sim-now');
  var stat = [0, 1].map(function (i) {
    var li = document.querySelector('[data-cpstat="' + i + '"]');
    return { pill: li.querySelector('[data-role=state]'), dist: li.querySelector('[data-role=dist]') };
  });

  function readout() {
    var say = performance.now() < note.until ? note.text : explain();
    if (sayEl.textContent !== say) sayEl.textContent = say;      // only on change: it is a live region
    var now = pageNote();
    if (nowEl.textContent !== now) nowEl.textContent = now;
    // what the display thinks of each checkpoint, and what its sensor sees
    for (var c = 0; c < 2; c++) {
      var st = 'offline';
      for (var k = 0; k < 4; k++) if (sim.sources[k].used && sim.sources[k].label === sim.cps[c].name) st = sim.sensorState(k);
      if (!timerOn()) st = 'offline';
      var pill = stat[c].pill, txt = t(STATE_KEY[st]);
      if (pill.textContent !== txt) pill.textContent = txt;
      pill.className = 'pill' + (st === 'ready' ? ' ready' : st === 'offline' ? '' : ' warn');
      var d = '';
      if (scene && sim.cps[c].on && sim.cps[c].sensorWanted) {
        var r = scene.cpReading(c);
        d = r.mm > 8000 ? '—' : num(r.mm / 1000, 2) + ' m';
      }
      if (stat[c].dist.textContent !== d) stat[c].dist.textContent = d;
    }
  }

  // ---------- loading the 3D model when the page is first opened ----------
  var stepEl = $('step-timer'), stage = $('sim-stage'), loadEl = $('sim-loading'), failEl = $('sim-fallback');
  function startScene() {
    if (sceneState !== 'idle') return;
    sceneState = 'loading';
    var failed = function () {
      sceneState = 'failed';
      loadEl.hidden = true; failEl.hidden = false; stage.classList.add('nogl');
    };
    if (!App.loadScene) { failed(); return; }
    App.loadScene({ canvas: $('sim-canvas'), stage: stage, sim: sim, t: t, onEvent: onSceneEvent }).then(function (s) {
      scene = s;
      sceneState = 'ready';
      loadEl.hidden = true;
      App.scene = s;
      // a switch the user changed in the side panel before the model was ready
      cpBox.forEach(function (c, i) { if (!c.power.checked) s.setPower(i, false, true); if (!c.sensor.checked) s.setPlug(i, false, true); });
      if (!ownPower.checked) s.setTimerPower(false, true);
    }).catch(function (e) {
      if (window.console) console.warn('3D model not available:', e && e.message);
      failed();
    });
  }

  // ---------- main loop ----------
  var lastReal = performance.now(), lastReadout = 0;
  function tick(ts) {
    var dt = Math.min(100, ts - lastReal);   // a background tab must not make the clock jump
    lastReal = ts;
    if (!stepEl.hidden) {                    // nothing to draw while another page is open
      if (sceneState === 'idle') startScene();
      var virt = dt * speed, advance = function (ms) { vnow += ms; sim.advanceTo(vnow); };
      if (scene) scene.update(dt, virt, advance);      // the model runs the clock itself, step by step with the rider
      else advance(virt);
      disp.update(timerOn() ? sim.frame : [0, 0, 0, 0]);
      if (ts - lastReadout > 150) { lastReadout = ts; readout(); }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  App.onLang(readout);

  App.sim = sim;   // handy for tests
})();
