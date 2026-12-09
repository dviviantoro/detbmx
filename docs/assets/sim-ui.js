/* Draws the 7-segment display and wires the simulator controls to RaceSimCore. */
(function () {
  'use strict';
  var Core = window.RaceSimCore;
  if (!Core) return;
  var NS = 'http://www.w3.org/2000/svg';

  // Segment outlines for one 80 x 140 digit, in firmware bit order: a b c d e f g
  var POLY = [
    '8,6 14,0 66,0 72,6 66,12 14,12',          // a
    '74,10 80,16 80,60 74,66 68,60 68,16',     // b
    '74,74 80,80 80,124 74,130 68,124 68,80',  // c
    '8,134 14,128 66,128 72,134 66,140 14,140',// d
    '6,74 12,80 12,124 6,130 0,124 0,80',      // e
    '6,10 12,16 12,60 6,66 0,60 0,16',         // f
    '8,70 14,64 66,64 72,70 66,76 14,76'       // g
  ];

  function el(name, attrs) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  // Digit 3 is mounted upside down on the real display, so its dot sits at the top-left.
  // The firmware already compensates, so the shapes are drawn upright here.
  function LedDisplay(svg) {
    svg.setAttribute('viewBox', '0 0 490 152');
    var root = el('g', { transform: 'translate(12,5) skewX(-4)' });
    var segs = [];
    for (var d = 0; d < 4; d++) {
      var g = el('g', { transform: 'translate(' + (d * 116 + 10) + ',0)' });
      segs[d] = [];
      for (var b = 0; b < 7; b++) {
        var p = el('polygon', { points: POLY[b], 'class': 'seg' });
        g.appendChild(p);
        segs[d][b] = p;
      }
      var dp = d === 2 ? el('circle', { cx: -14, cy: 6, r: 7, 'class': 'seg' })
                       : el('circle', { cx: 92, cy: 134, r: 7, 'class': 'seg' });
      g.appendChild(dp);
      segs[d][7] = dp;
      root.appendChild(g);
    }
    svg.appendChild(root);
    var last = null;
    return {
      update: function (frame) {
        var key = frame.join(',');
        if (key === last) return;
        last = key;
        for (var d = 0; d < 4; d++)
          for (var b = 0; b < 8; b++)
            segs[d][b].classList.toggle('on', !!(frame[d] & (1 << b)));
      }
    };
  }

  var $ = function (id) { return document.getElementById(id); };
  var simSvg = $('sim-display'), heroSvg = $('hero-display');
  if (!simSvg || !heroSvg) return;
  var simDisp = LedDisplay(simSvg), heroDisp = LedDisplay(heroSvg);

  // ---------- serial log ----------
  var logEl = $('sim-log');
  var MAX_LINES = 160;
  function onLog(e) {
    var near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
    var d = document.createElement('div');
    d.className = 'ln ' + e.tag;
    var t = document.createElement('b');
    t.textContent = (e.t / 1000).toFixed(2).padStart(7, ' ');
    var tag = e.tag === 'display' ? 'display' : e.tag.replace('cp', 'chk ');
    d.appendChild(t);
    d.appendChild(document.createTextNode(tag + ' › ' + e.msg));
    logEl.appendChild(d);
    while (logEl.children.length > MAX_LINES) logEl.removeChild(logEl.children[1]);
    if (near) logEl.scrollTop = logEl.scrollHeight;
  }

  var sim = new Core.Sim({ onLog: onLog });
  var vnow = 0, speed = 1;

  // power both checkpoints, A first so it becomes "checkpoint 1"
  sim.setCpPower(0, true);
  sim.at(400, function () { sim.setCpPower(1, true); });

  // ---------- controls ----------
  var cpBox = [];
  document.querySelectorAll('[data-cp]').forEach(function (box) {
    var i = +box.getAttribute('data-cp');
    var power = box.querySelector('[data-role=power]');
    var mv = box.querySelector('[data-role=mv]');
    var label = box.querySelector('[data-role=label]');
    var cross = box.querySelector('[data-role=cross]');
    var sensor = box.querySelector('[data-role=sensor]');
    var idle = box.querySelector('[data-role=idle]');
    var idleLabel = box.querySelector('[data-role=idlelabel]');
    var win = box.querySelector('.win');
    var pill = box.querySelector('[data-role=state]');
    cpBox[i] = { power: power, mv: mv, cross: cross, pill: pill };

    // mark the ready window (IDLE_MIN_MM .. IDLE_MAX_MM) under the slider; 16 px = thumb width
    var lo = +idle.min, hi = +idle.max, C = Core.CFG;
    win.style.left = 'calc(8px + (100% - 16px) * ' + ((C.IDLE_MIN_MM - lo) / (hi - lo)) + ')';
    win.style.width = 'calc((100% - 16px) * ' + ((C.IDLE_MAX_MM - C.IDLE_MIN_MM) / (hi - lo)) + ')';
    function showIdle() {
      var v = +idle.value;
      idleLabel.textContent = (v / 1000).toFixed(2) + ' m';
      sim.setIdleMm(i, v);
    }
    idle.addEventListener('input', showIdle);
    showIdle();
    sensor.addEventListener('change', function () { sim.setSensor(i, sensor.checked); });
    function showMv() {
      var v = +mv.value;
      label.textContent = (v / 1000).toFixed(2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
      sim.cps[i].mv = v;
    }
    mv.addEventListener('input', showMv);
    showMv();
    power.addEventListener('change', function () {
      sim.setCpPower(i, power.checked);
      cross.classList.toggle('off', !power.checked);
      onLog({ t: sim.now, tag: 'cp' + sim.cps[i].name, msg: power.checked ? 'power on, measuring baseline...' : 'power off' });
    });
    cross.addEventListener('click', function () { doCross(i); });
  });

  function doCross(i) {
    if (!sim.cross(i)) {
      if (!sim.cps[i].on) onLog({ t: sim.now, tag: 'display', msg: '(checkpoint ' + sim.cps[i].name + ' is off, nothing was sent)' });
      else onLog({ t: sim.now, tag: 'cp' + sim.cps[i].name, msg: 'nothing detected: the distance sensor is not available' });
    }
  }

  var own = $('own-mv'), ownLabel = $('own-label');
  function showOwn() {
    var v = +own.value;
    sim.ownMv = v;
    ownLabel.textContent = (v / 1000).toFixed(2) + ' V · ' + Core.batteryPercentFromMv(v) + ' %';
  }
  own.addEventListener('input', showOwn);
  showOwn();

  $('btn-short').addEventListener('click', function () { sim.shortPress(); });
  $('btn-long').addEventListener('click', function () { sim.longPress(); });
  $('btn-reboot').addEventListener('click', function () { sim.reboot(); });

  $('sim-speed').addEventListener('change', function (e) { speed = +e.target.value; });
  var loss = $('sim-loss'), lossLabel = $('loss-label');
  loss.addEventListener('input', function () { sim.lossPct = +loss.value; lossLabel.textContent = loss.value + ' %'; });

  $('btn-race').addEventListener('click', function () {
    if (!sim.cps[0].on || !sim.cps[1].on) {
      onLog({ t: sim.now, tag: 'display', msg: '(switch both checkpoints on first)' });
      return;
    }
    if (sim.state !== Core.ST_READY || sim.mode === Core.MODE_TEST) {
      if (sim.mode === Core.MODE_TEST) sim.serialNextMode(); else sim.serialReset();
    }
    sim.at(sim.now + 600, function () { sim.cross(0); });
    sim.at(sim.now + 600 + 4200 + 60, function () { sim.cross(1); });
  });

  // same letters the real display's serial port understands
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target && e.target.tagName;
    if (t === 'SELECT' || t === 'TEXTAREA') return;
    var k = e.key.toLowerCase();
    if (k === 'a') doCross(0);
    else if (k === 'b') doCross(1);
    else if (k === 'r') sim.serialReset();
    else if (k === 'm') sim.serialNextMode();
  });

  // ---------- readout ----------
  var rState = $('r-state'), rMode = $('r-mode'), rGate = $('r-gate'), rLink = $('r-link'), rTime = $('r-time'), hwEl = $('sim-hw');
  var hwChips = [];
  for (var i = 0; i < 4; i++) { var c = document.createElement('b'); c.textContent = '00'; hwEl.appendChild(c); hwChips.push(c); }
  var lastReadout = 0;
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }

  var STATE_TEXT = { ready: 'ready', range: 'out of range', fault: 'no sensor', offline: 'offline' };
  var STATE_SHORT = { ready: 'ready', range: 'range', fault: 'no sensor', offline: 'offline' };

  function updateReadout() {
    var booting = sim.now < sim.bootEnd;
    rState.textContent = booting ? 'BOOT' : Core.STATE_NAMES[sim.state];
    rMode.textContent = 'P' + (sim.mode + 1) + ' ' + Core.MODE_NAMES[sim.mode];
    rGate.textContent = sim.startSlot >= 0 ? 'chk ' + (sim.startSlot + 1) + ' (' + sim.sources[sim.startSlot].label + ')' : 'none';
    var l = [];
    for (var s = 0; s < 2; s++) {
      var src = sim.sources[s];
      l.push((s + 1) + (src.used ? '=' + src.label : '') + ' ' + STATE_SHORT[sim.sensorState(s)]);
    }
    rLink.textContent = l.join('  ');
    // the pill on each checkpoint panel shows what the DISPLAY thinks of that checkpoint
    for (var c = 0; c < 2; c++) {
      var st = 'offline';
      for (var k = 0; k < 4; k++) if (sim.sources[k].used && sim.sources[k].label === sim.cps[c].name) st = sim.sensorState(k);
      var pill = cpBox[c].pill;
      pill.textContent = STATE_TEXT[st];
      pill.className = 'pill' + (st === 'ready' ? ' ready' : st === 'offline' ? '' : ' warn');
    }
    var ms = sim.elapsedMs();
    rTime.textContent = pad(Math.floor(ms / 60000), 2) + ':' + pad(Math.floor(ms / 1000) % 60, 2) + '.' + pad(Math.floor((ms % 1000) / 10), 2);
    var hw = sim.hardwareBytes();
    for (var h = 0; h < 4; h++) hwChips[h].textContent = Core.hex2(hw[h]);
  }

  // ---------- main loop ----------
  var lastReal = performance.now();
  function tick(t) {
    var dt = Math.min(100, t - lastReal);   // a background tab must not make the clock jump
    lastReal = t;
    vnow += dt * speed;
    sim.advanceTo(vnow);
    simDisp.update(sim.frame);
    heroDisp.update(sim.frame);
    if (t - lastReadout > 100) { lastReadout = t; updateReadout(); }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
