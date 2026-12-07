// Calico: application state, undo history, and the controls around the two views.

import { PRINTS, printOf } from './prints.js';
import { FIELDS, MIA, POSES, STANDARD, statureOf, withStature } from './body.js';
import { FABRICS, fabricKey } from './cloth.js';
import { PIECE_COLORS, SEAM_COLORS, STARTERS, bounds, cutSeams, dartSeams, edgeAt, edgeById, edges, exampleDress, mirrored, onFabric, rings, seamSides, tidy, uid } from './pattern.js';
import { importSvg, scalePieces } from './svgimport.js';
import { DESIGN_OPTIONS, DESIGN_PRESETS, designName, draftDesign, redraft, shown, sketch, thumb, validDesign } from './design.js';
import { patternPdf } from './printpdf.js';
import { blendCorner, cutPiece, dartInfo, dartStart, gluePieces, guarded, nearestOnRing, onFoldLine, pivotDart, cornerAt, cutMate, diamond, keepLengths, mirrorCut, reflected, setDart, spreadMany, syncCut, syncFold, syncTwin, tangled, trueDart } from './surgery.js';
import { autosave, store } from './store.js';
import { reportError } from './telemetry.js';
import { createView2D } from './view2d.js';
import { createView3D } from './view3d.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
const clone = o => JSON.parse(JSON.stringify(o));
// Starter bodies have fixed ids, so two devices sharing a library do not end up with two of each.
const SEED_MIA = '00000000-0000-4000-8000-0000000000a1', SEED_STANDARD = '00000000-0000-4000-8000-0000000000a2';
const emptyGarment = () => ({ id: newId(), name: 'Untitled garment', fabric: 'cotton', pieces: [], seams: [] });

// ---------- state ----------

function initialDoc() {
  const saved = autosave.load();
  if (saved && saved.garment && saved.mannequin && saved.mannequin.m) { if (!POSES[saved.pose]) saved.pose = 'stand'; return saved; }
  return { v: 1, pose: 'stand', mannequin: { id: SEED_MIA, name: 'Mia', units: 'cm', m: { ...MIA } }, garment: emptyGarment() };
}

const app = {
  doc: initialDoc(),
  sel: { piece: null, pt: null, seg: null, ring: 0, cord: null, seam: null },
  tool: 'edit', mode: null, pendingEdge: null, cutPts: [], draft: null, note: '', body: null, meshSize: 2.2,
  piece: id => app.doc.garment.pieces.find(p => p.id === id) || null,
  snapLabel: id => app.body?.snaps.find(s => s.id === id)?.label || 'body',
  select(id) {
    app.joinSeam = null;
    if (app.sel.piece !== id) { app.sel.pt = app.sel.seg = app.sel.cord = null; app.sel.ring = 0; app.mode = null; app.cutPts = []; app.pendingEdge = null; }
    app.sel.piece = id; app.sel.seam = null;
    render();
  },
  /** Keeps a piece on the fold symmetrical, and a mirrored pair alike, after a change to the selected piece. */
  link() {
    const piece = app.piece(app.sel.piece);
    if (piece && !(app.sel.ring > 0)) keepLengths(piece, app.sel.pt);
    if (piece && piece.fold && !(app.sel.ring > 0) && syncFold(piece, app.sel.pt ?? app.sel.seg)) { app.sel.pt = app.sel.seg = null; pruneSeams(); }
    // a cut-out on a folded piece has a mirror image on the other half, which follows it
    const m = app.mate;
    if (m && piece && piece.fold && app.sel.ring === m.r && piece.id === m.piece) {
      const sewnUp = edges(piece).some(e => e.ring === m.r && sewn(piece, e.id));
      // (the pairing is kept while the points last: looked up again by position it would be lost whenever two points met)
      if (syncCut(piece, m) === 'rebuilt') { pruneSeams(); if (sewnUp) sewCut(piece, m.k); app.mate = cutMate(piece, m.r); }
    } else if (m && !(piece && app.sel.ring === m.r && piece.id === m.piece)) app.mate = null;
    syncTwin(app.doc.garment, piece);
  },
  touch() { app.link(); render(); },
  /** A piece that is linked to its mirror image has been moved on the body: its mirror image is moved the same way on the other side. */
  placed(piece) {
    const t = piece && piece.twin && app.piece(piece.twin.id), pl = piece && piece.placement;
    if (!t) return;
    const sn = pl && app.body.snaps.find(s => s.id === pl.snap);
    t.placement = pl ? { ...pl, snap: sn ? sn.mirror : pl.snap, du: -(pl.du || 0), rot: -(pl.rot || 0) } : null;
  },
  commit() { app.link(); pushHistory(); render(); },
  /** Cut every piece the line goes right across (or only the selected one, when it is one of them). */
  cutAlong(p, q) {
    if (app.mode === 'spread') return spreadDialog(p, q);
    const g = app.doc.garment, sel = app.piece(app.sel.piece);
    let made = [], why = null;
    for (const piece of g.pieces.slice()) {
      if (sel && piece !== sel) continue;
      const r = cutPiece(g, piece, p, q);
      if (typeof r === 'string') why = r; else if (r) made = made.concat(r);
    }
    if (!made.length) { toast(why || 'The seam line has to go right across the piece, from one side of its outline to another.'); return render(); }
    app.mode = null; app.cutPts = [];
    app.sel = { piece: null, pt: null, seg: null, ring: 0, cord: null, seam: null };
    pruneSeams(); app.commit();
    toast(made.length === 2 ? `Cut into “${made[0].name}” and “${made[1].name}”.` : `Cut ${made.length / 2} pieces in two.`);
  },
  /** The point on the selected piece's outline nearest to a place on the table (within reach). */
  cutSnap(wx, wy, reach = Infinity) {
    const piece = app.piece(app.sel.piece); if (!piece) return null;
    let best = null, bd = reach;
    for (const ed of edges(piece)) if (!ed.ring) for (let i = 1; i < ed.poly.length; i++) {
      const a = ed.poly[i - 1], b = ed.poly[i], ex = b[0] - a[0], ey = b[1] - a[1], qx = wx - piece.pos.x - a[0], qy = wy - piece.pos.y - a[1];
      const t = Math.max(0, Math.min(1, (qx * ex + qy * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(qx - ex * t, qy - ey * t);
      if (d < bd) { bd = d; best = [piece.pos.x + a[0] + ex * t, piece.pos.y + a[1] + ey * t]; }
    }
    return best;
  },
  /** Marking a cut by taps: two marks on the outline. Further taps move the nearer mark; nothing is cut until Cut is pressed. */
  cutTap(wx, wy, reach) {
    const best = app.cutSnap(wx, wy, reach);
    if (!best) { toast('Tap on the outline of the piece, where the cut should start or end.'); return; }
    if (app.cutPts.length < 2) app.cutPts.push(best);
    else { const d = app.cutPts.map(q => Math.hypot(q[0] - best[0], q[1] - best[1])); app.cutPts[d[0] <= d[1] ? 0 : 1] = best; }
    render();
  },
  /** A line dragged across the piece: both ends go to the outline as marks. */
  cutSet(p, q) { const a = app.cutSnap(p[0], p[1]), b = app.cutSnap(q[0], q[1]); if (a && b) app.cutPts = [a, b]; render(); },
  cutGo() {
    if (app.cutPts.length < 2) return;
    const [p, q] = app.cutPts, L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 1) return toast('The two marks are in the same place. Move one of them along the outline.');
    // carry the line a little past the outline at both ends, so it goes right across
    const ux = (q[0] - p[0]) / L * 0.6, uy = (q[1] - p[1]) / L * 0.6;
    app.cutAlong([p[0] - ux, p[1] - uy], [q[0] + ux, q[1] + uy]);
  },
  /** Moving a dart to another edge: the tap says where on the outline it should open instead. */
  dartTap(wx, wy, reach) {
    const piece = app.piece(app.sel.piece), i = app.sel.pt;
    if (!piece || i === null || !piece.pts[i]?.dart) { app.mode = null; return render(); }
    const x = wx - piece.pos.x, y = wy - piece.pos.y;
    if (nearestOnRing(piece.pts, x, y).d > reach) return toast('Tap on the outline of the piece, where the dart should open.');
    const tip = piece.pts[(dartStart(piece.pts, i) + 1) % piece.pts.length], why = pivotDart(piece, dartStart(piece.pts, i), x, y);
    if (why) return toast(why);
    app.sel.pt = piece.pts.indexOf(tip);
    app.dartDone();
  },
  dartDone() {
    app.mode = null; app.sel.seg = null;
    pruneSeams(); app.commit();
    toast('Dart pivoted. Its point stayed where it was; the piece turned around it.');
  },
  /** Drawing a new piece: each tap is a corner; tapping the first corner again closes it. */
  draftTap(wx, wy, reach) {
    const d = app.draft ||= [], snap = v => Math.round(v * 2) / 2;
    if (d.length >= 3 && Math.hypot(wx - d[0][0], wy - d[0][1]) < reach) return act('draw-done');
    d.push([snap(wx), snap(wy)]);
    render();
  },
  glueEdge(pid, eid) {
    if (!app.pendingEdge) { app.pendingEdge = { p: pid, e: eid }; return render(); }
    const a = app.pendingEdge;
    if (a.p === pid) { toast(a.e === eid ? 'Now tap an edge of another piece.' : 'Glue joins two different pieces. Tap an edge of another piece.'); return; }
    app.pendingEdge = null; app.mode = null;
    const A0 = app.piece(a.p), g0 = app.doc.garment, keep = JSON.stringify([g0.pieces, g0.seams]), was = !!A0 && tangled(A0);
    const A = A0, B = app.piece(pid), r = A && B ? gluePieces(g0, A, a.e, B, eid) : 'Those pieces are gone.';
    if (typeof r === 'string') { toast(r); return render(); }
    if (!was && tangled(A)) { [g0.pieces, g0.seams] = JSON.parse(keep); toast('Glued along those edges the two pieces would overlap. Choose the edges that meet.'); return render(); }
    app.sel = { piece: A.id, pt: null, seg: null, ring: 0, cord: null, seam: null };
    pruneSeams(); app.commit();
    toast(`Glued into one piece, “${A.name}”.`);
  },
  tapEdge(pid, eid) {
    const g = app.doc.garment, existing = g.seams.find(s => seamSides(s).flat().some(e => e.p === pid && e.e === eid));
    if (app.joinSeam) {
      // Adding one more edge to a seam: it goes on the side that is still short.
      const seam = g.seams.find(s => s.id === app.joinSeam), info = seam && seamInfo(seam);
      app.joinSeam = null;
      if (!info) return render();
      if (existing) { toast(existing === seam ? 'That edge is already part of this seam.' : 'That edge is already sewn. Remove its seam first.'); return render(); }
      const twin = mirrorSeam(seam), side = info.la <= info.lb ? 'ax' : 'bx', me = mirrorEnd({ p: pid, e: eid });
      (seam[side] ||= []).push({ p: pid, e: eid });
      // the matching seam on the other side gets the matching edge
      if (twin && me && !sewn(app.piece(me.p), me.e)) { const onA = seamSides(twin)[0].some(e => endKey(e) === endKey(mirrorEnd(seam.a))); (twin[(side === 'ax') === onA ? 'ax' : 'bx'] ||= []).push(me); delete twin.ok; }
      delete seam.ok; app.sel.seam = seam.id;
      return app.commit();
    }
    if (!app.pendingEdge) {
      if (existing) { app.sel.seam = existing.id; app.sel.piece = null; }
      else { app.pendingEdge = { p: pid, e: eid }; app.sel.seam = null; }
      return render();
    }
    const a = app.pendingEdge; app.pendingEdge = null;
    if (a.p === pid && a.e === eid) return render();
    if (existing) { toast('That edge is already sewn. Remove its seam first.'); return render(); }
    const seam = addSeam(a, { p: pid, e: eid }, null); app.sel.seam = seam.id; app.sel.piece = null;
    const twin = sewMirror(seam);
    app.commit();
    if (twin) toast('The matching seam on the other side was sewn too.');
  },
  onSimState(msg) { if (msg) toast(msg); render(); },
  onSimError(err) { reportError(err, 'simulation'); toast('The drape stopped because of an error. Reset and try again.'); render(); },
};

// ---------- undo ----------

const snapshot = () => JSON.stringify({ mannequin: app.doc.mannequin, garment: app.doc.garment });
const undoStack = [snapshot()], redoStack = [];
function pushHistory() {
  const s = snapshot();
  if (s === undoStack[undoStack.length - 1]) return;
  undoStack.push(s); if (undoStack.length > 120) undoStack.shift();
  redoStack.length = 0;
  if (!autosave.save(app.doc)) toast('Could not save on this device: storage is full.');
}
function restore(s) {
  Object.assign(app.doc, JSON.parse(s));
  app.sel = { piece: app.piece(app.sel.piece) ? app.sel.piece : null, pt: null, seg: null, ring: 0, cord: null, seam: null };
  app.pendingEdge = null; app.mode = null; app.cutPts = [];
  autosave.save(app.doc); render();
}
const undo = () => { app.mate = null; if (undoStack.length > 1) { redoStack.push(undoStack.pop()); restore(undoStack[undoStack.length - 1]); } };
const redo = () => { app.mate = null; if (redoStack.length) { const s = redoStack.pop(); undoStack.push(s); restore(s); } };

// ---------- helpers ----------

const fmt = cm => app.doc.mannequin.units === 'in' ? `${(cm / 2.54).toFixed(1)} in` : `${cm.toFixed(1)} cm`;
app.fmt = cm => fmt(cm);
app.toast = t => toast(t);
function toast(text, ms = 4200) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function seamInfo(seam) {
  const sides = seamSides(seam).map(sd => sd.map(e => { const p = app.piece(e.p), ed = p && edgeById(p, e.e); return ed ? { p, ed } : null; }));
  if (sides.some(sd => sd.some(x => !x))) return null;
  const [la, lb] = sides.map(sd => sd.reduce((t, x) => t + x.ed.sew, 0)), names = sd => sd.map(x => `${x.p.name} ${x.ed.name}`).join(' + ');
  const diff = Math.abs(la - lb), rel = diff / Math.max(la, lb);
  return { la, lb, ea: { length: la }, eb: { length: lb }, diff, rel, warn: rel > 0.1 && diff > 1.5, label: `${names(sides[0])} to ${names(sides[1])}`, parts: sides[0].length + sides[1].length };
}
function addSeam(a, b, rev) {
  const g = app.doc.garment, used = new Set(g.seams.map(s => s.color));
  const seam = { id: uid('s'), a, b, rev, color: SEAM_COLORS.find(c => !used.has(c)) || SEAM_COLORS[g.seams.length % SEAM_COLORS.length] };
  g.seams.push(seam);
  return seam;
}
/** The edge that mirrors an edge: the same edge on a mirrored piece's twin, or the edge across the fold line of a piece on the fold. */
function mirrorEnd(end) {
  const p = app.piece(end.p); if (!p) return null;
  if (p.twin) { const t = app.piece(p.twin.id); return t && edgeById(t, end.e) ? { p: t.id, e: end.e } : null; }
  const f = p.fold, ed = f && edgeById(p, end.e); if (!ed) return null;
  const [px, py] = f.u ? f.p : [f.ax, 0], [ux, uy] = f.u || [0, 1];
  const mir = ([x, y]) => { const d = (x - px) * uy - (y - py) * ux; return [x - 2 * d * uy, y + 2 * d * ux]; };
  const near = (q, r) => Math.hypot(q[0] - r[0], q[1] - r[1]) < 0.3, a = mir(ed.poly[0]), b = mir(ed.poly[ed.poly.length - 1]);
  // (the mirror image of an edge of a cut-out is an edge of the cut-out's own mirror image, which is another ring)
  const hit = edges(p).find(e => !e.dart === !ed.dart && ((e.ring === ed.ring && near(e.poly[0], b) && near(e.poly[e.poly.length - 1], a))
    || (ed.ring > 0 && e.ring > 0 && e.ring !== ed.ring && ((near(e.poly[0], b) && near(e.poly[e.poly.length - 1], a)) || (near(e.poly[0], a) && near(e.poly[e.poly.length - 1], b))))));
  return hit ? { p: p.id, e: hit.id } : null;
}
const endKey = e => `${e.p}:${e.e}`;
/** A seam's mirror image as { a, b, ax?, bx?, rev }, or null when it has none or is its own. */
function mirrorOf(seam) {
  const [A, B] = seamSides(seam).map(sd => sd.map(mirrorEnd));
  if ([...A, ...B].some(e => !e)) return null;
  const mine = new Set(seamSides(seam).flat().map(endKey));
  if ([...A, ...B].every(e => mine.has(endKey(e)))) return null;
  // an edge found across a fold runs the other way round the piece, so the direction of the seam turns with it
  const turned = !!app.piece(seam.a.p)?.fold !== !!app.piece(seam.b.p)?.fold;
  return { a: A[0], b: B[0], ...(A.length > 1 ? { ax: A.slice(1) } : {}), ...(B.length > 1 ? { bx: B.slice(1) } : {}), rev: seam.rev == null ? null : turned ? !seam.rev : seam.rev };
}
/** The seam already sewn that is the mirror image of this one. */
function mirrorSeam(seam) {
  const m = mirrorOf(seam); if (!m) return null;
  const want = new Set(seamSides(m).flat().map(endKey));
  return app.doc.garment.seams.find(s => s !== seam && seamSides(s).flat().length === want.size && seamSides(s).flat().every(e => want.has(endKey(e)))) || null;
}
/** Sew the mirror image of a seam too, where its edges are free. Returns the new seam. */
function sewMirror(seam) {
  const m = mirrorOf(seam); if (!m || seamSides(m).flat().some(e => sewn(app.piece(e.p), e.e))) return null;
  const made = addSeam(m.a, m.b, m.rev); if (m.ax) made.ax = m.ax; if (m.bx) made.bx = m.bx; if (seam.g) made.g = seam.g; if (seam.via) made.via = seam.via;
  return made;
}
/** Walking a seam from one edge: what it is sewn to, both lengths, and whether they are true. */
function walkEdge(piece, edgeId) {
  const out = [];
  for (const s of app.doc.garment.seams) {
    const sides = seamSides(s), k = sides.findIndex(sd => sd.some(e => e.p === piece.id && e.e === edgeId)); if (k < 0) continue;
    const info = seamInfo(s); if (!info) continue;
    const mine = k ? info.lb : info.la, other = k ? info.la : info.lb, to = sides[1 - k].map(e => { const q = app.piece(e.p), ed = q && edgeById(q, e.e); return ed ? `${q === piece ? '' : q.name + ' '}${ed.name}` : ''; }).join(' + ');
    out.push({ off: info.diff > 0.1, diff: mine - other, text: `Sewn to ${to}: ${app.fmt(mine)} here, ${app.fmt(other)} there, ${info.diff > 0.1 ? `${app.fmt(info.diff)} ${mine > other ? 'longer' : 'shorter'}` : 'true'}.` });
  }
  return out;
}
const sewn = (piece, edgeId) => app.doc.garment.seams.some(s => seamSides(s).flat().some(e => e.p === piece.id && e.e === edgeId));
/** Sew a cut-out closed as a dart, where its shape allows. Returns how many seams were added. */
function sewCut(piece, r) {
  const todo = cutSeams(piece, r).filter(s => !sewn(piece, s.a.e) && !sewn(piece, s.b.e));
  for (const s of todo) addSeam(s.a, s.b, s.rev);
  return todo.length;
}
const pullButtons = (act, cur) => '<span class="lbl">Pull in to</span>' + [[1, 'Off'], [0.85, '85%'], [0.7, '70%'], [0.55, '55%'], [0.4, '40%']].map(([v, l]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${(cur > 0 && cur < 1 ? cur : 1) === v}">${l}</button>`).join('');
/** Drop the ends of seams whose piece or edge no longer exists, and seams left with nothing on one side. */
function pruneSeams() {
  const g = app.doc.garment, ok = e => { const p = app.piece(e.p); return p && edgeById(p, e.e); };
  g.seams = g.seams.filter(s => {
    const [A, B] = seamSides(s).map(sd => sd.filter(ok));
    if (!A.length || !B.length) return false;
    s.a = A[0]; s.b = B[0];
    if (A.length > 1) s.ax = A.slice(1); else delete s.ax;
    if (B.length > 1) s.bx = B.slice(1); else delete s.bx;
    return true;
  });
}
function addPieces(list) {
  const g = app.doc.garment;
  let right = 0;
  for (const p of g.pieces) right = Math.max(right, bounds(p).x1 + p.pos.x);
  tidy(list);
  const used = g.pieces.length;
  list.forEach((p, i) => { p.pos.x += g.pieces.length ? right + 8 : 0; if (!p.color) p.color = PIECE_COLORS[(used + i) % PIECE_COLORS.length]; g.pieces.push(p); });
  app.sel.piece = list[list.length - 1].id; app.sel.seam = null;
  app.commit();
  view2d.fit(); render();
}
function removePiece(id) {
  const g = app.doc.garment;
  g.pieces = g.pieces.filter(p => p.id !== id);
  pruneSeams();
  if (app.sel.piece === id) app.sel.piece = null;
  app.commit();
}

// ---------- measurements as names in number fields ----------

/** The body's measurements by name, in the units on screen: waist, front_waist, waist_to_hip and so on. */
function measures() {
  const mq = app.doc.mannequin, f = mq.units === 'in' ? 2.54 : 1, out = {};
  for (const [k] of FIELDS) if (Number.isFinite(mq.m[k])) out[k.replace(/[A-Z]/g, c => '_' + c.toLowerCase())] = mq.m[k] / f;
  out.height = statureOf(mq.m) / f;
  const L = app.body?.L;
  if (L) for (const [k, y] of [['bust', L.yBust], ['waist', L.yWaist], ['hip', L.yHip]]) { const share = app.body.frontShare(y); out[`front_${k}`] = out[k] * share; out[`back_${k}`] = out[k] * (1 - share); }
  return out;
}
/** Work out a typed sum such as "front_waist / 2 + 1.5". Returns NaN when it does not make sense. */
function calc(text, vars = measures()) {
  const src = String(text).replace(/,/g, '.').toLowerCase().replace(/\s+/g, '');
  let i = 0;
  const atom = () => {
    if (src[i] === '(') { i++; const v = sum(); if (src[i] !== ')') return NaN; i++; return v; }
    if (src[i] === '-') { i++; return -atom(); }
    const m = /^(\d+\.?\d*|\.\d+)|^[a-z_][a-z0-9_]*/.exec(src.slice(i));
    if (!m) return NaN;
    i += m[0].length;
    return m[1] !== undefined ? parseFloat(m[1]) : m[0] in vars ? vars[m[0]] : NaN;
  };
  const prod = () => { let v = atom(); while (src[i] === '*' || src[i] === '/') { const op = src[i++], w = atom(); v = op === '*' ? v * w : v / w; } return v; };
  const sum = () => { let v = prod(); while (src[i] === '+' || src[i] === '-') { const op = src[i++], w = prod(); v = op === '+' ? v + w : v - w; } return v; };
  if (!src) return NaN;
  const v = sum();
  return i === src.length && Number.isFinite(v) ? v : NaN;
}
const val = el => calc(el.value);

// ---------- modal dialogs ----------

const modal = $('modal');
function openModal(html, wire, setup) {
  return new Promise(resolve => {
    modal.classList.remove("fx");
    modal.innerHTML = `<form method="dialog">${html}</form>`;
    const done = v => { modal.onclose = null; if (modal.open) modal.close(); resolve(v); };
    if (setup) setup(modal, done);
    // Number fields also take measurement names: one tap turns them into fields you can type a sum in.
    const nums = [...modal.querySelectorAll('.num input[type=number]')], end = modal.querySelector('.row.end');
    if (nums.length && end) {
      const vars = measures(), box = document.createElement('div');
      box.className = 'vars';
      box.innerHTML = `<button type="button" class="btn small" data-fx>Use a measurement…</button><p class="note" data-fxout hidden></p><div class="chips" hidden>${Object.entries(vars).map(([k, v]) => `<button type="button" data-var="${k}">${k} <small>${+v.toFixed(1)}</small></button>`).join('')}</div>`;
      end.before(box);
      let last = nums[0];
      const out = box.querySelector('[data-fxout]');
      const show = () => { const v = calc(last.value, vars); out.textContent = /[a-z_*/+()]/i.test(last.value) ? (Number.isFinite(v) ? `= ${+v.toFixed(2)}` : 'That sum does not work out yet. Use the names below with + - * / and brackets.') : 'Type a sum, for example front_waist / 2 + 1.5, or tap a name.'; };
      for (const el of nums) { el.addEventListener('focus', () => { last = el; if (el.type === 'text') show(); }); el.addEventListener('input', () => { if (el.type === 'text') show(); }); }
      box.querySelector('[data-fx]').addEventListener('click', e => {
        for (const el of nums) { el.type = 'text'; el.inputMode = 'text'; el.autocapitalize = 'off'; el.autocomplete = 'off'; el.spellcheck = false; }
        e.currentTarget.hidden = true; out.hidden = false; box.querySelector('.chips').hidden = false; modal.classList.add('fx'); last.focus(); show();
      });
      box.querySelector('.chips').addEventListener('click', e => {
        const b = e.target.closest('[data-var]'); if (!b) return;
        const plain = /^[\d.,\s]*$/.test(last.value), at = last.selectionStart ?? last.value.length;
        last.value = plain ? b.dataset.var : last.value.slice(0, at) + b.dataset.var + last.value.slice(last.selectionEnd ?? at);
        last.focus(); last.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    modal.onclose = () => done(null);
    modal.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); done(null); }));
    modal.querySelector('form').addEventListener('submit', e => { e.preventDefault(); done(wire ? wire(modal) : true); });
    modal.showModal();
    modal.querySelector('input, select')?.select?.();
  });
}
// Light dismiss for browsers without <dialog closedby>.
modal.addEventListener('click', e => { if (e.target === modal && !('closedBy' in HTMLDialogElement.prototype)) modal.close(); });
const askText = (title, label, value = '', ok = 'Save') => openModal(
  `<h3>${esc(title)}</h3><label class="field"><span>${esc(label)}</span><input name="v" type="text" value="${esc(value)}" maxlength="60" required autocomplete="off"></label>
   <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">${esc(ok)}</button></div>`,
  m => m.querySelector('input').value.trim() || null);
const confirmBox = (title, text, ok = 'OK') => openModal(
  `<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">${esc(ok)}</button></div>`);

// ---------- rendering of the controls ----------

function render() {
  try {
    view3d.sync();
    view2d.render();
    renderChrome();
    if ($('drawer-body').open) renderBodyPanel();
    if ($('drawer-garment').open) renderGarmentPanel();
  } catch (err) { reportError(err, 'render'); }
}

// Small diagrams on the drafting buttons, in the manner of pattern-making step drawings: outlined panels, a shaded gap where volume is added.
const ACT_ICONS = {
  'cut-start': '<path d="M4 5.500h16v13H4z"/><path d="M14.500 2.500 9.500 21.500"/>',
  'spread-start': '<path class="v" d="M9 5.500h6v13H9z"/><path d="M2 5.500h7v13H2zM15 5.500h7v13h-7z"/><path d="M12 10v4M10 12h4"/>',
  'glue-start': '<path d="M6.500 5.500h11v13h-11z"/><path d="M12 5.500v13" stroke-dasharray="2 2"/><path d="M.8 12h3.400m-1.600-1.800L4.400 12l-1.800 1.800M23.200 12h-3.400m1.600-1.800L19.600 12l1.800 1.800"/>',
  mirror: '<path d="M10 5.500H3.500v13H10"/><path d="M14 5.500h6.500v13H14" stroke-dasharray="2 2"/><path d="M12 3v18"/>',
  'fold-on': '<path d="M12 6.500H4.500v12H12"/><path d="M12 6.500h7.500v12H12" stroke-dasharray="2 2"/><path d="M12 3v18" stroke-dasharray="4 2 1 2"/>',
  unfold: '<path d="M12 6.500H4.500v12H12"/><path d="M12 6.500h7.500v12H12M12 6.500v12" stroke-dasharray="2 2"/><path d="M8 3.800c2.500-1.800 5.500-1.800 8 0m0 0-2.300-.2m2.300.2-.5-2.200"/>',
  'dart-add': '<path d="M4 5.500h16v13h-5.500L12 9.500l-2.500 9H4z"/>',
  'diamond-add': '<path d="M4 4.500h16v15H4z"/><path d="M12 7l2.500 5-2.500 5-2.500-5z"/>',
  'dart-move': '<path d="M3 4.500h14v13h-4.500L10 9l-2.500 8.500H3z"/><path d="M14 21.500c3.500-.5 6.500-3 7.500-6.500m0 0-2.200 1.200m2.200-1.200.9 2.300"/>',
  'dart-true': '<path d="M5.500 20.500 12 4l6.500 16.500"/><path d="M7.300 12.600l2.600 1M16.700 12.600l-2.600 1"/>',
  'cord-add': '<path d="M4 4.500h16v15H4z"/><path d="M4 12c1.300-2.400 2.700-2.400 4 0s2.700 2.400 4 0 2.700-2.400 4 0 2.700 2.400 4 0"/>',
  pleats: '<path d="M2.500 8h3.500l2.500 7 2.500-7h2l2.500 7 2.500-7h3.500"/><path d="M2.500 19h19" stroke-dasharray="2 2"/>',
  drawstring: '<path d="M2.500 9c1.200-3 2.400-3 3.600 0s2.400 3 3.600 0 2.400-3 3.600 0 2.400 3 3.600 0 2.400-3 3.600 0"/><path d="M2.500 17h19m-19 0 2-1.800m-2 1.800 2 1.800m17-1.800-2-1.800m2 1.800-2 1.800"/>',
  'seg-lock': '<path d="M6.500 11h11v9h-11zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
  'seg-dir': '<path d="M4 17 16 5M8 21 20 9"/>',
  'pt-pin': '<path d="M12 21v-7M7.500 14h9M9 14V5.500h6V14M8 5.500h8"/>',
  'pt-ang': '<path d="M4 19.500h16.500M4 19.500 15 5.500M11 19.500a7 7 0 0 0-2.200-5.300"/>',
  'pt-sq': '<path d="M5 4v15.500h15.500M5 13.500h6v6"/>',
  'seg-hold': '<path d="M3 8c3-2.500 6-2.500 9 0s6 2.500 9 0M3 13c3-2.500 6-2.500 9 0s6 2.500 9 0"/><path d="M12 15.500v5m-2.500-2 2.500 2 2.500-2" transform="rotate(180 12 18)"/>',
  'seg-len': '<path d="M2.500 8.500h19v7h-19z"/><path d="M6.500 8.500v3M10.200 8.500v4M13.900 8.500v3M17.600 8.500v4"/>',
};
function bar(el, html) {
  if (el.dataset.html !== html) {
    el.innerHTML = html; el.dataset.html = html;
    for (const b of el.querySelectorAll('button[data-act]')) { const i = ACT_ICONS[b.dataset.act]; if (i) b.insertAdjacentHTML('afterbegin', `<svg class="ai" viewBox="0 0 24 24" aria-hidden="true">${i}</svg>`); }
  }
  el.hidden = !html;
}

const HINT_ICONS = {
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 7.6 21 19M8.5 16.4 21 5"/>',
  sew: '<path d="M3 21 15.500 8.500"/><ellipse cx="17.600" cy="6.400" rx="3" ry="1.300" transform="rotate(-45 17.600 6.400)"/><path d="M17.600 6.400c4.500 2.500 4 8-.5 9.500s-5 2.500-4 5.100"/>',
  glue: '<g transform="rotate(35 12 12)"><path d="M8 12.500h8V21a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM7 10h10v2.500H7zM9.500 10V5a2.500 2.500 0 0 1 5 0v5"/></g>',
  draw: '<path d="M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500"/>',
  'dart-move': '<path d="M4 20 12 4l8 16"/><path d="M9 20a3.500 3.500 0 0 1 6 0"/>',
};
function renderChrome() {
  const g = app.doc.garment, piece = app.piece(app.sel.piece), running = view3d.running;
  $('garment-name').textContent = g.name; $('body-name').textContent = app.doc.mannequin.name;
  $('undo').disabled = undoStack.length < 2; $('redo').disabled = !redoStack.length;
  $('simulate').textContent = running ? 'Pause' : view3d.draped ? 'Continue' : 'Simulate';
  $('simulate').classList.toggle('running', running);
  $('reset').disabled = !view3d.draped;
  $('fabric').textContent = `${FABRICS[fabricKey(g.fabric)].label} ▾`;
  $('pose').textContent = `${POSES[app.doc.pose].label} ▾`;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === app.tool);

  // 2D hints and actions
  let hint = '', acts = '';
  const twin = piece && piece.twin && app.piece(piece.twin.id);
  const mirrorBtn = (twin ? '<button data-act="unlink">Unlink mirror</button>' : '<button data-act="mirror">Mirror</button>') + (piece && piece.fold ? '<button data-act="fold-off">Unlink fold</button>' : '<button data-act="fold-on">On the fold</button>');
  const placeBtn = piece ? `<button data-act="place-menu" aria-haspopup="menu">${snapIcon(piece.placement?.snap)}${piece.placement ? esc(app.snapLabel(piece.placement.snap)) : 'Put on body'} ▾</button>` : '';
  if (app.tool === 'draw') {
    const n = app.draft?.length || 0;
    hint = n ? n < 3 ? 'Tap the next corner.' : 'Tap the next corner, or tap the first one again to close the piece.' : 'Draw a piece: tap where each corner goes. Squares are 10 cm.';
    acts = `<b>New piece</b><button data-act="draw-undo"${n ? '' : ' disabled'}>Undo corner</button><button data-act="draw-done" class="primary"${n < 3 ? ' disabled' : ''}>Finish</button><button data-act="draw-cancel">Cancel</button>`;
  } else if (!g.pieces.length) hint = 'No pieces yet. Add one with “+ Piece”, or load the example dress from there.';
  else if (app.tool === 'edit') {
    const r = piece ? app.sel.ring || 0 : 0, ring = piece && (rings(piece)[r] || piece.pts), cord = piece && app.sel.cord !== null && piece.cords?.[app.sel.cord];
    const dia = r ? diamond(ring) : null, both = r && piece.fold && cutMate(piece, r) ? ' The same dart on the other half follows.' : '';
    const cutHint = (dia ? 'Diamond dart. Drag the handle in its middle to move all of it. The two side points move together; each end point sets the length on its side.' : 'Cut-out. Drag the handle in its middle to move all of it, or a point to reshape it.') + both;
    const cutActs = () => (dia ? `<b>Diamond dart · value ${fmt(dia.w)}, ${fmt(dia.len)} long</b>` : '') + '<button data-act="cut-rot" data-v="-5" aria-label="Turn the cut-out left by 5 degrees">⟲ Turn</button><button data-act="cut-rot" data-v="5" aria-label="Turn the cut-out right by 5 degrees">Turn ⟳</button>' + (edges(piece).some(e => e.ring === r && sewn(piece, e.id)) ? '' : '<button data-act="cut-sew">Sew closed as a dart</button>') + `<button data-act="cut-del" class="danger">Delete ${dia ? 'dart' : 'cut-out'}</button>`;
    if (!piece) hint = 'Tap a piece to reshape it: move its edges and points, cut it, glue it, pleat it.';
    else if (app.mode === 'cut') {
      hint = app.cutPts.length > 1 ? 'Drag a mark along the outline, or tap the outline, to move the seam line. Press Cut when it is right.' : app.cutPts.length ? 'Now tap the outline where the new seam line should end.' : 'Adding a seam line: tap the outline where it should start, then where it should end.';
      acts = `<b>Cut</b>${app.cutPts.length > 1 ? '<button data-act="cut-go">Cut</button>' : ''}<button data-act="mode-cancel">Cancel</button>`;
    } else if (app.mode === 'spread') {
      hint = app.cutPts.length > 1 ? 'Drag a mark along the outline, or tap the outline, to move the slash line. Press Spread when it is right.' : app.cutPts.length ? 'Now tap the outline where the slash line should end.' : 'Cut and spread: tap the outline where the slash line starts, then where it ends.';
      acts = `<b>Cut and spread</b>${app.cutPts.length > 1 ? '<button data-act="cut-go">Spread…</button>' : ''}<button data-act="mode-cancel">Cancel</button>`;
    } else if (app.mode === 'dart-move') {
      hint = 'Pivoting the dart: drag along the outline, or tap it, where the dart should open instead. The dart point stays put and the piece turns around it.';
      acts = '<b>Pivot dart around its point</b><button data-act="mode-cancel">Cancel</button>';
    } else if (app.mode === 'glue') {
      hint = 'Removing a seam line: tap the edge of another piece to glue it on. That piece moves over and the two become one.';
      acts = '<b>Glue</b><button data-act="mode-cancel">Cancel</button>';
    } else if (cord) {
      hint = 'Drawstring across the piece. Drag its ends to move it.';
      acts = pullButtons('cord-pull', cord.pull) + '<button data-act="cord-del" class="danger">Delete drawstring</button>';
    } else if (app.sel.pt !== null && ring[app.sel.pt]) {
      const p = ring[app.sel.pt];
      if (p.dart && !r) {
        const d = dartInfo(ring, dartStart(ring, app.sel.pt));
        const la = Math.hypot(d.A.x - d.P.x, d.A.y - d.P.y), lb = Math.hypot(d.B.x - d.P.x, d.B.y - d.P.y), off = Math.abs(la - lb) > 0.1;
        hint = off ? `The dart arms are ${fmt(la)} and ${fmt(lb)}. They should match: true the dart.` : 'Drag the dart point to swing or lengthen the dart, drag a dart arm to slide it along the edge.';
        acts = `<b>Dart · value ${fmt(d.w)}, ${fmt(d.len)} long</b>${off ? '<button data-act="dart-true" class="primary">True dart</button>' : ''}<button data-act="dart-rot" data-v="-5" aria-label="Swing the dart left by 5 degrees">⟲ Swing</button><button data-act="dart-rot" data-v="5" aria-label="Swing the dart right by 5 degrees">Swing ⟳</button><button data-act="dart-edit">Size and angle…</button><button data-act="dart-move">Pivot around its point</button><button data-act="dart-del" class="danger">Delete dart</button>`;
      }
      else if (p.dart) { hint = 'Dart point.'; acts = '<button data-act="dart-del" class="danger">Delete dart</button>'; }
      else if (r) { hint = cutHint; acts = `${cutActs()}<button data-act="pt-del" class="danger"${ring.length <= 3 ? ' disabled' : ''}>Delete point</button>`; }
      else {
        const onF = !r && onFoldLine(piece, p);
        hint = onF && p.smooth ? 'This point is on the fold line and slides along it. Make it a curve handle to get one curve across the fold.' : p.smooth ? 'A round point lies inside an edge. As a curve handle it bends the line without lying on it.' : 'A square point is a corner: edges start and end at corners. Blending it makes the line flow through.';
        const ca = p.smooth ? null : cornerAt(piece, app.sel.pt);
        if (ca) hint = `Corner of ${Math.round(ca.deg)}°${p.an ? ', locked' : ''}${p.pin ? ', pinned' : ''}.`; else if (p.pin) hint = 'Pinned point.';
        acts = `${ca ? `<b>${Math.round(ca.deg)}°</b>` : ''}<button data-act="pt-move"${p.pin ? ' disabled' : ''}>Move by…</button><button data-act="pt-pin" aria-pressed="${!!p.pin}">${p.pin ? 'Unpin' : 'Pin point'}</button>${ca ? `<button data-act="pt-ang" aria-pressed="${!!p.an}">${p.an ? 'Unlock angle' : 'Lock angle'}</button><button data-act="pt-sq">Square corner</button>` : ''}${p.smooth ? '<button data-act="pt-handle">Make curve handle</button><button data-act="edge-curve">Curve through points</button>' : ''}<button data-act="pt-kind">${p.smooth ? 'Make corner' : 'Blend'}</button><button data-act="pt-del" class="danger"${ring.length <= 3 ? ' disabled' : ''}>Delete point</button>`;
      }
    } else if (app.sel.seg !== null && ring[app.sel.seg]) {
      const a = ring[app.sel.seg], leg = a.dart === 1 || a.dart === 2, ed = edgeAt(piece, r, app.sel.seg)?.edge;
      const straightSeg = !a.c && !r && !leg, straightEdge = ed && !ed.dart && ed.chains.length === 1 && ed.poly.length === 2;
      const b2 = ring[(app.sel.seg + 1) % ring.length], many = !leg && (a.smooth || b2.smooth) && !a.dart && !b2.dart;
      const shape = `<button data-act="seg-add">Add point</button><button data-act="seg-curve">${a.c ? 'Make straight' : 'Make curved'}</button>${a.c && a.c.length === 4 ? '<button data-act="seg-one">One handle</button>' : ''}${many ? '<button data-act="edge-curve">Curve through points</button>' : ''}`;
      if (r) { hint = cutHint; acts = cutActs() + shape; }
      else if (leg || !ed) { hint = 'Dart arm. Drag it to slide the dart along its edge.'; acts = shape + '<button data-act="dart-del" class="danger">Delete dart</button>'; }
      else {
        hint = ed.pleat ? `Pleated: ${ed.pleat.n} × ${fmt(ed.pleat.w)}, ${fmt(ed.sew)} when sewn.` : ed.gather ? `Drawstring pulls this edge in to ${fmt(ed.length * ed.gather)}.` : 'Drag the edge to move all of it.';
        const wk = walkEdge(piece, ed.id); if (wk.length) hint = (/\d/.test(hint) ? hint + ' ' : '') + wk.map(w => w.text).join(' ');
        acts = `<b>${esc(ed.name)} · ${fmt(ed.length)}</b>${straightSeg ? '<button data-act="seg-len">Length…</button>' : ''}<button data-act="seg-lock" aria-pressed="${!!piece.pts[ed.from]?.lk}">${piece.pts[ed.from]?.lk ? 'Unlock length' : 'Lock length'}</button><button data-act="seg-dir" aria-pressed="${piece.pts[ed.from]?.dr != null}">${piece.pts[ed.from]?.dr != null ? 'Unlock direction' : 'Lock direction'}</button><button data-act="seg-hold" aria-pressed="${!!piece.pts[ed.from]?.hd}">${piece.pts[ed.from]?.hd ? 'Release from body' : 'Hold at body'}</button><button data-act="glue-start">Glue to…</button>${straightEdge ? '<button data-act="unfold">Unfold (on the fold)</button>' : ''}${shape}<button data-act="dart-add">Add dart</button>`;
      }
    } else if (r && ring) { hint = cutHint; acts = cutActs(); }
    else {
      hint = twin ? 'Linked to its mirror image: reshape one and the other follows.' : 'Drag the piece to move it, or an edge or a point to reshape it. Tap an edge for darts or glue.';
      acts = `<b>${esc(piece.name)}</b><button data-act="cut-start">Cut</button><button data-act="spread-start">Cut and spread</button>${mirrorBtn}<button data-act="dart-add">Dart</button><button data-act="diamond-add">Diamond dart</button><button data-act="dup">Duplicate</button>`;
    }
  } else if (app.tool === 'move') {
    hint = piece ? (piece.placement ? `Drag the piece on the body to slide it. Turn it, or bring it closer, with the buttons.${twin ? ' Its mirror image moves the same way.' : ''}` : 'Choose where this piece goes on the body.') : 'Tap a piece to put it on the body.';
    if (piece) acts = `<b>${esc(piece.name)}</b>${placeBtn}${piece.placement ? PLACE_ACTS : ''}<button data-act="rename">Rename</button><label class="swatch" title="Colour"><input type="color" data-act="color" value="${esc(piece.color)}"></label><button data-act="print-menu" aria-haspopup="menu">${PRINTS[printOf(piece) || 'plain'].label} ▾</button><button data-act="del" class="danger">Delete</button>`;
  } else if (app.tool === 'sew') {
    const seam = g.seams.find(s => s.id === app.sel.seam), info = seam && seamInfo(seam);
    const pend = app.pendingEdge && app.piece(app.pendingEdge.p), pe = pend && edgeById(pend, app.pendingEdge.e), cord = piece && app.sel.cord != null && piece.cords?.[app.sel.cord];
    if (app.joinSeam && g.seams.some(s => s.id === app.joinSeam)) { hint = 'Tap the edge to add to this seam. It joins the shorter side, end to end with the edges already there.'; acts = '<button data-act="sew-cancel">Cancel</button>'; }
    else if (app.pendingEdge) {
      hint = 'Now tap the edge to sew it to. Or pleat this edge, or run a drawstring along it.';
      acts = (pe ? `<b>${esc(pe.name)} · ${fmt(pe.length)}</b>${pe.dart ? '' : `<button data-act="pleats" aria-pressed="${!!pe.pleat}">Pleats…</button><button data-act="drawstring" aria-pressed="${!!pe.gather}">Drawstring…</button>`}` : '') + '<button data-act="sew-cancel">Cancel</button>';
    }
    else if (cord) { hint = 'Drawstring across the piece. Drag its ends to move it.'; acts = pullButtons('cord-pull', cord.pull) + '<button data-act="cord-del" class="danger">Delete drawstring</button>'; }
    else if (piece && !info) { hint = 'Tap an edge to sew, pleat or draw it in.'; acts = `<b>${esc(piece.name)}</b><button data-act="cord-add">Drawstring across</button>`; }
    else if (info) {
      const n = g.seams.indexOf(seam) + 1;
      hint = `Seam ${n}: ${info.label} (${fmt(info.ea.length)} and ${fmt(info.eb.length)}${info.diff > 0.1 ? `, ${fmt(info.diff)} of ease` : ', true'}).`;
      acts = (info.warn && !seam.ok ? `<span class="warn">These edges are not true: they differ by ${fmt(info.diff)}. The longer one will be eased or gathered in.</span><button data-act="seam-keep">Keep seam</button>` : '')
        + '<button data-act="seam-add">Add another edge</button>' + (seam.a.p !== seam.b.p ? `<button data-act="seam-lay" aria-pressed="${app.lay?.seam === seam.id}">Lay side by side</button>${app.lay?.seam === seam.id ? '<button data-act="seam-lay-end">Meet at the other end</button>' : ''}` : '') + pullButtons('gather', seam.g) + `<button data-act="seam-neck" aria-pressed="${seam.via === 'neck'}">Tie behind neck</button><button data-act="seam-flip">Reverse direction</button><button data-act="seam-del" class="danger">Remove seam</button>`;
    } else hint = 'Tap an edge, then the edge to sew it to. Tap a coloured edge to change its seam.';
  }
  // only steps in progress and figures are shown; the standing tips would sit on top of the work
  const quiet = !app.mode && app.tool !== 'draw' && !app.pendingEdge && !app.joinSeam && g.pieces.length && !/\d/.test(hint);
  // a step in progress shows as an icon (tap it for the words); figures stay as text
  const step = app.tool === 'draw' ? 'draw' : app.mode === 'spread' ? 'cut' : app.mode || (app.pendingEdge || app.joinSeam ? 'sew' : null);
  const h2 = $('hint2d'), ico = !app.note && step && HINT_ICONS[step];
  h2.classList.toggle('ico', !!ico);
  if (ico) { h2.innerHTML = `<button aria-label="${esc(hint)}"><svg viewBox="0 0 24 24">${ico}</svg></button>`; h2.dataset.text = hint; }
  else h2.textContent = app.note || (quiet ? '' : hint);
  bar($('actions2d'), acts);

  // 3D hints and actions
  let a3 = '';
  if (!running && piece) a3 = piece.placement ? placeBtn + PLACE_ACTS : placeBtn;
  bar($('actions3d'), a3);
}

// ---------- where a piece goes on the body ----------

const PLACE_ACTS = '<button data-act="rot-l" aria-label="Turn the piece left by 5 degrees">⟲ Turn</button><button data-act="rot-r" aria-label="Turn the piece right by 5 degrees">Turn ⟳</button><button data-act="closer">Closer</button><button data-act="further">Further</button>';
const PLACES = ['flat-neck', 'flat-waist', 'flat-hips', 'torso-front', 'torso-back', 'torso-left', 'torso-right', 'hips-front', 'hips-back', 'hips-left', 'hips-right', 'shoulder-left', 'shoulder-right', 'arm-left', 'arm-right', 'leg-left-front', 'leg-right-front', 'leg-left-back', 'leg-right-back', 'neck-front', 'neck-back'];
/** A little figure with one part picked out. Parts seen from behind are drawn hollow. */
function snapIcon(id) {
  const [part, side] = (id || '').split(/-(.*)/), back = /back/.test(side || ''), fill = d => `<path class="${back ? 'on hollow' : 'on'}" d="${d}"/>`, line = d => `<path class="on line${back ? ' dash' : ''}" d="${d}"/>`;
  const on = !id ? '' : part === 'torso' ? fill(side === 'left' ? 'M12 8.5h4.5l-1.2 7.5H12z' : side === 'right' ? 'M7.5 8.5H12V16H8.7z' : 'M7.5 8.5h9L15.3 16H8.7z')
    : part === 'hips' ? fill(side === 'left' ? 'M12 16.8h3.3l1.2 4.4H12z' : side === 'right' ? 'M8.7 16.8H12v4.4H7.5z' : 'M8.7 16.8h6.6l1.2 4.4h-9z')
    : part === 'flat' ? line(`M4 ${side === 'neck' ? 8.6 : side === 'waist' ? 16.4 : 19.2}a8 2 0 1 0 16 0a8 2 0 1 0-16 0`)
    : part === 'shoulder' ? line(side === 'left' ? 'M14.6 12.500V8.200' : 'M9.400 12.500V8.200')
    : part === 'arm' ? line(side === 'left' ? 'M18.3 9.6 20.4 18' : 'M5.7 9.6 3.6 18')
    : part === 'leg' ? line(/^left/.test(side) ? 'M14.2 22 14.6 27' : 'M9.8 22 9.4 27')
    : fill('M10.6 5.6h2.8v2.6h-2.6z');
  return `<svg class="fig" viewBox="0 0 24 28" aria-hidden="true"><circle cx="12" cy="3.4" r="2.3"/><path d="M11 5.8h2v2.4h-2zM7.5 8.5h9L15.3 16H8.7zM8.7 16.8h6.6l1.2 4.4h-9z"/><path class="line" d="M5.7 9.6 3.6 18M18.3 9.6 20.4 18M9.8 22 9.4 27M14.2 22 14.6 27"/>${on}</svg>`;
}
// The menu closes itself: on a tap anywhere outside it, on Escape, or on a second tap of the button that opened it.
// It is a plain positioned box, not a popover: the popover API is missing in Safari before iOS 17, where the menu
// then opened but could never be closed.
const menuShut = { t: -1e9, by: null };
let menuBy = null;
function closeMenu() { menu.hidden = true; }
addEventListener('pointerdown', e => {
  if (menu.hidden || menu.contains(e.target)) return;
  menuShut.t = performance.now(); menuShut.by = menuBy; closeMenu();
}, true);
function openMenu(anchor, html, cls = '') {
  if (performance.now() - menuShut.t < 600 && menuShut.by === (anchor.id || anchor.dataset.act)) return; // the tap that closed it was on its own button
  menuBy = anchor.id || anchor.dataset.act;
  menu.className = `menu ${cls}`; menu.innerHTML = html;
  menu.hidden = false;
  const r = anchor.getBoundingClientRect(), m = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.width - 8))}px`;
  menu.style.top = `${r.bottom + 6 + m.height > innerHeight - 8 ? Math.max(8, r.top - 6 - m.height) : r.bottom + 6}px`;
}

// ---------- cut and spread ----------

async function spreadDialog(p, q) {
  const piece = app.piece(app.sel.piece), f = app.doc.mannequin.units === 'in' ? 2.54 : 1, u = f > 1 ? 'in' : 'cm';
  app.cutPts = [p, q]; render();
  const res = await openModal(
    `<h3>Cut and spread</h3>
     <p>The piece is slashed along the line, one side moves, and the outline is blended across the gap.</p>
     <label class="field"><span>Volume</span><select name="dir"><option value="1">Increase (spread)</option><option value="-1">Decrease (overlap)</option></select></label>
     <label class="field"><span>Where</span><select name="how"><option value="even">Evenly along the line</option><option value="start">Around the first point (opens at the second)</option><option value="end">Around the second point (opens at the first)</option></select></label>
     <label class="field"><span>Amount in all</span><span class="num"><input name="v" type="number" inputmode="decimal" step="any" min="0.1" required value="${f > 1 ? 1 : 3}"><i>${u}</i></span></label>
     <label class="field"><span>Slashes</span><span class="num"><input name="n" type="number" inputmode="numeric" step="1" min="1" max="12" required value="1"></span></label>
     <p>Several slashes are spaced evenly across the piece, parallel to the line you marked, and share the amount between them. This keeps a curved edge smooth.</p>
     <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Spread</button></div>`,
    m => ({ how: m.querySelector('[name=how]').value, n: Math.max(1, Math.min(12, Math.round(val(m.querySelector('[name=n]'))) || 1)), amount: val(m.querySelector('[name=v]')) * f * +m.querySelector('[name=dir]').value }));
  app.cutPts = []; app.mode = null;
  if (!res || !piece || !(Math.abs(res.amount) > 0)) return render();
  if (Math.abs(res.amount) > 200) { toast('That is more than 2 m. Use a smaller amount.'); return render(); }
  const why = spreadMany(piece, p, q, res.how, res.amount, res.n);
  if (why) { toast(why); return render(); }
  app.sel.pt = app.sel.seg = null; pruneSeams(); app.commit();
  toast(res.amount > 0 ? 'Volume increased. Check that the blended edge flows through.' : 'Volume decreased. Check that the blended edge flows through.');
}

// ---------- pleats and drawstrings on an edge ----------

async function pleatDialog(piece, ed, pt) {
  const inch = app.doc.mannequin.units === 'in', f = inch ? 2.54 : 1, L = ed.length, cur = pt.pl;
  const n0 = cur ? cur.n : Math.max(1, Math.round(L / 12)), w0 = cur ? cur.w : L / (3 * n0);
  const read = m => { const n = Math.round(val(m.querySelector('[name=n]'))), w = val(m.querySelector('[name=w]')) * f; return { n, w, ok: n >= 1 && n <= 80 && w >= 0.2 && n * (w + 0.4) <= L }; };
  const res = await openModal(
    `<h3>Pleats on ${esc(ed.name)}</h3>
     <p>The whole edge is pleated. It is ${fmt(L)} long. Set how many pleats, or the size of one, and the other follows.</p>
     <label class="field"><span>Number of pleats</span><span class="num"><input name="n" type="number" inputmode="numeric" min="1" max="80" step="1" value="${n0}"><i></i></span></label>
     <label class="field"><span>Size of one pleat</span><span class="num"><input name="w" type="number" inputmode="decimal" step="any" min="0.1" value="${+(w0 / f).toFixed(2)}"><i>${inch ? 'in' : 'cm'}</i></span></label>
     <p class="note" data-out></p>
     <div class="row end">${cur ? '<button class="btn" type="button" data-off>Remove pleats</button><span class="grow"></span>' : ''}<button class="btn" data-cancel>Cancel</button><button class="btn primary">Pleat edge</button></div>`,
    m => { const v = read(m); return v.ok ? v : null; },
    (m, done) => {
      const nEl = m.querySelector('[name=n]'), wEl = m.querySelector('[name=w]'), out = m.querySelector('[data-out]'), ok = m.querySelector('.primary');
      let setN = !!cur, setW = !!cur;
      const show = () => {
        const v = read(m);
        ok.disabled = !v.ok;
        out.textContent = v.ok ? `Sewn length ${fmt(v.n * v.w)}. Each pleat folds ${fmt(L / v.n - v.w)} of fabric under.` : v.n >= 1 && v.w > 0 ? `That needs more fabric than this edge has: at most ${fmt(L / v.n - 0.4)} each for ${v.n} pleats.` : 'Enter a number of pleats and a size.';
      };
      // The field you have not touched follows the one you type in: full pleats, three layers of fabric.
      nEl.addEventListener('input', () => { setN = true; const n = val(nEl); if (!setW && n >= 1) wEl.value = +(L / (3 * n) / f).toFixed(2); show(); });
      wEl.addEventListener('input', () => { setW = true; const w = val(wEl) * f; if (!setN && w > 0) nEl.value = Math.max(1, Math.round(L / (3 * w))); show(); });
      m.querySelector('[data-off]')?.addEventListener('click', () => done('off'));
      show();
    });
  if (!res) return;
  if (res === 'off') delete pt.pl; else { pt.pl = { n: res.n, w: Math.round(res.w * 100) / 100 }; delete pt.g; }
  app.commit();
}

async function drawstringDialog(piece, ed, pt) {
  const inch = app.doc.mannequin.units === 'in', f = inch ? 2.54 : 1, L = ed.length, cur = pt.g > 0 && pt.g < 1 ? pt.g : null, g0 = cur || 0.7;
  const res = await openModal(
    `<h3>Drawstring on ${esc(ed.name)}</h3>
     <p>A drawstring or elastic along the whole edge. The edge is ${fmt(L)} long: say how far to pull it in.</p>
     <label class="field"><span>Pull in to</span><span class="num"><input name="len" type="number" inputmode="decimal" step="any" min="0" value="${+(L * g0 / f).toFixed(1)}"><i>${inch ? 'in' : 'cm'}</i></span></label>
     <label class="field"><span>That is</span><span class="num"><input name="pc" type="number" inputmode="numeric" step="1" min="30" max="100" value="${Math.round(g0 * 100)}"><i>%</i></span></label>
     <p class="note">It can pull in to 30% of the edge at most.</p>
     <div class="row end">${cur ? '<button class="btn" type="button" data-off>Remove drawstring</button><span class="grow"></span>' : ''}<button class="btn" data-cancel>Cancel</button><button class="btn primary">Set drawstring</button></div>`,
    m => { const v = val(m.querySelector('[name=len]')) * f / L; return v > 0 ? Math.max(0.3, Math.min(1, v)) : null; },
    (m, done) => {
      const lEl = m.querySelector('[name=len]'), pEl = m.querySelector('[name=pc]');
      lEl.addEventListener('input', () => { const v = val(lEl) * f / L; if (v > 0) pEl.value = Math.round(v * 100); });
      pEl.addEventListener('input', () => { const v = val(pEl) / 100; if (v > 0) lEl.value = +(L * v / f).toFixed(1); });
      m.querySelector('[data-off]')?.addEventListener('click', () => done('off'));
    });
  if (!res) return;
  if (res === 'off' || res >= 0.995) delete pt.g; else { pt.g = Math.round(res * 1000) / 1000; delete pt.pl; }
  app.commit();
}

/** A copy of a piece keeps the seams that join the piece to itself: its darts, pleats and tube seams. */
function copyOwnSeams(from, to) {
  for (const s of app.doc.garment.seams.filter(q => seamSides(q).flat().every(e => e.p === from.id))) {
    const seam = addSeam({ p: to.id, e: s.a.e }, { p: to.id, e: s.b.e }, s.rev);
    for (const k of ['ax', 'bx']) if (s[k]) seam[k] = s[k].map(e => ({ p: to.id, e: e.e }));
    if (s.g) seam.g = s.g;
  }
}

function act(name, target) {
  const g = app.doc.garment, piece = app.piece(app.sel.piece), seam = g.seams.find(s => s.id === app.sel.seam);
  const pl = piece && piece.placement, ring = piece && (rings(piece)[app.sel.ring || 0] || piece.pts);
  app.mate = piece && piece.fold && app.sel.ring > 0 ? cutMate(piece, app.sel.ring) : null;
  switch (name) {
    case 'rename': return askText('Rename piece', 'Name', piece.name).then(v => { if (v) { piece.name = v; app.commit(); } });
    case 'fold-on': {
      const b = bounds(piece);
      piece.fold = { ax: Math.round(b.cx * 100) / 100, side: -1 }; app.sel.pt = app.sel.seg = null;
      app.commit(); return toast('On the fold: the right half now mirrors the left. Reshape either half and the other follows.');
    }
    case 'fold-off': delete piece.fold; return app.commit();
    case 'unlink': { const t = app.piece(piece.twin.id); if (t) delete t.twin; delete piece.twin; return app.commit(); }
    case 'dup': { const c = clone(piece); delete c.twin; c.id = uid('p'); c.name = `${piece.name} copy`; c.placement = null; copyOwnSeams(piece, c); return addPieces([c]); }
    case 'del': return removePiece(piece.id);
    case 'color': piece.color = target.value; return app.commit();
    case 'cut-go': return app.cutGo();
    case 'cut-start': app.mode = 'cut'; app.cutPts = []; return render();
    case 'spread-start': app.mode = 'spread'; app.cutPts = []; return render();
    case 'dart-true': trueDart(ring, dartStart(ring, app.sel.pt)); return app.commit();
    case 'unfold': {
      const ed = edgeAt(piece, 0, app.sel.seg)?.edge; if (!ed) return;
      const a = piece.pts[ed.from], b = piece.pts[ed.to];
      // the half that was drawn is the one the other follows first
      let far = 0; for (const q of piece.pts) { const d = (q.x - a.x) * (b.y - a.y) - (q.y - a.y) * (b.x - a.x); if (Math.abs(d) > Math.abs(far)) far = d; }
      const drawn = far > 0 ? 1 : -1, c = reflected(piece, a, b);
      c.pos = { ...piece.pos }; c.placement = null;
      g.pieces.push(c); copyOwnSeams(piece, c);
      const r = gluePieces(g, piece, ed.id, c, ed.id);
      if (typeof r === 'string') { g.pieces = g.pieces.filter(x => x !== c); pruneSeams(); toast(r); return render(); }
      // where the outline runs straight across the fold line, the two halves of an edge become one edge
      for (const id of [a.id, b.id]) blendCorner(g, piece, id);
      const fl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      piece.fold = { p: [a.x, a.y], u: [(b.x - a.x) / fl, (b.y - a.y) / fl], side: -1 };
      piece.fold.side = drawn;
      app.sel.seg = app.sel.pt = null; pruneSeams(); app.commit();
      return toast('Unfolded on the fold: reshape either half and the other follows.');
    }
    case 'seg-lock': {
      const ed = edgeAt(piece, 0, app.sel.seg)?.edge; if (!ed) return;
      const q = piece.pts[ed.from];
      if (q.lk) delete q.lk; else q.lk = Math.round(ed.length * 100) / 100;
      app.commit(); return toast(q.lk ? `Length locked at ${app.fmt(q.lk)}. Moving an end now swings the edge round its other end.` : 'Length unlocked.');
    }
    case 'seg-hold': {
      const ed = edgeAt(piece, 0, app.sel.seg)?.edge; if (!ed) return;
      const q = piece.pts[ed.from]; if (q.hd) delete q.hd; else q.hd = 1;
      app.commit(); return toast(q.hd ? 'Held: in the drape this edge stays at the height it is put on, like elastic or a fastened waistband.' : 'Released.');
    }
    case 'seg-dir': {
      const ed = edgeAt(piece, 0, app.sel.seg)?.edge; if (!ed) return;
      const q = piece.pts[ed.from], a = q, b = piece.pts[ed.to];
      if (q.dr != null) delete q.dr; else q.dr = Math.round((((Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI) % 180) + 180) % 180 * 10) / 10;
      app.commit(); return toast(q.dr != null ? 'Direction locked: the edge can move and change length, but stays parallel to itself.' : 'Direction unlocked.');
    }
    case 'pt-pin': { const q = ring[app.sel.pt]; if (q.pin) delete q.pin; else q.pin = 1; app.commit(); return toast(q.pin ? (piece.fold ? 'Pinned on both halves: this point stays where it is.' : 'Pinned: this point stays where it is.') : 'Unpinned.'); }
    case 'pt-ang': case 'pt-sq': {
      const q = piece.pts[app.sel.pt]; if (!q || q.smooth) return;
      if (name === 'pt-ang' && q.an) { delete q.an; app.commit(); return toast('Angle unlocked.'); }
      q.an = name === 'pt-sq' ? 90 : Math.round(cornerAt(piece, app.sel.pt).deg * 10) / 10;
      app.commit(); return toast(`Angle locked at ${Math.round(q.an)}°.`);
    }
    case 'seg-len': {
      const i = app.sel.seg, a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b.x - a.x, b.y - a.y), f = app.doc.mannequin.units === 'in' ? 2.54 : 1;
      return openModal(
        `<h3>Length</h3><label class="field"><span>Length of this line</span><span class="num"><input name="v" type="number" inputmode="decimal" step="any" min="0.1" required value="${+(L / f).toFixed(2)}"><i>${f > 1 ? 'in' : 'cm'}</i></span></label>
         <p class="note">The line keeps its direction; its far end moves (the near end, if the far one is pinned).</p>
         <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Set length</button></div>`,
        m => val(m.querySelector('input')) * f)
        .then(v => { if (v > 0 && L > 0) {
          if (a.pin && b.pin) return toast('Both ends of this line are pinned. Unpin one to change its length.');
          // the far end moves, unless it is pinned: then the near end does
          const [s, m2] = b.pin ? [b, a] : [a, b]; m2.x = Math.round((s.x + (m2.x - s.x) * v / L) * 100) / 100; m2.y = Math.round((s.y + (m2.y - s.y) * v / L) * 100) / 100; const e0 = edgeAt(piece, 0, i)?.edge, q = e0 && piece.pts[e0.from]; if (q && q.lk) q.lk = Math.round(edges(piece).find(x => x.id === e0.id && !x.ring).length * 100) / 100; app.commit(); } });
    }
    case 'pt-move': {
      const p = ring[app.sel.pt], f = app.doc.mannequin.units === 'in' ? 2.54 : 1, u = f > 1 ? 'in' : 'cm';
      return openModal(
        `<h3>Move point</h3><label class="field"><span>Right (left is negative)</span><span class="num"><input name="x" type="number" inputmode="decimal" step="any" required value="0"><i>${u}</i></span></label>
         <label class="field"><span>Down (up is negative)</span><span class="num"><input name="y" type="number" inputmode="decimal" step="any" required value="0"><i>${u}</i></span></label>
         <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Move</button></div>`,
        m => [val(m.querySelector('[name=x]')) * f, val(m.querySelector('[name=y]')) * f])
        .then(v => { if (v && v.every(Number.isFinite)) { p.x = Math.round((p.x + v[0]) * 100) / 100; p.y = Math.round((p.y + v[1]) * 100) / 100; app.commit(); } });
    }
    case 'glue-start': { const ed = edgeAt(piece, 0, app.sel.seg)?.edge; if (!ed) return; app.mode = 'glue'; app.pendingEdge = { p: piece.id, e: ed.id }; return render(); }
    case 'mode-cancel': app.mode = null; if (app.sel.pt === null && app.sel.seg === null) app.sel.tapAt = null; app.cutPts = []; app.pendingEdge = null; return render();
    case 'pleats': case 'drawstring': {
      // from the Sew tool: the edge that was tapped
      const pp = app.pendingEdge && app.piece(app.pendingEdge.p), ed = pp && edgeById(pp, app.pendingEdge.e); if (!ed) return;
      if (ed.chains.length > 1) return toast('This edge has a dart on it. Remove the dart first, or cut the edge in two with a corner point.');
      app.pendingEdge = null; app.sel.piece = pp.id; render();
      return (name === 'pleats' ? pleatDialog : drawstringDialog)(pp, ed, (rings(pp)[ed.ring || 0] || pp.pts)[ed.from]);
    }
    case 'seam-lay': app.lay = app.lay?.seam === seam.id ? null : { seam: seam.id, end: 0 }; if (app.lay) toast('The other piece is shown laid along this seam. Check that the lines run on smoothly across it.'); return render();
    case 'seam-lay-end': if (app.lay) app.lay.end = app.lay.end ? 0 : 1; return render();
    case 'draw-undo': app.draft.pop(); return render();
    case 'draw-cancel': app.draft = null; app.tool = 'edit'; return render();
    case 'draw-done': {
      const d = app.draft || []; if (d.length < 3) return;
      let area = 0; d.forEach((q, i) => { const o = d[(i + 1) % d.length]; area += q[0] * o[1] - o[0] * q[1]; });
      if (Math.abs(area) < 2) return toast('Those corners are in a line. Move one of them out to give the piece some area.');
      if (area < 0) d.reverse();
      const cx = Math.round(d.reduce((t, q) => t + q[0], 0) / d.length), cy = Math.round(d.reduce((t, q) => t + q[1], 0) / d.length);
      const np = { id: uid('p'), name: `Piece ${g.pieces.length + 1}`, color: PIECE_COLORS[g.pieces.length % PIECE_COLORS.length], pos: { x: cx, y: cy }, placement: null, pts: d.map((q, i) => ({ id: i + 1, x: q[0] - cx, y: q[1] - cy })), nextPt: d.length + 1 };
      g.pieces.push(np); app.draft = null; app.tool = 'edit';
      app.sel = { piece: np.id, pt: null, seg: null, ring: 0, cord: null, seam: null };
      return app.commit();
    }
    case 'print-menu': {
      const cur = printOf(piece) || 'plain';
      return openMenu(target, Object.entries(PRINTS).map(([k, p]) => `<button data-print="${k}"${k === cur ? ' aria-current="true"' : ''}>${p.label}</button>`).join('') + '<hr><button data-print="all">Same on every piece</button>');
    }
    case 'place-menu': {
      const cur = pl && pl.snap, snaps = PLACES.map(id => app.body.snaps.find(s => s.id === id)).filter(Boolean);
      return openMenu(target, snaps.map(s => `<button data-snap="${s.id}"${s.id === cur ? ' aria-current="true"' : ''}>${snapIcon(s.id)}${esc(s.label)}</button>`).join('') + (pl ? '<hr><button data-snap="">Take off the body</button>' : ''), 'places');
    }
    case 'mirror': {
      const c = mirrored(piece), ax = bounds(piece).cx;
      if (piece.twin) { const old = app.piece(piece.twin.id); if (old) delete old.twin; }
      piece.twin = { id: c.id, ax }; c.twin = { id: piece.id, ax };
      if (pl) { const sn = app.body.snaps.find(s => s.id === pl.snap); c.placement = { ...pl, snap: sn ? sn.mirror : pl.snap, du: -(pl.du || 0), rot: -(pl.rot || 0) }; }
      copyOwnSeams(piece, c);
      return addPieces([c]);
    }
    case 'pt-kind': { const p = ring[app.sel.pt]; if (p.smooth) delete p.smooth; else p.smooth = true; pruneSeams(); return app.commit(); }
    case 'pt-del': ring.splice(app.sel.pt, 1); app.sel.pt = null; pruneSeams(); return app.commit();
    case 'dart-rot': case 'dart-edit': {
      const first = dartStart(ring, app.sel.pt), d = dartInfo(ring, first), f = app.doc.mannequin.units === 'in' ? 2.54 : 1, u = f > 1 ? 'in' : 'cm';
      const DART = 'A dart that size would cross the outline of the piece. Make it smaller.';
      if (name === 'dart-rot') { const why = guarded(piece, DART, () => setDart(ring, first, { w: d.w, len: d.len, ang: Math.max(-75, Math.min(75, Math.round(d.ang / 5) * 5 + +target.dataset.v)) })); if (typeof why === 'string') return toast(why); return app.commit(); }
      return openModal(
        `<h3>Dart</h3>
         <label class="field"><span>Dart value (width at the edge)</span><span class="num"><input name="w" type="number" inputmode="decimal" step="any" min="0.1" required value="${+(d.w / f).toFixed(2)}"><i>${u}</i></span></label>
         <label class="field"><span>Length</span><span class="num"><input name="l" type="number" inputmode="decimal" step="any" min="0.1" required value="${+(d.len / f).toFixed(2)}"><i>${u}</i></span></label>
         <label class="field"><span>Angle</span><span class="num"><input name="a" type="number" inputmode="decimal" step="any" min="-75" max="75" required value="${Math.round(d.ang)}"><i>°</i></span></label>
         <p class="note">Angle 0 points the dart square to its edge. A rotated dart has arms of different length: true it afterwards.</p>
         <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Apply</button></div>`,
        m => ({ w: val(m.querySelector('[name=w]')) * f, len: val(m.querySelector('[name=l]')) * f, ang: val(m.querySelector('[name=a]')) }))
        .then(v => { if (v && v.w > 0 && v.len > 0 && Math.abs(v.ang) <= 75) { const why = guarded(piece, DART, () => setDart(ring, first, v)); if (typeof why === 'string') return toast(why); app.commit(); } });
    }
    case 'dart-move': app.mode = 'dart-move'; return render();
    case 'dart-add': {
      if (app.sel.seg === null && app.sel.ring) { app.sel.ring = 0; return act('dart-add', target); }
      if (app.sel.seg === null) {
        // From the piece's own bar: the straight edge nearest the last tap, or else the longest one.
        const tap = app.sel.tapAt, best = { i: -1, v: Infinity };
        piece.pts.forEach((a, k) => {
          const b = piece.pts[(k + 1) % piece.pts.length], L = Math.hypot(b.x - a.x, b.y - a.y);
          if (a.c || a.dart === 1 || a.dart === 2 || L < 4) return;
          const v = tap ? Math.hypot(tap[0] - piece.pos.x - (a.x + b.x) / 2, tap[1] - piece.pos.y - (a.y + b.y) / 2) : -L;
          if (v < best.v) { best.v = v; best.i = k; }
        });
        if (best.i < 0) return toast('A dart needs a straight edge at least 4 cm long. Make an edge straight first.');
        app.sel.seg = best.i; app.sel.ring = 0;
      }
      const pleat = false, i = app.sel.seg, a = ring[i], b = ring[(i + 1) % ring.length];
      const ex = b.x - a.x, ey = b.y - a.y, L = Math.hypot(ex, ey);
      if (a.c || L < 4) return toast('Make this edge straight, and at least 4 cm long, before adding a dart or pleat to it.');
      const tap = app.sel.tapAt, w = Math.min(pleat ? 4 : 3, L * 0.4), lim = (w / 2 + 0.5) / L;
      const t = Math.max(lim, Math.min(1 - lim, tap ? ((tap[0] - piece.pos.x - a.x) * ex + (tap[1] - piece.pos.y - a.y) * ey) / (L * L) : 0.5));
      const mx = a.x + ex * t, my = a.y + ey * t, ux = ex / L, uy = ey / L;
      let nx = -uy, ny = ux, depth = 0;
      if (!onFabric(piece, mx + nx * 0.4, my + ny * 0.4)) { nx = -nx; ny = -ny; }
      if (!pleat) { depth = 2; while (depth < 9 && onFabric(piece, mx + nx * (depth + 2.5), my + ny * (depth + 2.5))) depth += 0.5; }
      const mk = (x, y, dart) => ({ id: piece.nextPt++, x: Math.round(x * 4) / 4, y: Math.round(y * 4) / 4, dart });
      const A = mk(mx - ux * w / 2, my - uy * w / 2, 1), P = mk(mx + nx * depth, my + ny * depth, 2), B = mk(mx + ux * w / 2, my + uy * w / 2, 3);
      if (pleat) { P.x = mx; P.y = my; }
      ring.splice(i + 1, 0, A, P, B);
      addSeam({ p: piece.id, e: A.id }, { p: piece.id, e: P.id }, true);
      app.sel.seg = null; app.sel.pt = i + 2;
      return app.commit();
    }
    case 'dart-del': {
      const n = ring.length, i = app.sel.pt !== null ? app.sel.pt : app.sel.seg, d = ring[i].dart, first = (i - (d - 1) + n) % n;
      const gone = new Set([0, 1, 2].map(k => ring[(first + k) % n].id));
      ring.splice(0, n, ...ring.filter(p => !gone.has(p.id)));
      app.sel.pt = app.sel.seg = null; pruneSeams(); return app.commit();
    }
    case 'diamond-add': {
      const b = bounds(piece), tap = app.sel.tapAt, lx = tap ? tap[0] - piece.pos.x : NaN, ly = tap ? tap[1] - piece.pos.y : NaN;
      const [cx, cy] = tap && onFabric(piece, lx, ly) ? [Math.round(lx), Math.round(ly)] : [Math.round(b.cx), Math.round(b.cy)];
      const hh = Math.max(3, Math.min(7, b.h * 0.2)), mk = (x, y) => ({ id: piece.nextPt++, x, y });
      (piece.cuts ||= []).push([mk(cx, cy - hh), mk(cx + 1.5, cy), mk(cx, cy + hh), mk(cx - 1.5, cy)]);
      sewCut(piece, piece.cuts.length);
      app.sel.ring = piece.cuts.length; app.sel.pt = 0; app.sel.seg = app.sel.cord = null;
      if (piece.fold) {
        // on the fold the dart is cut on both halves, unless it sits on the fold line itself
        const twinCut = mirrorCut(piece, app.sel.ring), far = Math.min(...twinCut.map(q => Math.min(...piece.cuts[app.sel.ring - 1].map(t => Math.hypot(t.x - q.x, t.y - q.y)))));
        if (far > 1 && twinCut.every(q => onFabric(piece, q.x, q.y))) { piece.cuts.push(twinCut); sewCut(piece, piece.cuts.length); }
      }
      return app.commit();
    }
    case 'cut-rot': {
      const a = +target.dataset.v * Math.PI / 180, cx = ring.reduce((t, q) => t + q.x, 0) / ring.length, cy = ring.reduce((t, q) => t + q.y, 0) / ring.length;
      const turn = (x, y) => [Math.round((cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a)) * 100) / 100, Math.round((cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)) * 100) / 100];
      for (const q of ring) { [q.x, q.y] = turn(q.x, q.y); if (q.c) q.c = q.c.length === 2 ? turn(q.c[0], q.c[1]) : [...turn(q.c[0], q.c[1]), ...turn(q.c[2], q.c[3])]; }
      return app.commit();
    }
    case 'cut-sew': if (app.mate) sewCut(piece, app.mate.k); if (!sewCut(piece, app.sel.ring)) toast('Only a cut-out with two or four corners can be closed in one go. Use the Sew tool to join the others edge by edge.'); return app.commit();
    case 'cut-del': if (app.mate) { piece.cuts.splice(Math.max(app.sel.ring, app.mate.k) - 1, 1); app.sel.ring = Math.min(app.sel.ring, app.mate.k); app.mate = null; } piece.cuts.splice(app.sel.ring - 1, 1); if (!piece.cuts.length) delete piece.cuts; app.sel.ring = 0; app.sel.pt = app.sel.seg = null; pruneSeams(); return app.commit();
    case 'cord-add': {
      const b = bounds(piece), tap = app.sel.tapAt, ly = tap ? tap[1] - piece.pos.y : NaN, y = ly > b.y0 + 1 && ly < b.y1 - 1 ? Math.round(ly) : Math.round(b.cy);
      (piece.cords ||= []).push({ a: [Math.round(b.x0), y], b: [Math.round(b.x1), y], pull: 0.7 });
      app.sel.cord = piece.cords.length - 1; app.sel.pt = app.sel.seg = null;
      return app.commit();
    }
    case 'cord-pull': piece.cords[app.sel.cord].pull = +target.dataset.v; return app.commit();
    case 'cord-del': piece.cords.splice(app.sel.cord, 1); if (!piece.cords.length) delete piece.cords; app.sel.cord = null; return app.commit();
    case 'gather': {
      const v = +target.dataset.v;
      if (seam) { const tw = mirrorSeam(seam); for (const q of tw ? [seam, tw] : [seam]) { if (v < 1) q.g = v; else delete q.g; } }
      return app.commit();
    }
    case 'seg-add': {
      const i = app.sel.seg, a = ring[i], b = ring[(i + 1) % ring.length], np = { id: piece.nextPt++, smooth: true };
      if (!a.c) { np.x = (a.x + b.x) / 2; np.y = (a.y + b.y) / 2; }
      else if (a.c.length === 2) { // split a quadratic curve at its middle
        const [cx, cy] = a.c, l = [(a.x + cx) / 2, (a.y + cy) / 2], r = [(cx + b.x) / 2, (cy + b.y) / 2];
        np.x = (l[0] + r[0]) / 2; np.y = (l[1] + r[1]) / 2; a.c = l; np.c = r;
      } else { // split a cubic curve at its middle
        const [x1, y1, x2, y2] = a.c, m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const p01 = m([a.x, a.y], [x1, y1]), p12 = m([x1, y1], [x2, y2]), p23 = m([x2, y2], [b.x, b.y]), p012 = m(p01, p12), p123 = m(p12, p23), mid = m(p012, p123);
        np.x = mid[0]; np.y = mid[1]; a.c = [...p01, ...p012]; np.c = [...p123, ...p23];
      }
      if (a.dart === 1 || a.dart === 2) return toast('A dart leg cannot take extra points. Curve it instead.');
      ring.splice(i + 1, 0, np); app.sel.seg = null; app.sel.pt = i + 1; return app.commit();
    }
    case 'edge-curve': {
      // one flowing curve through every point of the edge, from corner to corner
      const n = ring.length, hard = q => !q.smooth || q.dart; let s0 = app.sel.pt ?? app.sel.seg, e0 = app.sel.pt ?? (app.sel.seg + 1) % n, guard = 0;
      while (!hard(ring[s0]) && guard++ < n) s0 = (s0 - 1 + n) % n;
      while (!hard(ring[e0]) && guard++ < 2 * n) e0 = (e0 + 1) % n;
      const run = [s0]; while (run[run.length - 1] !== e0 && run.length <= n) run.push((run[run.length - 1] + 1) % n);
      if (run.length < 3) return toast('Add a point to the edge first, then curve through it.');
      const P = run.map(i => ring[i]);
      // Each stretch gets one handle: where the directions of the line at its two ends cross. The direction at a point
      // follows its two neighbours; at the ends of the edge it mirrors the other end of that stretch. Where the line
      // changes its bend inside a stretch the directions do not cross ahead, and the handle is set by the nearest fit.
      const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, r2 = v => Math.round(v * 100) / 100;
      const T = P.map((q, k) => (k > 0 && k < P.length - 1 ? unit(P[k + 1].x - P[k - 1].x, P[k + 1].y - P[k - 1].y) : null));
      const mirror = (t, a, b) => { const [ux, uy] = unit(b.x - a.x, b.y - a.y), d = t[0] * ux + t[1] * uy; return [2 * d * ux - t[0], 2 * d * uy - t[1]]; };
      for (let k = 0; k + 1 < P.length; k++) {
        const p1 = P[k], p2 = P[k + 1], t1 = T[k] || mirror(T[k + 1], p1, p2), t2 = T[k + 1] || mirror(T[k], p1, p2);
        const dx = p2.x - p1.x, dy = p2.y - p1.y, L = Math.hypot(dx, dy), det = t1[0] * t2[1] - t1[1] * t2[0];
        const u = Math.abs(det) > 1e-4 ? (dx * t2[1] - dy * t2[0]) / det : -1, v = Math.abs(det) > 1e-4 ? (dx * t1[1] - dy * t1[0]) / det : -1;
        if (u > 0 && v > 0 && u < 3 * L && v < 3 * L) p1.c = [r2(p1.x + t1[0] * u), r2(p1.y + t1[1] * u)];
        else p1.c = [r2((p1.x + p2.x) / 2 + (t1[0] - t2[0]) * L / 4), r2((p1.y + p2.y) / 2 + (t1[1] - t2[1]) * L / 4)];
      }
      return app.commit();
    }
    case 'seg-one': {
      // two handles into one: the single-handle curve nearest to this one
      const a = ring[app.sel.seg], b = ring[(app.sel.seg + 1) % ring.length]; if (!a.c || a.c.length !== 4) return;
      a.c = [Math.round((3 * (a.c[0] + a.c[2]) - a.x - b.x) * 25) / 100, Math.round((3 * (a.c[1] + a.c[3]) - a.y - b.y) * 25) / 100];
      return app.commit();
    }
    case 'pt-handle': {
      // the point becomes the handle of one curve between its neighbours
      const n = ring.length, i = app.sel.pt, p = ring[i], P = ring[(i - 1 + n) % n];
      if (!p || !p.smooth || p.dart || n < 4) return;
      P.c = [p.x, p.y]; ring.splice(i, 1);
      app.sel.pt = null; app.sel.seg = ring.indexOf(P);
      app.commit(); return toast('One curve now, with this point as its handle. Drag the handle to bend the line.');
    }
    case 'seg-curve': {
      const i = app.sel.seg, a = ring[i], b = ring[(i + 1) % ring.length];
      // a line that ends at a round point on the fold: curving it gives one curve across the fold, its handle on the fold line
      const fi = !a.c && !app.sel.ring && piece.fold ? [i, (i + 1) % ring.length].find(k => ring[k].smooth && !ring[k].dart && onFoldLine(piece, ring[k])) : undefined;
      if (fi !== undefined && ring.length > 4) {
        const n = ring.length, P = ring[(fi - 1 + n) % n], N = ring[(fi + 1) % n], F = ring[fi];
        if (!P.c && !F.c) {
          P.c = [F.x + (N.y - P.y) * 0.12, F.y - (N.x - P.x) * 0.12]; ring.splice(fi, 1);
          app.sel.seg = ring.indexOf(P);
          app.commit(); return toast('One curve across the fold. Drag its handle along the fold line to bend it.');
        }
      }
      if (a.c) delete a.c; else a.c = [(a.x + b.x) / 2 + (b.y - a.y) * 0.12, (a.y + b.y) / 2 - (b.x - a.x) * 0.12];
      return app.commit();
    }
    case 'sew-cancel': app.pendingEdge = app.joinSeam = null; return render();
    case 'seam-add': app.joinSeam = seam.id; return render();
    case 'seam-keep': seam.ok = true; return app.commit();
    case 'seam-neck': { const tw = mirrorSeam(seam); if (seam.via) delete seam.via; else seam.via = 'neck'; if (tw) { if (seam.via) tw.via = seam.via; else delete tw.via; } } app.commit(); return toast(seam.via ? 'In the drape this seam is taken round the neck and tied at the back, like halter straps.' : 'The seam is sewn straight across again.');
    case 'seam-flip': { const cur = view3d.debug().asm.seams.find(s => s.id === seam.id); seam.rev = !(cur ? cur.rev : seam.rev); return app.commit(); }
    case 'seam-del': { const tw = mirrorSeam(seam); g.seams = g.seams.filter(s => s !== seam && s !== tw); app.sel.seam = null; app.commit(); if (tw) toast('The matching seam on the other side was removed too.'); return; }
    case 'rot-l': pl.rot = (pl.rot || 0) + 5; app.placed(piece); return app.commit();
    case 'rot-r': pl.rot = (pl.rot || 0) - 5; app.placed(piece); return app.commit();
    case 'closer': pl.offset = Math.max(0.5, (pl.offset ?? 3) - 1); app.placed(piece); return app.commit();
    case 'further': pl.offset = Math.min(30, (pl.offset ?? 3) + 1); app.placed(piece); return app.commit();
  }
}
for (const id of ['actions2d', 'actions3d']) {
  $(id).addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b) act(b.dataset.act, b); });
  $(id).addEventListener('change', e => { if (e.target.dataset.act) act(e.target.dataset.act, e.target); });
}

// ---------- Body drawer ----------

function renderBodyPanel() {
  const panel = $('body-panel'), mq = app.doc.mannequin, m = mq.m, inch = mq.units === 'in';
  const lib = store.list('mannequin'), saved = lib.find(i => i.id === mq.id);
  const dirty = !saved || JSON.stringify(saved.data) !== JSON.stringify(m) || saved.name !== mq.name;
  const show = v => v == null ? '' : inch ? (v / 2.54).toFixed(2).replace(/\.?0+$/, '') : String(Math.round(v * 10) / 10);
  const structure = JSON.stringify([mq.id, mq.units, lib.map(i => [i.id, i.name]), dirty, store.status]);
  if (panel.dataset.structure !== structure) {
    panel.dataset.structure = structure;
    const group = (title, key, open) => `<details${open ? ' open' : ''}><summary>${title}</summary>${FIELDS.filter(f => f[2] === key).map(field).join('')}</details>`;
    const field = ([k, label]) => `<label class="field"><span>${label}</span><span class="num"><input type="number" inputmode="decimal" step="${inch ? 0.25 : 0.5}" data-m="${k}"><i>${inch ? 'in' : 'cm'}</i></span></label>`;
    panel.innerHTML = `
      <label class="field"><span>Name</span><input type="text" id="mq-name" maxlength="40" autocomplete="off"></label>
      <div class="row">
        <button class="btn primary" data-b="save"${dirty ? '' : ' disabled'}>${saved ? 'Save changes' : 'Save body'}</button>
        <button class="btn" data-b="saveas">Save as new…</button>
        <span class="grow"></span>
        <div class="seg small"><button data-u="cm" aria-pressed="${!inch}">cm</button><button data-u="in" aria-pressed="${inch}">in</button></div>
      </div>
      <div class="fields">
        <label class="field"><span>Height</span><span class="num"><input type="number" inputmode="decimal" step="${inch ? 0.5 : 1}" data-m="stature"><i>${inch ? 'in' : 'cm'}</i></span></label>
        ${FIELDS.filter(f => f[2] === 'main').map(field).join('')}
      </div>
      <p class="note">Changing the height rescales every length below it.</p>
      ${group('Shoulders, chest and neck', 'upper')}${group('Arms', 'arm')}${group('Hips and legs', 'lower')}
      <h3>Saved bodies</h3>
      <ul class="lib">${lib.map(i => `<li class="${i.id === mq.id ? 'cur' : ''}"><button class="lib-open" data-b="open" data-id="${i.id}"><b>${esc(i.name)}</b><small>${show(i.data.bust)} / ${show(i.data.waist)} / ${show(i.data.hip)}</small></button><button class="icon small" data-b="rm" data-id="${i.id}" aria-label="Delete ${esc(i.name)}">×</button></li>`).join('') || '<li class="empty">None saved yet.</li>'}</ul>
      ${accountHtml()}
      <p class="note">The body is built from these measurements as a smooth approximation. Use it to judge shape and proportion, not fit.</p>`;
  }
  const nameEl = $('mq-name');
  if (document.activeElement !== nameEl) nameEl.value = mq.name;
  for (const el of panel.querySelectorAll('input[data-m]')) {
    if (document.activeElement === el) continue;
    el.value = show(el.dataset.m === 'stature' ? statureOf(m) : m[el.dataset.m]);
  }
}

$('body-panel').addEventListener('change', e => {
  const mq = app.doc.mannequin, t = e.target;
  if (t.id === 'mq-name') { mq.name = t.value.trim() || 'Body'; return app.commit(); }
  const k = t.dataset.m;
  if (!k) return;
  let v = parseFloat(t.value.replace(',', '.'));
  if (mq.units === 'in') v *= 2.54;
  if (k === 'stature') { if (v >= 120 && v <= 215) mq.m = withStature(mq.m, v); else toast('Height should be between 120 and 215 cm.'); return app.commit(); }
  const f = FIELDS.find(f => f[0] === k);
  if (Number.isNaN(v)) { if (k === 'upperArm' || k === 'thigh') mq.m[k] = null; return app.commit(); }
  mq.m[k] = Math.round(Math.max(f[3], Math.min(f[4], v)) * 100) / 100;
  // keep the landmarks in a sensible order
  mq.m.waistToKnee = Math.min(mq.m.waistToKnee, mq.m.waistToFloor - 25);
  mq.m.waistToCalf = Math.max(mq.m.waistToKnee + 6, Math.min(mq.m.waistToCalf, mq.m.waistToFloor - 12));
  mq.m.waistToHip = Math.min(mq.m.waistToHip, mq.m.waistToKnee - 15);
  app.commit();
});
$('body-panel').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const mq = app.doc.mannequin;
  if (b.dataset.u) { mq.units = b.dataset.u; return app.commit(); }
  const kind = 'mannequin';
  try {
    if (b.dataset.b === 'save') { note(await store.save(kind, { id: mq.id, name: mq.name, data: clone(mq.m) })); toast(`Saved “${mq.name}”.`); }
    else if (b.dataset.b === 'saveas') {
      const name = await askText('Save as a new body', 'Whose body is this?', '', 'Save');
      if (!name) return;
      mq.id = newId(); mq.name = name; app.commit();
      note(await store.save(kind, { id: mq.id, name, data: clone(mq.m) })); toast(`Saved “${name}”.`);
    } else if (b.dataset.b === 'open') {
      const item = store.get(kind, b.dataset.id); if (!item) return;
      mq.id = item.id; mq.name = item.name; mq.m = { ...MIA, ...clone(item.data) }; app.commit();
    } else if (b.dataset.b === 'rm') {
      const item = store.get(kind, b.dataset.id);
      if (item && await confirmBox('Delete saved body?', `“${item.name}” will be removed from your saved bodies.`, 'Delete')) await store.remove(kind, item.id);
    } else return accountClick(b);
  } catch (err) { reportError(err, 'library'); toast(err.message || 'That did not work.'); }
  render();
});
const note = n => { if (n) toast(n, 7000); };

// ---------- Garment drawer ----------

function renderGarmentPanel() {
  const panel = $('garment-panel'), g = app.doc.garment;
  if (panel.contains(document.activeElement) && document.activeElement.matches('input[type=text]')) return;
  const lib = store.list('garment'), saved = lib.find(i => i.id === g.id);
  const data = JSON.stringify({ fabric: g.fabric, pieces: g.pieces, seams: g.seams });
  const dirty = !saved || JSON.stringify(saved.data) !== data || saved.name !== g.name;
  panel.innerHTML = `
    <label class="field"><span>Name</span><input type="text" id="g-name" maxlength="60" autocomplete="off" value="${esc(g.name)}"></label>
    <div class="row">
      <button class="btn primary" data-b="save"${dirty && g.pieces.length ? '' : ' disabled'}>${saved ? 'Save changes' : 'Save garment'}</button>
      <button class="btn" data-b="saveas"${g.pieces.length ? '' : ' disabled'}>Save as new…</button>
      <button class="btn" data-b="new">New</button>
    </div>
    <h3>Pieces</h3>
    <ul class="lib">${g.pieces.map(p => `<li class="${p.id === app.sel.piece ? 'cur' : ''}"><button class="lib-open" data-b="pick" data-id="${p.id}"><i class="dot" style="background:${esc(p.color)}"></i><b>${esc(p.name)}</b><small>${p.placement ? `on ${esc(app.snapLabel(p.placement.snap).toLowerCase())}` : 'not on the body'}</small></button><button class="icon small" data-b="pdel" data-id="${p.id}" aria-label="Delete ${esc(p.name)}">×</button></li>`).join('') || '<li class="empty">No pieces yet.</li>'}</ul>
    <h3>Seams</h3>
    <ul class="lib">${g.seams.map((s, i) => { const info = seamInfo(s); return info ? `<li class="${s.id === app.sel.seam ? 'cur' : ''}"><button class="lib-open" data-b="seam" data-id="${s.id}"><i class="dot" style="background:${esc(s.color)}">${i + 1}</i><b>${esc(info.label)}</b><small>${fmt(info.ea.length)} and ${fmt(info.eb.length)}${info.warn ? ' · lengths differ' : ''}</small></button><button class="icon small" data-b="sdel" data-id="${s.id}" aria-label="Remove seam ${i + 1}">×</button></li>` : ''; }).join('') || '<li class="empty">No seams yet. Use the Sew tool.</li>'}</ul>
    <h3>Saved garments</h3>
    <ul class="lib">${lib.map(i => `<li class="${i.id === g.id ? 'cur' : ''}"><button class="lib-open" data-b="open" data-id="${i.id}"><b>${esc(i.name)}</b><small>${i.data.pieces.length} pieces, ${i.data.seams.length} seams</small></button><button class="icon small" data-b="rm" data-id="${i.id}" aria-label="Delete ${esc(i.name)}">×</button></li>`).join('') || '<li class="empty">None saved yet.</li>'}</ul>
    <p class="note">Printing, and project files to move a garment between devices, are under + Piece on the pattern table. Your work is also kept automatically in this browser.</p>
    ${accountHtml()}`;
}

$('garment-panel').addEventListener('change', e => { if (e.target.id === 'g-name') { app.doc.garment.name = e.target.value.trim() || 'Untitled garment'; app.commit(); } });
$('garment-panel').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const g = app.doc.garment, kind = 'garment', id = b.dataset.id;
  const pack = () => clone({ fabric: g.fabric, pieces: g.pieces, seams: g.seams });
  try {
    switch (b.dataset.b) {
      case 'save': note(await store.save(kind, { id: g.id, name: g.name, data: pack() })); toast(`Saved “${g.name}”.`); break;
      case 'saveas': {
        const name = await askText('Save as a new garment', 'Name', g.name === 'Untitled garment' ? '' : `${g.name} copy`);
        if (!name) return;
        g.id = newId(); g.name = name; app.commit();
        note(await store.save(kind, { id: g.id, name, data: pack() })); toast(`Saved “${name}”.`); break;
      }
      case 'new': app.doc.garment = emptyGarment(); app.sel.piece = app.sel.seam = null; app.commit(); view2d.fit(); break;
      case 'open': { const item = store.get(kind, id); if (!item) return; app.doc.garment = { id: item.id, name: item.name, ...clone(item.data) }; app.sel.piece = app.sel.seam = null; app.commit(); view2d.fit(); break; }
      case 'rm': { const item = store.get(kind, id); if (item && await confirmBox('Delete saved garment?', `“${item.name}” will be removed from your saved garments.`, 'Delete')) await store.remove(kind, id); break; }
      case 'pick': app.tool = app.tool === 'sew' ? 'edit' : app.tool; return app.select(id);
      case 'pdel': return removePiece(id);
      case 'seam': app.tool = 'sew'; app.sel.seam = id; app.sel.piece = null; break;
      case 'sdel': g.seams = g.seams.filter(s => s.id !== id); app.commit(); break;
      case 'export': exportProject(); break;
      case 'print': printPattern(); break;
      case 'import': $('file-project').click(); break;
      default: return accountClick(b);
    }
  } catch (err) { reportError(err, 'library'); toast(err.message || 'That did not work.'); }
  render();
});

async function printPattern() {
  const g = app.doc.garment; if (!g.pieces.length) return toast('There are no pieces to print yet.');
  const saved = (() => { try { return JSON.parse(localStorage.getItem('toile.print')) || {}; } catch { return {}; } })();
  const opt = await openModal(
    `<h3>Print pattern</h3><p class="note">A PDF at full size, split over pages that you glue together on their marks. Print it at 100%.</p>
     <label class="field"><span>Paper</span><select name="paper"><option value="letter">Letter</option><option value="a4"${saved.paper === 'a4' ? ' selected' : ''}>A4</option></select></label>
     <label class="check"><input type="checkbox" name="stack"${saved.stack === false ? '' : ' checked'}> Lay the pieces over one another (fewer pages, for tracing)</label>
     <p class="note" data-count></p>
     <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Save PDF</button></div>`,
    m => ({ paper: m.querySelector('[name=paper]').value, stack: m.querySelector('[name=stack]').checked }),
    m => { const up = () => { const o = { paper: m.querySelector('[name=paper]').value, stack: m.querySelector('[name=stack]').checked, units: app.doc.mannequin.units === 'in' ? 'in' : 'cm' }; m.querySelector('[data-count]').textContent = `${patternPdf(g, o).pages - 1} pattern pages, plus a cover sheet.`; }; m.addEventListener('change', up); up(); });
  if (!opt) return;
  try { localStorage.setItem('toile.print', JSON.stringify(opt)); } catch { /* private mode */ }
  const { blob, pages } = patternPdf(g, { ...opt, units: app.doc.mannequin.units === 'in' ? 'in' : 'cm' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${g.name.replace(/[^\w\- ]+/g, '').trim() || 'pattern'}.pdf`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`PDF saved: ${pages} pages. Print at 100%, not “fit to page”.`);
}

function exportProject() {
  const blob = new Blob([JSON.stringify({ app: 'calico', v: 1, mannequin: app.doc.mannequin, garment: app.doc.garment }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${app.doc.garment.name.replace(/[^\w\- ]+/g, '').trim() || 'garment'}.calico.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Check a garment that came from a file, and tidy the parts that end up in markup. */
function validGarment(g) {
  const id = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v), colour = v => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : null);
  const num = v => Number.isFinite(v), near = v => num(v) && Math.abs(v) <= 3000;
  if (!g || !Array.isArray(g.pieces) || !Array.isArray(g.seams) || g.pieces.length > 200) return false;
  for (const p of g.pieces) {
    if (!p || !id(p.id) || !Array.isArray(p.pts) || p.pts.length < 2 || p.pts.length > 2000 || !p.pos || !near(p.pos.x) || !near(p.pos.y)) return false;
    const okPt = q => q && near(q.x) && near(q.y) && Number.isInteger(q.id) && (!q.c || (Array.isArray(q.c) && (q.c.length === 2 || q.c.length === 4) && q.c.every(near)));
    if (!p.pts.every(okPt)) return false;
    if (p.cuts !== undefined && !(Array.isArray(p.cuts) && p.cuts.length <= 40 && p.cuts.every(c => Array.isArray(c) && c.length >= 2 && c.length <= 400 && c.every(okPt)))) return false;
    const all = [p.pts, ...(p.cuts || [])].flat();
    if (new Set(all.map(q => q.id)).size !== all.length) return false;
    for (const q of all) { if (![1, 2, 3].includes(q.dart)) delete q.dart; if (q.pl && Number.isInteger(q.pl.n) && q.pl.n >= 1 && q.pl.n <= 80 && num(q.pl.w) && q.pl.w > 0) q.pl = { n: q.pl.n, w: q.pl.w }; else delete q.pl; if (!(num(q.g) && q.g >= 0.3 && q.g < 1)) delete q.g; if (!(num(q.lk) && q.lk > 0)) delete q.lk; if (!(num(q.dr) && q.dr >= 0 && q.dr < 180)) delete q.dr; if (!(num(q.an) && q.an > 0 && q.an < 360)) delete q.an; if (q.pin) q.pin = 1; else delete q.pin; if (q.hd) q.hd = 1; else delete q.hd; if (q.en !== undefined) q.en = String(q.en).slice(0, 30); }
    p.cords = (Array.isArray(p.cords) ? p.cords : []).filter(c => c && [c.a, c.b].every(v => Array.isArray(v) && v.length === 2 && v.every(num))).slice(0, 20).map(c => ({ a: c.a, b: c.b, pull: num(c.pull) ? Math.max(0.3, Math.min(1, c.pull)) : 1 }));
    if (!p.cords.length) delete p.cords;
    if (!(p.twin && id(p.twin.id) && num(p.twin.ax))) delete p.twin; else p.twin = { id: p.twin.id, ax: p.twin.ax };
    { const fo = p.fold, sd = fo && fo.side === 1 ? 1 : -1, v2 = v => Array.isArray(v) && v.length === 2 && v.every(num);
      if (fo && v2(fo.p) && v2(fo.u) && Math.abs(Math.hypot(fo.u[0], fo.u[1]) - 1) < 0.01) p.fold = { p: fo.p, u: fo.u, side: sd };
      else if (fo && num(fo.ax)) p.fold = { ax: fo.ax, side: sd }; else delete p.fold; }
    if (typeof p.role === 'string' && p.role) p.role = p.role.slice(0, 60); else delete p.role;
    p.name = String(p.name || 'Piece').slice(0, 60); p.color = colour(p.color) || PIECE_COLORS[0]; if (!printOf(p)) delete p.print;
    p.nextPt = Math.max(...all.map(q => q.id)) + 1;
    const pl = p.placement;
    if (pl && !(typeof pl.snap === 'string' && [pl.du, pl.dv, pl.rot, pl.offset].every(v => v === undefined || num(v)))) p.placement = null;
  }
  const end = e => e && id(e.p) && Number.isInteger(e.e);
  g.seams = g.seams.filter(s => s && id(s.id) && end(s.a) && end(s.b));
  for (const s of g.seams) for (const k of ['ax', 'bx']) { const more = Array.isArray(s[k]) ? s[k].filter(end).slice(0, 12).map(e => ({ p: e.p, e: e.e })) : []; if (more.length) s[k] = more; else delete s[k]; }
  for (const s of g.seams) { s.color = colour(s.color) || SEAM_COLORS[0]; s.rev = s.rev === true || s.rev === false ? s.rev : null; if (!(num(s.g) && s.g >= 0.3 && s.g < 1)) delete s.g; if (s.via !== 'neck') delete s.via; }
  g.name = String(g.name || 'Untitled garment').slice(0, 60);
  g.fabric = fabricKey(g.fabric);
  if (g.design && typeof g.design === 'object') g.design = validDesign(g.design); else delete g.design;
  if (!id(g.id)) g.id = newId();
  return true;
}
$('file-project').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 8e6) throw new Error('That file is too large to be a Calico project.');
    const d = JSON.parse(await file.text());
    if (!d || (d.app !== 'calico' && d.app !== 'toile') || !validGarment(d.garment)) throw new Error('That is not a Calico project file.');
    app.doc.garment = { ...emptyGarment(), ...d.garment };
    if (d.mannequin && d.mannequin.m) {
      const m = { ...MIA };
      for (const [k, , , lo, hi] of FIELDS) { const v = d.mannequin.m[k]; if (Number.isFinite(v)) m[k] = Math.max(lo, Math.min(hi, v)); else if (v === null && (k === 'upperArm' || k === 'thigh')) m[k] = null; }
      const mid = d.mannequin.id;
      app.doc.mannequin = { id: typeof mid === 'string' && /^[\w-]{1,64}$/.test(mid) ? mid : newId(), name: String(d.mannequin.name || 'Body').slice(0, 40), units: d.mannequin.units === 'in' ? 'in' : 'cm', m };
    }
    app.sel.piece = app.sel.seam = null;
    app.commit(); view2d.fit(); render();
    toast(`Opened “${app.doc.garment.name}”.`);
  } catch (err) { toast(err instanceof SyntaxError ? 'That file could not be read as a project.' : err.message); }
});

// ---------- cloud library (only when Supabase is configured) ----------

function accountHtml() {
  if (!store.configured) return '<p class="note">Saved bodies and garments stay in this browser on this device.</p>';
  const state = { synced: 'Saved bodies and garments are also kept in your cloud library.', syncing: 'Syncing with your cloud library…', error: 'The cloud library could not be reached. Saving on this device still works.', local: '' }[store.status];
  return `<h3>Other devices</h3><p class="note">${state}</p><div class="row"><button class="btn" data-acc="link">Copy library link</button><button class="btn" data-acc="sync">Sync now</button></div>
    <p class="note">Open the link once on another device to share the same saved items there. Anyone who has the link can see and change them, so keep it to yourself.</p>`;
}
async function accountClick(b) {
  if (b.dataset.acc === 'link') {
    const link = store.link();
    try { await navigator.clipboard.writeText(link); toast('Library link copied.'); }
    catch { await openModal(`<h3>Library link</h3><p>Copy this link and open it on your other device.</p><label class="field"><input type="text" readonly value="${esc(link)}"></label><div class="row end"><button class="btn primary">Done</button></div>`); }
  } else if (b.dataset.acc === 'sync') { await store.sync(); toast('Synced.'); }
  render();
}

// ---------- add pieces ----------

const menu = $('menu');
$('hint2d').addEventListener('click', e => { if (e.currentTarget.dataset.text && e.target.closest('button')) toast(e.currentTarget.dataset.text); });
$('add-piece').addEventListener('click', e => openMenu(e.currentTarget, `<button data-starter="draw">Draw a piece</button><button data-starter="rect">Rectangle…</button><button data-starter="circle">Circle…</button><hr>${Object.entries(STARTERS).map(([k, s]) => `<button data-starter="${k}">${s.label}</button>`).join('')}<button data-starter="example">Load example dress</button><hr><button data-starter="svg">Import SVG file…</button><button data-file="import">Open project file…</button><button data-file="export">Export project file</button><button data-file="print">Print pattern (PDF)…</button>`));
$('pose').addEventListener('click', e => openMenu(e.currentTarget, Object.entries(POSES).map(([k, p]) => `<button data-pose="${k}"${k === app.doc.pose ? ' aria-current="true"' : ''}>${p.label}</button>`).join('')));
menu.addEventListener('click', async e => {
  const snap = e.target.closest('button')?.dataset.snap, piece = app.piece(app.sel.piece);
  if (snap !== undefined) {
    closeMenu();
    if (!piece) return;
    piece.placement = snap ? { rot: 0, offset: 3, ...(piece.placement || {}), snap, du: 0, dv: 0 } : null;
    app.placed(piece);
    return app.commit();
  }
  const pick = e.target.closest('button')?.dataset || {};
  if (pick.file) { closeMenu(); return pick.file === 'import' ? $('file-project').click() : pick.file === 'export' ? exportProject() : printPattern(); }
  if (pick.view) { closeMenu(); return view3d.setView(pick.view); }
  if (pick.tight) { closeMenu(); view3d.setTight(!view3d.tight); return toast(view3d.tight ? (view3d.draped ? 'Red shows where the cloth is pulled longer than it was cut: too tight there.' : 'Press Simulate: red will show where the cloth is too tight.') : 'Tightness hidden.'); }
  if (pick.fabric) { closeMenu(); app.doc.garment.fabric = pick.fabric; view3d.setFabric(pick.fabric); return app.commit(); }
  if (pick.print) {
    closeMenu();
    const piece = app.piece(app.sel.piece); if (!piece) return;
    const set = (p, k) => { if (k && k !== 'plain') p.print = k; else delete p.print; };
    if (pick.print === 'all') for (const p of app.doc.garment.pieces) set(p, piece.print); else set(piece, pick.print);
    return app.commit();
  }
  const pose = e.target.closest('button')?.dataset.pose;
  if (pose) {
    closeMenu();
    if (pose === app.doc.pose) return;
    app.doc.pose = pose; autosave.save(app.doc); render();
    return;
  }
  const k = e.target.closest('button')?.dataset.starter; if (!k) return;
  closeMenu();
  if (k === 'svg') return $('file-svg').click();
  if (k === 'draw') { app.tool = 'draw'; app.draft = []; app.mode = null; app.sel = { piece: null, pt: null, seg: null, ring: 0, cord: null, seam: null }; return render(); }
  if (k === 'rect') {
    const inch = app.doc.mannequin.units === 'in', f = inch ? 2.54 : 1, u = inch ? 'in' : 'cm';
    const size = await openModal(
      `<h3>Rectangle</h3><label class="field"><span>Width</span><span class="num"><input name="w" type="number" inputmode="decimal" step="any" min="0.5" required value="${inch ? 16 : 40}"><i>${u}</i></span></label>
       <label class="field"><span>Height</span><span class="num"><input name="h" type="number" inputmode="decimal" step="any" min="0.5" required value="${inch ? 8 : 20}"><i>${u}</i></span></label>
       <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Add piece</button></div>`,
      m => [val(m.querySelector('[name=w]')) * f, val(m.querySelector('[name=h]')) * f]);
    if (!size || !(size[0] > 0.4 && size[1] > 0.4 && size[0] < 600 && size[1] < 600)) return;
    const [w, h] = size.map(v => Math.round(v * 4) / 4);
    return addPieces([{ id: uid('p'), name: 'Rectangle', pos: { x: 0, y: 0 }, placement: null, pts: [[-w / 2, 0, 'top'], [w / 2, 0, 'side'], [w / 2, h, 'bottom'], [-w / 2, h, 'side']].map(([x, y, en], i) => ({ id: i + 1, x, y, en })), nextPt: 5 }]);
  }
  if (k === 'circle') { // a hole in the middle makes it a circular skirt or a cape
    const inch = app.doc.mannequin.units === 'in', f = inch ? 2.54 : 1, u = inch ? 'in' : 'cm';
    const res = await openModal(
      `<h3>Circle</h3><label class="field"><span>Diameter</span><span class="num"><input name="d" type="number" inputmode="decimal" step="any" min="0.5" required value="${inch ? 16 : 40}"><i>${u}</i></span></label>
       <label class="field"><span>Hole in the middle</span><span class="num"><input name="o" type="number" inputmode="decimal" step="any" min="0" value="0"><i>${u}</i></span></label>
       <p class="note">A hole as wide as the waist measurement ÷ 3.14 makes a circular skirt. Leave 0 for none.</p>
       <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Add piece</button></div>`,
      m => [val(m.querySelector('[name=d]')) * f, (val(m.querySelector('[name=o]')) || 0) * f]);
    if (!res) return;
    const [dia, hole] = res;
    if (!(dia > 0.4 && dia < 600)) return;
    if (hole && !(hole > 0.4 && hole < dia - 1)) return toast('The hole must be smaller than the circle.');
    // four quarter arcs; only the top point is a corner, so the whole rim is one edge to sew
    const R = Math.round(dia * 4) / 8, q = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const ringOf = (r, id0, en) => q.map(([x, y], i) => {
      const [nx, ny] = q[(i + 1) % 4], c = r * 0.5522847;
      return { id: id0 + i, x: x * r, y: y * r + R, c: [x * r - y * c, y * r + x * c + R, nx * r + ny * c, ny * r - nx * c + R], ...(i ? { smooth: true } : { en }) };
    });
    return addPieces([{ id: uid('p'), name: 'Circle', pos: { x: 0, y: 0 }, placement: null, nextPt: hole ? 9 : 5, pts: ringOf(R, 1, 'rim'), ...(hole ? { cuts: [ringOf(Math.round(hole * 4) / 8, 5, 'opening')] } : {}) }]);
  }
  if (k === 'example') {
    if (app.doc.garment.pieces.length && !await confirmBox('Load the example dress?', 'It replaces the pieces on the table. You can undo this.', 'Load')) return;
    const ex = exampleDress(app.doc.mannequin.m); ex.id = newId();
    app.doc.garment = ex; app.sel.piece = app.sel.seam = null; app.commit(); view2d.fit(); render();
    return toast('Example dress loaded. Press Simulate to drape it.');
  }
  const made = STARTERS[k].make(app.doc.mannequin.m);
  addPieces([made]);
  for (const d of dartSeams(made)) addSeam(d.a, d.b, d.rev);
  app.commit(); render();
  if (!addPieces.told) { addPieces.told = true; toast('Blocks are drafted from the current body’s measurements.'); }
});

$('file-svg').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 6e6) throw new Error('That SVG is too large (over 6 MB).');
    const pieces = importSvg(await file.text());
    if (pieces.length > 40) throw new Error(`That file has ${pieces.length} shapes, which is more than Calico can take in one go.`);
    const big = pieces.reduce((a, b) => (a.w > b.w ? a : b)), u = app.doc.mannequin.units, f = u === 'in' ? 2.54 : 1;
    const real = await openModal(
      `<h3>Confirm the real size</h3>
       <p>Found ${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'}. The widest, “${esc(big.name)}”, measures <b>${fmt(big.w)}</b> across and ${fmt(big.h)} tall according to the file.</p>
       <label class="field"><span>Real width of “${esc(big.name)}”</span><span class="num"><input type="number" inputmode="decimal" step="any" min="0.5" required value="${(big.w / f).toFixed(1)}"><i>${u}</i></span></label>
       <p class="note">Change the number if the file’s scale is wrong. Every piece is scaled by the same amount.</p>
       <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Add pieces</button></div>`,
      m => val(m.querySelector('input')) * f);
    if (!real || !(real > 0)) return;
    scalePieces(pieces, real / big.w);
    for (const p of pieces) { delete p.w; delete p.h; }
    addPieces(pieces);
    let darts = 0;
    for (const p of pieces) (p.cuts || []).forEach((_, k) => { darts += sewCut(p, k + 1) ? 1 : 0; });
    if (darts) { app.commit(); toast(`${darts} ${darts === 1 ? 'cut-out was' : 'cut-outs were'} sewn closed as ${darts === 1 ? 'a dart' : 'darts'}.`); }
    toast(`Added ${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'} from ${file.name}.`);
  } catch (err) { toast(err.message || 'That SVG could not be read.'); }
});

// ---------- top bar, panes ----------

$('fabric').addEventListener('click', e => openMenu(e.currentTarget, Object.entries(FABRICS).map(([k, f]) => `<button data-fabric="${k}"${k === fabricKey(app.doc.garment.fabric) ? ' aria-current="true"' : ''}>${f.label}<small>${f.hint}</small></button>`).join('')));
$('tools').addEventListener('click', e => { const t = e.target.dataset.tool; if (!t) return; app.tool = t; app.pendingEdge = app.joinSeam = null; app.mode = null; app.cutPts = []; app.draft = null; app.sel.pt = app.sel.seg = app.sel.cord = null; if (t !== 'sew') app.sel.seam = null; render(); });
$('views').addEventListener('click', e => openMenu(e.currentTarget, `<button data-view="front">Front</button><button data-view="side">Side</button><button data-view="back">Back</button><hr><button data-tight="1" aria-pressed="${view3d.tight}">${view3d.tight ? 'Hide tightness' : 'Show where it is tight'}</button>`));
$('undo').addEventListener('click', undo); $('redo').addEventListener('click', redo);
// Two fingers tapped together undo, three redo.
{
  const pts = new Map(); let tap = null;
  const split = $('split'), end = e => {
    if (!pts.delete(e.pointerId) || pts.size || !tap) return;
    const t = tap; tap = null;
    if (!t.ok || e.type !== 'pointerup' || e.timeStamp - t.t > 350 || t.n < 2 || t.n > 3) return;
    const stack = t.n === 2 ? undoStack.length > 1 : redoStack.length;
    if (stack) (t.n === 2 ? undo : redo)();
    toast(stack ? (t.n === 2 ? 'Undone' : 'Redone') : t.n === 2 ? 'Nothing to undo' : 'Nothing to redo', 1200);
  };
  split.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    if (!pts.size) tap = { t: e.timeStamp, n: 0, ok: true };
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (tap) { tap.n = Math.max(tap.n, pts.size); if (e.target.closest('button, input, select, .actions')) tap.ok = false; }
  }, true);
  split.addEventListener('pointermove', e => { const q = pts.get(e.pointerId); if (q && tap && Math.hypot(e.clientX - q[0], e.clientY - q[1]) > 12) tap.ok = false; }, true);
  split.addEventListener('pointerup', end, true); split.addEventListener('pointercancel', end, true);
}
$('simulate').addEventListener('click', () => {
  if (view3d.running) view3d.pause();
  else if (!view3d.play()) toast('Put at least one piece on the body first: select a piece, then choose a place with “Put on body”.');
  render();
});
$('reset').addEventListener('click', () => { view3d.reset(); render(); });

const drawers = { 'btn-body': 'drawer-body', 'btn-garment': 'drawer-garment' };
for (const [btn, id] of Object.entries(drawers)) {
  $(btn).addEventListener('click', () => {
    const d = $(id), open = d.open;
    for (const other of Object.values(drawers)) $(other).close();
    if (!open) d.show();
    document.body.dataset.drawer = open ? '' : id;
    render(); requestAnimationFrame(() => { view3d.resize(); view2d.render(); });
  });
  $(id).addEventListener('close', () => { if (document.body.dataset.drawer === id) document.body.dataset.drawer = ''; requestAnimationFrame(() => { view3d.resize(); view2d.render(); }); });
  $(id).querySelector('[data-close]').addEventListener('click', () => $(id).close());
}

const split = $('split');
// On a phone the two views are tabs, one at a time, instead of a split.
{
  const phone = matchMedia('(max-width: 700px)'); let tab = '2d', designing = false;
  const show = () => {
    document.body.classList.toggle('tabbed', phone.matches);
    document.body.classList.toggle('designing', designing);
    $('design').hidden = !designing; $('btn-design').setAttribute('aria-pressed', designing);
    split.dataset.full = phone.matches ? tab : '';
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', designing ? b.dataset.tab === 'design' : b.dataset.tab === tab);
    if (designing) renderDesign();
    requestAnimationFrame(() => { view3d.resize(); view2d.render(); });
  };
  // on a phone the drape only runs while the body is on screen
  const rest = () => { if (phone.matches && (designing || tab !== '3d') && view3d.running) { view3d.pause(); render(); } };
  $('tabs').addEventListener('click', e => { const t = e.target.closest('button')?.dataset.tab; if (!t) return; designing = t === 'design'; if (!designing) tab = t; show(); rest(); });
  $('btn-design').addEventListener('click', () => { designing = !designing; show(); });
  app.showDesign = on => { designing = on; show(); rest(); };
  phone.addEventListener('change', show); show();
}
// ---------- design sketchbook ----------
let design = validDesign((() => { try { return JSON.parse(localStorage.getItem('toile.design')); } catch { return null; } })());
let designFor = null, plan = null;
const list = a => (a.length > 4 ? `${a.slice(0, 3).join(', ')} and ${a.length - 3} more` : a.join(', '));
function renderDesign() {
  // a garment that was drafted here opens the sketchbook on its own design, so that one part of it can be changed
  const g = app.doc.garment, own = g.design && g.pieces.some(p => p.role), key = own ? g.id + JSON.stringify(g.design) : '';
  if (key !== designFor) { designFor = key; if (own) design = validDesign(g.design); }
  plan = own ? redraft(g, design, app.doc.mannequin.m) : null;
  const note = $('design-note'), changed = plan && plan.replaced.length + plan.added.length + plan.removed.length > 0;
  note.hidden = !plan; $('design-update').hidden = !plan; $('design-update').disabled = !changed;
  $('design-make').classList.toggle('primary', !plan); $('design-make').textContent = plan ? 'Create new pattern' : 'Create pattern';
  if (plan) note.textContent = changed ? ['Update garment', plan.replaced.length ? ` redrafts ${list(plan.replaced)}` : '', plan.added.length ? `${plan.replaced.length ? ',' : ''} adds ${list(plan.added)}` : '', plan.removed.length ? `${plan.replaced.length + plan.added.length ? ',' : ''} removes ${list(plan.removed)}` : '', plan.kept.length ? `. ${list(plan.kept)} stay${plan.kept.length === 1 ? 's' : ''} as now, with your changes.` : '. Nothing of the current pattern stays.'].join('')
    : 'This is the garment on the table. Change a part above to update just that part.';
  $('design-sketch').innerHTML = sketch(design, { figure: true });
  $('design-name').textContent = designName(design).replace(/^./, c => c.toUpperCase());
  const box = $('design-options'), left = [...box.querySelectorAll('.cards')].map(c => c.scrollLeft), top = box.scrollTop;
  box.innerHTML = `<h3>Start from</h3><div class="cards" data-key="preset">${DESIGN_PRESETS.map(([label, d], i) => `<button class="card" data-v="${i}"><svg viewBox="-40 -10 80 136" aria-hidden="true">${sketch(validDesign(d))}</svg>${label}</button>`).join('')}</div>` + DESIGN_OPTIONS.filter(g => shown(g, design)).map(g =>
    `<h3>${g.label}</h3><div class="cards" data-key="${g.key}">${g.options.filter(o => !o[2] || o[2](design)).map(([v, label]) => `<button class="card" data-v="${v}" aria-pressed="${design[g.key] === v}">${thumb(design, g.key, v)}${label}</button>`).join('')}</div>`).join('');
  [...box.querySelectorAll('.cards')].forEach((c, i) => { c.scrollLeft = left[i] || 0; }); box.scrollTop = top;
  $('design-make').disabled = design.top === 'none' && design.skirt === 'none' && design.legs === 'none';
}
$('design-options').addEventListener('click', e => {
  const b = e.target.closest('.card'); if (!b) return;
  const key = b.parentElement.dataset.key;
  design = validDesign(key === 'preset' ? DESIGN_PRESETS[+b.dataset.v][1] : { ...design, [key]: b.dataset.v });
  try { localStorage.setItem('toile.design', JSON.stringify(design)); } catch { /* private mode */ }
  renderDesign();
});
$('design-update').addEventListener('click', () => {
  if (!plan) return;
  const done = plan; app.doc.garment = done.garment; designFor = done.garment.id + JSON.stringify(done.garment.design);
  app.tool = 'edit'; app.mode = null; app.sel = { piece: null, pt: null, seg: null, ring: 0, cord: null, seam: null };
  pruneSeams(); app.commit(); app.showDesign(false); view2d.fit(); render();
  const n = done.replaced.length + done.added.length;
  toast(`${n ? `${n} piece${n === 1 ? '' : 's'} drafted anew` : 'Pieces removed'}; the rest kept.${done.lost ? ` ${done.lost} seam${done.lost === 1 ? '' : 's'} could not be sewn again because an edge was changed by hand: sew ${done.lost === 1 ? 'it' : 'them'} with the Sew tool.` : ''} Undo brings the garment back as it was.`);
});
$('design-make').addEventListener('click', () => {
  const had = app.doc.garment.pieces.length, g = draftDesign(design, app.doc.mannequin.m); g.id = newId();
  app.doc.garment = g; app.tool = 'edit'; app.mode = null; app.sel = { piece: null, pt: null, seg: null, ring: 0, cord: null, seam: null };
  app.commit(); app.showDesign(false); view2d.fit(); render();
  toast(had ? 'Pattern drafted for this body. Undo brings the previous garment back.' : 'Pattern drafted for this body. Press Simulate to drape it.');
});
for (const b of document.querySelectorAll('button[data-full]')) b.addEventListener('click', () => { split.dataset.full = split.dataset.full === b.dataset.full ? '' : b.dataset.full; requestAnimationFrame(() => { view3d.resize(); view2d.render(); }); });
{
  const div = $('divider');
  const set = f => { split.style.setProperty('--split', Math.max(0.2, Math.min(0.8, f)).toFixed(3)); };
  set(parseFloat(localStorage.getItem('toile.split')) || 0.5);
  div.addEventListener('pointerdown', e => { div.setPointerCapture(e.pointerId); div.classList.add('drag'); });
  div.addEventListener('pointermove', e => {
    if (!div.hasPointerCapture(e.pointerId)) return;
    const r = split.getBoundingClientRect(), row = getComputedStyle(split).flexDirection === 'row';
    set(row ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height);
  });
  const end = () => { div.classList.remove('drag'); localStorage.setItem('toile.split', split.style.getPropertyValue('--split')); };
  div.addEventListener('pointerup', end); div.addEventListener('pointercancel', end);
  div.addEventListener('keydown', e => { const d = { ArrowLeft: -0.03, ArrowUp: -0.03, ArrowRight: 0.03, ArrowDown: 0.03 }[e.key]; if (d) { set(parseFloat(split.style.getPropertyValue('--split')) + d); end(); } });
}

addEventListener('keydown', e => {
  if (e.target.matches('input, textarea, select') || modal.open) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'Escape') { closeMenu(); app.pendingEdge = null; app.mode = null; app.cutPts = []; render(); }
});
// Stop Safari from zooming the whole page with a pinch that starts outside the two views.
document.addEventListener('gesturestart', e => e.preventDefault());

{
  const barEl = document.querySelector('.bar');
  const setBar = () => document.body.style.setProperty('--bar-h', `${barEl.offsetHeight}px`);
  new ResizeObserver(setBar).observe(barEl); setBar();
}

// ---------- start ----------


const view2d = createView2D(app, $('table'));
const view3d = createView3D(app, { canvas: $('stage') });
window.toile = { app, view2d, view3d, store };

if (!localStorage.getItem('toile.seeded')) {
  localStorage.setItem('toile.seeded', '1');
  if (!store.list('mannequin').length) {
    store.seed('mannequin', { id: SEED_MIA, name: 'Mia', data: { ...MIA } });
    store.seed('mannequin', { id: SEED_STANDARD, name: 'Standard 38', data: { ...STANDARD } });
  }
}
store.onChange(render);
store.init().catch(err => { reportError(err, 'sync'); toast('Could not reach the cloud library. Your items are still saved on this device.'); });

view3d.resize(); view3d.sync(); view2d.fit(); render();
