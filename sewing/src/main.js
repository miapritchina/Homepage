// Toile: application state, undo history, and the controls around the two views.

import { FIELDS, MIA, STANDARD, statureOf, withStature } from './body.js';
import { FABRICS } from './cloth.js';
import { PIECE_COLORS, SEAM_COLORS, STARTERS, bounds, edgeById, edges, exampleDress, mirrored, tidy, uid } from './pattern.js';
import { importSvg, scalePieces } from './svgimport.js';
import { autosave, onSyncError, store } from './store.js';
import { initTelemetry, reportError } from './telemetry.js';
import { createView2D } from './view2d.js';
import { createView3D } from './view3d.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
const clone = o => JSON.parse(JSON.stringify(o));
const emptyGarment = () => ({ id: newId(), name: 'Untitled garment', fabric: 'medium', pieces: [], seams: [] });

// ---------- state ----------

function initialDoc() {
  const saved = autosave.load();
  if (saved && saved.garment && saved.mannequin && saved.mannequin.m) return saved;
  return { v: 1, mannequin: { id: newId(), name: 'Mia', units: 'cm', m: { ...MIA } }, garment: emptyGarment() };
}

const app = {
  doc: initialDoc(),
  sel: { piece: null, pt: null, seg: null, seam: null },
  tool: 'move', pendingEdge: null, preview: null, body: null, meshSize: 2.2,
  piece: id => app.doc.garment.pieces.find(p => p.id === id) || null,
  snapLabel: id => app.body?.snaps.find(s => s.id === id)?.label || 'body',
  select(id) {
    if (app.sel.piece !== id) { app.sel.pt = app.sel.seg = null; app.preview = null; }
    app.sel.piece = id; app.sel.seam = null;
    render();
  },
  touch: () => render(),
  commit() { pushHistory(); render(); },
  tapEdge(pid, eid) {
    const g = app.doc.garment, existing = g.seams.find(s => (s.a.p === pid && s.a.e === eid) || (s.b.p === pid && s.b.e === eid));
    if (!app.pendingEdge) {
      if (existing) { app.sel.seam = existing.id; app.sel.piece = null; }
      else { app.pendingEdge = { p: pid, e: eid }; app.sel.seam = null; }
      return render();
    }
    const a = app.pendingEdge; app.pendingEdge = null;
    if (a.p === pid && a.e === eid) return render();
    if (existing) { toast('That edge is already sewn. Remove its seam first.'); return render(); }
    const used = new Set(g.seams.map(s => s.color));
    const seam = { id: uid('s'), a, b: { p: pid, e: eid }, rev: null, color: SEAM_COLORS.find(c => !used.has(c)) || SEAM_COLORS[g.seams.length % SEAM_COLORS.length] };
    g.seams.push(seam); app.sel.seam = seam.id; app.sel.piece = null;
    app.commit();
  },
  previewAt(snapId) {
    const piece = app.piece(app.sel.piece);
    if (!piece || view3d.running) return;
    const base = piece.placement || { du: 0, dv: 0, rot: 0, offset: 3 };
    app.preview = { piece: piece.id, placement: { ...base, snap: snapId, du: 0, dv: 0 } };
    render();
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
  app.sel = { piece: app.piece(app.sel.piece) ? app.sel.piece : null, pt: null, seg: null, seam: null };
  app.pendingEdge = app.preview = null;
  autosave.save(app.doc); render();
}
const undo = () => { if (undoStack.length > 1) { redoStack.push(undoStack.pop()); restore(undoStack[undoStack.length - 1]); } };
const redo = () => { if (redoStack.length) { const s = redoStack.pop(); undoStack.push(s); restore(s); } };

// ---------- helpers ----------

const fmt = cm => app.doc.mannequin.units === 'in' ? `${(cm / 2.54).toFixed(1)} in` : `${cm.toFixed(1)} cm`;
function toast(text, ms = 4200) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}
function seamInfo(seam) {
  const pa = app.piece(seam.a.p), pb = app.piece(seam.b.p), ea = pa && edgeById(pa, seam.a.e), eb = pb && edgeById(pb, seam.b.e);
  if (!ea || !eb) return null;
  const diff = Math.abs(ea.length - eb.length), rel = diff / Math.max(ea.length, eb.length);
  return { pa, pb, ea, eb, diff, rel, warn: rel > 0.1 && diff > 1.5, label: `${pa.name} ${ea.name} to ${pb.name} ${eb.name}` };
}
/** Remove seams whose piece or edge no longer exists. */
function pruneSeams() {
  const g = app.doc.garment;
  g.seams = g.seams.filter(s => seamInfo(s));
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
  g.seams = g.seams.filter(s => s.a.p !== id && s.b.p !== id);
  if (app.sel.piece === id) app.sel.piece = null;
  app.commit();
}

// ---------- modal dialogs ----------

const modal = $('modal');
function openModal(html, wire) {
  return new Promise(resolve => {
    modal.innerHTML = `<form method="dialog">${html}</form>`;
    const done = v => { modal.onclose = null; if (modal.open) modal.close(); resolve(v); };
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

function bar(el, html) { if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } el.hidden = !html; }

function renderChrome() {
  const g = app.doc.garment, piece = app.piece(app.sel.piece), running = view3d.running;
  $('garment-name').textContent = g.name; $('body-name').textContent = app.doc.mannequin.name;
  $('undo').disabled = undoStack.length < 2; $('redo').disabled = !redoStack.length;
  $('simulate').textContent = running ? 'Pause' : view3d.draped ? 'Continue' : 'Simulate';
  $('simulate').classList.toggle('running', running);
  $('reset').disabled = !view3d.draped;
  for (const b of $('fabric').children) b.setAttribute('aria-pressed', b.dataset.fabric === g.fabric);
  for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === app.tool);

  // 2D hints and actions
  let hint = '', acts = '';
  if (!g.pieces.length) hint = 'No pieces yet. Add one with “+ Piece”, or load the example dress from there.';
  else if (app.tool === 'move') {
    hint = piece ? (piece.placement ? 'Drag to move the piece on the table.' : 'Now tap a point on the body to place this piece.') : 'Tap a piece to select it. Squares are 10 cm.';
    if (piece) acts = `<b>${esc(piece.name)}</b><button data-act="rename">Rename</button><button data-act="dup">Duplicate</button><button data-act="mirror">Mirror copy</button><label class="swatch" title="Colour"><input type="color" data-act="color" value="${esc(piece.color)}"></label><button data-act="del" class="danger">Delete</button>`;
  } else if (app.tool === 'edit') {
    if (!piece) hint = 'Tap a piece to reshape it.';
    else if (app.sel.pt !== null && piece.pts[app.sel.pt]) {
      const p = piece.pts[app.sel.pt];
      hint = p.smooth ? 'A round point lies inside an edge.' : 'A square point is a corner: edges for sewing start and end at corners.';
      acts = `<button data-act="pt-kind">${p.smooth ? 'Make corner' : 'Make smooth'}</button><button data-act="pt-del" class="danger"${piece.pts.length <= 3 ? ' disabled' : ''}>Delete point</button>`;
    } else if (app.sel.seg !== null && piece.pts[app.sel.seg]) {
      hint = 'Edge selected.';
      acts = `<button data-act="seg-add">Add point here</button><button data-act="seg-curve">${piece.pts[app.sel.seg].c ? 'Make straight' : 'Make curved'}</button>`;
    } else hint = 'Drag a point to move it. Tap an edge to add a point or curve it.';
  } else if (app.tool === 'sew') {
    const seam = g.seams.find(s => s.id === app.sel.seam), info = seam && seamInfo(seam);
    if (app.pendingEdge) { hint = 'Now tap the edge to sew it to.'; acts = '<button data-act="sew-cancel">Cancel</button>'; }
    else if (info) {
      const n = g.seams.indexOf(seam) + 1;
      hint = `Seam ${n}: ${info.label} (${fmt(info.ea.length)} and ${fmt(info.eb.length)}).`;
      acts = (info.warn && !seam.ok ? `<span class="warn">These edges differ by ${fmt(info.diff)}. The longer one will gather.</span><button data-act="seam-keep">Keep seam</button>` : '')
        + `<button data-act="seam-flip">Reverse direction</button><button data-act="seam-del" class="danger">Remove seam</button>`;
    } else hint = 'Tap an edge, then the edge to sew it to. Tap a coloured edge to change its seam.';
  }
  $('hint2d').textContent = hint;
  bar($('actions2d'), acts);

  // 3D hints and actions
  let h3 = '', a3 = '';
  if (running) h3 = 'Draping. Drag the fabric to tug it into place.';
  else if (app.preview && piece) {
    h3 = `${piece.name} would sit here.`;
    a3 = `<button data-act="place" class="primary">Place on ${esc(app.snapLabel(app.preview.placement.snap).toLowerCase())}</button><button data-act="place-cancel">Cancel</button>`;
  } else if (piece && piece.placement) {
    h3 = 'Drag the piece to nudge it, or tap another point to move it.';
    a3 = `<button data-act="rot-l" aria-label="Rotate left">⟲</button><button data-act="rot-r" aria-label="Rotate right">⟳</button><button data-act="closer">Closer</button><button data-act="further">Further</button><button data-act="mirror">Mirror</button><button data-act="unplace">Take off</button>`;
  } else if (piece) h3 = 'Tap a point on the body to place the selected piece.';
  else if (view3d.draped) h3 = 'Paused. Continue, or Reset to return pieces to where they were placed.';
  else if (g.pieces.length) h3 = 'Drag to turn the body, pinch to zoom.';
  $('hint3d').textContent = h3;
  bar($('actions3d'), a3);
}

function act(name, target) {
  const g = app.doc.garment, piece = app.piece(app.sel.piece), seam = g.seams.find(s => s.id === app.sel.seam);
  const pl = piece && piece.placement;
  switch (name) {
    case 'rename': return askText('Rename piece', 'Name', piece.name).then(v => { if (v) { piece.name = v; app.commit(); } });
    case 'dup': { const c = clone(piece); c.id = uid('p'); c.name = `${piece.name} copy`; c.placement = null; return addPieces([c]); }
    case 'del': return removePiece(piece.id);
    case 'color': piece.color = target.value; return app.commit();
    case 'mirror': {
      const c = mirrored(piece);
      if (pl) { const sn = app.body.snaps.find(s => s.id === pl.snap); c.placement = { ...pl, snap: sn ? sn.mirror : pl.snap, du: -(pl.du || 0), rot: -(pl.rot || 0) }; }
      return addPieces([c]);
    }
    case 'pt-kind': { const p = piece.pts[app.sel.pt]; if (p.smooth) delete p.smooth; else p.smooth = true; pruneSeams(); return app.commit(); }
    case 'pt-del': piece.pts.splice(app.sel.pt, 1); app.sel.pt = null; pruneSeams(); return app.commit();
    case 'seg-add': {
      const i = app.sel.seg, a = piece.pts[i], b = piece.pts[(i + 1) % piece.pts.length], np = { id: piece.nextPt++, smooth: true };
      if (!a.c) { np.x = (a.x + b.x) / 2; np.y = (a.y + b.y) / 2; }
      else if (a.c.length === 2) { // split a quadratic curve at its middle
        const [cx, cy] = a.c, l = [(a.x + cx) / 2, (a.y + cy) / 2], r = [(cx + b.x) / 2, (cy + b.y) / 2];
        np.x = (l[0] + r[0]) / 2; np.y = (l[1] + r[1]) / 2; a.c = l; np.c = r;
      } else { // split a cubic curve at its middle
        const [x1, y1, x2, y2] = a.c, m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const p01 = m([a.x, a.y], [x1, y1]), p12 = m([x1, y1], [x2, y2]), p23 = m([x2, y2], [b.x, b.y]), p012 = m(p01, p12), p123 = m(p12, p23), mid = m(p012, p123);
        np.x = mid[0]; np.y = mid[1]; a.c = [...p01, ...p012]; np.c = [...p123, ...p23];
      }
      piece.pts.splice(i + 1, 0, np); app.sel.seg = null; app.sel.pt = i + 1; return app.commit();
    }
    case 'seg-curve': {
      const i = app.sel.seg, a = piece.pts[i], b = piece.pts[(i + 1) % piece.pts.length];
      if (a.c) delete a.c; else a.c = [(a.x + b.x) / 2 + (b.y - a.y) * 0.12, (a.y + b.y) / 2 - (b.x - a.x) * 0.12];
      return app.commit();
    }
    case 'sew-cancel': app.pendingEdge = null; return render();
    case 'seam-keep': seam.ok = true; return app.commit();
    case 'seam-flip': { const cur = view3d.debug().asm.seams.find(s => s.id === seam.id); seam.rev = !(cur ? cur.rev : seam.rev); return app.commit(); }
    case 'seam-del': g.seams = g.seams.filter(s => s !== seam); app.sel.seam = null; return app.commit();
    case 'place': piece.placement = app.preview.placement; app.preview = null; return app.commit();
    case 'place-cancel': app.preview = null; return render();
    case 'rot-l': pl.rot = (pl.rot || 0) + 5; return app.commit();
    case 'rot-r': pl.rot = (pl.rot || 0) - 5; return app.commit();
    case 'closer': pl.offset = Math.max(0.5, (pl.offset ?? 3) - 1); return app.commit();
    case 'further': pl.offset = Math.min(30, (pl.offset ?? 3) + 1); return app.commit();
    case 'unplace': piece.placement = null; return app.commit();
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
  const structure = JSON.stringify([mq.id, mq.units, lib.map(i => [i.id, i.name]), dirty, store.status, store.user?.email]);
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
    <h3>Files</h3>
    <div class="row"><button class="btn" data-b="export">Export project file</button><button class="btn" data-b="import">Open project file…</button></div>
    <p class="note">A project file holds this garment and the current body. Your work is also kept automatically in this browser.</p>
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
      case 'pick': app.tool = app.tool === 'sew' ? 'move' : app.tool; return app.select(id);
      case 'pdel': return removePiece(id);
      case 'seam': app.tool = 'sew'; app.sel.seam = id; app.sel.piece = null; break;
      case 'sdel': g.seams = g.seams.filter(s => s.id !== id); app.commit(); break;
      case 'export': exportProject(); break;
      case 'import': $('file-project').click(); break;
      default: return accountClick(b);
    }
  } catch (err) { reportError(err, 'library'); toast(err.message || 'That did not work.'); }
  render();
});

function exportProject() {
  const blob = new Blob([JSON.stringify({ app: 'toile', v: 1, mannequin: app.doc.mannequin, garment: app.doc.garment }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${app.doc.garment.name.replace(/[^\w\- ]+/g, '').trim() || 'garment'}.toile.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Check a garment that came from a file, and tidy the parts that end up in markup. */
function validGarment(g) {
  const id = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v), colour = v => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : null);
  const num = v => Number.isFinite(v);
  if (!g || !Array.isArray(g.pieces) || !Array.isArray(g.seams) || g.pieces.length > 200) return false;
  for (const p of g.pieces) {
    if (!p || !id(p.id) || !Array.isArray(p.pts) || p.pts.length < 2 || p.pts.length > 2000 || !p.pos || !num(p.pos.x) || !num(p.pos.y)) return false;
    if (!p.pts.every(q => q && num(q.x) && num(q.y) && Number.isInteger(q.id) && (!q.c || (Array.isArray(q.c) && (q.c.length === 2 || q.c.length === 4) && q.c.every(num))))) return false;
    p.name = String(p.name || 'Piece').slice(0, 60); p.color = colour(p.color) || PIECE_COLORS[0];
    p.nextPt = Math.max(...p.pts.map(q => q.id)) + 1;
    const pl = p.placement;
    if (pl && !(typeof pl.snap === 'string' && [pl.du, pl.dv, pl.rot, pl.offset].every(v => v === undefined || num(v)))) p.placement = null;
  }
  g.seams = g.seams.filter(s => s && id(s.id) && s.a && s.b && id(s.a.p) && id(s.b.p) && Number.isInteger(s.a.e) && Number.isInteger(s.b.e));
  for (const s of g.seams) { s.color = colour(s.color) || SEAM_COLORS[0]; s.rev = s.rev === true || s.rev === false ? s.rev : null; }
  g.name = String(g.name || 'Untitled garment').slice(0, 60);
  g.fabric = FABRICS[g.fabric] ? g.fabric : 'medium';
  if (!id(g.id)) g.id = newId();
  return true;
}
$('file-project').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 8e6) throw new Error('That file is too large to be a Toile project.');
    const d = JSON.parse(await file.text());
    if (d.app !== 'toile' || !validGarment(d.garment)) throw new Error('That is not a Toile project file.');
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

// ---------- account (only when Supabase is configured) ----------

function accountHtml() {
  if (!store.configured) return '<p class="note">Saved bodies and garments stay in this browser on this device.</p>';
  if (store.status === 'error') return '<h3>Account</h3><p class="note">The account service could not be reached. Saving on this device still works.</p>';
  if (store.user) return `<h3>Account</h3><p class="note">Signed in as ${esc(store.user.email)}. Saved bodies and garments sync to your account.</p><div class="row"><button class="btn" data-acc="sync">Sync now</button><button class="btn" data-acc="out">Sign out</button></div>`;
  return '<h3>Account</h3><p class="note">Sign in to keep saved bodies and garments in your account and use them on other devices.</p><div class="row"><button class="btn" data-acc="in">Sign in with email…</button></div>';
}
async function accountClick(b) {
  if (b.dataset.acc === 'in') {
    const email = await openModal(
      `<h3>Sign in</h3><p>We will email you a link. Open it on this device to finish signing in.</p><label class="field"><span>Email</span><input type="email" required autocomplete="email"></label>
       <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Send link</button></div>`, m => m.querySelector('input').value.trim());
    if (!email) return;
    await store.signIn(email);
    toast('Check your email for the sign-in link.', 8000);
  } else if (b.dataset.acc === 'out') { await store.signOut(); toast('Signed out. Your saved items remain on this device.'); }
  else if (b.dataset.acc === 'sync') { await store.sync(); toast('Synced.'); }
  render();
}

// ---------- add pieces ----------

const menu = $('menu');
$('add-piece').addEventListener('click', e => {
  menu.innerHTML = `${Object.entries(STARTERS).map(([k, s]) => `<button data-starter="${k}">${s.label}</button>`).join('')}<hr><button data-starter="svg">Import SVG file…</button><button data-starter="example">Load example dress</button>`;
  const r = e.currentTarget.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 240))}px`; menu.style.top = `${r.bottom + 6}px`;
  menu.showPopover();
});
menu.addEventListener('click', async e => {
  const k = e.target.closest('button')?.dataset.starter; if (!k) return;
  menu.hidePopover();
  if (k === 'svg') return $('file-svg').click();
  if (k === 'example') {
    if (app.doc.garment.pieces.length && !await confirmBox('Load the example dress?', 'It replaces the pieces on the table. You can undo this.', 'Load')) return;
    const ex = exampleDress(app.doc.mannequin.m); ex.id = newId();
    app.doc.garment = ex; app.sel.piece = app.sel.seam = null; app.commit(); view2d.fit(); render();
    return toast('Example dress loaded. Press Simulate to drape it.');
  }
  addPieces([STARTERS[k].make(app.doc.mannequin.m)]);
  if (!addPieces.told) { addPieces.told = true; toast('Starter pieces are drafted from the current body’s measurements.'); }
});

$('file-svg').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 6e6) throw new Error('That SVG is too large (over 6 MB).');
    const pieces = importSvg(await file.text());
    if (pieces.length > 40) throw new Error(`That file has ${pieces.length} shapes, which is more than Toile can take in one go.`);
    const big = pieces.reduce((a, b) => (a.w > b.w ? a : b)), u = app.doc.mannequin.units, f = u === 'in' ? 2.54 : 1;
    const real = await openModal(
      `<h3>Confirm the real size</h3>
       <p>Found ${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'}. The widest, “${esc(big.name)}”, measures <b>${fmt(big.w)}</b> across and ${fmt(big.h)} tall according to the file.</p>
       <label class="field"><span>Real width of “${esc(big.name)}”</span><span class="num"><input type="number" inputmode="decimal" step="any" min="0.5" required value="${(big.w / f).toFixed(1)}"><i>${u}</i></span></label>
       <p class="note">Change the number if the file’s scale is wrong. Every piece is scaled by the same amount.</p>
       <div class="row end"><button class="btn" data-cancel>Cancel</button><button class="btn primary">Add pieces</button></div>`,
      m => parseFloat(m.querySelector('input').value) * f);
    if (!real || !(real > 0)) return;
    scalePieces(pieces, real / big.w);
    for (const p of pieces) { delete p.w; delete p.h; }
    addPieces(pieces);
    toast(`Added ${pieces.length} ${pieces.length === 1 ? 'piece' : 'pieces'} from ${file.name}.`);
  } catch (err) { toast(err.message || 'That SVG could not be read.'); }
});

// ---------- top bar, panes ----------

$('fabric').innerHTML = Object.entries(FABRICS).map(([k, f]) => `<button data-fabric="${k}" title="${f.hint}">${f.label}</button>`).join('');
$('fabric').addEventListener('click', e => { const k = e.target.dataset.fabric; if (!k) return; app.doc.garment.fabric = k; view3d.setFabric(k); app.commit(); });
$('tools').addEventListener('click', e => { const t = e.target.dataset.tool; if (!t) return; app.tool = t; app.pendingEdge = null; app.sel.pt = app.sel.seg = null; if (t !== 'sew') app.sel.seam = null; render(); });
$('views').addEventListener('click', e => { if (e.target.dataset.view) view3d.setView(e.target.dataset.view); });
$('undo').addEventListener('click', undo); $('redo').addEventListener('click', redo);
$('simulate').addEventListener('click', () => {
  if (view3d.running) view3d.pause();
  else { app.preview = null; if (!view3d.play()) toast('Place at least one piece on the body first: select a piece, then tap a point on the body.'); }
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
for (const b of document.querySelectorAll('[data-full]')) b.addEventListener('click', () => { split.dataset.full = split.dataset.full === b.dataset.full ? '' : b.dataset.full; requestAnimationFrame(() => { view3d.resize(); view2d.render(); }); });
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
  else if (e.key === 'Escape') { app.pendingEdge = app.preview = null; render(); }
});
// Stop Safari from zooming the whole page with a pinch that starts outside the two views.
document.addEventListener('gesturestart', e => e.preventDefault());

{
  const barEl = document.querySelector('.bar');
  const setBar = () => document.body.style.setProperty('--bar-h', `${barEl.offsetHeight}px`);
  new ResizeObserver(setBar).observe(barEl); setBar();
}

// ---------- start ----------

initTelemetry();
addEventListener('error', e => { if (e.error) reportError(e.error, 'window'); });
addEventListener('unhandledrejection', e => reportError(e.reason, 'promise'));

const view2d = createView2D(app, $('table'));
const view3d = createView3D(app, { canvas: $('stage'), markers: $('markers') });
window.toile = { app, view2d, view3d, store };

if (!localStorage.getItem('toile.seeded')) {
  localStorage.setItem('toile.seeded', '1');
  if (!store.list('mannequin').length) {
    store.save('mannequin', { id: app.doc.mannequin.id, name: 'Mia', data: { ...MIA } });
    store.save('mannequin', { id: newId(), name: 'Standard 38', data: { ...STANDARD } });
  }
}
store.onChange(render);
onSyncError(err => { reportError(err, 'sync'); toast('Could not sync with your account. Your items are still saved on this device.'); });
store.init().catch(err => reportError(err, 'store'));

view3d.resize(); view3d.sync(); view2d.fit(); render();
