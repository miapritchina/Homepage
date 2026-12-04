// The 3D side: mannequin, placed pieces, seams as thread, draping, and the
// touch interactions that happen on the body.

import * as THREE from '../vendor/three.bundle.min.js';
import { OrbitControls } from '../vendor/three.bundle.min.js';
import { buildBody } from './body.js';
import { assemble, Cloth, FABRICS, placer } from './cloth.js';
import { bounds, meshPiece } from './pattern.js';

export function createView3D(app, { canvas, markers: markerBox }) {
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
  const ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xb23a2b, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }));
  ghost.visible = false; ghost.frustumCulled = false; scene.add(ghost);

  let body = null, bodyKey = '', garmentKey = '', asm = null, cloth = null, running = false, dirty = true;
  let parts = [];              // { id, mesh, start, n }
  const meshCache = new Map();
  const markerEls = new Map();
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
    } else if (!running && p.part.id === app.sel.piece) {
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
    const h = body.L.stature, old = controls.target.y / 0.53;
    // keep the viewing angle, and step back or forward as the body gets taller or shorter
    if (first) camera.position.set(60, h * 0.62, h * 2.25);
    else camera.position.sub(controls.target).multiplyScalar(h / old).add(v3.set(0, h * 0.53, 0));
    controls.target.set(0, h * 0.53, 0);
    controls.update(); dirty = true;
  }

  function rebuildMarkers() {
    markerBox.textContent = ''; markerEls.clear();
    for (const s of body.snaps) {
      const el = document.createElement('button');
      el.className = 'marker'; el.dataset.snap = s.id;
      el.innerHTML = `<i></i><span>${s.label}</span>`;
      el.setAttribute('aria-label', `Place on ${s.label}`);
      el.addEventListener('click', () => app.previewAt(s.id));
      markerBox.appendChild(el); markerEls.set(s.id, el);
    }
  }

  function buildParts() {
    for (const p of parts) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
    clothGroup.clear();
    parts = asm.parts.map(part => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(part.n * 3), 3));
      geo.setIndex(new THREE.BufferAttribute(part.tris, 1));
      const mat = new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.9, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
      clothGroup.add(mesh);
      return { id: part.id, mesh, start: part.start, n: part.n };
    });
    const pairs = asm.seams.reduce((n, s) => n + s.pairs.length / 2, 0);
    threads.geometry.dispose();
    threads.geometry = new THREE.BufferGeometry();
    threads.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pairs * 6), 3));
    const col = new Float32Array(pairs * 6), c = new THREE.Color();
    let o = 0;
    for (const s of asm.seams) { c.set(s.color); for (let k = 0; k < s.pairs.length; k += 2) { col.set([c.r, c.g, c.b, c.r, c.g, c.b], o); o += 6; } }
    threads.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  function pushPositions() {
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

  function updateGhost() {
    const pv = app.preview, piece = pv && app.piece(pv.piece);
    ghost.visible = !!piece;
    if (!piece) return;
    const m = meshPiece(piece, 3.2), map = placer(piece, body, pv.placement), pos = new Float32Array(m.xy.length / 2 * 3), tmp = [0, 0, 0];
    for (let i = 0; i < m.xy.length / 2; i++) { map(m.xy[i * 2], m.xy[i * 2 + 1], tmp); pos.set(tmp, i * 3); }
    ghost.geometry.dispose();
    ghost.geometry = new THREE.BufferGeometry();
    ghost.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    ghost.geometry.setIndex(new THREE.BufferAttribute(m.tris, 1));
  }

  /** Bring the scene in line with the document. Cheap when nothing relevant changed. */
  function sync() {
    const g = app.doc.garment, bk = JSON.stringify([app.doc.mannequin.m, app.doc.pose]);
    let rebuilt = false;
    if (bk !== bodyKey) {
      const first = !body;
      body = buildBody(app.doc.mannequin.m, app.doc.pose); bodyKey = bk; app.body = body;
      floor.position.y = body.floorY - 0.05;
      seatMesh.visible = !!body.seat;
      if (body.seat) { seatMesh.scale.set(body.seat.r, 1.6, body.seat.r); seatMesh.position.set(body.seat.cx, body.seat.y - 0.8, body.seat.cz); }
      bodyMesh.geometry.dispose(); bodyMesh.geometry = body.geometry();
      rebuildMarkers(); frame(first); rebuilt = true;
    }
    const gk = JSON.stringify([g.pieces.filter(p => p.placement).map(p => [p.id, p.pts, p.cuts, p.cords, p.placement, p.color]), g.seams.map(s => [s.id, s.a, s.b, s.ax, s.bx, s.rev, s.color, s.g])]);
    if (rebuilt || gk !== garmentKey) {
      garmentKey = gk;
      running = false; cloth = null;
      asm = assemble(g, body, app.meshSize, meshCache);
      buildParts(); pushPositions();
    }
    for (const p of parts) { p.mesh.material.emissive.set(p.id === app.sel.piece ? 0x2c0f0a : 0x000000); }
    const showMarkers = !!app.sel.piece && !running;
    markerBox.hidden = !showMarkers;
    const cur = app.preview ? app.preview.placement.snap : app.piece(app.sel.piece)?.placement?.snap;
    for (const [id, el] of markerEls) el.classList.toggle('on', id === cur);
    updateGhost();
    dirty = true;
  }

  function placeMarkers() {
    if (markerBox.hidden) return;
    const r = canvas.getBoundingClientRect();
    const cx = (v3.set(0, body.L.yWaist, 0).project(camera).x + 1) / 2 * r.width;
    for (const s of body.snaps) {
      const el = markerEls.get(s.id);
      v3.set(s.pos[0], s.pos[1], s.pos[2]);
      const dx = camera.position.x - v3.x, dy = camera.position.y - v3.y, dz = camera.position.z - v3.z;
      const facing = (dx * s.normal[0] + dy * s.normal[1] + dz * s.normal[2]) / Math.hypot(dx, dy, dz) > -0.3;
      v3.project(camera);
      const sx = (v3.x + 1) / 2 * r.width;
      el.style.transform = `translate(${sx.toFixed(1)}px, ${((1 - v3.y) / 2 * r.height).toFixed(1)}px)`;
      el.classList.toggle('behind', !facing);
      el.classList.toggle('left', sx < cx - 4);
    }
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
      try { ok = cloth.step(dt); } catch (err) { running = false; cloth = null; app.onSimError(err); return; }
      if (!ok) { running = false; app.onSimState('The drape became unstable and was reset. Try moving the pieces closer to the body.'); }
      pushPositions();
      // If the device cannot keep up, trade some accuracy for smoothness.
      slow = performance.now() - t0 > 24 ? slow + 1 : 0;
      if (slow > 20 && cloth.substeps > 5) { cloth.substeps -= 2; slow = 0; }
    }
    controls.update();
    if (dirty) { dirty = false; renderer.render(scene, camera); placeMarkers(); }
  }
  requestAnimationFrame(tick);

  return {
    sync, setView, resize,
    get running() { return running; },
    get hasCloth() { return !!asm && asm.count > 0; },
    get draped() { return !!cloth; },
    play() { if (!asm || !asm.count) return false; if (!cloth) cloth = new Cloth(asm, body, app.doc.garment.fabric); running = true; sync(); return true; },
    pause() { running = false; cloth?.release(); sync(); },
    reset() { running = false; cloth = null; if (asm) pushPositions(); sync(); },
    setFabric(k) { if (cloth) cloth.fabric = FABRICS[k] || FABRICS.medium; },
    seamGap: () => cloth ? cloth.seamGap() : null,
    debug: () => ({ camera, scene, body, asm, cloth }),
  };
}
