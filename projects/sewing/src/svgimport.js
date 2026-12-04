// Reading pattern pieces out of an SVG file.
// Every closed shape (path, polygon, rect, circle, ellipse) becomes one piece.
// The file is only parsed for geometry; it is never inserted into the page.

import { PIECE_COLORS, uid } from './pattern.js';

const UNIT_CM = { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72, pc: 2.54 / 6, px: 2.54 / 96, '': 2.54 / 96 };
const SKIP = new Set(['defs', 'clipPath', 'mask', 'pattern', 'symbol', 'marker', 'metadata', 'style', 'script', 'text', 'image', 'foreignObject']);

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function parseTransform(str) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, fn, args] of (str || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number), rad = (a[0] || 0) * Math.PI / 180;
    if (fn === 'matrix' && a.length === 6) m = mul(m, a);
    else if (fn === 'translate') m = mul(m, [1, 0, 0, 1, a[0] || 0, a[1] || 0]);
    else if (fn === 'scale') m = mul(m, [a[0], 0, 0, a[1] ?? a[0], 0, 0]);
    else if (fn === 'rotate') {
      const r = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
      m = a.length >= 3 ? mul(mul(mul(m, [1, 0, 0, 1, a[1], a[2]]), r), [1, 0, 0, 1, -a[1], -a[2]]) : mul(m, r);
    } else if (fn === 'skewX') m = mul(m, [1, 0, Math.tan(rad), 1, 0, 0]);
    else if (fn === 'skewY') m = mul(m, [1, Math.tan(rad), 0, 1, 0, 0]);
  }
  return m;
}

/** Path data -> subpaths of absolute segments: { start: [x,y], segs: [{ c: null | number[], to: [x,y] }], closed }. */
function parsePath(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const subs = []; let cur = null, i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lastC = null, lastQ = null;
  const num = () => parseFloat(tokens[i++]);
  const flag = () => { // arc flags may be written without separators ("a1 1 0 01 2 2")
    const t = tokens[i];
    if (t.length > 1 && /^[01]/.test(t)) { tokens[i] = t.slice(1); return +t[0]; }
    i++; return +t;
  };
  const line = (nx, ny) => { cur.segs.push({ c: null, to: [nx, ny] }); x = nx; y = ny; lastC = lastQ = null; };
  const cubic = (x1, y1, x2, y2, nx, ny) => { cur.segs.push({ c: [x1, y1, x2, y2], to: [nx, ny] }); lastC = [x2, y2]; lastQ = null; x = nx; y = ny; };
  const quad = (x1, y1, nx, ny) => { cur.segs.push({ c: [x1, y1], to: [nx, ny] }); lastQ = [x1, y1]; lastC = null; x = nx; y = ny; };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; cur = { start: [x, y], segs: [], closed: false }; subs.push(cur); lastC = lastQ = null; break;
      case 'L': line(ox + num(), oy + num()); break;
      case 'H': line(ox + num(), y); break;
      case 'V': line(x, oy + num()); break;
      case 'C': cubic(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 'S': { const r = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y]; cubic(r[0], r[1], ox + num(), oy + num(), ox + num(), oy + num()); break; }
      case 'Q': quad(ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 'T': { const r = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y]; quad(r[0], r[1], ox + num(), oy + num()); break; }
      case 'A': { const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), nx = ox + num(), ny = oy + num(); for (const s of arcToCubics(x, y, rx, ry, rot, large, sweep, nx, ny)) cubic(...s); x = nx; y = ny; lastC = null; break; }
      case 'Z': if (cur) { if (Math.hypot(x - sx, y - sy) > 1e-6) line(sx, sy); cur.closed = true; x = sx; y = sy; cur = { start: [x, y], segs: [], closed: false }; subs.push(cur); } break;
      default: i++; // unknown command: skip a token rather than loop forever
    }
    if (!cur) { cur = { start: [x, y], segs: [], closed: false }; subs.push(cur); }
  }
  return subs.filter(s => s.segs.length >= 2);
}

function arcToCubics(x1, y1, rx, ry, rotDeg, large, sweep, x2, y2) {
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = rotDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = cp * dx + sp * dy, yp = -sp * dx + cp * dy;
  const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = large === sweep ? -1 : 1;
  const co = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp) / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = co * rx * yp / ry, cyp = -co * ry * xp / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), step = dt / n, k = 4 / 3 * Math.tan(step / 4), out = [];
  const pt = t => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const der = t => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  for (let j = 0; j < n; j++) {
    const a = t1 + j * step, b = a + step, p0 = pt(a), p1 = pt(b), d0 = der(a), d1 = der(b);
    out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], p1[0], p1[1]]);
  }
  return out;
}

function shapeToPath(el) {
  const n = k => parseFloat(el.getAttribute(k)) || 0;
  switch (el.localName) {
    case 'path': return el.getAttribute('d') || '';
    case 'polygon': case 'polyline': { const p = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); let d = ''; for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]}`; return d + 'Z'; }
    case 'rect': { const x = n('x'), y = n('y'), w = n('width'), h = n('height'); return w && h ? `M${x} ${y}H${x + w}V${y + h}H${x}Z` : ''; }
    case 'circle': case 'ellipse': { const cx = n('cx'), cy = n('cy'), rx = n('r') || n('rx'), ry = n('r') || n('ry'); return rx && ry ? `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z` : ''; }
    default: return '';
  }
}

/** Douglas-Peucker on an index range of a closed ring of straight points. */
function simplify(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = 0, at = -1;
    const ex = pts[b][0] - pts[a][0], ey = pts[b][1] - pts[a][1], el = Math.hypot(ex, ey) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - pts[a][0]) * ey - (pts[i][1] - pts[a][1]) * ex) / el; if (d > worst) { worst = d; at = i; } }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Parse SVG text. Returns { pieces, width, height } in centimetres as the file
 * declares them; the caller confirms the real size with the user.
 */
export function importSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'svg' || doc.querySelector('parsererror')) throw new Error('That file is not a readable SVG.');
  // Document scale: physical width against the viewBox width.
  let unit = UNIT_CM.px;
  const wAttr = /^([\d.]+)\s*([a-z%]*)$/i.exec((root.getAttribute('width') || '').trim()), vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (wAttr && UNIT_CM[wAttr[2].toLowerCase()] !== undefined) {
    const cm = parseFloat(wAttr[1]) * UNIT_CM[wAttr[2].toLowerCase()];
    unit = vb.length === 4 && vb[2] > 0 ? cm / vb[2] : UNIT_CM[wAttr[2].toLowerCase()];
  }
  const shapes = [];
  const walk = (el, m) => {
    if (SKIP.has(el.localName) || el.getAttribute('display') === 'none') return;
    const t = mul(m, parseTransform(el.getAttribute('transform')));
    const d = shapeToPath(el);
    if (d) {
      const name = el.getAttribute('inkscape:label') || el.querySelector(':scope > title')?.textContent || el.getAttribute('id') || '';
      for (const sub of parsePath(d)) shapes.push({ sub, t, name });
    }
    for (const c of el.children) walk(c, t);
  };
  walk(root, [unit, 0, 0, unit, 0, 0]);

  const pieces = [];
  for (const { sub, t, name } of shapes) {
    let pts = [], prev = apply(t, sub.start[0], sub.start[1]);
    for (const s of sub.segs) {
      const to = apply(t, s.to[0], s.to[1]);
      const c = s.c ? s.c.flatMap((_, i, a) => i % 2 ? [] : apply(t, a[i], a[i + 1])) : null;
      if (Math.hypot(to[0] - prev[0], to[1] - prev[1]) > 1e-4 || c) pts.push({ x: prev[0], y: prev[1], c, to });
      prev = to;
    }
    // close an open outline with a straight edge
    if (pts.length && Math.hypot(prev[0] - pts[0].x, prev[1] - pts[0].y) > 1e-3) pts.push({ x: prev[0], y: prev[1], c: null, to: [pts[0].x, pts[0].y] });
    if (pts.length < 2) continue;
    if (pts.length > 60 && pts.every(p => !p.c)) {
      const ring = pts.map(p => [p.x, p.y]); ring.push(ring[0]);
      const s = simplify(ring, 0.06); s.pop();
      pts = s.map((p, i) => ({ x: p[0], y: p[1], c: null, to: s[(i + 1) % s.length] }));
    }
    if (pts.length < 2 || (pts.length === 2 && pts.every(p => !p.c))) continue;
    // A joint is a corner when the outline turns sharply there; otherwise it is a smooth point inside an edge.
    const n = pts.length;
    const out = pts.map((p, i) => {
      const q = pts[(i - 1 + n) % n];
      const tin = q.c ? [p.x - q.c[q.c.length - 2], p.y - q.c[q.c.length - 1]] : [p.x - q.x, p.y - q.y];
      const tout = p.c ? [p.c[0] - p.x, p.c[1] - p.y] : [p.to[0] - p.x, p.to[1] - p.y];
      const turn = Math.abs(Math.atan2(tin[0] * tout[1] - tin[1] * tout[0], tin[0] * tout[0] + tin[1] * tout[1]));
      const o = { x: p.x, y: p.y };
      if (p.c) o.c = p.c;
      if (turn < 0.42 && n > 3) o.smooth = true;
      return o;
    });
    if (out.every(p => p.smooth)) delete out[0].smooth;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of out) for (let i = -2; i < (p.c ? p.c.length : 0); i += 2) { const x = i < 0 ? p.x : p.c[i], y = i < 0 ? p.y : p.c[i + 1]; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) continue;
    pieces.push({
      id: uid('p'), name: name.trim().slice(0, 40) || `Piece ${pieces.length + 1}`, color: PIECE_COLORS[pieces.length % PIECE_COLORS.length],
      pos: { x: 0, y: 0 }, placement: null, w: x1 - x0, h: y1 - y0,
      pts: out.map((p, i) => ({ id: i + 1, ...p })), nextPt: out.length + 1,
    });
  }
  if (!pieces.length) throw new Error('No closed shapes were found in that SVG.');
  // Drop a page-sized frame if the file has one around everything else.
  if (pieces.length > 1) {
    const big = pieces.reduce((a, b) => (a.w * a.h > b.w * b.h ? a : b));
    // A frame is an upright rectangle whose contents fill a good part of it; a rectangle with only a small dart inside is a piece.
    const upright = big.pts.length === 4 && big.pts.every((p, i) => { const q = big.pts[(i + 1) % 4]; return !p.c && (Math.abs(p.x - q.x) < 1e-3 || Math.abs(p.y - q.y) < 1e-3); });
    const rest = pieces.reduce((sum, p) => sum + (p === big ? 0 : p.w * p.h), 0);
    if (upright && rest > big.w * big.h * 0.2 && pieces.every(p => p === big || p.w * p.h < big.w * big.h * 0.6)) pieces.splice(pieces.indexOf(big), 1);
  }
  // A closed shape drawn inside another one is a cut in it: a diamond dart, an eyelet, a slot.
  const poly = p => p.pts.map(q => [q.x, q.y]);
  const within = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const byArea = pieces.slice().sort((a, b) => a.w * a.h - b.w * b.h), gone = new Set();
  for (const small of byArea) {
    const host = byArea.find(p => p !== small && !gone.has(p) && p.w * p.h > small.w * small.h && small.pts.every(q => within(q.x, q.y, poly(p))));
    if (!host) continue;
    (host.cuts ||= []).push(small.pts.map(q => ({ ...q, id: host.nextPt++ })));
    gone.add(small);
  }
  return pieces.filter(p => !gone.has(p));
}

/** Scale pieces in place by k (about the origin). */
export function scalePieces(pieces, k) {
  for (const p of pieces) {
    p.w *= k; p.h *= k;
    for (const q of [p.pts, ...(p.cuts || [])].flat()) { q.x *= k; q.y *= k; if (q.c) q.c = q.c.map(v => v * k); }
  }
}
