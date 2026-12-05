// The 3D side: mannequin, placed pieces, seams as thread, draping, and the
// touch interactions that happen on the body.

import * as THREE from '../vendor/three.bundle.min.js';
import { OrbitControls } from '../vendor/three.bundle.min.js';
import { PRINTS, printOf, drawPrint } from './prints.js';
import { buildBody, POSES } from './body.js';
import { assemble, Cloth, FABRICS, fabricKey, placer } from './cloth.js';
import { bounds } from './pattern.js';

export function createView3D(app, { canvas }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!window.TOILE_TEST });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 5, 2000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8170, 1.5));
  const key = new THREE.DirectionalLight(0xfff4e2, 1.9); key.position.set(-80, 220, 180); scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 0.8); rim.position.set(120, 120, -200); scene.add(rim);

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd9d0bd, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const bodyMesh = new THREE.Mesh(new THREE.BufferGeometry(), bodyMat);
  scene.add(bodyMesh);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(46, 64), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.07 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.05; scene.add(floor);
  const seatMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48), new THREE.MeshBasicMaterial({ color: 0x1f7a8c, transparent: true, opacity: 0.16, depthWrite: false }));
  seatMesh.visible = false; scene.add(seatMesh);
  const clothGroup = new THREE.Group(); scene.add(clothGroup);
  const threads = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }));
  threads.frustumCulled = false; scene.add(threads);

  let body = null, bodyKey = '', garmentKey = '', asm = null, cloth = null, running = false, dirty = true;
  let parts = [];              // { id, mesh, start, n }
  const meshCache = new Map();
  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), v3 = new THREE.Vector3();

  // ----- pointer handling (registered before OrbitControls so it can claim a gesture first) -----
  let drag = null, down = null;
  const pointerNdc = e => { const r = canvas.getBoundingClientRect(); return v2.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
  const pick = e => {
    ray.setFromCamera(pointerNdc(e), camera);
    const hits = ray.intersectObjects(parts.map(p => p.mesh), false);
    const bodyHit = ray.intersectObject(bodyMesh, false)[0];
    if (!hits.length || (bodyHit && bodyHit.distance < hits[0].distance - 0.5)) return null;
    return { hit: hits[0], part: parts.find(p => p.mesh === hits[0].object) };
  };
  canvas.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary) { if (drag) endDrag(); return; }
    down = { x: e.clientX, y: e.clientY, moved: false };
    const p = pick(e);
    if (!p) return;
    if (running && cloth) {
      // Tug the fabric: hold the nearest cloth point and move it in the screen plane.
      const f = p.hit.face, pa = p.part.mesh.geometry.attributes.position;
      let best = f.a, bd = Infinity;
      for (const i of [f.a, f.b, f.c]) { const d = v3.fromBufferAttribute(pa, i).distanceToSquared(p.hit.point); if (d < bd) { bd = d; best = i; } }
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), p.hit.point);
      drag = { kind: 'tug', index: p.part.start + best, plane };
      cloth.grab(drag.index, p.hit.point.x, p.hit.point.y, p.hit.point.z);
    } else if (!running && p.part.id === app.sel.piece && app.piece(p.part.id)?.placement) {
      const piece = app.piece(p.part.id);
      drag = { kind: 'nudge', piece, x: e.clientX, y: e.clientY, du: piece.placement.du || 0, dv: piece.placement.dv || 0, basis: screenBasis(piece) };
    } else return;
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) down.moved = true;
    if (!drag) return;
    if (drag.kind === 'tug') {
      ray.setFromCamera(pointerNdc(e), camera);
      if (ray.ray.intersectPlane(drag.plane, v3)) cloth.grab(drag.index, v3.x, Math.max(body.floorY + 1, v3.y), v3.z);
    } else {
      // Solve the 2x2 system that turns a finger movement into movement along the body surface.
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, [ux, uy, vx, vy] = drag.basis, det = ux * vy - uy * vx;
      if (Math.abs(det) < 1e-4) return;
      drag.piece.placement.du = Math.round((drag.du + (dx * vy - dy * vx) / det) * 10) / 10;
      drag.piece.placement.dv = Math.round((drag.dv + (ux * dy - uy * dx) / det) * 10) / 10;
      drag.changed = true;
      app.touch();
    }
  });
  const endDrag = () => {
    if (!drag) return;
    if (drag.kind === 'tug') cloth?.release();
    else if (drag.changed) app.commit();
    drag = null; controls.enabled = true;
  };
  canvas.addEventListener('pointerup', e => {
    const wasDrag = drag; endDrag();
    if (down && !down.moved && e.isPrimary && !(wasDrag && wasDrag.changed)) {
      const p = pick(e);
      app.select(p ? p.part.id : null);
    }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { endDrag(); down = null; });

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.minDistance = 60; controls.maxDistance = 900; controls.maxPolarAngle = Math.PI * 0.62;
  controls.addEventListener('change', () => { dirty = true; });

  /** Screen-space direction (px per cm) of the piece's own u and v axes where it sits on the body. */
  function screenBasis(piece) {
    const b = bounds(piece), r = canvas.getBoundingClientRect(), out = [];
    const at = (du, dv) => {
      const p = placer(piece, body, { ...piece.placement, du: (piece.placement.du || 0) + du, dv: (piece.placement.dv || 0) + dv })(b.cx, b.cy, [0, 0, 0]);
      v3.set(p[0], p[1], p[2]).project(camera);
      return [(v3.x + 1) / 2 * r.width, (1 - v3.y) / 2 * r.height];
    };
    const o = at(0, 0), u = at(2, 0), v = at(0, 2);
    out.push((u[0] - o[0]) / 2, (u[1] - o[1]) / 2, (v[0] - o[0]) / 2, (v[1] - o[1]) / 2);
    return out;
  }

  function setView(name) {
    const t = controls.target, d = camera.position.distanceTo(t) || 330;
    const dir = { front: [0, 0.12, 1], back: [0, 0.12, -1], side: [1, 0.12, 0] }[name] || [0, 0.12, 1];
    camera.position.set(t.x + dir[0] * d, t.y + dir[1] * d, t.z + dir[2] * d);
    controls.update(); dirty = true;
  }

  function frame(first) {
    const h = body.L.stature, old = (controls.target.y - lift) / 0.53;
    // keep the viewing angle, and step back or forward as the body gets taller or shorter
    if (first) camera.position.set(60, h * 0.62 + lift, h * 2.25);
    else camera.position.sub(controls.target).multiplyScalar(h / old).add(v3.set(0, h * 0.53 + lift, 0));
    controls.target.set(0, h * 0.53 + lift, 0);
    controls.update(); dirty = true;
  }

  // how the chosen fabric looks: matt or shiny, solid or sheer
  let lookKey = '';
  function look(mat) {
    const f = FABRICS[fabricKey(app.doc.garment.fabric)];
    mat.roughness = f.rough ?? 0.9; mat.transparent = (f.opacity ?? 1) < 1; mat.opacity = f.opacity ?? 1; mat.depthWrite = !mat.transparent; mat.needsUpdate = true;
  }
  function printMap(kind, colour) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    drawPrint(c.getContext('2d'), 64, kind, colour);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  function buildParts() {
    for (const p of parts) { p.mesh.geometry.dispose(); p.mesh.material.map?.dispose(); p.mesh.material.dispose(); }
    clothGroup.clear();
    parts = asm.parts.map(part => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(part.n * 3), 3));
      geo.setIndex(new THREE.BufferAttribute(part.tris, 1));
      const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }); look(mat);
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
      clothGroup.add(mesh);
      return { id: part.id, mesh, start: part.start, n: part.n, xy: part.mesh.xy };
    });
    const pairs = asm.seams.reduce((n, s) => n + s.pairs.length / 2, 0);
    threads.geometry.dispose();
    threads.geometry = new THREE.BufferGeometry();
    threads.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pairs * 6), 3));
    const col = new Float32Array(pairs * 6), c = new THREE.Color();
    let o = 0;
    for (const s of asm.seams) { c.set(s.color); for (let k = 0; k < s.pairs.length; k += 2) { col.set([c.r, c.g, c.b, c.r, c.g, c.b], o); o += 6; } }
    threads.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    styleKey = '';
  }
  /** Colour and print of each piece: changing them leaves the drape as it is. */
  let styleKey = '';
  function restyle() {
    const k = JSON.stringify(app.doc.garment.pieces.map(q => [q.id, q.color, q.print]));
    if (k === styleKey) return;
    styleKey = k;
    for (const p of parts) {
      const piece = app.piece(p.id); if (!piece) continue;
      const m = p.mesh.material, pr = printOf(piece);
      p.color = piece.color; p.print = pr;
      m.map?.dispose(); m.map = pr ? printMap(pr, piece.color) : null;
      // a print is laid on the flat pattern: each point of the cloth keeps the place in the repeat it was cut at
      if (pr) p.mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(p.xy, v => v / PRINTS[pr].size), 2));
      if (!m.vertexColors) m.color.set(pr ? 0xffffff : p.color);
      m.needsUpdate = true;
    }
    if (tight) paintTight();
  }

  // Where the cloth is pulled longer than it was cut, it is too tight there: shade it from its own colour to red.
  let tight = false, tightAge = 0;
  function paintTight() {
    if (!asm) return;
    const src = cloth ? cloth.pos : asm.pos, st = asm.stretch, strain = new Float32Array(asm.count);
    if (tight && cloth) for (let k = 0; k < st.length; k += 3) {
      const i = st[k], j = st[k + 1], a = i * 3, b = j * 3, e = Math.hypot(src[a] - src[b], src[a + 1] - src[b + 1], src[a + 2] - src[b + 2]) / st[k + 2] - 1;
      if (e > strain[i]) strain[i] = e; if (e > strain[j]) strain[j] = e;
    }
    const f = FABRICS[fabricKey(app.doc.garment.fabric)], lo = (f.limit ?? 0.12) + 0.015, hi = lo + 0.1, base = new THREE.Color(), hot = new THREE.Color(0xd0281c);
    for (const p of parts) {
      const m = p.mesh.material, g = p.mesh.geometry;
      if (!tight) { if (m.vertexColors) { m.vertexColors = false; m.color.set(p.print ? 0xffffff : p.color); m.needsUpdate = true; } continue; }
      if (!m.vertexColors) { m.vertexColors = true; m.color.set(0xffffff); m.needsUpdate = true; }
      let col = g.attributes.color; if (!col) { col = new THREE.BufferAttribute(new Float32Array(p.n * 3), 3); g.setAttribute('color', col); }
      base.set(p.color).lerp(new THREE.Color(0xe9e4d8), 0.55);
      for (let i = 0; i < p.n; i++) { const t = Math.max(0, Math.min(1, (strain[p.start + i] - lo) / (hi - lo))); col.array[i * 3] = base.r + (hot.r - base.r) * t; col.array[i * 3 + 1] = base.g + (hot.g - base.g) * t; col.array[i * 3 + 2] = base.b + (hot.b - base.b) * t; }
      col.needsUpdate = true;
    }
    dirty = true;
  }

  function pushPositions() {
    if (tight && ++tightAge % 8 === 0) paintTight();
    const src = cloth ? cloth.pos : asm.pos;
    for (const p of parts) {
      const a = p.mesh.geometry.attributes.position;
      a.array.set(src.subarray(p.start * 3, (p.start + p.n) * 3)); a.needsUpdate = true;
      p.mesh.geometry.computeVertexNormals();
      if (!running) p.mesh.geometry.computeBoundingSphere();
    }
    const t = threads.geometry.attributes.position;
    let o = 0;
    for (const s of asm.seams) for (let k = 0; k < s.pairs.length; k++) { const i = s.pairs[k] * 3; t.array[o++] = src[i]; t.array[o++] = src[i + 1]; t.array[o++] = src[i + 2]; }
    t.needsUpdate = true;
    dirty = true;
  }

  // A garment is put on standing with the arms down, as it would be in life: the pieces are laid on that body, sewn
  // and left to settle, and only then does the body move to its pose and take the cloth with it. Changing the pose
  // of a draped garment moves the body on from where it is, cloth and all. Until it is draped the dressed mannequin
  // stands with the arms down; a bare one shows its pose at once.
  const DRESS = { arm: POSES.stand.arm, sit: 0 }, SETTLE = 3, ARM_SPEED = 36, SIT_TIME = 3.5;
  let shown = '', told = false, move = null, lift = 0, poseKey = '';
  const goal = () => { const p = POSES[app.doc.pose] || POSES.stand; return { arm: p.arm, sit: p.sit ? 1 : 0 }; };
  const stance = () => body.arm + '/' + body.sit;
  function showBody() {
    shown = stance(); bodyMesh.geometry.dispose(); bodyMesh.geometry = body.geometry();
    // the body keeps its height as it sits and the floor comes up under it: the camera rides with the floor, so it is the body that is seen to come down
    const d = body.floorY - lift; lift = body.floorY; camera.position.y += d; controls.target.y += d;
    floor.position.y = body.floorY - 0.05;
    seatMesh.visible = !!body.seat;
    if (body.seat) { seatMesh.scale.set(body.seat.r, 1.6, body.seat.r); seatMesh.position.set(body.seat.cx, body.seat.y - 0.8, body.seat.cz); }
    dirty = true;
  }
  function setStance(g) { body.setArm(g.arm); body.setArm(g.arm); body.setSit(g.sit); if (stance() !== shown) showBody(); }
  /** Ready to be dressed; a bare mannequin simply takes its pose. */
  function armsReady() { move = null; setStance(asm && asm.count ? DRESS : goal()); }
  function startCloth() {
    armsReady();
    cloth = new Cloth(asm, body, app.doc.garment.fabric);
    cloth.before = movePose;
    startMove(SETTLE);
    if (move && !told) { told = true; app.onSimState('The garment goes on standing, with the arms down. The body takes its pose once it is sewn.'); }
  }
  /** From where the body is now to the pose, starting at this time on the cloth's clock. */
  function startMove(at) {
    const to = goal(), from = { arm: body.arm, sit: body.sit };
    const span = Math.max(Math.abs(to.arm - from.arm) / ARM_SPEED, Math.abs(to.sit - from.sit) * SIT_TIME);
    move = span > 0 ? { from, to, at, span } : null;
  }
  function movePose(time) {
    if (!move) return body.setArm(body.arm);
    const t = Math.max(0, Math.min(1, (time - move.at) / move.span)), k = t * t * (3 - 2 * t);
    body.setArm(move.from.arm + (move.to.arm - move.from.arm) * k);
    body.setSit(move.from.sit + (move.to.sit - move.from.sit) * k);
  }

  /** Bring the scene in line with the document. Cheap when nothing relevant changed. */
  function sync() {
    const g = app.doc.garment, bk = JSON.stringify(app.doc.mannequin.m);
    let rebuilt = false;
    if (bk !== bodyKey) {
      const first = !body;
      body = buildBody(app.doc.mannequin.m); bodyKey = bk; app.body = body;
      showBody();
      frame(first); rebuilt = true;
    }
    const gk = JSON.stringify([g.pieces.filter(p => p.placement).map(p => [p.id, p.pts, p.cuts, p.cords, p.placement]), g.seams.map(s => [s.id, s.a, s.b, s.ax, s.bx, s.rev, s.color, s.g])]);
    if (rebuilt || gk !== garmentKey) {
      garmentKey = gk;
      running = false; cloth = null;
      asm = assemble(g, body, app.meshSize, meshCache); armsReady();
      buildParts(); pushPositions();
    }
    restyle();
    if (poseKey !== app.doc.pose) {
      poseKey = app.doc.pose;
      if (cloth) { startMove(cloth.time); running = true; } else armsReady();
    }
    if (lookKey !== g.fabric) { lookKey = g.fabric; for (const p of parts) look(p.mesh.material); }
    for (const p of parts) { p.mesh.material.emissive.set(p.id === app.sel.piece ? 0x2c0f0a : 0x000000); }
    dirty = true;
  }

  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); dirty = true;
  }
  new ResizeObserver(resize).observe(canvas.parentElement);

  let last = performance.now(), slow = 0;
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (running && cloth) {
      const t0 = performance.now();
      let ok = false;
      try { ok = cloth.step(dt); if (stance() !== shown) showBody(); } catch (err) { running = false; cloth = null; app.onSimError(err); return; }
      if (!ok) { running = false; armsReady(); startMove(SETTLE); app.onSimState('The drape became unstable and was reset. Try moving the pieces closer to the body.'); }
      pushPositions();
      // If the device cannot keep up, trade some accuracy for smoothness.
      slow = performance.now() - t0 > 24 ? slow + 1 : 0;
      if (slow > 20 && cloth.substeps > 5) { cloth.substeps -= 2; slow = 0; }
    }
    controls.update();
    if (dirty) { dirty = false; renderer.render(scene, camera); }
  }
  requestAnimationFrame(tick);

  return {
    sync, setView, resize,
    get running() { return running; },
    get hasCloth() { return !!asm && asm.count > 0; },
    get draped() { return !!cloth; },
    play() { if (!asm || !asm.count) return false; if (!cloth) startCloth(); running = true; sync(); return true; },
    pause() { running = false; cloth?.release(); sync(); },
    reset() { running = false; cloth = null; armsReady(); if (asm) pushPositions(); sync(); },
    setFabric(k) { if (cloth) cloth.fabric = FABRICS[fabricKey(k)]; for (const p of parts) look(p.mesh.material); if (tight) paintTight(); dirty = true; },
    get tight() { return tight; },
    setTight(on) { tight = !!on; paintTight(); },
    seamGap: () => cloth ? cloth.seamGap() : null,
    debug: () => ({ camera, controls, scene, body, dress: body, asm, cloth }),
  };
}
