/* The Hardware page (#hardware): the circuit boards (pictures, schematic, PDFs) and the 3D cases (a viewer that
   loads the STL files, the parts to print, what else is needed).

   Everything it shows comes from docs/hardware/ (written by tools/build-hardware-site.py):
     hardware.json                          the boards of each set, the PDFs, which cases exist
     cases/<set>/<device>/case.json         sizes, parts and where each part sits when assembled, the board and its tall parts
     cases/<set>/<device>/*.stl             the printable parts

   three.js is loaded only when the first case is shown. */
(function () {
  'use strict';
  var App = window.DetBMX;
  if (!App) return;
  var t = App.t;
  var $ = function (id) { return document.getElementById(id); };
  var page = $('step-hardware');
  if (!page) return;

  var BASE = 'hardware/';
  var REPO = 'https://github.com/dviviantoro/detbmx/blob/master/hardware/enclosure/';
  var VIEWS = ['iso', 'top', 'bottom', 'pcb', 'copper', 'schematic'];
  var S = { data: null, failed: false, variant: 'modular', device: null, info: null, caseView: 'closed', boardView: {} };

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function once(fn) { var done = false, r; return function () { if (!done) { done = true; r = fn.apply(this, arguments); } return r; }; }

  // ======================================================================= the boards
  function boardName(id) { return t('hw_b_' + id); }
  function viewName(v) { return t('hw_v_' + v); }

  function renderVariant() {
    page.querySelectorAll('[data-hw-variant]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-hw-variant') === S.variant ? 'true' : 'false');
    });
  }

  function renderBoards() {
    var host = $('hw-boards');
    if (!S.data) { host.innerHTML = S.failed ? '<p class="msg bad">' + esc(t('hw_loadFail')) + '</p>' : ''; return; }
    var v = S.data.variants[S.variant];
    host.innerHTML = v.boards.map(function (b) {
      var key = S.variant + '/' + b.id;
      var cur = S.boardView[key] || 'iso';
      var name = boardName(b.id);
      var tabs = VIEWS.map(function (w) {
        return '<button type="button" data-view="' + w + '" aria-pressed="' + (w === cur ? 'true' : 'false') + '">' + esc(viewName(w)) + '</button>';
      }).join('');
      var src = BASE + b.files[cur];
      return '<article class="hw-board" data-board="' + b.id + '">' +
        '<header><h4>' + window.DetBMX.pn(esc(name)) + '</h4><span class="badge ok">' + esc(t('hw_qty', { n: b.qty })) + '</span></header>' +
        '<figure class="hw-fig' + (cur === 'schematic' ? ' wide' : '') + '"><a href="' + src + '" target="_blank" rel="noopener" title="' + esc(t('hw_openImage')) + '">' +
        '<img src="' + src + '" alt="' + esc(name + ' · ' + viewName(cur)) + '" loading="lazy" decoding="async"></a></figure>' +
        '<div class="hw-tabs" role="group" aria-label="' + esc(t('hw_viewsLabel')) + '">' + tabs + '</div>' +
        '<ul class="hw-facts"><li>' + esc(/round/.test(b.size) ? t('hw_sizeRound', { d: parseInt(b.size, 10) }) : t('hw_size', { s: b.size.replace(/\s*x\s*/, ' × ') })) + '</li><li>' + esc(t('hw_layers', { n: b.layers })) + '</li>' +
        '<li>' + esc(t('hw_parts', { n: b.parts })) + '</li><li>' + esc(t('hw_nets', { n: b.nets })) + '</li>' +
        '<li class="ok">' + esc(b.drc === 'clean' ? t('hw_drcClean') : b.drc) + '</li><li class="ok">' + esc(b.netlist === 'matches' ? t('hw_netMatch') : b.netlist) + '</li></ul>' +
        '<p class="hw-links"><a class="linkbtn" href="' + BASE + b.files.schematic_pdf + '" target="_blank" rel="noopener">' + esc(t('hw_schemPdf')) + '</a>' +
        '<a class="linkbtn" href="' + BASE + b.files.layers_pdf + '" target="_blank" rel="noopener">' + esc(t('hw_layersPdf')) + '</a></p>' +
        '</article>';
    }).join('');
  }

  // the files to upload to JLCPCB, for the boards of the chosen set
  function renderOrder() {
    var host = $('hw-order'), note = $('hw-finnote');
    if (!S.data) { host.innerHTML = ''; note.textContent = ''; return; }
    var fine = 0;
    var rows = S.data.variants[S.variant].boards.map(function (b) {
      var f = b.fab;
      if (f.finish === 'enig' && f.pitch && (!fine || f.pitch < fine)) fine = f.pitch;
      var size = /round/.test(b.size) ? t('hw_sizeRound', { d: parseInt(b.size, 10) }) : t('hw_size', { s: b.size.replace(/\s*x\s*/, ' × ') });
      return '<tr><td>' + esc(boardName(b.id)) + '</td><td>' + b.qty + '</td><td>' + f.layers + '</td><td>' + esc(size) + '</td>' +
        '<td>' + esc(t(f.finish === 'enig' ? 'hw_fin_enig' : 'hw_fin_hasl')) + '</td>' +
        '<td><div class="hw-dl"><a href="' + BASE + b.files.fab_zip + '" download>' + esc(t('hw_fabZip')) + ' <small>' + f.zip_kb + ' KB</small></a>' +
        '<a href="' + BASE + b.files.fab_parts + '" download>' + esc(t('hw_fabParts')) + '</a>' +
        '<a href="' + BASE + b.files.fab_checks + '" target="_blank" rel="noopener">' + esc(t('hw_fabChecks')) + '</a></div></td></tr>';
    }).join('');
    host.innerHTML = '<table class="hw-table"><thead><tr><th>' + esc(t('hw_oBoard')) + '</th><th>' + esc(t('hw_oQty')) + '</th><th>' + esc(t('hw_oLayers')) +
      '</th><th>' + esc(t('hw_oSize')) + '</th><th>' + esc(t('hw_oFinish')) + '</th><th>' + esc(t('hw_oFiles')) + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
    note.textContent = fine ? t('hw_finNote', { p: fine.toFixed(2) }) : '';
  }

  function renderDocs() {
    var host = $('hw-docs');
    if (!S.data) { host.innerHTML = ''; return; }
    host.innerHTML = S.data.variants[S.variant].docs.map(function (d) {
      var mb = (d.kb / 1024).toFixed(1);
      return '<a class="hw-doc" href="' + BASE + d.file + '" target="_blank" rel="noopener"><b>' +
        esc(t(d.kind === 'complete' ? 'hw_docComplete' : 'hw_docSchematics')) + '</b><span>PDF · ' + esc(t('hw_mb', { n: mb })) + '</span></a>';
    }).join('');
  }

  function onBoardClick(ev) {
    var b = ev.target.closest && ev.target.closest('.hw-tabs button');
    if (!b) return;
    var card = b.closest('.hw-board');
    var key = S.variant + '/' + card.getAttribute('data-board');
    S.boardView[key] = b.getAttribute('data-view');
    renderBoards();
    var again = page.querySelector('.hw-board[data-board="' + card.getAttribute('data-board') + '"] .hw-tabs button[aria-pressed="true"]');
    if (again) again.focus();
  }

  // ======================================================================= the cases
  var DEVICES = ['detbmx-gate', 'detbmx-light', 'detbmx-display', 'detbmx-checkpoint'];

  function renderDevices() {
    var host = $('hw-devices');
    var have = S.data ? S.data.cases[S.variant] : [];
    host.innerHTML = DEVICES.filter(function (d) { return have.indexOf(d) >= 0; }).map(function (d) {
      return '<button type="button" data-device="' + d + '" aria-pressed="' + (d === S.device ? 'true' : 'false') + '">' + esc(t('hw_d_' + d)) + '</button>';
    }).join('');
  }

  function renderSide() {
    var host = $('hw-side');
    var info = S.info;
    if (!info) { host.innerHTML = ''; return; }
    var dir = BASE + 'cases/' + info.variant + '/' + info.device + '/';
    var towerH = info.parts.filter(function (p) { return p.name === 'tier' || p.name === 'cap'; });
    var extra = '';
    if (towerH.length) {
      var top = Math.max.apply(null, towerH.map(function (p) { return p.pos[2] + p.size[2]; }));
      extra = t('hw_withTower', { t: Math.round(top) });
    }
    var seen = {}, rows = '';
    info.parts.forEach(function (p) {
      if (seen[p.file]) { seen[p.file].qty += p.qty; return; }
      seen[p.file] = { p: p, qty: p.qty };
    });
    Object.keys(seen).forEach(function (f) {
      var e = seen[f], p = e.p, kb = info.stl_kb && info.stl_kb[f];
      var step = f.replace(/\.stl$/, '.step');
      rows += '<li><span><b>' + esc(t('hw_p_' + p.name)) + '</b> × ' + e.qty + '</span>' +
        '<span class="hw-dl"><a href="' + dir + f + '" download>' + esc(t('hw_downloadStl')) + (kb ? ' <small>' + (kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB') + '</small>' : '') + '</a>' +
        '<a href="' + REPO + info.variant + '/' + info.device + '/' + step + '" target="_blank" rel="noopener">' + esc(t('hw_downloadStep')) + '</a></span></li>';
    });
    var bom = info.bom.map(function (b) {
      var key = b.k === 'ring' ? 'hw_k_ring_' + b.variant : 'hw_k_' + b.k;
      return '<li>' + esc(t(key, b)) + '</li>';
    }).join('');
    var notes = [];
    var devNote = { 'detbmx-gate': 'hw_n_gate', 'detbmx-light': 'hw_n_light', 'detbmx-display': 'hw_n_display', 'detbmx-checkpoint': 'hw_n_checkpoint' }[info.device];
    if (devNote) notes.push(t(devNote));
    if (info.pinholes && info.pinholes.length) notes.push(t('hw_n_reset'));
    info.notes.forEach(function (n) {
      var vars = {}; for (var k in n) vars[k] = n[k];
      if (n.labels) vars.labels = n.labels.join(', ');
      notes.push(t('hw_n_' + n.k, vars));
    });
    host.innerHTML =
      '<h4>' + esc(t('hw_sizeTitle')) + '</h4>' +
      '<p>' + esc(t('hw_outside', { w: info.size[0], d: info.size[1], h: info.size[2], extra: extra })) + '<br>' + esc(t('hw_inside', { h: info.inner_height })) + '</p>' +
      '<h4>' + esc(t('hw_printTitle')) + '</h4><ul class="hw-print">' + rows + '</ul><p class="small">' + esc(t('hw_printFiles')) + '</p>' +
      '<h4>' + esc(t('hw_bomTitle')) + '</h4><ul class="hw-bom">' + bom + '</ul>' +
      '<h4>' + esc(t('hw_notesTitle')) + '</h4>' + notes.map(function (n) { return '<p class="small">' + esc(n) + '</p>'; }).join('');
  }

  function renderViews() {
    page.querySelectorAll('#hw-views button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-view') === S.caseView ? 'true' : 'false');
    });
  }

  function selectDevice(dev) {
    var have = S.data.cases[S.variant];
    if (have.indexOf(dev) < 0) dev = have[0];
    S.device = dev;
    renderDevices();
    var url = BASE + 'cases/' + S.variant + '/' + dev + '/case.json';
    var token = ++selectDevice.n;
    $('hw-loading').hidden = false;
    $('hw-caseerr').hidden = true;
    fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (info) {
      if (token !== selectDevice.n) return;
      S.info = info;
      renderSide();
      return viewer().then(function (v) { if (token === selectDevice.n) return v.show(info, BASE + 'cases/' + S.variant + '/' + dev + '/', S.caseView); });
    }).then(function () {
      if (token === selectDevice.n) $('hw-loading').hidden = true;
    }).catch(function (e) {
      if (token !== selectDevice.n) return;
      $('hw-loading').hidden = true;
      if (!S.info) { $('hw-caseerr').hidden = false; $('hw-caseerr').firstElementChild.textContent = t('hw_caseFail'); }
      if (e && e.glFailed) { $('hw-stage').classList.add('nogl'); $('hw-fallback').hidden = false; }
    });
  }
  selectDevice.n = 0;

  // ======================================================================= the viewer
  var viewer = once(function () {
    var url = new URL('vendor/three/three.module.min.js', document.baseURI).href;
    return import(url).then(build);
  });

  // a binary STL as a geometry with smooth normals where the surface is smooth and sharp ones at edges (crease 40 degrees)
  function parseStl(THREE, buf) {
    var dv = new DataView(buf), n = dv.getUint32(80, true);
    if (84 + n * 50 !== buf.byteLength) throw new Error('not a binary STL');
    var P = new Float32Array(n * 9), FN = new Float32Array(n * 3), ids = new Uint32Array(n * 3), welded = new Map(), wn = 0;
    var lists = [];
    for (var f = 0; f < n; f++) {
      var o = 84 + f * 50 + 12, v = [];
      for (var k = 0; k < 9; k++) P[f * 9 + k] = dv.getFloat32(o + k * 4, true);
      var ax = P[f * 9 + 3] - P[f * 9], ay = P[f * 9 + 4] - P[f * 9 + 1], az = P[f * 9 + 5] - P[f * 9 + 2];
      var bx = P[f * 9 + 6] - P[f * 9], by = P[f * 9 + 7] - P[f * 9 + 1], bz = P[f * 9 + 8] - P[f * 9 + 2];
      var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;   // length = twice the area
      FN[f * 3] = nx; FN[f * 3 + 1] = ny; FN[f * 3 + 2] = nz;
      for (var c = 0; c < 3; c++) {
        var key = Math.round(P[f * 9 + c * 3] * 200) + ',' + Math.round(P[f * 9 + c * 3 + 1] * 200) + ',' + Math.round(P[f * 9 + c * 3 + 2] * 200);
        var id = welded.get(key);
        if (id === undefined) { id = wn++; welded.set(key, id); lists.push([]); }
        ids[f * 3 + c] = id;
        lists[id].push(f);
      }
    }
    var N = new Float32Array(n * 9), COS = Math.cos(40 * Math.PI / 180);
    for (var g = 0; g < n; g++) {
      var fx = FN[g * 3], fy = FN[g * 3 + 1], fz = FN[g * 3 + 2], fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      for (var c2 = 0; c2 < 3; c2++) {
        var sx = 0, sy = 0, sz = 0, L = lists[ids[g * 3 + c2]];
        for (var i = 0; i < L.length; i++) {
          var h = L[i], hx = FN[h * 3], hy = FN[h * 3 + 1], hz = FN[h * 3 + 2], hl = Math.hypot(hx, hy, hz) || 1;
          if ((hx * fx + hy * fy + hz * fz) / hl >= COS) { sx += hx; sy += hy; sz += hz; }
        }
        var sl = Math.hypot(sx, sy, sz) || 1;
        N[g * 9 + c2 * 3] = sx / sl; N[g * 9 + c2 * 3 + 1] = sy / sl; N[g * 9 + c2 * 3 + 2] = sz / sl;
      }
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.computeBoundingBox();
    return geo;
  }

  function build(THREE) {
    var stage = $('hw-stage'), canvas = $('hw-canvas');
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (e) { var err = new Error('no WebGL'); err.glFailed = true; throw err; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e14);
    var camera = new THREE.PerspectiveCamera(32, 1.6, 1, 6000);
    scene.add(new THREE.HemisphereLight(0xcfdcff, 0x2a2118, 1.25));
    var key = new THREE.DirectionalLight(0xfff1dc, 2.5); key.position.set(250, 400, 300); scene.add(key);
    var fill = new THREE.DirectionalLight(0x9db8ff, 1.2); fill.position.set(-300, 120, -200); scene.add(fill);
    var floor = new THREE.GridHelper(900, 30, 0x232936, 0x171b24); scene.add(floor);
    var model = new THREE.Group();
    model.rotation.x = -Math.PI / 2;                    // the case is drawn with z up
    scene.add(model);

    var MAT = {
      tray: new THREE.MeshStandardMaterial({ color: 0x7a8396, roughness: 0.55, metalness: 0.05 }),
      lid: new THREE.MeshStandardMaterial({ color: 0xffd60a, roughness: 0.5, metalness: 0.0 }),
      button: new THREE.MeshStandardMaterial({ color: 0xff4a1c, roughness: 0.5 }),
      tier: new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.4, transparent: true, opacity: 0.88 }),
      cap: new THREE.MeshStandardMaterial({ color: 0x7a8396, roughness: 0.55 }),
      pcb: new THREE.MeshStandardMaterial({ color: 0x0c6a42, roughness: 0.6 }),
      env: new THREE.MeshStandardMaterial({ color: 0x3ea6ff, roughness: 0.5, transparent: true, opacity: 0.6 })
    };
    var cache = {};
    function geometry(url) {
      if (!cache[url]) cache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.arrayBuffer(); }).then(function (b) { return parseStl(THREE, b); });
      return cache[url];
    }

    var items = [];                                     // {obj, kind, home:[x,y,z], lift(view)->dz, show(view)}
    var cur = { view: 'closed', k: 1 };                  // k: 0..1 progress of the move to the current view
    var anim = null;
    var orbit = { yaw: 0.75, pitch: 0.5, dist: 300, auto: !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) };
    var center = new THREE.Vector3(), fitDist = 300, towerTop = 0;
    var dirty = true, running = false;

    function clear() {
      items.forEach(function (it) { model.remove(it.obj); if (it.own) it.obj.geometry.dispose(); });
      items = [];
    }

    function offsets(view, it) {
      var dz = 0;
      if (view === 'exploded') {
        var lift = towerTop ? 45 : 70;
        if (it.kind === 'lid' || it.kind === 'button') dz = lift;
        if (it.kind === 'tier') dz = lift + 18 * (it.index + 1);
        if (it.kind === 'cap') dz = lift + 18 * 5;
      }
      return dz;
    }
    function visible(view, it) {
      if (it.kind === 'pcb' || it.kind === 'env') return view !== 'closed';
      if (view === 'open' && (it.kind === 'lid' || it.kind === 'button')) return false;
      return true;
    }
    function place(progress) {
      items.forEach(function (it) {
        var a = it.dz0, b = offsets(cur.view, it);
        var dz = a + (b - a) * progress;
        it.obj.position.set(it.home[0], it.home[1], it.home[2] + dz);
        it.obj.visible = visible(cur.view, it);
        if (progress >= 1) it.dz0 = b;
      });
    }
    function extent(view) {
      var maxOff = view === 'exploded' ? (towerTop ? 45 + 18 * 5 : 70) : 0;
      return maxOff;
    }

    function show(info, dir, view) {
      clear();
      anim = null;
      var loads = info.parts.map(function (p) {
        return geometry(dir + p.file).then(function (geo) {
          var mesh = new THREE.Mesh(geo, MAT[p.name] || MAT.tray);
          mesh.rotation.x = (p.rotx || 0) * Math.PI / 180;
          var idx = p.name === 'tier' ? info.parts.filter(function (q) { return q.name === 'tier'; }).indexOf(p) : 0;
          return { obj: mesh, kind: p.name, home: p.pos.slice(), dz0: 0, index: idx };
        });
      });
      return Promise.all(loads).then(function (list) {
        list.forEach(function (it) { items.push(it); model.add(it.obj); });
        // the board and its tall parts, drawn as simple boxes
        var b = info.board;
        var pcb = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.d, b.z[1] - b.z[0]), MAT.pcb);
        items.push({ obj: pcb, kind: 'pcb', home: [0, 0, (b.z[0] + b.z[1]) / 2], dz0: 0, index: 0, own: true });
        model.add(pcb);
        info.envelopes.forEach(function (e) {
          var m = new THREE.Mesh(new THREE.BoxGeometry(e[2] - e[0], e[3] - e[1], e[5] - e[4]), MAT.env);
          items.push({ obj: m, kind: 'env', home: [(e[0] + e[2]) / 2, (e[1] + e[3]) / 2, (e[4] + e[5]) / 2], dz0: 0, index: 0, own: true });
          model.add(m);
        });
        towerTop = 0;
        info.parts.forEach(function (p) { if (p.name === 'tier' || p.name === 'cap') towerTop = Math.max(towerTop, p.pos[2] + p.size[2]); });
        // frame the closed case, whatever view is asked for
        cur.view = 'closed';
        items.forEach(function (it) { it.dz0 = 0; });
        place(1);
        scene.updateMatrixWorld(true);
        var box = new THREE.Box3();
        items.forEach(function (it) { if (it.obj.visible) box.expandByObject(it.obj); });
        var size = box.getSize(new THREE.Vector3());
        box.getCenter(center);
        floor.position.y = box.min.y - 0.5;
        fitDist = Math.max(size.x, size.y, size.z) * 2.1 + 60;
        cur.view = view;
        items.forEach(function (it) { it.dz0 = offsets(view, it); });
        place(1);
        refit();
        dirty = true; wake();
        return true;
      });
    }

    function refit() { orbit.dist = fitDist + extent(cur.view) * 1.1; }

    function setView(view) {
      if (view === cur.view) return;
      var from = cur.view;
      items.forEach(function (it) { it.dz0 = it.obj.position.z - it.home[2]; });      // start from where each part is now
      cur.view = view;
      anim = { t0: performance.now(), dur: 520, dist0: orbit.dist, dist1: fitDist + extent(view) * 1.1 };
      items.forEach(function (it) { it.obj.visible = visible(from, it) || visible(view, it); });
      dirty = true; wake();
    }

    function resize() {
      var w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dirty = true;
    }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);
    resize();

    // ---- turning with the pointer, wheel, pinch and keys
    var ptrs = {}, last = 0;
    function stopAuto() { orbit.auto = false; }
    canvas.addEventListener('pointerdown', function (ev) {
      canvas.setPointerCapture(ev.pointerId);
      ptrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
      stopAuto();
    });
    canvas.addEventListener('pointermove', function (ev) {
      var p = ptrs[ev.pointerId];
      if (!p) return;
      var ids = Object.keys(ptrs);
      if (ids.length === 2) {
        var o = ptrs[ids[0] === String(ev.pointerId) ? ids[1] : ids[0]];
        var d0 = Math.hypot(p.x - o.x, p.y - o.y);
        p.x = ev.clientX; p.y = ev.clientY;
        var d1 = Math.hypot(p.x - o.x, p.y - o.y);
        if (d0 > 0 && d1 > 0) { orbit.dist = Math.min(Math.max(orbit.dist * d0 / d1, 40), 2400); dirty = true; }
        return;
      }
      orbit.yaw -= (ev.clientX - p.x) * 0.008;
      orbit.pitch = Math.min(Math.max(orbit.pitch + (ev.clientY - p.y) * 0.008, -0.2), 1.5);
      p.x = ev.clientX; p.y = ev.clientY;
      dirty = true;
    });
    function up(ev) { delete ptrs[ev.pointerId]; }
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', function (ev) {
      ev.preventDefault(); stopAuto();
      orbit.dist = Math.min(Math.max(orbit.dist * Math.exp(ev.deltaY * 0.0012), 40), 2400);
      dirty = true;
    }, { passive: false });
    canvas.addEventListener('keydown', function (ev) {
      var k = ev.key, hit = true;
      if (k === 'ArrowLeft') orbit.yaw += 0.12;
      else if (k === 'ArrowRight') orbit.yaw -= 0.12;
      else if (k === 'ArrowUp') orbit.pitch = Math.min(orbit.pitch + 0.1, 1.5);
      else if (k === 'ArrowDown') orbit.pitch = Math.max(orbit.pitch - 0.1, -0.2);
      else if (k === '+' || k === '=') orbit.dist = Math.max(orbit.dist * 0.88, 40);
      else if (k === '-') orbit.dist = Math.min(orbit.dist * 1.14, 2400);
      else hit = false;
      if (hit) { ev.preventDefault(); stopAuto(); dirty = true; }
    });

    // ---- drawing: only while something moves, and only while the page is open
    function frame(now) {
      running = false;
      if (page.hidden) return;
      var dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      if (anim) {
        var p = Math.min((now - anim.t0) / anim.dur, 1), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        orbit.dist = anim.dist0 + (anim.dist1 - anim.dist0) * e;
        place(e);
        if (p >= 1) { anim = null; place(1); }
        dirty = true;
      }
      if (orbit.auto) { orbit.yaw += dt * 0.28; dirty = true; }
      if (dirty) {
        dirty = false;
        var cp = Math.cos(orbit.pitch);
        camera.position.set(center.x + orbit.dist * cp * Math.sin(orbit.yaw), center.y + orbit.dist * Math.sin(orbit.pitch), center.z + orbit.dist * cp * Math.cos(orbit.yaw));
        camera.lookAt(center);
        renderer.render(scene, camera);
      }
      if (anim || orbit.auto || dirty) wake();
      else last = 0;
    }
    function wake() { if (!running) { running = true; requestAnimationFrame(frame); } }

    return { show: show, setView: setView, wake: function () { dirty = true; wake(); }, canvas: canvas };
  }

  // ======================================================================= wiring
  function setVariant(v) {
    S.variant = v;
    renderVariant(); renderBoards(); renderOrder(); renderDocs(); renderDevices();
    if (S.data) selectDevice(S.device || DEVICES[0]);
  }

  // #hardware-cases opens the page at the cases; the boards above them are drawn first, so ask again when they are there
  function scrollToCases() {
    if ((location.hash || '') !== '#hardware-cases') return;
    var el = $('hw-cases-sec');
    if (el) el.scrollIntoView();
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    fetch(BASE + 'hardware.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      S.data = d;
      renderBoards(); renderOrder(); renderDocs(); renderDevices();
      selectDevice(S.device || DEVICES[0]);
      scrollToCases();
    }).catch(function () { S.failed = true; renderBoards(); $('hw-loading').hidden = true; });
  }

  page.addEventListener('click', function (ev) {
    var vb = ev.target.closest && ev.target.closest('[data-hw-variant]');
    if (vb) { setVariant(vb.getAttribute('data-hw-variant')); return; }
    var db = ev.target.closest && ev.target.closest('#hw-devices button');
    if (db) { selectDevice(db.getAttribute('data-device')); return; }
    var cv = ev.target.closest && ev.target.closest('#hw-views button');
    if (cv) {
      S.caseView = cv.getAttribute('data-view');
      renderViews();
      viewer().then(function (v) { v.setView(S.caseView); }).catch(function () {});
      return;
    }
    onBoardClick(ev);
  });

  function onRoute() {
    var h = (location.hash || '').slice(1);
    if (h === 'hardware' || h === 'hardware-cases') {
      start();
      // wake a viewer that went to sleep while the page was hidden
      if (S.info) viewer().then(function (v) { v.wake(); }).catch(function () {});
      if (h === 'hardware-cases') setTimeout(scrollToCases, 0);
    }
  }
  window.addEventListener('hashchange', onRoute);
  onRoute();

  App.onLang(function () {
    renderVariant(); renderBoards(); renderOrder(); renderDocs(); renderDevices(); renderSide(); renderViews();
  });
  renderViews();
})();
