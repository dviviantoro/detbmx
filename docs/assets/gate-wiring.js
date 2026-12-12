/* The gate build page: the wiring of the light indicator and of the gate controller, drawn like the timer set's.
   Every block is two boards side by side with numbered, coloured wires and a tick list under it. Parts that sit ON a wire
   (resistors, a capacitor, a diode) are not drawn: they come as extra lines in the tick list.
   The drawing and counting helpers live in app.js (App.wire); this file only says what is wired to what.

   Names that start with @ are looked up in the dictionary (i18n-gate-build.js); everything else is printed as it is
   (pin names such as GPIO5 or LV1 are the same in every language). */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App) return;
  var t = App.t;

  // wires: [leftPin, rightPin, colour, 'part on the wire' (optional), 'optional note key' (optional)]
  // x: extra parts, written as dictionary keys gb_<id>_x1, x2 ...   (count = how many)
  var DEVICES = {
    gl: [   // the light indicator (ESP-01)
      { id: 'lreg', l: ['@gb_n_supply', ['+5 V', 'GND']], r: ['@gb_n_reg', ['IN', 'GND']], w: [[0, 0, 'red'], [1, 1, 'ink']], x: 0 },
      { id: 'lesp', l: ['@gb_n_reg', ['3V3', 'GND']], r: ['ESP-01', ['3V3', 'GND']], w: [[0, 0, 'amber'], [1, 1, 'ink']], x: 3 },
      { id: 'lprog', l: ['ESP-01', ['TX', 'RX', 'GND', 'GPIO0', 'GND']], r: ['@gb_n_header', ['TX', 'RX', 'GND', '@gb_n_jumpA', '@gb_n_jumpB']],
        w: [[0, 0, 'blue'], [1, 1, 'green'], [2, 2, 'ink'], [3, 3, 'purple'], [4, 4, 'ink']], x: 0 },
      { id: 'lconv', l: ['@gb_n_espRails', ['GPIO2', '3V3', '5 V', 'GND']], r: ['@gb_n_conv', ['LV1', 'LV', 'HV', 'GND']],
        w: [[0, 0, 'blue'], [1, 1, 'amber'], [2, 2, 'red'], [3, 3, 'ink']], x: 1 },
      { id: 'lring', l: ['@gb_n_dataOut', ['HV1', 'DOUT 1', 'DOUT 2', 'DOUT 3']], r: ['@gb_n_dataIn', ['DIN 1', 'DIN 2', 'DIN 3', 'DIN 4']],
        w: [[0, 0, 'green', '330 Ω'], [1, 1, 'blue'], [2, 2, 'amber'], [3, 3, 'purple']], x: 2 },
      { id: 'lbat', meter: { board: 'ESP-01', pin: 'TOUT', r1: '150 kΩ', r2: '10 kΩ' }, x: 1 }
    ],
    gc: [   // the gate controller (ESP32-C3)
      { id: 'camp', l: ['@gb_n_c3Rails', ['GPIO5', 'GPIO7', 'GPIO6', '5 V', 'GND']], r: ['@gb_n_amp', ['BCLK', 'LRC', 'DIN', 'VIN', 'GND']],
        w: [[0, 0, 'blue'], [1, 1, 'green'], [2, 2, 'purple'], [3, 3, 'red'], [4, 4, 'ink']], x: 1 },
      { id: 'cinp', l: ['ESP32-C3', ['3V3', 'GPIO1', 'GPIO3', 'GPIO2', '3V3']], r: ['@gb_n_inputs', ['@gb_n_pedA', '@gb_n_pedB', '@gb_n_volUp', '@gb_n_volDn', '@gb_n_btn33']],
        w: [[0, 0, 'amber'], [1, 1, 'blue'], [2, 2, 'green'], [3, 3, 'purple'], [4, 4, 'amber']], x: 3 },
      { id: 'cconv', l: ['@gb_n_c3Rails', ['3V3', '5 V', 'GND', 'GPIO8', 'GPIO10', 'GPIO20', 'GPIO21']], r: ['@gb_n_conv', ['LV', 'HV', 'GND', 'LV1', 'LV2', 'LV3', 'LV4']],
        w: [[0, 0, 'amber'], [1, 1, 'red'], [2, 2, 'ink'], [3, 3, 'blue'], [4, 4, 'green'], [5, 5, 'purple'], [6, 6, 'blue', '', 'gb_optDir']], x: 0 },
      { id: 'cout', l: ['@gb_n_conv', ['HV1', 'HV2', 'HV3', 'HV4']], r: ['@gb_n_outs', ['LED 1 DIN', 'RS-485 DI', 'RS-485 RO', 'RS-485 DE+RE']],
        w: [[0, 0, 'blue'], [1, 1, 'green'], [2, 2, 'purple'], [3, 3, 'amber', '', 'gb_optDir']], x: 4 },
      { id: 'cbat', meter: { board: 'ESP32-C3', pin: 'GPIO0', r1: '100 kΩ', r2: '18 kΩ' }, x: 1 },
      { id: 'cmag', l: ['@gb_n_mos', ['Signal', 'GND', '@gb_n_mosOut']], r: ['@gb_n_c3Mag', ['GPIO4', 'GND', '@gb_n_magMinus']],
        w: [[0, 0, 'blue'], [1, 1, 'ink'], [2, 2, 'amber']], x: 3 },
      { id: 'cpwr', x: 3 }
    ]
  };

  function name(s) { return s.charAt(0) === '@' ? t(s.slice(1)) : s; }
  function names(a) { return a.map(name); }

  // a resistor symbol, for the parts that are not drawn on the diagram
  var RES = '<svg class="ressym" viewBox="0 0 30 12" aria-hidden="true"><path d="M0 6H5L7 1L11 11L15 1L19 11L23 1L25 6H30" fill="none" stroke="#e8e4d6" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';

  function tick(dev, n, swatch, html) {
    var id = dev + '-' + n, on = App.wire.ticked(id);
    return '<li' + (on ? ' class="ok"' : '') + '><label><input type="checkbox" data-wire="' + id + '"' + (on ? ' checked' : '') + '>' +
           '<span class="wno">' + n + '</span>' + swatch + '<span>' + html + '</span></label></li>';
  }

  // one block; returns its html and the number the next block starts at
  function block(dev, spec, num, n0) {
    var W = App.wire, e = W.esc, id = spec.id, li = '', diagram = '', n = n0;
    var title = t('gb_' + id), note = t('gb_' + id + '_n'), check = t('gb_' + id + '_c');
    if (spec.meter) {
      var m = spec.meter, cols = ['red', 'purple', 'ink', 'blue'];
      diagram = W.meterDiagram(m.board, m.pin, n0, m.r1, m.r2, m.pin);
      for (var i = 0; i < 4; i++) {
        var txt = i < 3 ? t('mw' + (i + 1)) : t('gb_mw4', { pin: m.pin, board: m.board });
        li += tick(dev, n++, '<span class="swatch" style="background:' + W.COL[cols[i]] + '"></span>', txt);
      }
    } else if (spec.w) {
      var lName = name(spec.l[0]), rName = name(spec.r[0]), lPins = names(spec.l[1]), rPins = names(spec.r[1]);
      var wires = spec.w.map(function (w) { return { n: n++, l: w[0], r: w[1], c: w[2], via: w[3] || '', opt: w[4] }; });
      diagram = W.pinDiagram(lName, lPins, rName, rPins, wires);
      wires.forEach(function (w) {
        li += tick(dev, w.n, '<span class="swatch" style="background:' + W.COL[w.c] + '"></span>',
          e(lName) + ' <b>' + e(lPins[w.l]) + '</b> → ' + (w.via ? e(t('gb_through', { part: w.via })) + ' → ' : '') + e(rName) + ' <b>' + e(rPins[w.r]) + '</b>' +
          (w.opt ? ' <i class="opt">(' + e(t(w.opt)) + ')</i>' : ''));
      });
    }
    for (var k = 1; k <= spec.x; k++) li += tick(dev, n++, RES, t('gb_' + id + '_x' + k));
    var num_ = num + '. ' + e(title);
    return {
      html: '<section class="wirebox"><h3>' + num_ + '</h3><p>' + note + '</p>' +
            (diagram ? '<div class="diagram">' + diagram + '</div>' : '') +
            '<ul class="wires">' + li + '</ul>' +
            (spec.x && diagram && spec.w ? '<p class="partnote">' + e(t('gb_notDrawn')) + '</p>' : '') +
            (check ? '<div class="tip"><p>' + check + '</p></div>' : '') + '</section>',
      next: n
    };
  }

  // how many ticks a device has
  function total(dev) {
    var n = 0;
    (DEVICES[dev] || []).forEach(function (s) { n += (s.meter ? 4 : s.w ? s.w.length : 0) + (s.x || 0); });
    return n;
  }

  function render() {
    [['gl', 'gwires-light'], ['gc', 'gwires-ctrl']].forEach(function (d) {
      var host = document.getElementById(d[1]);
      if (!host) return;
      var html = '', n = 1;
      DEVICES[d[0]].forEach(function (spec, i) {
        var b = block(d[0], spec, i + 1, n);
        html += b.html; n = b.next;
      });
      host.innerHTML = html;
    });
  }

  App.gateWiring = { render: render, total: total, devices: DEVICES };
})();
