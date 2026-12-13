/* Step 2, under the three parts: one console per board of the timer set (display, checkpoint 1 and 2), over
   Web Serial. Each shows the board's log with short explanations, sends it commands and saves the log.
   The logic is in console-core.js; the serial work in serial-helper.js, loaded when a button needs it. */
(function () {
  'use strict';
  var App = window.DetBMX, Console = App && App.Console, Peer = App && App.Peer;
  if (!App || !Console || !Peer) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var grid = $('con-grid'), template = $('con-template');
  if (!grid || !template) return;

  var KEEP = 2000;                 // lines per board
  var HINT_AGAIN_MS = 15000;       // a repeating problem is explained again after this long

  var PANELS = [
    { name: 'display', kind: 'display', title: 'conDisplay', help: 'conHelpDisplay', quick: [['conReset', 'r'], ['conMode', 'm']] },
    { name: 'checkpoint-1', kind: 'checkpoint', title: 'conCp1', help: 'conHelpCp', quick: [['conShow', '?'], ['conLearn', 'c'], ['conApply', null]] },
    { name: 'checkpoint-2', kind: 'checkpoint', title: 'conCp2', help: 'conHelpCp', quick: [['conShow', '?'], ['conLearn', 'c'], ['conApply', null]] }
  ];

  var helper = null;
  function loadHelper() {
    if (!helper) helper = import(new URL('assets/serial-helper.js', document.baseURI).href);
    return helper;
  }
  function nothing() {}

  function el(tag, cls, key) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (key) { n.setAttribute('data-t', key); n.innerHTML = t(key); }
    return n;
  }

  // ---------- one line into a panel ----------
  function add(p, text, cls) {
    var box = p.box, atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    var row = el('div', cls);
    row.textContent = p.log.add(new Date(), text);
    box.appendChild(row);
    while (box.childNodes.length > p.log.lines.length) box.removeChild(box.firstChild);
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function note(p, key) { add(p, '-- ' + t(key), 'sys'); }

  function receive(p, line) {
    if (!line) return;
    add(p, line, Console.isRoutine(line) ? 'routine' : '');
    var kind = Console.kindOf(line);
    if (kind && kind !== p.kind && !p.toldWrong) {
      p.toldWrong = true;
      note(p, p.kind === 'display' ? 'conWrongDisplay' : 'conWrongCp');
    }
    var hint = Console.hintFor(kind || p.kind, line), now = Date.now();
    if (hint && !(now - p.explained[hint] < HINT_AGAIN_MS)) {
      p.explained[hint] = now;
      add(p, t(hint), 'hint');
    }
    // the display repeats its address: step B can take it from here
    var mac = p.kind === 'display' && App.pair && Peer.findAddress(line);
    if (mac) {
      var known = App.pair.getMac();
      if (!known) App.pair.got(mac);
      else if (Peer.formatMac(known) !== Peer.formatMac(mac) && !p.toldAddress) { p.toldAddress = true; note(p, 'conOtherAddress'); }
    }
  }

  // ---------- connecting ----------
  function show(p) {
    var on = !!p.transport;
    p.card.classList.toggle('on', on);
    p.state.setAttribute('data-t', on ? 'conOn' : 'conOff');
    p.state.textContent = t(on ? 'conOn' : 'conOff');
    p.connect.setAttribute('data-t', on ? 'conDisconnect' : 'conConnect');
    p.connect.textContent = t(on ? 'conDisconnect' : 'conConnect');
    p.connect.disabled = p.busy;
    p.needPort.forEach(function (n) { n.disabled = !on; });
  }

  async function read(p, transport) {
    try {
      while (p.transport === transport) {
        var line = await transport.nextLine(1000);
        if (line !== null && p.transport === transport) receive(p, line);
      }
    } catch (e) {
      if (p.transport === transport) disconnect(p, 'conClosed');
    }
  }

  async function connect(p) {
    if (!navigator.serial || p.busy) return;
    var port = null, opened = false;
    p.busy = true; show(p);
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      opened = true;
      if (port.setSignals) await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(nothing);
      var H = await loadHelper();
      p.transport = H.openSerial(port);
      p.toldWrong = p.toldAddress = false;
      p.explained = {};
      note(p, 'conConnected');
      read(p, p.transport);
    } catch (e) {
      if (opened) await port.close().catch(nothing);     // never close a port somebody else holds
      if (!e || e.name !== 'NotFoundError') note(p, 'conBusy');   // NotFoundError: the chooser was closed
    }
    p.busy = false; show(p);
  }

  function disconnect(p, why) {
    var transport = p.transport;
    if (!transport) return;
    p.transport = null;
    note(p, why || 'conDisconnected');
    show(p);
    transport.close().catch(nothing);
  }

  function send(p, text) {
    if (!p.transport || !text) return;
    add(p, '> ' + text, 'sent');
    p.transport.write(text + '\n').catch(function () { disconnect(p, 'conClosed'); });
  }

  // ---------- saving ----------
  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = Console.fileName(name, new Date());
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- building the three panels ----------
  var panels = PANELS.map(function (def) {
    var card = template.content.firstElementChild.cloneNode(true);
    var find = function (s) { return card.querySelector(s); };
    var p = {
      name: def.name, kind: def.kind, card: card, box: find('.con-log'), state: find('.con-state'), connect: find('.con-connect'),
      log: new Console.Log(KEEP), transport: null, busy: false, explained: {}, needPort: []
    };
    card.setAttribute('data-con', def.name);
    var title = find('h4');
    title.setAttribute('data-t', def.title);
    title.innerHTML = t(def.title);
    var help = find('.con-help');
    help.setAttribute('data-t', def.help);
    help.innerHTML = t(def.help);

    def.quick.forEach(function (q) {
      var b = el('button', 'btn ghost small', q[0]);
      b.type = 'button';
      b.addEventListener('click', function () {
        if (q[1] !== null) { send(p, q[1]); return; }
        var chosen = App.pair && App.pair.getSettings();      // "save the settings of step C"
        if (chosen) send(p, Peer.setCommand(chosen)); else note(p, 'conBadSettings');
      });
      find('.con-quick').appendChild(b);
      p.needPort.push(b);
    });

    var input = find('.con-send input');
    p.needPort.push(input, find('.con-send button'));
    find('.con-send').addEventListener('submit', function (e) {
      e.preventDefault();
      send(p, input.value.trim());
      input.value = '';
    });
    p.connect.addEventListener('click', function () { if (p.transport) disconnect(p); else connect(p); });
    find('.con-clear').addEventListener('click', function () { p.log.clear(); p.box.textContent = ''; p.explained = {}; });
    find('.con-save').addEventListener('click', function () { download(p.name, p.log.text()); });

    grid.appendChild(card);
    show(p);
    return p;
  });

  $('con-hide').addEventListener('change', function (e) { grid.classList.toggle('hide-routine', e.target.checked); });
  $('con-saveall').addEventListener('click', function () {
    download('timer-set', panels.map(function (p) { return '=== ' + p.name + ' ===\n' + p.log.text(); }).join('\n'));
  });
  if (!navigator.serial) {
    $('con-unsupported').hidden = false;
    panels.forEach(function (p) { p.connect.disabled = true; });
  }

  // The installer and the address button need the port: give it up before they ask for it.
  document.addEventListener('click', function (e) {
    var target = e.target && e.target.closest && e.target.closest('#step-install esp-web-install-button, #addr-read');
    if (target) panels.forEach(function (p) { disconnect(p, 'conForInstall'); });
  }, true);

  App.onLang(function () {
    panels.forEach(function (p) {
      show(p);
      if (!navigator.serial) p.connect.disabled = true;
    });
  });
})();
