/*
 * The timer set as a 3D toy: the display unit with its push button, two checkpoints on tripods, a board
 * opposite each checkpoint, and a rider. Everything can be dragged, pushed or switched.
 *
 * What is real here: the timer program is the real one (sim-core.js). Each checkpoint measures the distance with a
 * ray, exactly like the distance sensor does, and decides when a crossing happened with the same rules as the
 * checkpoint program (confirm 3 readings of 33 ms, change of more than 25 cm, re-arm after 0.5 s). The sizes of the
 * devices are exaggerated and the two checkpoints are far closer together than on a real track.
 *
 * three.js is loaded only when this page is opened (DetBMX.loadScene).
 */
(function () {
  'use strict';
  var App = window.DetBMX, Core = window.RaceSimCore;
  if (!App || !Core) return;

  App.loadScene = function (opts) {
    var url = new URL('vendor/three/three.module.min.js', document.baseURI).href;
    var font = document.fonts && document.fonts.load ? document.fonts.load('900 40px "Big Shoulders Display"').catch(function () {}) : Promise.resolve();
    return Promise.all([import(url), font]).then(function (r) { return build(r[0], opts); });
  };

  function build(THREE, o) {
    var sim = o.sim, canvas = o.canvas, stage = o.stage, t = o.t;
    var V3 = THREE.Vector3;

    // ---------------------------------------------------------------- numbers
    var CFG = Core.CFG;
    var SAMPLE_MS = 33;           // checkpoint: measurement time
    var CONFIRM = 3;              // checkpoint: CONFIRM_SAMPLES
    var REARM = CFG.REARM_MS;
    var SENSOR_Y = 0.58;          // height of the sensor above the ground
    var MAX_SEE = 3.5;            // metres: further than this the sensor sees nothing
    var BOARD_THICK = 0.06;
    var RIDER_START = -3.9, RIDER_END = 3.9;
    var CP_HOME = [new V3(-2.4, 0, 0.96), new V3(2.4, 0, 0.96)];
    var BOARD_HOME = [new V3(-2.4, 0, -0.95), new V3(2.4, 0, -0.95)];
    var TIMER_HOME = new V3(0, 0, 2.9);

    // ---------------------------------------------------------------- renderer, camera, light
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    var DPR = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(DPR);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    var scene = new THREE.Scene();
    var BG = 0x0b0e14;
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.Fog(BG, 15, 32);
    var camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 80);

    scene.add(new THREE.HemisphereLight(0xbdd3ff, 0x2a2118, 1.25));
    var sun = new THREE.DirectionalLight(0xfff1dc, 3.1);
    sun.position.set(4.5, 8, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    var sc = sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 7; sc.bottom = -7; sc.near = 1; sc.far = 24;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    var rim = new THREE.DirectionalLight(0x6aa5ff, 1.1);
    rim.position.set(-5, 4, -6);
    scene.add(rim);

    // ---------------------------------------------------------------- little helpers
    function mat(color, rough, metal, extra) {
      var m = new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.6 : rough, metalness: metal == null ? 0.1 : metal });
      if (extra) for (var k in extra) m[k] = extra[k];
      return m;
    }
    function mesh(geo, material, x, y, z) {
      var m = new THREE.Mesh(geo, material);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }
    function box(w, h, d, material, x, y, z) { return mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z); }
    function cyl(a, b, r, material, seg) {        // a cylinder from point a to point b
      var dir = new V3().subVectors(b, a), len = dir.length();
      var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 8), material);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(new V3(0, 1, 0), dir.normalize());
      m.castShadow = true;
      return m;
    }
    function rbox(w, h, d, r, bv) {               // rounded box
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

    var pickables = [];
    function pick(m, kind, i) { if (!m.userData.pick) pickables.push(m); m.userData.pick = { kind: kind, i: i }; return m; }
    var proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    function proxy(parent, geo, x, y, z, kind, i) {      // an invisible, generous area to grab (rays hit it although it is not drawn)
      var m = new THREE.Mesh(geo, proxyMat);
      m.position.set(x, y, z);
      parent.add(m);
      pick(m, kind, i);
      return m;
    }
    function pickAll(g, kind, i) { g.traverse(function (m) { if (m.isMesh) pick(m, kind, i); }); }

    // ---------------------------------------------------------------- ground and lane
    var gridTex = canvasTex(512, 512, function (c, w, h) {
      c.fillStyle = '#10131a'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#1d222d'; c.lineWidth = 3;
      c.strokeRect(1, 1, w - 2, h - 2);
      c.strokeStyle = '#161a23'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
    });
    gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
    gridTex.repeat.set(30, 30);
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: gridTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    var dirtTex = canvasTex(512, 256, function (c, w, h) {
      c.fillStyle = '#7b533a'; c.fillRect(0, 0, w, h);
      for (var k = 0; k < 2600; k++) {
        var a = Math.random();
        c.fillStyle = a < 0.5 ? 'rgba(40,22,12,' + (0.08 + Math.random() * 0.14) + ')' : 'rgba(210,160,110,' + (0.05 + Math.random() * 0.1) + ')';
        c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 4, 1 + Math.random() * 2);
      }
    });
    dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
    dirtTex.repeat.set(6, 1);
    var lane = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.5), new THREE.MeshStandardMaterial({ map: dirtTex, roughness: 0.95 }));
    lane.rotation.x = -Math.PI / 2;
    lane.position.y = 0.004;
    lane.receiveShadow = true;
    scene.add(lane);
    [-1.25, 1.25].forEach(function (z) {                     // white edge lines
      var edge = new THREE.Mesh(new THREE.PlaneGeometry(15, 0.08), new THREE.MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.8 }));
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(0, 0.008, z);
      edge.receiveShadow = true;
      scene.add(edge);
    });

    // ---------------------------------------------------------------- the timer (display unit)
    var timerOn = true;
    var timer = new THREE.Group();
    timer.position.copy(TIMER_HOME);
    scene.add(timer);
    var BODY_Y = 0.68;
    var black = mat(0x15171c, 0.45, 0.2), darkgrey = mat(0x262a32, 0.5, 0.3), yellow = mat(0xffd60a, 0.35, 0.05);
    var timerBody = mesh(rbox(1.36, 0.58, 0.16, 0.05, 0.012), black, 0, BODY_Y, 0);
    timer.add(timerBody);
    [-0.5, 0.5].forEach(function (x) {
      timer.add(box(0.05, 0.42, 0.05, darkgrey, x, 0.2, -0.03));
      timer.add(box(0.08, 0.035, 0.52, darkgrey, x, 0.0175, 0.02));
    });
    var ledCanvas = document.createElement('canvas');
    ledCanvas.width = 1024; ledCanvas.height = 330;
    var ledCtx = ledCanvas.getContext('2d');
    var ledTex = new THREE.CanvasTexture(ledCanvas);
    ledTex.colorSpace = THREE.SRGBColorSpace;
    ledTex.anisotropy = 4;
    var face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2 * 330 / 1024), new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false }));
    face.position.set(0, BODY_Y + 0.01, 0.0825);
    timer.add(face);
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2 * 330 / 1024), new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.15, metalness: 0.6, transparent: true, opacity: 0.16 }));
    glass.position.set(0, BODY_Y + 0.01, 0.0835);
    timer.add(glass);
    var brandTex = canvasTex(512, 64, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#ffd60a'; c.font = '900 46px ' + FONT; c.textBaseline = 'middle';
      c.fillText('DETBMX', 6, h / 2 + 2);
      c.fillStyle = '#8b94a3'; c.font = '700 30px ' + FONT;
      c.fillText('TIMER', 150, h / 2 + 3);
    });
    var brand = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.0625), new THREE.MeshBasicMaterial({ map: brandTex, transparent: true, toneMapped: false }));
    brand.position.set(-0.4, BODY_Y - 0.235, 0.0825);
    timer.add(brand);
    var ant = cyl(new V3(-0.6, 0.97, -0.03), new V3(-0.62, 1.2, -0.03), 0.008, black, 6);
    timer.add(ant);
    timer.add(mesh(new THREE.SphereGeometry(0.018, 10, 8), black, -0.62, 1.205, -0.03));

    // push button on top (right end)
    var btnBase = mesh(new THREE.CylinderGeometry(0.088, 0.094, 0.022, 40), darkgrey, 0.5, 0.99, 0.0);
    timer.add(btnBase);
    var btnCap = mesh(new THREE.CylinderGeometry(0.062, 0.068, 0.05, 40), yellow, 0.5, 1.025, 0.0);
    timer.add(btnCap);
    var btnRest = btnCap.position.y, btnDown = btnRest - 0.03;
    var btnTarget = btnRest;
    pick(btnCap, 'button', 0);
    pick(btnBase, 'button', 0);
    // power rocker (left end)
    timer.add(box(0.13, 0.02, 0.08, darkgrey, -0.5, 0.99, 0.0));
    var tRocker = box(0.06, 0.03, 0.05, mat(0xd8d8d8, 0.4, 0.2), -0.5, 1.012, 0.0);
    timer.add(tRocker);
    var tLed = mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: 0x2ee59d, toneMapped: false }), -0.41, 0.998, 0.0);
    timer.add(tLed);
    pick(tRocker, 'tpower', 0);
    pick(timerBody, 'timer', 0);
    pick(face, 'timer', 0);
    timer.traverse(function (m) { if (m.isMesh && !m.userData.pick && m !== glass && m !== brand) pick(m, 'timer', 0); });
    glass.castShadow = false; face.castShadow = false; brand.castShadow = false;

    // ---------------------------------------------------------------- checkpoints
    var cpPartMat = { head: mat(0x20242c, 0.5, 0.2), leg: mat(0x2c313b, 0.5, 0.5), pcb: mat(0x1c4fa3, 0.5, 0.1), lens: mat(0x05060a, 0.1, 0.8), band: yellow };
    var wireColors = [0xdc2626, 0x14161c, 0x2563eb, 0xf59e0b];
    var cps = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.copy(CP_HOME[i]);
      scene.add(g);
      var k, ang, a, foot;
      for (k = 0; k < 3; k++) {                                                      // tripod
        ang = Math.PI / 2 + k * Math.PI * 2 / 3;
        foot = new V3(Math.cos(ang) * 0.3, 0, Math.sin(ang) * 0.3);
        a = cyl(new V3(0, 0.36, 0), foot, 0.012, cpPartMat.leg, 6);
        g.add(a);
        g.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), cpPartMat.head, foot.x, 0.012, foot.z));
      }
      g.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.07, 14), cpPartMat.leg, 0, 0.36, 0));
      g.add(cyl(new V3(0, 0.38, 0), new V3(0, SENSOR_Y - 0.08, 0), 0.02, cpPartMat.leg, 8));
      var head = new THREE.Group();
      head.position.set(0, SENSOR_Y, 0);
      g.add(head);
      head.add(mesh(rbox(0.27, 0.19, 0.15, 0.03, 0.008), cpPartMat.head, 0, 0, 0));
      head.add(box(0.272, 0.018, 0.152, cpPartMat.band, 0, 0.086, 0));              // yellow band on top
      // sensor board on the front (the front is -z); it stays put, its cable plugs into the back of the head
      var sensor = new THREE.Group();
      sensor.position.set(0, 0.0, -0.082);
      head.add(sensor);
      sensor.add(mesh(new THREE.BoxGeometry(0.13, 0.085, 0.008), cpPartMat.pcb, 0, 0, 0));
      [[0.014, -0.028], [0.019, 0.03]].forEach(function (L) {
        var lens = mesh(new THREE.CylinderGeometry(L[0], L[0], 0.01, 16), cpPartMat.lens, L[1], 0.004, -0.007);
        lens.rotation.x = Math.PI / 2;
        sensor.add(lens);
      });
      // status light
      var led = mesh(new THREE.SphereGeometry(0.017, 12, 10), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, toneMapped: false }), -0.08, 0.108, 0.0);
      head.add(led);
      // power slide switch on top, towards the back
      head.add(box(0.1, 0.014, 0.05, darkgrey, 0.07, 0.1, 0.035));
      var knob = box(0.034, 0.03, 0.036, mat(0xe8e8e8, 0.4, 0.2), 0.07, 0.118, 0.035);
      head.add(knob);
      // socket and plug at the back
      head.add(box(0.07, 0.04, 0.012, mat(0x050608, 0.6), 0.07, -0.06, 0.078));
      var plug = box(0.056, 0.032, 0.034, mat(0xf2efe6, 0.5), 0.07, -0.06, 0.1);
      head.add(plug);
      var o = { i: i, group: g, head: head, sensor: sensor, plug: plug, led: led, knob: knob, cable: null, yaw: 0,
                plugged: true, powered: true, plugAnim: 0, flash: 0, ring: null };
      pickAll(g, 'cp', i);
      proxy(g, new THREE.CylinderGeometry(0.34, 0.34, 0.46, 12), 0, 0.23, 0, 'cp', i);
      pick(knob, 'cpower', i);
      pick(plug, 'csensor', i);
      proxy(plug, new THREE.BoxGeometry(0.11, 0.1, 0.1), 0, 0, 0, 'csensor', i);       // a bigger target than the little plug itself
      knob.castShadow = true;
      // the plug position for this moment (0 = in, 1 = pulled out and hanging)
      o.plugPoint = function (k, out) { return out.set(0.07, -0.06 - 0.14 * k, 0.1 + 0.15 * k); };
      o.setCable = function () {
        if (o.cable) { head.remove(o.cable); o.cable.children.forEach(function (m) { m.geometry.dispose(); }); }
        var k = o.plugAnim, grp = new THREE.Group();
        var p0 = new V3(0.045, -0.0425, -0.085), p2 = o.plugPoint(k, new V3()), p1 = new V3(0.05, -0.17 - 0.12 * k, 0.0);
        o.plug.position.copy(p2);
        o.plug.rotation.x = 0.6 * k;
        for (var w = 0; w < 4; w++) {
          var off = (w - 1.5) * 0.009;
          var curve = new THREE.QuadraticBezierCurve3(p0.clone().add(new V3(off, 0, 0)), p1.clone().add(new V3(off, 0, 0)), p2.clone().add(new V3(off, 0, 0)));
          var tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.0036, 5), new THREE.MeshStandardMaterial({ color: wireColors[w], roughness: 0.6 }));
          tube.castShadow = true;
          grp.add(tube);
        }
        o.cable = grp;
        head.add(grp);
      };
      o.setCable();
      return o;
    });

    // ---------------------------------------------------------------- boards (what the sensor looks at)
    var boardTex = canvasTex(512, 320, function (c, w, h) {
      c.fillStyle = '#f2efe6'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#14161c';
      for (var x = -h; x < w + h; x += 64) {                  // hazard stripes on top and bottom
        [[0, 34], [h - 34, h]].forEach(function (b) {
          c.beginPath(); c.moveTo(x, b[1]); c.lineTo(x + 34, b[0]); c.lineTo(x + 66, b[0]); c.lineTo(x + 32, b[1]); c.closePath(); c.fill();
        });
      }
      c.fillStyle = '#ffd60a'; c.fillRect(0, 34, w, 4); c.fillRect(0, h - 38, w, 4);
      [100, 66, 34].forEach(function (r, k) {                 // target
        c.beginPath(); c.arc(w / 2, h / 2, r, 0, 6.2832);
        c.fillStyle = k % 2 ? '#f2efe6' : '#ff4a1c'; c.fill();
      });
    });
    var boards = [0, 1].map(function (i) {
      var g = new THREE.Group();
      g.position.copy(BOARD_HOME[i]);
      scene.add(g);
      g.add(cyl(new V3(-0.55, 0, 0), new V3(-0.55, 0.9, 0), 0.03, darkgrey, 8));
      g.add(cyl(new V3(0.55, 0, 0), new V3(0.55, 0.9, 0), 0.03, darkgrey, 8));
      var panelMat = [mat(0xd8d4c8, 0.8), mat(0xd8d4c8, 0.8), mat(0xd8d4c8, 0.8), mat(0xd8d4c8, 0.8),
                      new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.75 }), mat(0xbdb9ad, 0.8)];
      var panel = mesh(new THREE.BoxGeometry(1.3, 0.8, BOARD_THICK), panelMat, 0, 0.62, 0);
      g.add(panel);
      pickAll(g, 'board', i);
      proxy(g, new THREE.BoxGeometry(1.3, 0.9, 0.3), 0, 0.45, 0, 'board', i);
      var zone = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.5), new THREE.MeshBasicMaterial({ color: 0x2ee59d, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
      zone.rotation.x = -Math.PI / 2;
      scene.add(zone);
      var zoneEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.3, 0.5)), new THREE.LineBasicMaterial({ color: 0x2ee59d, toneMapped: false }));
      zoneEdge.rotation.x = -Math.PI / 2;
      scene.add(zoneEdge);
      return { i: i, group: g, zone: zone, zoneEdge: zoneEdge };
    });

    // ---------------------------------------------------------------- rider on a BMX
    var rider = (function () {
      var g = new THREE.Group();
      scene.add(g);
      var bike = new THREE.Group();
      g.add(bike);
      var tyre = mat(0x0c0d10, 0.9), rimM = mat(0xc8ccd4, 0.3, 0.8), frameM = mat(0xff4a1c, 0.35, 0.4);
      var wheels = [];
      [-0.52, 0.52].forEach(function (x) {
        var w = new THREE.Group();
        w.position.set(x, 0.27, 0);
        w.add(mesh(new THREE.TorusGeometry(0.245, 0.03, 8, 28), tyre, 0, 0, 0));
        w.add(mesh(new THREE.TorusGeometry(0.21, 0.008, 5, 28), rimM, 0, 0, 0));
        for (var s = 0; s < 3; s++) {
          var sp = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.42, 4), rimM, 0, 0, 0);
          sp.rotation.z = s * Math.PI / 3;
          w.add(sp);
        }
        var hub = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 10), rimM, 0, 0, 0);
        hub.rotation.x = Math.PI / 2;
        w.add(hub);
        bike.add(w);
        wheels.push(w);
      });
      var P = function (x, y, z) { return new V3(x, y, z); };
      var seat = P(-0.2, 0.64, 0), head = P(0.3, 0.64, 0), headB = P(0.34, 0.5, 0), bb = P(0.0, 0.3, 0), rear = P(-0.52, 0.27, 0), front = P(0.52, 0.27, 0);
      [[seat, head], [bb, headB], [seat, bb], [seat, rear], [bb, rear]].forEach(function (p) { bike.add(cyl(p[0], p[1], 0.016, frameM, 6)); });
      [-0.05, 0.05].forEach(function (z) { bike.add(cyl(P(0.34, 0.5, z), P(0.52, 0.27, z), 0.012, rimM, 6)); });
      bike.add(cyl(P(0.3, 0.64, 0), P(0.28, 0.82, 0), 0.014, rimM, 6));
      bike.add(cyl(P(0.28, 0.83, -0.3), P(0.28, 0.83, 0.3), 0.012, rimM, 6));
      [-0.3, 0.3].forEach(function (z) { bike.add(cyl(P(0.28, 0.83, z), P(0.28, 0.83, z * 0.92), 0.02, black, 6)); });
      bike.add(cyl(P(-0.2, 0.64, 0), P(-0.22, 0.7, 0), 0.012, rimM, 6));
      bike.add(mesh(new THREE.BoxGeometry(0.14, 0.03, 0.08), black, -0.22, 0.71, 0));
      // rider
      var jersey = mat(0xff4a1c, 0.7), pants = mat(0x1b1f27, 0.8), skin = mat(0xc99673, 0.8), helmet = mat(0xffd60a, 0.35, 0.1), shoe = mat(0xf2efe6, 0.6);
      var body = new THREE.Group();
      g.add(body);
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
      body.add(box(0.12, 0.04, 0.2, helmet, 0.3, 1.45, 0));                       // peak
      body.add(box(0.05, 0.07, 0.17, black, 0.29, 1.35, 0));                      // face guard
      var plate = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.15), new THREE.MeshStandardMaterial({
        map: canvasTex(128, 96, function (c, w, h) {
          c.fillStyle = '#ffd60a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#14161c'; c.lineWidth = 6; c.strokeRect(3, 3, w - 6, h - 6);
          c.fillStyle = '#14161c'; c.font = '900 84px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('1', w / 2, h / 2 + 6);
        }), roughness: 0.6 }));
      plate.position.set(0.36, 0.93, 0);
      plate.rotation.y = Math.PI / 2;
      bike.add(plate);
      var plateBack = plate.clone();
      plateBack.rotation.y = -Math.PI / 2;
      plateBack.position.x = 0.345;
      bike.add(plateBack);
      pickAll(g, 'rider', 0);
      proxy(g, new THREE.BoxGeometry(1.25, 1.5, 0.5), 0, 0.75, 0, 'rider', 0);
      g.position.set(RIDER_START, 0, 0);
      return { group: g, wheels: wheels, body: body, yaw: 0, targetYaw: 0, run: null, lastX: RIDER_START };
    })();

    // ---------------------------------------------------------------- beams, hit points, hover ring, radio packets
    var beams = cps.map(function () {
      var m = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.7, toneMapped: false, depthWrite: false }));
      m.visible = false;
      scene.add(m);
      var dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff6a5c, transparent: true, opacity: 0.9, toneMapped: false }));
      dot.visible = false;
      scene.add(dot);
      return { m: m, dot: dot };
    });
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 56), new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    ring.visible = false;
    scene.add(ring);
    var packets = [];
    for (var pk = 0; pk < 10; pk++) {
      var pm = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0x3ea6ff, transparent: true, toneMapped: false }));
      pm.visible = false;
      scene.add(pm);
      packets.push({ m: pm, p: 0, on: false, from: new V3(), cp: 0 });
    }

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
    var tmpV = new V3();
    addTag('name', function () { return tmpV.set(timer.position.x, 1.38, timer.position.z); }, function () { return t('tagTimer'); });
    cps.forEach(function (c) {
      addTag('name', function () { return tmpV.set(c.group.position.x, 0, c.group.position.z + 0.42); }, function () { return t(c.i ? 'cpB' : 'cpA'); }, 'top');
    });
    boards.forEach(function (b) {
      addTag('name dim', function () { return tmpV.set(b.group.position.x, 1.12, b.group.position.z); }, function () { return t('tagBoard'); });
    });
    addTag('name dim', function () { return tmpV.set(rider.group.position.x, 1.78, rider.group.position.z); }, function () { return t('tagRider'); });
    var distTags = cps.map(function (c) {
      return addTag('dist', function () { return tmpV.set(c.group.position.x, 0.86, c.group.position.z); }, function () { return distText(c.i); });
    });
    var zoneTags = boards.map(function (b) {
      return addTag('zone', function () { return tmpV.set(b.group.position.x + 0.7, 0.02, b.group.position.z + BOARD_THICK / 2 + 1.75); }, function () { return t('zoneTag'); }, 'left');
    });
    var holdTag = addTag('hold', function () { return tmpV.set(timer.position.x + 0.5, 1.15, timer.position.z); }, function () {
      var held = Math.max(0, Math.min(CFG.LONG_PRESS_MS, sim.now - sim.btn.downAt)) / 1000;
      return t('tagHold', { s: held.toFixed(1), total: (CFG.LONG_PRESS_MS / 1000).toFixed(1) });
    });
    holdTag.el.hidden = true;

    var tip = stage.querySelector('.sim-tip');

    // ---------------------------------------------------------------- camera (orbit around a target)
    var cam = { az: 0, el: 0.42, dist: 8.6, tx: 0, ty: 0.35, tz: 0.7 };
    var camGoal = null, viewName = 'overview', userMoved = false;
    function applyCamera() {
      var ce = Math.cos(cam.el);
      camera.position.set(cam.tx + Math.sin(cam.az) * ce * cam.dist, cam.ty + Math.sin(cam.el) * cam.dist, cam.tz + Math.cos(cam.az) * ce * cam.dist);
      camera.lookAt(cam.tx, cam.ty, cam.tz);
    }
    var W = 1, H = 1;
    function overviewDist() { var asp = W / H; return Math.max(8.2, Math.min(19, 13.6 / Math.max(asp, 0.5))); }
    function viewFor(name) {
      if (name === 'timer') return { az: 0, el: 0.14, dist: 3.1, tx: timer.position.x, ty: 0.7, tz: timer.position.z };
      if (name === 'a' || name === 'b') {
        var c = cps[name === 'a' ? 0 : 1].group.position, s = name === 'a' ? 1 : -1;
        return { az: 0.75 * s, el: 0.3, dist: 3.4, tx: c.x, ty: 0.5, tz: c.z - 0.4 };
      }
      return { az: 0, el: 0.42, dist: overviewDist(), tx: 0, ty: 0.35, tz: 0.7 };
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

    // ---------------------------------------------------------------- the checkpoint program (a port of the rules)
    var st = cps.map(function () {
      return { calibrated: false, bootAt: 0, baseline: 0, idle: 0, noTarget: 0, triggered: false, confirm: 0, lastTrig: -1e9, acc: 0, lastOk: false, lastTrigSeen: -1e9 };
    });
    var beamMid = cps.map(function () { return new V3(); });
    var reading = cps.map(function () { return { mm: 8190, what: null, ox: 0 }; });
    var dragging = false;

    function sensorOrigin(i, out) {
      var c = cps[i];
      c.group.updateMatrixWorld(true);
      return out.set(0, SENSOR_Y, -0.095).applyMatrix4(c.group.matrixWorld);
    }
    function sensorDir(i, out) { return out.set(0, 0, -1).applyQuaternion(cps[i].group.quaternion); }

    var bx = new THREE.Box3(), rayR = new THREE.Ray(), hitP = new V3(), o3 = new V3(), d3 = new V3(), sz = new V3(), ct = new V3();
    function colliders(skip) {
      var list = [];
      boards.forEach(function (b) { list.push({ name: 'board' + b.i, c: new V3(b.group.position.x, 0.62, b.group.position.z), s: new V3(1.3, 0.8, BOARD_THICK) }); });
      list.push({ name: 'rider', c: new V3(rider.group.position.x, 0.72, rider.group.position.z), s: new V3(1.25, 1.4, 0.44) });
      list.push({ name: 'timer', c: new V3(timer.position.x, BODY_Y, timer.position.z), s: new V3(1.36, 0.58, 0.16) });
      cps.forEach(function (c) { if (c.i !== skip) list.push({ name: 'cp' + c.i, c: new V3(c.group.position.x, SENSOR_Y, c.group.position.z), s: new V3(0.3, 0.2, 0.3) }); });
      return list;
    }
    // what the sensor of checkpoint i sees right now, in millimetres (8190 = nothing in range)
    function measure(i) {
      sensorOrigin(i, o3);
      sensorDir(i, d3);
      rayR.set(o3, d3);
      var best = Infinity, what = null;
      colliders(i).forEach(function (c) {
        bx.setFromCenterAndSize(c.c, c.s);
        if (rayR.intersectBox(bx, hitP)) {
          var d = o3.distanceTo(hitP);
          if (d < best) { best = d; what = c.name; }
        }
      });
      var r = reading[i];
      if (best > MAX_SEE || best === Infinity) { r.mm = 8190; r.what = null; best = MAX_SEE; }
      else { r.mm = Math.max(30, Math.round(best * 1000)); r.what = what; }
      var mid = beamMid[i];
      mid.copy(o3).addScaledVector(d3, best / 2);
      r.len = best;
      r.o = o3.clone();
      r.d = d3.clone();
      return r;
    }

    function relearnAll() { st.forEach(function (s) { s.calibrated = false; s.bootAt = sim.now + 250; }); }

    function stepCheckpoint(i, vdt) {
      var cp = sim.cps[i], s = st[i], c = cps[i];
      var live = cp.on && cp.sensorWanted && cp.sensorOk;
      if (!cp.on) { s.calibrated = false; s.bootAt = 0; s.lastOk = false; s.triggered = false; s.confirm = 0; return; }
      if (live && !s.lastOk) { s.calibrated = false; s.bootAt = sim.now + CFG.CHECKPOINT_BOOT_MS * 0.6; }   // (re)started: learns "normal" again
      s.lastOk = live;
      if (!live) return;
      s.acc += vdt;
      if (s.acc > 2000) s.acc = 2000;
      while (s.acc >= SAMPLE_MS) {
        s.acc -= SAMPLE_MS;
        var d = reading[i].mm;
        if (!s.calibrated) {
          if (sim.now >= s.bootAt) { s.calibrated = true; s.baseline = d; s.idle = d > 8000 ? 8190 : d; s.noTarget = d > 8000 ? 5 : 0; s.triggered = false; s.confirm = 0; }
          continue;
        }
        if (d > 8000) { d = 8190; if (s.noTarget < 255) s.noTarget++; }
        else { s.noTarget = 0; s.idle = s.idle > 8000 || s.idle <= 0 ? d : s.idle + (d - s.idle) * 0.25; }
        if (dragging) { s.baseline = d; s.confirm = 0; s.triggered = false; continue; }   // somebody is holding a device: ignore
        var closeBy = d < s.baseline * CFG.TRIGGER_PCT / 100;      // farther than usual is never a crossing
        if (!s.triggered) {
          if (closeBy) {
            if (++s.confirm >= CONFIRM && sim.now - s.lastTrig > REARM) {
              s.triggered = true; s.lastTrig = sim.now; s.confirm = 0;
              if (sim.cross(i)) { c.flash = 0.4; if (o.onEvent) o.onEvent({ type: 'trigger', i: i }); }
            }
          } else { s.confirm = 0; if (d < 8000 && s.baseline - d <= CFG.DRIFT_MM) s.baseline += (d - s.baseline) * 0.02; }
        } else if (!closeBy) s.triggered = false;
      }
      sim.setIdleMm(i, s.noTarget >= 5 ? 8190 : Math.round(s.idle));
    }

    // ---------------------------------------------------------------- state changes (also called by the side panel)
    function setPower(i, on, quiet) {
      var c = cps[i];
      c.powered = on;
      sim.setCpPower(i, on);
      if (!quiet && o.onEvent) o.onEvent({ type: 'power', i: i, on: on });
    }
    function setPlug(i, ok, quiet) {
      var c = cps[i];
      if (c.plugged === ok) return;
      c.plugged = ok;
      sim.setSensor(i, ok);
      if (!quiet && o.onEvent) o.onEvent({ type: 'sensor', i: i, ok: ok });
    }
    function setTimerPower(on, quiet) {
      if (timerOn === on) return;
      timerOn = on;
      if (sim.pinLow) sim.releaseButton();
      if (on) sim.reboot();
      if (!quiet && o.onEvent) o.onEvent({ type: 'timer', on: on });
    }

    function resetAll() {
      timer.position.copy(TIMER_HOME);
      cps.forEach(function (c) { c.group.position.copy(CP_HOME[c.i]); c.yaw = 0; setPlug(c.i, true); setPower(c.i, true); });
      boards.forEach(function (b) { b.group.position.copy(BOARD_HOME[b.i]); });
      rider.run = null;
      rider.group.position.set(RIDER_START, 0, 0);
      rider.targetYaw = rider.yaw = 0;
      relearnAll();
      setTimerPower(true);
      setView('overview');
    }

    // ---------------------------------------------------------------- rider movement
    function sendRider() {
      var r = rider, x = r.group.position.x, to = x < 0 ? RIDER_END : RIDER_START;   // the other way every time: either checkpoint can start
      r.run = { from: r.group.position.clone(), to: new V3(to, 0, 0), el: 0, speed: 1.6 };
      r.run.dur = Math.max(400, (Math.abs(to - x) / r.run.speed) * 1000);
      r.targetYaw = to > x ? 0 : Math.PI;
    }
    function riderHome() {
      var r = rider, x = r.group.position.x;
      r.run = { from: r.group.position.clone(), to: new V3(RIDER_START, 0, 0), el: 0, speed: 3, home: true };
      r.run.dur = Math.max(400, (r.group.position.distanceTo(r.run.to) / r.run.speed) * 1000);
      r.targetYaw = 0;
    }
    function moveRider(x, z) {
      var r = rider, dx = x - r.group.position.x;
      r.group.position.x = x; r.group.position.z = z;
      r.wheels.forEach(function (w) { w.rotation.z -= Math.abs(dx) / 0.27; });
      if (dx > 0.002) r.targetYaw = 0; else if (dx < -0.002) r.targetYaw = Math.PI;
    }
    function stepRider(dtMs) {
      var r = rider;
      if (r.run) {
        r.run.el += dtMs;
        var k = Math.min(1, r.run.el / r.run.dur);
        var e = r.run.home ? (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2) : k;
        moveRider(r.run.from.x + (r.run.to.x - r.run.from.x) * e, r.run.from.z + (r.run.to.z - r.run.from.z) * Math.min(1, e * 3));
        if (k >= 1) r.run = null;
      }
      var dy = r.targetYaw - r.yaw;
      r.yaw += dy * ease(0.18, dtMs);
      r.group.rotation.y = r.yaw;
      r.body.position.y = r.run ? Math.abs(Math.sin(performance.now() / 160)) * 0.012 : 0;
    }

    // ---------------------------------------------------------------- pointer handling
    var rc = new THREE.Raycaster(), ptr = new THREE.Vector2(), plane = new THREE.Plane(new V3(0, 1, 0), 0), gp = new V3();
    var drag = null, orbit = null, click = null, pointers = {}, pinch = null, hover = null, btnHeld = false;
    var cx = 0, cy = 0;

    function setPtr(ev) {
      var r = canvas.getBoundingClientRect();
      ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      cx = ev.clientX - r.left; cy = ev.clientY - r.top;
    }
    var DRAG_KINDS = { timer: 1, cp: 1, board: 1, rider: 1 };
    function pickAt(ev) {
      setPtr(ev);
      rc.setFromCamera(ptr, camera);
      var hits = rc.intersectObjects(pickables, false);
      if (!hits.length) return null;
      // a switch, button or plug wins over the body it sits on, even when an invisible grab area is a little nearer
      for (var k = 0; k < hits.length && hits[k].distance < hits[0].distance + 0.5; k++) {
        var pk = hits[k].object.userData.pick;
        if (!DRAG_KINDS[pk.kind]) return pk;
      }
      return hits[0].object.userData.pick;
    }
    function groundAt(ev) {
      setPtr(ev);
      rc.setFromCamera(ptr, camera);
      return rc.ray.intersectPlane(plane, gp) ? gp : null;
    }
    function objectOf(p) {
      if (p.kind === 'timer') return timer;
      if (p.kind === 'cp') return cps[p.i].group;
      if (p.kind === 'board') return boards[p.i].group;
      return rider.group;
    }
    var LIMITS = {
      timer: { x: [-5.6, 5.6], z: [-3.2, 4.6] }, cp: { x: [-5.6, 5.6], z: [-0.4, 3.4] },
      board: { x: [-5.6, 5.6], z: [-3.4, -0.62] }, rider: { x: [-5.8, 5.8], z: [-1.6, 1.8] }
    };
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    function beginDrag(p, ev) {
      var g = groundAt(ev);
      if (!g) return false;
      var obj = objectOf(p);
      if (p.kind === 'rider') rider.run = null;
      drag = { kind: p.kind, i: p.i, obj: obj, ox: obj.position.x - g.x, oz: obj.position.z - g.z, moved: 0 };
      dragging = p.kind !== 'rider' ? true : dragging;
      canvas.style.cursor = 'grabbing';
      return true;
    }
    function moveDrag(ev) {
      var g = groundAt(ev);
      if (!g) return;
      var L = LIMITS[drag.kind];
      var nx = clamp(g.x + drag.ox, L.x[0], L.x[1]), nz = clamp(g.z + drag.oz, L.z[0], L.z[1]);
      drag.moved += Math.abs(nx - drag.obj.position.x) + Math.abs(nz - drag.obj.position.z);
      if (drag.kind === 'rider') moveRider(nx, nz);
      else { drag.obj.position.x = nx; drag.obj.position.z = nz; }
    }
    function endDrag() {
      if (!drag) return;
      var k = drag.kind;
      drag = null;
      dragging = false;
      if (k === 'cp' || k === 'board' || k === 'timer') relearnAll();
      canvas.style.cursor = '';
    }

    function action(p) {
      if (p.kind === 'tpower') setTimerPower(!timerOn);
      else if (p.kind === 'cpower') setPower(p.i, !cps[p.i].powered);
      else if (p.kind === 'csensor') setPlug(p.i, !cps[p.i].plugged);
    }

    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('pointerdown', function (ev) {
      canvas.setPointerCapture(ev.pointerId);
      pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2) {                      // two fingers: zoom
        endDrag();
        click = null; orbit = null;
        var a = pointers[ids[0]], b = pointers[ids[1]];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: cam.dist };
        return;
      }
      camGoal = null;
      var p = pickAt(ev);
      if (p && (p.kind === 'timer' || p.kind === 'cp' || p.kind === 'board' || p.kind === 'rider')) {
        if (beginDrag(p, ev)) return;
      }
      if (p && p.kind === 'button') {
        btnHeld = true;
        btnTarget = btnDown;
        if (timerOn) sim.pressButton();
        return;
      }
      if (p) { click = { p: p, x: ev.clientX, y: ev.clientY }; return; }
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
          cam.dist = clamp(pinch.dist * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), 1.8, 20);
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
          cam.tz = clamp(cam.tz - (-Math.sin(cam.az) * dx) * s + dy * s * Math.cos(cam.az), -5, 6);
        } else {
          cam.az -= dx * 0.0065;
          cam.el = clamp(cam.el + dy * 0.0055, 0.05, 1.35);
        }
        return;
      }
      if (click || btnHeld) return;
      hover = pickAt(ev);
      showHover();
    });
    function finish(ev) {
      delete pointers[ev.pointerId];
      if (pinch) { if (Object.keys(pointers).length < 2) pinch = null; return; }
      if (drag) endDrag();
      if (btnHeld) { btnHeld = false; btnTarget = btnRest; if (timerOn) sim.releaseButton(); }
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
      camGoal = null;
      userMoved = true;
      cam.dist = clamp(cam.dist * Math.exp(ev.deltaY * 0.0011), 1.8, 20);
    }, { passive: false });

    function tipText(p) {
      switch (p.kind) {
        case 'timer': return t('tipTimer');
        case 'cp': return t('tipCp');
        case 'board': return t('tipBoard');
        case 'rider': return t('tipRider');
        case 'button': return t('tipPush');
        case 'tpower': return t(timerOn ? 'tipOff' : 'tipOn');
        case 'cpower': return t(cps[p.i].powered ? 'tipOff' : 'tipOn');
        case 'csensor': return t(cps[p.i].plugged ? 'tipUnplug' : 'tipPlug');
      }
      return '';
    }
    var DRAGGABLE = DRAG_KINDS;
    function showHover() {
      var p = hover;
      if (!drag && !orbit) canvas.style.cursor = p ? (DRAGGABLE[p.kind] ? 'grab' : 'pointer') : '';
      if (!p || drag || orbit || btnHeld) { tip.hidden = true; ring.visible = !!drag; return; }
      var tx = tipText(p);
      if (tip.textContent !== tx) tip.textContent = tx;
      tip.hidden = false;
      var w = stage.clientWidth;
      tip.style.left = Math.min(w - tip.offsetWidth - 8, Math.max(8, cx + 14)) + 'px';
      tip.style.top = Math.max(8, cy - 38) + 'px';
      if (DRAGGABLE[p.kind]) { placeRing(p); } else ring.visible = false;
    }
    var RING = { timer: [0.85, 0.34], cp: [0.44, 0.44], board: [0.8, 0.16], rider: [0.75, 0.3] };
    function placeRing(p) {
      var obj = objectOf(p), r = RING[p.kind];
      ring.visible = true;
      ring.position.set(obj.position.x, 0.02, obj.position.z + (p.kind === 'timer' ? 0.05 : 0));
      ring.scale.set(r[0], r[1], 1);
    }

    // ---------------------------------------------------------------- readings for the text on the page
    function distText(i) {
      var s = sim.cps[i];
      if (!s.on || !s.sensorWanted) return '';
      var r = reading[i];
      if (r.mm > 8000) return t('dNone');
      var m = r.mm / 1000, num = App.getLang() === 'id' ? m.toFixed(2).replace('.', ',') : m.toFixed(2);
      var lab = r.mm < CFG.IDLE_MIN_MM - CFG.IDLE_HYST_MM ? t('dNear') : r.mm > CFG.IDLE_MAX_MM + CFG.IDLE_HYST_MM ? t('dFar') : '';
      return num + ' m' + (lab ? ' · ' + lab : '');
    }
    function distOk(i) { var mm = reading[i].mm; return mm >= CFG.IDLE_MIN_MM - CFG.IDLE_HYST_MM && mm <= CFG.IDLE_MAX_MM + CFG.IDLE_HYST_MM; }

    // ---------------------------------------------------------------- per-frame update
    var lastNow = sim.now, seen = cps.map(function () { return { seen: -1, seq: -1 }; });
    var ledKey = '';
    function slotOf(i) {
      for (var k = 0; k < 4; k++) if (sim.sources[k].used && sim.sources[k].label === sim.cps[i].name) return k;
      return -1;
    }
    function drawTimerFace() {
      var key = timerOn ? sim.frame.join(',') : 'off';
      if (key === ledKey) return;
      ledKey = key;
      if (timerOn) App.drawLedCanvas(ledCtx, sim.frame, 1024, 330);
      else { ledCtx.fillStyle = '#060304'; ledCtx.fillRect(0, 0, 1024, 330); }
      ledTex.needsUpdate = true;
    }
    function lerp(a, b, k) { return a + (b - a) * k; }
    function ease(rate, dtMs) { return 1 - Math.pow(1 - rate, Math.min(Math.max(dtMs, 1), 250) / 16.7); }   // same speed at any frame rate

    function update(dtMs) {
      govern(dtMs);
      var vdt = Math.max(0, sim.now - lastNow);
      lastNow = sim.now;
      var tNow = performance.now(), blink = Math.floor(tNow / 350) % 2 === 0;

      // small steps: a rider on a slow page must not jump over a beam between two looks of the sensor
      var real = Math.min(Math.max(dtMs, 0), 2000), n = Math.min(40, Math.max(1, Math.ceil(real / 25)));
      for (var s = 0; s < n; s++) {
        stepRider(real / n);
        for (var i = 0; i < 2; i++) {
          measure(i);
          stepCheckpoint(i, vdt / n);
        }
      }
      stepCamera();
      applyCamera();

      // timer
      drawTimerFace();
      btnCap.position.y = lerp(btnCap.position.y, btnTarget, ease(0.4, dtMs));
      tRocker.rotation.z = lerp(tRocker.rotation.z, timerOn ? -0.32 : 0.32, ease(0.3, dtMs));
      tLed.material.color.set(timerOn ? 0x2ee59d : 0x2a2a2a);

      // checkpoints
      for (i = 0; i < 2; i++) {
        var c = cps[i], cp = sim.cps[i], r = reading[i], b = beams[i];
        c.group.rotation.y = c.yaw;
        c.knob.position.x = lerp(c.knob.position.x, cp.on ? 0.088 : 0.052, ease(0.3, dtMs));
        var want = c.plugged ? 0 : 1;
        if (Math.abs(c.plugAnim - want) > 0.004) { c.plugAnim = lerp(c.plugAnim, want, ease(0.25, dtMs)); if (Math.abs(c.plugAnim - want) <= 0.004) c.plugAnim = want; c.setCable(); }
        c.flash = Math.max(0, c.flash - dtMs / 1000);
        // status light: what the timer thinks of this checkpoint
        var lc = 0x1a1a1a;
        if (cp.on) {
          var sl = slotOf(i), state = sl >= 0 && timerOn ? sim.sensorState(sl) : 'offline';
          if (c.flash > 0) lc = 0xffffff;
          else if (!cp.sensorOk || !cp.sensorWanted) lc = blink ? 0xff3b30 : 0x3a0f0c;
          else if (state === 'ready') lc = 0x2ee59d;
          else if (state === 'range') lc = blink ? 0xffb020 : 0x3a2a08;
          else lc = blink ? 0x3ea6ff : 0x0e2438;
        }
        c.led.material.color.set(lc);
        // beam
        var live = cp.on && cp.sensorWanted && cp.sensorOk && c.plugged;
        b.m.visible = live;
        b.dot.visible = live && r.mm < 8000;
        if (live) {
          b.m.position.copy(beamMid[i]);
          b.m.scale.set(1, r.len, 1);
          b.m.quaternion.setFromUnitVectors(new V3(0, 1, 0), r.d);
          b.m.material.opacity = r.mm > 8000 ? 0.28 : 0.72;
          b.dot.position.copy(r.o).addScaledVector(r.d, r.len);
        }
        distTags[i].el.hidden = !live;
        distTags[i].el.classList.toggle('ok', distOk(i));
        distTags[i].el.classList.toggle('bad', !distOk(i));
        // radio packet: a dot flies from the checkpoint to the timer when the timer hears it
        var slot = slotOf(i);
        if (slot >= 0 && timerOn) {
          var src = sim.sources[slot];
          if (src.lastSeen !== seen[i].seen) {
            var isTrig = src.lastSeq !== seen[i].seq && src.lastSeq !== 0xFFFF;
            seen[i].seen = src.lastSeen; seen[i].seq = src.lastSeq;
            spawnPacket(i, isTrig);
          }
        }
      }

      // good zones follow their boards
      boards.forEach(function (bd) {
        var zx = bd.group.position.x, zz = bd.group.position.z + BOARD_THICK / 2 + 1.75;
        bd.zone.position.set(zx, 0.015, zz);
        bd.zoneEdge.position.set(zx, 0.016, zz);
        var good = false;
        for (var k = 0; k < 2; k++) if (reading[k].what === 'board' + bd.i && distOk(k) && sim.cps[k].on) good = true;
        bd.zone.material.opacity = lerp(bd.zone.material.opacity, good ? 0.5 : 0.2, ease(0.2, dtMs));
      });

      // radio packets
      packets.forEach(function (p) {
        if (!p.on) return;
        p.p += dtMs / 520;
        if (p.p >= 1) { p.on = false; p.m.visible = false; return; }
        var to = tmpV.set(timer.position.x, BODY_Y, timer.position.z + 0.1);
        p.m.position.lerpVectors(p.from, to, p.p);
        p.m.position.y += Math.sin(p.p * Math.PI) * 0.35;
        p.m.material.opacity = 1 - Math.pow(p.p, 3);
      });

      // hold ring on the button
      holdTag.el.hidden = !(btnHeld && timerOn && sim.pinLow);
      if (drag) placeRing({ kind: drag.kind, i: drag.i });

      // tags
      var w = W, h = H;
      tagList.forEach(function (tg) {
        if (tg.el.hidden) return;
        var p = tg.pos();
        tmpV2.copy(p).project(camera);
        var vis = tmpV2.z < 1 && tmpV2.z > -1;
        if (!vis) { tg.el.style.visibility = 'hidden'; return; }
        tg.el.style.visibility = '';
        tg.el.style.transform = 'translate(' + ((tmpV2.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' + ((-tmpV2.y * 0.5 + 0.5) * h).toFixed(1) + 'px) ' + tg.anchor;
        var txt = tg.text();
        if (txt !== tg.last) { tg.last = txt; tg.el.textContent = txt; }
      });
      renderer.render(scene, camera);
    }
    var tmpV2 = new V3();
    function spawnPacket(i, trig) {
      for (var k = 0; k < packets.length; k++) {
        var p = packets[k];
        if (p.on) { if (p.cp === i) return; else continue; }     // at most one packet per checkpoint in flight
      }
      for (k = 0; k < packets.length; k++) {
        p = packets[k];
        if (!p.on) {
          p.on = true; p.p = 0; p.cp = i; p.m.visible = true;
          p.m.material.color.set(trig ? 0xffd60a : 0x3ea6ff);
          p.m.scale.setScalar(trig ? 1.7 : 1);
          p.from.copy(cps[i].group.position); p.from.y = SENSOR_Y + 0.12;
          return;
        }
      }
    }

    // ---------------------------------------------------------------- quality: slow devices get a lighter picture
    // level 0 = full, 1 = normal pixel density, 2 = small shadow map, 3 = no shadows. ?fx=low starts at 3.
    var quality = { level: 0, frames: 0, ms: 0 };
    function setQuality(level) {
      quality.level = level;
      if (level >= 1) renderer.setPixelRatio(1);
      if (level === 2) { sun.shadow.mapSize.set(512, 512); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      if (level >= 3) sun.castShadow = false;
      renderer.setSize(W, H, false);
    }
    function govern(dt) {
      if (dt > 400 || quality.level >= 3) return;      // a pause (other tab) says nothing about speed
      quality.ms += dt; quality.frames++;
      if (quality.frames >= 30) {
        if (quality.ms / quality.frames > 40) setQuality(quality.level + 1);
        quality.ms = 0; quality.frames = 0;
      }
    }

    // ---------------------------------------------------------------- size
    function resize() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h || (w === W && h === H)) return;
      W = w; H = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (!userMoved && !camGoal && viewName === 'overview') setView('overview', true);
    }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);
    resize();
    setView('overview', true);
    if (/[?&]fx=low\b/.test(location.search)) setQuality(3);

    return {
      update: update, resize: resize, setView: setView, sendRider: sendRider, riderHome: riderHome, resetAll: resetAll,
      setPower: setPower, setPlug: setPlug, setTimerPower: setTimerPower,
      timerOn: function () { return timerOn; },
      cpReading: function (i) { return { mm: reading[i].mm, ok: distOk(i), what: reading[i].what }; },
      riderMoving: function () { return !!rider.run; },
      // for tests: where something is on the screen (client coordinates)
      screenPos: function (name) {
        var v = new V3();
        if (name === 'timer') v.set(timer.position.x - 0.3, BODY_Y, timer.position.z + 0.1);
        else if (name === 'button') v.set(timer.position.x + 0.5, 1.04, timer.position.z);
        else if (name === 'timerSwitch') v.set(timer.position.x - 0.5, 1.03, timer.position.z);
        else if (name === 'rider') v.set(rider.group.position.x, 0.75, rider.group.position.z);
        else if (/^cp[01]$/.test(name)) v.copy(cps[+name[2]].group.position).setY(SENSOR_Y);
        else if (/^cp[01]body$/.test(name)) v.copy(cps[+name[2]].group.position).setY(0.2);
        else if (/^cp[01]switch$/.test(name)) { cps[+name[2]].head.updateMatrixWorld(true); v.set(0.07, 0.126, 0.035).applyMatrix4(cps[+name[2]].head.matrixWorld); }
        else if (/^cp[01]sensor$/.test(name)) { var cc = cps[+name[2]]; cc.head.updateMatrixWorld(true); v.copy(cc.plug.position).applyMatrix4(cc.head.matrixWorld); }
        else if (/^board[01]$/.test(name)) v.copy(boards[+name[5]].group.position).setY(0.62);
        v.project(camera);
        var r = canvas.getBoundingClientRect();
        return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
      },
      worldToScreen: function (x, y, z) {
        var v = new V3(x, y, z).project(camera), r = canvas.getBoundingClientRect();
        return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
      },
      positions: function () {
        return { timer: timer.position.toArray(), cp: cps.map(function (c) { return c.group.position.toArray(); }),
                 board: boards.map(function (b) { return b.group.position.toArray(); }), rider: rider.group.position.toArray() };
      },
      cameraPos: function () { return { az: cam.az, el: cam.el, dist: cam.dist }; },
      qualityLevel: function () { return quality.level; }
    };
  }
})();
