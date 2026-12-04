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
  const flip = pts => pts.map(p => { const o = { ...p, x: fx(p.x) }; if (p.c) o.c = p.c.map((v, i) => (i % 2 ? v : fx(v))); return o; });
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
