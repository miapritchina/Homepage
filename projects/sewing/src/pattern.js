// Flat pattern pieces: outline geometry, sewing edges, triangulation.
//
// A piece is a closed outline of points in centimetres, y pointing down as on
// screen. Each point may carry the control points of the curve that leaves it:
//   { id, x, y, c?: [x1, y1] | [x1, y1, x2, y2], smooth?: true, en?: 'edge name',
//     g?: drawstring ratio of the edge that starts here, pl?: { n, w } pleats along that edge,
//     dart?: 1 | 2 | 3 }
// A piece may also have `cuts` (more closed outlines, inside the first) and
// `cords` (drawstring lines: { a: [x, y], b: [x, y], pull: ratio }).
// A sewing edge runs from one corner to the next; `smooth` points lie inside an edge.

import Delaunator from '../vendor/delaunator.min.js';
import * as blocks from './blocks.js';

export const SEAM_COLORS = ['#c0392b', '#1f7a8c', '#b7791f', '#6b4fa0', '#2e7d4f', '#c2527a', '#3b5ba9', '#8a5a2b', '#008577', '#a3323f'];
export const PIECE_COLORS = ['#d9c7a8', '#b9cdd6', '#d8b4a6', '#bfd0b0', '#cbbbd8', '#e0cf9a', '#a9c4c0', '#d6b9c4'];

let uidN = 0;
export const uid = (p = 'x') => `${p}${Date.now().toString(36)}${(uidN++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function curvePoint(a, b, t) {
  const c = a.c, u = 1 - t;
  if (!c) return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
  if (c.length === 2) return [u * u * a.x + 2 * u * t * c[0] + t * t * b.x, u * u * a.y + 2 * u * t * c[1] + t * t * b.y];
  return [u * u * u * a.x + 3 * u * u * t * c[0] + 3 * u * t * t * c[2] + t * t * t * b.x, u * u * u * a.y + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * b.y];
}

/** Every closed outline of a piece: the outer one first, then any cut-outs (diamond darts and other holes). */
export const rings = piece => [piece.pts, ...(piece.cuts || [])];

/** Indices of the corner points, in outline order. A piece with no corners gets one at point 0. */
export function corners(piece) {
  const out = [];
  piece.pts.forEach((p, i) => { if (!p.smooth) out.push(i); });
  return out.length ? out : [0];
}

/**
 * The outline broken into sewing edges and into "chains", the straight runs between hard points.
 *
 * A dart or pleat on an edge is three points in a row marked dart: 1, 2, 3 (mouth, tip, mouth).
 * Its two legs are edges of their own (sewn to each other), and the edge it sits on carries on
 * across the mouth as if the dart were already closed, so it can still be sewn as one edge.
 */
function structure(piece) {
  const edgeList = [], chains = [];
  rings(piece).forEach((pts, r) => {
    const n = pts.length, role = new Array(n).fill(0);
    if (n >= 5) for (let i = 0; i < n; i++) if (pts[i].dart === 1 && pts[(i + 1) % n].dart === 2 && pts[(i + 2) % n].dart === 3) { role[i] = 1; role[(i + 1) % n] = 2; role[(i + 2) % n] = 3; }
    let cs = [];
    for (let i = 0; i < n; i++) if (!pts[i].smooth && !role[i]) cs.push(i);
    if (!cs.length) cs = [Math.max(0, role.indexOf(0))];
    const run = (i, poly) => { const a = pts[i], b = pts[(i + 1) % n], steps = a.c ? 20 : 1; for (let s = 1; s <= steps; s++) poly.push(curvePoint(a, b, s / steps)); };
    const len = poly => { let L = 0; for (let j = 1; j < poly.length; j++) L += Math.hypot(poly[j][0] - poly[j - 1][0], poly[j][1] - poly[j - 1][1]); return L; };
    cs.forEach((start, k) => {
      const end = cs[(k + 1) % cs.length], p = pts[start];
      const edge = { id: p.id, ring: r, name: p.en || (r ? 'dart' : `edge ${k + 1}`), from: start, to: end, poly: [], length: 0, gather: p.g > 0 && p.g < 1 ? p.g : null, hold: !!p.hd, chains: [] };
      let part = [[p.x, p.y]], i = start, guard = 0;
      const closePart = () => { const c = { edge: edge.id, ring: r, poly: part, length: len(part) }; chains.push(c); edge.chains.push(c); edge.poly.push(...part); edge.length += c.length; };
      do {
        if (role[i] === 1) {
          closePart();
          for (let leg = 0; leg < 2; leg++) {
            const j = (i + leg) % n, poly = [[pts[j].x, pts[j].y]]; run(j, poly);
            const c = { edge: pts[j].id, ring: r, poly, length: len(poly) };
            chains.push(c);
            edgeList.push({ id: pts[j].id, ring: r, name: 'dart', dart: true, from: j, to: (j + 1) % n, poly, length: c.length, sew: c.length, gather: null, chains: [c] });
          }
          i = (i + 2) % n; part = [[pts[i].x, pts[i].y]];
        } else { run(i, part); i = (i + 1) % n; }
      } while (i !== end && ++guard < 5000);
      closePart();
      // Pleats take up the whole edge: n of them, each showing w cm, the rest folded under.
      const pl = p.pl;
      if (pl && edge.chains.length === 1 && pl.n >= 1 && pl.w > 0 && pl.n * (pl.w + 0.4) <= edge.length) { edge.pleat = { n: pl.n, w: pl.w, fold: edge.length / pl.n - pl.w }; edge.gather = null; }
      edge.sew = edge.pleat ? pl.n * pl.w : edge.length;
      edgeList.push(edge);
    });
  });
  return { edges: edgeList, chains };
}

/** The sewing edges of a piece: { id (start point id), ring, name, from, to, poly: [[x,y]...], length, sew (length once pleated), gather, pleat?, dart? }. */
export function edges(piece) { return structure(piece).edges; }

/** The sewing edge that the stretch of outline leaving point i of a ring belongs to, and the indices of its points. */
export function edgeAt(piece, ring, i) {
  const es = edges(piece).filter(e => e.ring === ring), n = rings(piece)[ring].length;
  const walk = e => { const idx = [e.from]; let j = e.from; do { j = (j + 1) % n; idx.push(j); } while (j !== e.to && idx.length <= n); return idx; };
  const leg = es.find(e => e.dart && e.from === i);
  if (leg) return { edge: leg, idx: [leg.from, leg.to] };
  for (const e of es) { if (e.dart) continue; const idx = walk(e); if (idx.slice(0, -1).includes(i)) return { edge: e, idx: e.from === e.to ? idx.slice(0, -1) : idx }; }
  return null;
}

export function edgeById(piece, id) { return edges(piece).find(e => e.id === id); }

/** SVG path data for the whole piece (outline and cut-outs), or for one stretch of one outline. */
export function pathData(piece, from = null, to = null, ring = 0) {
  if (from === null) return rings(piece).map((_, r) => pathData(piece, 0, null, r)).join('');
  const pts = rings(piece)[ring], n = pts.length, f = v => +v.toFixed(2);
  let d = `M${f(pts[from].x)} ${f(pts[from].y)}`, i = from;
  const end = to === null ? from : to;
  do {
    const a = pts[i], b = pts[(i + 1) % n];
    if (!a.c) d += `L${f(b.x)} ${f(b.y)}`;
    else if (a.c.length === 2) d += `Q${f(a.c[0])} ${f(a.c[1])} ${f(b.x)} ${f(b.y)}`;
    else d += `C${f(a.c[0])} ${f(a.c[1])} ${f(a.c[2])} ${f(a.c[3])} ${f(b.x)} ${f(b.y)}`;
    i = (i + 1) % n;
  } while (i !== end);
  return to === null ? d + 'Z' : d;
}

export function bounds(piece) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of edges(piece)) for (const [x, y] of e.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

function resample(poly, n) {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = cum[cum.length - 1], out = [poly[0]];
  let j = 1;
  for (let k = 1; k < n; k++) {
    const s = total * k / n;
    while (j < cum.length - 1 && cum[j] < s) j++;
    const t = (s - cum[j - 1]) / Math.max(1e-9, cum[j] - cum[j - 1]);
    out.push([poly[j - 1][0] + (poly[j][0] - poly[j - 1][0]) * t, poly[j - 1][1] + (poly[j][1] - poly[j - 1][1]) * t]);
  }
  out.push(poly[poly.length - 1]);
  return out;
}

/** The point of a polyline at a distance along it, and the direction it runs there: [x, y, dx, dy]. */
export function alongPoly(poly, arc) {
  for (let i = 1; i < poly.length; i++) {
    const ex = poly[i][0] - poly[i - 1][0], ey = poly[i][1] - poly[i - 1][1], l = Math.hypot(ex, ey);
    if (arc <= l || i === poly.length - 1) { const t = l ? Math.max(0, Math.min(1, arc / l)) : 0; return [poly[i - 1][0] + ex * t, poly[i - 1][1] + ey * t, l ? ex / l : 1, l ? ey / l : 0]; }
    arc -= l;
  }
  return [poly[0][0], poly[0][1], 1, 0];
}

/**
 * Where the mesh points of a pleated edge go, and which of them are sewn to each other.
 * Each pleat is a stretch of w cm that shows, then a fold of fabric laid back under it (knife pleats,
 * all lying the same way). Returns, per point along the edge: `arcs` (distance along the flat edge)
 * and `s` (place along the finished, pleated edge; one more entry for the far end), plus `joins`
 * (pairs of indices that end up at the same place) and `proud` (the points inside the folds).
 */
export function pleatLayout(L, n, w, h) {
  const P = L / n, u = P - w, c = Math.max(1, Math.round(u / 2 / h)), d = u / 2 / c;
  const arcs = [], s = [], joins = [], proud = [], creases = [];
  for (let k = 0; k < n; k++) {
    const base = k * P, at = new Map(); // steps back from the fold -> the point of the showing part there
    at.set(Math.round(w / d), Math.abs(Math.round(w / d) * d - w) < 1e-6 ? arcs.length : -1);
    arcs.push(base); s.push(k * w);
    for (let j = Math.floor(w / d + 1e-6); j >= 0; j--) {
      const off = w - j * d;
      if (j && off < d * 0.35) continue;
      at.set(j, arcs.length); arcs.push(base + off); s.push(k * w + off);
    }
    const start = at.get(0), first = arcs.length;
    for (let i = 1; i < 2 * c; i++) { arcs.push(base + w + i * d); s.push((k + 1) * w - Math.min(i, 2 * c - i) * d); proud.push(arcs.length - 1); }
    joins.push([start, arcs.length]); creases.push(start, first + c - 1);
    for (let i = 1; i <= c; i++) {
      if (i < c) joins.push([first + i - 1, first + 2 * c - i - 1]);
      if (at.get(i) >= 0) joins.push([first + i - 1, at.get(i)]);
    }
  }
  s.push(n * w);
  return { arcs, s, joins, proud, creases };
}

function inside(x, y, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function distToRing(x, y, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], ex = b[0] - a[0], ey = b[1] - a[1];
    let t = ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    best = Math.min(best, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t));
  }
  return best;
}

/** Is a point (in the piece's own coordinates) on the fabric: inside the outline and not in a cut-out? */
export function onFabric(piece, x, y) {
  const loops = rings(piece).map(() => []);
  for (const c of structure(piece).chains) loops[c.ring].push(...c.poly);
  return loops.every((l, r) => inside(x, y, l) === (r === 0));
}

/**
 * Triangulate a piece with roughly `h` cm between vertices.
 * `segs` maps an edge id to a forced number of segments (so two sewn edges match up).
 * Returns { xy, tris, rim: { [edgeId]: vertex ids along the edge }, cords: [vertex ids along each drawstring],
 *   pleats: [{ edge, s: place of each rim vertex along the pleated edge, pairs: [vertex ids sewn together], proud }] }.
 */
export function meshPiece(piece, h, segs = {}) {
  const { edges: es, chains } = structure(piece), byId = new Map(es.map(e => [e.id, e]));
  // How many segments each chain gets. An edge split by darts shares its count out between its parts.
  const lays = new Map();
  for (const e of es) {
    if (e.pleat) { const lay = pleatLayout(e.length, e.pleat.n, e.pleat.w, h); lays.set(e.id, lay); e.chains[0].arcs = lay.arcs; e.chains[0].n = lay.arcs.length; continue; }
    const N = Math.max(e.chains.length, segs[e.id] || Math.round(e.length / h));
    let left = N;
    e.chains.forEach((c, k) => { const rest = e.chains.length - 1 - k; c.n = rest ? Math.max(1, Math.min(left - rest, Math.round(N * c.length / (e.length || 1)))) : left; left -= c.n; });
  }
  const pts = [], loops = rings(piece).map(() => []), next = [];
  for (const c of chains) {
    const smp = c.arcs ? c.arcs.map(a => alongPoly(c.poly, a)) : resample(c.poly, c.n); c.ids = [];
    for (let k = 0; k < c.n; k++) { c.ids.push(pts.length); loops[c.ring].push(pts.length); pts.push([smp[k][0], smp[k][1]]); }
  }
  for (const l of loops) l.forEach((v, k) => { next[v] = l[(k + 1) % l.length]; });
  const rim = {};
  for (const e of es) rim[e.id] = e.chains.flatMap(c => [...c.ids, next[c.ids[c.ids.length - 1]]]);
  // where an edge carries on past a dart, the place in its rim where each further stretch starts
  const gaps = {};
  for (const e of es) if (e.chains.length > 1) { gaps[e.id] = new Set(); let n = 0; for (const c of e.chains) { if (n) gaps[e.id].add(n); n += c.ids.length + 1; } }
  const pleats = [];
  for (const [id, lay] of lays) { const r = rim[id]; pleats.push({ edge: id, s: lay.s, pairs: lay.joins.flatMap(([i, j]) => [r[i], r[j]]), proud: lay.proud.map(i => r[i]) }); }
  const nRim = pts.length, polys = loops.map(l => l.map(v => pts[v]));
  const fabric = (x, y) => polys.every((l, r) => inside(x, y, l) === (r === 0));
  const edgeDist = (x, y) => Math.min(...polys.map(l => distToRing(x, y, l)));

  // Drawstrings: a row of vertices along each line, so the cloth can be pulled in along it.
  const cords = [], cordSegs = [];
  // Pleats: a column of points down each crease, so the cloth has lines to fold along. The creases
  // run square to the pleated edge, right through the piece.
  let folding = null;
  for (const [id, lay] of lays) {
    const e = byId.get(id), a = e.poly[0], b = e.poly[e.poly.length - 1], cl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / cl, uy = (b[1] - a[1]) / cl;
    const mid = alongPoly(e.poly, e.length / 2), sgn = fabric(mid[0] - uy * 0.5, mid[1] + ux * 0.5) ? 1 : -1, nx = -uy * sgn, ny = ux * sgn, step = h * 0.8;
    for (const i of lay.creases) {
      const [x, y] = alongPoly(e.poly, lay.arcs[i]);
      let reach = 0;
      for (let k = 1; k < 400; k++) { const px = x + nx * k * step, py = y + ny * k * step; if (!fabric(px, py)) break; if (edgeDist(px, py) < h * 0.5) continue; pts.push([px, py]); reach = k * step; }
      if (reach) cordSegs.push([[x, y], [x + nx * reach, y + ny * reach]]);
    }
    // How the piece folds up along this edge: places along the edge direction, and where each lands once pleated.
    if (!folding) {
      const at = arc => { const q = alongPoly(e.poly, arc); return (q[0] - a[0]) * ux + (q[1] - a[1]) * uy; };
      const { n, w, fold } = e.pleat, P = e.length / n, stops = [];
      for (let k = 0; k < n; k++) stops.push([at(k * P), k * w, 0], [at(k * P + w), (k + 1) * w, 1], [at(k * P + w + fold / 2), (k + 1) * w - fold / 2, 2]);
      stops.push([at(e.length), n * w, 0]);
      folding = { a, ux, uy, stops, shift: (stops[stops.length - 1][0] - n * w) / 2 };
    }
  }
  for (const cd of piece.cords || []) {
    const [ax, ay] = cd.a, [bx, by] = cd.b, L = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(L / h));
    let chain = [];
    for (let k = 0; k <= n; k++) {
      const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n;
      if (fabric(x, y) && edgeDist(x, y) > h * 0.5) { chain.push(pts.length); pts.push([x, y]); }
      else if (chain.length) break; // a drawstring stops at the first edge or cut it meets
    }
    cords.push(chain); cordSegs.push([[ax, ay], [bx, by]]);
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of polys[0]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const rowH = h * 0.866;
  for (let r = 0, y = y0 + rowH * 0.5; y < y1; y += rowH, r++) {
    for (let x = x0 + (r % 2 ? h * 0.5 : h * 0.25); x < x1; x += h) {
      if (fabric(x, y) && edgeDist(x, y) > h * 0.55 && cordSegs.every(sg => distToRing(x, y, sg) > h * 0.6)) pts.push([x, y]);
    }
  }
  const flat = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => { flat[i * 2] = p[0]; flat[i * 2 + 1] = p[1]; });
  const tri = new Delaunator(flat).triangles, keep = [];
  // A side of a triangle may not cross open air: a notch, a dart or a cut-out.
  const sideOk = (i, j) => (i < nRim && j < nRim && (next[i] === j || next[j] === i)) || fabric((pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2);
  for (let t = 0; t < tri.length; t += 3) {
    const ia = tri[t], ib = tri[t + 1], ic = tri[t + 2], a = pts[ia], b = pts[ib], c = pts[ic];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (area < h * h * 0.002) continue;
    if (fabric((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3) && sideOk(ia, ib) && sideOk(ib, ic) && sideOk(ic, ia)) keep.push(ia, ib, ic);
  }
  const out = { xy: new Float32Array(flat), tris: new Uint32Array(keep), rim, gaps, cords, pleats };
  if (folding) {
    // The piece as it starts out on the body: already folded into its pleats.
    const { a, ux, uy, stops, shift } = folding, last = stops.length - 1;
    out.folded = new Float32Array(flat.length); out.layer = new Uint8Array(pts.length);
    pts.forEach((p, i) => {
      const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
      let s, layer = 0;
      if (t <= stops[0][0]) s = t - stops[0][0];
      else if (t >= stops[last][0]) s = stops[last][1] + t - stops[last][0];
      else { let j = 0; while (stops[j + 1][0] < t) j++; const A = stops[j], B = stops[j + 1]; s = A[1] + (B[1] - A[1]) * (t - A[0]) / (B[0] - A[0] || 1); layer = A[2]; }
      const move = s + stops[0][0] + shift - t;
      out.folded[i * 2] = p[0] + ux * move; out.folded[i * 2 + 1] = p[1] + uy * move; out.layer[i] = layer;
    });
  }
  return out;
}

// ---------- starter pieces, drafted from the current body's measurements ----------

const P = (x, y, extra) => ({ x, y, ...extra });
const finish = (name, color, pts) => ({ id: uid('p'), name, color, pos: { x: 0, y: 0 }, placement: null, pts: pts.map((p, i) => ({ id: i + 1, ...p })), nextPt: pts.length + 1 });

function bodice(m, back) {
  const q = (m.bust + 6) / 4, wq = (m.waist + 6) / 4, nw = m.neck / 6 + 1, nd = back ? 2.5 : m.neck / 6 + 2.5;
  const sw = m.shoulderWidth / 2, sl = m.shoulderSlope + 0.5, ah = m.shoulderToBust * 0.95 + 2, len = m.shoulderToBust + m.bustToWaist + (back ? 0 : 1.5);
  const scoop = back ? 1.5 : 3;
  return finish(back ? 'Back bodice' : 'Front bodice', back ? PIECE_COLORS[1] : PIECE_COLORS[0], [
    P(-nw, 0, { c: [0, nd * 2], en: 'neckline' }),
    P(nw, 0, { en: 'shoulder' }),
    P(sw, sl, { c: [sw - scoop, ah - 1], en: 'armhole' }),
    P(q, ah, { en: 'side seam' }),
    P(wq, len, { en: 'waist' }),
    P(-wq, len, { en: 'side seam' }),
    P(-q, ah, { c: [-(sw - scoop), ah - 1], en: 'armhole' }),
    P(-sw, sl, { en: 'shoulder' }),
  ]);
}

function sleeve(m) {
  const arm = m.upperArm || 0.3 * m.bust, hw = (arm + 6) / 2, wr = (0.17 * m.bust + 13) / 2;
  const front = edges(bodice(m, false)).find(e => e.name === 'armhole').length, back = edges(bodice(m, true)).find(e => e.name === 'armhole').length;
  const ahLen = (front + back) / 2;
  const ch = Math.sqrt(Math.max(36, (0.95 * ahLen) ** 2 - hw * hw)), len = ch + m.armLength * 0.86;
  return finish('Sleeve', PIECE_COLORS[2], [
    P(0, 0, { c: [hw * 0.62, ch * 0.08], en: 'cap' }),
    P(hw, ch, { en: 'underarm' }),
    P(wr, len, { en: 'cuff' }),
    P(-wr, len, { en: 'underarm' }),
    P(-hw, ch, { c: [-hw * 0.62, ch * 0.08], en: 'cap' }),
  ]);
}

/** A copy of a piece flipped left to right, for the other side of the body. */
export function mirrored(piece) {
  const b = bounds(piece), fx = x => 2 * b.cx - x;
  const copy = JSON.parse(JSON.stringify(piece));
  copy.id = uid('p');
  copy.name = /left/i.test(piece.name) ? piece.name.replace(/left/i, s => s[0] === 'L' ? 'Right' : 'right') : /right/i.test(piece.name) ? piece.name.replace(/right/i, s => s[0] === 'R' ? 'Left' : 'left') : `${piece.name} (mirror)`;
  for (const pts of rings(copy)) for (const p of pts) { p.x = fx(p.x); if (p.dr != null) p.dr = (180 - p.dr) % 180; if (p.c) for (let i = 0; i < p.c.length; i += 2) p.c[i] = fx(p.c[i]); }
  for (const c of copy.cords || []) { c.a[0] = fx(c.a[0]); c.b[0] = fx(c.b[0]); }
  return copy;
}

function skirt(m) {
  const ww = (m.waist + 2) / 4, hw = (m.hip + 6) / 4, hd = m.waistToHip, len = Math.max(hd + 8, m.waistToKnee - 6);
  const hem = hw + (len - hd) * 0.14;
  return finish('Skirt panel', PIECE_COLORS[3], [
    P(-ww, 0, { c: [0, 1.4], en: 'waist' }),
    P(ww, 0, { c: [hw + 1.2, hd * 0.75], en: 'side seam' }),
    P(hem, len, { en: 'hem' }),
    P(-hem, len, { c: [-(hw + 1.2), hd * 0.75], en: 'side seam' }),
  ]);
}

// The blocks in the + Piece menu are Aldrich's (blocks.js): the close fitting bodice with its bust and waist darts,
// the one-piece sleeve drafted to that bodice's armscye, and the basic skirt with its waist darts.
const block = (name, color, o, extra = {}) => ({ id: uid('p'), name, color, pos: { x: 0, y: 0 }, placement: null, pts: o.pts, nextPt: o.nextPt || o.pts.length + 1, ...(o.cuts ? { cuts: o.cuts } : {}), ...extra });
const onFold = { fold: { ax: 0, side: -1 } };
export const STARTERS = {
  'front-bodice': { label: 'Front bodice block', make: m => block('Front bodice', PIECE_COLORS[0], blocks.bodice(m).front, onFold) },
  'back-bodice': { label: 'Back bodice block', make: m => block('Back bodice', PIECE_COLORS[1], blocks.bodice(m).back, onFold) },
  sleeve: { label: 'Sleeve block', make: m => block('Sleeve', PIECE_COLORS[2], blocks.sleeve(m, blocks.bodice(m).armhole, { full: true })) },
  skirt: { label: 'Skirt front block', make: m => block('Skirt front', PIECE_COLORS[3], blocks.skirt(m, 'straight', m.waistToKnee - 2).front, onFold) },
  'skirt-back': { label: 'Skirt back block', make: m => block('Skirt back', PIECE_COLORS[6], blocks.skirt(m, 'straight', m.waistToKnee - 2).back, onFold) },
};

/** Lay pieces out on the table so they do not overlap. */
export function tidy(pieces, startX = 0) {
  let x = startX, y = 0, rowH = 0;
  for (const p of pieces) {
    const b = bounds({ ...p, pos: { x: 0, y: 0 } });
    if (x > 0 && x + b.w > 170) { x = 0; y += rowH + 8; rowH = 0; }
    p.pos = { x: x - b.x0, y: y - b.y0 };
    x += b.w + 8; rowH = Math.max(rowH, b.h);
  }
}

/** A complete example: a simple dress, placed and sewn, drafted for the given body. */
export function exampleDress(m) {
  const front = bodice(m, false), back = bodice(m, true), sl = sleeve(m), sr = mirrored(sleeve(m)), sf = skirt(m), sb = skirt(m);
  // bodices and skirt panels are cut on the fold; the right sleeve is the left one mirrored
  for (const p of [front, back, sf, sb]) p.fold = { ax: 0, side: -1 };
  sl.twin = { id: sr.id, ax: 0 }; sr.twin = { id: sl.id, ax: 0 };
  sl.name = 'Left sleeve'; sr.name = 'Right sleeve';
  sf.name = 'Skirt front'; sb.name = 'Skirt back'; sb.color = PIECE_COLORS[6];
  const place = (snap, extra = {}) => ({ snap, du: 0, dv: 0, rot: 0, offset: 3, ...extra });
  front.placement = place('torso-front'); back.placement = place('torso-back');
  sl.placement = place('arm-left'); sr.placement = place('arm-right');
  sf.placement = place('hips-front'); sb.placement = place('hips-back');
  const pieces = [front, back, sl, sr, sf, sb];
  tidy(pieces);
  let n = 0;
  const seam = (a, ea, b, eb) => ({ id: uid('s'), a: { p: a.id, e: ea }, b: { p: b.id, e: eb }, rev: null, color: SEAM_COLORS[n++ % SEAM_COLORS.length] });
  // Point ids: bodice 1 neck, 2 shoulder(R on paper), 3 armhole, 4 side, 5 waist, 6 side, 7 armhole, 8 shoulder.
  const seams = [
    seam(front, 2, back, 8), seam(front, 8, back, 2),
    seam(front, 4, back, 6), seam(front, 6, back, 4),
    seam(sl, 2, sl, 4), seam(sr, 2, sr, 4),
    seam(sl, 5, front, 3), seam(sl, 1, back, 7),
    seam(sr, 5, front, 7), seam(sr, 1, back, 3),
    seam(sf, 2, sb, 4), seam(sf, 4, sb, 2),
    seam(front, 5, sf, 1), seam(back, 5, sb, 1),
  ];
  return { id: uid('g'), name: 'Example dress', fabric: 'cotton', pieces, seams };
}

/** The two sides of a seam, each a list of { p: piece id, e: edge id }. A side can chain several edges end to end. */
export const seamSides = s => [[s.a, ...(s.ax || [])], [s.b, ...(s.bx || [])]];

/** The seams that close a cut-out as a dart: a diamond (4 corners) or an eye shape (2 corners). */
export function cutSeams(piece, r) {
  const es = edges(piece).filter(e => e.ring === r && !e.dart);
  const pair = (a, b) => ({ a: { p: piece.id, e: a.id }, b: { p: piece.id, e: b.id }, rev: true });
  if (es.length === 2) return [pair(es[0], es[1])];
  if (es.length !== 4) return [];
  const c = es.map(e => e.poly[0]), d = (i, j) => Math.hypot(c[i][0] - c[j][0], c[i][1] - c[j][1]);
  // the two tips are the corners furthest apart
  return d(0, 2) >= d(1, 3) ? [pair(es[0], es[3]), pair(es[1], es[2])] : [pair(es[0], es[1]), pair(es[2], es[3])];
}

/** The seams that close every dart of a piece: the two legs of each dart on an edge, and each cut-out that is a dart. */
export function dartSeams(piece) {
  const out = [], pts = piece.pts, n = pts.length;
  for (let i = 0; i < n; i++) if (pts[i].dart === 1 && pts[(i + 1) % n].dart === 2 && pts[(i + 2) % n].dart === 3) out.push({ a: { p: piece.id, e: pts[i].id }, b: { p: piece.id, e: pts[(i + 1) % n].id }, rev: true });
  (piece.cuts || []).forEach((_, k) => out.push(...cutSeams(piece, k + 1)));
  return out;
}
