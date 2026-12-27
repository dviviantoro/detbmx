/* The gate controller's lights page and the timer set's screens page (one page element): which of the two is shown,
   the light towers, the cycling display and the sound buttons. The battery and state pictures on the rings are drawn by the same code as the light indicator program
   (lib/gate_protocol/light_view.h, ported in gate-core.js), so they show what the real rings show. */
(function () {
  'use strict';
  var App = window.DetBMX, Core = window.GateSimCore;
  var page = document.getElementById('step-signals');
  if (!App || !Core || !page) return;
  var t = App.t, CFG = Core.CFG, NS = 'http://www.w3.org/2000/svg';
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  App.showSignals = function (set) {
    page.querySelectorAll('[data-set]').forEach(function (n) { n.hidden = n.getAttribute('data-set') !== set; });
  };

  // ======================= the light towers: four rings of 12 LEDs, the first ring at the top =======================
  var COLORS = { off: '#262b36', red: '#ff3b30', yellow: '#ffc414', green: '#2ee59d', purple: '#b06aff', white: '#ffffff', blue: '#3ea6ff', cyan: '#22e3ff' };
  var DARK = { tint: 'off', leds: 0 };

  function tower(svg) {
    svg.setAttribute('viewBox', '0 0 80 236');
    var rings = [];
    var body = document.createElementNS(NS, 'rect');
    body.setAttribute('x', 8); body.setAttribute('y', 2); body.setAttribute('width', 64); body.setAttribute('height', 232); body.setAttribute('rx', 30);
    body.setAttribute('class', 'tw-body');
    svg.appendChild(body);
    for (var r = 0; r < 4; r++) {
      var dots = [];
      for (var i = 0; i < CFG.RING_LEDS; i++) {
        var a = i / CFG.RING_LEDS * Math.PI * 2 - Math.PI / 2;
        var c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', (40 + Math.cos(a) * 19).toFixed(1));
        c.setAttribute('cy', (34 + r * 56 + Math.sin(a) * 19).toFixed(1));
        c.setAttribute('r', 4);
        c.setAttribute('fill', COLORS.off);
        svg.appendChild(c);
        dots.push(c);
      }
      rings.push(dots);
    }
    var shown = '';
    return function (frame) {
      var key = frame.map(function (x) { return x.tint + x.leds; }).join(',');
      if (key === shown) return;
      shown = key;
      frame.forEach(function (ring, r) {
        rings[r].forEach(function (dot, i) {
          var on = i < ring.leds && ring.tint !== 'off';
          dot.setAttribute('fill', on ? COLORS[ring.tint] : COLORS.off);
          dot.classList.toggle('lit', on);
        });
      });
    };
  }

  function whole(upTo) {                                    // the start sequence: whole rings, from the top (red) down
    return Core.RING_COLORS.map(function (c, r) { return r < upTo ? { tint: c, leds: CFG.RING_LEDS } : DARK; });
  }
  // the battery view and the controller's mark. own / ctrl: { v: volts } or null for "no reading"; asked: held both volume
  // buttons; state: what the controller says it is doing (GateState, master if left out), null when it is not heard
  var WAITING = 1, ALONE = 2, NO_MASTER = 3, MASTER = 4, SLAVE = 5, FAULT = 6;
  var FINE = { v: 12.1 }, FINE2 = { v: 12.2 };
  function gauges(now, asked, own, ctrl, state) {
    var view = new Core.LightView();
    view.begin(0, CFG.BAT_EMPTY_MV, CFG.BAT_FULL_MV);
    if (!asked) view.checking_ = false;
    var level = function (b) { return b ? Core.classifyBattery(b.v) : Core.BAT_UNKNOWN; };
    view.setOwn(level(own), own ? Math.round(own.v * 1000) : 0);
    if (state !== null) view.setController(now, ctrl ? Math.round(ctrl.v * 10) : 0, level(ctrl), state === undefined ? MASTER : state);
    if (asked) view.requestCheck(now);
    return view.frame(now);
  }

  var SCENES = {
    boot: function (ms) {
      var step = CFG.RING_TEST_STEP_MS, x = ms % (4 * step + 3000);
      if (x < 4 * step) return whole(Math.floor(x / step) + 1);
      return x < 4 * step + 2200 ? gauges(ms, true, { v: 12.2 }, { v: 12.3 }) : gauges(ms, false, { v: 12.2 }, { v: 12.3 });
    },
    start: function (ms) {
      var x = ms % 4600;
      if (x < 900 || x >= 3900) return whole(0);
      return whole(Math.min(4, Math.floor((x - 900) / CFG.LIGHT_STEP_MS) + 1));
    },
    check: function (ms) { return gauges(ms, true, { v: 12.1 }, { v: 11.2 }); },
    idle: function (ms) { return gauges(ms, false, FINE, FINE2); },
    master: function (ms) { return gauges(ms, false, FINE, FINE2, MASTER); },
    slave: function (ms) { return gauges(ms, false, FINE, FINE2, SLAVE); },
    status: function (ms) {                                  // every state in turn
      var states = [WAITING, ALONE, NO_MASTER, MASTER, SLAVE, FAULT, null];
      return gauges(ms, false, FINE, FINE2, states[Math.floor(ms / 1400) % states.length]);
    },
    low: function (ms) { return gauges(ms, false, { v: 12.1 }, { v: 10.5 }); },
    crit: function (ms) { return gauges(ms, false, { v: 12.1 }, { v: 10.0 }); },
    none: function (ms) { return gauges(ms, true, null, null, null); }
  };
  // what to show when the reader asked for no motion
  var STILL = { boot: whole(4), start: whole(4), low: gauges(0, true, { v: 12.1 }, { v: 10.5 }), crit: gauges(0, true, { v: 12.1 }, { v: 10.0 }),
                status: gauges(0, false, FINE, FINE2) };

  var towers = [].map.call(page.querySelectorAll('svg[data-tower]'), function (svg) {
    var name = svg.getAttribute('data-tower');
    return { name: name, draw: tower(svg) };
  });

  // ======================= the display before a race: the screens in turn, as long as the display unit shows them =======================
  var cycle = [
    { f: '1,o,2,o', ms: 2000, key: 'sg_c_link' },
    { f: 'b,0.,8.,5', ms: 1500, key: 'sg_c_b0' },
    { f: 'b,1.,9.,0', ms: 1500, key: 'sg_c_b1' },
    { f: 'b,2.,9.,9', ms: 1500, key: 'sg_c_b2' },
    { f: ',0.,0,0', ms: 3000, key: 'sg_c_time' }
  ];
  var bigSvg = document.getElementById('sg-cycle'), bigText = document.getElementById('sg-cycle-text');
  var dots = document.getElementById('sg-cycle-dots');
  var big = bigSvg && App.LedDisplay(bigSvg);
  cycle.forEach(function (c) { c.frame = App.parseMini(c.f)[0]; if (dots) dots.appendChild(document.createElement('i')); });
  var total = cycle.reduce(function (a, c) { return a + c.ms; }, 0), shownStep = -1;
  function showCycle(ms) {
    if (!big) return;
    var x = ms % total, i = 0;
    while (x >= cycle[i].ms) { x -= cycle[i].ms; i++; }
    if (i === shownStep) return;
    shownStep = i;
    big.update(cycle[i].frame);
    bigText.innerHTML = t(cycle[i].key);
    [].forEach.call(dots.children, function (d, k) { d.classList.toggle('on', k === i); });
  }

  // ======================= the gauge table: how full each number of LEDs is =======================
  var table = document.getElementById('sg-gauge');
  function renderGauge() {
    if (!table) return;
    var num = function (v) { var s = v.toFixed(1); return App.getLang() === 'id' ? s.replace('.', ',') : s; };
    var rows = [12, 9, 6, 4, 1].map(function (n) {
      // the voltage in the middle of those that light n LEDs, found with the firmware's own rule
      var lo = null, hi = null;
      for (var mv = 9000; mv <= 12600; mv += 10) if (Core.gaugeLeds(mv, CFG.BAT_EMPTY_MV, CFG.BAT_FULL_MV) === n) { if (lo === null) lo = mv; hi = mv; }
      var v = n === 12 ? 12.6 : n === 1 ? 10.2 : (lo + hi) / 2000;
      var level = Core.classifyBattery(n === 1 ? 10.0 : v);
      var tint = level === Core.BAT_GOOD ? ['#2ee59d', 'sg_green'] : level === Core.BAT_MEDIUM ? ['#ffc414', 'sg_yellow'] :
                 level === Core.BAT_LOW ? ['#ff3b30', 'sg_red'] : ['#ff3b30', 'sg_redBlink'];
      var bar = '';
      for (var i = 0; i < 12; i++) bar += i < n ? '<i style="background:' + tint[0] + '"></i>' : '<i class="off"></i>';   // an unlit LED is drawn by the stylesheet
      return '<tr><td><span class="ledbar' + (level === Core.BAT_CRITICAL ? ' blink' : '') + '">' + bar + '</span> <b>' + n + '</b></td><td>' +
             (n === 12 ? t('sg_orMore') : n === 1 ? t('sg_below', { v: num(v) }) : t('sg_about', { v: num(v) })) + '</td><td>' + t(tint[1]) + '</td></tr>';
    });
    table.innerHTML = '<thead><tr><th>' + t('sg_gauge_n') + '</th><th>' + t('sg_gauge_v') + '</th><th>' + t('sg_gauge_c') + '</th></tr></thead><tbody>' + rows.join('') + '</tbody>';
  }

  // ======================= sounds: the same clips the controller plays =======================
  var playing = null;
  page.querySelectorAll('[data-play]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (playing) playing.pause();
      playing = new Audio(new URL('audio/' + b.getAttribute('data-play') + '.mp3', document.baseURI).href);
      var p = playing.play();
      if (p && p.catch) p.catch(function () {});
    });
  });

  // ======================= one frame loop, only while the page is on screen =======================
  function draw(ms) {
    towers.forEach(function (w) { w.draw(still ? (STILL[w.name] || SCENES[w.name](0)) : SCENES[w.name](ms)); });
    showCycle(ms);
  }
  function tick(ts) {
    if (!page.hidden) draw(Math.floor(ts));
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  App.onLang(function () { renderGauge(); shownStep = -1; });
})();
