/* The "try it" simulator on the home page: the real timer logic (sim-core.js) behind big friendly buttons,
   with a sentence under the display that says what the display means. */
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

  // Power both checkpoints. A first, so A becomes "checkpoint 1" on the display.
  sim.setCpPower(0, true);
  sim.at(400, function () { sim.setCpPower(1, true); });

  function num(v, digits) {
    var s = Number(v).toFixed(digits);
    return App.getLang() === 'id' ? s.replace('.', ',') : s;
  }

  // a short message that replaces the explanation for a few seconds
  var note = { text: '', until: 0 };
  function flash(text) { note.text = text; note.until = performance.now() + 3500; readout(); }

  // ---------- controls ----------
  var cpBox = [];
  document.querySelectorAll('[data-cp]').forEach(function (box) {
    var i = +box.getAttribute('data-cp');
    var q = function (r) { return box.querySelector('[data-role=' + r + ']'); };
    var c = { power: q('power'), sensor: q('sensor'), idle: q('idle'), idleLabel: q('idlelabel'), mv: q('mv'), mvLabel: q('mvlabel'), pill: q('state') };
    cpBox[i] = c;

    // mark the right-distance window under the slider; 16 px = thumb width
    var lo = +c.idle.min, hi = +c.idle.max, W = Core.CFG;
    var win = box.querySelector('.win');
    win.style.left = 'calc(8px + (100% - 16px) * ' + ((W.IDLE_MIN_MM - lo) / (hi - lo)) + ')';
    win.style.width = 'calc((100% - 16px) * ' + ((W.IDLE_MAX_MM - W.IDLE_MIN_MM) / (hi - lo)) + ')';

    c.show = function () {
      var d = +c.idle.value, v = +c.mv.value;
      c.idleLabel.textContent = num(d / 1000, 2) + ' m';
      c.mvLabel.textContent = num(v / 1000, 2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
      sim.setIdleMm(i, d);
      sim.cps[i].mv = v;
    };
    c.idle.addEventListener('input', c.show);
    c.mv.addEventListener('input', c.show);
    c.show();
    c.power.addEventListener('change', function () { sim.setCpPower(i, c.power.checked); });
    c.sensor.addEventListener('change', function () { sim.setSensor(i, c.sensor.checked); });
  });

  var own = $('own-mv'), ownLabel = $('own-label');
  function showOwn() {
    var v = +own.value;
    sim.ownMv = v;
    ownLabel.textContent = num(v / 1000, 2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
  }
  own.addEventListener('input', showOwn);
  showOwn();
  App.onLang(function () { cpBox.forEach(function (c) { c.show(); }); showOwn(); });

  function cross(i) {
    var cp = sim.cps[i];
    if (!cp.on) { flash(t('isOff', { name: cp.name })); return; }
    if (!cp.sensorWanted || !cp.sensorOk) { flash(t('noSensor', { name: cp.name })); return; }
    sim.cross(i);
  }
  $('sim-a').addEventListener('click', function () { cross(0); });
  $('sim-b').addEventListener('click', function () { cross(1); });
  $('sim-reset').addEventListener('click', function () { sim.shortPress(); });
  $('sim-mode').addEventListener('click', function () { sim.longPress(); });
  $('sim-speed').addEventListener('change', function (e) { speed = +e.target.value; });
  $('sim-race').addEventListener('click', function () {
    if (!sim.cps[0].on || !sim.cps[1].on) { flash(t('needOn')); return; }
    if (sim.state !== Core.ST_READY || sim.mode === Core.MODE_TEST) {
      if (sim.mode === Core.MODE_TEST) sim.serialNextMode(); else sim.serialReset();
    }
    sim.at(sim.now + 600, function () { sim.cross(0); });
    sim.at(sim.now + 600 + 4200 + 60, function () { sim.cross(1); });
  });

  // ---------- the sentence under the display ----------
  var WHY = { offline: 'whyOffline', fault: 'whyFault', range: 'whyRange' };

  function explain() {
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

  function pageNote() {
    if (sim.state !== Core.ST_READY || sim.now < sim.bannerUntil || sim.mode === Core.MODE_TEST) return '';
    switch (sim.page) {
      case 'link': return t('pgLink');
      case 'bat0': return t('pgBat0', { p: sim.ownPct });
      case 'bat1': return t('pgBat1', { p: sim.sources[0].pct });
      case 'bat2': return t('pgBat2', { p: sim.sources[1].pct });
      case 'ready': return t('pgReady');
      default: return '';
    }
  }

  var STATE_KEY = { ready: 'stReady', range: 'stRange', fault: 'stFault', offline: 'stOff' };
  var sayEl = $('sim-say'), nowEl = $('sim-now');

  function readout() {
    var say = performance.now() < note.until ? note.text : explain();
    if (sayEl.textContent !== say) sayEl.textContent = say;      // only on change: it is a live region
    var now = pageNote();
    if (nowEl.textContent !== now) nowEl.textContent = now;
    // the pill on each checkpoint shows what the display thinks of that checkpoint
    for (var c = 0; c < 2; c++) {
      var st = 'offline';
      for (var k = 0; k < 4; k++) if (sim.sources[k].used && sim.sources[k].label === sim.cps[c].name) st = sim.sensorState(k);
      var pill = cpBox[c].pill;
      pill.textContent = t(STATE_KEY[st]);
      pill.className = 'pill' + (st === 'ready' ? ' ready' : st === 'offline' ? '' : ' warn');
    }
  }

  // ---------- main loop ----------
  var home = $('step-home');
  var lastReal = performance.now(), lastReadout = 0;
  function tick(ts) {
    var dt = Math.min(100, ts - lastReal);   // a background tab must not make the clock jump
    lastReal = ts;
    if (!home.hidden) {                      // nothing to draw while another step is open
      vnow += dt * speed;
      sim.advanceTo(vnow);
      disp.update(sim.frame);
      if (ts - lastReadout > 150) { lastReadout = ts; readout(); }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  App.onLang(readout);

  App.sim = sim;   // handy for tests
})();
