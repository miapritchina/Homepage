// The design sketchbook: pick a top and a skirt from prebuilt elements, see them as a flat sketch,
// and draft the pattern pieces for the current body. Nothing here guesses: every option is a fixed recipe.
import { PIECE_COLORS, SEAM_COLORS, edges, tidy, uid } from './pattern.js';

export const DESIGN_OPTIONS = [
  { key: 'top', label: 'Top', options: [['none', 'No top'], ['fitted', 'Fitted'], ['relaxed', 'Relaxed']] },
  { key: 'neck', label: 'Neckline', needs: 'top', options: [['round', 'Round'], ['scoop', 'Scoop'], ['v', 'V-neck'], ['square', 'Square'], ['boat', 'Boat'], ['sweetheart', 'Sweetheart']] },
  { key: 'sleeve', label: 'Sleeves', needs: 'top', options: [['none', 'Sleeveless'], ['cap', 'Cap'], ['short', 'Short'], ['elbow', 'Elbow'], ['long', 'Long'], ['puff', 'Puff'], ['head', 'Gathered head'], ['flutter', 'Flutter'], ['flare', 'Flared'], ['bishop', 'Bishop']] },
  { key: 'toplen', label: 'Top length', needs: 'top', options: [['crop', 'Cropped'], ['waist', 'To the waist'], ['hip', 'To the hip'], ['tunic', 'Tunic'], ['dress', 'Shift dress']] },
  { key: 'skirt', label: 'Skirt', options: [['none', 'No skirt'], ['straight', 'Straight'], ['aline', 'A-line'], ['flared', 'Flared'], ['gathered', 'Gathered'], ['yoke', 'Yoke and gathers']] },
  { key: 'skirtlen', label: 'Skirt length', needs: 'skirt', options: [['mini', 'Mini'], ['knee', 'Knee'], ['midi', 'Midi'], ['maxi', 'Maxi']] },
];
export const DEFAULT_DESIGN = { top: 'fitted', neck: 'round', sleeve: 'short', toplen: 'waist', skirt: 'aline', skirtlen: 'knee' };
export function validDesign(d) {
  const out = { ...DEFAULT_DESIGN };
  for (const g of DESIGN_OPTIONS) if (d && g.options.some(o => o[0] === d[g.key])) out[g.key] = d[g.key];
  return out;
}
export function designName(d) {
  const lab = (k, v) => DESIGN_OPTIONS.find(g => g.key === k).options.find(o => o[0] === v)[1];
  const what = { tunic: 'tunic', dress: 'shift dress' }[d.toplen] || 'top', sl = { head: 'gathered', bishop: 'bishop', flutter: 'flutter' }[d.sleeve] || lab('sleeve', d.sleeve).toLowerCase();
  const top = d.top === 'none' ? '' : `${lab('neck', d.neck).replace(/-neck$/, '')} neck ${d.sleeve === 'none' ? 'sleeveless' : sl + '-sleeve'} ${what}`;
  const skirt = d.skirt === 'none' ? '' : `${top ? lab('skirtlen', d.skirtlen).toLowerCase() : lab('skirtlen', d.skirtlen)} ${{ yoke: 'yoked', gathered: 'gathered' }[d.skirt] || lab('skirt', d.skirt).toLowerCase()} skirt`;
  return [top, skirt].filter(Boolean).join(' and ') || 'Nothing yet';
}

// ---------- the flat sketch ----------
// Front view, centre line x = 0, y runs down; the right half is drawn and mirrored.

const f = v => Math.round(v * 100) / 100;
const NECK = { round: [7, 6], scoop: [9.5, 15], v: [7.5, 17], square: [9, 12], boat: [14, 3.2], sweetheart: [10, 13] };
const SLEEVE = { cap: 6, short: 15, elbow: 32, long: 56, puff: 15, flare: 42, head: 15, flutter: 14, bishop: 54 };
const SKIRT_LEN = { mini: 26, knee: 40, midi: 56, maxi: 78 };
const WAIST = 42, S = [19, 4], U = [17.5, 21];

function topHalf(d) {
  const [w, dp] = NECK[d.neck], wx = d.top === 'relaxed' ? 17.5 : 14, hx = d.top === 'relaxed' ? 18.5 : 17;
  const neck = { round: `M0 ${dp}Q${w} ${dp} ${w} 0`, scoop: `M0 ${dp}C${f(w * 0.9)} ${dp} ${w} ${f(dp * 0.5)} ${w} 0`, v: `M0 ${dp}L${w} 0`, square: `M0 ${dp}L${f(w - 0.4)} ${dp}L${w} 0`, boat: `M0 ${dp}Q${f(w * 0.5)} ${dp} ${w} 0`, sweetheart: `M0 ${dp}Q${f(w * 0.45)} ${f(dp * 0.2)} ${f(w * 0.9)} ${f(dp * 0.68)}L${w} 0` }[d.neck];
  const long = { tunic: [hx + 1.5, 70], dress: [hx + 4, 84] }[d.toplen];
  const side = d.toplen === 'crop' ? `C${U[0]} 26 ${f(wx + 1.5)} 30 ${f(wx + 1)} 34` : `C${U[0]} 28 ${wx} 34 ${wx} ${WAIST}` + (d.toplen === 'hip' || long ? `C${wx} 48 ${hx} 52 ${hx} 58` : '') + (long ? `L${long[0]} ${long[1]}` : '');
  const end = d.toplen === 'crop' ? [wx + 1, 34] : long || (d.toplen === 'hip' ? [hx, 58] : [wx, WAIST]);
  const outline = `${neck}L${S[0]} ${S[1]}Q15.5 13 ${U[0]} ${U[1]}${side}Q${f(end[0] / 2)} ${f(end[1] + 1.2)} 0 ${f(end[1] + 1.2)}`;
  const back = `M0 2.5Q${f(w * 0.6)} 2.5 ${w} 0`;
  return { outline, back, neckTop: neck.match(/^M0 ([\d.]+)/)[1] };
}
function sleeveHalf(d) {
  const kind = d.sleeve; if (kind === 'none') return null;
  const a = 20 * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a), px = -dy, py = dx, L = SLEEVE[kind];
  const O = [S[0] + dx * L, S[1] + dy * L];
  if (kind === 'cap') return { shape: `M${S[0]} ${S[1]}C25.5 5 26 15 ${U[0]} ${U[1]}Z`, lines: [] };
  if (kind === 'puff') {
    const w = 11.5, I = [O[0] + px * w, O[1] + py * w];
    return { shape: `M${S[0]} ${S[1]}C29 0 33 12 ${f(O[0] + 1)} ${f(O[1])}L${f(I[0])} ${f(I[1])}C${f(I[0] - 1)} ${f(I[1] - 4)} ${U[0] + 1} 24 ${U[0]} ${U[1]}Z`,
      lines: [`M${f(O[0] + 0.4)} ${f(O[1] - 2.2)}L${f(I[0] + 0.3)} ${f(I[1] - 2.4)}`, 'M21 5.5l1.6 3.2M23.2 5l1.4 3.4', `M${f(O[0] - 3)} ${f(O[1] - 2.6)}l-.6-3M${f(O[0] - 6.5)} ${f(O[1] - 1.5)}l-.4-3`] };
  }
  if (kind === 'head') {
    const w = 12.5, I = [O[0] + px * w, O[1] + py * w];
    return { shape: `M${S[0]} ${S[1]}C27 -1 28 8 ${f(O[0])} ${f(O[1])}L${f(I[0])} ${f(I[1])}L${U[0]} ${U[1]}Z`, lines: ['M20.8 4.6l1.8 3.4M22.8 3.6l1.8 3.6M24.8 3.4l1.4 3.6'] };
  }
  if (kind === 'bishop') {
    const I = [O[0] + px * 7, O[1] + py * 7], B = [O[0] + 4.5, O[1] - 5], A = [I[0] - 3.5, I[1] - 6];
    return { shape: `M${S[0]} ${S[1]}C${f(S[0] + dx * L * 0.5 + 1)} ${f(S[1] + dy * L * 0.5)} ${f(B[0] + 1)} ${f(B[1] - 10)} ${f(B[0])} ${f(B[1])}Q${f(B[0])} ${f(B[1] + 3)} ${f(O[0])} ${f(O[1] - 2.8)}L${f(O[0] + dx * 2.8)} ${f(O[1])}L${f(I[0] + dx * 2.8)} ${f(I[1] + dy * 2.8 - 2.8)}L${f(I[0])} ${f(I[1] - 2.8)}Q${f(A[0])} ${f(A[1] + 3)} ${f(A[0])} ${f(A[1])}C${f(A[0])} ${f(A[1] - 12)} ${U[0] + 1.5} 32 ${U[0]} ${U[1]}Z`,
      lines: [`M${f(O[0])} ${f(O[1] - 2.8)}L${f(I[0])} ${f(I[1] - 2.8)}`, `M${f(O[0] - 2)} ${f(O[1] - 3.6)}l.4-3.4M${f(O[0] - 4.2)} ${f(O[1] - 2.9)}l.2-3.4`] };
  }
  const w = kind === 'flare' ? 22 : kind === 'flutter' ? 20 : kind === 'short' ? 13 : kind === 'elbow' ? 10.5 : 8;
  const I = [O[0] + px * w, O[1] + py * w];
  if (kind === 'flutter') {
    const E = [O[0] + 4, O[1] - 1], M = [(E[0] + I[0]) / 2, (E[1] + I[1]) / 2];
    return { shape: `M${S[0]} ${S[1]}Q${f(E[0] - 1)} ${f(E[1] - 7)} ${f(E[0])} ${f(E[1])}Q${f(M[0] + 3)} ${f(M[1] + 4)} ${f(M[0])} ${f(M[1])}Q${f(M[0] - 3)} ${f(M[1] - 2)} ${f(I[0])} ${f(I[1])}L${U[0]} ${U[1]}Z`, lines: [`M${f(M[0])} ${f(M[1])}l-2.5-9`] };
  }
  if (kind === 'flare') {
    const E = [O[0] + 5, O[1] + 1];
    return { shape: `M${S[0]} ${S[1]}C${f(S[0] + dx * L * 0.6)} ${f(S[1] + dy * L * 0.6)} ${f(E[0] - 1)} ${f(E[1] - 12)} ${f(E[0])} ${f(E[1])}Q${f((E[0] + I[0]) / 2 + 1)} ${f((E[1] + I[1]) / 2 + 3.5)} ${f(I[0])} ${f(I[1])}C${f(I[0] + 3)} ${f(I[1] - 12)} ${U[0] + 2} 30 ${U[0]} ${U[1]}Z`,
      lines: [`M${f((E[0] + I[0]) / 2 + 1)} ${f((E[1] + I[1]) / 2 + 1.5)}l-1.5-13`] };
  }
  return { shape: `M${S[0]} ${S[1]}L${f(O[0])} ${f(O[1])}L${f(I[0])} ${f(I[1])}L${U[0]} ${U[1]}Z`, lines: kind === 'long' ? [`M${f(O[0] - dx * 3)} ${f(O[1] - dy * 3)}L${f(I[0] - dx * 3)} ${f(I[1] - dy * 3)}`] : [] };
}
function skirtHalf(d) {
  const len = SKIRT_LEN[d.skirtlen], y1 = WAIST + len, ww = 14, k = d.skirt, lines = [];
  let side, hx, hem;
  if (k === 'straight') { hx = 16.5; side = `C17.5 ${WAIST + 7} 17.5 ${WAIST + 16} ${hx} ${y1}`; }
  else if (k === 'aline') { hx = 17 + len * 0.2; side = `C17 ${WAIST + 6} ${f(17.5 + len * 0.05)} ${WAIST + 16} ${f(hx)} ${y1}`; }
  else if (k === 'flared') {
    hx = ww + len * 0.52; side = `Q${f(ww + len * 0.2)} ${f(WAIST + len * 0.45)} ${f(hx)} ${f(y1 - 2)}`;
    const n = 3, sw = hx / n; hem = ''; for (let i = 0; i < n; i++) hem += `Q${f(hx - sw * (i + 0.5))} ${f(y1 + (i % 2 ? -1.5 : 3.5))} ${f(hx - sw * (i + 1))} ${f(y1 + (i === n - 1 ? 1.5 : 0))}`;
    lines.push(`M${f(ww * 0.55)} ${WAIST + 2}Q${f(hx * 0.5)} ${f(WAIST + len * 0.5)} ${f(hx * 0.66)} ${f(y1 - 1)}`, `M${f(ww * 0.15)} ${WAIST + 2}Q${f(hx * 0.2)} ${f(WAIST + len * 0.5)} ${f(hx * 0.33)} ${f(y1 - 1)}`);
  }
  else {
    const yoke = k === 'yoke', y0 = yoke ? WAIST + 9 : WAIST, x0 = yoke ? 16.6 : ww;
    hx = 19 + len * 0.26; hem = `Q${f(hx * 0.8)} ${f(y1 + 2.6)} ${f(hx * 0.6)} ${f(y1 + 0.6)}Q${f(hx * 0.4)} ${f(y1 - 0.6)} ${f(hx * 0.25)} ${f(y1 + 1.4)}Q${f(hx * 0.1)} ${f(y1 + 2.2)} 0 ${f(y1 + 1.2)}`;
    side = (yoke ? `Q17 ${WAIST + 5} ${x0} ${y0}` : '') + `C${f(x0 + 4)} ${f(y0 + 3)} ${f(hx - 1)} ${f(y0 + (y1 - y0) * 0.5)} ${f(hx)} ${f(y1)}`;
    if (yoke) lines.push(`M0 ${f(y0 + 1)}Q${f(x0 / 2)} ${f(y0 + 1)} ${x0} ${y0}`);
    for (let i = 0; i < 5; i++) { const x = x0 * (0.12 + i * 0.19), yy = y0 + (yoke ? 1 - i * 0.2 : 0); lines.push(`M${f(x)} ${f(yy + 0.4)}Q${f(x * 1.08)} ${f(yy + 4)} ${f(x * 1.18)} ${f(yy + (i % 2 ? 9 : 6))}`); }
    lines.push(`M${f(hx * 0.6)} ${f(y1 + 0.6)}Q${f(x0 * 0.9)} ${f(y1 - len * 0.3)} ${f(x0 * 0.85)} ${f(y0 + 10)}`, `M${f(hx * 0.25)} ${f(y1 + 1.4)}Q${f(x0 * 0.3)} ${f(y1 - len * 0.3)} ${f(x0 * 0.3)} ${f(y0 + 12)}`);
  }
  hem = hem || `Q${f(hx / 2)} ${f(y1 + 1.6)} 0 ${f(y1 + 1.6)}`;
  return { outline: `M0 ${WAIST}L${ww} ${WAIST}${side}${hem}`, lines };
}
const both = inner => `<g>${inner}</g><g transform="scale(-1 1)">${inner}</g>`;

/** The flat as SVG markup. `figure` adds a faint fashion figure behind it. */
export function sketch(d, { figure = false } = {}) {
  let h = '';
  if (figure) h += '<g class="sk-fig"><ellipse cx="0" cy="-17" rx="6" ry="7.6"/>' + both('<path d="M3 -9.800C3 -4 4 -1.500 19 4C24 6 25 12 26 24L30.500 50L33.500 66M21 22L20.500 30C19 36 14.500 38 14.500 43C14.500 50 18.500 54 18 62L13.500 96L11.500 124M0.800 62L3.500 96L5.500 124"/>') + '</g>';
  if (d.skirt !== 'none') { const s = skirtHalf(d); h += both(`<path class="sk-fill" d="${s.outline}L0 ${WAIST}Z"/><path class="sk-line" d="${s.outline}"/>${s.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`); }
  if (d.top !== 'none') {
    const sl = sleeveHalf(d), t = topHalf(d);
    if (sl) h += both(`<path class="sk-fill sk-line" d="${sl.shape}"/>${sl.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`);
    h += both(`<path class="sk-back" d="${t.back}L${S[0]} ${S[1]}L0 6Z"/><path class="sk-thin" d="${t.back}"/><path class="sk-fill" d="${t.outline}L0 ${t.neckTop}Z"/><path class="sk-line" d="${t.outline}"/>`);
  }
  return h;
}
/** A small picture of one option: the part of the flat that the option changes. */
export function thumb(d, key, value) {
  const t = { ...d, [key]: value };
  let box = '-34 -8 68 76';
  if (key === 'neck') { t.sleeve = 'none'; t.skirt = 'none'; t.toplen = 'waist'; box = '-21 -5 42 30'; }
  else if (key === 'sleeve') { t.skirt = 'none'; t.neck = 'round'; t.toplen = 'waist'; box = '2 -6 44 66'; }
  else if (key === 'top' || key === 'toplen') { t.skirt = 'none'; if (t.top === 'none' && key === 'toplen') t.top = 'fitted'; box = key === 'toplen' ? '-46 -6 92 96' : '-36 -6 72 68'; }
  else { t.top = 'none'; if (key === 'skirt') t.skirtlen = 'knee'; else if (t.skirt === 'none') t.skirt = 'aline'; box = key === 'skirt' ? '-40 38 80 50' : '-58 38 116 88'; }
  const empty = (key === 'top' || key === 'skirt') && value === 'none';
  return `<svg viewBox="${box}" aria-hidden="true">${empty ? `<path class="sk-thin" d="M-9 ${key === 'top' ? 19 : 54}l18 18m0-18-18 18"/>` : sketch(t)}</svg>`;
}

// ---------- drafting the pattern ----------

const r2 = v => Math.round(v * 100) / 100;
/** pts: [{k, x, y, ...}] -> a piece, plus ids by key */
function piece(name, color, pts, extra = {}) {
  const ids = {}, out = pts.map((p, i) => { const { k, ...q } = p; if (k) ids[k] = i + 1; q.x = r2(q.x); q.y = r2(q.y); if (q.c) q.c = q.c.map(r2); return { id: i + 1, ...q }; });
  return { piece: { id: uid('p'), name, color, pos: { x: 0, y: 0 }, placement: null, pts: out, nextPt: out.length + 1, ...extra }, ids };
}
const place = snap => ({ snap, du: 0, dv: 0, rot: 0, offset: 3 });

function draftBodice(d, m, back) {
  const relaxed = d.top === 'relaxed', ease = relaxed ? 12 : 6;
  const q = (m.bust + ease) / 4, wq = relaxed ? q : (m.waist + 6) / 4, hq = Math.max((m.hip + ease) / 4, relaxed ? q : 0);
  const sw = m.shoulderWidth / 2, sl = m.shoulderSlope + 0.5, ah = m.shoulderToBust * 0.95 + (relaxed ? 3.5 : 2);
  const len = m.shoulderToBust + m.bustToWaist + (back ? 0 : 1.5), scoop = back ? 1.5 : 3;
  const base = m.neck / 6, wide = { round: 1, scoop: 4, v: 1.5, square: 3, boat: 8, sweetheart: 4 }[d.neck];
  const nw = Math.min(base + wide, sw - 3);
  const nd = back ? (d.neck === 'boat' ? 2 : 2.5) : { round: base + 2.5, scoop: base + 9, v: base + 11, square: base + 6.5, boat: 3, sweetheart: base + 8.5 }[d.neck];
  const kind = back ? 'round' : d.neck, N = { en: 'neckline' };
  const neck = kind === 'v' ? [{ x: -nw, y: 0, ...N }, { x: 0, y: nd, ...N }]
    : kind === 'square' ? [{ x: -nw, y: 0, ...N }, { x: -nw + 0.6, y: nd, ...N }, { x: nw - 0.6, y: nd, ...N }]
    : kind === 'sweetheart' ? [{ x: -nw, y: 0, ...N }, { x: -nw * 0.9, y: nd * 0.68, smooth: true, c: [-nw * 0.45, nd * 0.2] }, { x: 0, y: nd, c: [nw * 0.45, nd * 0.2], ...N }, { x: nw * 0.9, y: nd * 0.68, smooth: true }]
    : kind === 'scoop' ? [{ x: -nw, y: 0, c: [-nw, nd * 1.33, nw, nd * 1.33], ...N }]
    : [{ x: -nw, y: 0, c: [0, nd * 2], ...N }];
  // the side seam: underarm, then down to wherever the top ends
  const t = 8 / (len - ah), crop = { x: q + (wq - q) * (1 - t), y: len - 8 };
  const down = d.toplen === 'crop' ? [crop] : d.toplen === 'hip' ? [{ x: wq, y: len, smooth: true }, { x: hq, y: len + m.waistToHip }]
    : d.toplen === 'tunic' ? [{ x: wq, y: len, smooth: true }, { x: hq, y: len + m.waistToHip, smooth: true }, { x: hq + 1.5, y: len + m.waistToHip + 14 }]
    : d.toplen === 'dress' ? [{ x: wq, y: len, smooth: true }, { x: hq, y: len + m.waistToHip, smooth: true }, { x: hq + 3, y: len + m.waistToKnee - 2 }] : [{ x: wq, y: len }];
  const end = down[down.length - 1], mids = down.slice(0, -1);
  const pts = [
    ...neck,
    { k: 'shR', x: nw, y: 0, en: 'shoulder' },
    { k: 'armR', x: sw, y: sl, c: [sw - scoop, ah - 1], en: 'armhole' },
    { k: 'sideR', x: q, y: ah, en: 'side seam' },
    ...mids.map(p => ({ ...p })),
    { k: 'hem', x: end.x, y: end.y, en: 'hem' },
    { k: 'sideL', x: -end.x, y: end.y, en: 'side seam' },
    ...mids.map(p => ({ ...p, x: -p.x })).reverse(),
    { k: 'armL', x: -q, y: ah, c: [-(sw - scoop), ah - 1], en: 'armhole' },
    { k: 'shL', x: -sw, y: sl, en: 'shoulder' },
  ];
  return piece(back ? 'Back' : 'Front', PIECE_COLORS[back ? 1 : 0], pts, { fold: { ax: 0, side: -1 }, placement: place(back ? 'torso-back' : 'torso-front') });
}

function draftSleeve(d, m, armhole, left) {
  const arm = m.upperArm || 0.3 * m.bust, k = d.sleeve, puff = k === 'puff', head = k === 'head', bishop = k === 'bishop';
  const hw0 = (arm + 6) / 2, wr = (0.17 * m.bust + 13) / 2, full = m.armLength * 0.86;
  const ch = Math.sqrt(Math.max(36, (0.95 * armhole) ** 2 - hw0 * hw0)) + (puff ? 3 : head ? 4.5 : 0);
  const below = { cap: 1.5, short: 9, elbow: full * 0.6, long: full, puff: 9, flare: full * 0.75, head: 9, flutter: 8, bishop: full - 2 }[k];
  const hw = hw0 * (puff ? 1.45 : 1), natural = hw0 + (wr - hw0) * (below / full);
  const hem = puff ? hw : k === 'flare' ? hw0 * 1.5 : k === 'flutter' ? hw0 * 1.7 : bishop ? hw0 * 1.3 : natural, cx = head ? 0.9 : 0.62, len = ch + below, s = left ? 1 : -1;
  const pts = [
    { x: 0, y: 0, c: [s * hw * cx, ch * 0.08], en: 'cap' },
    { x: s * hw, y: ch, en: 'underarm' },
    { x: s * hem, y: len, en: 'cuff', ...(puff || bishop ? { g: Math.max(0.3, r2((natural + 1.5) / hem)) } : {}) },
    { x: -s * hem, y: len, en: 'underarm' },
    { x: -s * hw, y: ch, c: [-s * hw * cx, ch * 0.08], en: 'cap' },
  ];
  return piece(left ? 'Left sleeve' : 'Right sleeve', PIECE_COLORS[2], pts, { placement: place(left ? 'arm-left' : 'arm-right') }).piece;
}

/** point and control of the first part of a quadratic curve, cut where it reaches height y */
function cutQuad(p0, c, p1, y) {
  let lo = 0, hi = 1; const at = t => (1 - t) ** 2 * p0[1] + 2 * t * (1 - t) * c[1] + t * t * p1[1];
  for (let i = 0; i < 30; i++) { const t = (lo + hi) / 2; if (at(t) < y) lo = t; else hi = t; }
  const t = lo, L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], a = L(p0, c), b = L(c, p1);
  return { c: a, p: L(a, b) };
}
function draftSkirt(d, m, back) {
  const ww = (m.waist + 2) / 4, hw = (m.hip + 6) / 4, hd = m.waistToHip, knee = m.waistToKnee;
  const len = { mini: Math.max(hd + 10, knee * 0.6), knee: knee - 2, midi: m.waistToCalf || knee + 13, maxi: m.waistToFloor - 5 }[d.skirtlen];
  let pts; const col = PIECE_COLORS[back ? 6 : 3], snap = back ? 'hips-back' : 'hips-front';
  if (d.skirt === 'gathered') {
    // slightly gathered: a rectangle a quarter hip + 15 cm wide for each quarter, the waist 1.5 cm higher at the side
    const W = m.hip / 4 + 15;
    pts = [{ k: 'waist', x: -W, y: -1.5, c: [0, 1.5], hd: 1, g: r2(ww / W), en: 'waist' }, { k: 'sideR', x: W, y: -1.5, en: 'side seam' }, { k: 'hem', x: W, y: len, en: 'hem' }, { k: 'sideL', x: -W, y: len, en: 'side seam' }];
  } else if (d.skirt === 'yoke') {
    // a yoke fitted over the hip, and a straight panel with extra ease gathered onto it
    const dep = r2(hd * 0.5), q = cutQuad([ww, 0], [hw, hd * 0.45], [hw, hd], dep), yx = q.p[0], W = r2(yx * 1.7);
    const yoke = piece(back ? 'Back yoke' : 'Front yoke', col, [{ k: 'waist', x: -ww, y: 0, c: [0, 1.4], hd: 1, en: 'waist' }, { k: 'sideR', x: ww, y: 0, c: q.c, en: 'side seam' }, { k: 'low', x: yx, y: dep, c: [0, dep + 1.4], en: 'yoke seam' }, { k: 'sideL', x: -yx, y: dep, c: [-q.c[0], q.c[1]], en: 'side seam' }], { fold: { ax: 0, side: -1 }, placement: place(snap) });
    const low = piece(back ? 'Skirt back' : 'Skirt front', PIECE_COLORS[back ? 5 : 4], [{ k: 'top', x: -W, y: 0, en: 'yoke seam' }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W + 2, y: len - dep, en: 'hem' }, { k: 'sideL', x: -W - 2, y: len - dep, en: 'side seam' }], { fold: { ax: 0, side: -1 }, placement: { ...place(snap), dv: dep } });
    return { ...yoke, low };
  } else if (d.skirt === 'flared') {
    // quarter-circle skirt: front and back are each an eighth of a ring whose inner edges together make the waist
    const al = Math.PI / 8, r = (m.waist + 2) / (4 * al), R = r + len, sn = Math.sin(al), cs = Math.cos(al), kk = 4 / 3 * Math.tan(al / 2);
    const at = (rad, sign) => [sign * rad * sn, rad * cs - r];
    const arc = (rad, from) => { const a = at(rad, from), b = at(rad, -from); return [a[0] - from * rad * kk * cs, a[1] + rad * kk * sn, b[0] + from * rad * kk * cs, b[1] + rad * kk * sn]; };
    const wl = at(r, -1), wr = at(r, 1), hr = at(R, 1), hl = at(R, -1);
    pts = [{ k: 'waist', x: wl[0], y: wl[1], c: arc(r, -1), hd: 1, en: 'waist' }, { k: 'sideR', x: wr[0], y: wr[1], en: 'side seam' }, { k: 'hem', x: hr[0], y: hr[1], c: arc(R, 1), en: 'hem' }, { k: 'sideL', x: hl[0], y: hl[1], en: 'side seam' }];
  } else {
    const hem = d.skirt === 'straight' ? hw - 1 : hw + (len - hd) * 0.22;
    pts = [{ k: 'waist', x: -ww, y: 0, c: [0, 1.4], hd: 1, en: 'waist' }, { k: 'sideR', x: ww, y: 0, c: [hw, hd * 0.45], en: 'side seam' }, { x: hw, y: hd, smooth: true }, { k: 'hem', x: hem, y: len, en: 'hem' },
      { k: 'sideL', x: -hem, y: len, en: 'side seam' }, { x: -hw, y: hd, smooth: true, c: [-hw, hd * 0.45] }];
  }
  return piece(back ? 'Skirt back' : 'Skirt front', col, pts, { fold: { ax: 0, side: -1 }, placement: place(snap) });
}

/** The pattern for a design, drafted for body measurements m: pieces placed on the body and sewn. */
export function draftDesign(d, m) {
  const pieces = [], seams = [];
  const seam = (a, ea, b, eb, ok) => seams.push({ id: uid('s'), a: { p: a.id, e: ea }, b: { p: b.id, e: eb }, rev: null, color: SEAM_COLORS[seams.length % SEAM_COLORS.length], ...(ok ? { ok: true } : {}) });
  if (d.top !== 'none') {
    const F = draftBodice(d, m, false), B = draftBodice(d, m, true);
    pieces.push(F.piece, B.piece);
    seam(F.piece, F.ids.shR, B.piece, B.ids.shL); seam(F.piece, F.ids.shL, B.piece, B.ids.shR);
    seam(F.piece, F.ids.sideR, B.piece, B.ids.sideL); seam(F.piece, F.ids.sideL, B.piece, B.ids.sideR);
    if (d.sleeve !== 'none') {
      const al = p => edges(p).find(e => e.name === 'armhole').length, ah = (al(F.piece) + al(B.piece)) / 2;
      const L = draftSleeve(d, m, ah, true), R = draftSleeve(d, m, ah, false), puff = d.sleeve === 'puff' || d.sleeve === 'head';
      L.twin = { id: R.id, ax: 0 }; R.twin = { id: L.id, ax: 0 };
      pieces.push(L, R);
      seam(L, 2, L, 4); seam(R, 2, R, 4);
      seam(L, 5, F.piece, F.ids.armR, puff); seam(L, 1, B.piece, B.ids.armL, puff);
      seam(R, 5, F.piece, F.ids.armL, puff); seam(R, 1, B.piece, B.ids.armR, puff);
    }
  }
  if (d.skirt !== 'none') {
    const F = draftSkirt(d, m, false), B = draftSkirt(d, m, true);
    pieces.push(F.piece, B.piece);
    seam(F.piece, F.ids.sideR, B.piece, B.ids.sideL); seam(F.piece, F.ids.sideL, B.piece, B.ids.sideR);
    if (F.low) {
      pieces.push(F.low.piece, B.low.piece);
      seam(F.piece, F.ids.low, F.low.piece, F.low.ids.top); seam(B.piece, B.ids.low, B.low.piece, B.low.ids.top);
      seam(F.low.piece, F.low.ids.sideR, B.low.piece, B.low.ids.sideL); seam(F.low.piece, F.low.ids.sideL, B.low.piece, B.low.ids.sideR);
    }
  }
  tidy(pieces);
  const name = designName(d);
  return { id: uid('g'), name: name[0].toUpperCase() + name.slice(1), fabric: 'medium', pieces, seams };
}
