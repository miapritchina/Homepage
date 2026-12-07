// Turning placed pattern pieces into cloth, and draping it.
//
// The solver is position-based dynamics with small substeps (XPBD): distance
// constraints along every triangle edge resist stretch, constraints across
// each pair of neighbouring triangles resist bending, and seams are
// zero-length constraints between matching points of two sewn edges.

import { bounds, edges, meshPiece, seamSides } from './pattern.js';

// bend: how easily the cloth folds (larger is softer); bendIters: extra passes that make it hold its shape;
// stretch: give along the cloth; limit: the most it may lengthen; drag: how much the air slows it;
// thick: how far it sits off the body, in cm; rough and opacity are for its look.
export const FABRICS = {
  chiffon: { label: 'Chiffon', hint: 'sheer and floaty', bend: 6e-4, stretch: 0, limit: 0.02, drag: 3.2, friction: 0.3, thick: 0.3, rough: 0.8, opacity: 0.72 },
  satin: { label: 'Satin', hint: 'fluid and slippery', bend: 1.5e-4, stretch: 0, limit: 0.02, drag: 1.3, friction: 0.12, thick: 0.4, rough: 0.32 },
  jersey: { label: 'Jersey', hint: 'a knit: soft, stretches', bend: 4e-4, stretch: 5e-6, limit: 0.12, drag: 1.6, friction: 0.55, thick: 0.45, rough: 0.95 },
  cotton: { label: 'Cotton', hint: 'lawn, poplin, linen', bend: 2e-5, stretch: 0, limit: 0.015, drag: 1.5, friction: 0.5, thick: 0.45, rough: 0.9 },
  taffeta: { label: 'Taffeta', hint: 'light but crisp', bend: 2e-6, bendIters: 2, stretch: 0, limit: 0.01, drag: 1.8, friction: 0.35, thick: 0.4, rough: 0.5 },
  denim: { label: 'Denim', hint: 'heavy and stiff', bend: 0, bendIters: 3, stretch: 0, limit: 0.01, drag: 0.8, friction: 0.65, thick: 0.6, rough: 1 },
};
const OLD_FABRICS = { light: 'chiffon', medium: 'cotton', heavy: 'denim' };
/** The key of a fabric that exists, for a key that may be an old one or unknown. */
export const fabricKey = k => (FABRICS[k] ? k : OLD_FABRICS[k] || 'cotton');

/** How a piece's flat points land on the body for its current placement. */
export function placer(piece, body, placement = piece.placement) {
  const b = bounds(piece), rot = (placement.rot || 0) * Math.PI / 180, cs = Math.cos(rot), sn = Math.sin(rot);
  const local = (x, y) => { const u = x - b.cx, v = -(y - b.cy); return [u * cs - v * sn, u * sn + v * cs]; };
  let vTop = -Infinity, vMin = Infinity;
  for (const e of edges(piece)) for (const [x, y] of e.poly) { const v = local(x, y)[1]; vTop = Math.max(vTop, v); vMin = Math.min(vMin, v); }
  const dv = placement.dv || 0, du = placement.du || 0;
  const wrap = body.wrapper(placement.snap, vMin - vTop + dv, dv, placement.offset ?? 3, dv);
  const base = (x, y, out) => { const [u, v] = local(x, y); return wrap(u + du, v - vTop + dv, out); };
  // A piece with sleeves cut in one (placement.arm = [x, y, degrees]: the shoulder point on the right half of the piece
  // and the slope of the overarm line): what lies beyond the shoulder points is wrapped round the arms, not the torso.
  const arm = Array.isArray(placement.arm) && placement.arm.length === 3 && placement.arm.every(Number.isFinite) ? placement.arm : null;
  if (!arm || !body.snaps) return base;
  const [ax, ay, deg] = arm, ca = Math.cos(deg * Math.PI / 180), sa = Math.sin(deg * Math.PI / 180), R0 = placement.offset ?? 3;
  const face = body.snaps.find(s => s.id === placement.snap)?.normal || [0, 0, 1], tube = {};
  for (const sg of [1, -1]) {
    const p0 = base(sg * ax, ay, [0, 0, 0]), sn = body.snaps.find(s => s.id === (p0[0] > 0 ? 'arm-left' : 'arm-right'));
    if (sn) tube[sg] = { sn, turn: Math.sign(sn.right[0] * face[0] + sn.right[1] * face[1] + sn.right[2] * face[2]) || 1 };
  }
  return (x, y, out) => {
    const sg = x < 0 ? -1 : 1, dx = Math.abs(x) - ax, dy = y - ay, d = dx * ca + dy * sa, tb = tube[sg];
    if (dx <= 0 || d <= 0 || !tb) return base(x, y, out);
    const { sn, turn } = tb, R = sn.r + R0, phi = turn * (dy * ca - dx * sa) / R, c = Math.cos(phi) * R, s = Math.sin(phi) * R;
    for (let k = 0; k < 3; k++) out[k] = sn.top[k] - sn.up[k] * d + sn.out[k] * c + sn.right[k] * s;
    return out;
  };
}

/**
 * Mesh every placed piece and collect the constraints.
 * Seams only count when both of their pieces are on the body.
 */
export function assemble(garment, body, h = 2.2, cache = null) {
  // (a piece more than 6 m across is a slip or a damaged file, and would need more cloth points than a browser can hold)
  const placed = garment.pieces.filter(p => { if (!p.placement) return false; const b = bounds(p); return b.w <= 600 && b.h <= 600; });
  const byId = new Map(placed.map(p => [p.id, p]));
  const lens = new Map(placed.map(p => [p.id, Object.fromEntries(edges(p).map(e => [e.id, e.sew]))]));
  // A side of a seam may be several edges in a row; the ones whose piece is on the body take part.
  const live = garment.seams.map(sm => ({ sm, sides: seamSides(sm).map(sd => sd.filter(e => byId.has(e.p) && lens.get(e.p)[e.e] !== undefined)) })).filter(x => x.sides[0].length && x.sides[1].length);
  // Both sides of a seam get about the same number of segments, shared out along each side by length.
  const segs = new Map(placed.map(p => [p.id, {}]));
  for (const { sides } of live) {
    const L = sides.map(sd => sd.reduce((t, e) => t + lens.get(e.p)[e.e], 0)), most = Math.max(L[0], L[1]);
    sides.forEach((sd, k) => { for (const e of sd) { const sg = segs.get(e.p); sg[e.e] = Math.max(sg[e.e] || 0, 2, Math.round(lens.get(e.p)[e.e] / (L[k] || 1) * most / h)); } });
  }

  const parts = [], stretch = [], bend = [], ties = [], rows = [], folds = [];
  const held = [], nape = [];
  let count = 0;
  for (const piece of placed) {
    const key = JSON.stringify([piece.pts, piece.cuts, (piece.cords || []).map(c => [c.a, c.b]), segs.get(piece.id), h]);
    let mesh = cache?.get(piece.id);
    if (!mesh || mesh.key !== key) { mesh = meshPiece(piece, h, segs.get(piece.id)); mesh.key = key; cache?.set(piece.id, mesh); }
    parts.push({ id: piece.id, color: piece.color, print: piece.print, start: count, n: mesh.xy.length / 2, mesh });
    count += mesh.xy.length / 2;
  }
  const pos = new Float32Array(count * 3), tmp = [0, 0, 0];
  for (const part of parts) {
    const piece = byId.get(part.id), map = placer(piece, body), { xy, tris } = part.mesh, s = part.start;
    const from = part.mesh.folded || xy, layer = part.mesh.layer;
    for (let i = 0; i < part.n; i++) {
      map(from[i * 2], from[i * 2 + 1], tmp);
      // the layers of a pleat start a little apart, the fold standing out from the body
      if (layer && layer[i]) { const r = Math.hypot(tmp[0], tmp[2]) || 1, k = (layer[i] === 1 ? 0.9 : 0.45) / r; tmp[0] += tmp[0] * k; tmp[2] += tmp[2] * k; }
      pos.set(tmp, (s + i) * 3);
    }
    // Flat rest lengths come from the 2D pattern, not from the wrapped position.
    const d = (a, b) => Math.hypot(xy[a * 2] - xy[b * 2], xy[a * 2 + 1] - xy[b * 2 + 1]);
    const seen = new Map(), at = new Map();
    for (let t = 0; t < tris.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = tris[t + k], b = tris[t + (k + 1) % 3], c = tris[t + (k + 2) % 3];
        const key = a < b ? a * 65536 + b : b * 65536 + a, other = seen.get(key);
        if (other === undefined) { seen.set(key, c); at.set(key, stretch.length + 2); stretch.push(s + a, s + b, d(a, b)); }
        else bend.push(s + other, s + c, d(other, c));
      }
    }
    part.tris = tris;
    // Pull a row of vertices in: shorten the cloth between each neighbouring pair of them.
    part.pull = (ids, ratio) => {
      for (let k = 1; k < ids.length; k++) {
        const a = ids[k - 1], b = ids[k], i = at.get(a < b ? a * 65536 + b : b * 65536 + a);
        if (a === b) continue;
        if (i !== undefined) stretch[i] *= ratio; else stretch.push(s + a, s + b, d(a, b) * ratio);
      }
    };
    // A cord through the cloth: points two and three apart along the row may be no further apart than
    // the pulled-in length. The cloth between them is free to fold, which is what gathers are.
    part.cord = (ids, ratio) => {
      rows.push(ids.map(i => s + i));
      const run = [0];
      for (let k = 1; k < ids.length; k++) run.push(run[k - 1] + d(ids[k - 1], ids[k]));
      for (const gap of [2, 3]) for (let k = gap; k < ids.length; k++) if (ids[k] !== ids[k - gap]) ties.push(s + ids[k - gap], s + ids[k], (run[k] - run[k - gap]) * ratio);
    };
    for (const pl of part.mesh.pleats) folds.push({ id: `pleat-${piece.id}-${pl.edge}`, color: '#3a3a3a', pairs: pl.pairs.map(i => s + i), rev: false });
    part.fin = new Map(part.mesh.pleats.map(pl => [pl.edge, pl.s]));
    // An edge held at the body (elastic, a fastened waistband) may not drop below where it was put on.
    for (const e of edges(piece)) if (e.hold && part.mesh.rim[e.id]) for (const i of part.mesh.rim[e.id]) held.push(s + i);
    for (const e of edges(piece)) if (e.gather && !e.pleat && part.mesh.rim[e.id]) { part.pull(part.mesh.rim[e.id], e.gather); part.cord(part.mesh.rim[e.id], e.gather); }
    (piece.cords || []).forEach((c, k) => { if (c.pull > 0 && c.pull < 1 && part.mesh.cords[k]) part.cord(part.mesh.cords[k], c.pull); });
  }

  const seamPairs = [], seams = [];
  const gath = new Map(placed.map(p => [p.id, Object.fromEntries(edges(p).map(e => [e.id, e.gather || 1]))]));
  const partOf = new Map(parts.map(p => [p.id, p]));
  const dist = (i, j) => Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
  for (const f of folds) { seamPairs.push(...f.pairs); seams.push(f); }
  const flip = c => { c.ids.reverse(); c.loc.reverse(); const end = c.s[c.s.length - 1]; c.s = c.s.map(v => end - v).reverse(); };
  // A stretch of rim: its vertices, and how far along the finished edge each one is (pleats fold some of it away).
  const strip = e => {
    const part = partOf.get(e.p), r = part.mesh.rim[e.e]; if (!r) return null;
    const xy = part.mesh.xy; let L = 0;
    const gap = part.mesh.gaps[e.e];
    // the mouth of a dart is sewn shut, so it is no part of the edge's length
    const sAt = part.fin.get(e.e) || r.map((v, k) => (k && !(gap && gap.has(k)) ? L += Math.hypot(xy[v * 2] - xy[r[k - 1] * 2], xy[v * 2 + 1] - xy[r[k - 1] * 2 + 1]) : L));
    return { part, loc: r.slice(), ids: r.map(i => part.start + i), s: sAt.slice(), pleated: part.fin.has(e.e), g: gath.get(e.p)[e.e] || 1 };
  };
  // Join a row of edges into one line of vertices, each with its place (0 to 1) along the line, measured on the flat pattern.
  const line = chain => {
    const ids = [], t = []; let L = 0;
    for (const c of chain) { c.s.forEach((v, k) => { ids.push(c.ids[k]); t.push(L + v); }); L += c.s[c.s.length - 1]; }
    return { ids, t: t.map(v => v / (L || 1)) };
  };
  for (const { sm, sides } of live) {
    const [ca, cb] = sides.map(sd => sd.map(strip).filter(Boolean));
    if (!ca.length || !cb.length) continue;
    // Side A keeps the order its edges were added in; each one turns so it carries on from the one before.
    // (the first one turns too, so that it ends where the second begins: a right and a left waist both run from the centre)
    if (ca.length > 1) { const c = ca[0], n = ca[1], e = c.ids[c.ids.length - 1], n0 = n.ids[0], n1 = n.ids[n.ids.length - 1]; if (Math.min(dist(c.ids[0], n0), dist(c.ids[0], n1)) < Math.min(dist(e, n0), dist(e, n1))) flip(c); }
    for (let k = 1; k < ca.length; k++) { const end = ca[k - 1].ids[ca[k - 1].ids.length - 1], c = ca[k]; if (dist(end, c.ids[c.ids.length - 1]) < dist(end, c.ids[0])) flip(c); }
    const A = line(ca);
    let rev;
    if (cb.length > 1) {
      // Several edges on side B: lay them along side A in the order they sit on the body.
      const near = v => { let best = 0, bd = Infinity; A.ids.forEach((u, k) => { const d = dist(u, v); if (d < bd) { bd = d; best = k; } }); return A.t[best]; };
      for (const c of cb) { const s0 = near(c.ids[0]), s1 = near(c.ids[c.ids.length - 1]); if (s0 > s1) flip(c); c.at = (s0 + s1) / 2; }
      cb.sort((p, q) => p.at - q.at);
      rev = sm.rev === true;
    }
    const B = line(cb);
    if (rev === undefined) {
      const a0 = A.ids[0], a1 = A.ids[A.ids.length - 1], b0 = B.ids[0], b1 = B.ids[B.ids.length - 1];
      let same = dist(a0, b0) + dist(a1, b1), turned = dist(a0, b1) + dist(a1, b0);
      // The ends of an edge that goes right round an arm (a sleeve hem under a cuff) meet, and say nothing about its
      // direction: then the way round is the one that keeps the two sides closest all along the seam.
      if (Math.abs(same - turned) < 0.12 * Math.max(same, turned)) {
        const at = (L, t) => { let k = 0; while (k < L.t.length - 1 && L.t[k] < t) k++; return L.ids[k]; };
        same = turned = 0;
        for (let q = 1; q < 8; q++) { const u = at(A, q / 8); same += dist(u, at(B, q / 8)); turned += dist(u, at(B, 1 - q / 8)); }
      }
      rev = sm.rev ?? turned < same;
    }
    const tb = B.t.map(v => (rev ? 1 - v : v)), pairs = [], done = new Set();
    const join = (i, j) => { const key = i < j ? i * 1e6 + j : j * 1e6 + i; if (i !== j && !done.has(key)) { done.add(key); pairs.push(i, j); seamPairs.push(i, j); } };
    const nearest = (ts, v) => { let best = 0, bd = Infinity; for (let k = 0; k < ts.length; k++) { const d = Math.abs(ts[k] - v); if (d < bd) { bd = d; best = k; } } return best; };
    // A vertex is stitched to the one opposite it when each is the other's nearest. Stitching every vertex of the
    // finer side would tie two of them to one point, which the cloth between them cannot follow: that leaves holes.
    const toB = A.t.map(v => nearest(tb, v)), toA = tb.map(v => nearest(A.t, v));
    toB.forEach((j, k) => { if (toA[j] === k) join(A.ids[k], B.ids[j]); });
    if (sm.g > 0 && sm.g < 1) { for (const c of [...ca, ...cb]) if (!c.pleated) { c.part.pull(c.loc, sm.g); c.part.cord(c.loc, sm.g); } }
    else {
      // A side cut longer than the other is gathered onto it, as it would be at the machine. Left at its cut length it
      // could only zigzag along the seam, which shows as teeth where a full sleeve meets its cuff.
      const eff = cs => cs.reduce((t, c) => t + c.s[c.s.length - 1] * c.g, 0), La = eff(ca), Lb = eff(cb), k = Math.min(La, Lb) / (Math.max(La, Lb) || 1);
      if (k < 0.9) for (const c of La > Lb ? ca : cb) if (!c.pleated && c.g === 1) { c.part.pull(c.loc, k); c.part.cord(c.loc, k); }
    }
    if (sm.via === 'neck') nape.push(...A.ids, ...B.ids);
    seams.push({ id: sm.id, color: sm.color, pairs, rev });
  }
  // Vertices that seams bring to one point (two along a seam, more where seams meet): each group is welded as one.
  const root = new Map(), find = i => { let r = i; while (root.has(r) && root.get(r) !== r) r = root.get(r); root.set(i, r); return r; };
  for (let k = 0; k < seamPairs.length; k += 2) { const p = find(seamPairs[k]), q = find(seamPairs[k + 1]); root.set(p, p); root.set(q, p); }
  const groups = new Map();
  for (const i of root.keys()) { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); }
  const welds = [...groups.values()].filter(gr => gr.length > 1);
  return { count, welds, pos, parts, held: new Uint32Array(held), nape: new Uint32Array(nape), stretch: new Float32Array(stretch), bend: new Float32Array(bend), ties: new Float32Array(ties), rows, seamPairs: new Uint32Array(seamPairs), seams };
}

export class Cloth {
  constructor(asm, body, key) {
    this.asm = asm; this.body = body;
    this.fabric = FABRICS[fabricKey(key)];
    const n = asm.count;
    this.n = n;
    this.pos = new Float32Array(asm.pos);
    this.prev = new Float32Array(asm.pos);
    this.vel = new Float32Array(n * 3);
    this.inv = new Float32Array(n).fill(1);
    this.time = 0;
    this.holdY = Float32Array.from(asm.held, i => asm.pos[i * 3 + 1] - 1.5);
    this.grabbed = -1; this.grabTarget = [0, 0, 0];
    // A seam tied behind the neck: its points are led round the side of the neck to the nape and stay there.
    const nb = body.snaps && body.snaps.find(sn => sn.id === 'neck-back');
    this.napeAt = nb ? [nb.top[0] + nb.out[0] * (nb.r + 0.6), nb.top[1] - 2, nb.top[2] + nb.out[2] * (nb.r + 0.6)] : null;
    this.napeSide = nb ? Array.from(asm.nape, i => { const x = asm.pos[i * 3] - nb.top[0]; return { way: [nb.top[0] + (x < 0 ? -1 : 1) * (nb.r + 2.5), nb.top[1] - 1, nb.top[2]], there: false }; }) : [];
    if (nb) for (const i of asm.nape) this.inv[i] = 0;
    // `fine` substeps make up a frame. A device that cannot keep up takes fewer of them (`substeps`), each as long as
    // before: the drape then runs in slow motion, but it is the same drape. Longer steps instead would make the
    // cloth more elastic and less grippy, and a slippery top slid off the shoulders.
    this.fine = this.substeps = n > 5000 ? 8 : 12;
    // A big garment is heavy: one pass leaves the cloth that carries it stretched like rubber, and a neckline then opens
    // wide enough to slide off the shoulders. More passes hold it to its cut length.
    this.limitPasses = n > 5000 ? 4 : n > 3000 ? 3 : 2;
    this.rest = new Uint8Array(n); this.invL = new Float32Array(n);
    this.crimp();
  }

  /** Cloth cannot shorten while it lies flat: start every other point of a gathered row a little proud of the body, so folds can form. */
  crimp() {
    const { pos, prev } = this;
    for (const row of this.asm.rows) row.forEach((i, k) => {
      if (k % 2 === 0) return;
      const o = i * 3, r = Math.hypot(pos[o], pos[o + 2]) || 1;
      pos[o] += pos[o] / r * 0.6; pos[o + 2] += pos[o + 2] / r * 0.6; prev[o] = pos[o]; prev[o + 2] = pos[o + 2];
    });
  }

  grab(i, x, y, z) { if (this.grabbed >= 0 && this.grabbed !== i) this.release(); this.grabbed = i; this.inv[i] = 0; this.grabTarget = [x, y, z]; }
  release() { if (this.grabbed >= 0) { this.inv[this.grabbed] = 1; this.grabbed = -1; } }

  /** Largest remaining gap along any seam, in cm. */
  seamGap() {
    const { pos } = this, sp = this.asm.seamPairs; let g = 0;
    for (let k = 0; k < sp.length; k += 2) { const a = sp[k] * 3, b = sp[k + 1] * 3; g = Math.max(g, Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2])); }
    return g;
  }

  step(frameDt = 1 / 60) {
    const { pos, prev, vel, inv, n, fabric } = this, { stretch, bend, ties, seamPairs } = this.asm;
    const dt = Math.min(frameDt, 1 / 30) / this.fine, idt2 = 1 / (dt * dt);
    const aS = fabric.stretch * idt2, aB = fabric.bend * idt2;
    const drag = Math.max(0, 1 - fabric.drag * dt), vmax = 260;
    for (let s = 0; s < this.substeps; s++) {
      // Gravity eases in over the first second.
      const ramp = Math.min(1, this.time / 1.0), g = -981 * (0.06 + 0.94 * ramp * ramp);
      // Seams pull gently at first, then firmly.
      const aSeam = (this.time < 1.5 ? 3e-6 * (1 - this.time / 1.5) : 0) * idt2;
      this.time += dt;
      if (this.before) this.before(this.time); // the body may be moving: a little each substep, so no cloth is jumped over
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (inv[i] === 0) { prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2]; continue; }
        let vx = vel[o] * drag, vy = (vel[o + 1] + g * dt) * drag, vz = vel[o + 2] * drag;
        const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (sp > vmax) { const k = vmax / sp; vx *= k; vy *= k; vz *= k; }
        prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2];
        pos[o] += vx * dt; pos[o + 1] += vy * dt; pos[o + 2] += vz * dt;
      }
      if (this.napeAt) for (let k = 0; k < this.asm.nape.length; k++) {
        const o = this.asm.nape[k] * 3, st = this.napeSide[k], t = st.there ? this.napeAt : st.way;
        const dx = t[0] - pos[o], dy = t[1] - pos[o + 1], dz = t[2] - pos[o + 2], dd = Math.hypot(dx, dy, dz), q = dd > 0.12 ? 0.12 / dd : 1;
        pos[o] += dx * q; pos[o + 1] += dy * q; pos[o + 2] += dz * q;
        if (!st.there && dd < 0.6) st.there = true;
      }
      if (this.grabbed >= 0) {
        // Move the held point a bounded distance per step towards the finger.
        const o = this.grabbed * 3, t = this.grabTarget;
        const dx = t[0] - pos[o], dy = t[1] - pos[o + 1], dz = t[2] - pos[o + 2], d = Math.hypot(dx, dy, dz), k = d > 0.5 ? 0.5 / d : 1;
        pos[o] += dx * k; pos[o + 1] += dy * k; pos[o + 2] += dz * k;
      }
      solve(pos, inv, seamPairs, 2, aSeam, true);
      for (let k = fabric.stretchIters || 1; k > 0; k--) solve(pos, inv, stretch, 3, aS, false);
      // a stiff cloth is soft for the first seconds, so its seams can close before it holds its shape
      for (let k = this.time < 2.5 ? 1 : fabric.bendIters || 1; k > 0; k--) solve(pos, inv, bend, 3, this.time < 2.5 ? Math.max(aB, 4e-5 * idt2) : aB, false);
      // Cords draw in over the first two seconds, so the cloth has time to fold.
      if (ties.length) { const ease = Math.min(1, this.time / 2); solve(pos, inv, ties, 3, 0, false, 1 + (1 - ease) * 0.6); solve(pos, inv, ties, 3, 0, false, 1 + (1 - ease) * 0.6); }
      solve(pos, inv, seamPairs, 2, aSeam, true);
      // woven cloth hardly stretches: whatever the passes above left over the limit is taken up here
      // (swept the other way every second time, so a load such as a long skirt on a bodice is passed on in both directions)
      if (fabric.limit !== undefined) {
        // (a point that the body carries, on a shoulder say, gives way far less than the cloth hanging from it: the
        // hanging cloth is drawn up to it, not the shoulder cloth dragged down and pushed back, which left it stretched)
        const w = this.invL, rest = this.rest;
        for (let i = 0; i < n; i++) w[i] = rest[i] ? inv[i] * 0.04 : inv[i];
        for (let q = 0; q < this.limitPasses; q++) solve(pos, w, stretch, 3, 0, false, 1 + fabric.limit, (s + q) % 2 === 1);
      }
      if (fabric.bendIters > 1) solve(pos, inv, seamPairs, 2, aSeam, true);
      for (let k = 0; k < this.asm.held.length; k++) { const o = this.asm.held[k] * 3 + 1; if (pos[o] < this.holdY[k]) pos[o] = this.holdY[k]; }
      this.body.resolve(pos, prev, inv, n, fabric.thick ?? 0.45, fabric.friction, this.rest);
      if (this.before) this.body.resolveLinks(pos, inv, stretch, fabric.thick ?? 0.45);
      // A sewn seam is one line of cloth: once its two sides have met they are welded, so no pass above can leave holes between stitches.
      // (the reach grows with time: a seam that the body or a tight fit holds open is closed all the same, and shows as strain instead)
      if (aSeam === 0) weld(pos, inv, this.asm.welds, Math.min(12, 3 + Math.max(0, this.time - 2) * 3));
      const idt = 1 / dt;
      for (let o = 0; o < n * 3; o++) vel[o] = (pos[o] - prev[o]) * idt;
    }
    for (let o = 0; o < n * 3; o++) if (pos[o] !== pos[o]) return this.reset(); // NaN guard
    return true;
  }

  reset() {
    this.pos.set(this.asm.pos); this.prev.set(this.asm.pos); this.vel.fill(0); this.time = 0; this.release(); this.crimp();
    return false;
  }
}

function weld(pos, inv, groups, within) {
  for (const gr of groups) {
    let x = 0, y = 0, z = 0, n = 0, free = true;
    for (const i of gr) { if (inv[i] === 0) { free = false; break; } x += pos[i * 3]; y += pos[i * 3 + 1]; z += pos[i * 3 + 2]; n++; }
    if (!free) continue;
    x /= n; y /= n; z /= n;
    let near = true;
    for (const i of gr) { const dx = pos[i * 3] - x, dy = pos[i * 3 + 1] - y, dz = pos[i * 3 + 2] - z; if (dx * dx + dy * dy + dz * dz > within * within) { near = false; break; } }
    if (near) for (const i of gr) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; }
  }
}

function solve(pos, inv, cons, stride, alpha, zeroRest, slack = 0, back = false) {
  const n = cons.length - stride;
  for (let q = 0; q <= n; q += stride) {
    const k = back ? n - q : q;
    const i = cons[k], j = cons[k + 1], a = i * 3, b = j * 3;
    const w = inv[i] + inv[j];
    if (w === 0) continue;
    const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-7) continue;
    // with `slack`, the constraint is a cord: a longest allowed distance, loose when shorter
    if (slack && d <= cons[k + 2] * slack) continue;
    const c = zeroRest ? d : d - cons[k + 2] * (slack || 1);
    const l = -c / (w + alpha) / d;
    pos[a] += dx * l * inv[i]; pos[a + 1] += dy * l * inv[i]; pos[a + 2] += dz * l * inv[i];
    pos[b] -= dx * l * inv[j]; pos[b + 1] -= dy * l * inv[j]; pos[b + 2] -= dz * l * inv[j];
  }
}
