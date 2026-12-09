/* Page logic: step router, wiring diagrams with tick-boxes, blinking examples, language. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };

  // ======================= pages =======================
  var TIMER_STEPS = ['build', 'install', 'place', 'race'];
  var GATE_STEPS = ['gate-build', 'gate-install', 'gate-place', 'gate-start'];
  var PAGES = ['home', 'timer', 'gate'].concat(TIMER_STEPS, GATE_STEPS);
  var TITLES = {
    home: '', timer: 'Timer set', gate: 'Gate controller',
    build: 'Timer set · 1 Build', install: 'Timer set · 2 Load programs', place: 'Timer set · 3 Set up', race: 'Timer set · 4 Race',
    'gate-build': 'Gate controller · 1 Build', 'gate-install': 'Gate controller · 2 Load programs',
    'gate-place': 'Gate controller · 3 Set up', 'gate-start': 'Gate controller · 4 Start'
  };

  function route() {
    var h = (location.hash || '#home').slice(1);
    if (PAGES.indexOf(h) < 0) h = 'home';
    PAGES.forEach(function (s) { $('step-' + s).hidden = s !== h; });
    var inTimer = h === 'timer' || TIMER_STEPS.indexOf(h) >= 0;
    var inGate = h === 'gate' || GATE_STEPS.indexOf(h) >= 0;
    $('stepper-timer').hidden = !inTimer;
    $('stepper-gate').hidden = !inGate;
    document.querySelectorAll('[data-help]').forEach(function (n) {
      var p = n.getAttribute('data-help');
      n.hidden = !((p === 'timer' && inTimer) || (p === 'gate' && inGate));
    });
    document.querySelectorAll('nav.main a').forEach(function (a) {
      var on = a.getAttribute('data-route').split(' ').indexOf(h) >= 0;
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    [['stepper-timer', TIMER_STEPS, 'timer'], ['stepper-gate', GATE_STEPS, 'gate']].forEach(function (g) {
      var cur = h === g[2] ? -1 : g[1].indexOf(h);
      document.querySelectorAll('#' + g[0] + ' a').forEach(function (a) {
        var r = a.getAttribute('data-route'), i = r === g[2] ? -1 : g[1].indexOf(r);
        if (r === h) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
        a.classList.toggle('done', cur >= 0 && i >= 0 && i < cur);
      });
    });
    document.title = (TITLES[h] ? TITLES[h] + ' · ' : '') + 'DetBMX';
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // ======================= wiring diagrams =======================
  var COL = { blue: '#2563eb', amber: '#f59e0b', green: '#16a34a', red: '#dc2626', ink: '#14213d', purple: '#9333ea' };

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  // a bare number on a board means a pin: say so ("pin 4"); names like GND or DATA stay as they are
  function pinName(p) { return /^\d+$/.test(p) ? t('pinWord') + ' ' + p : p; }

  // Two boards side by side, one coloured wire per connection. wires: [{n, l, r, c}] (pin indexes)
  function pinDiagram(lName, lPins, rName, rPins, wires) {
    var W = 640, rowH = 46, top = 62, rows = Math.max(lPins.length, rPins.length), H = top + rows * rowH + 8;
    var lx = 206, rx = W - 206;
    var y = function (i) { return top + i * rowH + 14; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">';
    s += '<rect class="box" x="16" y="8" width="190" height="' + (H - 16) + '" rx="16"/>';
    s += '<rect class="box" x="' + rx + '" y="8" width="190" height="' + (H - 16) + '" rx="16"/>';
    s += '<text class="nm" x="111" y="40">' + esc(lName) + '</text><text class="nm" x="' + (rx + 95) + '" y="40">' + esc(rName) + '</text>';
    wires.forEach(function (w) {
      var ly = y(w.l), ry = y(w.r);
      s += '<path class="w" stroke="' + COL[w.c] + '" d="M' + lx + ',' + ly + ' C' + (lx + 130) + ',' + ly + ' ' + (rx - 130) + ',' + ry + ' ' + rx + ',' + ry + '"/>';
    });
    lPins.forEach(function (p, i) {
      s += '<circle cx="' + lx + '" cy="' + y(i) + '" r="8" fill="#fff" stroke="#14213d" stroke-width="3"/><text class="pin r" x="' + (lx - 16) + '" y="' + (y(i) + 5) + '">' + esc(pinName(p)) + '</text>';
    });
    rPins.forEach(function (p, i) {
      s += '<circle cx="' + rx + '" cy="' + y(i) + '" r="8" fill="#fff" stroke="#14213d" stroke-width="3"/><text class="pin" x="' + (rx + 16) + '" y="' + (y(i) + 5) + '">' + esc(pinName(p)) + '</text>';
    });
    wires.forEach(function (w) {
      [[lx + 34, y(w.l)], [rx - 34, y(w.r)]].forEach(function (p) {
        s += '<circle class="badge" cx="' + p[0] + '" cy="' + p[1] + '" r="13"/><text class="badgetxt" x="' + p[0] + '" y="' + p[1] + '">' + w.n + '</text>';
      });
    });
    return s + '</svg>';
  }

  // Battery -> resistor -> middle point -> resistor -> GND, middle point to a pin.
  function meterDiagram(boardName, pin, n0) {
    var s = '<svg viewBox="0 0 640 350" aria-hidden="true">';
    var line = function (x1, y1, x2, y2, c) { return '<path class="w" stroke="' + COL[c] + '" d="M' + x1 + ',' + y1 + ' L' + x2 + ',' + y2 + '"/>'; };
    s += line(150, 43, 150, 80, 'red') + line(150, 150, 150, 222, 'purple') + line(150, 296, 150, 318, 'ink') + line(150, 186, 400, 186, 'blue');
    s += '<rect class="part" x="130" y="76" width="40" height="78" rx="6"/><rect class="part" x="130" y="218" width="40" height="78" rx="6"/>';
    s += '<circle cx="150" cy="34" r="10" fill="#dc2626" stroke="#14213d" stroke-width="3"/><circle cx="150" cy="326" r="10" fill="#14213d"/>';
    s += '<circle cx="150" cy="186" r="9" fill="#9333ea" stroke="#14213d" stroke-width="3"/>';
    s += '<text class="lbl" x="172" y="39">' + esc(t('mBat')) + '</text><text class="lbl" x="172" y="331">' + esc(t('mGnd')) + '</text>';
    s += '<text class="lbl" x="184" y="120">' + esc(t('mRes1')) + ' · 100 kΩ</text><text class="lbl" x="184" y="262">' + esc(t('mRes2')) + ' · 100 kΩ</text>';
    s += '<text class="lbl m" x="275" y="174">' + esc(t('mMid')) + '</text>';
    s += '<rect class="box" x="400" y="148" width="200" height="76" rx="16"/><circle cx="400" cy="186" r="8" fill="#fff" stroke="#14213d" stroke-width="3"/>';
    s += '<text class="nm" x="505" y="180">' + esc(boardName) + '</text><text class="pin" x="505" y="206" style="text-anchor:middle">' + esc(t('pinWord')) + ' ' + esc(pin) + '</text>';
    [[150, 62], [150, 204], [150, 307], [275, 200]].forEach(function (p, i) {
      s += '<circle class="badge" cx="' + p[0] + '" cy="' + p[1] + '" r="13"/><text class="badgetxt" x="' + p[0] + '" y="' + p[1] + '">' + (n0 + i) + '</text>';
    });
    return s + '</svg>';
  }

  var store = {};
  try { store = JSON.parse(localStorage.getItem('detbmx-wires') || '{}') || {}; } catch (e) { store = {}; }
  function save() { try { localStorage.setItem('detbmx-wires', JSON.stringify(store)); } catch (e) {} }

  function wireItem(dev, w, html) {
    var id = dev + '-' + w.n;
    return '<li' + (store[id] ? ' class="ok"' : '') + '><label><input type="checkbox" data-wire="' + id + '"' + (store[id] ? ' checked' : '') + '>' +
           '<span class="wno">' + w.n + '</span><span class="swatch" style="background:' + COL[w.c] + '"></span><span>' + html + '</span></label></li>';
  }

  // one block: heading, note, diagram, tick list
  function pinBlock(dev, num, title, note, extra, lName, lPins, rName, rPins, wires) {
    var li = wires.map(function (w) {
      return wireItem(dev, w, esc(lName) + ' <b>' + esc(pinName(lPins[w.l])) + '</b> → ' + esc(rName) + ' <b>' + esc(pinName(rPins[w.r])) + '</b>');
    }).join('');
    return '<section class="wirebox"><h3>' + num + '. ' + esc(title) + '</h3><p>' + note + '</p>' +
           '<div class="diagram">' + pinDiagram(lName, lPins, rName, rPins, wires) + '</div><ul class="wires">' + li + '</ul>' +
           (extra ? '<div class="tip"><p>' + extra + '</p></div>' : '') + '</section>';
  }

  function meterBlock(dev, num, boardName, pin, n0) {
    var cols = ['red', 'purple', 'ink', 'blue'];
    var li = [0, 1, 2, 3].map(function (i) {
      return wireItem(dev, { n: n0 + i, c: cols[i] }, t('mw' + (i + 1), { pin: pin }));
    }).join('');
    return '<section class="wirebox"><h3>' + num + '. ' + esc(t('wMeter')) + '</h3><p>' + t('wMeterNote') + '</p>' +
           '<div class="diagram">' + meterDiagram(boardName, pin, n0) + '</div><ul class="wires">' + li + '</ul></section>';
  }

  function renderWiring() {
    var dispBox = t('wBox');
    $('wires-display').innerHTML =
      pinBlock('d', 1, t('wDisp'), t('wDispNote'), t('wDispPower'), 'ESP32-C3', ['4', '5', '6', 'GND'], dispBox, ['DATA', 'CLK', 'LATCH', 'GND'], [
        { n: 1, l: 0, r: 0, c: 'blue' }, { n: 2, l: 1, r: 1, c: 'amber' }, { n: 3, l: 2, r: 2, c: 'green' }, { n: 4, l: 3, r: 3, c: 'ink' }]) +
      pinBlock('d', 2, t('wBtn'), t('wBtnNote'), '', 'ESP32-C3', ['3', 'GND'], t('wBoxBtn'), [t('leg1'), t('leg2')], [
        { n: 5, l: 0, r: 0, c: 'purple' }, { n: 6, l: 1, r: 1, c: 'ink' }]) +
      meterBlock('d', 3, 'ESP32-C3', '0', 7);
    $('wires-cp').innerHTML =
      pinBlock('c', 1, t('wSensor'), t('wSensorNote'), '', 'ESP32', ['3V3', 'GND', '21', '22'], t('wBoxSensor'), ['VIN', 'GND', 'SDA', 'SCL'], [
        { n: 1, l: 0, r: 0, c: 'red' }, { n: 2, l: 1, r: 1, c: 'ink' }, { n: 3, l: 2, r: 2, c: 'blue' }, { n: 4, l: 3, r: 3, c: 'amber' }]) +
      meterBlock('c', 2, 'ESP32', '34', 5);
    renderGateLists();
    count();
  }

  // the gate build and check lists: plain tick-boxes, written from the dictionary (g_w_<list>_<n>)
  var GATE_LISTS = { l1: 2, l2: 7, l3: 6, l4: 4, c2: 5, c3: 7, c4: 8, c5: 5, c6: 4, c7: 4, c8: 3, t: 12 };
  var GATE_GROUPS = [
    { el: 'count-glight', lists: ['l1', 'l2', 'l3', 'l4'], word: 'wiresLeft' },
    { el: 'count-gctrl', lists: ['c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'], word: 'wiresLeft' },
    { el: 'count-gtest', lists: ['t'], word: 'g_checksLeft' }
  ];
  function gateItem(key, n) {
    var id = 'g' + key + '-' + n;
    return '<li' + (store[id] ? ' class="ok"' : '') + '><label><input type="checkbox" data-wire="' + id + '"' + (store[id] ? ' checked' : '') + '>' +
           '<span class="wno">' + n + '</span><span>' + t('g_w_' + key + '_' + n) + '</span></label></li>';
  }
  function renderGateLists() {
    document.querySelectorAll('ul[data-gw]').forEach(function (ul) {
      var key = ul.getAttribute('data-gw'), total = GATE_LISTS[key] || 0, h = '';
      for (var i = 1; i <= total; i++) h += gateItem(key, i);
      ul.innerHTML = h;
    });
  }

  function count() {
    [['d', 10, 'count-display'], ['c', 8, 'count-cp']].forEach(function (d) {
      var n = 0;
      for (var i = 1; i <= d[1]; i++) if (store[d[0] + '-' + i]) n++;
      var el = $(d[2]);
      el.textContent = (n === d[1] ? '★ ' : '') + t('wiresLeft', { n: n, total: d[1] });
      el.style.color = n === d[1] ? 'var(--green)' : '';
    });
    GATE_GROUPS.forEach(function (g) {
      var el = $(g.el), n = 0, total = 0;
      if (!el) return;
      g.lists.forEach(function (key) {
        total += GATE_LISTS[key];
        for (var i = 1; i <= GATE_LISTS[key]; i++) if (store['g' + key + '-' + i]) n++;
      });
      el.textContent = (n === total ? '★ ' : '') + t(g.word, { n: n, total: total });
      el.style.color = n === total ? 'var(--green)' : '';
    });
  }

  document.addEventListener('change', function (e) {
    var id = e.target.getAttribute && e.target.getAttribute('data-wire');
    if (!id) return;
    if (e.target.checked) store[id] = true; else delete store[id];
    e.target.closest('li').classList.toggle('ok', e.target.checked);
    save();
    count();
  });

  // ======================= landing page: the real programs, looping a start and a race =======================
  // one frame loop for both little shows; each one only moves while the landing page is on screen
  (function () {
    var shows = [];
    var home = $('step-home'), last = performance.now();

    // the gate: a controller and its light, pedal pressed again and again; the four dots are the four rings
    var G = window.GateSimCore, lightsEl = $('hero-lights');
    if (G && lightsEl) {
      var dots = lightsEl.querySelectorAll('i'), shown = '', gsim = new G.Sim({ seed: 11, onLog: function () {}, onAudio: function () {}, onWire: function () {}, onEvent: function () {} });
      gsim.setLightPower(0, true);
      gsim.at(150, function () { gsim.setGatePower(0, true); });
      var glap = function (base) {
        gsim.at(base + 7000, function () { gsim.gates[0].setPedal(true); });
        gsim.at(base + 7900, function () { gsim.gates[0].setPedal(false); });
        gsim.at(base + 24000, function () { glap(gsim.now); });
      };
      glap(0);
      var gnow = 0;
      shows.push(function (dt) {
        gnow += dt; gsim.advanceTo(gnow);
        var r = gsim.lights[0].rings, key = r.map(function (x) { return x ? 1 : 0; }).join('');
        if (key === shown) return;
        shown = key;
        for (var k = 0; k < dots.length; k++) dots[k].classList.toggle('on', !!r[k]);
      });
    }

    // the timer: a checkpoint crossed, a second one crossed, the display shows the time
    var Core = window.RaceSimCore, svg = $('hero-display');
    if (Core && svg) {
      var disp = App.LedDisplay(svg);
      var sim = new Core.Sim({ onLog: function () {} });
      sim.setCpPower(0, true);
      sim.at(400, function () { sim.setCpPower(1, true); });
      sim.ownMv = 3950;
      var lap = function (base) {
        sim.at(base + 7600, function () { sim.cross(0); });
        sim.at(base + 7600 + 5370, function () { sim.cross(1); });
        sim.at(base + 7600 + 5370 + 4800, function () { sim.shortPress(); });
        sim.at(base + 7600 + 5370 + 5000, function () { lap(sim.now); });
      };
      lap(0);
      var vnow = 0;
      shows.push(function (dt) { vnow += dt; sim.advanceTo(vnow); disp.update(sim.frame); });
    }

    if (!shows.length || !home) return;
    function tick(ts) {
      var dt = Math.min(100, ts - last);
      last = ts;
      if (!home.hidden) shows.forEach(function (f) { f(dt); });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })();

  // ======================= start =======================
  // the LED table turns into cards on a phone: each cell gets the name of its column
  function labelTables() {
    document.querySelectorAll('table.ledtable').forEach(function (tb) {
      var heads = [].map.call(tb.querySelectorAll('thead th'), function (th) { return th.textContent; });
      tb.querySelectorAll('tbody tr').forEach(function (tr) {
        [].forEach.call(tr.querySelectorAll('td'), function (td, i) {
          td.setAttribute('data-label', heads[i + 1] || '');
          td.classList.toggle('none', td.textContent.trim() === '—');
        });
      });
    });
  }

  App.onLang(renderWiring);
  App.onLang(labelTables);
  App.initMinis();
  App.i18nStart();
  route();
})();
