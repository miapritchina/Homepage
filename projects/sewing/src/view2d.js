// The 2D side: pattern pieces laid flat on a cutting-mat grid (10 cm squares).
// Pan with one finger on the mat, pinch to zoom. What a tap or drag on a piece
// does depends on the tool: Move, Shape (edit points and edges, cut, glue), Sew
// (join edges), or drawing a new piece corner by corner.

import { PRINTS, printOf, svgPrint } from './prints.js';
import { cornerAt, cutMate, dartStart, diamond, foldDir, nearestOnRing, onFoldLine, pivotDart } from './surgery.js';
import { alongPoly, bounds, edgeAt, edges, onFabric, pathData, rings, seamSides } from './pattern.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createView2D(app, svg) {
  const view = { x: -15, y: -15, k: 4 };
  const size = () => svg.getBoundingClientRect();
  const toWorld = e => { const r = size(); return [view.x + (e.clientX - r.left) / view.k, view.y + (e.clientY - r.top) / view.k]; };

  function fit() {
    const r = size(), ps = app.doc.garment.pieces;
    if (!r.width || !ps.length) { view.x = -15; view.y = -25; view.k = Math.max(2, Math.min(5, r.width / 160 || 4)); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of ps) { const b = bounds(p); x0 = Math.min(x0, b.x0 + p.pos.x); y0 = Math.min(y0, b.y0 + p.pos.y); x1 = Math.max(x1, b.x1 + p.pos.x); y1 = Math.max(y1, b.y1 + p.pos.y); }
    const padTop = 104, padBottom = 84, pad = 24;
    view.k = Math.max(0.8, Math.min(9, Math.min((r.width - pad * 2) / (x1 - x0), (r.height - padTop - padBottom) / (y1 - y0))));
    view.x = (x0 + x1) / 2 - r.width / 2 / view.k;
    view.y = y0 - padTop / view.k;
  }

  function render() {
    const r = size();
    if (!r.width) return;
    const k = view.k, px = n => +(n / k).toFixed(3), g = app.doc.garment, f = v => +v.toFixed(2);
    svg.setAttribute('viewBox', `${f(view.x)} ${f(view.y)} ${f(r.width / k)} ${f(r.height / k)}`);
    const gx = Math.floor(view.x / 10) * 10, gy = Math.floor(view.y / 10) * 10;
    let h = `<defs>
      <pattern id="g1" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" class="grid1" stroke-width="${px(1)}"/></pattern>
      <pattern id="g10" width="10" height="10" patternUnits="userSpaceOnUse">${k > 5 ? '<rect width="10" height="10" fill="url(#g1)"/>' : ''}<path d="M10 0H0V10" class="grid10" stroke-width="${px(1)}"/></pattern>
    </defs><rect x="${gx}" y="${gy}" width="${Math.ceil(r.width / k / 10 + 2) * 10}" height="${Math.ceil(r.height / k / 10 + 2) * 10}" fill="url(#g10)"/>`;

    const seamOf = new Map(); // "pieceId:edgeId" -> { seam, n }
    g.seams.forEach((s, i) => { for (const e of seamSides(s).flat()) seamOf.set(`${e.p}:${e.e}`, { seam: s, n: i + 1 }); });
    const picking = app.tool === 'sew' || app.mode === 'glue', slashing = app.mode === 'cut' || app.mode === 'spread';
    const order = g.pieces.slice().sort((a, b) => (a.id === app.sel.piece) - (b.id === app.sel.piece));
    for (const p of order) {
      const sel = p.id === app.sel.piece, es = edges(p), b = bounds(p);
      h += `<g transform="translate(${f(p.pos.x)} ${f(p.pos.y)})">`;
      const pr = printOf(p);
      if (pr) h += `<pattern id="pr-${p.id}" width="${PRINTS[pr].size}" height="${PRINTS[pr].size}" patternUnits="userSpaceOnUse">${svgPrint(pr, esc(p.color))}</pattern>`;
      h += `<path class="piece${sel ? ' sel' : ''}${p.placement ? ' placed' : ''}" d="${pathData(p)}" fill-rule="evenodd" fill="${pr ? `url(#pr-${p.id})` : esc(p.color)}" stroke-width="${px(sel ? 2 : 1.25)}" data-h="piece" data-piece="${p.id}"/>`;
      const fs = px(12);
      const roomy = b.w * k > p.name.length * 7.6 + 8;
      if (p.fold) {
        const [qx, qy] = p.fold.u ? p.fold.p : [p.fold.ax, b.cy], [vx, vy] = p.fold.u || [0, 1], r = Math.hypot(b.w, b.h) / 2 + px(8), t0 = (b.cx - qx) * vx + (b.cy - qy) * vy;
        h += `<line class="foldline" x1="${f(qx + vx * (t0 - r))}" y1="${f(qy + vy * (t0 - r))}" x2="${f(qx + vx * (t0 + r))}" y2="${f(qy + vy * (t0 + r))}" stroke-width="${px(1.2)}" stroke-dasharray="${px(9)} ${px(3)} ${px(2)} ${px(3)}"/>`;
      }
      if (roomy || sel) h += `<text class="label" x="${f(b.cx)}" y="${f(b.cy)}" font-size="${fs}">${esc(p.name)}</text>`;
      if (p.placement && roomy) h += `<text class="label sub" x="${f(b.cx)}" y="${f(b.cy + fs * 1.35)}" font-size="${px(10)}">on ${esc(app.snapLabel(p.placement.snap))}</text>`;
      for (const e of es) {
        // the darts along an edge have seams of their own: the edge is drawn in the stretches between them
        const d = e.chains.length > 1 ? e.chains.map(c => 'M' + c.poly.map(q => f(q[0]) + ' ' + f(q[1])).join('L')).join('') : pathData(p, e.from, e.to, e.ring), so = seamOf.get(`${p.id}:${e.id}`), pull = e.gather || (so && so.seam.g > 0 && so.seam.g < 1 ? so.seam.g : null);
        const pend = app.pendingEdge && app.pendingEdge.p === p.id && app.pendingEdge.e === e.id;
        if (so) {
          const on = app.sel.seam === so.seam.id, mid = e.poly[e.poly.length >> 1];
          h += `<path class="seam${on ? ' on' : ''}" d="${d}" stroke="${esc(so.seam.color)}" stroke-width="${px(on ? 7 : 4)}"/>`;
          if (k > 2.4) h += `<circle class="seam-n" cx="${f(mid[0])}" cy="${f(mid[1])}" r="${px(8)}" fill="${esc(so.seam.color)}"/><text class="seam-t" x="${f(mid[0])}" y="${f(mid[1])}" font-size="${px(10)}">${so.n}</text>`;
        }
        if (pull) {
          const q = e.poly[Math.max(1, e.poly.length >> 2)];
          h += `<path class="gather" d="${d}" stroke-width="${px(9)}" stroke-dasharray="${px(2)} ${px(5)}"/>`;
          if (k > 2.4) h += `<text class="label sub gather-t" x="${f(q[0])}" y="${f(q[1])}" font-size="${px(10)}">drawstring, ${esc(app.fmt(e.length * pull))}</text>`;
        }
        if (e.pleat || (sel && app.tool === 'edit' && !e.dart && !app.mode)) {
          // which way is into the fabric, seen from the middle of this edge
          const m = alongPoly(e.poly, e.length / 2), into = onFabric(p, m[0] - m[3] * 0.4, m[1] + m[2] * 0.4) ? 1 : -1;
          if (e.pleat) {
            const { n, w, fold } = e.pleat, P = e.length / n, len = Math.min(3.5, Math.max(1.2, w));
            let ticks = '';
            for (let j = 0; j < n; j++) for (const [arc, part] of [[j * P + w, 1], [j * P + w + fold, 0.55]]) {
              const q = alongPoly(e.poly, Math.min(arc, e.length));
              ticks += `M${f(q[0])} ${f(q[1])}l${f(-q[3] * into * len * part)} ${f(q[2] * into * len * part)}`;
            }
            h += `<path class="pleat" d="${ticks}" stroke-width="${px(1.5)}"/>`;
            if (k > 2.4) h += `<text class="label sub gather-t" x="${f(m[0] - m[3] * into * (len + px(9)))}" y="${f(m[1] + m[2] * into * (len + px(9)))}" font-size="${px(10)}">${n} ${n === 1 ? 'pleat' : 'pleats'}, ${esc(app.fmt(e.sew))}</text>`;
          }
          if (sel && app.tool === 'edit' && !e.dart && !app.mode && e.length * k > 34) h += `<text class="label len" x="${f(m[0] + m[3] * into * px(13))}" y="${f(m[1] - m[2] * into * px(13))}" font-size="${px(10.5)}">${esc(app.fmt(e.length))}${p.pts[e.from]?.lk && !e.ring ? ', locked' : ''}${p.pts[e.from]?.dr != null && !e.ring ? ' ∥' : ''}</text>`;
        }
        if (pend) h += `<path class="pending" d="${d}" stroke-width="${px(6)}"/>`;
        if (picking) h += `<path class="hit" d="${d}" stroke-width="${px(30)}" data-h="edge" data-piece="${p.id}" data-edge="${e.id}"/>`;
      }
      if (picking) for (const e of es) h += `<circle class="corner" cx="${f(e.poly[0][0])}" cy="${f(e.poly[0][1])}" r="${px(3.5)}"/>`;
      (p.cords || []).forEach((c, ci) => {
        const on = sel && app.sel.cord === ci;
        h += `<line class="cord${on ? ' on' : ''}" x1="${f(c.a[0])}" y1="${f(c.a[1])}" x2="${f(c.b[0])}" y2="${f(c.b[1])}" stroke-width="${px(on ? 3 : 2)}" stroke-dasharray="${px(7)} ${px(5)}"/>`;
        if (k > 2.4) h += `<text class="label sub gather-t" x="${f(c.a[0] + (c.b[0] - c.a[0]) * 0.5)}" y="${f(c.a[1] + (c.b[1] - c.a[1]) * 0.5 - px(22))}" font-size="${px(10)}">drawstring, ${c.pull < 1 ? esc(app.fmt(Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * c.pull)) : 'loose'}</text>`;
        if ((app.tool === 'edit' || app.tool === 'sew') && sel && !app.mode) {
          h += `<line class="hit" x1="${f(c.a[0])}" y1="${f(c.a[1])}" x2="${f(c.b[0])}" y2="${f(c.b[1])}" stroke-width="${px(26)}" data-h="cord" data-piece="${p.id}" data-i="${ci}"/>`;
          [c.a, c.b].forEach((q, end) => {
            h += `<circle class="ctl" cx="${f(q[0])}" cy="${f(q[1])}" r="${px(7)}" stroke-width="${px(1.5)}"/><circle class="hit-fill" cx="${f(q[0])}" cy="${f(q[1])}" r="${px(22)}" data-h="cordend" data-piece="${p.id}" data-i="${ci}" data-end="${end}"/>`;
          });
        }
      });
      if (app.tool === 'edit' && sel && slashing && app.cutPts?.length > 1) { const [a, b] = app.cutPts; h += `<line class="cutline" x1="${f(a[0] - p.pos.x)}" y1="${f(a[1] - p.pos.y)}" x2="${f(b[0] - p.pos.x)}" y2="${f(b[1] - p.pos.y)}" stroke-width="${px(2.5)}" stroke-dasharray="${px(8)} ${px(5)}"/>`; }
      if (app.tool === 'edit' && sel && slashing) for (const q of app.cutPts || []) h += `<circle class="cutmark" cx="${f(q[0] - p.pos.x)}" cy="${f(q[1] - p.pos.y)}" r="${px(7)}" stroke-width="${px(2)}"/>`;
      if (app.tool === 'edit' && sel && !app.mode) rings(p).forEach((pts, r) => {
        const n = pts.length, cur = (app.sel.ring || 0) === r;
        pts.forEach((a, i) => {
          const on = cur && app.sel.seg === i, d = pathData(p, i, (i + 1) % n, r);
          h += `<path class="sg${on ? ' on' : ''}" d="${d}" stroke-width="${px(on ? 4 : 2)}"/>`;
          h += `<path class="hit" d="${d}" stroke-width="${px(28)}" data-h="seg" data-piece="${p.id}" data-r="${r}" data-i="${i}"/>`;
        });
        pts.forEach((a, i) => {
          if (!a.c) return;
          const nb = pts[(i + 1) % n];
          for (let c = 0; c < a.c.length; c += 2) {
            const from = c === 0 && a.c.length === 4 ? a : c === 2 ? nb : null;
            if (from) h += `<line class="arm" x1="${f(from.x)}" y1="${f(from.y)}" x2="${f(a.c[c])}" y2="${f(a.c[c + 1])}" stroke-width="${px(1)}"/>`;
            else h += `<path class="arm" d="M${f(a.x)} ${f(a.y)}L${f(a.c[0])} ${f(a.c[1])}L${f(nb.x)} ${f(nb.y)}" stroke-width="${px(1)}"/>`;
            h += `<circle class="ctl" cx="${f(a.c[c])}" cy="${f(a.c[c + 1])}" r="${px(6)}" stroke-width="${px(1.5)}"/>`;
            h += `<circle class="hit-fill" cx="${f(a.c[c])}" cy="${f(a.c[c + 1])}" r="${px(20)}" data-h="ctl" data-piece="${p.id}" data-r="${r}" data-i="${i}" data-c="${c}"/>`;
          }
        });
        if (r && cur) {
          // a handle in the middle of the selected cut-out moves all of it
          const mx = pts.reduce((t, q) => t + q.x, 0) / n, cy = pts.reduce((t, q) => t + q.y, 0) / n, u = px(1);
          // (beside the cut-out when its points are too close to the middle to leave room for a finger)
          const tight = Math.min(...pts.map(q => Math.hypot(q.x - mx, q.y - cy))) < px(36), cx = tight ? Math.max(...pts.map(q => q.x)) + px(34) : mx;
          if (tight) h += `<line class="arm" x1="${f(mx)}" y1="${f(cy)}" x2="${f(cx)}" y2="${f(cy)}" stroke-width="${px(1)}"/>`;
          h += `<circle class="mvh" cx="${f(cx)}" cy="${f(cy)}" r="${px(12)}" stroke-width="${px(1.5)}"/><path class="mvh-x" transform="translate(${f(cx)} ${f(cy)}) scale(${f(u)})" d="M0-7.500V7.500M-7.500 0H7.500M-2.500-5 0-7.500 2.500-5M-2.500 5 0 7.500 2.500 5M-5-2.500-7.500 0-5 2.500M5-2.500 7.500 0 5 2.500" stroke-width="1.500"/>`;
          h += `<circle class="hit-fill" cx="${f(cx)}" cy="${f(cy)}" r="${px(18)}" data-h="cutmove" data-piece="${p.id}" data-r="${r}"/>`;
        }
        pts.forEach((a, i) => {
          const on = cur && app.sel.pt === i, s = px(on ? 9 : 7);
          if (a.an && !r && !a.smooth) { const c = cornerAt(p, i), m = px(15); h += `<path class="angmark" d="M${f(a.x - c.uin[0] * m)} ${f(a.y - c.uin[1] * m)}l${f(c.uout[0] * m)} ${f(c.uout[1] * m)}l${f(c.uin[0] * m)} ${f(c.uin[1] * m)}" stroke-width="${px(1.5)}"/>`; }
          if (a.pin) h += `<circle class="pinmark" cx="${f(a.x)}" cy="${f(a.y)}" r="${px(13)}" stroke-width="${px(2)}"/>`;
          const hs = s * 1.25;
          h += !r && onFoldLine(p, a)
            ? `<path class="pt${on ? ' on' : ''}" d="M${f(a.x)} ${f(a.y + hs * 1.1)}C${f(a.x - hs * 2)} ${f(a.y - hs * 0.2)} ${f(a.x - hs * 1.1)} ${f(a.y - hs * 1.7)} ${f(a.x)} ${f(a.y - hs * 0.6)}C${f(a.x + hs * 1.1)} ${f(a.y - hs * 1.7)} ${f(a.x + hs * 2)} ${f(a.y - hs * 0.2)} ${f(a.x)} ${f(a.y + hs * 1.1)}Z" stroke-width="${px(1.5)}"/>`
            : a.smooth
            ? `<circle class="pt${on ? ' on' : ''}" cx="${f(a.x)}" cy="${f(a.y)}" r="${s}" stroke-width="${px(1.5)}"/>`
            : a.dart ? `<path class="pt${on ? ' on' : ''}" d="M${f(a.x)} ${f(a.y - s * 1.3)}L${f(a.x + s * 1.3)} ${f(a.y)}L${f(a.x)} ${f(a.y + s * 1.3)}L${f(a.x - s * 1.3)} ${f(a.y)}Z" stroke-width="${px(1.5)}"/>`
            : `<rect class="pt${on ? ' on' : ''}" x="${f(a.x - s)}" y="${f(a.y - s)}" width="${f(s * 2)}" height="${f(s * 2)}" stroke-width="${px(1.5)}"/>`;
          h += `<circle class="hit-fill" cx="${f(a.x)}" cy="${f(a.y)}" r="${px(22)}" data-h="pt" data-piece="${p.id}" data-r="${r}" data-i="${i}"/>`;
        });
      });
      h += '</g>';
    }
    // A seam laid side by side: the second piece, drawn where it would lie if the seam were already sewn and the
    // two were flat on the table, so that the lines crossing the seam (hem, waist, neckline) can be trued.
    const lay = app.lay && g.seams.find(s => s.id === app.lay.seam);
    if (lay) {
      const A = app.piece(lay.a.p), B = app.piece(lay.b.p), ea = A && edges(A).find(e => e.id === lay.a.e), eb = B && edges(B).find(e => e.id === lay.b.e);
      if (ea && eb && A !== B) {
        const ends = e => { const p0 = e.chains[0].poly, p1 = e.chains[e.chains.length - 1].poly, n = p1.length; return [[p0[0], p0[1]], [p1[n - 1], p1[n - 2]]]; };
        const [pa, ta] = ends(ea)[app.lay.end ? 1 : 0], [pb, tb] = ends(eb)[app.lay.end ? 0 : 1];
        const deg = (Math.atan2(ta[1] - pa[1], ta[0] - pa[0]) - Math.atan2(tb[1] - pb[1], tb[0] - pb[0])) * 180 / Math.PI;
        h += `<g class="ghost" transform="translate(${f(A.pos.x + pa[0])} ${f(A.pos.y + pa[1])}) rotate(${f(deg)}) translate(${f(-pb[0])} ${f(-pb[1])})"><path d="${pathData(B)}" fill="${esc(B.color)}" fill-rule="evenodd" stroke-width="${px(1.5)}" stroke-dasharray="${px(6)} ${px(4)}"/><text class="label" x="${f(bounds(B).cx)}" y="${f(bounds(B).cy)}" font-size="${px(11)}">${esc(B.name)}</text></g>`;
        h += `<circle class="ghost-pin" cx="${f(A.pos.x + pa[0])}" cy="${f(A.pos.y + pa[1])}" r="${px(6)}" stroke-width="${px(2)}"/>`;
      }
    }
    if (app.tool === 'draw' && app.draft) {
      const d = app.draft;
      if (d.length > 1) h += `<path class="draft" d="M${d.map(q => `${f(q[0])} ${f(q[1])}`).join('L')}" stroke-width="${px(2)}"/>`;
      d.forEach((q, i) => {
        if (i && k > 1.6) { const o = d[i - 1]; h += `<text class="label len" x="${f((q[0] + o[0]) / 2)}" y="${f((q[1] + o[1]) / 2 - px(10))}" font-size="${px(10.5)}">${esc(app.fmt(Math.hypot(q[0] - o[0], q[1] - o[1])))}</text>`; }
        h += `<circle class="pt${i ? '' : ' on'}" cx="${f(q[0])}" cy="${f(q[1])}" r="${px(i ? 6 : 9)}" stroke-width="${px(1.5)}"/>`;
      });
    }
    if (cutLine) h += `<line class="cutline" x1="${f(cutLine[0][0])}" y1="${f(cutLine[0][1])}" x2="${f(cutLine[1][0])}" y2="${f(cutLine[1][1])}" stroke-width="${px(2.5)}" stroke-dasharray="${px(8)} ${px(5)}"/>`;
    svg.innerHTML = h;
  }

  // ----- gestures -----
  const pointers = new Map();
  let drag = null, pinch = null, cutLine = null;

  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      if (drag && drag.changed) app.commit();
      drag = null; cutLine = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: view.k };
      return;
    }
    if (pointers.size > 2) return;
    const t = e.target.closest('[data-h]'), w = toWorld(e);
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, wx: w[0], wy: w[1], vx: view.x, vy: view.y, moved: false, target: t ? { ...t.dataset } : null };
    if (app.tool === 'draw') return;
    if (app.mode === 'cut' || app.mode === 'spread') {
      drag.kind = 'cut';
      (app.cutPts || []).forEach((q, i) => { const dd = Math.hypot(q[0] - w[0], q[1] - w[1]); if (dd < 30 / view.k && !(dd > drag.md)) { drag.kind = 'cutmark'; drag.i = i; drag.md = dd; } });
      return;
    }
    if (app.mode === 'dart-move') {
      // dragging round the outline pivots the dart as the finger goes: its point stays, its mouth follows
      const p = app.piece(app.sel.piece);
      if (p && app.sel.pt !== null && p.pts[app.sel.pt]?.dart) { drag.kind = 'pivot'; drag.piece = p; drag.orig = JSON.stringify([p.pts, p.nextPt]); drag.sel = app.sel.pt; drag.first = dartStart(p.pts, app.sel.pt); }
      return;
    }
    if (!t) return;
    const d = t.dataset, piece = app.piece(d.piece);
    if (!piece) return;
    if (app.tool === 'move') { drag.kind = 'piece'; drag.piece = piece; drag.px = piece.pos.x; drag.py = piece.pos.y; return; }
    if (d.h === 'piece') { drag.kind = 'piece'; drag.piece = piece; drag.px = piece.pos.x; drag.py = piece.pos.y; }
    if (piece.fold && +d.r > 0 && ['pt', 'ctl', 'seg', 'cutmove'].includes(d.h)) app.mate = cutMate(piece, +d.r);
    if (d.h === 'cutmove') { drag.kind = 'cutmove'; drag.piece = piece; drag.pts = rings(piece)[+d.r]; drag.orig = JSON.stringify(drag.pts); }
    else if (d.h === 'pt') {
      drag.kind = 'pt'; drag.piece = piece; drag.i = +d.i; drag.pts = rings(piece)[+d.r]; drag.orig = JSON.stringify(drag.pts);
      drag.rail = !+d.r && onFoldLine(piece, drag.pts[+d.i]) ? foldDir(piece) : null; // a point on the fold line slides along it
      app.sel.pt = +d.i; app.sel.ring = +d.r; app.sel.seg = app.sel.cord = null; app.touch();
    } else if (d.h === 'ctl') { drag.kind = 'ctl'; drag.piece = piece; drag.i = +d.i; drag.c = +d.c; drag.pts = rings(piece)[+d.r]; drag.orig = JSON.stringify(drag.pts); }
    else if (d.h === 'cordend') {
      const c = piece.cords[+d.i];
      drag.kind = 'cordend'; drag.piece = piece; drag.q = +d.end ? c.b : c.a; drag.orig = drag.q.slice();
      app.sel.cord = +d.i; app.sel.pt = app.sel.seg = null; app.touch();
    } else if (d.h === 'cord') { drag.kind = 'tap'; }
    else if (d.h === 'seg') {
      // Dragging an edge moves all of it: every point from one corner to the next.
      const hit = edgeAt(piece, +d.r, +d.i);
      if (!hit) { drag.kind = 'tap'; return; }
      drag.kind = 'edge'; drag.piece = piece; drag.pts = rings(piece)[+d.r]; drag.orig = JSON.stringify(drag.pts); drag.idx = hit.idx; drag.name = hit.edge.name;
      drag.along = !+d.r && hit.idx.some(k => onFoldLine(piece, drag.pts[k])) ? foldDir(piece) : null;
      if (hit.edge.dart) {
        // A dart slides along the edge it sits on, all three of its points together.
        const pts = drag.pts, n = pts.length, first = (+d.i - (pts[+d.i].dart - 1) + n) % n, A = pts[first], B = pts[(first + 2) % n], l = Math.hypot(B.x - A.x, B.y - A.y) || 1;
        drag.idx = [first, (first + 1) % n, (first + 2) % n]; drag.along = [(B.x - A.x) / l, (B.y - A.y) / l]; drag.slide = true;
      }
    }
    else if (d.h === 'edge') { drag.kind = 'tap'; }
  });

  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()], r = size();
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2 - r.left, my = (a[1] + b[1]) / 2 - r.top;
      const wx = view.x + mx / view.k, wy = view.y + my / view.k;
      view.k = Math.max(0.6, Math.min(40, pinch.k * d / pinch.d));
      // keep the point under the fingers in place, and follow the fingers as they move together
      view.x = wx - mx / view.k - (e.clientX - prev[0]) / 2 / view.k;
      view.y = wy - my / view.k - (e.clientY - prev[1]) / 2 / view.k;
      render();
      return;
    }
    if (!drag) return;
    const dxp = e.clientX - drag.sx, dyp = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dxp, dyp) < 6) return;
    drag.moved = true;
    const dx = dxp / view.k, dy = dyp / view.k;
    if (drag.kind === 'cutmark') { const w = toWorld(e), q = app.cutSnap(w[0], w[1]); if (q) app.cutPts[drag.i] = q; render(); return; }
    if (drag.kind === 'cut') { cutLine = [[drag.wx, drag.wy], toWorld(e)]; render(); return; }
    if (drag.kind === 'pivot') {
      const w = toWorld(e), p = drag.piece, back = () => { [p.pts, p.nextPt] = JSON.parse(drag.orig); app.sel.pt = drag.sel; drag.changed = false; };
      back();
      const x = w[0] - p.pos.x, y = w[1] - p.pos.y, tip = p.pts[(drag.first + 1) % p.pts.length];
      if (nearestOnRing(p.pts, x, y).d < 60 / view.k) { if (pivotDart(p, drag.first, x, y)) back(); else { drag.changed = true; app.sel.pt = p.pts.indexOf(tip); } }
      // pivoting turns part of the piece: not if that would carry a pinned point away
      const was = JSON.parse(drag.orig)[0].filter(q => q.pin), held = drag.changed && was.some(q => { const t = p.pts.find(o => o.id === q.id); return !t || Math.hypot(t.x - q.x, t.y - q.y) > 0.02; });
      if (held) back();
      app.note = held ? 'A pinned point would move. Pivot the other way round, or unpin it.' : drag.changed ? 'Pivoting the dart around its point.' : 'Keep your finger near the outline, away from the dart itself.';
      return app.touch();
    }
    if (drag.kind === 'pan' || drag.kind === 'tap') { view.x = drag.vx - dx; view.y = drag.vy - dy; render(); return; }
    drag.changed = true;
    if (drag.kind === 'piece') {
      if (app.sel.piece !== drag.piece.id) app.select(drag.piece.id);
      drag.piece.pos.x = Math.round((drag.px + dx) * 2) / 2; drag.piece.pos.y = Math.round((drag.py + dy) * 2) / 2;
    } else if (drag.kind === 'cordend') {
      drag.q[0] = Math.round((drag.orig[0] + dx) * 4) / 4; drag.q[1] = Math.round((drag.orig[1] + dy) * 4) / 4;
    } else if (drag.kind === 'edge') {
      // Small sideways wobbles are ignored, so an edge can be moved straight up, down or across.
      const o = JSON.parse(drag.orig), pts = drag.pts, n = pts.length, moved = new Set(drag.idx);
      let sx = Math.abs(dxp) < 12 ? 0 : Math.round(dx * 4) / 4, sy = Math.abs(dyp) < 12 ? 0 : Math.round(dy * 4) / 4;
      if (drag.along) { const m = Math.round((dx * drag.along[0] + dy * drag.along[1]) * 4) / 4; sx = drag.along[0] * m; sy = drag.along[1] * m; }
      if (app.sel.piece !== drag.piece.id) app.sel.piece = drag.piece.id;
      pts.forEach((q, j) => {
        const me = moved.has(j) && !o[j].pin, next = moved.has((j + 1) % n) && !o[(j + 1) % n].pin;
        if (me) { q.x = o[j].x + sx; q.y = o[j].y + sy; }
        if (!o[j].c) return;
        // handles travel with the end they belong to
        o[j].c.forEach((v, c) => { const mine = o[j].c.length === 2 ? me && next : c < 2 ? me : next; q.c[c] = v + (mine ? (c % 2 ? sy : sx) : 0); });
      });
      const how = [sy ? `${app.fmt(Math.abs(sy))} ${sy > 0 ? 'down' : 'up'}` : '', sx ? `${app.fmt(Math.abs(sx))} ${sx > 0 ? 'right' : 'left'}` : ''].filter(Boolean).join(', ');
      app.note = drag.slide ? `Sliding the dart ${app.fmt(Math.hypot(sx, sy))} along the edge.` : how ? `Moving ${drag.name}: ${how}.` : '';
    } else {
      const o = JSON.parse(drag.orig), pts = drag.pts, n = pts.length; let sx = Math.round(dx * 4) / 4, sy = Math.round(dy * 4) / 4;
      if (drag.kind === 'pt' && drag.rail) { const m = Math.round((dx * drag.rail[0] + dy * drag.rail[1]) * 4) / 4; sx = drag.rail[0] * m; sy = drag.rail[1] * m; }
      if (drag.kind === 'cutmove') {
        pts.forEach((q, j) => { q.x = o[j].x + sx; q.y = o[j].y + sy; if (o[j].c) q.c = o[j].c.map((v, c) => v + (c % 2 ? sy : sx)); });
        app.note = `Moving the ${n === 4 ? 'dart' : 'cut-out'}: ${[sy ? `${app.fmt(Math.abs(sy))} ${sy > 0 ? 'down' : 'up'}` : '', sx ? `${app.fmt(Math.abs(sx))} ${sx > 0 ? 'right' : 'left'}` : ''].filter(Boolean).join(', ') || 'drag'}.`;
      } else if (drag.kind === 'pt') {
        const i = drag.i, pi = (i - 1 + n) % n;
        if (o[i].pin) { app.note = 'This point is pinned.'; return app.touch(); }
        pts[i].x = o[i].x + sx; pts[i].y = o[i].y + sy;
        // the handles next to a point travel with it
        if (o[i].c && o[i].c.length === 4) { pts[i].c[0] = o[i].c[0] + sx; pts[i].c[1] = o[i].c[1] + sy; }
        if (o[pi].c && o[pi].c.length === 4) { pts[pi].c[2] = o[pi].c[2] + sx; pts[pi].c[3] = o[pi].c[3] + sy; }
        // a diamond dart keeps its two side points alike: the other one is the mirror image across the line through the ends
        const dia = pts !== drag.piece.pts ? diamond(o) : null;
        if (dia && dia.sides.includes(i)) {
          const a = o[dia.tips[0]], b = o[dia.tips[1]], ux = b.x - a.x, uy = b.y - a.y, L = ux * ux + uy * uy || 1, t = ((pts[i].x - a.x) * ux + (pts[i].y - a.y) * uy) / L, j = (i + 2) % 4;
          pts[j].x = Math.round((2 * (a.x + ux * t) - pts[i].x) * 100) / 100; pts[j].y = Math.round((2 * (a.y + uy * t) - pts[i].y) * 100) / 100;
          app.note = `Dart value ${app.fmt(Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y))}.`;
        }
      } else { pts[drag.i].c[drag.c] = o[drag.i].c[drag.c] + sx; pts[drag.i].c[drag.c + 1] = o[drag.i].c[drag.c + 1] + sy; }
    }
    app.touch();
  });

  const up = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; drag = null; return; }
    const d = drag; drag = null;
    if (!d) return;
    if (d.kind === 'cut' && cutLine) { const line = cutLine; cutLine = null; if (Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]) > 1) app.cutSet(line[0], line[1]); else render(); return; }
    if (d.kind === 'cutmark' && d.moved) return;
    if (d.kind === 'pivot' && d.moved) { app.note = ''; return d.changed ? app.dartDone() : app.touch(); }
    if (d.changed) { app.note = ''; app.commit(); return; }
    if (d.moved) return;
    // a tap
    const t = d.target || {};
    if (app.tool === 'draw') return app.draftTap(d.wx, d.wy, 18 / view.k);
    if (app.mode === 'cut' || app.mode === 'spread') return app.cutTap(d.wx, d.wy, 34 / view.k);
    if (app.mode === 'dart-move') return app.dartTap(d.wx, d.wy, 34 / view.k);
    if (app.tool === 'move') return app.select(t.piece || null);
    if (app.tool === 'sew' && (t.h === 'cord' || t.h === 'cordend')) { app.pendingEdge = null; app.sel.piece = t.piece; app.sel.cord = +t.i; app.sel.pt = app.sel.seg = null; return app.touch(); }
    if (app.tool === 'sew' || app.mode === 'glue') {
      // Fat touch targets overlap near corners, so pick the edge that is really closest to the finger.
      let best = null, bd = 24 / view.k;
      for (const p of app.doc.garment.pieces) for (const ed of edges(p)) {
        for (let i = 1; i < ed.poly.length; i++) {
          const a = ed.poly[i - 1], b = ed.poly[i], ex = b[0] - a[0], ey = b[1] - a[1], qx = d.wx - p.pos.x - a[0], qy = d.wy - p.pos.y - a[1];
          const tt = Math.max(0, Math.min(1, (qx * ex + qy * ey) / (ex * ex + ey * ey || 1))), dist = Math.hypot(qx - ex * tt, qy - ey * tt);
          if (dist < bd) { bd = dist; best = [p.id, ed.id]; }
        }
      }
      if (best) (app.mode === 'glue' ? app.glueEdge : app.tapEdge)(best[0], best[1]);
      else if (app.mode === 'glue') app.toast('Tap an edge of another piece to glue it on.');
      else { app.pendingEdge = null; app.select(t.h === 'piece' ? t.piece : null); }
    }
    else if (t.h === 'seg') { app.sel.piece = t.piece; app.sel.seg = +t.i; app.sel.ring = +t.r; app.sel.pt = app.sel.cord = null; app.sel.tapAt = [d.wx, d.wy]; app.touch(); }
    else if (t.h === 'cord') { app.sel.piece = t.piece; app.sel.cord = +t.i; app.sel.pt = app.sel.seg = null; app.touch(); }
    else if (t.h === 'piece') { app.sel.pt = app.sel.seg = app.sel.cord = null; app.sel.tapAt = [d.wx, d.wy]; app.select(t.piece); }
    else if (t.h === 'pt' || t.h === 'ctl' || t.h === 'cordend') app.touch();
    else app.select(null);
  };
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = size(), mx = e.clientX - r.left, my = e.clientY - r.top, wx = view.x + mx / view.k, wy = view.y + my / view.k;
    if (e.ctrlKey || !e.shiftKey) { view.k = Math.max(0.6, Math.min(40, view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)))); view.x = wx - mx / view.k; view.y = wy - my / view.k; }
    else { view.x += e.deltaY / view.k; }
    render();
  }, { passive: false });
  new ResizeObserver(render).observe(svg);

  return { render, fit, view };
}
