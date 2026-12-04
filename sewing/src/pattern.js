// Flat pattern pieces: outline geometry, sewing edges, triangulation.
//
// A piece is a closed outline of points in centimetres, y pointing down as on
// screen. Each point may carry the control points of the curve that leaves it:
//   { id, x, y, c?: [x1, y1] | [x1, y1, x2, y2], smooth?: true, en?: 'edge name' }
// A sewing edge runs from one corner to the next; `smooth` points lie inside an edge.

import Delaunator from '../vendor/delaunator.min.js';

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

/** Indices of the corner points, in outline order. A piece with no corners gets one at point 0. */
export function corners(piece) {
  const out = [];
  piece.pts.forEach((p, i) => { if (!p.smooth) out.push(i); });
  return out.length ? out : [0];
}

/** The sewing edges of a piece: { id (start point id), name, from, to, poly: [[x,y]...], length }. */
export function edges(piece) {
  const n = piece.pts.length, cs = corners(piece), out = [];
  cs.forEach((start, k) => {
    const end = cs[(k + 1) % cs.length];
    const poly = [[piece.pts[start].x, piece.pts[start].y]];
    let i = start;
    do {
      const a = piece.pts[i], b = piece.pts[(i + 1) % n], steps = a.c ? 20 : 1;
      for (let s = 1; s <= steps; s++) poly.push(curvePoint(a, b, s / steps));
      i = (i + 1) % n;
    } while (i !== end);
    let length = 0;
    for (let j = 1; j < poly.length; j++) length += Math.hypot(poly[j][0] - poly[j - 1][0], poly[j][1] - poly[j - 1][1]);
    const p = piece.pts[start];
    out.push({ id: p.id, name: p.en || `edge ${k + 1}`, from: start, to: end, poly, length });
  });
  return out;
}

export function edgeById(piece, id) { return edges(piece).find(e => e.id === id); }

/** SVG path data for the whole outline, or for one stretch of it. */
export function pathData(piece, from = 0, to = null) {
  const n = piece.pts.length, f = v => +v.toFixed(2);
  let d = `M${f(piece.pts[from].x)} ${f(piece.pts[from].y)}`, i = from;
  const end = to === null ? from : to;
  do {
    const a = piece.pts[i], b = piece.pts[(i + 1) % n];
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

/**
 * Triangulate a piece with roughly `h` cm between vertices.
 * `segs` maps an edge id to a forced number of segments (so two sewn edges match up).
 * Returns { xy: Float32Array, tris: Uint32Array, rim: { [edgeId]: number[] } }.
 */
export function meshPiece(piece, h, segs = {}) {
  const es = edges(piece), ring = [], rim = {};
  for (const e of es) {
    const n = segs[e.id] || Math.max(1, Math.round(e.length / h));
    const pts = resample(e.poly, n), ids = [];
    for (let k = 0; k < n; k++) { ids.push(ring.length); ring.push(pts[k]); }
    rim[e.id] = ids;
  }
  es.forEach((e, k) => rim[e.id].push(rim[es[(k + 1) % es.length].id][0]));
  const pts = ring.map(p => p.slice());
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const rowH = h * 0.866;
  for (let r = 0, y = y0 + rowH * 0.5; y < y1; y += rowH, r++) {
    for (let x = x0 + (r % 2 ? h * 0.5 : h * 0.25); x < x1; x += h) {
      if (inside(x, y, ring) && distToRing(x, y, ring) > h * 0.55) pts.push([x, y]);
    }
  }
  const flat = new Float64Array(pts.length * 2);
  pts.forEach((p, i) => { flat[i * 2] = p[0]; flat[i * 2 + 1] = p[1]; });
  const tri = new Delaunator(flat).triangles, keep = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = pts[tri[t]], b = pts[tri[t + 1]], c = pts[tri[t + 2]];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (area < h * h * 0.002) continue;
    if (inside((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, ring)) keep.push(tri[t], tri[t + 1], tri[t + 2]);
  }
  return { xy: new Float32Array(flat), tris: new Uint32Array(keep), rim };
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
  for (const p of copy.pts) { p.x = fx(p.x); if (p.c) for (let i = 0; i < p.c.length; i += 2) p.c[i] = fx(p.c[i]); }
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

export const STARTERS = {
  'front-bodice': { label: 'Front bodice', make: m => bodice(m, false) },
  'back-bodice': { label: 'Back bodice', make: m => bodice(m, true) },
  sleeve: { label: 'Sleeve', make: sleeve },
  skirt: { label: 'Skirt panel', make: skirt },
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
  const front = bodice(m, false), back = bodice(m, true), sl = sleeve(m), sr = sleeve(m), sf = skirt(m), sb = skirt(m);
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
    seam(sr, 1, front, 7), seam(sr, 5, back, 3),
    seam(sf, 2, sb, 4), seam(sf, 4, sb, 2),
    seam(front, 5, sf, 1), seam(back, 5, sb, 1),
  ];
  return { id: uid('g'), name: 'Example dress', fabric: 'medium', pieces, seams };
}
