/* The gate "try it" page: the real gate programs (gate-core.js) in a 3D model (gate3d.js), plus a side panel that says
   in plain words what the three little lights on each controller mean right now. A serial monitor shows what the
   controllers would print. If the 3D model cannot start, the side panel still works on its own. */
(function () {
  'use strict';
  var Core = window.GateSimCore, App = window.DetBMX;
  if (!Core || !App) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var stepEl = $('step-gate');
  if (!stepEl) return;
  var CFG = Core.CFG;

  var sim = null;
  var vnow = 0, speed = 1;
  var scene = null, sceneState = 'idle';   // idle | loading | ready | failed
  var COLORS = { off: '#17191f', red: '#ff3b30', green: '#2ee59d', blue: '#3ea6ff', yellow: '#ffc414', purple: '#b06aff', white: '#ffffff' };

  // ---------- the serial monitor ----------
  var monLines = [];
  var monEl = $('gsim-log'), monDirty = false;
  function addLog(src, ms, text) {
    monLines.push({ src: src, ms: ms, text: text });
    if (monLines.length > 160) monLines.shift();
    monDirty = true;
  }
  function fmtMs(ms) { return (ms / 1000).toFixed(3); }
  function renderLog() {
    if (!monDirty || !monEl) return;
    monDirty = false;
    var open = monEl.closest('details');
    if (open && !open.open) return;
    var atEnd = monEl.scrollTop + monEl.clientHeight >= monEl.scrollHeight - 24;
    monEl.textContent = monLines.map(function (l) { return l.src + '  ' + fmtMs(l.ms) + '  ' + l.text; }).join('\n');
    if (atEnd) monEl.scrollTop = monEl.scrollHeight;
  }

  // ---------- sound: the real clips, through the browser's audio, only when the person switched sound on ----------
  var audio = { on: false, ctx: null, buf: {}, loading: null };
  function loadClips() {
    if (audio.loading) return audio.loading;
    var base = new URL('audio/', document.baseURI).href;
    audio.loading = Promise.all(['ready', 'go', 'master', 'slave'].map(function (k) {
      return fetch(base + k + '.mp3').then(function (r) { return r.arrayBuffer(); }).then(function (b) {
        return new Promise(function (res, rej) { audio.ctx.decodeAudioData(b, res, rej); });
      }).then(function (d) { audio.buf[k] = d; });
    })).catch(function (e) { if (window.console) console.warn('sound not available:', e && e.message); audio.on = false; refreshSoundBtn(); });
    return audio.loading;
  }
  function playClip(gate, clip, volume) {
    if (!audio.on || !audio.ctx || (clip !== 'beep' && !audio.buf[clip]) || speed !== 1 || volume === 0) return;
    var src;
    if (clip === 'beep') {                                    // the firmware makes this tone itself
      src = audio.ctx.createOscillator();
      src.frequency.value = 300 + 100 * volume;
    } else {
      src = audio.ctx.createBufferSource();
      src.buffer = audio.buf[clip];
    }
    var gain = audio.ctx.createGain();
    gain.gain.value = (volume * volume) / (CFG.VOLUME_MAX * CFG.VOLUME_MAX);      // the same squared curve as the firmware
    var node = gain;
    if (audio.ctx.createStereoPanner) { var pan = audio.ctx.createStereoPanner(); pan.pan.value = gate ? 0.6 : -0.6; gain.connect(pan); node = pan; }
    src.connect(gain);
    node.connect(audio.ctx.destination);
    src.start();
    if (clip === 'beep') src.stop(audio.ctx.currentTime + 0.15);
  }
  var soundBtn = $('gsim-sound');
  function refreshSoundBtn() {
    soundBtn.setAttribute('aria-pressed', audio.on ? 'true' : 'false');
    soundBtn.textContent = t(audio.on ? 'g_soundOn' : 'g_soundOff');
  }
  soundBtn.addEventListener('click', function () {
    if (!audio.on) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { flash(t('g_noAudio')); return; }
      if (!audio.ctx) audio.ctx = new AC();
      if (audio.ctx.resume) audio.ctx.resume();
      audio.on = true;
      loadClips();
    } else audio.on = false;
    refreshSoundBtn();
  });

  // ---------- the world ----------
  function makeSim() {
    sim = new Core.Sim({
      seed: (Math.random() * 1e9) | 0,
      onLog: function (g, text, ms) { addLog(g >= 0 ? 'G' + (g + 1) : 'L' + (-g), ms, text); },
      onAudio: function (g, clip, vol) { playClip(g, clip, vol); },
      onWire: function () {},
      onEvent: function () {}
    });
    // the lights have their own supply: on from the start; each prints its address when it starts, like the real one
    sim.setLightPower(0, true);
    sim.setLightPower(1, true);
    [0, 1].forEach(function (i) { addLog('L' + (i + 1), 0, '[BOOT] light indicator, MAC ' + Core.LIGHT_MACS[i]); });
    sim.at(150, function () { sim.setGatePower(0, true); });
    sim.at(500, function () { sim.setGatePower(1, true); });
  }
  makeSim();

  function num(v, digits) {
    var s = Number(v).toFixed(digits);
    return App.getLang() === 'id' ? s.replace('.', ',') : s;
  }

  // a short message that replaces the explanation for a few seconds
  var note = { text: '', until: 0 };
  function flash(text) { note.text = text; note.until = performance.now() + 4000; readout(); }

  // ---------- the side panel controls ----------
  var box = [];
  [0, 1].forEach(function (i) {
    var root = document.querySelector('[data-g="' + i + '"]');
    var q = function (r) { return root.querySelector('[data-role=' + r + ']'); };
    var c = { power: q('power'), volts: q('volts'), voltsLabel: q('voltslabel'), lvolts: q('lvolts'), lvoltsLabel: q('lvoltslabel'),
              files: q('files'), pair: q('pair'), lpower: q('lpower') };
    box[i] = c;
    c.showVolts = function () {
      var v = +c.volts.value;
      c.voltsLabel.textContent = num(v, 1) + ' V';
      sim.gates[i].setBattery(v);
    };
    c.volts.addEventListener('input', c.showVolts);
    c.showVolts();
    c.showLVolts = function () {                                     // 0 V = no battery wire on the light (it cannot measure)
      var v = +c.lvolts.value;
      c.lvoltsLabel.textContent = v < 0.05 ? t('g_noWire') : num(v, 1) + ' V';
      sim.setLightBattery(i, v);
    };
    c.lvolts.addEventListener('input', c.showLVolts);
    c.showLVolts();
    c.power.addEventListener('change', function () { if (scene) scene.setGatePower(i, c.power.checked, true); else sim.setGatePower(i, c.power.checked); });
    c.lpower.addEventListener('change', function () { if (scene) scene.setLightPower(i, c.lpower.checked, true); else sim.setLightPower(i, c.lpower.checked); });
    c.files.addEventListener('change', function () {
      // the voice clips are read when the controller starts, like after a new upload: so it restarts
      sim.gates[i].setAudioFiles(c.files.checked);
      if (sim.gates[i].on) {
        sim.setGatePower(i, false);
        sim.at(sim.now + 400, function () { if (c.power.checked) sim.setGatePower(i, true); });
        flash(t('g_sayRestart', { n: i + 1 }));
      }
    });
    c.pair.addEventListener('change', function () {
      var v = c.pair.value, target = v === 'own' ? i : v === 'other' ? 1 - i : v === 'none' ? null : 'wrong';
      sim.gates[i].setPairing(target);
    });
  });
  $('gsim-bus').addEventListener('change', function (e) { if (scene) scene.setBus(e.target.checked, true); else sim.setBusPlugged(e.target.checked); });
  $('gsim-noise').addEventListener('input', function (e) { sim.setBusLoss(+e.target.value); $('gsim-noise-l').textContent = e.target.value + ' %'; });
  $('gsim-radio').addEventListener('input', function (e) { sim.setRadioLoss(+e.target.value); $('gsim-radio-l').textContent = e.target.value + ' %'; });
  $('gsim-speed').addEventListener('change', function (e) { speed = +e.target.value; });
  // "show the batteries": hold both volume buttons on every controller that is on, like a finger would
  $('gsim-check').addEventListener('click', function () {
    var any = false;
    sim.gates.forEach(function (g) { if (g.on) { any = true; g.holdBothVolume(CFG.CHECK_HOLD_MS + 300); } });
    flash(t(any ? 'g_sayShowBat' : 'g_saySkipBat'));
  });

  // the 3D model tells us when the user clicked something in the scene
  function onSceneEvent(e) {
    if (e.type === 'gatePower') box[e.i].power.checked = e.on;
    else if (e.type === 'lightPower') box[e.i].lpower.checked = e.on;
    else if (e.type === 'bus') $('gsim-bus').checked = e.plugged;
    else if (e.type === 'volume') {
      if (!e.on) flash(t('g_sayVolOff', { n: e.i + 1 }));
      else if (!e.ok) flash(t('g_sayVolEdge', { n: e.i + 1, v: sim.gates[e.i].volume }));
      else flash(t('g_sayVol', { n: e.i + 1, v: sim.gates[e.i].volume, max: CFG.VOLUME_MAX }));
    } else if (e.type === 'lift') {
      if (e.result === 'nomagnet') flash(t('g_sayNoMagnet', { n: e.i + 1 }));
    }
  }

  // press a pedal for a moment, like a foot does (a little longer than the half second the controller wants),
  // or for long enough to make its controller the master
  var pedalTimer = [0, 0];
  function pressPedal(i, ms) {
    var g = sim.gates[i];
    if (g.pedalHigh) return;
    g.setPedal(true);
    clearTimeout(pedalTimer[i]);
    pedalTimer[i] = setTimeout(function () { g.setPedal(false); }, (ms || 700) / speed);
  }
  [0, 1].forEach(function (i) {
    var press = function (ms) {
      if (!sim.gates[i].on) { flash(t('g_sayCtrlOff', { n: i + 1 })); return; }
      pressPedal(i, ms);
    };
    $('gsim-pedal' + i).addEventListener('click', function () { press(); });
    $('gsim-hold' + i).addEventListener('click', function () { press(CFG.MASTER_HOLD_MS + 300); });
  });
  $('gsim-reset').addEventListener('click', function () {
    if (!scene) { sim.gates.forEach(function (g) { g.setPedal(false); }); return; }
    var r = scene.resetRun();
    if (r === 'nomagnet') flash(t('g_sayNoMagnetAll'));
  });
  $('gsim-all').addEventListener('click', function () {
    if (scene) scene.resetAll();
    sim.setBusLoss(0); sim.setRadioLoss(0);
    $('gsim-noise').value = 0; $('gsim-radio').value = 0;
    $('gsim-noise-l').textContent = '0 %'; $('gsim-radio-l').textContent = '0 %';
    $('gsim-bus').checked = true; sim.setBusPlugged(true);
    box.forEach(function (c, i) {
      var g = sim.gates[i], fixAudio = !g.audioFiles;
      c.volts.value = i ? 12.0 : 12.3; c.showVolts();
      c.lvolts.value = i ? 11.9 : 12.2; c.showLVolts();
      c.power.checked = true; c.lpower.checked = true; c.files.checked = true; c.pair.value = 'own';
      g.setAudioFiles(true);
      g.setPairing(i);
      sim.setLightPower(i, true);
      if (fixAudio && g.on) sim.setGatePower(i, false);              // the clips are read when the controller starts
      sim.at(sim.now + 100, function () { sim.setGatePower(i, true); });
    });
    $('gsim-speed').value = '1'; speed = 1;
    sim.at(sim.now + 150, function () { if (scene) scene.resetRun(); });
  });
  document.querySelectorAll('[data-gview]').forEach(function (b) {
    b.addEventListener('click', function () { if (scene) scene.setView(b.getAttribute('data-gview')); });
  });

  // the serial monitor's own input line: pair, peer, unpair, typed to one of the controllers
  var cmdIn = $('gsim-cmd'), cmdSel = $('gsim-cmd-gate');
  function runCommand(text) {
    var i = +cmdSel.value, g = sim.gates[i], src = 'G' + (i + 1);
    var line = text.trim();
    if (!line) return;
    addLog('>>', g.ms(), line + '   (' + src + ')');
    if (!g.on) { addLog(src, g.ms(), '(the controller is off)'); return; }
    var m = /^pair\s+(.*)$/i.exec(line);
    if (m) {
      var mac = m[1].trim().toUpperCase().replace(/-/g, ':');
      if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) { g.log('[PAIR] not a MAC address'); return; }
      var k = Core.LIGHT_MACS.indexOf(mac);
      var target = k >= 0 ? k : 'wrong';
      g.setPairing(target);
      box[i].pair.value = target === i ? 'own' : target === 1 - i ? 'other' : 'wrong';
    } else if (/^unpair$/i.test(line)) { g.setPairing(null); box[i].pair.value = 'none'; }
    else if (/^peer$/i.test(line)) {
      var p = g.pairTarget;
      g.log(p === null ? '[PAIR] no light indicator yet. Type: pair AA:BB:CC:DD:EE:FF' : '[PAIR] light indicator: ' + (typeof p === 'number' ? Core.LIGHT_MACS[p] : '00:11:22:33:44:55'));
    } else g.log('[CMD] unknown command. Try: pair <MAC>, peer, unpair');
  }
  $('gsim-cmd-form').addEventListener('submit', function (e) { e.preventDefault(); runCommand(cmdIn.value); cmdIn.value = ''; });

  // ---------- the sentence beside the controllers ----------
  var LED1_KEYS = ['', 'g_l1crit', 'g_l1low', 'g_l1mid', 'g_l1good'];
  var LED2_KEYS = ['g_l2unk', 'g_l2ok', 'g_l2lost'];
  var LED3_KEYS = { audioFault: 'g_l3fault', master: 'g_l3master', slave: 'g_l3slave', noMaster: 'g_l3nomaster', alone: 'g_l3alone', waiting: 'g_l3wait' };
  var STATE_KEY = { audioFault: 'g_stFault', master: 'g_stMaster', slave: 'g_stSlave', noMaster: 'g_stNoMaster', alone: 'g_stAlone', waiting: 'g_stWait' };

  function booting(g) { return g.on && sim.now < g.loopAt; }
  function busy(g) { return g.on && g.phase !== Core.PH_IDLE; }
  function running() { return sim.gates.some(busy); }
  function masterOf() {                                          // the controller that is master now, or -1
    for (var i = 0; i < 2; i++) if (sim.gates[i].on && sim.gates[i].role === Core.ROLE_MASTER) return i;
    return -1;
  }
  function gatesDown() { return scene ? [0, 1].filter(function (i) { return scene.gateIsDown(i); }) : []; }

  function explain() {
    var on = sim.gates.filter(function (g) { return g.on; }).length;
    if (!on) return t('g_sayOff');
    if (sim.gates.some(booting)) return t('g_sayBoot');
    var m = masterOf();
    if (running()) {
      var list = [0, 1].filter(function (i) { return busy(sim.gates[i]); });
      var any = function (p) { return list.some(function (i) { return sim.gates[i].phase === p; }); };
      if (any(Core.PH_DROPPED)) return t('g_sayGo');
      if (any(Core.PH_GO)) return t('g_sayTones');
      if (any(Core.PH_WAIT)) return t('g_sayWait');
      if (list.length === 1) return t('g_sayReadyOne', { n: list[0] + 1 });
      return m >= 0 ? t('g_sayReadyBoth', { n: m + 1 }) : t('g_sayReadyTwo');
    }
    var down = gatesDown();
    if (down.length) {
      var held = down.filter(function (i) { return sim.gates[i].magnet; });
      return held.length ? t('g_sayLift') : t('g_sayDown');
    }
    // idle: say what is wrong, in the order a person would look for it
    for (var i = 0; i < 2; i++) {
      var g = sim.gates[i];
      if (!g.on) return t('g_sayCtrlOff', { n: i + 1 });
      var st = g.gateState(g.ms());
      if (st === 'audioFault') return t('g_sayAudio', { n: i + 1 });
    }
    for (i = 0; i < 2; i++) {
      g = sim.gates[i];
      st = g.gateState(g.ms());
      if (st === 'alone') return t('g_sayAlone', { n: i + 1 });
      if (st === 'waiting') return t('g_sayWaiting', { n: i + 1 });
    }
    for (i = 0; i < 2; i++) {
      if (sim.gates[i]._lightLink() === Core.LINK_LOST) return t('g_sayLight', { n: i + 1 });
    }
    for (i = 0; i < 2; i++) {
      if (sim.gates[i].level <= Core.BAT_LOW && sim.gates[i].level !== Core.BAT_UNKNOWN) return t('g_sayBat', { n: i + 1 });
      if (sim.gates[i].level === Core.BAT_UNKNOWN) return t('g_sayNoBat', { n: i + 1 });
    }
    return m >= 0 ? t('g_sayMaster', { n: m + 1 }) : t('g_sayChoose');
  }
  function nowNote() {
    var sk = sim.dropSkew();
    var recent = Math.max(sim.gates[0].lastDropAt, sim.gates[1].lastDropAt);
    if (sk !== null && recent >= 0 && sim.now - recent < 15000 && !sim.gates.some(function (g) { return g.phase === Core.PH_READY || g.phase === Core.PH_WAIT || g.phase === Core.PH_GO; })) {
      var lights = sim.lights.filter(function (l) { return l.goCount > 0; }).length;
      return t('g_nowSkew', { ms: sk }) + ' ' + t(lights === 2 ? 'g_nowLights2' : lights === 1 ? 'g_nowLights1' : 'g_nowLights0');
    }
    return '';
  }

  var sayEl = $('gsim-say'), nowEl = $('gsim-now');
  var units = [0, 1].map(function (i) {
    var root = document.querySelector('[data-gunit="' + i + '"]');
    var q = function (r) { return root.querySelector('[data-role=' + r + ']'); };
    return { root: root, state: q('state'), leds: [q('led0'), q('led1'), q('led2')], vol: q('vol'), text: q('ledtext') };
  });

  function readout() {
    var say = performance.now() < note.until ? note.text : explain();
    if (sayEl.textContent !== say) sayEl.textContent = say;
    var nw = nowNote();
    if (nowEl.textContent !== nw) nowEl.textContent = nw;
    units.forEach(function (u, i) {
      var g = sim.gates[i], parts = [], st, txt;
      var booted = g.on && !booting(g);
      u.leds.forEach(function (el, k) {
        var c = COLORS[g.leds[k]] || COLORS.off;
        if (el.getAttribute('data-c') !== c) { el.setAttribute('data-c', c); el.style.background = c; el.style.boxShadow = c === COLORS.off ? 'none' : '0 0 12px ' + c; }
      });
      if (!g.on) { st = t('g_stOff'); txt = t('g_l0'); }
      else if (!booted) { st = t('g_stBoot'); txt = t('g_lBoot'); }
      else {
        var gs = g.gateState(g.ms());
        st = t(STATE_KEY[gs]);
        var lvl = g.level;
        parts.push(t(lvl === Core.BAT_UNKNOWN ? 'g_l1none' : LED1_KEYS[lvl]));
        parts.push(t(LED2_KEYS[g._lightLink()]));
        parts.push(t(LED3_KEYS[gs]));
        txt = parts.join(' · ');
      }
      if (u.state.textContent !== st) u.state.textContent = st;
      var gsNow = booted ? g.gateState(g.ms()) : '';
      u.state.className = 'pill' + (gsNow === 'master' || gsNow === 'slave' || gsNow === 'noMaster' ? ' ready' : gsNow ? ' warn' : '');
      if (u.text.textContent !== txt) u.text.textContent = txt;
      var vt = g.on ? t('g_vol', { v: g.volume, max: CFG.VOLUME_MAX }) : '';
      if (u.vol.textContent !== vt) u.vol.textContent = vt;
    });
    renderLog();
  }

  // ---------- loading the 3D model when the page is first opened ----------
  var stage = $('gsim-stage'), loadEl = $('gsim-loading'), failEl = $('gsim-fallback');
  function startScene() {
    if (sceneState !== 'idle') return;
    sceneState = 'loading';
    var failed = function () { sceneState = 'failed'; loadEl.hidden = true; failEl.hidden = false; stage.classList.add('nogl'); };
    if (!App.loadGateScene) { failed(); return; }
    App.loadGateScene({ canvas: $('gsim-canvas'), stage: stage, sim: sim, t: t, onEvent: onSceneEvent }).then(function (s) {
      scene = s;
      sceneState = 'ready';
      loadEl.hidden = true;
      App.gateScene = s;
      box.forEach(function (c, i) {
        if (!c.lpower.checked) s.setLightPower(i, false, true);
        if (!c.power.checked) s.setGatePower(i, false, true);
      });
    }).catch(function (e) {
      if (window.console) console.warn('3D model not available:', e && e.message);
      failed();
    });
  }

  // ---------- main loop ----------
  var lastReal = performance.now(), lastReadout = 0;
  function tick(ts) {
    var dt = Math.min(100, ts - lastReal);
    lastReal = ts;
    if (!stepEl.hidden) {
      if (sceneState === 'idle') startScene();
      vnow += dt * speed;
      sim.advanceTo(vnow);
      if (scene) scene.update(dt, dt * speed);
      if (ts - lastReadout > 150) { lastReadout = ts; readout(); }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  App.onLang(function () { refreshSoundBtn(); readout(); });
  refreshSoundBtn();

  App.gateSim = sim;
  App.gateUi = { runCommand: runCommand, pressPedal: pressPedal, log: function () { return monLines; }, speed: function () { return speed; }, setSpeed: function (s) { speed = s; $('gsim-speed').value = String(s); } };
})();
