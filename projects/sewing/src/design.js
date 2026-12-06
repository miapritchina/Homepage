// The design sketchbook: pick a top and a skirt from prebuilt elements, see them as a flat sketch,
// and draft the pattern pieces for the current body. Nothing here guesses: every option is a fixed recipe.
import { PIECE_COLORS, SEAM_COLORS, bounds, dartSeams, edges, tidy, uid } from './pattern.js';
import { bodice, corset, measures, ring, skirt as skirtBlock, sleeve as sleeveBlock } from './blocks.js';

/** A corset is a close-fitting panelled bodice; with the strapless neckline it has no shoulders at all. */
const strapless = d => d.top === 'corset' && d.neck === 'strapless';
const isPrincess = d => (d.top === 'corset' ? !strapless(d) : d.top === 'fitted' && d.shape === 'princess') && (d.sleeve === 'none' || d.cut === 'setin' || !d.cut);
const hasTop = d => d.top !== 'none' && !strapless(d);
const CUFFED = ['short', 'elbow', 'long', 'puff', 'head', 'bishop'];
export const DESIGN_OPTIONS = [
  { key: 'top', label: 'Top', options: [['none', 'No top'], ['fitted', 'Fitted'], ['relaxed', 'Relaxed'], ['corset', 'Corset']] },
  { key: 'shape', label: 'Shaping', show: d => d.top === 'fitted', options: [['darts', 'Bust and waist darts'], ['bust', 'Bust dart only'], ['princess', 'Princess seams']] },
  { key: 'collar', label: 'Collar', show: hasTop, options: [['none', 'No collar'], ['stand', 'Stand'], ['mandarin', 'Mandarin'], ['funnel', 'Funnel']] },
  { key: 'neck', label: 'Neckline', show: d => d.top !== 'none' && (strapless(d) || d.collar === 'none'), options: [['strapless', 'Strapless', d => d.top === 'corset'], ['round', 'Round'], ['scoop', 'Scoop'], ['v', 'V-neck'], ['square', 'Square'], ['boat', 'Boat'], ['sweetheart', 'Sweetheart']] },
  { key: 'strap', label: 'Straps', show: d => strapless(d), options: [['none', 'No straps'], ['spaghetti', 'Spaghetti'], ['wide', 'Wide']] },
  { key: 'sleeve', label: 'Sleeves', show: hasTop, options: [['none', 'Sleeveless'], ['cap', 'Cap'], ['short', 'Short'], ['elbow', 'Elbow'], ['long', 'Long'], ['puff', 'Puff'], ['head', 'Gathered head'], ['flutter', 'Flutter'], ['flare', 'Flared'], ['bishop', 'Bishop']] },
  { key: 'cut', label: 'Sleeve cut', show: d => hasTop(d) && d.top !== 'corset' && d.sleeve !== 'none', options: [['setin', 'Set-in'], ['raglan', 'Raglan'], ['kimono', 'Kimono']] },
  { key: 'cuff', label: 'Cuffs', show: d => hasTop(d) && CUFFED.includes(d.sleeve) && d.cut !== 'kimono', options: [['none', 'No cuff'], ['band', 'Band cuff']] },
  { key: 'toplen', label: 'Top length', show: hasTop, options: [['crop', 'Cropped'], ['waist', 'To the waist'], ['hip', 'To the hip'], ['tunic', 'Tunic'], ['dress', 'Shift dress']] },
  { key: 'skirt', label: 'Skirt', options: [['none', 'No skirt'], ['straight', 'Straight'], ['aline', 'A-line'], ['flared', 'Flared'], ['gathered', 'Gathered'], ['yoke', 'Yoke and gathers'], ['godet', 'Godets'], ['wrap', 'Wrap']] },
  { key: 'skirtlen', label: 'Skirt length', needs: 'skirt', options: [['mini', 'Mini'], ['knee', 'Knee'], ['midi', 'Midi'], ['maxi', 'Maxi']] },
];
export const DEFAULT_DESIGN = { top: 'fitted', shape: 'darts', collar: 'none', neck: 'round', strap: 'none', sleeve: 'short', cut: 'setin', cuff: 'none', toplen: 'waist', skirt: 'aline', skirtlen: 'knee' };
/** Whether a group of options applies to a design. */
export const shown = (g, d) => (g.show ? g.show(d) : !g.needs || d[g.needs] !== 'none');
export function validDesign(d) {
  const out = { ...DEFAULT_DESIGN };
  for (const g of DESIGN_OPTIONS) if (d && g.options.some(o => o[0] === d[g.key])) out[g.key] = d[g.key];
  // a corset is always in panels with set-in sleeves; only a corset can be strapless
  if (out.top === 'corset') out.cut = 'setin';
  else if (out.neck === 'strapless') out.neck = 'round';
  return out;
}
export function designName(d) {
  const lab = (k, v) => DESIGN_OPTIONS.find(g => g.key === k).options.find(o => o[0] === v)[1];
  const what = { tunic: 'tunic', dress: 'shift dress' }[d.toplen] || (d.top === 'corset' ? 'corset' : 'top'), sl = { head: 'gathered', bishop: 'bishop', flutter: 'flutter' }[d.sleeve] || lab('sleeve', d.sleeve).toLowerCase();
  const neck = d.collar !== 'none' ? `${lab('collar', d.collar).toLowerCase()}-collar` : `${lab('neck', d.neck).replace(/-neck$/, '')} neck`;
  const top = d.top === 'none' ? '' : strapless(d) ? (d.strap === 'spaghetti' ? 'Corset with spaghetti straps' : d.strap === 'wide' ? 'Corset with wide straps' : 'Strapless corset') : `${isPrincess(d) && d.top !== 'corset' ? 'princess-seam ' : ''}${neck} ${d.sleeve === 'none' ? 'sleeveless' : sl + '-sleeve'} ${what}${d.cuff === 'band' && CUFFED.includes(d.sleeve) && d.cut !== 'kimono' ? ' with cuffs' : ''}`.replace(/(\S+-sleeve)/, d.sleeve !== 'none' && d.cut !== 'setin' ? `${d.cut} $1` : '$1');
  const skirt = d.skirt === 'none' ? '' : `${top ? lab('skirtlen', d.skirtlen).toLowerCase() : lab('skirtlen', d.skirtlen)} ${{ yoke: 'yoked', gathered: 'gathered', godet: 'godet', wrap: 'wrap' }[d.skirt] || lab('skirt', d.skirt).toLowerCase()} skirt`;
  return [top, skirt].filter(Boolean).join(' and ').replace(/^(princess-seam) (\w)/, (_, a, c) => `${a} ${c.toLowerCase()}`) || 'Nothing yet';
}

// ---------- the flat sketch ----------
// Front view, centre line x = 0, y runs down; the right half is drawn and mirrored.

const f = v => Math.round(v * 100) / 100;
const NECK = { round: [7, 6], scoop: [9.5, 15], v: [7.5, 17], square: [9, 12], boat: [14, 3.2], sweetheart: [10, 13] };
const SLEEVE = { cap: 6, short: 15, elbow: 32, long: 56, puff: 15, flare: 42, head: 15, flutter: 14, bishop: 54 };
const SKIRT_LEN = { mini: 26, knee: 40, midi: 56, maxi: 78 };
const WAIST = 42, S = [19, 4], U = [17.5, 21];

function topHalf(d0) {
  const d = d0.collar && d0.collar !== 'none' ? { ...d0, neck: 'round' } : d0, [w, dp] = NECK[d.neck], wx = d.top === 'relaxed' ? 17.5 : 14, hx = d.top === 'relaxed' ? 18.5 : 17;
  const neck = { round: `M0 ${dp}Q${w} ${dp} ${w} 0`, scoop: `M0 ${dp}C${f(w * 0.9)} ${dp} ${w} ${f(dp * 0.5)} ${w} 0`, v: `M0 ${dp}L${w} 0`, square: `M0 ${dp}L${f(w - 0.4)} ${dp}L${w} 0`, boat: `M0 ${dp}Q${f(w * 0.5)} ${dp} ${w} 0`, sweetheart: `M0 ${dp}Q${f(w * 0.45)} ${f(dp * 0.2)} ${f(w * 0.9)} ${f(dp * 0.68)}L${w} 0` }[d.neck];
  const long = { tunic: [hx + 1.5, 70], dress: [hx + 4, 84] }[d.toplen];
  const side = d.toplen === 'crop' ? `C${U[0]} 26 ${f(wx + 1.5)} 30 ${f(wx + 1)} 34` : `C${U[0]} 28 ${wx} 34 ${wx} ${WAIST}` + (d.toplen === 'hip' || long ? `C${wx} 48 ${hx} 52 ${hx} 58` : '') + (long ? `L${long[0]} ${long[1]}` : '');
  const end = d.toplen === 'crop' ? [wx + 1, 34] : long || (d.toplen === 'hip' ? [hx, 58] : [wx, WAIST]);
  const outline = `${neck}L${S[0]} ${S[1]}Q15.5 13 ${U[0]} ${U[1]}${side}Q${f(end[0] / 2)} ${f(end[1] + 1.2)} 0 ${f(end[1] + 1.2)}`;
  const back = `M0 2.5Q${f(w * 0.6)} 2.5 ${w} 0`;
  const lines = isPrincess(d) ? [`M${f((w + S[0]) / 2)} ${f(S[1] / 2)}C${f((w + S[0]) / 2 - 2)} 12 9.5 15 9 21C8.6 28 ${f(wx * 0.52)} 34 ${f(wx * 0.52)} ${Math.min(WAIST, end[1])}` + (end[1] > WAIST ? `L${f(end[0] * 0.5)} ${f(end[1] + 0.6)}` : '')] : [];
  return { outline, back, lines, neckTop: neck.match(/^M0 ([\d.]+)/)[1] };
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
  const cuffLine = d.cuff === 'band' && CUFFED.includes(kind) && kind !== 'long' && kind !== 'puff' && kind !== 'bishop';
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
  return { shape: `M${S[0]} ${S[1]}L${f(O[0])} ${f(O[1])}L${f(I[0])} ${f(I[1])}L${U[0]} ${U[1]}Z`, lines: cuffLine ? [`M${f(O[0] - dx * 2.2)} ${f(O[1] - dy * 2.2)}L${f(I[0] - dx * 2.2)} ${f(I[1] - dy * 2.2)}`] : kind === 'long' ? [`M${f(O[0] - dx * 3)} ${f(O[1] - dy * 3)}L${f(I[0] - dx * 3)} ${f(I[1] - dy * 3)}`] : [] };
}
function skirtHalf(d) {
  const len = SKIRT_LEN[d.skirtlen], y1 = WAIST + len, ww = 14, k = d.skirt, lines = [];
  let side, hx, hem;
  if (k === 'godet') {
    hx = 16.5 + len * 0.12; const g0 = y1 - Math.min(18, len * 0.42);
    side = `C17.5 ${WAIST + 7} 17.5 ${WAIST + 16} 16.5 ${f(g0)}L${f(hx)} ${y1}`;
    hem = `L${f(hx - 3)} ${f(y1 + 1.2)}L${f(hx - 6)} ${y1}L11 ${f(y1 + 1.4)}L8.2 ${f(y1 + 1.4)}L5.2 ${y1}L0 ${f(y1 + 0.8)}`;
    lines.push(`M${f(hx - 3)} ${f(y1 + 1.2)}L16.5 ${f(g0)}`, `M11 ${f(y1 + 1.4)}L9.6 ${f(g0)}L8.2 ${f(y1 + 1.4)}`);
  }
  else if (k === 'straight') { hx = 16.5; side = `C17.5 ${WAIST + 7} 17.5 ${WAIST + 16} ${hx} ${y1}`; }
  else if (k === 'aline' || k === 'wrap') { hx = 17 + len * 0.2; side = `C17 ${WAIST + 6} ${f(17.5 + len * 0.05)} ${WAIST + 16} ${f(hx)} ${y1}`; }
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
  const solo = k === 'wrap' ? [`M-5 ${WAIST}L-7.5 ${f(y1 + 1.2)}`, `M-5 ${WAIST + 0.6}q-3.5 1.5 -5 6M-5 ${WAIST + 0.6}q-.5 3.5 -2.2 7.5`] : [];
  return { outline: `M0 ${WAIST}L${ww} ${WAIST}${side}${hem}`, lines, solo };
}
const both = inner => `<g>${inner}</g><g transform="scale(-1 1)">${inner}</g>`;

/** The flat as SVG markup. `figure` adds a faint fashion figure behind it. */
export function sketch(d, { figure = false } = {}) {
  let h = '';
  if (figure) h += '<g class="sk-fig"><ellipse cx="0" cy="-17" rx="6" ry="7.6"/>' + both('<path d="M3 -9.800C3 -4 4 -1.500 19 4C24 6 25 12 26 24L30.500 50L33.500 66M21 22L20.500 30C19 36 14.500 38 14.500 43C14.500 50 18.500 54 18 62L13.500 96L11.500 124M0.800 62L3.500 96L5.500 124"/>') + '</g>';
  if (d.skirt !== 'none') { const s = skirtHalf(d); h += both(`<path class="sk-fill" d="${s.outline}L0 ${WAIST}Z"/><path class="sk-line" d="${s.outline}"/>${s.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`) + s.solo.map(l => `<path class="sk-thin" d="${l}"/>`).join(''); }
  if (strapless(d)) {
    const o = 'M0 15.5Q4.5 12.5 9 13L14.6 18.5C15 27 13.2 34 13.6 42L15.2 50Q8 52.5 0 56.5';
    h += both(`<path class="sk-fill" d="${o}Z"/><path class="sk-line" d="${o}"/><path class="sk-thin" d="M9 13C9.6 23 6.8 34 7.6 53.2"/>${d.strap === 'spaghetti' ? '<path class="sk-line" d="M9.3 13L8.6 0.4"/>' : d.strap === 'wide' ? '<path class="sk-fill sk-line" d="M9 13L7.2 0L10.6 1.2L12.4 16.3Z"/>' : ''}`);
  } else if (d.top !== 'none') {
    const sl = sleeveHalf(d), t = topHalf(d);
    if (sl) h += both(`<path class="sk-fill sk-line" d="${sl.shape}"/>${sl.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`);
    h += both(`<path class="sk-back" d="${t.back}L${S[0]} ${S[1]}L0 6Z"/><path class="sk-thin" d="${t.back}"/><path class="sk-fill" d="${t.outline}L0 ${t.neckTop}Z"/><path class="sk-line" d="${t.outline}"/>${t.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`);
    // raglan: a seam from the neck to the underarm; kimono: no armhole seam at all
    if (sl && d.cut === 'raglan') h += both(`<path class="sk-fill" d="M17.9 5.2L20.2 4.9L18.9 20.2L16.9 19.4Q14.9 13 17.9 5.2Z"/><path class="sk-thin" d="M${f(NECK[d.collar !== 'none' ? 'round' : d.neck][0] + 1.6)} 0.6Q15 9 ${U[0]} ${U[1]}"/>`);
    if (sl && d.cut === 'kimono') h += both('<path class="sk-fill" d="M17.9 5.2L20.2 4.9L18.9 20.2L16.9 19.4Q14.9 13 17.9 5.2Z"/>');
    const up = { stand: 3.2, mandarin: 3.2, funnel: 7 }[d.collar];
    if (up) { const x0 = d.collar === 'mandarin' ? 0.9 : 0; h += both(`<path class="sk-fill sk-line" d="M${x0} 6Q7 6 7 0L${f(7 - up * 0.16)} ${-up}Q${f(6.6 - up * 0.1)} ${f(6 - up)} ${x0 + (x0 ? 0.8 : 0)} ${f(6 - up)}${x0 ? `Q${x0} ${f(6 - up)} ${x0} ${f(6.8 - up)}` : ''}Z"/>`); }
  }
  return h;
}
/** A small picture of one option: the part of the flat that the option changes. */
export function thumb(d, key, value) {
  const t = { ...d, [key]: value };
  if (t.top !== 'corset' && t.neck === 'strapless') t.neck = 'round';
  let box = '-34 -8 68 76';
  if (key === 'strap') { t.skirt = 'none'; box = '-21 -5 42 30'; }
  else if (key === 'neck') { t.sleeve = 'none'; t.skirt = 'none'; t.toplen = 'waist'; box = '-21 -5 42 30'; }
  else if (key === 'collar') { t.sleeve = 'none'; t.skirt = 'none'; t.toplen = 'waist'; box = '-21 -10 42 30'; }
  else if (key === 'cut') { t.skirt = 'none'; t.toplen = 'waist'; box = '-4 -6 44 50'; }
  else if (key === 'cuff') { t.skirt = 'none'; t.toplen = 'waist'; box = '2 -6 44 66'; }
  else if (key === 'shape') { t.sleeve = 'none'; t.skirt = 'none'; t.neck = 'round'; box = '-24 -5 48 68'; }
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
const place = (snap, extra = {}) => ({ snap, du: 0, dv: 0, rot: 0, offset: 3, ...extra });
const onFold = { fold: { ax: 0, side: -1 } };
const ref = (P, key) => ({ p: P.piece.id, e: P.ids[key] });
/** Put a piece that is not centred on its own middle where its coordinates say: x = 0 on the centre line, y = 0 at the top of the snap point. */
function seat(P, snap, extra = {}) { const b = bounds(P.piece); P.piece.placement = place(snap, { du: r2(b.cx), dv: r2(-b.y0), ...extra }); return P; }
const twins = (A, B) => { A.piece.twin = { id: B.piece.id, ax: 0 }; B.piece.twin = { id: A.piece.id, ax: 0 }; };

// Tops, sleeves and the straight and A-line skirts are Aldrich's blocks (see blocks.js), shaped to the design.
const made = (name, color, o, extra) => ({ piece: { id: uid('p'), name, color, pos: { x: 0, y: 0 }, placement: null, pts: o.pts, nextPt: o.nextPt || o.pts.length + 1, ...(o.cuts ? { cuts: o.cuts } : {}), ...extra }, ids: o.ids });

/**
 * A top: { pieces, join: [[a, b, eased]], arm: { L: { f, b }, R: { f, b } } (the armhole edges for each sleeve),
 * hemF, hemB, neck (lists of edges), armhole (lengths for the sleeve draft), hem (where the top ends) }.
 */
/** Mark off a short edge, w long, on the top edge of a corset side panel, at the end that meets the princess seam. Returns its id. */
function tabEdge(P, w) {
  const p = P.piece, es = edges(p), top = es.find(e => e.id === P.ids.top), pr = es.find(e => e.id === P.ids.pr);
  const a = p.pts[top.from], b = p.pts[top.to], L = Math.hypot(b.x - a.x, b.y - a.y), ends = [pr.poly[0], pr.poly[pr.poly.length - 1]];
  const atStart = ends.some(q => Math.hypot(q[0] - a.x, q[1] - a.y) < 0.01), t = Math.min(0.6, w / L), f = atStart ? t : 1 - t;
  const q = { id: p.nextPt++, x: r2(a.x + (b.x - a.x) * f), y: r2(a.y + (b.y - a.y) * f), en: atStart ? a.en : 'strap' };
  if (atStart) a.en = 'strap';
  p.pts.splice(top.from + 1, 0, q);
  return atStart ? a.id : q.id;
}
function draftTop(d, m) {
  if (strapless(d)) {
    const c = corset(m), at = (P, snap, du) => { P.piece.placement = place(snap, { du: r2(du), dv: -r2(bounds(P.piece).y0) }); return P; };
    const CF = at(made('Centre front', PIECE_COLORS[0], c.cf, onFold), 'torso-front', 0), CB = at(made('Centre back', PIECE_COLORS[1], c.cb, onFold), 'torso-back', 0);
    const SFl = at(made('Left side front', PIECE_COLORS[4], c.sf(1)), 'torso-front', c.at.sf), SFr = at(made('Right side front', PIECE_COLORS[4], c.sf(-1)), 'torso-front', -c.at.sf);
    const SBl = at(made('Left side back', PIECE_COLORS[5], c.sb(-1)), 'torso-back', -c.at.sb), SBr = at(made('Right side back', PIECE_COLORS[5], c.sb(1)), 'torso-back', c.at.sb);
    twins(SFl, SFr); twins(SBl, SBr);
    const straps = [], strapJoin = [], sw = { spaghetti: 1, wide: 4 }[d.strap];
    if (sw) {
      // a strap from the top of each front seam, over the shoulder, to the top of the back seam: a short edge is marked off on the side panels for each end
      const yb = measures(m).bustLevel, front = yb - 9.5, back = yb, L = front + back + 2, xf = Math.abs(CF.piece.pts.find(q => q.id === CF.ids.prR).x) + sw / 2;
      const xs = (m.neck / (2 * Math.PI) + 1.2 + m.shoulderWidth / 2 - 1.5) / 2;
      for (const [left, SF, SB] of [[true, SFl, SBl], [false, SFr, SBr]]) {
        const S = piece(left ? 'Left strap' : 'Right strap', PIECE_COLORS[6], [{ k: 'back', x: -sw / 2, y: 0, en: 'back end' }, { k: 'a', x: sw / 2, y: 0, en: 'strap edge' }, { k: 'front', x: sw / 2, y: L, en: 'front end' }, { k: 'b', x: -sw / 2, y: L, en: 'strap edge' }],
          { placement: place(left ? 'shoulder-left' : 'shoulder-right', { du: r2((left ? 1 : -1) * (xf - xs)), dv: r2((front - back) / 2), offset: 1.5 }) });
        straps.push(S);
        strapJoin.push([ref(S, 'front'), { p: SF.piece.id, e: tabEdge(SF, sw) }], [ref(S, 'back'), { p: SB.piece.id, e: tabEdge(SB, sw) }]);
      }
      twins(straps[0], straps[1]);
    }
    return {
      pieces: [CF, SFl, SFr, CB, SBl, SBr, ...straps], arm: null, hem: { drop: c.drop },
      join: [...strapJoin, [ref(CF, 'prR'), ref(SFl, 'pr'), true], [ref(CF, 'prL'), ref(SFr, 'pr'), true], [ref(SFl, 'side'), ref(SBl, 'side')], [ref(SFr, 'side'), ref(SBr, 'side')], [ref(CB, 'prL'), ref(SBl, 'pr'), true], [ref(CB, 'prR'), ref(SBr, 'pr'), true]],
      hemF: [ref(SFr, 'hem'), ref(CF, 'hemR'), ref(SFl, 'hem')], hemB: [ref(SBl, 'hem'), ref(CB, 'hemR'), ref(SBr, 'hem')],
    };
  }
  const cutK = d.sleeve === 'none' ? 'setin' : d.cut, arm0 = Math.max(12, m.armLength - 14);
  const kim = cutK === 'kimono' ? (t => ({ below: arm0 * t, half: 17 - 4 * t }))({ cap: 0.05, short: 0.2, elbow: 0.55, long: 1, flare: 0.75, bishop: 1 }[d.sleeve] ?? 0.2) : null;
  const b = bodice(m, { easy: d.top === 'relaxed', neck: d.collar !== 'none' ? 'round' : d.neck, length: d.toplen, shape: d.top === 'corset' ? 'princess' : d.shape, close: d.top === 'corset', splitNeck: d.collar !== 'none', raglan: cutK === 'raglan', kimono: kim });
  if (b.panels) {
    const CF = made('Centre front', PIECE_COLORS[0], b.panels.cf, { ...onFold, placement: place('torso-front') }), CB = made('Centre back', PIECE_COLORS[1], b.panels.cb, { ...onFold, placement: place('torso-back') });
    const SFl = seat(made('Left side front', PIECE_COLORS[4], b.panels.sf(1)), 'torso-front'), SFr = seat(made('Right side front', PIECE_COLORS[4], b.panels.sf(-1)), 'torso-front');
    const SBl = seat(made('Left side back', PIECE_COLORS[5], b.panels.sb(-1)), 'torso-back'), SBr = seat(made('Right side back', PIECE_COLORS[5], b.panels.sb(1)), 'torso-back');
    twins(SFl, SFr); twins(SBl, SBr);
    return {
      pieces: [CF, SFl, SFr, CB, SBl, SBr], armhole: b.armhole, hem: b.hem,
      join: [[ref(CF, 'shR'), ref(CB, 'shL')], [ref(CF, 'shL'), ref(CB, 'shR')], [ref(SFl, 'sh'), ref(SBl, 'sh')], [ref(SFr, 'sh'), ref(SBr, 'sh')],
        [ref(SFl, 'side'), ref(SBl, 'side')], [ref(SFr, 'side'), ref(SBr, 'side')],
        [ref(CF, 'prR'), ref(SFl, 'pr'), true], [ref(CF, 'prL'), ref(SFr, 'pr'), true], [ref(CB, 'prL'), ref(SBl, 'pr'), true], [ref(CB, 'prR'), ref(SBr, 'pr'), true]],
      arm: { L: { f: ref(SFl, 'arm'), b: ref(SBl, 'arm') }, R: { f: ref(SFr, 'arm'), b: ref(SBr, 'arm') } },
      hemF: [ref(SFr, 'hem'), ref(CF, 'hemR'), ref(SFl, 'hem')], hemB: [ref(SBl, 'hem'), ref(CB, 'hemR'), ref(SBr, 'hem')],
      neck: [ref(CF, 'neckL'), ref(CB, 'neckL'), ref(CF, 'neckR')],
    };
  }
  const F = made('Front', PIECE_COLORS[0], b.front, { ...onFold, placement: place('torso-front', b.kimono ? { arm: b.kimono.f.map(r2) } : {}) });
  const B = made('Back', PIECE_COLORS[1], b.back, { ...onFold, placement: place('torso-back', b.kimono ? { arm: b.kimono.b.map(r2) } : {}) });
  const common = { pieces: [F, B], armhole: b.armhole, hem: b.hem, hemF: [ref(F, 'hemR')], hemB: [ref(B, 'hemR')], neck: [ref(F, 'neckL'), ref(B, 'neckL'), ref(F, 'neckR')] };
  if (b.kimono) return { ...common, arm: null, join: [[ref(F, 'overR'), ref(B, 'overL'), true], [ref(F, 'overL'), ref(B, 'overR'), true], [ref(F, 'sideR'), ref(B, 'sideL'), true], [ref(F, 'sideL'), ref(B, 'sideR'), true]] };
  if (b.raglan) return { ...common, raglan: b.raglan, join: [[ref(F, 'sideR'), ref(B, 'sideL')], [ref(F, 'sideL'), ref(B, 'sideR')]],
    arm: { L: { f: ref(F, 'armR'), b: ref(B, 'armL'), rf: ref(F, 'ragR'), rb: ref(B, 'ragL') }, R: { f: ref(F, 'armL'), b: ref(B, 'armR'), rf: ref(F, 'ragL'), rb: ref(B, 'ragR') } } };
  return {
    pieces: [F, B], armhole: b.armhole, hem: b.hem,
    join: [[ref(F, 'shR'), ref(B, 'shL')], [ref(F, 'shL'), ref(B, 'shR')], [ref(F, 'sideR'), ref(B, 'sideL')], [ref(F, 'sideL'), ref(B, 'sideR')]],
    arm: { L: { f: ref(F, 'armR'), b: ref(B, 'armL') }, R: { f: ref(F, 'armL'), b: ref(B, 'armR') } },
    hemF: [ref(F, 'hemR')], hemB: [ref(B, 'hemR')],
    neck: [ref(F, 'neckL'), ref(B, 'neckL'), ref(F, 'neckR')],
  };
}
function draftSleeve(d, m, armhole, left, cuffH = 0, raglan = null) {
  const k = d.sleeve, long = Math.max(12, m.armLength - armhole.H);
  const o = {
    cap: { below: 1.5 }, short: { below: 9 }, elbow: { below: long * 0.6 }, long: { full: true, narrow: 0 }, flare: { below: long * 0.75, widen: 1.5 },
    puff: { below: 9, widen: 1.45, spread: 1.3, head: 3, g: 0.72 }, head: { below: 9, spread: 1.15, head: 4.5 }, flutter: { below: 8, widen: 1.7 }, bishop: { below: long - 2, widen: 1.3, g: 0.8 },
  }[k] || { below: 9 };
  if (cuffH) { if (o.full) { delete o.full; o.below = long; } o.below = Math.max(2, o.below - cuffH); delete o.g; }
  if (raglan) { delete o.head; delete o.spread; }
  const blk = sleeveBlock(m, armhole, { ...o, left, raglan }), S = made(left ? 'Left sleeve' : 'Right sleeve', PIECE_COLORS[2], blk);
  if (raglan) seat(S, left ? 'arm-left' : 'arm-right'); else S.piece.placement = place(left ? 'arm-left' : 'arm-right');
  S.natural = blk.natural;
  return S;
}

/** point and control of the first part of a quadratic curve, cut where it reaches height y */
function cutQuad(p0, c, p1, y) {
  let lo = 0, hi = 1; const at = t => (1 - t) ** 2 * p0[1] + 2 * t * (1 - t) * c[1] + t * t * p1[1];
  for (let i = 0; i < 30; i++) { const t = (lo + hi) / 2; if (at(t) < y) lo = t; else hi = t; }
  const t = lo, L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], a = L(p0, c), b = L(c, p1);
  return { c: a, p: L(a, b) };
}
/**
 * One skirt panel. `from` is set when the skirt hangs from a top that ends below the waist: { q: the quarter width
 * of the top's hem, drop: how far below the waist }. Returns { piece, ids: { waist, sideR, sideL }, low?, godet? }.
 */
function draftSkirt(d, m, back, from) {
  const ww = (m.waist + 2) / 4, hw = (m.hip + 6) / 4, hd = m.waistToHip, knee = m.waistToKnee, drop = from ? from.drop : 0;
  const full = { mini: Math.max(hd + 10, knee * 0.6), knee: knee - 2, midi: m.waistToCalf || knee + 13, maxi: m.waistToFloor - 5 }[d.skirtlen], len = Math.max(12, full - drop);
  let pts; const col = PIECE_COLORS[back ? 6 : 3], snap = back ? 'hips-back' : 'hips-front', at = place(snap, { dv: -r2(drop) });
  const name = back ? 'Skirt back' : 'Skirt front', kind = d.skirt === 'godet' ? 'straight' : d.skirt;
  if (from) {
    // hanging from the hem of the top: the panel starts as wide as that hem
    const q = from.q;
    if (kind === 'flared') {
      const al = Math.PI / 8, r = q / al, R = r + len, sn = Math.sin(al), cs = Math.cos(al), kk = 4 / 3 * Math.tan(al / 2);
      const pt = (rad, sign) => [sign * rad * sn, rad * cs - r];
      const arc = (rad, side) => { const a = pt(rad, side), b = pt(rad, -side); return [a[0] - side * rad * kk * cs, a[1] + rad * kk * sn, b[0] + side * rad * kk * cs, b[1] + rad * kk * sn]; };
      const wl = pt(r, -1), wr = pt(r, 1), hr = pt(R, 1), hl = pt(R, -1);
      pts = [{ k: 'waist', x: wl[0], y: wl[1], c: arc(r, -1), en: 'waist' }, { k: 'sideR', x: wr[0], y: wr[1], en: 'side seam' }, { k: 'hem', x: hr[0], y: hr[1], c: arc(R, 1), en: 'hem' }, { k: 'sideL', x: hl[0], y: hl[1], en: 'side seam' }];
    } else {
      const W = kind === 'gathered' || kind === 'yoke' ? q * 1.6 : q, hem = kind === 'aline' ? W + len * 0.18 : kind === 'straight' ? W : W + 2;
      pts = [{ k: 'waist', x: -W, y: 0, en: 'waist', ...(W > q ? { g: r2(q / W) } : {}) }, { k: 'sideR', x: W, y: 0, en: 'side seam' },
        ...(d.skirt === 'godet' ? [{ k: 'lowR', x: W, y: len * 0.55, en: 'godet seam' }] : []), { k: 'hem', x: hem, y: len, en: 'hem' },
        ...(d.skirt === 'godet' ? [{ k: 'gAR', x: W / 2 + 0.3, y: len, en: 'godet seam' }, { k: 'gBR', x: W / 2, y: len * 0.55, en: 'godet seam' }, { k: 'hem2R', x: W / 2 - 0.3, y: len, en: 'hem' }, { k: 'gBL', x: -W / 2 + 0.3, y: len, en: 'godet seam' }, { k: 'gAL', x: -W / 2, y: len * 0.55, en: 'godet seam' }, { k: 'hemL', x: -W / 2 - 0.3, y: len, en: 'hem' }] : []),
        { k: d.skirt === 'godet' ? 'lowL' : 'sideL', x: -hem, y: len, en: d.skirt === 'godet' ? 'godet seam' : 'side seam' },
        ...(d.skirt === 'godet' ? [{ k: 'sideL', x: -W, y: len * 0.55, en: 'side seam' }] : [])];
    }
    const P = piece(name, col, pts, { ...onFold, placement: at });
    if (d.skirt === 'godet') P.godet = len * 0.45;
    return P;
  }
  if (kind === 'straight' || kind === 'aline') {
    const sk = skirtBlock(m, kind, len, d.skirt === 'godet' ? { godet: Math.min(30, len * 0.45) } : {}), o = sk[back ? 'back' : 'front'];
    const p = made(name, col, o, { ...onFold, placement: at });
    p.ids = { ...o.ids, waist: o.ids.waistL };
    if (sk.godet) p.godet = sk.godet;
    return p;
  }
  if (d.skirt === 'gathered') {
    // slightly gathered: a rectangle a quarter hip + 15 cm wide for each quarter, the waist 1.5 cm higher at the side
    const W = m.hip / 4 + 15;
    pts = [{ k: 'waist', x: -W, y: -1.5, c: [0, 1.5], hd: 1, g: r2(ww / W), en: 'waist' }, { k: 'sideR', x: W, y: -1.5, en: 'side seam' }, { k: 'hem', x: W, y: len, en: 'hem' }, { k: 'sideL', x: -W, y: len, en: 'side seam' }];
  } else if (d.skirt === 'yoke') {
    // a yoke fitted over the hip, and a straight panel with extra ease gathered onto it
    const dep = r2(hd * 0.5), q = cutQuad([ww, 0], [hw, hd * 0.45], [hw, hd], dep), yx = q.p[0], W = r2(yx * 1.7);
    const yoke = piece(back ? 'Back yoke' : 'Front yoke', col, [{ k: 'waist', x: -ww, y: 0, c: [0, 1.4], hd: 1, en: 'waist' }, { k: 'sideR', x: ww, y: 0, c: q.c, en: 'side seam' }, { k: 'low', x: yx, y: dep, c: [0, dep + 1.4], en: 'yoke seam' }, { k: 'sideL', x: -yx, y: dep, c: [-q.c[0], q.c[1]], en: 'side seam' }], { ...onFold, placement: place(snap) });
    const low = piece(name, PIECE_COLORS[back ? 5 : 4], [{ k: 'top', x: -W, y: 0, en: 'yoke seam' }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W + 2, y: len - dep, en: 'hem' }, { k: 'sideL', x: -W - 2, y: len - dep, en: 'side seam' }], { ...onFold, placement: place(snap, { dv: -dep }) });
    return { ...yoke, low };
  } else {
    // quarter-circle skirt: front and back are each an eighth of a ring whose inner edges together make the waist
    const al = Math.PI / 8, r = (m.waist + 2) / (4 * al), R = r + len, sn = Math.sin(al), cs = Math.cos(al), kk = 4 / 3 * Math.tan(al / 2);
    const pt = (rad, sign) => [sign * rad * sn, rad * cs - r];
    const arc = (rad, side) => { const a = pt(rad, side), b = pt(rad, -side); return [a[0] - side * rad * kk * cs, a[1] + rad * kk * sn, b[0] + side * rad * kk * cs, b[1] + rad * kk * sn]; };
    const wl = pt(r, -1), wr = pt(r, 1), hr = pt(R, 1), hl = pt(R, -1);
    pts = [{ k: 'waist', x: wl[0], y: wl[1], c: arc(r, -1), hd: 1, en: 'waist' }, { k: 'sideR', x: wr[0], y: wr[1], en: 'side seam' }, { k: 'hem', x: hr[0], y: hr[1], c: arc(R, 1), en: 'hem' }, { k: 'sideL', x: hl[0], y: hl[1], en: 'side seam' }];
  }
  return piece(name, col, pts, { ...onFold, placement: place(snap) });
}
/** A godet: a triangle of cloth let into a slit or an open seam; its two straight sides are `side` long. */
function godet(side, n) {
  const a = 0.36, x = Math.sin(a) * side, y = Math.cos(a) * side;
  return piece(`Godet ${n}`, PIECE_COLORS[5], [{ k: 'a', x: 0, y: 0, en: 'godet seam' }, { k: 'hem', x, y, c: [0, side + (side - y) * 0.35], en: 'hem' }, { k: 'b', x: -x, y, en: 'godet seam' }]);
}

/**
 * The two front panels of a wrap skirt, from the A-line front: each runs from its side seam across the centre front
 * and half way to the other side, so the two overlap in the middle. Returns [left, right] (as worn).
 */
function wrapFronts(m, len, from) {
  let list;
  const mk = (xc, T, X, mid, wa, W, hip, H, hm, Bm) => [{ ...T, k: 'wrap', en: 'wrap waist', hd: 1 }, ...mid, { ...X, k: 'waist', en: 'waist', hd: 1 }, ...wa, W, ...hip, { ...H, k: 'hem', en: 'hem' }, ...hm, { ...Bm, k: 'edge', en: 'wrap edge' }];
  if (from) {
    const q = from.q, xc = q * 0.55, hx = q + len * 0.18;
    list = mk(xc, { x: -xc, y: 0 }, { x: xc, y: 0 }, [], [], { x: q, y: 0, k: 'side', en: 'side seam' }, [], { x: hx, y: len }, [], { x: -xc, y: len });
    for (const p of list) delete p.hd;
  } else {
    const o = skirtBlock(m, 'aline', len).front, pts = o.pts, iW = pts.findIndex(p => p.id === o.ids.sideR), iH = pts.findIndex(p => p.id === o.ids.hemR), nB = pts.findIndex((p, i) => i > iH && Math.abs(p.x) < 0.01);
    const sm = p => ({ x: p.x, y: p.y, smooth: true }), mir = p => ({ x: -p.x, y: p.y, smooth: true });
    const waist = [...pts.slice(1, iW + 1).reverse().map(mir), sm(pts[0]), ...pts.slice(1, iW + 1).map(sm)], hem = [...pts.slice(iH, nB).map(mir), sm(pts[nB]), ...pts.slice(iH, nB).reverse().map(sm)];
    const yAt = (line, x) => { for (let i = 1; i < line.length; i++) if (x <= line[i].x) return lerp(line[i - 1].y, line[i].y, (x - line[i - 1].x) / (line[i].x - line[i - 1].x || 1)); return line[line.length - 1].y; };
    const xc = pts[iW].x * 0.55, W = { ...pts[iW], k: 'side', en: 'side seam' }; delete W.id;
    list = mk(xc, { x: -xc, y: yAt(waist, -xc) }, { x: xc, y: yAt(waist, xc) }, waist.filter(p => p.x > -xc + 0.3 && p.x < xc - 0.3), waist.filter(p => p.x > xc + 0.3 && p.x < pts[iW].x - 0.01), W,
      pts.slice(iW + 1, iH).map(p => { const q = { ...p }; delete q.id; return q; }), { x: pts[iH].x, y: pts[iH].y }, hem.filter(p => p.x > -xc + 0.3 && p.x < pts[iH].x - 0.01).reverse(), { x: -xc, y: yAt(hem, -xc) });
  }
  const dv = from ? -from.drop : 0;
  const L = seat(made('Left skirt front', PIECE_COLORS[3], ring(list, 1)), 'hips-front'), R = seat(made('Right skirt front', PIECE_COLORS[4], ring(list, -1)), 'hips-front', { offset: 5 });
  L.piece.placement.dv = r2(L.piece.placement.dv + dv); R.piece.placement.dv = r2(R.piece.placement.dv + dv);
  twins(L, R);
  return [L, R];
}
const lerp = (a, b, t) => a + (b - a) * t;

/** The pattern for a design, drafted for body measurements m: pieces placed on the body and sewn. */
export function draftDesign(d, m) {
  const pieces = [], seams = [];
  const sew = (a, b, ok, more) => seams.push({ id: uid('s'), a, b, rev: null, color: SEAM_COLORS[seams.length % SEAM_COLORS.length], ...(ok ? { ok: true } : {}), ...more });
  const seam = (A, ea, B, eb, ok) => sew({ p: A.id, e: ea }, { p: B.id, e: eb }, ok);
  let top = null;
  if (d.top !== 'none') {
    top = draftTop(d, m);
    pieces.push(...top.pieces.map(P => P.piece));
    for (const [a, b, ok] of top.join) sew(a, b, ok);
    if (top.arm && d.sleeve !== 'none') {
      const cuffed = d.cuff === 'band' && CUFFED.includes(d.sleeve), wrist = d.sleeve === 'long' || d.sleeve === 'bishop', cuffH = cuffed ? (wrist ? 6 : 3) : 0;
      const L = draftSleeve(d, m, top.armhole, true, cuffH, top.raglan), R = draftSleeve(d, m, top.armhole, false, cuffH, top.raglan);
      twins(L, R);
      pieces.push(L.piece, R.piece);
      const cuffs = [];
      for (const [S, arm, left] of [[L, top.arm.L, true], [R, top.arm.R, false]]) {
        seam(S.piece, S.ids.underB, S.piece, S.ids.underF);
        sew(ref(S, 'capF'), arm.f, true); sew(ref(S, 'capB'), arm.b, true);
        if (top.raglan) { sew(ref(S, 'ragF'), arm.rf, true); sew(ref(S, 'ragB'), arm.rb, true); }
        if (cuffed) {
          // a straight band: at the wrist it is the wrist plus 3 cm, higher up it is as wide as the sleeve before any fullness was added
          const hemL = edges(S.piece).find(e => e.id === S.ids.hem).length, W = wrist ? Math.min(hemL, measures(m).wrist + 3) : hemL * Math.min(1, S.natural || 1), down = Math.max(...S.piece.pts.map(p => p.y));
          const C = piece(left ? 'Left cuff' : 'Right cuff', PIECE_COLORS[6], [{ k: 'top', x: -W / 2, y: 0, en: 'cuff seam' }, { k: 'a', x: W / 2, y: 0, en: 'cuff end' }, { k: 'hem', x: W / 2, y: cuffH, en: 'cuff edge' }, { k: 'b', x: -W / 2, y: cuffH, en: 'cuff end' }], { placement: place(left ? 'arm-left' : 'arm-right', { dv: -r2(down) }) });
          pieces.push(C.piece); cuffs.push(C);
          sew(ref(C, 'top'), ref(S, 'hem'), true); sew(ref(C, 'a'), ref(C, 'b'));
        }
      }
      if (cuffs.length === 2) twins(cuffs[0], cuffs[1]);
      if (top.raglan) top.neck = [top.neck[0], { ...ref(R, 'neck'), rev: false }, top.neck[1], { ...ref(L, 'neck'), rev: true }, top.neck[2]];
    }
    if (top.neck && d.collar !== 'none') {
      // a straight band the length of the neckline: closed in a ring, or (mandarin) open at the centre front with its corners rounded off
      // The neckline in order round the neck, from the centre front by the wearer's right; the band has a stretch for each part of it.
      const by = new Map(pieces.map(p => [p.id, p])), neck = top.neck.map(e => ({ ...e, L: edges(by.get(e.p)).find(x => x.id === e.e)?.length || 0 }));
      const Ln = neck.reduce((t, e) => t + e.L, 0), h = d.collar === 'funnel' ? 8 : 3.5, open = d.collar === 'mandarin', end = open ? 1.2 : 0;
      let x = Ln / 2;
      const low = neck.map((e, i) => { const q = { k: 'n' + i, x, y: h, en: 'neck seam' }; x -= e.L; return q; });
      const C = piece('Collar', PIECE_COLORS[6], [{ k: 'top', x: -Ln / 2 + end, y: 0, en: 'collar edge' }, { k: 'a', x: Ln / 2 - end, y: 0, ...(open ? { c: [Ln / 2, 0] } : {}), en: 'centre front' }, ...low, { k: 'b', x: -Ln / 2, y: h, ...(open ? { c: [-Ln / 2, 0] } : {}), en: 'centre front' }], { placement: place('neck-back', { dv: -2 }) });
      pieces.push(C.piece);
      // (each part of the neckline is listed running the other way round the neck from the band, so the seam is reversed)
      neck.forEach((e, i) => sew(ref(C, 'n' + i), { p: e.p, e: e.e }, true, { rev: e.rev ?? true }));
      if (!open) sew(ref(C, 'a'), ref(C, 'b'));
    }
  }
  if (d.skirt !== 'none') {
    // a skirt worn with a top that reaches the waist or below hangs from the hem of the top
    // It starts as wide as that hem, unless the hem is at the waist and fits the skirt block's own waist.
    const hung = top && (strapless(d) || d.toplen !== 'crop'), by = new Map(pieces.map(p => [p.id, p]));
    const half = hem => hem.reduce((t, e) => t + (edges(by.get(e.p)).find(x => x.id === e.e)?.sew || 0), 0) / 2;
    const qF = hung ? half(top.hemF) : 0, qB = hung ? half(top.hemB) : 0, drop = hung ? Math.max(0, top.hem.drop) : 0;
    const low = hung && (drop > 0.5 || Math.abs(qF - (m.waist / 4 + 0.5)) > 2);
    const wrap = d.skirt === 'wrap', dk = wrap ? { ...d, skirt: 'aline' } : d;
    const F = draftSkirt(dk, m, false, low ? { q: qF, drop } : null), B = draftSkirt(dk, m, true, low ? { q: qB, drop } : null);
    let waistF = [ref(F, 'waist')];
    if (wrap) {
      const len = Math.max(...F.piece.pts.map(p => p.y)), [WL, WR] = wrapFronts(m, len, low ? { q: qF, drop } : null);
      pieces.push(WL.piece, WR.piece, B.piece);
      sew(ref(WL, 'side'), ref(B, 'sideL')); sew(ref(WR, 'side'), ref(B, 'sideR')); sew(ref(WL, 'wrap'), ref(WR, 'wrap'));
      waistF = [ref(WR, 'waist'), ref(WL, 'wrap'), ref(WL, 'waist')];
      F.wrapped = [WL, WR];
    } else {
      pieces.push(F.piece, B.piece);
      seam(F.piece, F.ids.sideR, B.piece, B.ids.sideL); seam(F.piece, F.ids.sideL, B.piece, B.ids.sideR);
    }
    if (hung) {
      for (const [wa, hem] of [[waistF, top.hemF], [[ref(B, 'waist')], top.hemB]]) sew(wa[0], hem[0], true, { ...(wa.length > 1 ? { ax: wa.slice(1) } : {}), ...(hem.length > 1 ? { bx: hem.slice(1) } : {}) });
      for (const P of [F, B, ...(F.wrapped || [])]) for (const q of P.piece.pts) delete q.hd;
    }
    if (F.low) {
      pieces.push(F.low.piece, B.low.piece);
      seam(F.piece, F.ids.low, F.low.piece, F.low.ids.top); seam(B.piece, B.ids.low, B.low.piece, B.low.ids.top);
      seam(F.low.piece, F.low.ids.sideR, B.low.piece, B.low.ids.sideL); seam(F.low.piece, F.low.ids.sideL, B.low.piece, B.low.ids.sideR);
    }
    if (F.godet) {
      // six godets: one in each side seam, and one in a slit half way across each quarter of the hem
      const lenOf = (P, key) => edges(P.piece).find(e => e.id === P.ids[key])?.length || F.godet;
      const top0 = Math.max(...F.piece.pts.map(p => p.y)) - F.godet + drop;
      let n = 0;
      const add = (snap, du, a, b) => {
        const G = godet(lenOf(a[0], a[1]), ++n); G.piece.placement = place(snap, { du: r2(du), dv: -r2(top0), offset: 4.5 });
        pieces.push(G.piece); sew(ref(G, 'a'), ref(a[0], a[1]), true); sew(ref(G, 'b'), ref(b[0], b[1]), true);
      };
      const xs = P => Math.abs(P.piece.pts.find(p => p.id === P.ids.gBR).x);
      add('hips-front', xs(F), [F, 'gAR'], [F, 'gBR']); add('hips-front', -xs(F), [F, 'gAL'], [F, 'gBL']);
      add('hips-back', xs(B), [B, 'gAR'], [B, 'gBR']); add('hips-back', -xs(B), [B, 'gAL'], [B, 'gBL']);
      add('hips-left', 0, [F, 'lowR'], [B, 'lowL']); add('hips-right', 0, [F, 'lowL'], [B, 'lowR']);
    }
  }
  // every dart is sewn closed: the legs of a dart on an edge, and the diamonds below the waist
  for (const p of pieces) for (const c of dartSeams(p)) seams.push({ id: uid('s'), ...c, color: SEAM_COLORS[seams.length % SEAM_COLORS.length] });
  tidy(pieces);
  for (const p of pieces) p.role = p.name;
  return { id: uid('g'), name: titled(d), fabric: 'cotton', design: { ...d }, pieces, seams };
}
const titled = d => designName(d).replace(/^./, c => c.toUpperCase());

/**
 * Change the design of a garment that was drafted here, keeping the pieces the change does not touch.
 * Both designs are drafted afresh; a piece that comes out the same in both stays as it is now (with whatever
 * was done to it by hand), the others are replaced. Seams between kept pieces stay; the rest come from the new draft.
 * Returns { garment, replaced, added, removed, kept (names), lost (seams that could not be sewn again) } or null.
 */
export function redraft(g, d, m) {
  if (!g.design) return null;
  const A = draftDesign(validDesign(g.design), m), B = draftDesign(d, m);
  const shape = p => JSON.stringify([p.pts, p.cuts || 0, p.placement, p.fold || 0]);
  const oldBy = new Map(A.pieces.map(p => [p.role, p])), now = new Map(g.pieces.filter(p => p.role).map(p => [p.role, p]));
  const out = { replaced: [], added: [], removed: [], kept: [], lost: 0 };
  const idOf = new Map(), roleOfB = new Map(B.pieces.map(p => [p.id, p.role])), keptRole = new Set();
  const pieces = [];
  for (const p of B.pieces) {
    const cur = now.get(p.role), old = oldBy.get(p.role);
    if (cur && old && shape(old) === shape(p)) { keptRole.add(p.role); idOf.set(p.id, cur.id); pieces.push(cur); out.kept.push(cur.name); continue; }
    if (cur) { p.color = cur.color; if (cur.print) p.print = cur.print; out.replaced.push(p.name); } else out.added.push(p.name);
    idOf.set(p.id, p.id); pieces.push(p);
  }
  const gone = new Set();
  for (const p of g.pieces) {
    if (!p.role) pieces.push(p);                                                  // pieces added by hand stay
    else if (!keptRole.has(p.role)) { gone.add(p.id); if (!roleOfB.size || ![...roleOfB.values()].includes(p.role)) out.removed.push(p.name); }
  }
  const have = new Map(pieces.map(p => [p.id, p])), fresh = p => B.pieces.includes(p);
  // the new pieces go in a row to the right of what is already on the table
  { const stay = pieces.filter(p => !fresh(p)), news = pieces.filter(fresh); if (stay.length && news.length) { let x = Math.max(...stay.map(p => bounds(p).x1)) + 12, y = Math.min(...stay.map(p => bounds(p).y0)); const x0 = x; let w = 0; for (const p of news) { const b = bounds({ ...p, pos: { x: 0, y: 0 } }); if (y > 150) { y = Math.min(...stay.map(q => bounds(q).y0)); x += w + 8; w = 0; } p.pos = { x: x - b.x0, y: y - b.y0 }; y += b.h + 8; w = Math.max(w, b.w); } } }
  for (const p of pieces) if (p.twin) { const to = fresh(p) ? idOf.get(p.twin.id) : gone.has(p.twin.id) ? B.pieces.find(q => q.role === g.pieces.find(o => o.id === p.twin.id)?.role)?.id : p.twin.id; if (to && have.has(to)) p.twin = { ...p.twin, id: to }; else delete p.twin; }
  // seams: a signature by role and edge tells which seams between kept pieces the change itself adds or takes away
  const refs = s => [s.a, s.b, ...(s.ax || []), ...(s.bx || [])];
  const sig = (s, role) => [[s.a, ...(s.ax || [])], [s.b, ...(s.bx || [])]].map(side => side.map(e => role(e.p) + ':' + e.e).join('+')).sort().join('|');
  const roleA = new Map(A.pieces.map(p => [p.id, p.role])), roleNow = new Map(g.pieces.map(p => [p.id, p.role || p.id]));
  const inner = (s, role) => refs(s).every(e => keptRole.has(role(e.p)));
  const sigA = new Set(A.seams.filter(s => inner(s, id => roleA.get(id))).map(s => sig(s, id => roleA.get(id))));
  const sigB = new Set(B.seams.filter(s => inner(s, id => roleOfB.get(id))).map(s => sig(s, id => roleOfB.get(id))));
  const seams = g.seams.filter(s => refs(s).every(e => !gone.has(e.p)) && !(inner(s, id => roleNow.get(id)) && sigA.has(sig(s, id => roleNow.get(id))) && !sigB.has(sig(s, id => roleNow.get(id)))));
  const hasEdge = e => { const p = have.get(e.p); return !!p && edges(p).some(x => x.id === e.e); };
  for (const s of B.seams) {
    const isInner = inner(s, id => roleOfB.get(id));
    if (isInner && sigA.has(sig(s, id => roleOfB.get(id)))) continue;             // between kept pieces, and there before: the current seams stand
    const t = { ...s, a: { p: idOf.get(s.a.p), e: s.a.e }, b: { p: idOf.get(s.b.p), e: s.b.e } };
    for (const k of ['ax', 'bx']) if (s[k]) t[k] = s[k].map(e => ({ p: idOf.get(e.p), e: e.e }));
    if (refs(t).every(hasEdge)) { t.color = SEAM_COLORS[seams.length % SEAM_COLORS.length]; seams.push(t); } else out.lost++;
  }
  const auto = g.name === titled(validDesign(g.design));
  return { ...out, garment: { ...g, name: auto ? titled(d) : g.name, design: { ...d }, pieces, seams } };
}
