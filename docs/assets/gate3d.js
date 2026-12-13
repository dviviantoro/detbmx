/*
 * The gate set as a 3D toy: a start hill with two gates, each with its own gate controller, foot pedal, magnet and
 * light tower, a rider behind each gate, and the RS-485 cable between the two controllers. Everything can be pressed,
 * switched, plugged, dragged or lifted.
 *
 * What is real here: the controllers and the lights are the real programs (gate-core.js, a port checked against the C++
 * headers). What this file adds is the physical world around them: a gate falls when its magnet lets go and stays down
 * until somebody lifts it, a rider rolls when the gate in front of it opens. Sizes are exaggerated so that the small
 * parts can be touched.
 *
 * three.js is loaded only when this page is opened (DetBMX.loadGateScene).
 */
(function () {
  'use strict';
  var App = window.DetBMX, Core = window.GateSimCore;
  if (!App || !Core) return;

  App.loadGateScene = function (opts) {
    var url = new URL('vendor/three/three.module.min.js', document.baseURI).href;
    var font = document.fonts && document.fonts.load ? document.fonts.load('900 40px "Big Shoulders Display"').catch(function () {}) : Promise.resolve();
    return Promise.all([import(url), font]).then(function (r) { return build(r[0], opts); });
  };

  function build(THREE, o) {
    var sim = o.sim, canvas = o.canvas, stage = o.stage, t = o.t;
    var V3 = THREE.Vector3;
    var CFG = Core.CFG;

    // ---------------------------------------------------------------- the layout (metres; sizes are exaggerated)
    var H = 1.0;                                   // height of the start deck
    var RAMP_LEN = 3.2, RAMP_HALF = 2.5;
    var SLOPE = Math.atan2(H, RAMP_LEN);
    var FLAP_W = 1.9, FLAP_H = 0.62, FLAP_X = [-1.15, 1.15];
    var THETA_MAX = Math.PI / 2 + SLOPE;           // lying on the ramp
    var POST_X = [-2.25, 0, 2.25];
    var CTRL_POS = [new V3(-2.85, H, -1.0), new V3(2.85, H, -1.0)];
    var PEDAL_POS = [new V3(-2.85, H, -0.3), new V3(2.85, H, -0.3)];
    var TOWER_HOME = [new V3(-3.5, 0, 2.5), new V3(3.5, 0, 2.5)];
    var RIDER_X = [-1.15, 1.15], RIDER_Z = -0.84;
    var RING_Y = [1.78, 1.46, 1.14, 0.82];         // chain order: the first ring is the top one
    var COLORS = { off: 0x17191f, red: 0xff3b30, green: 0x2ee59d, blue: 0x3ea6ff, yellow: 0xffc414, purple: 0xb06aff, white: 0xffffff };
    var RING_HEX = [0x2ee59d, 0xffc414, 0xffc414, 0xff3b30];   // green on top, red at the bottom: it fills from below
    var TINT_HEX = { green: 0x2ee59d, yellow: 0xffc414, red: 0xff3b30, purple: 0xb57bff, white: 0xffffff, blue: 0x3ea6ff, cyan: 0x22e3ff };   // the status panel

    // ---------------------------------------------------------------- renderer, camera, light
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    var scene = new THREE.Scene();
    var BG = 0x0b0e14;
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.Fog(BG, 17, 36);
    var camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 80);

    scene.add(new THREE.HemisphereLight(0xbdd3ff, 0x2a2118, 1.25));
    var sun = new THREE.DirectionalLight(0xfff1dc, 3.1);
    sun.position.set(5, 9, 7);
    sun.target.position.set(0, 0.5, 1);
    scene.add(sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    var sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 28;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    var rim = new THREE.DirectionalLight(0x6aa5ff, 1.1);
    rim.position.set(-5, 4, -7);
    scene.add(rim);

    // ---------------------------------------------------------------- little helpers
    function mat(color, rough, metal, extra) {
      var m = new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.6 : rough, metalness: metal == null ? 0.1 : metal });
      if (extra) for (var k in extra) m[k] = extra[k];
      return m;
    }
    function basic(color) { return new THREE.MeshBasicMaterial({ color: color, toneMapped: false }); }
    function mesh(geo, material, x, y, z) {
      var m = new THREE.Mesh(geo, material);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }
    function box(w, h, d, material, x, y, z) { return mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z); }
    function cyl(a, b, r, material, seg) {
      var dir = new V3().subVectors(b, a), len = dir.length();
      var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 8), material);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
      m.castShadow = true;
      return m;
    }
    function rbox(w, h, d, r, bv) {
      var iw = w - 2 * bv, ih = h - 2 * bv, x = -iw / 2, y = -ih / 2, s = new THREE.Shape();
      s.moveTo(x + r, y); s.lineTo(x + iw - r, y); s.quadraticCurveTo(x + iw, y, x + iw, y + r);
      s.lineTo(x + iw, y + ih - r); s.quadraticCurveTo(x + iw, y + ih, x + iw - r, y + ih);
      s.lineTo(x + r, y + ih); s.quadraticCurveTo(x, y + ih, x, y + ih - r);
      s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
      var g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelSegments: 2, curveSegments: 6 });
      g.translate(0, 0, -(d - 2 * bv) / 2);
      return g;
    }
    function canvasTex(w, h, draw) {
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      var tx = new THREE.CanvasTexture(c);
      tx.colorSpace = THREE.SRGBColorSpace;
      tx.anisotropy = 4;
      return tx;
    }
    var FONT = '"Big Shoulders Display", "Archivo Narrow", Impact, sans-serif';
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function lerp(a, b, k) { return a + (b - a) * k; }
    function ease(rate, dtMs) { return 1 - Math.pow(1 - rate, Math.min(Math.max(dtMs, 1), 250) / 16.7); }

    var pickables = [];
    function pick(m, kind, i, dir) { if (!m.userData.pick) pickables.push(m); m.userData.pick = { kind: kind, i: i, dir: dir }; return m; }
    var proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    function proxy(parent, geo, x, y, z, kind, i, dir) {
      var m = new THREE.Mesh(geo, proxyMat);
      m.position.set(x, y, z);
      parent.add(m);
      pick(m, kind, i, dir);
      return m;
    }
    function pickAll(g, kind, i) { g.traverse(function (m) { if (m.isMesh && !m.userData.pick) pick(m, kind, i); }); }

    var black = mat(0x15171c, 0.45, 0.2), darkgrey = mat(0x262a32, 0.5, 0.3), yellow = mat(0xffd60a, 0.35, 0.05), steel = mat(0xaeb5bf, 0.35, 0.8);
    var white = mat(0xe8e8e8, 0.4, 0.2);

    // ---------------------------------------------------------------- ground, start deck, ramp, run-out
    var gridTex = canvasTex(512, 512, function (c, w, h) {
      c.fillStyle = '#10131a'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#1d222d'; c.lineWidth = 3; c.strokeRect(1, 1, w - 2, h - 2);
      c.strokeStyle = '#161a23'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    });
    gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
    gridTex.repeat.set(32, 32);
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), new THREE.MeshStandardMaterial({ map: gridTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    var dirtTex = canvasTex(512, 512, function (c, w, h) {
      c.fillStyle = '#7b533a'; c.fillRect(0, 0, w, h);
      for (var k = 0; k < 4200; k++) {
        c.fillStyle = Math.random() < 0.5 ? 'rgba(40,22,12,' + (0.08 + Math.random() * 0.14) + ')' : 'rgba(210,160,110,' + (0.05 + Math.random() * 0.1) + ')';
        c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 1 + Math.random() * 2);
      }
    });
    dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
    var woodTex = canvasTex(512, 512, function (c, w, h) {
      c.fillStyle = '#5c4a3a'; c.fillRect(0, 0, w, h);
      for (var y = 0; y < h; y += 64) {
        c.fillStyle = y % 128 ? '#65513f' : '#574535';
        c.fillRect(0, y, w, 62);
        c.fillStyle = '#2a2018'; c.fillRect(0, y + 62, w, 2);
        for (var k = 0; k < 40; k++) { c.fillStyle = 'rgba(30,20,10,' + (0.05 + Math.random() * 0.08) + ')'; c.fillRect(Math.random() * w, y + 2 + Math.random() * 58, 20 + Math.random() * 80, 1); }
      }
    });
    woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
    woodTex.repeat.set(2, 1);

    var sideMat = mat(0x3a2d22, 0.95);
    var deck = new THREE.Mesh(new THREE.BoxGeometry(6.4, H, 3.0), [sideMat, sideMat, new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.85 }), sideMat, sideMat, sideMat]);
    deck.position.set(0, H / 2, -1.5);
    deck.castShadow = true; deck.receiveShadow = true;
    scene.add(deck);

    var slopeLen = Math.sqrt(RAMP_LEN * RAMP_LEN + H * H);
    var rampTex = dirtTex.clone();
    rampTex.needsUpdate = true;
    rampTex.repeat.set(2.5, 1.6);
    var ramp = new THREE.Mesh(new THREE.PlaneGeometry(RAMP_HALF * 2, slopeLen), new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.95 }));
    ramp.rotation.x = SLOPE - Math.PI / 2;
    ramp.position.set(0, H / 2, RAMP_LEN / 2);
    ramp.receiveShadow = true; ramp.castShadow = true;
    scene.add(ramp);
    var tri = new THREE.Shape();
    tri.moveTo(0, 0); tri.lineTo(-RAMP_LEN, 0); tri.lineTo(0, H); tri.lineTo(0, 0);
    [-1, 1].forEach(function (s) {
      var side = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshStandardMaterial({ color: 0x4a362a, roughness: 1, side: THREE.DoubleSide }));
      side.rotation.y = Math.PI / 2;
      side.position.set(s * RAMP_HALF, 0, 0);
      side.receiveShadow = true;
      scene.add(side);
    });
    var runTex = dirtTex.clone();
    runTex.needsUpdate = true;
    runTex.repeat.set(2.5, 4);
    var run = new THREE.Mesh(new THREE.PlaneGeometry(RAMP_HALF * 2, 9), new THREE.MeshStandardMaterial({ map: runTex, roughness: 0.95 }));
    run.rotation.x = -Math.PI / 2;
    run.position.set(0, 0.004, RAMP_LEN + 4.5);
    run.receiveShadow = true;
    scene.add(run);
    [-RAMP_HALF, RAMP_HALF].forEach(function (x) {
      var edge = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 9), new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.8 }));
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(x, 0.008, RAMP_LEN + 4.5);
      scene.add(edge);
    });

    // ---------------------------------------------------------------- posts, magnets and gates
    var flapTex = canvasTex(512, 170, function (c, w, h) {
      c.fillStyle = '#14161c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffd60a';
      for (var x = -h; x < w + h; x += 62) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + 31, h); c.lineTo(x + 31 + h, 0); c.lineTo(x + h, 0); c.closePath(); c.fill(); }
      c.fillStyle = '#14161c'; c.fillRect(0, 44, w, h - 88);
      c.fillStyle = '#ffd60a'; c.fillRect(0, 44, w, 4); c.fillRect(0, h - 48, w, 4);
    });
    function flapLabel(n) {
      return canvasTex(512, 170, function (c, w, h) {
        c.fillStyle = '#ffd60a'; c.font = '900 76px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('GATE ' + n, w / 2, h / 2 + 4);
      });
    }

    [0, 1, 2].forEach(function (k) {
      var h = k === 1 ? 0.7 : 0.92;
      var p = box(0.14, h, 0.14, darkgrey, POST_X[k], H + h / 2, -0.1);
      scene.add(p);
      scene.add(box(0.2, 0.03, 0.2, black, POST_X[k], H + 0.015, -0.1));
      pickAll(p, 'post', 0);
    });

    var magnets = [0, 1].map(function (i) {
      var side = i === 0 ? -1 : 1;
      var x = side * 1.98;
      var g = new THREE.Group();
      g.position.set(x, H + 0.58, -0.07);
      scene.add(g);
      var arm = box(0.4, 0.1, 0.1, darkgrey, side * 0.17, 0, -0.01);          // from the post to the magnet
      g.add(arm);
      var body = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.09, 24), mat(0x7b8088, 0.35, 0.8), 0, 0, 0);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      var coilMat = new THREE.MeshBasicMaterial({ color: 0x1b1f27, toneMapped: false });
      var coil = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.014, 8, 24), coilMat);
      coil.position.z = 0.047;
      g.add(coil);
      pickAll(g, 'magnet', i);
      proxy(g, new THREE.BoxGeometry(0.3, 0.26, 0.2), 0, 0, 0, 'magnet', i);
      return { g: g, coilMat: coilMat };
    });

    var flaps = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.set(FLAP_X[i], H + 0.02, 0);
      scene.add(g);
      var faceMats = [mat(0x2a2e37, 0.6, 0.2), mat(0x2a2e37, 0.6, 0.2), mat(0x2a2e37, 0.6, 0.2), mat(0x2a2e37, 0.6, 0.2),
                      new THREE.MeshStandardMaterial({ map: flapTex, roughness: 0.6 }), mat(0x3a3f4a, 0.6, 0.3)];
      var board = mesh(new THREE.BoxGeometry(FLAP_W, FLAP_H, 0.05), faceMats, 0, FLAP_H / 2, 0);
      g.add(board);
      var label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.4), new THREE.MeshBasicMaterial({ map: flapLabel(i + 1), transparent: true, toneMapped: false }));
      label.position.set(0, FLAP_H / 2, 0.0265);
      g.add(label);
      [-0.85, 0.85].forEach(function (x) {                                       // hinge
        var pin = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 10), steel, x, 0, 0);
        pin.rotation.z = Math.PI / 2;
        g.add(pin);
      });
      pickAll(g, 'flap', i);
      proxy(g, new THREE.BoxGeometry(FLAP_W, FLAP_H + 0.1, 0.25), 0, FLAP_H / 2, 0, 'flap', i);
      return { i: i, group: g, theta: 0, omega: 0, held: true, lifting: false };
    });

    // ---------------------------------------------------------------- gate controllers
    var faceTex = [0, 1].map(function (i) {
      return canvasTex(620, 360, function (c, w, h) {
        c.fillStyle = '#1a1d24'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#2d323d'; c.lineWidth = 4; c.strokeRect(6, 6, w - 12, h - 12);
        c.fillStyle = '#ffd60a'; c.font = '900 64px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle';
        c.fillText('GATE ' + (i + 1), 34, 66);
        c.fillStyle = '#8b94a3'; c.font = '800 24px ' + FONT;
        c.fillText('DETBMX', 36, 118);
        c.textAlign = 'center'; c.fillStyle = '#c8cfdb'; c.font = '700 22px ' + FONT;
        [[0.04, 'BAT'], [0.12, 'LINK'], [0.2, 'GATE']].forEach(function (a) { c.fillText(a[1], (a[0] + 0.31) / 0.62 * w + 0, (0.18 - 0.045) / 0.36 * h); });
        c.fillText('VOL', (-0.22 + 0.31) / 0.62 * w, (0.18 + 0.02) / 0.36 * h);
        // speaker grille
        c.fillStyle = '#0a0b0e';
        var cx = (0.17 + 0.31) / 0.62 * w, cy = (0.18 + 0.1) / 0.36 * h;
        for (var gy = -3; gy <= 3; gy++) for (var gx = -3; gx <= 3; gx++) if (gx * gx + gy * gy <= 10) { c.beginPath(); c.arc(cx + gx * 15, cy + gy * 15, 4.6, 0, 6.3); c.fill(); }
      });
    });

    var ctrls = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.copy(CTRL_POS[i]);
      scene.add(g);
      var BY = 0.2;
      var body = mesh(rbox(0.62, 0.36, 0.24, 0.04, 0.01), black, 0, BY, 0);
      g.add(body);
      g.add(box(0.622, 0.02, 0.242, yellow, 0, BY + 0.17, 0));
      [-0.24, 0.24].forEach(function (x) { g.add(box(0.06, 0.02, 0.18, darkgrey, x, 0.01, 0)); });
      var face = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.36), new THREE.MeshStandardMaterial({ map: faceTex[i], roughness: 0.55 }));
      face.position.set(0, BY, 0.1225);
      face.receiveShadow = true;
      g.add(face);
      // three status LEDs
      var leds = [0.04, 0.12, 0.2].map(function (x) {
        var bezel = mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 20), darkgrey, x + 0.0, BY + 0.115 - 0.0, 0.126);
        bezel.rotation.x = Math.PI / 2;
        g.add(bezel);
        var l = mesh(new THREE.SphereGeometry(0.027, 14, 12), basic(0x17191f), x, BY + 0.115, 0.134);
        l.castShadow = false;
        g.add(l);
        return l;
      });
      // volume buttons
      var vol = [-1, 1].map(function (dir) {
        var x = -0.255 + (dir > 0 ? 0.07 : 0) + 0.0, y = BY - 0.07;
        var capMat = mat(dir > 0 ? 0xffd60a : 0xd8d8d8, 0.4, 0.1);
        var b = mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.03, 20), capMat, x, y, 0.135);
        b.rotation.x = Math.PI / 2;
        g.add(b);
        var gl = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.04), new THREE.MeshBasicMaterial({ map: canvasTex(64, 64, function (c, w, h) {
          c.fillStyle = '#14161c'; c.fillRect(w * 0.2, h * 0.43, w * 0.6, h * 0.14);
          if (dir > 0) c.fillRect(w * 0.43, h * 0.2, w * 0.14, h * 0.6);
        }), transparent: true, toneMapped: false }));
        gl.position.set(x, y, 0.1515);
        g.add(gl);
        pick(b, 'vol', i, dir);
        proxy(g, new THREE.BoxGeometry(0.1, 0.1, 0.1), x, y, 0.13, 'vol', i, dir);
        return { b: b, rest: 0.135, down: 0.122, press: 0 };
      });
      // power rocker on top
      g.add(box(0.12, 0.016, 0.08, darkgrey, 0.2, BY + 0.188, -0.02));
      var rocker = box(0.06, 0.03, 0.05, white, 0.2, BY + 0.2, -0.02);
      g.add(rocker);
      pick(rocker, 'power', i);
      proxy(g, new THREE.BoxGeometry(0.16, 0.1, 0.12), 0.2, BY + 0.2, -0.02, 'power', i);
      // RS-485 socket on top, left of the power rocker (seen from the front and from above, nothing in front of it)
      g.add(box(0.1, 0.012, 0.07, mat(0x050608, 0.6), -0.2, BY + 0.182, -0.02));
      // speaker waves (drawn only while the controller is playing)
      var waves = [0, 1].map(function () {
        var w = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.004, 6, 28), new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }));
        w.position.set(0.17, BY - 0.1, 0.14);
        w.visible = false;
        g.add(w);
        return w;
      });
      pickAll(g, 'ctrl', i);
      proxy(g, new THREE.BoxGeometry(0.66, 0.4, 0.28), 0, BY, 0, 'ctrl', i);
      return { i: i, group: g, rocker: rocker, leds: leds, vol: vol, waves: waves, BY: BY };
    });

    // ---------------------------------------------------------------- pedals
    var pedals = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.copy(PEDAL_POS[i]);
      scene.add(g);
      g.add(box(0.5, 0.05, 0.34, black, 0, 0.025, 0));
      var pad = box(0.4, 0.045, 0.26, mat(0xff4a1c, 0.5, 0.1), 0, 0.075, 0);
      g.add(pad);
      [-0.1, 0, 0.1].forEach(function (x) { g.add(box(0.03, 0.006, 0.2, black, x, 0.1, 0)); pad.userData.ribs = 1; });
      pick(pad, 'pad', i);
      g.children.forEach(function (c) { if (c.isMesh && c !== pad) pick(c, 'pad', i); });
      proxy(g, new THREE.BoxGeometry(0.58, 0.16, 0.42), 0, 0.07, 0, 'pad', i);
      return { i: i, group: g, pad: pad, rest: 0.075, down: 0.052 };
    });

    // ---------------------------------------------------------------- light towers
    function glowTex() {
      return canvasTex(128, 128, function (c, w, h) {
        var gr = c.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
      });
    }
    var glowMap = glowTex();
    var towers = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.copy(TOWER_HOME[i]);
      scene.add(g);
      var base = box(0.56, 0.16, 0.4, black, 0, 0.08, 0);
      g.add(base);
      g.add(box(0.58, 0.02, 0.42, yellow, 0, 0.17, 0));
      g.add(cyl(new V3(0.27, 0.17, 0), new V3(0.27, RING_Y[0] + 0.24, 0), 0.026, darkgrey, 8));
      var rings = RING_Y.map(function (y, k) {
        var mt = new THREE.MeshBasicMaterial({ color: 0x2a2d35, toneMapped: false });
        var r = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.034, 10, 36), mt);
        r.position.set(0, y, 0);
        r.castShadow = true;
        g.add(r);
        g.add(cyl(new V3(0.15, y, 0), new V3(0.27, y, 0), 0.014, darkgrey, 6));
        var bulbs = [];
        for (var b = 0; b < 12; b++) {
          var a = Math.PI / 2 - b / 12 * Math.PI * 2;      // the first LED is at the top, then clockwise
          var bm = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0x3a3d45, toneMapped: false }));
          bm.position.set(Math.cos(a) * 0.12, y + Math.sin(a) * 0.12, -0.03);
          g.add(bm);
          bulbs.push(bm);
        }
        var glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: RING_HEX[k], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        glow.scale.set(0.8, 0.8, 1);
        glow.position.set(0, y, -0.05);
        g.add(glow);
        return { m: mt, bulbs: bulbs, glow: glow, on: false };
      });
      var knob = box(0.1, 0.03, 0.06, white, 0.17, 0.2, 0.0);
      g.add(box(0.15, 0.016, 0.1, darkgrey, 0.17, 0.186, 0));
      g.add(knob);
      var lamp = mesh(new THREE.SphereGeometry(0.014, 10, 8), basic(0x2ee59d), 0.04, 0.19, 0.12);
      g.add(lamp);
      pickAll(g, 'tower', i);
      pick(knob, 'lpower', i);
      proxy(g, new THREE.BoxGeometry(0.2, 0.14, 0.16), 0.17, 0.2, 0, 'lpower', i);
      proxy(g, new THREE.BoxGeometry(0.7, 2.2, 0.5), 0, 1.1, 0, 'tower', i);
      return { i: i, group: g, rings: rings, knob: knob, lamp: lamp, goFlash: 0, lastGo: 0 };
    });

    // ---------------------------------------------------------------- riders on BMX bikes (they face +z, down the ramp)
    function makeRider(i) {
      var g = new THREE.Group();
      scene.add(g);
      var tilt = new THREE.Group();
      g.add(tilt);
      var inner = new THREE.Group();
      tilt.add(inner);
      var bike = new THREE.Group();
      inner.add(bike);
      var tyre = mat(0x0c0d10, 0.9), rimM = mat(0xc8ccd4, 0.3, 0.8), frameM = mat(i ? 0x2563eb : 0xff4a1c, 0.35, 0.4);
      var wheels = [];
      [-0.52, 0.52].forEach(function (x) {
        var w = new THREE.Group();
        w.position.set(x, 0.27, 0);
        w.add(mesh(new THREE.TorusGeometry(0.245, 0.03, 8, 28), tyre, 0, 0, 0));
        w.add(mesh(new THREE.TorusGeometry(0.21, 0.008, 5, 28), rimM, 0, 0, 0));
        for (var s = 0; s < 3; s++) { var sp = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.42, 4), rimM, 0, 0, 0); sp.rotation.z = s * Math.PI / 3; w.add(sp); }
        var hub = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10), rimM, 0, 0, 0);
        hub.rotation.x = Math.PI / 2;
        w.add(hub);
        bike.add(w);
        wheels.push(w);
      });
      var P = function (x, y, z) { return new V3(x, y, z); };
      var seat = P(-0.2, 0.64, 0), head = P(0.3, 0.64, 0), headB = P(0.34, 0.5, 0), bb = P(0.0, 0.3, 0), rear = P(-0.52, 0.27, 0);
      [[seat, head], [bb, headB], [seat, bb], [seat, rear], [bb, rear]].forEach(function (p) { bike.add(cyl(p[0], p[1], 0.016, frameM, 6)); });
      [-0.05, 0.05].forEach(function (z) { bike.add(cyl(P(0.34, 0.5, z), P(0.52, 0.27, z), 0.012, rimM, 6)); });
      bike.add(cyl(P(0.3, 0.64, 0), P(0.28, 0.82, 0), 0.014, rimM, 6));
      bike.add(cyl(P(0.28, 0.83, -0.3), P(0.28, 0.83, 0.3), 0.012, rimM, 6));
      [-0.3, 0.3].forEach(function (z) { bike.add(cyl(P(0.28, 0.83, z), P(0.28, 0.83, z * 0.92), 0.02, black, 6)); });
      bike.add(cyl(P(-0.2, 0.64, 0), P(-0.22, 0.7, 0), 0.012, rimM, 6));
      bike.add(mesh(new THREE.BoxGeometry(0.14, 0.03, 0.08), black, -0.22, 0.71, 0));
      var jersey = mat(i ? 0x2563eb : 0xff4a1c, 0.7), pants = mat(0x1b1f27, 0.8), skin = mat(0xc99673, 0.8), helmet = mat(0xffd60a, 0.35, 0.1), shoe = mat(0xf2efe6, 0.6);
      var body = new THREE.Group();
      inner.add(body);
      [-0.15, 0.15].forEach(function (z) {
        var hip = P(-0.12, 0.8, z * 0.55), knee = P(0.1, 0.62, z * 0.9), ankle = P(0.0, 0.36, z), pedal = P(0.0, 0.32, z);
        body.add(cyl(hip, knee, 0.05, pants, 7));
        body.add(cyl(knee, ankle, 0.04, pants, 7));
        body.add(mesh(new THREE.BoxGeometry(0.17, 0.06, 0.08), shoe, 0.02, 0.33, z));
        bike.add(cyl(P(0, 0.3, z * 0.4), pedal, 0.01, rimM, 5));
      });
      body.add(cyl(P(-0.12, 0.8, 0), P(0.1, 1.28, 0), 0.115, jersey, 8));
      [-0.19, 0.19].forEach(function (z) {
        var sh = P(0.1, 1.24, z * 0.85), el = P(0.24, 1.04, z * 1.25), hand = P(0.28, 0.84, z * 1.5);
        body.add(cyl(sh, el, 0.035, jersey, 6));
        body.add(cyl(el, hand, 0.03, jersey, 6));
      });
      body.add(mesh(new THREE.SphereGeometry(0.085, 14, 12), skin, 0.2, 1.37, 0));
      var hel = mesh(new THREE.SphereGeometry(0.115, 16, 12), helmet, 0.19, 1.41, 0);
      hel.scale.set(1.1, 0.95, 1);
      body.add(hel);
      body.add(box(0.12, 0.04, 0.2, helmet, 0.3, 1.45, 0));
      body.add(box(0.05, 0.07, 0.17, black, 0.29, 1.35, 0));
      var plateTex = canvasTex(128, 96, function (c, w, h) {
        c.fillStyle = '#ffd60a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#14161c'; c.lineWidth = 6; c.strokeRect(3, 3, w - 6, h - 6);
        c.fillStyle = '#14161c'; c.font = '900 84px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), w / 2, h / 2 + 6);
      });
      [Math.PI / 2, -Math.PI / 2].forEach(function (ry, k) {
        var plate = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.15), new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.6 }));
        plate.position.set(k ? 0.345 : 0.36, 0.93, 0);
        plate.rotation.y = ry;
        bike.add(plate);
      });
      pickAll(g, 'rider', i);
      proxy(g, new THREE.BoxGeometry(1.25, 1.5, 0.5), 0, 0.75, 0, 'rider', i);
      g.position.set(RIDER_X[i], H, RIDER_Z);
      g.rotation.y = -Math.PI / 2;
      return { i: i, group: g, tilt: tilt, inner: inner, body: body, wheels: wheels, v: 0, state: 'wait', home: new V3(RIDER_X[i], H, RIDER_Z), pitch: 0, slide: null, dragged: false };
    }
    var riders = [makeRider(0), makeRider(1)];

    // ---------------------------------------------------------------- cables
    var cableMat = {
      bus: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 }),
      pedal: new THREE.MeshStandardMaterial({ color: 0x9333ea, roughness: 0.6 }),
      magnet: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 })
    };
    function makeTube(points, r, material, holder) {
      var curve = new THREE.CatmullRomCurve3(points);
      var m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, points.length * 8), r, 5), material);
      m.castShadow = true;
      if (holder.mesh) { scene.remove(holder.mesh); holder.mesh.geometry.dispose(); }
      holder.mesh = m;
      holder.curve = curve;
      scene.add(m);
    }
    var pedalCable = [0, 1].map(function (i) {
      var h = {};
      var a = new V3(PEDAL_POS[i].x, H + 0.03, PEDAL_POS[i].z - 0.17), b = new V3(CTRL_POS[i].x, H + 0.05, CTRL_POS[i].z + 0.12);
      makeTube([a, new V3(a.x + 0.0, H + 0.012, a.z - 0.1), new V3(b.x - 0.1, H + 0.012, b.z + 0.12), b], 0.012, cableMat.pedal, h);
      return h;
    });
    var magnetCable = [0, 1].map(function (i) {
      var s = i === 0 ? -1 : 1, h = {};
      makeTube([new V3(CTRL_POS[i].x - s * 0.31, H + 0.2, CTRL_POS[i].z), new V3(s * 2.45, H + 0.012, -0.55), new V3(s * 2.28, H + 0.012, -0.22), new V3(s * 2.17, H + 0.4, -0.04), new V3(s * 1.99, H + 0.58, -0.12)], 0.011, cableMat.magnet, h);
      return h;
    });

    // the RS-485 cable between the controllers; each end has a plug that can be pulled out
    var SOCKET = [new V3(CTRL_POS[0].x - 0.2, H + 0.41, CTRL_POS[0].z - 0.02), new V3(CTRL_POS[1].x - 0.2, H + 0.41, CTRL_POS[1].z - 0.02)];
    var bus = { holder: {}, plugged: true, out: -1, anim: 0, plugs: [], wasOut: -1 };
    [0, 1].forEach(function (i) {
      var p = box(0.07, 0.05, 0.07, mat(0xf2efe6, 0.5), 0, 0, 0);
      scene.add(p);
      pick(p, 'plug', i);
      proxy(p, new THREE.BoxGeometry(0.16, 0.12, 0.14), 0, 0, 0, 'plug', i);
      bus.plugs.push(p);
    });
    function plugPoint(i, k, out) {                                      // k: 0 = in the socket, 1 = pulled out and lying on the controller lid, just in front of it
      var s = SOCKET[i];
      return out.set(s.x, s.y, lerp(s.z, s.z + 0.085, k));
    }
    function buildBus() {
      var ka = bus.out === 0 ? bus.anim : 0, kb = bus.out === 1 ? bus.anim : 0;
      var a = plugPoint(0, ka, new V3()), b = plugPoint(1, kb, new V3());
      function lead(a) { return [new V3(a.x, a.y + 0.05, a.z - 0.1), new V3(a.x, H + 0.4, a.z - 0.2), new V3(a.x, H + 0.05, a.z - 0.45)]; }
      var la = lead(a), lb = lead(b).reverse();
      makeTube([a].concat(la, [new V3(-2.0, H + 0.012, -2.3), new V3(0, H + 0.012, -2.5), new V3(2.0, H + 0.012, -2.3)], lb, [b]), 0.014, cableMat.bus, bus.holder);
      bus.plugs[0].position.copy(a); bus.plugs[1].position.copy(b);
      bus.plugs[0].rotation.x = ka * -0.2; bus.plugs[1].rotation.x = kb * -0.2;
    }
    buildBus();

    // ---------------------------------------------------------------- radio and bus packets (little dots)
    var packets = [];
    for (var pk = 0; pk < 14; pk++) {
      var pm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0x3ea6ff, transparent: true, toneMapped: false }));
      pm.visible = false;
      scene.add(pm);
      packets.push({ m: pm, p: 0, on: false, kind: 'radio', from: new V3(), to: new V3(), dir: 1, big: false, lost: false });
    }
    function spawnPacket(e) {
      var p = null, k;
      for (k = 0; k < packets.length; k++) if (!packets[k].on) { p = packets[k]; break; }
      if (!p) return;
      var big = /^bmx_light,1|,S,|,A,/.test(e.text);
      if (!big && packets.filter(function (q) { return q.on; }).length > 6) return;          // pings and presence: only when it is quiet
      p.on = true; p.p = 0; p.kind = e.kind; p.big = big; p.lost = !!e.lost; p.m.visible = true;
      if (e.kind === 'radio') {
        p.from.copy(CTRL_POS[e.from]); p.from.y = H + 0.4;
        var tgt = e.to >= 0 ? e.to : e.from;
        p.to.copy(towers[tgt].group.position); p.to.y = RING_Y[0];
        p.m.material.color.set(/^bmx_light,1/.test(e.text) ? 0xffd60a : 0x3ea6ff);
      } else {
        p.dir = e.from === 0 ? 1 : -1;
        p.m.material.color.set(/,S,/.test(e.text) ? 0xffd60a : /,A,/.test(e.text) ? 0x2ee59d : 0x6a7280);
      }
      p.m.scale.setScalar(big ? 1.5 : 0.8);
      p.m.material.opacity = e.lost ? 0.45 : 1;
    }
    var prevWire = sim.onWire;
    sim.onWire = function (e) { if (prevWire) prevWire(e); spawnPacket(e); };

    // ---------------------------------------------------------------- hover ring on the ground, hold ring
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 56), new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);

    // ---------------------------------------------------------------- tags that float over the scene (HTML)
    var tagLayer = stage.querySelector('.sim-tags');
    var tagList = [];
    var ANCHOR = { top: 'translate(-50%,6px)', left: 'translate(10px,-50%)', bottom: 'translate(-50%,-100%)' };
    function addTag(cls, pos, text, anchor) {
      var el = document.createElement('div');
      el.className = 'tag ' + cls;
      tagLayer.appendChild(el);
      var tg = { el: el, pos: pos, text: text, last: null, cls: cls, anchor: ANCHOR[anchor || 'bottom'] };
      tagList.push(tg);
      return tg;
    }
    var tmpV = new V3(), tmpV2 = new V3();
    ctrls.forEach(function (c) { addTag('name', function () { return tmpV.set(CTRL_POS[c.i].x, H + 0.46, CTRL_POS[c.i].z); }, function () { return t('g_tagCtrl', { n: c.i + 1 }); }); });
    towers.forEach(function (w) { addTag('name', function () { return tmpV.set(w.group.position.x, RING_Y[0] + 0.34, w.group.position.z); }, function () { return t('g_tagLight', { n: w.i + 1 }); }); });
    // the flaps carry their own name (GATE 1 / GATE 2), so they need no tag
    riders.forEach(function (r) { addTag('name dim', function () { return tmpV.set(r.group.position.x, r.group.position.y + 1.78, r.group.position.z); }, function () { return t('g_tagRider', { n: r.i + 1 }); }); });
    pedals.forEach(function (p) { addTag('name dim', function () { return tmpV.set(PEDAL_POS[p.i].x, H + 0.0, PEDAL_POS[p.i].z + 0.2); }, function () { return t('g_tagPedal'); }, 'top'); });
    addTag('name dim', function () { return tmpV.set(0, H + 0.02, -2.5); }, function () { return t('g_tagBus'); }, 'top');
    var holdTags = pedals.map(function (p) {
      var tg = addTag('hold', function () { return tmpV.set(PEDAL_POS[p.i].x, H + 0.34, PEDAL_POS[p.i].z + 0.12); }, function () {
        var held = sim.gates[p.i].pedalHeldMs() / 1000;
        return t('g_tagHold', { s: held.toFixed(1), total: (sim.gates[p.i].pedalGoalMs() / 1000).toFixed(1) });
      });
      tg.el.hidden = true;
      return tg;
    });
    var skewTag = addTag('dist ok', function () { return tmpV.set(0, H + 1.12, 0); }, function () { var s = sim.dropSkew(); return s === null ? '' : t('g_tagSkew', { ms: s }); });
    skewTag.el.hidden = true;

    var tip = stage.querySelector('.sim-tip');

    // ---------------------------------------------------------------- camera (orbit around a target)
    var cam = { az: 0.3, el: 0.4, dist: 13, tx: 0, ty: 0.7, tz: 1.0 };
    var camGoal = null, viewName = 'overview', userMoved = false;
    function applyCamera() {
      var ce = Math.cos(cam.el);
      camera.position.set(cam.tx + Math.sin(cam.az) * ce * cam.dist, cam.ty + Math.sin(cam.el) * cam.dist, cam.tz + Math.cos(cam.az) * ce * cam.dist);
      camera.lookAt(cam.tx, cam.ty, cam.tz);
    }
    var W = 1, Hh = 1;
    function overviewDist() { var asp = W / Hh; return Math.max(7.6, Math.min(26, 13.6 / Math.max(asp, 0.45))); }
    function viewFor(name) {
      if (name === 'gate') return { az: 0.0, el: 0.16, dist: 6.4, tx: 0, ty: H + 0.35, tz: 0 };
      if (name === 'c1' || name === 'c2') { var c = CTRL_POS[name === 'c1' ? 0 : 1], s = name === 'c1' ? -1 : 1; return { az: 0.42 * s, el: 0.3, dist: 2.2, tx: c.x + 0.02, ty: H + 0.17, tz: c.z + 0.12 }; }
      if (name === 'lights') return { az: Math.PI, el: 0.1, dist: Math.max(7.4, Math.min(26, 13.2 / Math.max(W / Hh, 0.45))), tx: 0, ty: 1.25, tz: 2.5 };
      return { az: 0.3, el: 0.42, dist: overviewDist(), tx: 0, ty: 0.7, tz: 0.9 };
    }
    function setView(name, instant) {
      var v = viewFor(name);
      viewName = name;
      userMoved = false;
      if (instant) { cam = v; camGoal = null; applyCamera(); return; }
      camGoal = { from: { az: cam.az, el: cam.el, dist: cam.dist, tx: cam.tx, ty: cam.ty, tz: cam.tz }, to: v, t0: performance.now(), ms: 750 };
    }
    function stepCamera() {
      if (!camGoal) return;
      var k = Math.min(1, (performance.now() - camGoal.t0) / camGoal.ms);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      ['az', 'el', 'dist', 'tx', 'ty', 'tz'].forEach(function (p) { cam[p] = camGoal.from[p] + (camGoal.to[p] - camGoal.from[p]) * e; });
      if (k >= 1) camGoal = null;
    }

    // ---------------------------------------------------------------- the physical world: gates fall, riders roll
    function rampY(z) { return z <= 0 ? H : z >= RAMP_LEN ? 0 : H * (1 - z / RAMP_LEN); }

    var SETUP_MS = 1500;                              // at the very start the controllers are still switching their magnets on
    function stepFlap(f, dt) {                       // dt in seconds
      var gate = sim.gates[f.i], mag = gate.magnet;
      if (f.held) {
        if (!mag && sim.now >= SETUP_MS) { f.held = false; f.omega = 0.05; if (o.onEvent) o.onEvent({ type: 'gateOpen', i: f.i }); }
        else { f.theta = 0; f.omega = 0; return; }
      }
      if (f.held) { f.theta = 0; f.omega = 0; return; }
      if (f.lifting) {
        f.theta -= 2.3 * dt;
        if (f.theta <= 0) { f.theta = 0; f.lifting = false; if (mag) { f.held = true; f.omega = 0; if (o.onEvent) o.onEvent({ type: 'gateHeld', i: f.i }); } else f.omega = 0.05; }
        return;
      }
      if (f.theta >= THETA_MAX && f.omega >= 0) { f.theta = THETA_MAX; f.omega = 0; return; }
      f.omega += 20 * (Math.sin(f.theta) + 0.1) * dt;
      f.omega *= Math.pow(0.55, dt);
      f.theta += f.omega * dt;
      if (f.theta >= THETA_MAX) {
        f.theta = THETA_MAX;
        f.omega = f.omega > 0.8 ? -f.omega * 0.25 : 0;
      }
    }
    function liftGate(i) {
      var f = flaps[i];
      if (f.held || f.lifting || f.theta < 0.02) return 'up';
      if (!sim.gates[i].magnet) return 'nomagnet';
      f.lifting = true;
      return 'lifting';
    }
    function liftAll() {
      var r = 'up';
      flaps.forEach(function (f) { var s = liftGate(f.i); if (s === 'nomagnet') r = s; else if (s === 'lifting' && r !== 'nomagnet') r = s; });
      return r;
    }
    function gateIsDown(i) { return !flaps[i].held && flaps[i].theta > 0.05; }

    function riderPlace(r, x, y, z) { r.group.position.set(x, y, z); }
    function stepRider(r, dt) {
      var f = flaps[r.i], g = r.group;
      if (r.slide) {
        r.slide.el += dt * 1000;
        var k = Math.min(1, r.slide.el / r.slide.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        riderPlace(r, lerp(r.slide.from.x, r.home.x, e), lerp(r.slide.from.y, r.home.y, e), lerp(r.slide.from.z, r.home.z, e));
        if (k >= 1) { r.slide = null; r.state = 'wait'; r.v = 0; }
        r.pitch = lerp(r.pitch, 0, 0.2);
      } else if (r.state === 'wait') {
        r.pitch = lerp(r.pitch, 0, 0.2);
        if (!r.dragged && !f.lifting && f.theta > 0.35 && g.position.z < RIDER_Z + 0.05) r.state = 'roll';
      }
      if (r.state === 'roll') {
        var z = g.position.z, a = z < RAMP_LEN ? (z < 0 ? 1.6 : 2.2) : -1.9;
        r.v = clamp(r.v + a * dt, 0, 5.2);
        var nz = z + r.v * dt;
        if (z >= RAMP_LEN && r.v < 0.03) { r.state = 'done'; r.v = 0; }
        riderPlace(r, g.position.x, rampY(nz), nz);
        r.wheelDist = (r.wheelDist || 0) + r.v * dt;
        r.wheels.forEach(function (w) { w.rotation.z -= r.v * dt / 0.27; });
        var targetPitch = nz > 0 && nz < RAMP_LEN ? SLOPE : 0;
        r.pitch = lerp(r.pitch, targetPitch, 0.25);
        r.body.position.y = Math.abs(Math.sin(performance.now() / 150)) * 0.01 * Math.min(1, r.v);
      }
      r.tilt.rotation.z = -r.pitch;
    }
    function riderHome(i) {
      var r = riders[i];
      r.state = 'slide';
      r.v = 0;
      r.slide = { from: r.group.position.clone(), el: 0, ms: 800 };
    }
    function homeAll() { riders.forEach(function (r) { riderHome(r.i); }); }

    function resetRun() {
      var s = liftAll();
      homeAll();
      return s;
    }

    // ---------------------------------------------------------------- state changes (also called by the side panel)
    function setGatePower(i, on, quiet) {
      sim.setGatePower(i, on);
      if (!quiet && o.onEvent) o.onEvent({ type: 'gatePower', i: i, on: on });
    }
    function setLightPower(i, on, quiet) {
      sim.setLightPower(i, on);
      if (!quiet && o.onEvent) o.onEvent({ type: 'lightPower', i: i, on: on });
    }
    function setBus(ok, quiet, end) {
      if (ok === bus.plugged) return;
      bus.plugged = ok;
      if (!ok) bus.out = end == null ? 1 : end;
      sim.setBusPlugged(ok);
      if (!quiet && o.onEvent) o.onEvent({ type: 'bus', plugged: ok });
    }
    function pressVolume(i, dir) {
      var g = sim.gates[i];
      ctrls[i].vol[dir > 0 ? 1 : 0].press = 1;
      var ok = g.tapVolume(dir);
      if (o.onEvent) o.onEvent({ type: 'volume', i: i, ok: ok, on: g.on });
    }
    function resetAll() {
      riders.forEach(function (r) { r.dragged = false; r.state = 'wait'; r.slide = null; r.v = 0; r.group.position.copy(r.home); r.pitch = 0; });
      towers.forEach(function (w) { w.group.position.copy(TOWER_HOME[w.i]); });
      flaps.forEach(function (f) { f.theta = 0; f.omega = 0; f.lifting = false; f.held = !!sim.gates[f.i].magnet; if (!f.held) f.theta = 0.0; });
      setBus(true, true);
      bus.out = -1; bus.anim = 0; buildBus();
      setView('overview');
    }

    // ---------------------------------------------------------------- pointer handling
    var rc = new THREE.Raycaster(), ptr = new THREE.Vector2();
    var plane = new THREE.Plane(new V3(0, 1, 0), 0), gp = new V3();
    var drag = null, orbit = null, click = null, pointers = {}, pinch = null, hover = null, padHeld = -1;
    var cx = 0, cy = 0;
    function setPtr(ev) {
      var r = canvas.getBoundingClientRect();
      ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      cx = ev.clientX - r.left; cy = ev.clientY - r.top;
    }
    var DRAG_KINDS = { rider: 1, tower: 1 };
    function pickAt(ev) {
      setPtr(ev);
      rc.setFromCamera(ptr, camera);
      var hits = rc.intersectObjects(pickables, false);
      if (!hits.length) return null;
      for (var k = 0; k < hits.length && hits[k].distance < hits[0].distance + 0.5; k++) {
        var pk = hits[k].object.userData.pick;
        if (!DRAG_KINDS[pk.kind] && pk.kind !== 'ctrl' && pk.kind !== 'post' && pk.kind !== 'magnet') return pk;
      }
      return hits[0].object.userData.pick;
    }
    function planeAt(ev, y) {
      setPtr(ev);
      rc.setFromCamera(ptr, camera);
      plane.constant = -y;
      return rc.ray.intersectPlane(plane, gp) ? gp : null;
    }
    function objectOf(p) { return p.kind === 'rider' ? riders[p.i].group : towers[p.i].group; }
    function beginDrag(p, ev) {
      var obj = objectOf(p);
      var g = planeAt(ev, p.kind === 'rider' ? H : 0);
      if (!g) return false;
      if (p.kind === 'rider') {
        var r = riders[p.i];
        if (r.group.position.z > RIDER_Z + 0.3 || r.state === 'roll' || r.slide) { return 'home'; }        // on the ramp: a click sends it back, no dragging
        r.dragged = true;
      }
      drag = { kind: p.kind, i: p.i, obj: obj, ox: obj.position.x - g.x, oz: obj.position.z - g.z, moved: 0 };
      canvas.style.cursor = 'grabbing';
      return true;
    }
    function moveDrag(ev) {
      var g = planeAt(ev, drag.kind === 'rider' ? H : 0);
      if (!g) return;
      var nx, nz;
      if (drag.kind === 'rider') {
        nx = clamp(g.x + drag.ox, -2.2, 2.2); nz = clamp(g.z + drag.oz, -2.45, RIDER_Z);
        riders[drag.i].home.set(nx, H, nz);
      } else {
        var s = drag.i === 0 ? -1 : 1, ax = Math.abs(g.x + drag.ox);
        nx = s * clamp(ax, 3.0, 6.2); nz = clamp(g.z + drag.oz, 0.3, 7);
      }
      drag.moved += Math.abs(nx - drag.obj.position.x) + Math.abs(nz - drag.obj.position.z);
      drag.obj.position.x = nx; drag.obj.position.z = nz;
    }
    function endDrag() {
      if (!drag) return;
      if (drag.kind === 'rider') riders[drag.i].dragged = false;
      drag = null;
      canvas.style.cursor = '';
    }
    function action(p) {
      if (p.kind === 'power') setGatePower(p.i, !sim.gates[p.i].on);
      else if (p.kind === 'lpower') setLightPower(p.i, !sim.lights[p.i].on);
      else if (p.kind === 'vol') pressVolume(p.i, p.dir);
      else if (p.kind === 'plug') { if (bus.plugged) setBus(false, false, p.i); else setBus(true); }
      else if (p.kind === 'flap') { var s = liftGate(p.i); if (o.onEvent) o.onEvent({ type: 'lift', i: p.i, result: s }); }
      else if (p.kind === 'rider') riderHome(p.i);
    }

    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('pointerdown', function (ev) {
      canvas.setPointerCapture(ev.pointerId);
      pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        endDrag(); click = null; orbit = null;
        if (padHeld >= 0) { sim.gates[padHeld].setPedal(false); padHeld = -1; }
        var a = pointers[ids[0]], b = pointers[ids[1]];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: cam.dist };
        return;
      }
      camGoal = null;
      var p = pickAt(ev);
      if (p && DRAG_KINDS[p.kind]) {
        var r = beginDrag(p, ev);
        if (r === true) return;
        if (r === 'home') { click = { p: p, x: ev.clientX, y: ev.clientY }; return; }
      }
      if (p && p.kind === 'pad') { padHeld = p.i; sim.gates[p.i].setPedal(true); if (o.onEvent) o.onEvent({ type: 'pedal', i: p.i, down: true }); return; }
      if (p && p.kind !== 'ctrl' && p.kind !== 'post' && p.kind !== 'magnet') { click = { p: p, x: ev.clientX, y: ev.clientY }; return; }
      orbit = { x: ev.clientX, y: ev.clientY, pan: ev.button === 2 || ev.shiftKey };
      canvas.style.cursor = 'grabbing';
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (pointers[ev.pointerId]) { pointers[ev.pointerId].x = ev.clientX; pointers[ev.pointerId].y = ev.clientY; }
      if (pinch) {
        var ids = Object.keys(pointers);
        if (ids.length >= 2) {
          var a = pointers[ids[0]], b = pointers[ids[1]];
          userMoved = true;
          cam.dist = clamp(pinch.dist * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), 1.8, 28);
        }
        return;
      }
      if (drag) { moveDrag(ev); return; }
      if (orbit) {
        var dx = ev.clientX - orbit.x, dy = ev.clientY - orbit.y;
        orbit.x = ev.clientX; orbit.y = ev.clientY;
        userMoved = true;
        if (orbit.pan) {
          var s = cam.dist * 0.0016;
          cam.tx = clamp(cam.tx - (Math.cos(cam.az) * dx) * s, -7, 7);
          cam.tz = clamp(cam.tz - (-Math.sin(cam.az) * dx) * s + dy * s * Math.cos(cam.az), -4, 9);
        } else {
          cam.az -= dx * 0.0065;
          cam.el = clamp(cam.el + dy * 0.0055, 0.05, 1.35);
        }
        return;
      }
      if (click || padHeld >= 0) return;
      hover = pickAt(ev);
      showHover();
    });
    function finish(ev) {
      delete pointers[ev.pointerId];
      if (pinch) { if (Object.keys(pointers).length < 2) pinch = null; return; }
      if (drag) endDrag();
      if (padHeld >= 0) { sim.gates[padHeld].setPedal(false); if (o.onEvent) o.onEvent({ type: 'pedal', i: padHeld, down: false }); padHeld = -1; }
      if (click) {
        if (Math.hypot(ev.clientX - click.x, ev.clientY - click.y) < 8 && ev.type === 'pointerup') action(click.p);
        click = null;
      }
      if (orbit) { orbit = null; canvas.style.cursor = ''; }
    }
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('lostpointercapture', function (ev) { if (pointers[ev.pointerId]) finish({ pointerId: ev.pointerId, type: 'pointercancel', clientX: 0, clientY: 0 }); });
    canvas.addEventListener('pointerleave', function () { hover = null; showHover(); });
    canvas.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      camGoal = null; userMoved = true;
      cam.dist = clamp(cam.dist * Math.exp(ev.deltaY * 0.0011), 1.8, 28);
    }, { passive: false });

    function tipText(p) {
      switch (p.kind) {
        case 'ctrl': return t('g_tipCtrl');
        case 'pad': return t('g_tipPad');
        case 'vol': return t(p.dir > 0 ? 'g_tipVolUp' : 'g_tipVolDn');
        case 'power': return t(sim.gates[p.i].on ? 'g_tipOff' : 'g_tipOn');
        case 'lpower': return t(sim.lights[p.i].on ? 'g_tipLightOff' : 'g_tipLightOn');
        case 'plug': return t(bus.plugged ? 'g_tipUnplug' : 'g_tipPlug');
        case 'flap': return flaps[p.i].held ? t('g_tipFlap') : sim.gates[p.i].magnet ? t('g_tipLift') : t('g_tipLiftNo');
        case 'rider': return t('g_tipRider');
        case 'tower': return t('g_tipTower');
        case 'magnet': return t('g_tipMagnet');
        case 'post': return t('g_tipPost');
      }
      return '';
    }
    function showHover() {
      var p = hover;
      if (!drag && !orbit) canvas.style.cursor = p ? (DRAG_KINDS[p.kind] ? 'grab' : (p.kind === 'ctrl' || p.kind === 'post' || p.kind === 'magnet') ? '' : 'pointer') : '';
      if (!p || drag || orbit || padHeld >= 0) { tip.hidden = true; ring.visible = !!drag; return; }
      var tx = tipText(p);
      if (tip.textContent !== tx) tip.textContent = tx;
      tip.hidden = false;
      var w = stage.clientWidth;
      tip.style.left = Math.min(w - tip.offsetWidth - 8, Math.max(8, cx + 14)) + 'px';
      tip.style.top = Math.max(8, cy - 38) + 'px';
      if (DRAG_KINDS[p.kind]) placeRing(p); else ring.visible = false;
    }
    function placeRing(p) {
      var obj = objectOf(p);
      ring.visible = true;
      ring.position.set(obj.position.x, (p.kind === 'rider' ? obj.position.y : 0) + 0.02, obj.position.z);
      if (p.kind === 'rider') ring.scale.set(0.8, 0.3, 1); else ring.scale.set(0.4, 0.3, 1);
    }

    // ---------------------------------------------------------------- per-frame update
    function update(realMs, virtMs) {
      govern(realMs);
      var virt = virtMs == null ? realMs : virtMs;
      var vt = Math.min(Math.max(virt, 0), 2000), n = Math.min(60, Math.max(1, Math.ceil(vt / 16)));
      for (var s = 0; s < n; s++) {
        var dt = vt / n / 1000;
        flaps.forEach(function (f) { stepFlap(f, dt); });
        riders.forEach(function (r) { stepRider(r, dt); });
      }
      stepCamera();
      applyCamera();
      var tNow = performance.now(), dtMs = realMs;

      // flaps
      flaps.forEach(function (f) { f.group.rotation.x = f.theta; });
      // magnets
      sim.gates.forEach(function (g, i) {
        magnets[i].coilMat.color.setHex(g.magnet ? 0x2ee59d : 0x1b1f27);
      });
      // controllers
      ctrls.forEach(function (c, i) {
        var g = sim.gates[i];
        c.leds.forEach(function (l, k) { l.material.color.setHex(COLORS[g.leds[k]] || COLORS.off); });
        c.rocker.rotation.z = lerp(c.rocker.rotation.z, g.on ? -0.32 : 0.32, ease(0.3, dtMs));
        c.vol.forEach(function (v) {
          v.press = Math.max(0, v.press - dtMs / 160);
          v.b.position.z = lerp(v.b.position.z, v.press > 0 ? v.down : v.rest, ease(0.5, dtMs));
        });
        var playing = g.on && g.playing();
        c.waves.forEach(function (w, k) {
          w.visible = playing;
          if (!playing) return;
          var ph = ((tNow / 700) + k * 0.5) % 1;
          w.scale.setScalar(0.5 + ph * 1.3);
          w.material.opacity = (1 - ph) * 0.8 * (0.25 + 0.75 * g.gain());
        });
        pedals[i].pad.position.y = lerp(pedals[i].pad.position.y, g.pedalHigh ? pedals[i].down : pedals[i].rest, ease(0.5, dtMs));
        holdTags[i].el.hidden = !(g.pedalHigh && g.on && g.pedalHeldMs() > 0);
      });
      // light towers
      towers.forEach(function (w, i) {
        var l = sim.lights[i];
        w.knob.rotation.z = lerp(w.knob.rotation.z, l.on ? -0.32 : 0.32, ease(0.3, dtMs));
        w.lamp.material.color.setHex(l.on ? 0x2ee59d : 0x2a2a2a);
        w.rings.forEach(function (r, k) {
          var on = l.on && l.rings[k];
          var gg = !on && l.on && l.gauge ? l.gauge[k] : null;          // a gauge or the mark: some of the 12 LEDs, in a colour
          var gt = gg && gg.leds > 0 ? TINT_HEX[gg.tint] : 0;
          r.m.color.setHex(on ? RING_HEX[k] : 0x2a2d35);
          r.glow.material.color.setHex(gt || RING_HEX[k]);
          r.bulbs.forEach(function (b, n) {
            var lit = on || (gt && n < gg.leds);
            b.material.color.setHex(on ? 0xffffff : lit ? gt : 0x3a3d45);
            b.scale.setScalar(lit && !on ? 2 : 1);
          });
          r.glow.material.opacity = lerp(r.glow.material.opacity, on ? 0.85 : gt ? 0.4 * gg.leds / 12 + 0.12 : 0, ease(0.4, dtMs));
        });
      });
      // the RS-485 cable
      var want = bus.plugged ? 0 : 1;
      if (Math.abs(bus.anim - want) > 0.004) {
        bus.anim = lerp(bus.anim, want, ease(0.22, dtMs));
        if (Math.abs(bus.anim - want) <= 0.004) bus.anim = want;
        buildBus();
      }
      // packets
      packets.forEach(function (p) {
        if (!p.on) return;
        p.p += dtMs / (p.kind === 'radio' ? 650 : 420);
        if (p.p >= 1) { p.on = false; p.m.visible = false; return; }
        if (p.kind === 'radio') {
          p.m.position.lerpVectors(p.from, p.to, p.p);
          p.m.position.y += Math.sin(p.p * Math.PI) * 0.6;
          p.m.material.opacity = (p.lost ? 0.45 : 1) * (1 - Math.pow(p.p, 3));
        } else {
          var k = p.dir > 0 ? p.p : 1 - p.p;
          if (p.lost && p.p > 0.55) { p.on = false; p.m.visible = false; return; }
          bus.holder.curve.getPoint(clamp(k, 0, 1), p.m.position);
          p.m.position.y += 0.05;
        }
      });
      // skew readout after a run
      var sk = sim.dropSkew();
      var showSkew = sk !== null && sim.now - Math.max(sim.gates[0].lastDropAt, sim.gates[1].lastDropAt) < 7000;
      skewTag.el.hidden = !showSkew;

      // tags
      var w = W, h = Hh;
      tagList.forEach(function (tg) {
        if (tg.el.hidden) return;
        var p = tg.pos();
        tmpV2.copy(p).project(camera);
        if (!(tmpV2.z < 1 && tmpV2.z > -1)) { tg.el.style.visibility = 'hidden'; return; }
        tg.el.style.visibility = '';
        tg.el.style.transform = 'translate(' + ((tmpV2.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' + ((-tmpV2.y * 0.5 + 0.5) * h).toFixed(1) + 'px) ' + tg.anchor;
        var txt = tg.text();
        if (txt !== tg.last) { tg.last = txt; tg.el.textContent = txt; }
      });
      if (drag) placeRing({ kind: drag.kind, i: drag.i });
      renderer.render(scene, camera);
    }

    // ---------------------------------------------------------------- quality: slow devices get a lighter picture
    var quality = { level: 0, frames: 0, ms: 0 };
    function setQuality(level) {
      quality.level = level;
      if (level >= 1) renderer.setPixelRatio(1);
      if (level === 2) { sun.shadow.mapSize.set(512, 512); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      if (level >= 3) sun.castShadow = false;
      renderer.setSize(W, Hh, false);
    }
    function govern(dt) {
      if (dt > 400 || quality.level >= 3) return;
      quality.ms += dt; quality.frames++;
      if (quality.frames >= 30) {
        if (quality.ms / quality.frames > 40) setQuality(quality.level + 1);
        quality.ms = 0; quality.frames = 0;
      }
    }

    // ---------------------------------------------------------------- size
    function resize() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h || (w === W && h === Hh)) return;
      W = w; Hh = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (!userMoved && !camGoal && viewName === 'overview') setView('overview', true);
    }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);
    resize();
    setView('overview', true);
    if (/[?&]fx=low\b/.test(location.search)) setQuality(3);

    // a gate whose magnet is already on at the start is held
    flaps.forEach(function (f) { f.held = true; });

    return {
      update: update, resize: resize, setView: setView,
      setCamera: function (v) { cam = { az: v.az, el: v.el, dist: v.dist, tx: v.tx, ty: v.ty, tz: v.tz }; camGoal = null; userMoved = true; applyCamera(); }, resetAll: resetAll, resetRun: resetRun, liftAll: liftAll, riderHome: riderHome, homeAll: homeAll,
      setGatePower: setGatePower, setLightPower: setLightPower, setBus: setBus, pressVolume: pressVolume,
      gateIsDown: gateIsDown,
      flapAngle: function (i) { return flaps[i].theta; },
      flapHeld: function (i) { return flaps[i].held; },
      riderState: function (i) { var r = riders[i]; return { state: r.state, z: r.group.position.z, y: r.group.position.y, x: r.group.position.x }; },
      busPlugged: function () { return bus.plugged; },
      screenPos: function (name) {
        var v = new V3(), m;
        if ((m = /^pad([01])$/.exec(name))) v.copy(PEDAL_POS[+m[1]]).setY(H + 0.08);
        else if ((m = /^vol([01])(up|dn)$/.exec(name))) { var c = ctrls[+m[1]]; v.set(CTRL_POS[+m[1]].x - 0.255 + (m[2] === 'up' ? 0.07 : 0), H + c.BY - 0.07, CTRL_POS[+m[1]].z + 0.14); }
        else if ((m = /^power([01])$/.exec(name))) v.set(CTRL_POS[+m[1]].x + 0.2, H + 0.4, CTRL_POS[+m[1]].z - 0.02);
        else if ((m = /^ctrl([01])$/.exec(name))) v.set(CTRL_POS[+m[1]].x - 0.2, H + 0.3, CTRL_POS[+m[1]].z + 0.12);
        else if ((m = /^led([01])([012])$/.exec(name))) v.set(CTRL_POS[+m[1]].x + [0.04, 0.12, 0.2][+m[2]], H + 0.315, CTRL_POS[+m[1]].z + 0.14);
        else if ((m = /^plug([01])$/.exec(name))) v.copy(bus.plugs[+m[1]].position);
        else if ((m = /^lpower([01])$/.exec(name))) v.set(towers[+m[1]].group.position.x + 0.17, 0.21, towers[+m[1]].group.position.z);
        else if ((m = /^tower([01])$/.exec(name))) v.set(towers[+m[1]].group.position.x, 1.2, towers[+m[1]].group.position.z);
        else if ((m = /^ring([01])([0-3])$/.exec(name))) v.set(towers[+m[1]].group.position.x, RING_Y[+m[2]], towers[+m[1]].group.position.z);
        else if ((m = /^rider([01])$/.exec(name))) v.copy(riders[+m[1]].group.position).add(new V3(0, 0.75, 0));
        else if ((m = /^flap([01])$/.exec(name))) { var f = flaps[+m[1]]; v.set(FLAP_X[+m[1]], H + 0.02 + Math.cos(f.theta) * FLAP_H * 0.5, Math.sin(f.theta) * FLAP_H * 0.5 + 0.03); }
        else if ((m = /^magnet([01])$/.exec(name))) v.copy(magnets[+m[1]].g.position);
        v.project(camera);
        var r = canvas.getBoundingClientRect();
        return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
      },
      worldToScreen: function (x, y, z) {
        var v = new V3(x, y, z).project(camera), r = canvas.getBoundingClientRect();
        return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
      },
      positions: function () {
        return { rider: riders.map(function (r) { return r.group.position.toArray(); }), tower: towers.map(function (w) { return w.group.position.toArray(); }),
                 flap: flaps.map(function (f) { return f.theta; }) };
      },
      cameraPos: function () { return { az: cam.az, el: cam.el, dist: cam.dist }; },
      qualityLevel: function () { return quality.level; }
    };
  }
})();
