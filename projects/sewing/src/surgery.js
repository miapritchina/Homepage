// Operations that change which pieces exist: cutting one piece in two along a
// line, gluing two pieces together along an edge, and keeping a mirrored twin
// in step. Seams follow the edges they were on wherever that is possible.

import { bounds, edgeById, edges, rings, uid } from './pattern.js';

const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const clone = v => JSON.parse(JSON.stringify(v));
const round = v => Math.round(v * 100) / 100;

function curveAt(a, b, t) {
  const A = [a.x, a.y], B = [b.x, b.y], c = a.c;
  if (!c) return lerp(A, B, t);
  if (c.length === 2) return lerp(lerp(A, c, t), lerp(c, B, t), t);
  const q0 = lerp(A, [c[0], c[1]], t), q1 = lerp([c[0], c[1]], [c[2], c[3]], t), q2 = lerp([c[2], c[3]], B, t);
  return lerp(lerp(q0, q1, t), lerp(q1, q2, t), t);
}

/** Split the segment that leaves ring[i] at t, putting a new corner there. Returns the new point. */
function insertAt(piece, ring, i, t) {
  const a = ring[i], b = ring[(i + 1) % ring.length], A = [a.x, a.y], B = [b.x, b.y], c = a.c;
  const np = { id: piece.nextPt++ };
  let m;
  if (!c) m = lerp(A, B, t);
  else if (c.length === 2) { const q0 = lerp(A, c, t), q1 = lerp(c, B, t); m = lerp(q0, q1, t); a.c = q0.map(round); np.c = q1.map(round); }
  else {
    const q0 = lerp(A, [c[0], c[1]], t), q1 = lerp([c[0], c[1]], [c[2], c[3]], t), q2 = lerp([c[2], c[3]], B, t), r0 = lerp(q0, q1, t), r1 = lerp(q1, q2, t);
    m = lerp(r0, r1, t); a.c = [...q0, ...r0].map(round); np.c = [...r1, ...q2].map(round);
  }
  np.x = round(m[0]); np.y = round(m[1]);
  ring.splice(i + 1, 0, np);
  return np;
}

/** Where the line from p to q crosses a closed ring of points: [{ i, t }], in ring order. */
function crossings(ring, p, q) {
  const out = [], dx = q[0] - p[0], dy = q[1] - p[1];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], steps = a.c ? 24 : 1;
    let prev = [a.x, a.y];
    for (let s = 1; s <= steps; s++) {
      const cur = curveAt(a, b, s / steps), ex = cur[0] - prev[0], ey = cur[1] - prev[1], den = dx * ey - dy * ex;
      if (Math.abs(den) > 1e-9) {
        const u = ((prev[0] - p[0]) * ey - (prev[1] - p[1]) * ex) / den, w = ((prev[0] - p[0]) * dy - (prev[1] - p[1]) * dx) / den;
        if (u >= 0 && u <= 1 && w >= 0 && w < 1) out.push({ i, t: Math.min(0.999, Math.max(0.001, (s - 1 + w) / steps)) });
      }
      prev = cur;
    }
  });
  return out;
}

const flat = pts => pts.flatMap((a, i) => { const b = pts[(i + 1) % pts.length], n = a.c ? 12 : 1, o = []; for (let s = 0; s < n; s++) o.push(curveAt(a, b, s / n)); return o; });

/** Whether the outline of a piece crosses itself: such a piece cannot be cut from cloth. */
export function tangled(piece) {
  const poly = flat(piece.pts), n = poly.length;
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = poly[j], d = poly[(j + 1) % n];
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}
/** Run a change to a piece; if it leaves the outline crossing itself, the piece is put back and `why` is returned. */
export function guarded(piece, why, change) {
  const was = tangled(piece), keep = JSON.stringify([piece.pts, piece.cuts, piece.cords, piece.nextPt]);
  const r = change();
  if (typeof r === 'string') return r;
  if (!was && tangled(piece)) {
    const [pts, cuts, cords, nextPt] = JSON.parse(keep);
    piece.pts = pts; piece.nextPt = nextPt; if (cuts) piece.cuts = cuts; else delete piece.cuts; if (cords) piece.cords = cords; else delete piece.cords;
    return why;
  }
  return r;
}
function within(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}

/** Rewrite the ends of every seam with fn(end) -> list of ends, and drop seams left with an empty side. */
function mapEnds(g, fn) {
  g.seams = g.seams.filter(s => {
    const A = [s.a, ...(s.ax || [])].flatMap(fn), B = [s.b, ...(s.bx || [])].flatMap(fn);
    if (!A.length || !B.length) return false;
    s.a = A[0]; s.b = B[0];
    if (A.length > 1) s.ax = A.slice(1); else delete s.ax;
    if (B.length > 1) s.bx = B.slice(1); else delete s.bx;
    return true;
  });
}

function unlink(g, piece) {
  if (!piece.twin) return;
  const t = g.pieces.find(p => p.id === piece.twin.id);
  if (t && t.twin && t.twin.id === piece.id) delete t.twin;
  delete piece.twin;
}

/**
 * Cut a piece in two along the line p-q (table coordinates). The line must cross the outline exactly twice.
 * Returns the two new pieces, or a sentence saying why it could not be done.
 */
export function cutPiece(g, piece, p, q) {
  const P = [p[0] - piece.pos.x, p[1] - piece.pos.y], Q = [q[0] - piece.pos.x, q[1] - piece.pos.y];
  const hits = crossings(piece.pts, P, Q);
  if (hits.length < 2) return null; // the line does not go right across this piece
  if (hits.length > 2) return 'Draw the cut so it crosses the outline only twice.';
  if ((piece.cuts || []).some(c => crossings(c, P, Q).length)) return 'The cut runs through a dart or cut-out. Move the cut or the dart.';
  const src = clone(piece), ring = src.pts, n = ring.length;
  // The edge each crossing lies on: its starting corner carries the edge's name and its seams.
  const cornerOf = i => { let j = i, k = 0; while ((ring[j].smooth || ring[j].dart) && k++ < n) j = (j - 1 + n) % n; return ring[j]; };
  const [h1, h2] = hits, s1 = cornerOf(h1.i), s2 = cornerOf(h2.i);
  delete s1.pl; delete s2.pl; // an edge that is cut in two loses its pleats: set them again on each half
  let X1, X2;
  if (h1.i === h2.i) { X2 = insertAt(src, ring, h1.i, h2.t); X1 = insertAt(src, ring, h1.i, h1.t / h2.t); }
  else { X2 = insertAt(src, ring, h2.i, h2.t); X1 = insertAt(src, ring, h1.i, h1.t); }
  const p1 = ring.indexOf(X1), p2 = ring.indexOf(X2);
  const seal = pt => { const c = clone(pt); delete c.c; delete c.g; delete c.smooth; delete c.dart; c.en = 'cut'; return c; };
  const start = (pt, s) => { delete pt.smooth; delete pt.dart; if (s.en) pt.en = s.en; if (s.g) pt.g = s.g; return pt; };
  const ptsA = [start(ring[p1], s1), ...ring.slice(p1 + 1, p2), seal(ring[p2])];
  const ptsB = [start(ring[p2], s2), ...ring.slice(p2 + 1), ...ring.slice(0, p1), seal(ring[p1])];
  if (ptsA.length < 3 || ptsB.length < 3) return 'That cut would leave a piece with no area.';
  const upright = Math.abs(Q[1] - P[1]) > Math.abs(Q[0] - P[0]);
  const make = pts => { const o = { ...clone(piece), id: uid('p'), pts: clone(pts), nextPt: src.nextPt }; delete o.cuts; delete o.cords; delete o.twin; return o; };
  const A = make(ptsA), B = make(ptsB), polyA = flat(A.pts);
  for (const c of src.cuts || []) ((within(c[0].x, c[0].y, polyA) ? A : B).cuts ||= []).push(c);
  for (const c of src.cords || []) ((within((c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, polyA) ? A : B).cords ||= []).push(c);
  const ob = bounds(piece), ba = bounds(A), bb = bounds(B);
  // a cut that only shaves off a sliver is almost always a slip of the finger
  if (Math.min(ob.w, ob.h) >= 2) for (const [X, bx] of [[A, ba], [B, bb]]) if (Math.min(bx.w, bx.h) < 1 || Math.abs(area(X.pts)) / 2 < 3) return 'That cut would leave a sliver less than 1 cm wide. Draw it further into the piece.';
  const first = upright ? ba.cx < bb.cx : ba.cy < bb.cy, words = upright ? ['left', 'right'] : ['top', 'bottom'];
  A.name = `${piece.name} ${words[first ? 0 : 1]}`.slice(0, 60); B.name = `${piece.name} ${words[first ? 1 : 0]}`.slice(0, 60);
  // Slide the halves a little apart on the table so the cut shows; on the body they stay where they were.
  const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1, nx = -(Q[1] - P[1]) / L, ny = (Q[0] - P[0]) / L;
  for (const [o, b] of [[A, ba], [B, bb]]) {
    const side = Math.sign((b.cx - P[0]) * nx + (b.cy - P[1]) * ny) || 1;
    o.pos = { x: piece.pos.x + nx * side * 1.5, y: piece.pos.y + ny * side * 1.5 };
    if (piece.placement) o.placement = { ...piece.placement, du: (piece.placement.du || 0) + b.cx - ob.cx, dv: (piece.placement.dv || 0) - (b.y0 - ob.y0) };
  }
  // Seams: every edge keeps its seam on whichever half it ended up in, and an edge that was cut in two stays sewn as two edges in a row.
  const home = new Map();
  for (const o of [A, B]) for (const pt of rings(o).flat()) if (pt.id !== X1.id && pt.id !== X2.id) home.set(pt.id, o.id);
  unlink(g, piece);
  mapEnds(g, e => {
    if (e.p !== piece.id) return [e];
    const out = home.has(e.e) ? [{ p: home.get(e.e), e: e.e }] : [];
    if (e.e === s1.id) out.push({ p: A.id, e: X1.id });
    if (e.e === s2.id) out.push({ p: B.id, e: X2.id });
    return out;
  });
  g.pieces.splice(g.pieces.indexOf(piece), 1, A, B);
  return [A, B];
}

/** Reverse the direction a ring is drawn in, keeping its shape. Returns a map from old edge ids to new ones. */
function reverseRing(piece, r) {
  const pts = rings(piece)[r], n = pts.length, es = edges(piece).filter(e => e.ring === r);
  const map = new Map(es.map(e => [e.id, pts[e.to].id]));
  const meta = es.filter(e => !e.dart).map(e => ({ to: pts[e.to].id, en: pts[e.from].en, g: pts[e.from].g }));
  const out = [];
  for (let k = 0; k < n; k++) {
    const pt = { ...pts[n - 1 - k] }, before = pts[(2 * n - 2 - k) % n];
    delete pt.c; delete pt.en; delete pt.g;
    if (before.c) pt.c = before.c.length === 4 ? [before.c[2], before.c[3], before.c[0], before.c[1]] : before.c.slice();
    if (pt.dart) pt.dart = 4 - pt.dart;
    out.push(pt);
  }
  for (const m of meta) { const pt = out.find(o => o.id === m.to); if (m.en) pt.en = m.en; if (m.g) pt.g = m.g; }
  pts.splice(0, n, ...out);
  return map;
}

const area = pts => pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a.x * b.y - b.x * a.y; }, 0);

/**
 * Glue piece B onto piece A so that B's edge lies on A's edge; the two become one piece (A).
 * Returns A, or a sentence saying why it could not be done.
 */
export function gluePieces(g, A, ea, B, eb) {
  if (A === B) return 'Pick an edge on a different piece to glue to.';
  const straight = e => e && e.ring === 0 && !e.dart && e.chains.length === 1 && e.poly.length === 2;
  if (!straight(edgeById(A, ea)) || !straight(edgeById(B, eb))) return 'Glue joins two straight edges with no points in between. Straighten both edges first.';
  unlink(g, A); unlink(g, B);
  mapEnds(g, e => ((e.p === A.id && e.e === ea) || (e.p === B.id && e.e === eb) ? [] : [e]));
  if (Math.sign(area(A.pts)) !== Math.sign(area(B.pts))) {
    const m = reverseRing(B, 0);
    mapEnds(g, e => (e.p === B.id && m.has(e.e) ? [{ p: B.id, e: m.get(e.e) }] : [e]));
    eb = m.get(eb);
  }
  const na = A.pts.length, nb = B.pts.length, fa = A.pts.findIndex(p => p.id === ea), fb = B.pts.findIndex(p => p.id === eb);
  const a0 = A.pts[fa], a1 = A.pts[(fa + 1) % na], b0 = B.pts[fb], b1 = B.pts[(fb + 1) % nb];
  // Turn and slide B so that its edge runs back along A's edge, middle on middle.
  const ang = Math.atan2(a1.y - a0.y, a1.x - a0.x) - Math.atan2(b0.y - b1.y, b0.x - b1.x), cs = Math.cos(ang), sn = Math.sin(ang);
  const mbx = (b0.x + b1.x) / 2, mby = (b0.y + b1.y) / 2, max = (a0.x + a1.x) / 2, may = (a0.y + a1.y) / 2;
  const tf = (x, y) => [round(max + (x - mbx) * cs - (y - mby) * sn), round(may + (x - mbx) * sn + (y - mby) * cs)];
  const same = Math.abs(Math.hypot(a1.x - a0.x, a1.y - a0.y) - Math.hypot(b1.x - b0.x, b1.y - b0.y)) < 0.3;
  const ids = new Map();
  const move = pt => {
    const o = { ...pt }; [o.x, o.y] = tf(pt.x, pt.y);
    if (pt.c) { o.c = []; for (let i = 0; i < pt.c.length; i += 2) o.c.push(...tf(pt.c[i], pt.c[i + 1])); }
    if (!ids.has(pt.id)) ids.set(pt.id, A.nextPt++);
    o.id = ids.get(pt.id);
    return o;
  };
  const seqA = [...A.pts.slice(fa + 1), ...A.pts.slice(0, fa + 1)];           // a1 ... a0
  const order = Array.from({ length: nb }, (_, k) => B.pts[(fb + 1 + k) % nb]); // b1 ... b0
  delete a0.c; delete a0.g; delete a0.smooth;
  let seqB;
  if (same) {
    // The two edges match: their ends fuse, and A's corner carries on along B's outline.
    const lead = move(order[0]);
    if (lead.c) a0.c = lead.c;
    if (lead.en) a0.en = lead.en; else delete a0.en;
    if (lead.g) a0.g = lead.g;
    ids.set(b1.id, a0.id); ids.delete(b0.id);
    seqB = order.slice(1, -1).map(move);
  } else {
    a0.en = 'step';
    seqB = order.map(move);
    const last = seqB[seqB.length - 1]; delete last.c; delete last.g; delete last.smooth; last.en = 'step';
    delete seqB[0].smooth;
  }
  A.pts = [...seqA, ...seqB];
  for (const c of B.cuts || []) (A.cuts ||= []).push(c.map(move));
  for (const c of B.cords || []) (A.cords ||= []).push({ ...c, a: tf(c.a[0], c.a[1]), b: tf(c.b[0], c.b[1]) });
  if (!same) ids.delete(b0.id);
  mapEnds(g, e => (e.p !== B.id ? [e] : ids.has(e.e) ? [{ p: A.id, e: ids.get(e.e) }] : []));
  g.pieces.splice(g.pieces.indexOf(B), 1);
  return A;
}

/** Make `to` the mirror image of `from` again (same point ids, so seams on either stay put). */
export function syncTwin(g, from) {
  if (!from || !from.twin) return;
  const to = g.pieces.find(p => p.id === from.twin.id);
  if (!to || !to.twin || to.twin.id !== from.id) { delete from.twin; return; }
  const fx = x => round(2 * from.twin.ax - x);
  const flip = pts => pts.map(p => { const o = { ...p, x: fx(p.x) }; if (p.dr != null) o.dr = (180 - p.dr) % 180; if (p.c) o.c = p.c.map((v, i) => (i % 2 ? v : fx(v))); return o; });
  to.pts = flip(from.pts); to.nextPt = from.nextPt;
  if (from.cuts) to.cuts = from.cuts.map(flip); else delete to.cuts;
  if (from.cords) to.cords = from.cords.map(c => ({ ...c, a: [fx(c.a[0]), c.a[1]], b: [fx(c.b[0]), c.b[1]] })); else delete to.cords;
  // Darts and other seams that join the piece to itself are mirrored too.
  const own = p => g.seams.filter(s => [s.a, s.b, ...(s.ax || []), ...(s.bx || [])].every(e => e.p === p.id));
  const key = s => JSON.stringify([[s.a, ...(s.ax || [])].map(e => e.e), [s.b, ...(s.bx || [])].map(e => e.e)]);
  const want = new Map(own(from).map(s => [key(s), s])), have = new Map(own(to).map(s => [key(s), s]));
  g.seams = g.seams.filter(s => !have.has(key(s)) || have.get(key(s)) !== s || want.has(key(s)));
  for (const [k, s] of want) {
    const t = have.get(k);
    if (t) { t.rev = s.rev; if (s.g) t.g = s.g; else delete t.g; continue; }
    const re = e => ({ p: to.id, e: e.e }), c = { id: uid('s'), a: re(s.a), b: re(s.b), rev: s.rev, color: s.color };
    if (s.ax) c.ax = s.ax.map(re); if (s.bx) c.bx = s.bx.map(re); if (s.g) c.g = s.g;
    g.seams.push(c);
  }
}

// ---------- darts as objects ----------

/** The three points of the dart that ring[i] belongs to, as the index of its first mouth point. */
export function dartStart(ring, i) { const n = ring.length; return (i - ((ring[i].dart || 1) - 1) + n) % n; }

/** A dart's mouth width, its length, and how far it leans from square to the edge (degrees, towards its second mouth point). */
export function dartInfo(ring, first) {
  const n = ring.length, A = ring[first], P = ring[(first + 1) % n], B = ring[(first + 2) % n];
  const w = Math.hypot(B.x - A.x, B.y - A.y) || 1e-6, ux = (B.x - A.x) / w, uy = (B.y - A.y) / w, mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  let nx = -uy, ny = ux; const vx = P.x - mx, vy = P.y - my;
  if (vx * nx + vy * ny < 0) { nx = -nx; ny = -ny; }
  return { A, P, B, w, len: Math.hypot(vx, vy), ang: Math.atan2(vx * ux + vy * uy, vx * nx + vy * ny) * 180 / Math.PI, ux, uy, nx, ny, mx, my };
}

/** Reshape a dart in place: its mouth stays centred where it is on the edge. */
export function setDart(ring, first, { w, len, ang }) {
  const d = dartInfo(ring, first), r = ang * Math.PI / 180;
  d.A.x = round(d.mx - d.ux * w / 2); d.A.y = round(d.my - d.uy * w / 2);
  d.B.x = round(d.mx + d.ux * w / 2); d.B.y = round(d.my + d.uy * w / 2);
  d.P.x = round(d.mx + (d.nx * Math.cos(r) + d.ux * Math.sin(r)) * len); d.P.y = round(d.my + (d.ny * Math.cos(r) + d.uy * Math.sin(r)) * len);
  delete d.A.c; delete d.P.c;
}

/** The place on a closed ring nearest to a point: { i, t, d } (segment, how far along it, distance). */
export function nearestOnRing(ring, x, y) {
  let best = { i: -1, t: 0, d: Infinity };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], steps = a.c ? 24 : 1;
    let prev = [a.x, a.y];
    for (let s = 1; s <= steps; s++) {
      const cur = curveAt(a, b, s / steps), ex = cur[0] - prev[0], ey = cur[1] - prev[1];
      const w = Math.max(0, Math.min(1, ((x - prev[0]) * ex + (y - prev[1]) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(x - prev[0] - ex * w, y - prev[1] - ey * w);
      if (d < best.d) best = { i, t: (s - 1 + w) / steps, d };
      prev = cur;
    }
  });
  return best;
}

/**
 * Move a dart to another place on the outline by pivoting: the old dart closes, the part of the
 * piece between it and the new place swings around the dart's tip, and the same amount opens up
 * at the new place. The tip stays where it is. Returns a reason string if it cannot be done.
 */
export function pivotDart(piece, first, x, y) {
  return guarded(piece, 'The dart cannot open there: the outline would cross itself.', () => pivot1(piece, first, x, y));
}
function pivot1(piece, first, x, y) {
  if (piece.cuts || piece.cords) return 'Remove the cut-outs and drawstrings across this piece before moving a dart to another edge.';
  const n0 = piece.pts.length, ring = [...piece.pts.slice(first), ...piece.pts.slice(0, first)]; // the dart is now points 0, 1, 2
  const [A, P, B] = ring, hit = nearestOnRing(ring, x, y);
  if (hit.i < 2 || ring[hit.i].dart === 1 || ring[hit.i].dart === 2) return 'Tap a place on the outline away from the dart itself.';
  const X = insertAt(piece, ring, hit.i, Math.max(0.02, Math.min(0.98, hit.t))), j = ring.indexOf(X);
  const th = Math.atan2(A.y - P.y, A.x - P.x) - Math.atan2(B.y - P.y, B.x - P.x), cs = Math.cos(th), sn = Math.sin(th);
  const turn = (px, py, back) => { const dx = px - P.x, dy = py - P.y, s = back ? -sn : sn; return [round(P.x + dx * cs - dy * s), round(P.y + dx * s + dy * cs)]; };
  const spin = (q, back) => { [q.x, q.y] = turn(q.x, q.y, back); if (q.c) for (let k = 0; k < q.c.length; k += 2) [q.c[k], q.c[k + 1]] = turn(q.c[k], q.c[k + 1], back); };
  // The stretch from the old dart to the new place swings round, closing the old dart...
  const swung = ring.slice(2, j);
  for (const q of swung) spin(q, false);
  const X1 = { id: A.id, dart: 1 }; [X1.x, X1.y] = turn(X.x, X.y, false);
  const joined = swung[0]; delete joined.dart; joined.smooth = true; joined.x = A.x; joined.y = A.y;
  delete P.c; X.dart = 3; delete X.smooth;
  const rest = ring.slice(j + 1);
  // ...unless that stretch is most of the piece: then the other part swings the other way instead, which is the same shape.
  const out = [...swung, X1, P, X, ...rest];
  if (swung.length > rest.length + 1) { for (const q of out) if (q !== P) spin(q, true); }
  piece.pts = out;
  return null;
}

/** Truing a dart: its two arms must be the same length to sew together, so the shorter one is drawn out to match. */
export function trueDart(ring, first) {
  const { A, P, B } = dartInfo(ring, first), la = Math.hypot(A.x - P.x, A.y - P.y), lb = Math.hypot(B.x - P.x, B.y - P.y), L = Math.max(la, lb);
  for (const [q, l] of [[A, la], [B, lb]]) if (l > 0 && l < L) { q.x = round(P.x + (q.x - P.x) * L / l); q.y = round(P.y + (q.y - P.y) * L / l); }
  delete A.c; delete P.c;
}

// ---------- cut and spread ----------

/**
 * Cut and spread: slash the piece along the line p-q (table coordinates) and move one side away
 * from the other, then blend the outline across the gap. `how` is 'even' (the whole line opens by
 * `amount`), or 'start' / 'end' (the line stays closed at that end of it and opens by `amount` at
 * the other: volume around a point). A negative amount overlaps instead, taking volume out.
 * Edges keep their seams. Returns a reason string if it cannot be done.
 */
const TOO_MUCH = 'That much makes the outline cross itself. Use a smaller amount, or put the slash somewhere else.';
export function spreadPiece(piece, p, q, how, amount, follow = [], mid = null) {
  // (a slash that is one of several is checked once, when all of them have been made)
  return follow.length ? spread1(piece, p, q, how, amount, follow, mid) : guarded(piece, TOO_MUCH, () => spread1(piece, p, q, how, amount, follow, mid));
}
function spread1(piece, p, q, how, amount, follow, mid) {
  const P = [p[0] - piece.pos.x, p[1] - piece.pos.y], Q = [q[0] - piece.pos.x, q[1] - piece.pos.y];
  const hits = crossings(piece.pts, P, Q);
  if (hits.length !== 2) return hits.length < 2 ? 'The slash line has to go right across the piece.' : 'Draw the slash line so it crosses the outline only twice.';
  if ((piece.cuts || []).some(c => crossings(c, P, Q).length)) return 'The slash line runs through a cut-out. Move one of them.';
  const ring = piece.pts, [h1, h2] = hits;
  if ([h1, h2].some(h => ring[h.i].dart === 1 || ring[h.i].dart === 2)) return 'The slash line runs through a dart arm. Start it beside the dart, or at the dart point.';
  let X1, X2;
  if (h1.i === h2.i) { X2 = insertAt(piece, ring, h1.i, h2.t); X1 = insertAt(piece, ring, h1.i, h1.t / h2.t); }
  else { X2 = insertAt(piece, ring, h2.i, h2.t); X1 = insertAt(piece, ring, h1.i, h1.t); }
  X1.smooth = X2.smooth = true;
  const p1 = ring.indexOf(X1), p2 = ring.indexOf(X2), stay = ring.slice(p1, p2 + 1), go = [...ring.slice(p2 + 1), ...ring.slice(0, p1)];
  // which end of the slash did the first tap mark?
  const firstIsX1 = Math.hypot(X1.x - P[0], X1.y - P[1]) <= Math.hypot(X2.x - P[0], X2.y - P[1]);
  const hinge = how === 'even' ? null : (how === 'start') === firstIsX1 ? X1 : X2, far = hinge === X1 ? X2 : X1;
  const L = Math.hypot(X2.x - X1.x, X2.y - X1.y) || 1, nx0 = -(X2.y - X1.y) / L, ny0 = (X2.x - X1.x) / L;
  const cx = go.reduce((t, v) => t + v.x, 0) / (go.length || 1), cy = go.reduce((t, v) => t + v.y, 0) / (go.length || 1);
  const side = Math.sign((cx - X1.x) * nx0 + (cy - X1.y) * ny0) || 1, nx = nx0 * side, ny = ny0 * side;
  let tf, th = 0;
  if (!hinge) tf = (x, y) => [x + nx * amount, y + ny * amount];
  else {
    th = amount / L;
    const rot = (x, y, a) => [hinge.x + (x - hinge.x) * Math.cos(a) - (y - hinge.y) * Math.sin(a), hinge.y + (x - hinge.x) * Math.sin(a) + (y - hinge.y) * Math.cos(a)];
    const t = rot(far.x, far.y, 0.01); if (((t[0] - far.x) * nx + (t[1] - far.y) * ny) < 0) th = -th;
    tf = (x, y) => rot(x, y, th);
  }
  const hull = flat([X2, ...go, X1]);
  // Which part keeps its place: the larger one. A slash down the middle (a sleeve) opens equally to both sides, so the piece stays centred.
  const size = poly => Math.abs(poly.reduce((t, a, i) => { const b = poly[(i + 1) % poly.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  const aGo = size(hull), aStay = size(flat(stay)), off = mid && (mid[0][0] - X1.x) * nx0 + (mid[0][1] - X1.y) * ny0;
  // one of several slashes: the part holding the middle of the piece stays
  const back = piece.fold ? 0 : mid ? (Math.abs(off) < 0.5 ? 0.5 : Math.sign(off) === side ? 1 : 0) : Math.min(aGo, aStay) > 0.6 * Math.max(aGo, aStay) ? 0.5 : aGo > aStay ? 1 : 0;
  const move = v => { const o = { ...v }; [o.x, o.y] = tf(v.x, v.y).map(round); if (v.c) { o.c = []; for (let k = 0; k < v.c.length; k += 2) o.c.push(...tf(v.c[k], v.c[k + 1]).map(round)); } return o; };
  const moved = go.map(move), mk = v => { const o = move(v); o.id = piece.nextPt++; o.smooth = true; delete o.en; delete o.g; delete o.pl; delete o.dart; return o; };
  const out = [...stay];
  // the far side of each end of the slash: a copy that travels with the moved part, blended to the original by a straight line
  if (X2 === hinge) { if (X2.c) X2.c = move(X2).c; }
  else { const Y2 = mk(X2); delete X2.c; if (amount < 0) { X2.x = round((X2.x + Y2.x) / 2); X2.y = round((X2.y + Y2.y) / 2); if (Y2.c) X2.c = Y2.c; } else out.push(Y2); }
  out.push(...moved);
  if (X1 !== hinge) { const Y1 = mk(X1); delete Y1.c; if (amount < 0) { X1.x = round((X1.x + Y1.x) / 2); X1.y = round((X1.y + Y1.y) / 2); } else out.push(Y1); }
  for (const c of piece.cuts || []) if (within(c[0].x, c[0].y, hull)) c.splice(0, c.length, ...c.map(move));
  for (const c of piece.cords || []) if (within((c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, hull)) { c.a = tf(c.a[0], c.a[1]).map(round); c.b = tf(c.b[0], c.b[1]).map(round); }
  piece.pts = out;
  // slash lines still to come travel with the part they are on
  for (const ln of follow) if (within((ln[0][0] + ln[1][0]) / 2, (ln[0][1] + ln[1][1]) / 2, hull)) { ln[0] = tf(...ln[0]); ln[1] = tf(...ln[1]); }
  if (back) {
    const a = -th * back, [hx, hy] = hinge ? [hinge.x, hinge.y] : [0, 0], cs = Math.cos(a), sn = Math.sin(a);
    const un = hinge ? (x, y) => [hx + (x - hx) * cs - (y - hy) * sn, hy + (x - hx) * sn + (y - hy) * cs] : (x, y) => [x - nx * amount * back, y - ny * amount * back];
    for (const r of rings(piece)) for (const v of r) { [v.x, v.y] = un(v.x, v.y).map(round); if (v.c) for (let k = 0; k < v.c.length; k += 2) [v.c[k], v.c[k + 1]] = un(v.c[k], v.c[k + 1]).map(round); }
    for (const c of piece.cords || []) { c.a = un(c.a[0], c.a[1]).map(round); c.b = un(c.b[0], c.b[1]).map(round); }
    for (const ln of follow) { ln[0] = un(...ln[0]); ln[1] = un(...ln[1]); }
  }
  return null;
}

/**
 * Several slashes at once: `n` lines parallel to p-q, spaced evenly across the piece, each opened by an
 * equal share of `amount`. The piece is left as it was if any of them cannot be made.
 */
export function spreadMany(piece, p, q, how, amount, n) {
  if (!(n > 1)) return spreadPiece(piece, p, q, how, amount);
  const P = [p[0] - piece.pos.x, p[1] - piece.pos.y], Q = [q[0] - piece.pos.x, q[1] - piece.pos.y];
  const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]); if (L < 0.5) return 'The slash line is too short.';
  const dx = (Q[0] - P[0]) / L, dy = (Q[1] - P[1]) / L, ring = piece.pts, poly = flat(ring);
  const across = poly.map(v => (v[0] - P[0]) * -dy + (v[1] - P[1]) * dx), along = poly.map(v => (v[0] - P[0]) * dx + (v[1] - P[1]) * dy);
  const lo = Math.min(...across), hi = Math.max(...across), s0 = Math.min(...along) - 5, s1 = Math.max(...along) + 5;
  const lines = [];
  for (let k = 1; k <= n; k++) {
    const o = lo + (hi - lo) * k / (n + 1), bx = P[0] - dy * o, by = P[1] + dx * o, A = [bx + dx * s0, by + dy * s0], B = [bx + dx * s1, by + dy * s1];
    const hits = crossings(ring, A, B);
    if (hits.length !== 2) return 'With this many slashes, one of them would cross the outline more than twice. Use fewer, or turn the slash line.';
    const at = hits.map(h => curveAt(ring[h.i], ring[(h.i + 1) % ring.length], h.t)).map(c => (c[0] - bx) * dx + (c[1] - by) * dy).sort((a, b) => a - b);
    if (at[1] - at[0] < 1) return 'With this many slashes, one of them would only clip a corner. Use fewer.';
    lines.push([[bx + dx * (at[0] - 0.4), by + dy * (at[0] - 0.4)], [bx + dx * (at[1] + 0.4), by + dy * (at[1] + 0.4)]]);
  }
  const c = (lo + hi) / 2, mid = [[P[0] - dy * c, P[1] + dx * c], [P[0] - dy * c + dx, P[1] + dx * c + dy]];
  const keep = JSON.stringify([piece.pts, piece.cuts, piece.cords, piece.nextPt]), was = tangled(piece);
  while (lines.length) {
    const [a, b] = lines.shift();
    const why = spreadPiece(piece, [a[0] + piece.pos.x, a[1] + piece.pos.y], [b[0] + piece.pos.x, b[1] + piece.pos.y], how, amount / n, [...lines, mid], mid);
    if (why) { const [pts, cuts, cords, nextPt] = JSON.parse(keep); piece.pts = pts; piece.nextPt = nextPt; if (cuts) piece.cuts = cuts; if (cords) piece.cords = cords; return why; }
  }
  if (!was && tangled(piece)) { const [pts, cuts, cords, nextPt] = JSON.parse(keep); piece.pts = pts; piece.nextPt = nextPt; if (cuts) piece.cuts = cuts; if (cords) piece.cords = cords; return TOO_MUCH; }
  return null;
}

// ---------- on the fold ----------

/** A copy of a piece reflected in the line through two of its points. */
export function reflected(piece, a, b) {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
  const rf = (x, y) => { const dx = x - a.x, dy = y - a.y, t = dx * ux + dy * uy; return [round(a.x + 2 * t * ux - dx), round(a.y + 2 * t * uy - dy)]; };
  const c = clone(piece); c.id = uid('p'); delete c.twin;
  for (const pts of rings(c)) for (const v of pts) { [v.x, v.y] = rf(v.x, v.y); if (v.c) for (let k = 0; k < v.c.length; k += 2) [v.c[k], v.c[k + 1]] = rf(v.c[k], v.c[k + 1]); }
  for (const cd of c.cords || []) { cd.a = rf(cd.a[0], cd.a[1]); cd.b = rf(cd.b[0], cd.b[1]); }
  return c;
}

/** Flow through: where the outline runs straight on through a corner, the corner goes and the two edges become one. */
export function blendCorner(g, piece, id) {
  const pts = piece.pts, n = pts.length, i = pts.findIndex(v => v.id === id); if (i < 0) return;
  const v = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
  if (v.smooth || v.dart) return;
  const from = a.c ? a.c.slice(-2) : [a.x, a.y], to = v.c ? v.c.slice(0, 2) : [b.x, b.y];
  const d1 = Math.atan2(v.y - from[1], v.x - from[0]), d2 = Math.atan2(to[1] - v.y, to[0] - v.x);
  let turn = Math.abs(d2 - d1); if (turn > Math.PI) turn = 2 * Math.PI - turn;
  if (turn > 0.21) return; // more than about 12 degrees: a real corner
  let j = (i - 1 + n) % n, k = 0;
  while ((pts[j].smooth || pts[j].dart) && k++ < n) j = (j - 1 + n) % n;
  const home = pts[j];
  v.smooth = true; delete v.en; delete v.g; delete v.pl;
  mapEnds(g, e => (e.p === piece.id && e.e === id ? [{ p: piece.id, e: home.id }] : [e]));
}

/**
 * A piece on the fold: piece.fold = { ax, side } for an upright fold line x = ax, or { p: [x, y], u: [ux, uy], side }
 * for a fold line through p along the unit vector u. The half on the side that was just worked on (the point at index
 * `at`) is the master; the other half is redrawn as its mirror image in the line x = ax. Returns true when points
 * had to be remade (their seams may need pruning).
 */
const foldLine = f => {
  const [px, py] = f.u ? f.p : [f.ax, 0], [ux, uy] = f.u || [0, 1], off = (x, y) => (x - px) * uy - (y - py) * ux;
  return { off, mir: (x, y) => { const d = off(x, y); return [round(x - 2 * d * uy), round(y + 2 * d * ux)]; } };
};
const mirC = (c, mir, swap) => (c.length === 2 ? mir(c[0], c[1]) : swap ? [...mir(c[2], c[3]), ...mir(c[0], c[1])] : [...mir(c[0], c[1]), ...mir(c[2], c[3])]);
/**
 * On a piece on the fold, the cut-out that is the mirror image of cut-out r (1-based, as rings are numbered):
 * { piece, r, k (its ring number), map: its point for each point of r }, or null when r has none or lies across the fold.
 */
export function cutMate(piece, r) {
  const f = piece && piece.fold, R = piece && piece.cuts?.[r - 1]; if (!f || !R) return null;
  const { off, mir } = foldLine(f), s = Math.sign(off(R[0].x, R[0].y));
  if (R.some(q => Math.abs(off(q.x, q.y)) < 0.05 || Math.sign(off(q.x, q.y)) !== s)) return null;
  for (let k = 0; k < piece.cuts.length; k++) {
    const Q = piece.cuts[k]; if (k === r - 1 || Q.length !== R.length) continue;
    const map = R.map(q => { const [x, y] = mir(q.x, q.y); return Q.find(t => Math.hypot(t.x - x, t.y - y) < 0.06); });
    if (map.every(Boolean) && new Set(map).size === R.length) return { piece: piece.id, r, k: k + 1, map };
  }
  return null;
}
/** A new cut-out: the mirror image of cut-out r across the fold. */
export function mirrorCut(piece, r) {
  const { mir } = foldLine(piece.fold);
  return piece.cuts[r - 1].map(q => { const [x, y] = mir(q.x, q.y); return { id: piece.nextPt++, x, y, ...(q.c ? { c: mirC(q.c, mir, false) } : {}), ...(q.smooth ? { smooth: true } : {}) }; });
}
/** After cut-out mate.r was changed, make its mirror image follow. Returns 'moved', or 'rebuilt' when the points had to be made anew (their seams are gone). */
export function syncCut(piece, mate) {
  const R = piece.cuts?.[mate.r - 1], Q = piece.cuts?.[mate.k - 1]; if (!piece.fold || !R || !Q) return null;
  const { mir } = foldLine(piece.fold), n = R.length;
  if (n !== mate.map.length || n !== Q.length || !mate.map.every(t => Q.includes(t))) { piece.cuts[mate.k - 1] = mirrorCut(piece, mate.r); return 'rebuilt'; }
  const same = Q[(Q.indexOf(mate.map[0]) + 1) % n] === mate.map[1];
  for (const t of Q) delete t.c;
  R.forEach((q, i) => {
    const t = mate.map[i]; [t.x, t.y] = mir(q.x, q.y);
    if (q.smooth) t.smooth = true; else delete t.smooth;
    if (q.c) (same ? t : mate.map[(i + 1) % n]).c = mirC(q.c, mir, !same);
  });
  return 'moved';
}
/** Whether a point of a piece on the fold lies on the fold line; and the direction of that line. */
export const onFoldLine = (piece, q) => !!(piece && piece.fold && q) && Math.abs(foldLine(piece.fold).off(q.x, q.y)) <= 0.05;
export const foldDir = piece => (piece.fold.u || [0, 1]);
/** For a four-cornered cut-out (a diamond dart): which two points are its ends, and its width and length. */
export function diamond(ring) {
  if (!ring || ring.length !== 4 || ring.some(q => q.c)) return null;
  const d = (a, b) => Math.hypot(ring[a].x - ring[b].x, ring[a].y - ring[b].y), tips = d(0, 2) >= d(1, 3) ? [0, 2] : [1, 3];
  return { tips, sides: tips[0] ? [0, 2] : [1, 3], len: Math.max(d(0, 2), d(1, 3)), w: Math.min(d(0, 2), d(1, 3)) };
}
export function syncFold(piece, at) {
  const f = piece && piece.fold; if (!f) return false;
  const pts = piece.pts, n = pts.length, eps = 0.05;
  const [px, py] = f.u ? f.p : [f.ax, 0], [ux, uy] = f.u || [0, 1];
  const off = (x, y) => (x - px) * uy - (y - py) * ux; // signed distance from the fold line
  const mir = (x, y) => { const d = off(x, y); return [round(x - 2 * d * uy), round(y + 2 * d * ux)]; };
  const onto = (x, y) => { const d = off(x, y); return [round(x - d * uy), round(y + d * ux)]; };
  const side = p => { const d = off(p.x, p.y); return d > eps ? 1 : d < -eps ? -1 : 0; };
  const ms = (at != null && pts[at] && side(pts[at])) || f.side || -1; f.side = ms;
  const sd = pts.map(side);
  let s0 = -1;
  for (let i = 0; i < n; i++) if (sd[i] === ms && sd[(i - 1 + n) % n] !== ms) { if (s0 >= 0) return false; s0 = i; }
  if (s0 < 0) return false;
  const ring = [...pts.slice(s0), ...pts.slice(0, s0)], rs = ring.map(side);
  let i = 0; const M = [], X = [], S = [], Y = [];
  while (i < n && rs[i] === ms) M.push(ring[i++]);
  while (i < n && rs[i] === 0) X.push(ring[i++]);
  while (i < n && rs[i] === -ms) S.push(ring[i++]);
  while (i < n && rs[i] === 0) Y.push(ring[i++]);
  if (i < n || X.length > 1 || Y.length > 1) return false;
  const rev = c => (!c ? null : c.length === 2 ? mir(c[0], c[1]) : [...mir(c[2], c[3]), ...mir(c[0], c[1])]);
  const put = (o, key, v) => { if (v === undefined || v === null || v === false) delete o[key]; else o[key] = v; };
  const k = M.length, x = X[0], y = Y[0];
  for (const a of [x, y]) if (a) [a.x, a.y] = onto(a.x, a.y);
  // the edge that ends at M[j] starts at the corner before it; its settings go to the mirrored edge
  const edgeInto = j => { for (let q = j - 1; q >= 0; q--) if (!M[q].smooth) return M[q]; return y && !y.smooth ? y : null; };
  const want = [];
  for (let j = k - 1; j >= 0; j--) {
    const m = M[j], c = j >= 1 ? rev(M[j - 1].c) : y ? rev(y.c) : (S.length && S[S.length - 1].c ? S[S.length - 1].c.slice() : null);
    if (j === 0 && !y && c && c.length === 2) [c[0], c[1]] = onto(c[0], c[1]);
    want.push({ x: mir(m.x, m.y)[0], y: mir(m.x, m.y)[1], c, smooth: m.smooth, pin: m.pin, dart: m.dart ? 4 - m.dart : null, src: m.smooth ? null : edgeInto(j) });
  }
  const last = M[k - 1];
  if (x) { put(x, 'c', rev(last.c)); if (!x.smooth) { const src = last.smooth ? edgeInto(k - 1) : last; if (src) { put(x, 'g', src.g); put(x, 'pl', src.pl); put(x, 'lk', src.lk); } } }
  else if (last.c && last.c.length === 2) [last.c[0], last.c[1]] = onto(last.c[0], last.c[1]);
  const fill = (o, w) => {
    o.x = w.x; o.y = w.y; put(o, 'c', w.c); put(o, 'smooth', w.smooth); put(o, 'dart', w.dart); put(o, 'pin', w.pin);
    if (w.src) { put(o, 'g', w.src.g); put(o, 'pl', w.src.pl); put(o, 'lk', w.src.lk); if (w.src.en) o.en = w.src.en; }
  };
  if (S.length === k && S.every((o, j) => !o.smooth === !want[j].smooth)) { S.forEach((o, j) => fill(o, want[j])); return false; }
  const oldCorners = S.filter(o => !o.smooth), reuse = oldCorners.length === want.filter(w => !w.smooth).length;
  let ci = 0;
  const N = want.map(w => {
    const old = !w.smooth && reuse ? oldCorners[ci++] : null, o = old ? { id: old.id, en: old.en, g: old.g, pl: old.pl } : { id: piece.nextPt++ };
    for (const key of ['en', 'g', 'pl']) if (o[key] === undefined) delete o[key];
    fill(o, w); return o;
  });
  const out = [...M, ...X, ...N, ...Y], first = Math.max(0, out.findIndex(o => o.id === pts[0].id));
  piece.pts = [...out.slice(first), ...out.slice(0, first)];
  return true;
}

/** The corner at point index i of the outline: the directions of the line arriving and leaving, and the turn between them in degrees. */
export function cornerAt(piece, i) {
  const pts = piece.pts, n = pts.length, P = pts[i], Q = pts[(i - 1 + n) % n], N = pts[(i + 1) % n];
  const a = Q.c ? Q.c.slice(-2) : [Q.x, Q.y], b = P.c ? P.c.slice(0, 2) : [N.x, N.y];
  const ix = P.x - a[0], iy = P.y - a[1], ox = b[0] - P.x, oy = b[1] - P.y, li = Math.hypot(ix, iy) || 1, lo = Math.hypot(ox, oy) || 1;
  const turn = Math.atan2(ix * oy - iy * ox, ix * ox + iy * oy) * 180 / Math.PI;
  return { turn, deg: 180 - Math.abs(turn), uin: [ix / li, iy / li], uout: [ox / lo, oy / lo] };
}

/**
 * Locks. A point with pin stays where it is. An edge whose first point carries lk keeps that length, and one with dr
 * keeps that direction (degrees, 0 to 180). A corner with an keeps that angle between its two edges.
 * `at` is the index of the point being worked on: a locked edge is scaled or turned about its other end, so the
 * point being dragged slides or swings instead of breaking the lock. Pinned ends are never moved.
 */
export function keepLengths(piece, at) {
  if (!piece || !piece.pts.some(p => p.lk || p.dr != null || p.an)) return;
  const pts = piece.pts, n = pts.length;
  const chain = e => { const idx = []; for (let i = e.from; ; i = (i + 1) % n) { idx.push(i); if (i === e.to || idx.length > n) break; } return idx; };
  // [end that stays, end that moves], or null when the edge cannot be changed
  const ends = e => {
    if (e.ring || e.dart || e.from === e.to) return null;
    let stay = at === e.from ? e.to : e.from, move = stay === e.from ? e.to : e.from;
    if (pts[move].pin) [stay, move] = [move, stay];
    return pts[move].pin ? null : [stay, move];
  };
  // scale by s and turn by deg the whole edge about the point index o
  const change = (e, o, s, deg) => {
    const idx = chain(e); if (idx.some(i => pts[i].dart || (i !== o && pts[i].pin))) return false;
    const ox = pts[o].x, oy = pts[o].y, r = deg * Math.PI / 180, co = Math.cos(r) * s, si = Math.sin(r) * s;
    const tf = (x, y) => [round(ox + (x - ox) * co - (y - oy) * si), round(oy + (x - ox) * si + (y - oy) * co)];
    for (const i of idx) {
      const p = pts[i]; if (i !== o) [p.x, p.y] = tf(p.x, p.y);
      if (i !== e.to && p.c) for (let k = 0; k < p.c.length; k += 2) [p.c[k], p.c[k + 1]] = tf(p.c[k], p.c[k + 1]);
    }
    return true;
  };
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const e of edges(piece)) {
      const q = pts[e.from], en = ends(e); if (!en) continue;
      if (q.lk > 0 && e.length > 0.01 && Math.abs(e.length - q.lk) >= 0.02) changed = change(e, en[0], q.lk / e.length, 0) || changed;
      if (q.dr != null) {
        const a = pts[e.from], b = pts[e.to]; let d = q.dr - Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
        d = ((d % 180) + 270) % 180 - 90; // the nearest way round
        if (Math.abs(d) > 0.05) changed = change(e, en[0], 1, d) || changed;
      }
    }
    const es = edges(piece).filter(e => !e.ring && !e.dart);
    for (const out of es) {
      const i = out.from, P = pts[i]; if (!P.an || P.smooth || P.dart) continue;
      const inn = es.find(e => e.to === i); if (!inn || inn === out || out.from === out.to) continue;
      const c = cornerAt(piece, i), d = (c.turn < 0 ? -1 : 1) * (180 - P.an) - c.turn;
      if (Math.abs(d) < 0.05) continue;
      // turn the edge whose far end is being moved; otherwise the one leaving the corner, unless its far end is pinned
      const useIn = at === inn.from ? !pts[inn.from].pin : pts[out.to].pin && !pts[inn.from].pin;
      if (!useIn && pts[out.to].pin) continue;
      changed = (useIn ? change(inn, i, 1, -d) : change(out, i, 1, d)) || changed;
    }
    if (!changed) break;
  }
}
