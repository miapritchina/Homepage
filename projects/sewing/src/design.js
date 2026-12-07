// The design sketchbook: pick a top and a skirt from prebuilt elements, see them as a flat sketch,
// and draft the pattern pieces for the current body. Nothing here guesses: every option is a fixed recipe.
import { PIECE_COLORS, SEAM_COLORS, bounds, dartSeams, edges, tidy, uid } from './pattern.js';
import { cutPiece } from './surgery.js';
import { armGirth, bodice, corset, measures, ring, skirt as skirtBlock, sleeve as sleeveBlock, trousers } from './blocks.js';

/** A corset is a close-fitting panelled bodice; with the strapless neckline it has no shoulders at all. */
const strapless = d => d.top === 'corset' && d.neck === 'strapless';
const PRINCESS = ['princess', 'princessA'];
const isPrincess = d => (d.top === 'corset' ? !strapless(d) : d.top === 'fitted' && PRINCESS.includes(d.shape)) && (d.sleeve === 'none' || d.cut === 'setin' || !d.cut);
const hasTop = d => d.top !== 'none' && !strapless(d);
/** A front and a back in one piece each: what a camisole, a front opening or a yoke can be cut from. */
const plainTop = d => d.top === 'relaxed' || (d.top === 'fitted' && !PRINCESS.includes(d.shape));
const camiOn = d => plainTop(d) && d.collar === 'none' && (d.neck === 'cami' || d.neck === 'camiv');
const openable = d => plainTop(d) && !camiOn(d) && (d.sleeve === 'none' || d.cut === 'setin');
const opened = d => openable(d) && d.opening !== 'none';
/** A sleeve long enough to be shaped: its head, its fullness and its cuff are choices of their own. */
/** Sleeves cut in one with the bodice: the kimono, and the dolman and batwing with their deep underarms. */
const KIM = { kimono: 3, dolman: 10, batwing: 60 }, kimonoCut = d => d.cut in KIM;
const shaped = d => hasTop(d) && !['none', 'cap'].includes(d.sleeve) && !kimonoCut(d);
const cowlOn = d => d.neck === 'cowl' && d.collar === 'none' && plainTop(d) && !opened(d) && (d.sleeve === 'none' || ['setin', 'dropped'].includes(d.cut));
const WRAPS = ['wrap', 'tulip'];
const cuffOn = d => shaped(d) && (d.cuff === 'narrow' || d.cuff === 'wide');
/** A skirt worn with a top that reaches the waist or below hangs from the hem of the top. */
const hangs = d => d.top !== 'none' && d.skirt !== 'none' && (strapless(d) || d.toplen !== 'crop');
/** The bust dart can be moved where the front is one piece with its own armhole. */
const bustMove = d => d.top === 'fitted' && !PRINCESS.includes(d.shape) && !camiOn(d) && (d.sleeve === 'none' || d.cut === 'setin');
const bustGathers = d => bustMove(d) && ['shoulder', 'neck', 'waist'].includes(d.bustdart) && d.bustas === 'gathers';
const FRILLED = ['straight', 'aline', 'gathered', 'yoke'], frilled = d => FRILLED.includes(d.skirt) && d.skirtlen !== 'peplum' && d.hem === 'frill';
const RINGS = { flared: Math.PI / 8, half: Math.PI / 4, circle: Math.PI / 2 };
const joined = d => d.legs !== 'none' && d.rise === 'joined' && hasTop(d) && d.toplen === 'waist' && d.skirt === 'none';
const trapeze = d => d.flare === 'trapeze' && hasTop(d) && d.top !== 'corset' && ['hip', 'tunic', 'dress'].includes(d.toplen);
const banded = d => (d.legs !== 'none' && !joined(d)) || (d.skirt !== 'none' && !hangs(d));
/** Designs saved before sleeves were taken apart named whole styles; each is a length, a head, a fullness and a hem. */
const OLD_SLEEVE = { puff: { sleeve: 'short', head: 'gathered', full: 'flared', cuff: 'elastic' }, head: { sleeve: 'short', head: 'gathered' }, flutter: { sleeve: 'short', full: 'full' }, flare: { sleeve: 'three', full: 'flared' }, bishop: { sleeve: 'long', full: 'flared', cuff: 'elastic' } };
/** Which of the drawn sleeve shapes a sleeve looks like. */
function sleeveLook(d) {
  if (d.sleeve === 'none' || d.sleeve === 'cap' || !shaped(d)) return d.sleeve;
  const wide = d.full !== 'straight', held = !['none', 'frill'].includes(d.cuff), lower = ['elbow', 'three', 'long'].includes(d.sleeve);
  if (d.full === 'lantern') return 'bishop';
  if (wide && held) return lower ? 'bishop' : 'puff';
  if (wide) return lower ? 'flare' : 'flutter';
  if (d.head === 'gathered' && d.cut === 'setin' && !lower) return held ? 'puff' : 'head';
  return d.sleeve;
}
export const DESIGN_OPTIONS = [
  { key: 'top', label: 'Top', options: [['none', 'No top'], ['fitted', 'Fitted'], ['relaxed', 'Relaxed'], ['corset', 'Corset']] },
  { key: 'shape', label: 'Shaping', show: d => d.top === 'fitted', options: [['darts', 'Bust and waist darts'], ['bust', 'Bust dart only'], ['princess', 'Princess seams'], ['princessA', 'Princess seams from the armhole']] },
  { key: 'bustdart', label: 'Bust dart', show: bustMove, options: [['side', 'In the side seam'], ['shoulder', 'In the shoulder'], ['armhole', 'In the armhole'], ['neck', 'In the neckline', d => !cowlOn(d)], ['waist', 'In the waist', d => ['crop', 'waist'].includes(d.toplen)]] },
  { key: 'bustas', label: 'Bust dart sewn as', show: d => bustMove(d) && ['shoulder', 'neck', 'waist'].includes(d.bustdart), options: [['dart', 'A dart'], ['gathers', 'Gathers']] },
  { key: 'collar', label: 'Collar', show: hasTop, options: [['none', 'No collar'], ['stand', 'Stand'], ['mandarin', 'Mandarin'], ['funnel', 'Funnel'], ['peterpan', 'Peter Pan'], ['shirt', 'Shirt collar'], ['hood', 'Hood']] },
  { key: 'neck', label: 'Neckline', show: d => d.top !== 'none' && (strapless(d) || d.collar === 'none'), options: [['strapless', 'Strapless', d => d.top === 'corset'], ['round', 'Round'], ['scoop', 'Scoop'], ['v', 'V-neck'], ['square', 'Square'], ['boat', 'Boat'], ['sweetheart', 'Sweetheart'], ['cowl', 'Cowl', d => cowlOn({ ...d, neck: 'cowl' })], ['cami', 'Camisole', plainTop], ['camiv', 'V camisole', plainTop]] },
  { key: 'opening', label: 'Front opening', show: openable, options: [['none', 'No opening'], ['button', 'Buttoned front'], ['double', 'Double breasted', d => d.collar !== 'none' || !['v', 'sweetheart'].includes(d.neck)]] },
  { key: 'yoke', label: 'Yoke', show: openable, options: [['none', 'No yoke'], ['back', 'Back yoke'], ['both', 'Front and back yokes']] },
  { key: 'strap', label: 'Straps', show: d => strapless(d) || camiOn(d), options: [['none', 'No straps'], ['spaghetti', 'Spaghetti'], ['wide', 'Wide']] },
  // Sleeves as the books take them apart: how long, how the head is set, how full, how it ends, and how it is cut into the bodice.
  { key: 'sleeve', label: 'Sleeve length', show: d => hasTop(d) && !camiOn(d), options: [['none', 'Sleeveless'], ['cap', 'Cap'], ['short', 'Short'], ['elbow', 'Elbow'], ['three', 'Three-quarter'], ['long', 'Long']] },
  { key: 'cut', label: 'Sleeve cut', show: d => hasTop(d) && d.top !== 'corset' && d.sleeve !== 'none', options: [['setin', 'Set-in'], ['dropped', 'Dropped shoulder'], ['raglan', 'Raglan'], ['kimono', 'Kimono'], ['dolman', 'Dolman'], ['batwing', 'Batwing']] },
  { key: 'head', label: 'Sleeve head', show: d => shaped(d) && d.cut === 'setin', options: [['plain', 'Plain'], ['gathered', 'Gathered']] },
  { key: 'full', label: 'Sleeve fullness', show: shaped, options: [['straight', 'Straight'], ['flared', 'Flared'], ['full', 'Very full'], ['lantern', 'Lantern'], ['lower', 'Flared lower section']] },
  { key: 'cuff', label: 'Sleeve hem and cuff', show: shaped, options: [['none', 'Plain hem'], ['elastic', 'Gathered hem'], ['narrow', 'Narrow cuff'], ['wide', 'Wide cuff'], ['frill', 'Frill']] },
  { key: 'toplen', label: 'Top length', show: hasTop, options: [['crop', 'Cropped'], ['empire', 'Under the bust'], ['waist', 'To the waist'], ['hip', 'To the hip'], ['tunic', 'Tunic'], ['dress', 'Shift dress']] },
  { key: 'flare', label: 'Side seams', show: d => hasTop(d) && d.top !== 'corset' && ['hip', 'tunic', 'dress'].includes(d.toplen), options: [['straight', 'Straight'], ['trapeze', 'Flared out']] },
  { key: 'midriff', label: 'Midriff', show: d => hasTop(d) && d.toplen === 'empire', options: [['none', 'No band'], ['band', 'Midriff band']] },
  { key: 'tophem', label: 'Top hem', show: d => hasTop(d) && !hangs(d) && !joined(d), options: [['plain', 'Plain'], ['band', 'Gathered into a band'], ['frill', 'Frill']] },
  { key: 'skirt', label: 'Skirt', options: [['none', 'No skirt'], ['straight', 'Straight'], ['aline', 'A-line'], ['flared', 'Quarter circle'], ['half', 'Half circle'], ['circle', 'Full circle'], ['gore4', 'Four gores'], ['panel', 'Six panels'], ['gored', 'Eight gores'], ['gathered', 'Gathered'], ['tiered', 'Three tiers'], ['yoke', 'Yoke and gathers'], ['godet', 'Godets'], ['wrap', 'Wrap'], ['tulip', 'Tulip']] },
  { key: 'skirtlen', label: 'Skirt length', needs: 'skirt', options: [['peplum', 'Peplum', d => d.top !== 'none' && (strapless(d) || ['waist', 'hip'].includes(d.toplen))], ['mini', 'Mini'], ['knee', 'Knee'], ['midi', 'Midi'], ['maxi', 'Maxi']] },
  { key: 'hem', label: 'Skirt hem', show: d => FRILLED.includes(d.skirt) && d.skirtlen !== 'peplum', options: [['plain', 'Plain'], ['frill', 'Frill']] },
  { key: 'legs', label: 'Trousers', options: [['none', 'No trousers'], ['straight', 'Straight'], ['tapered', 'Tapered'], ['bootcut', 'Bootcut'], ['wide', 'Wide'], ['culottes', 'Flared culottes']] },
  { key: 'leglen', label: 'Trouser length', needs: 'legs', options: [['shorts', 'Shorts'], ['knee', 'Knee'], ['crop', 'Cropped'], ['full', 'Full length']] },
  { key: 'rise', label: 'Trouser waist', needs: 'legs', options: [['natural', 'On the waist'], ['hip', 'On the hips'], ['joined', 'Joined to the top', d => joined({ ...d, rise: 'joined' })]] },
  { key: 'pleat', label: 'Trouser front', needs: 'legs', options: [['flat', 'Flat'], ['pleated', 'Pleated', d => d.waistband !== 'elastic' || joined(d)]] },
  { key: 'leghem', label: 'Trouser hem', needs: 'legs', options: [['plain', 'Plain'], ['cuff', 'Gathered into a cuff']] },
  { key: 'waistband', label: 'Waist finish', show: banded, options: [['none', 'Faced waist'], ['band', 'Straight waistband'], ['shaped', 'Shaped waistband'], ['elastic', 'Elasticated']] },
];
export const DEFAULT_DESIGN = { top: 'fitted', shape: 'darts', collar: 'none', neck: 'round', strap: 'none', sleeve: 'short', cut: 'setin', head: 'plain', full: 'straight', cuff: 'none', toplen: 'waist', skirt: 'aline', skirtlen: 'knee', bustdart: 'side', bustas: 'dart', hem: 'plain', legs: 'none', leglen: 'full', rise: 'natural', waistband: 'none', opening: 'none', yoke: 'none', flare: 'straight', midriff: 'none', tophem: 'plain', pleat: 'flat', leghem: 'plain' };
/** Named garments from the books, each a set of choices to start from. What a preset does not name is the default. */
const NO = { skirt: 'none' };
export const DESIGN_PRESETS = [
  ['Basic blouse', { ...NO, top: 'fitted', sleeve: 'long', cuff: 'narrow', toplen: 'hip', opening: 'button', collar: 'shirt' }],
  ['Shirt', { ...NO, top: 'relaxed', sleeve: 'long', cuff: 'narrow', toplen: 'hip', opening: 'button', collar: 'shirt', yoke: 'back' }],
  ['T-shirt', { ...NO, top: 'relaxed', sleeve: 'short', toplen: 'hip' }],
  ['Cap-sleeved tee', { ...NO, top: 'relaxed', sleeve: 'cap', toplen: 'hip', neck: 'scoop' }],
  ['Tunic', { ...NO, top: 'relaxed', sleeve: 'three', toplen: 'tunic', neck: 'boat' }],
  ['Camisole', { ...NO, top: 'fitted', shape: 'bust', neck: 'cami', strap: 'spaghetti', toplen: 'hip' }],
  ['Slip', { ...NO, top: 'fitted', shape: 'bust', neck: 'camiv', strap: 'spaghetti', toplen: 'dress' }],
  ['Shift dress', { ...NO, top: 'fitted', sleeve: 'none', toplen: 'dress' }],
  ['T-shirt dress', { ...NO, top: 'relaxed', sleeve: 'short', toplen: 'dress' }],
  ['Empire dress', { top: 'fitted', sleeve: 'short', toplen: 'empire', neck: 'scoop', skirt: 'gathered', skirtlen: 'midi' }],
  ['Waisted dress', { top: 'fitted', sleeve: 'short', toplen: 'waist', skirt: 'aline', skirtlen: 'knee' }],
  ['Strap dress', { top: 'corset', neck: 'strapless', strap: 'wide', skirt: 'flared', skirtlen: 'knee' }],
  ['Peplum top', { top: 'fitted', sleeve: 'short', toplen: 'waist', skirt: 'flared', skirtlen: 'peplum' }],
  ['Circular skirt', { top: 'none', skirt: 'circle', skirtlen: 'knee', waistband: 'band' }],
  ['Gored skirt', { top: 'none', skirt: 'gored', skirtlen: 'midi', waistband: 'band' }],
  ['Trapeze dress', { ...NO, top: 'relaxed', sleeve: 'none', toplen: 'dress', flare: 'trapeze' }],
  ['Cowl top', { ...NO, top: 'relaxed', sleeve: 'none', toplen: 'hip', neck: 'cowl' }],
  ['Batwing top', { ...NO, top: 'relaxed', sleeve: 'three', cut: 'batwing', toplen: 'hip', neck: 'boat', tophem: 'band' }],
  ['Tracksuit top', { ...NO, top: 'relaxed', sleeve: 'long', cut: 'dropped', cuff: 'narrow', toplen: 'hip', tophem: 'band', collar: 'stand' }],
  ['Hoodie', { ...NO, top: 'relaxed', sleeve: 'long', cut: 'dropped', cuff: 'narrow', toplen: 'hip', tophem: 'band', collar: 'hood' }],
  ['Tiered skirt', { top: 'none', skirt: 'tiered', skirtlen: 'midi', waistband: 'elastic' }],
  ['Tulip skirt', { top: 'none', skirt: 'tulip', skirtlen: 'knee', waistband: 'band' }],
  ['Trousers', { ...NO, top: 'none', legs: 'straight', waistband: 'band' }],
  ['Jeans', { ...NO, top: 'none', legs: 'tapered', rise: 'hip', waistband: 'shaped' }],
  ['Pull-on trousers', { ...NO, top: 'none', legs: 'wide', waistband: 'elastic' }],
  ['Pleated trousers', { ...NO, top: 'none', legs: 'wide', pleat: 'pleated', waistband: 'band' }],
  ['Tracksuit trousers', { ...NO, top: 'none', legs: 'tapered', waistband: 'elastic', leghem: 'cuff' }],
  ['Jumpsuit', { ...NO, top: 'fitted', sleeve: 'short', toplen: 'waist', legs: 'straight', rise: 'joined' }],
  ['Culottes', { ...NO, top: 'none', legs: 'culottes', leglen: 'knee', waistband: 'band' }],
  ['Shorts', { ...NO, top: 'none', legs: 'straight', leglen: 'shorts', waistband: 'elastic' }],
];
/** Whether a group of options applies to a design. */
export const shown = (g, d) => (g.show ? g.show(d) : !g.needs || d[g.needs] !== 'none');
export function validDesign(d) {
  const out = { ...DEFAULT_DESIGN };
  if (d && OLD_SLEEVE[d.sleeve]) d = { ...d, cuff: 'none', ...OLD_SLEEVE[d.sleeve], ...(d.cuff === 'band' ? { cuff: 'narrow' } : {}) };
  else if (d && d.cuff === 'band') d = { ...d, cuff: 'narrow' };
  for (const g of DESIGN_OPTIONS) if (d && g.options.some(o => o[0] === d[g.key])) out[g.key] = d[g.key];
  // a corset is always in panels with set-in sleeves; only a corset can be strapless
  if (out.top === 'corset') out.cut = 'setin';
  else if (out.neck === 'strapless') out.neck = 'round';
  if (camiOn(out)) { out.sleeve = 'none'; if (out.strap === 'none') out.strap = 'spaghetti'; }
  // each choice must be one that is on offer for the rest of the design
  for (const g of DESIGN_OPTIONS) { const o = g.options.find(o => o[0] === out[g.key]); if (o && o[2] && !o[2](out)) out[g.key] = g.key === 'skirtlen' ? 'mini' : DEFAULT_DESIGN[g.key]; }
  return out;
}
export function designName(d) {
  const lab = (k, v) => DESIGN_OPTIONS.find(g => g.key === k).options.find(o => o[0] === v)[1];
  const what = (opened(d) ? (d.opening === 'double' ? 'double-breasted ' : 'buttoned ') : '') + ((trapeze(d) ? { tunic: 'trapeze tunic', dress: 'trapeze dress', hip: 'swing top' } : { tunic: 'tunic', dress: 'shift dress', empire: 'empire bodice' })[d.toplen] || (d.top === 'corset' ? 'corset' : 'top')), look = sleeveLook(d), len = lab('sleeve', d.sleeve).toLowerCase();
  const sl = !shaped(d) ? len : d.full === 'lantern' ? `${len} lantern` : d.full === 'lower' ? `${len} flounced` : look === 'bishop' && d.sleeve === 'long' ? 'bishop' : look === 'puff' ? `${len} puff` : look === 'flutter' ? `${len} flutter` : look === 'head' ? `${len} gathered` : d.full !== 'straight' ? `${len} flared` : len;
  const neck = d.collar === 'hood' ? 'hooded' : d.collar !== 'none' ? `${lab('collar', d.collar).toLowerCase().replace(/ collar$/, '')}-collar` : `${lab('neck', d.neck).replace(/-neck$/, '')} neck`;
  const top = d.top === 'none' ? '' : camiOn(d) ? `${d.neck === 'camiv' ? 'V-neck ' : ''}${{ dress: 'slip dress', tunic: 'long camisole', empire: 'bra top' }[d.toplen] || 'camisole'}${d.strap === 'wide' ? ' with wide straps' : ''}` : strapless(d) ? (d.strap === 'spaghetti' ? 'Corset with spaghetti straps' : d.strap === 'wide' ? 'Corset with wide straps' : 'Strapless corset') : `${isPrincess(d) && d.top !== 'corset' ? 'princess-seam ' : ''}${neck} ${d.sleeve === 'none' ? 'sleeveless' : sl + '-sleeve'} ${what}${cuffOn(d) ? (d.cuff === 'wide' ? ' with wide cuffs' : ' with cuffs') : ''}`.replace(/(\S+-sleeve)/, d.sleeve !== 'none' && d.cut !== 'setin' ? `${d.cut === 'dropped' ? 'drop-shoulder' : d.cut} $1` : '$1') + (d.midriff === 'band' && d.toplen === 'empire' ? ' with a midriff band' : '') + (hasTop(d) && !hangs(d) && !joined(d) && d.tophem !== 'plain' ? (d.tophem === 'band' ? ' on a band' : ' with a frilled hem') : '');
  const kindS = { tiered: 'tiered', yoke: 'yoked', gathered: 'gathered', godet: 'godet', wrap: 'wrap', tulip: 'tulip', flared: 'flared', half: 'half-circle', circle: 'circle', panel: 'panelled', gored: 'gored', gore4: 'four-gore' }[d.skirt] || lab('skirt', d.skirt).toLowerCase();
  const el = banded(d) && d.waistband === 'elastic' ? 'elastic-waist ' : '';
  const skirt = d.skirt === 'none' ? '' : d.skirtlen === 'peplum' ? `${kindS} peplum` : `${lab('skirtlen', d.skirtlen).toLowerCase()} ${d.legs === 'none' ? el : ''}${kindS} skirt${frilled(d) ? ' with a frill' : ''}`;
  const legs = d.legs === 'none' ? '' : el + (d.pleat === 'pleated' ? 'pleated ' : '') + (d.leglen === 'shorts' ? `${d.legs === 'culottes' ? 'flared' : d.legs} shorts` : `${{ knee: 'knee-length ', crop: 'cropped ', full: '' }[d.leglen]}${d.legs === 'culottes' ? 'culottes' : d.legs + ' trousers'}`) + (d.rise === 'hip' ? ' on the hips' : '') + (d.leghem === 'cuff' ? ' with cuffs' : '');
  if (joined(d)) return `${top.replace(/ top\b/, '')} jumpsuit with ${legs}`.replace(/\s+/g, ' ');
  return [top, skirt, legs].filter(Boolean).join(' and ').replace(/^(.*?) and (.*) and /, '$1, $2 and ').replace(/^(princess-seam) (\w)/, (_, a, c) => `${a} ${c.toLowerCase()}`) || 'Nothing yet';
}

// ---------- the flat sketch ----------
// Front view, centre line x = 0, y runs down; the right half is drawn and mirrored.

const f = v => Math.round(v * 100) / 100;
const NECK = { round: [7, 6], scoop: [9.5, 15], v: [7.5, 17], square: [9, 12], boat: [14, 3.2], sweetheart: [10, 13], cowl: [11.5, 7] };
const SLEEVE = { cap: 6, short: 15, elbow: 32, three: 44, long: 56 };
const SKIRT_LEN = { peplum: 9, mini: 26, knee: 40, midi: 56, maxi: 78 }, LEG_LEN = { shorts: 33, knee: 45, crop: 62, full: 78 };
const WAIST = 42, S = [19, 4], U = [17.5, 21];

function topHalf(d0) {
  const d1 = d0.collar && d0.collar !== 'none' ? { ...d0, neck: 'round' } : d0, cam = camiOn(d1), d = !cam && (!NECK[d1.neck] || (d1.neck === 'cowl' && !cowlOn(d1))) ? { ...d1, neck: 'round' } : d1, [w, dp] = NECK[d.neck] || [9, 13.5], wx = d.top === 'relaxed' ? 17.5 : 14, hx = d.top === 'relaxed' ? 18.5 : 17;
  const neck = { round: `M0 ${dp}Q${w} ${dp} ${w} 0`, scoop: `M0 ${dp}C${f(w * 0.9)} ${dp} ${w} ${f(dp * 0.5)} ${w} 0`, v: `M0 ${dp}L${w} 0`, square: `M0 ${dp}L${f(w - 0.4)} ${dp}L${w} 0`, boat: `M0 ${dp}Q${f(w * 0.5)} ${dp} ${w} 0`, cowl: `M0 ${dp}Q${f(w * 0.55)} ${f(dp + 0.5)} ${w} 0`, sweetheart: `M0 ${dp}Q${f(w * 0.45)} ${f(dp * 0.2)} ${f(w * 0.9)} ${f(dp * 0.68)}L${w} 0` }[d.neck];
  const long = { tunic: [hx + 1.5, 70], dress: [hx + 4, 84] }[d.toplen];
  const short = { crop: 34, empire: 30 }[d.toplen];
  const side0 = short ? `C${U[0]} 26 ${f(wx + 1.5)} ${short - 4} ${f(wx + 1)} ${short}` : `C${U[0]} 28 ${wx} 34 ${wx} ${WAIST}` + (d.toplen === 'hip' || long ? `C${wx} 48 ${hx} 52 ${hx} 58` : '') + (long ? `L${long[0]} ${long[1]}` : '');
  let end = short ? [wx + 1, short] : long || (d.toplen === 'hip' ? [hx, 58] : [wx, WAIST]);
  let side = side0;
  if (trapeze(d)) { end = [f(U[0] + (end[1] - U[1]) * 0.24), end[1]]; side = `Q${U[0]} ${f(U[1] + 6)} ${end[0]} ${end[1]}`; }
  const camTop = d.neck === 'camiv' ? 'M0 19L8.6 12L10 12' : 'M0 13.6Q5 13.4 8.6 12L10 12';
  const outline = `${cam ? `${camTop}Q15 13 ${U[0]} ${U[1]}` : `${neck}L${S[0]} ${S[1]}Q15.5 13 ${U[0]} ${U[1]}`}${side}Q${f(end[0] / 2)} ${f(end[1] + 1.2)} 0 ${f(end[1] + 1.2)}`;
  const back = `M0 2.5Q${f(w * 0.6)} 2.5 ${w} 0`;
  const dartLines = [];
  if (d.yoke === 'both' && openable(d) && !opened(d)) dartLines.push(`M${dp > 9 ? f(w) : 0} 9.5L16.5 9.5`);
  if (bustMove(d)) {
    // the bust dart, as a line from the edge it opens in towards the bust point; gathers as three short ones
    const from = { side: [U[0] - 0.5, 26.5], shoulder: [(w + S[0]) / 2, S[1] / 2], armhole: [16.3, 13.5], neck: [w * 0.8, dp * 0.45], waist: [wx * 0.55, end[1] + 0.6] }[d.bustdart] || [U[0] - 0.5, 26.5];
    const bp = [9.2, 21.5], dx = bp[0] - from[0], dy = bp[1] - from[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
    if (bustGathers(d)) for (const k of [-1.6, 0, 1.6]) dartLines.push(`M${f(from[0] - uy * k + ux * 0.6)} ${f(from[1] + ux * k + uy * 0.6)}l${f(ux * 3.4)} ${f(uy * 3.4)}`);
    else dartLines.push(`M${f(from[0])} ${f(from[1])}L${f(from[0] + ux * (l - 2.5))} ${f(from[1] + uy * (l - 2.5))}`);
  }
  if (d.neck === 'cowl' && !cam) dartLines.push(`M1 ${f(dp + 3.2)}Q${f(w * 0.6)} ${f(dp + 4.6)} ${f(w + 1)} 2.6`, `M1.5 ${f(dp + 7)}Q${f(w * 0.7)} ${f(dp + 8.6)} ${f(w + 2.6)} 4.2`);
  if (!hangs(d) && !joined(d) && d.tophem === 'band') { dartLines.push(`M0 ${f(end[1] - 1.8)}Q${f(end[0] / 2)} ${f(end[1] - 1.8)} ${f(end[0] - 0.4)} ${f(end[1] - 3)}`); for (let i = 0; i < 4; i++) dartLines.push(`M${f(end[0] * (0.16 + i * 0.22))} ${f(end[1] - 3)}l.3-3`); }
  if (!hangs(d) && !joined(d) && d.tophem === 'frill') { dartLines.push(`M${end[0]} ${end[1]}L${f(end[0] + 2)} ${f(end[1] + 6)}Q${f(end[0] / 2)} ${f(end[1] + 8)} 0 ${f(end[1] + 8)}`); for (let i = 0; i < 4; i++) dartLines.push(`M${f(end[0] * (0.16 + i * 0.22))} ${f(end[1] + 2.2)}l.3 2.6`); }
  const lines = isPrincess(d) ? [`${d.top !== 'corset' && d.shape === 'princessA' ? 'M16.2 12.5C13 14 10 16.5 9 21' : `M${f((w + S[0]) / 2)} ${f(S[1] / 2)}C${f((w + S[0]) / 2 - 2)} 12 9.5 15 9 21`}C8.6 28 ${f(wx * 0.52)} 34 ${f(wx * 0.52)} ${Math.min(WAIST, end[1])}` + (end[1] > WAIST ? `L${f(end[0] * 0.5)} ${f(end[1] + 0.6)}` : '')] : dartLines;
  if (cam) return { outline, back: null, lines: [d.strap === 'wide' ? 'M8 12L7 .6L10.4 1.4L10.6 12' : 'M9.3 12L8.6 .5'], neckTop: d.neck === 'camiv' ? 19 : 13.6, endY: end[1] };
  return { outline, back, lines, neckTop: neck.match(/^M0 ([\d.]+)/)[1], endY: end[1] };
}
function sleeveHalf(d) {
  const kind = sleeveLook(d); if (kind === 'none') return null;
  const a = 20 * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a), px = -dy, py = dx, L = SLEEVE[d.sleeve] - (kind === 'bishop' ? 2 : 0);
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
  const cuffLine = cuffOn(d), cl = d.cuff === 'wide' ? 4.5 : 2.2;
  const w = kind === 'flare' ? 22 : kind === 'flutter' ? 20 : kind === 'short' ? 13 : kind === 'elbow' ? 10.5 : kind === 'three' ? 9 : 8;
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
  // dolman and batwing: the underarm seam runs into the side seam lower down
  const wing = { dolman: [16.6, 30], batwing: [14.6, 39] }[d.cut], lines = cuffLine ? [`M${f(O[0] - dx * cl)} ${f(O[1] - dy * cl)}L${f(I[0] - dx * cl)} ${f(I[1] - dy * cl)}`] : [];
  if (d.cut === 'dropped') lines.push(`M${f(S[0] + dx * 5)} ${f(S[1] + dy * 5)}Q${f(S[0] + dx * 5 + px * 6)} ${f(S[1] + dy * 5 + py * 6 - 1)} ${f(U[0] + 0.4)} ${f(U[1] + 2.5)}`);
  const frill = shaped(d) && d.cuff === 'frill' ? `M${f(O[0])} ${f(O[1])}L${f(O[0] + dx * 4.5 - px * 1.6)} ${f(O[1] + dy * 4.5 - py * 1.6)}L${f(I[0] + dx * 4.5 + px * 1.6)} ${f(I[1] + dy * 4.5 + py * 1.6)}L${f(I[0])} ${f(I[1])}Z` : '';
  return { shape: `M${S[0]} ${S[1]}L${f(O[0])} ${f(O[1])}L${f(I[0])} ${f(I[1])}${wing ? `Q${f(Math.min(I[0], U[0] + 3))} ${f(Math.max(wing[1] - 2, U[1] + 2))} ${wing[0]} ${wing[1]}` : ''}L${U[0]} ${U[1]}Z${frill}`, lines };
}
function legsHalf(d) {
  const hip = d.rise === 'hip', y0 = WAIST + (hip ? 5 : 0), wx = hip ? 15.8 : 14, y1 = WAIST + LEG_LEN[d.leglen], yh = WAIST + 16, yc = WAIST + 25, yk = WAIST + 46, yf = WAIST + 78;
  const [cx, kw, bw] = { straight: [9.3, 5.6, 5.2], tapered: [9.3, 5, 3.7], bootcut: [9.3, 4.7, 6.6], wide: [10.2, 8, 8.8], culottes: [12.5, 10.5, 12.5] }[d.legs] || [9.3, 5.6, 5.2];
  const outer = y => (y <= yk ? lerp(17.5, cx + kw, (y - yh) / (yk - yh)) : lerp(cx + kw, cx + bw, (y - yk) / (yf - yk)));
  const inner = y => Math.max(0.7, y <= yk ? lerp(0.8, cx - kw, (y - yc) / (yk - yc)) : lerp(cx - kw, cx - bw, (y - yk) / (yf - yk)));
  const outline = `M0 ${y0}L${wx} ${y0}C${f(wx + 2.5)} ${f(y0 + 4)} 17.5 ${WAIST + 10} 17.5 ${yh}${y1 > yk ? `L${f(cx + kw)} ${yk}` : ''}L${f(outer(y1))} ${y1}L${f(inner(y1))} ${f(y1 + 0.6)}${y1 > yk ? `L${f(cx - kw)} ${yk}` : ''}L0.8 ${yc}L0 ${f(yc - 1.6)}`;
  const lines = [`M0 ${y0}L0 ${f(yc - 1.6)}`, ...waistLines(d, y0, wx)];
  if (d.pleat === 'pleated') lines.push(`M${f(wx * 0.42)} ${f(y0 + (banded(d) && d.waistband !== 'none' ? 2.4 : 0))}l.5 8`, `M${f(wx * 0.62)} ${f(y0 + (banded(d) && d.waistband !== 'none' ? 2.4 : 0))}l.4 6.5`);
  if (d.leghem === 'cuff') lines.push(`M${f(inner(y1 - 3))} ${f(y1 - 2.6)}L${f(outer(y1 - 3))} ${f(y1 - 3)}`, `M${f(lerp(inner(y1), outer(y1), 0.3))} ${f(y1 - 3.4)}l-.2-3`, `M${f(lerp(inner(y1), outer(y1), 0.65))} ${f(y1 - 3.5)}l.2-3`);
  return { outline, lines, y0 };
}
/** How the waist is finished, drawn on a skirt or trousers whose waist is wx wide at height y0. */
function waistLines(d, y0, wx) {
  if (!banded(d) || d.waistband === 'none') return [];
  const out = [`M0 ${f(y0 + 2.4)}${d.waistband === 'shaped' ? `Q${f(wx / 2)} ${f(y0 + 3.4)}` : 'L'}${f(wx + 0.9)} ${f(y0 + 2.4)}`];
  if (d.waistband === 'elastic') for (let i = 0; i < 5; i++) out.push(`M${f(wx * (0.12 + i * 0.19))} ${f(y0 + 0.5)}l0 1.5`, `M${f(wx * (0.2 + i * 0.19))} ${f(y0 + 2.9)}l.3 2.6`);
  return out;
}
function skirtHalf(d) {
  const fr = frilled(d), len = SKIRT_LEN[d.skirtlen] - (fr ? 8 : 0), y1 = WAIST + len, ww = 14, k = d.skirt, lines = d.legs === 'none' ? waistLines(d, WAIST, ww) : [];
  let side, hx, hem;
  if (k === 'godet') {
    hx = 16.5 + len * 0.12; const g0 = y1 - Math.min(18, len * 0.42);
    side = `C17.5 ${WAIST + 7} 17.5 ${WAIST + 16} 16.5 ${f(g0)}L${f(hx)} ${y1}`;
    hem = `L${f(hx - 3)} ${f(y1 + 1.2)}L${f(hx - 6)} ${y1}L11 ${f(y1 + 1.4)}L8.2 ${f(y1 + 1.4)}L5.2 ${y1}L0 ${f(y1 + 0.8)}`;
    lines.push(`M${f(hx - 3)} ${f(y1 + 1.2)}L16.5 ${f(g0)}`, `M11 ${f(y1 + 1.4)}L9.6 ${f(g0)}L8.2 ${f(y1 + 1.4)}`);
  }
  else if (k === 'straight' || k === 'panel') { hx = 16.5; side = `C17.5 ${WAIST + 7} 17.5 ${WAIST + 16} ${hx} ${y1}`; if (k === 'panel') lines.push(`M5.4 ${WAIST}Q6.4 ${WAIST + 14} 6 ${f(y1 + 1.2)}`); }
  else if (k === 'aline' || WRAPS.includes(k) || k === 'gored' || k === 'gore4') {
    hx = 17 + len * (k === 'gored' ? 0.32 : 0.2); side = `C17 ${WAIST + 6} ${f(17.5 + len * 0.05)} ${WAIST + 16} ${f(hx)} ${y1}`;
    if (k === 'gore4') lines.push(`M0 ${WAIST}L0 ${f(y1 + 1.6)}`);
    if (k === 'gored') lines.push(`M0 ${WAIST}L0 ${f(y1 + 1.6)}`, `M7 ${WAIST}Q8.6 ${WAIST + 14} ${f(hx * 0.52)} ${f(y1 + 1.3)}`);
  }
  else if (RINGS[k]) {
    hx = ww + len * { flared: 0.52, half: 0.82, circle: 1.15 }[k]; side = `Q${f(ww + len * 0.2)} ${f(WAIST + len * 0.45)} ${f(hx)} ${f(y1 - 2)}`;
    const n = { flared: 3, half: 4, circle: 5 }[k], sw = hx / n; hem = ''; for (let i = 0; i < n; i++) hem += `Q${f(hx - sw * (i + 0.5))} ${f(y1 + (i % 2 ? -1.5 : 3.5))} ${f(hx - sw * (i + 1))} ${f(y1 + (i === n - 1 ? 1.5 : 0))}`;
    lines.push(`M${f(ww * 0.55)} ${WAIST + 2}Q${f(hx * 0.5)} ${f(WAIST + len * 0.5)} ${f(hx * 0.66)} ${f(y1 - 1)}`, `M${f(ww * 0.15)} ${WAIST + 2}Q${f(hx * 0.2)} ${f(WAIST + len * 0.5)} ${f(hx * 0.33)} ${f(y1 - 1)}`);
  }
  else {
    const yoke = k === 'yoke', y0 = yoke ? WAIST + 9 : WAIST, x0 = yoke ? 16.6 : ww;
    hx = 19 + len * 0.26; hem = `Q${f(hx * 0.8)} ${f(y1 + 2.6)} ${f(hx * 0.6)} ${f(y1 + 0.6)}Q${f(hx * 0.4)} ${f(y1 - 0.6)} ${f(hx * 0.25)} ${f(y1 + 1.4)}Q${f(hx * 0.1)} ${f(y1 + 2.2)} 0 ${f(y1 + 1.2)}`;
    side = (yoke ? `Q17 ${WAIST + 5} ${x0} ${y0}` : '') + `C${f(x0 + 4)} ${f(y0 + 3)} ${f(hx - 1)} ${f(y0 + (y1 - y0) * 0.5)} ${f(hx)} ${f(y1)}`;
    if (yoke) lines.push(`M0 ${f(y0 + 1)}Q${f(x0 / 2)} ${f(y0 + 1)} ${x0} ${y0}`);
    if (k === 'tiered') for (const t of [1 / 3, 2 / 3]) { const yy = WAIST + len * t, xx = lerp(x0 + 3.4, hx, t); lines.push(`M0 ${f(yy + 1.2)}Q${f(xx / 2)} ${f(yy + 1.4)} ${f(xx)} ${f(yy)}`); for (let i = 0; i < 4; i++) lines.push(`M${f(xx * (0.14 + i * 0.22))} ${f(yy + 1.6)}l.3 2.8`); }
    for (let i = 0; i < 5; i++) { const x = x0 * (0.12 + i * 0.19), yy = y0 + (yoke ? 1 - i * 0.2 : 0); lines.push(`M${f(x)} ${f(yy + 0.4)}Q${f(x * 1.08)} ${f(yy + 4)} ${f(x * 1.18)} ${f(yy + (i % 2 ? 9 : 6))}`); }
    lines.push(`M${f(hx * 0.6)} ${f(y1 + 0.6)}Q${f(x0 * 0.9)} ${f(y1 - len * 0.3)} ${f(x0 * 0.85)} ${f(y0 + 10)}`, `M${f(hx * 0.25)} ${f(y1 + 1.4)}Q${f(x0 * 0.3)} ${f(y1 - len * 0.3)} ${f(x0 * 0.3)} ${f(y0 + 12)}`);
  }
  hem = hem || `Q${f(hx / 2)} ${f(y1 + 1.6)} 0 ${f(y1 + 1.6)}`;
  const solo = k === 'tulip' ? [`M-5 ${WAIST}Q-7 ${f(y1 - 10)} ${f(hx * 0.3)} ${f(y1 + 1.5)}`] : k === 'wrap' ? [`M-5 ${WAIST}L-7.5 ${f(y1 + 1.2)}`, `M-5 ${WAIST + 0.6}q-3.5 1.5 -5 6M-5 ${WAIST + 0.6}q-.5 3.5 -2.2 7.5`] : [];
  let frill = null;
  if (fr) { frill = `M${f(hx)} ${y1}L${f(hx + 2.4)} ${f(y1 + 8)}Q${f(hx / 2)} ${f(y1 + 10)} 0 ${f(y1 + 10)}`; for (let i = 0; i < 6; i++) lines.push(`M${f(hx * (0.08 + i * 0.17))} ${f(y1 + 2.6)}l.4 3`); }
  return { outline: `M0 ${WAIST}L${ww} ${WAIST}${side}${hem}`, lines, solo, frill, y1 };
}
const both = inner => `<g>${inner}</g><g transform="scale(-1 1)">${inner}</g>`;

/** The flat as SVG markup. `figure` adds a faint fashion figure behind it. */
export function sketch(d, { figure = false } = {}) {
  let h = '';
  if (figure) h += '<g class="sk-fig"><ellipse cx="0" cy="-17" rx="6" ry="7.6"/>' + both('<path d="M3 -9.800C3 -4 4 -1.500 19 4C24 6 25 12 26 24L30.500 50L33.500 66M21 22L20.500 30C19 36 14.500 38 14.500 43C14.500 50 18.500 54 18 62L13.500 96L11.500 124M0.800 62L3.500 96L5.500 124"/>') + '</g>';
  if (d.legs !== 'none') { const l = legsHalf(d); h += both(`<path class="sk-fill" d="${l.outline}L0 ${l.y0}Z"/><path class="sk-line" d="${l.outline}"/>${l.lines.map(x => `<path class="sk-thin" d="${x}"/>`).join('')}`); }
  const mid = d.midriff === 'band' && d.toplen === 'empire' && hasTop(d), lift = d.skirt !== 'none' && d.toplen === 'empire' && hasTop(d) && !mid;
  if (lift) h += '<g transform="translate(0 -12)">';
  if (d.skirt !== 'none') { const s = skirtHalf(d); if (s.frill) h += both(`<path class="sk-fill" d="${s.frill}L0 ${s.y1}Z"/><path class="sk-line" d="${s.frill}"/>`); h += both(`<path class="sk-fill" d="${s.outline}L0 ${WAIST}Z"/><path class="sk-line" d="${s.outline}"/>${s.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`) + s.solo.map(l => `<path class="sk-thin" d="${l}"/>`).join(''); }
  if (lift) h += '</g>';
  if (strapless(d)) {
    const o = 'M0 15.5Q4.5 12.5 9 13L14.6 18.5C15 27 13.2 34 13.6 42L15.2 50Q8 52.5 0 56.5';
    h += both(`<path class="sk-fill" d="${o}Z"/><path class="sk-line" d="${o}"/><path class="sk-thin" d="M9 13C9.6 23 6.8 34 7.6 53.2"/>${d.strap === 'spaghetti' ? '<path class="sk-line" d="M9.3 13L8.6 0.4"/>' : d.strap === 'wide' ? '<path class="sk-fill sk-line" d="M9 13L7.2 0L10.6 1.2L12.4 16.3Z"/>' : ''}`);
  } else if (d.top !== 'none') {
    const sl = sleeveHalf(d), t = topHalf(d);
    if (mid) { const o = `M0 31L${d.top === 'relaxed' ? 18 : 14.8} 29.6L${d.top === 'relaxed' ? 15.5 : 14} ${WAIST}Q7 ${WAIST + 1} 0 ${WAIST + 1}`; h += both(`<path class="sk-fill" d="${o}Z"/><path class="sk-line" d="${o}"/>`); }
    if (sl) h += both(`<path class="sk-fill sk-line" d="${sl.shape}"/>${sl.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`);
    h += both(`${t.back ? `<path class="sk-back" d="${t.back}L${S[0]} ${S[1]}L0 6Z"/><path class="sk-thin" d="${t.back}"/>` : ''}<path class="sk-fill" d="${t.outline}L0 ${t.neckTop}Z"/><path class="sk-line" d="${t.outline}"/>${t.lines.map(l => `<path class="sk-thin" d="${l}"/>`).join('')}`);
    // raglan: a seam from the neck to the underarm; kimono: no armhole seam at all
    if (sl && d.cut === 'raglan') h += both(`<path class="sk-fill" d="M17.9 5.2L20.2 4.9L18.9 20.2L16.9 19.4Q14.9 13 17.9 5.2Z"/><path class="sk-thin" d="M${f((NECK[d.collar !== 'none' ? 'round' : d.neck] || NECK.round)[0] + 1.6)} 0.6Q15 9 ${U[0]} ${U[1]}"/>`);
    if (sl && kimonoCut(d)) h += both('<path class="sk-fill" d="M17.9 5.2L20.2 4.9L18.9 20.2L16.9 19.4Q14.9 13 17.9 5.2Z"/>');
    const up = { stand: 3.2, mandarin: 3.2, funnel: 7 }[d.collar];
    if (opened(d)) {
      // the edge of the upper front, and its buttons
      const x = d.opening === 'double' ? 4.6 : 1.4, y0 = +t.neckTop + (d.opening === 'double' ? -1.2 : 0.4), y1 = t.endY + 1, n = Math.max(2, Math.round((y1 - y0) / 9)), cols = d.opening === 'double' ? [-2.6, 2.6] : [0];
      h += `<path class="sk-thin" d="M${x} ${f(y0)}L${x} ${f(y1)}"/>`;
      for (let i = 0; i < n; i++) for (const bx of cols) h += `<circle class="sk-thin" cx="${bx}" cy="${f(y0 + 2.5 + (y1 - y0 - 5) * i / (n - 1))}" r=".7"/>`;
    }
    if (d.collar === 'hood') h += both('<path class="sk-fill sk-line" d="M0 -27C9.5 -27 12 -18 11.2 -9C10.8 -3 9 0 7 0L5 5.6Q7.4 -5 7 -13C6.6 -20.5 3.4 -23.4 0 -23.4Z"/>');
    if (d.collar === 'shirt') h += both('<path class="sk-fill sk-line" d="M.9 5.4Q5 4.6 6.8 -2.6Q7.8 -1.4 8.2 1.2L5.4 10.2Z"/>');
    if (d.collar === 'peterpan') h += both('<path class="sk-fill sk-line" d="M.5 6.3Q7 6 7 0L10.6 1.4Q11.8 8.5 5.4 12.6Q1.6 11.6 .5 6.3Z"/>');
    if (up) { const x0 = d.collar === 'mandarin' ? 0.9 : 0; h += both(`<path class="sk-fill sk-line" d="M${x0} 6Q7 6 7 0L${f(7 - up * 0.16)} ${-up}Q${f(6.6 - up * 0.1)} ${f(6 - up)} ${x0 + (x0 ? 0.8 : 0)} ${f(6 - up)}${x0 ? `Q${x0} ${f(6 - up)} ${x0} ${f(6.8 - up)}` : ''}Z"/>`); }
  }
  return h;
}
/** A small picture of one option: the part of the flat that the option changes. */
export function thumb(d, key, value) {
  const t = { ...d, [key]: value };
  if (t.top !== 'corset' && t.neck === 'strapless') t.neck = 'round';
  let box = '-34 -8 68 76';
  const LEGK = ['legs', 'leglen', 'rise', 'pleat', 'leghem'];
  if (!LEGK.includes(key) && key !== 'waistband') t.legs = 'none';
  if (key === 'rise' && value === 'joined') { t.skirt = 'none'; t.sleeve = 'none'; t.toplen = 'waist'; if (t.legs === 'none') t.legs = 'straight'; box = '-36 -6 72 130'; }
  else if (LEGK.includes(key)) { t.top = 'none'; t.skirt = 'none'; if (key === 'legs') t.leglen = 'full'; else if (t.legs === 'none') t.legs = 'straight'; box = '-36 38 72 86'; }
  else if (key === 'waistband') { t.top = 'none'; if (t.legs !== 'none') t.skirt = 'none'; else if (t.skirt === 'none') t.skirt = 'aline'; box = '-21 38 42 24'; }
  else if (key === 'tophem' || key === 'midriff' || key === 'flare') { t.skirt = 'none'; t.sleeve = 'none'; box = key === 'flare' ? '-40 -6 80 100' : '-24 -5 48 72'; }
  else if (key === 'opening' || key === 'yoke') { t.skirt = 'none'; t.sleeve = 'none'; box = '-24 -5 48 68'; }
  else if (key === 'bustdart' || key === 'bustas') { t.sleeve = 'none'; t.skirt = 'none'; t.neck = 'round'; t.collar = 'none'; if (key === 'bustas' && !['shoulder', 'neck', 'waist'].includes(t.bustdart)) t.bustdart = 'shoulder'; t.toplen = 'waist'; box = '-21 -4 42 34'; }
  else if (key === 'strap') { t.skirt = 'none'; box = '-21 -5 42 30'; }
  else if (key === 'neck') { t.sleeve = 'none'; t.skirt = 'none'; t.toplen = 'waist'; box = '-21 -5 42 30'; }
  else if (key === 'collar') { t.sleeve = 'none'; t.skirt = 'none'; t.toplen = 'waist'; box = value === 'hood' ? '-27 -29 54 50' : '-21 -10 42 30'; }
  else if (key === 'cut') { t.skirt = 'none'; t.toplen = 'waist'; box = '-4 -6 44 50'; }
  else if (key === 'cuff' || key === 'head' || key === 'full') { t.skirt = 'none'; t.toplen = 'waist'; if (key === 'head') { t.sleeve = 'short'; t.full = 'straight'; t.cuff = 'none'; } box = '2 -6 44 66'; }
  else if (key === 'shape') { t.sleeve = 'none'; t.skirt = 'none'; t.neck = 'round'; box = '-24 -5 48 68'; }
  else if (key === 'sleeve') { t.skirt = 'none'; t.neck = 'round'; t.toplen = 'waist'; box = '2 -6 44 66'; }
  else if (key === 'top' || key === 'toplen') { t.skirt = 'none'; if (t.top === 'none' && key === 'toplen') t.top = 'fitted'; box = key === 'toplen' ? '-46 -6 92 96' : '-36 -6 72 68'; }
  else { t.top = 'none'; if (key === 'skirt') t.skirtlen = 'knee'; else if (t.skirt === 'none') t.skirt = 'aline'; box = key === 'skirt' ? '-40 38 80 50' : '-58 38 116 88'; }
  const empty = (key === 'top' || key === 'skirt' || key === 'legs') && value === 'none';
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
/** A pair of shoulder straps, sw wide, from `front` cm below the shoulder on the front to `back` cm below it on the back, xf from the centre. */
function strapPair(m, sw, front, back, xf, joinOf) {
  const L = front + back + 2, xs = (m.neck / (2 * Math.PI) + 1.2 + m.shoulderWidth / 2 - 1.5) / 2, straps = [], joins = [];
  for (const left of [true, false]) {
    const S = piece(left ? 'Left strap' : 'Right strap', PIECE_COLORS[6], [{ k: 'back', x: -sw / 2, y: 0, en: 'back end' }, { k: 'a', x: sw / 2, y: 0, en: 'strap edge' }, { k: 'front', x: sw / 2, y: L, en: 'front end' }, { k: 'b', x: -sw / 2, y: L, en: 'strap edge' }],
      { placement: place(left ? 'shoulder-left' : 'shoulder-right', { du: r2((left ? 1 : -1) * (xf - xs)), dv: r2((front - back) / 2), offset: 1.5 }) });
    straps.push(S); joins.push(...joinOf(left, S));
  }
  twins(straps[0], straps[1]);
  return { straps, joins };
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
      const yb = measures(m).bustLevel, xf = Math.abs(CF.piece.pts.find(q => q.id === CF.ids.prR).x) + sw / 2;
      const sp = strapPair(m, sw, yb - 9.5, yb, xf, (left, S) => { const SF = left ? SFl : SFr, SB = left ? SBl : SBr; return [[ref(S, 'front'), { p: SF.piece.id, e: tabEdge(SF, sw) }], [ref(S, 'back'), { p: SB.piece.id, e: tabEdge(SB, sw) }]]; });
      straps.push(...sp.straps); strapJoin.push(...sp.joins);
    }
    return {
      pieces: [CF, SFl, SFr, CB, SBl, SBr, ...straps], arm: null, hem: { drop: c.drop },
      join: [...strapJoin, [ref(CF, 'prR'), ref(SFl, 'pr'), true], [ref(CF, 'prL'), ref(SFr, 'pr'), true], [ref(SFl, 'side'), ref(SBl, 'side')], [ref(SFr, 'side'), ref(SBr, 'side')], [ref(CB, 'prL'), ref(SBl, 'pr'), true], [ref(CB, 'prR'), ref(SBr, 'pr'), true]],
      hemF: [ref(SFr, 'hem'), ref(CF, 'hemR'), ref(SFl, 'hem')], hemB: [ref(SBl, 'hem'), ref(CB, 'hemR'), ref(SBr, 'hem')],
    };
  }
  const cutK = d.sleeve === 'none' ? 'setin' : d.cut, arm0 = Math.max(12, m.armLength - 14);
  const kim = cutK in KIM ? (t => ({ below: arm0 * t, half: 17 - 4 * t, deep: KIM[cutK] }))({ cap: 0.05, short: 0.2, elbow: 0.55, three: 0.78, long: 1 }[d.sleeve] ?? 0.2) : null;
  const b = bodice(m, { easy: d.top === 'relaxed', neck: d.collar !== 'none' ? 'round' : d.neck, length: d.toplen, shape: d.top === 'corset' ? 'princess' : d.shape === 'princessA' && !isPrincess(d) ? 'darts' : d.shape, close: d.top === 'corset', splitNeck: d.collar !== 'none', raglan: cutK === 'raglan', kimono: kim, bust: bustMove(d) ? { at: d.bustdart, gathers: bustGathers(d) } : null,
    cami: camiOn(d) ? { w: d.strap === 'wide' ? 4 : 1, v: d.neck === 'camiv' } : null, lap: opened(d) ? (d.opening === 'double' ? 6 : 1.5) : 0, dropSh: cutK === 'dropped' ? 5 : 0, trapeze: trapeze(d), cowl: cowlOn(d) });
  if (b.panels) {
    const CF = made('Centre front', PIECE_COLORS[0], b.panels.cf, { ...onFold, placement: place('torso-front') }), CB = made('Centre back', PIECE_COLORS[1], b.panels.cb, { ...onFold, placement: place('torso-back') });
    const SFl = seat(made('Left side front', PIECE_COLORS[4], b.panels.sf(1)), 'torso-front'), SFr = seat(made('Right side front', PIECE_COLORS[4], b.panels.sf(-1)), 'torso-front');
    const SBl = seat(made('Left side back', PIECE_COLORS[5], b.panels.sb(-1)), 'torso-back'), SBr = seat(made('Right side back', PIECE_COLORS[5], b.panels.sb(1)), 'torso-back');
    twins(SFl, SFr); twins(SBl, SBr);
    return {
      pieces: [CF, SFl, SFr, CB, SBl, SBr], armhole: b.armhole, hem: b.hem,
      join: [[ref(CF, 'shR'), ref(CB, 'shL')], [ref(CF, 'shL'), ref(CB, 'shR')], ...(b.fromArm ? [] : [[ref(SFl, 'sh'), ref(SBl, 'sh')], [ref(SFr, 'sh'), ref(SBr, 'sh')]]),
        [ref(SFl, 'side'), ref(SBl, 'side')], [ref(SFr, 'side'), ref(SBr, 'side')],
        [ref(CF, 'prR'), ref(SFl, 'pr'), true], [ref(CF, 'prL'), ref(SFr, 'pr'), true], [ref(CB, 'prL'), ref(SBl, 'pr'), true], [ref(CB, 'prR'), ref(SBr, 'pr'), true]],
      // (with the seams from the armhole, each armhole is in two parts: the side panel's below, the centre panel's above)
      arm: b.fromArm ? { L: { f: ref(SFl, 'arm'), fx: ref(CF, 'armR'), b: ref(CB, 'armL'), bx: ref(SBl, 'arm') }, R: { f: ref(SFr, 'arm'), fx: ref(CF, 'armL'), b: ref(CB, 'armR'), bx: ref(SBr, 'arm') } }
        : { L: { f: ref(SFl, 'arm'), b: ref(SBl, 'arm') }, R: { f: ref(SFr, 'arm'), b: ref(SBr, 'arm') } },
      hemF: [ref(SFr, 'hem'), ref(CF, 'hemR'), ref(SFl, 'hem')], hemB: [ref(SBl, 'hem'), ref(CB, 'hemR'), ref(SBr, 'hem')],
      neck: [ref(CF, 'neckL'), ref(CB, 'neckL'), ref(CF, 'neckR')],
    };
  }
  const F = made('Front', PIECE_COLORS[0], b.front, { ...onFold, placement: place('torso-front', b.kimono ? { arm: b.kimono.f.map(r2) } : {}) });
  const B = made('Back', PIECE_COLORS[1], b.back, { ...onFold, placement: place('torso-back', b.kimono ? { arm: b.kimono.b.map(r2) } : {}) });
  if (b.cami) {
    // (the pieces start below the shoulder, so they are put on that much lower)
    for (const P of [F, B]) P.piece.placement.dv = -r2(bounds(P.piece).y0);
    // straps over the shoulders, from the front to the back
    const sw = d.strap === 'wide' ? 4 : 1, { straps, joins } = strapPair(m, sw, b.cami.front, b.cami.back, b.cami.xf, (left, S) => [[ref(S, 'front'), ref(F, left ? 'tabR' : 'tabL')], [ref(S, 'back'), ref(B, left ? 'tabL' : 'tabR')]]);
    return { pieces: [F, B, ...straps], armhole: b.armhole, hem: b.hem, arm: null, hemF: [ref(F, 'hemR')], hemB: [ref(B, 'hemR')], join: [...joins, [ref(F, 'sideR'), ref(B, 'sideL')], [ref(F, 'sideL'), ref(B, 'sideR')]] };
  }
  if (b.fronts) {
    // two fronts that overlap down the centre: the upper one is the wearer's right
    const FL = seat(made('Left front', PIECE_COLORS[0], b.fronts(1)), 'torso-front'), FR = seat(made('Right front', PIECE_COLORS[3], b.fronts(-1)), 'torso-front', { offset: 4.4 });
    twins(FL, FR);
    if (b.gathered) for (const P of [FL, FR]) { const id = P.ids[b.gathered.key], e = edges(P.piece).find(x => x.id === id), q = P.piece.pts.find(x => x.id === id); if (e && q) q.g = r2(Math.max(0.3, (e.length - b.gathered.w) / e.length)); }
    const sgl = b.gathered?.key === 'sh', hasLap = FL.ids.lapHem !== undefined;
    return {
      pieces: [FL, FR, B], armhole: b.armhole, hem: b.hem,
      join: [[ref(FL, 'sh'), ref(B, 'shL'), sgl], [ref(FR, 'sh'), ref(B, 'shR'), sgl], [ref(FL, 'side'), ref(B, 'sideL')], [ref(FR, 'side'), ref(B, 'sideR')], [ref(FL, 'lap'), ref(FR, 'lap')], ...(hasLap ? [[ref(FL, 'lapHem'), ref(FR, 'lapHem')]] : [])],
      arm: { L: { f: ref(FL, 'arm'), b: ref(B, 'armL') }, R: { f: ref(FR, 'arm'), b: ref(B, 'armR') } },
      hemF: hasLap ? [ref(FR, 'hem'), ref(FL, 'lapHem'), ref(FL, 'hem')] : [ref(FR, 'hem'), ref(FL, 'hem')], hemB: [ref(B, 'hemR')],
      neck: [{ ...ref(FR, 'neck'), rev: false }, ref(B, 'neckL'), ref(FL, 'neck')],
    };
  }
  if (b.gathered) {
    // the bust dart as gathers: the edge it was moved to is that much longer, and is drawn in to the length it had
    const ids = [...new Set([F.ids[b.gathered.key + 'R'], F.ids[b.gathered.key + 'L']].filter(Boolean))];
    for (const id of ids) { const e = edges(F.piece).find(x => x.id === id), q = F.piece.pts.find(x => x.id === id); if (e && q) q.g = r2(Math.max(0.3, (e.length - (ids.length === 1 ? 2 : 1) * b.gathered.w) / e.length)); }
  }
  const sg = b.gathered?.key === 'sh';
  const common = { pieces: [F, B], armhole: b.armhole, hem: b.hem, hemF: [ref(F, 'hemR')], hemB: [ref(B, 'hemR')], neck: [ref(F, 'neckL'), ref(B, 'neckL'), ref(F, 'neckR')] };
  if (b.kimono) return { ...common, arm: null, join: [[ref(F, 'overR'), ref(B, 'overL'), true], [ref(F, 'overL'), ref(B, 'overR'), true], [ref(F, 'sideR'), ref(B, 'sideL'), true], [ref(F, 'sideL'), ref(B, 'sideR'), true]] };
  if (b.raglan) return { ...common, raglan: b.raglan, join: [[ref(F, 'sideR'), ref(B, 'sideL')], [ref(F, 'sideL'), ref(B, 'sideR')]],
    arm: { L: { f: ref(F, 'armR'), b: ref(B, 'armL'), rf: ref(F, 'ragR'), rb: ref(B, 'ragL') }, R: { f: ref(F, 'armL'), b: ref(B, 'armR'), rf: ref(F, 'ragL'), rb: ref(B, 'ragR') } } };
  return {
    pieces: [F, B], armhole: b.armhole, hem: b.hem,
    join: [[ref(F, 'shR'), ref(B, 'shL'), sg], [ref(F, 'shL'), ref(B, 'shR'), sg], [ref(F, 'sideR'), ref(B, 'sideL')], [ref(F, 'sideL'), ref(B, 'sideR')]],
    arm: { L: { f: ref(F, 'armR'), b: ref(B, 'armL') }, R: { f: ref(F, 'armL'), b: ref(B, 'armR') } },
    hemF: [ref(F, 'hemR')], hemB: [ref(B, 'hemR')],
    neck: [ref(F, 'neckL'), ref(B, 'neckL'), ref(F, 'neckR')],
  };
}
function draftSleeve(d, m, armhole, left, cuffH = 0, raglan = null) {
  const off = armhole.drop || 0, long = Math.max(12, m.armLength - armhole.H - off), sh = shaped(d), two = sh && (d.full === 'lantern' || d.full === 'lower');
  let below = { cap: 1.5, short: 9, elbow: long * 0.6, three: long * 0.8, long }[d.sleeve] ?? 9;
  below = Math.max(2, below - cuffH);
  // a sleeve in two sections is cut across: the upper one is drafted here, the lower one below
  const lowH = two ? r2(Math.max(3, below * (d.full === 'lantern' ? 0.5 : 0.42))) : 0;
  const o = { below: below - lowH, narrow: d.sleeve === 'long' && !two ? 0 : undefined };
  if (sh) {
    if (d.full === 'flared') o.widen = d.sleeve === 'long' || d.sleeve === 'three' ? 1.35 : 1.45;
    else if (d.full === 'full') o.widen = 1.7;
    else if (d.full === 'lantern') o.widen = 1.6;
    if (d.head === 'gathered' && d.cut === 'setin' && !raglan) { o.head = 4; o.spread = 1.25; }
    if (d.cuff === 'elastic' && !two) o.g = 0.72;
  }
  if (o.narrow === undefined) delete o.narrow;
  const blk = sleeveBlock(m, armhole, { ...o, left, raglan }), S = made(left ? 'Left sleeve' : 'Right sleeve', PIECE_COLORS[2], blk);
  if (raglan) seat(S, left ? 'arm-left' : 'arm-right'); else S.piece.placement = place(left ? 'arm-left' : 'arm-right', { dv: -off });
  S.natural = blk.natural; S.end = S; S.off = off;
  if (two) {
    // lantern: the lower section comes back in to the arm; flared lower section: it opens out from a plain sleeve
    const top = edges(S.piece).find(e => e.id === S.ids.hem).length, bot = d.full === 'lantern' ? top * blk.natural * 0.95 : top * 1.9, down = Math.max(...S.piece.pts.map(q => q.y));
    const Lo = piece(left ? 'Left lower sleeve' : 'Right lower sleeve', PIECE_COLORS[3], [{ k: 'top', x: -top / 2, y: 0, en: 'sleeve seam' }, { k: 'a', x: top / 2, y: 0, en: 'underarm' }, { k: 'hem', x: bot / 2, y: lowH, en: 'cuff', ...(d.cuff === 'elastic' ? { g: 0.72 } : {}) }, { k: 'b', x: -bot / 2, y: lowH, en: 'underarm' }],
      { placement: place(left ? 'arm-left' : 'arm-right', { dv: -r2(down + off) }) });
    Lo.natural = d.full === 'lantern' ? 1 : top / bot; S.low = Lo; S.end = Lo; S.lowH = lowH;
  }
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
function draftSkirt(d0, m, back, from) {
  // (a tiered skirt starts as a gathered one a third as long; the lower tiers are added to it)
  const tiers = d0.skirt === 'tiered' ? 3 : 1, d = tiers > 1 ? { ...d0, skirt: 'gathered' } : d0;
  const ww = (m.waist + 2) / 4, hw = (m.hip + 6) / 4, hd = m.waistToHip, knee = m.waistToKnee, drop = from ? from.drop : 0;
  const len = skirtLength(d, m, drop) / tiers, al = RINGS[d.skirt];
  let pts; const col = PIECE_COLORS[back ? 6 : 3], snap = back ? 'hips-back' : 'hips-front';
  // a half or a full circle is put on flat, level with the waist, and falls from there; everything else is wrapped round the hips
  const flat = al > 0.5 ? (q => { const r = q / al, y0 = r * Math.cos(al) - r, H = len - y0; return place('flat-waist', { rot: back ? 180 : 0, dv: r2(back ? r + len - H / 2 : -(H / 2 + r + y0)), offset: r2(1.5 - drop) }); }) : null;
  const at = place(snap, { dv: -r2(drop) });
  const name = back ? 'Skirt back' : 'Skirt front', kind = d.skirt === 'godet' ? 'straight' : d.skirt;
  if (from) {
    // hanging from the hem of the top: the panel starts as wide as that hem
    const q = from.q;
    if (al) pts = ringPanel(q, len, al);
    else {
      const W = kind === 'gathered' || kind === 'yoke' ? q * (tiers > 1 ? 1.35 : 1.6) : q, hem = kind === 'aline' ? W + len * 0.18 : kind === 'straight' ? W : W + 2;
      pts = [{ k: 'waist', x: -W, y: 0, en: 'waist', ...(W > q ? { g: r2(q / W) } : {}) }, { k: 'sideR', x: W, y: 0, en: 'side seam' },
        ...(d.skirt === 'godet' ? [{ k: 'lowR', x: W, y: len * 0.55, en: 'godet seam' }] : []), { k: 'hem', x: hem, y: len, en: 'hem' },
        ...(d.skirt === 'godet' ? [{ k: 'gAR', x: W / 2 + 0.3, y: len, en: 'godet seam' }, { k: 'gBR', x: W / 2, y: len * 0.55, en: 'godet seam' }, { k: 'hem2R', x: W / 2 - 0.3, y: len, en: 'hem' }, { k: 'gBL', x: -W / 2 + 0.3, y: len, en: 'godet seam' }, { k: 'gAL', x: -W / 2, y: len * 0.55, en: 'godet seam' }, { k: 'hemL', x: -W / 2 - 0.3, y: len, en: 'hem' }] : []),
        { k: d.skirt === 'godet' ? 'lowL' : 'sideL', x: -hem, y: len, en: d.skirt === 'godet' ? 'godet seam' : 'side seam' },
        ...(d.skirt === 'godet' ? [{ k: 'sideL', x: -W, y: len * 0.55, en: 'side seam' }] : [])];
    }
    const P = piece(name, col, pts, { ...onFold, placement: flat ? flat(q) : at });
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
    const W = m.hip / 4 + (tiers > 1 ? 8 : 15);
    pts = [{ k: 'waist', x: -W, y: -1.5, c: [0, 1.5], hd: 1, g: r2(ww / W), en: 'waist' }, { k: 'sideR', x: W, y: -1.5, en: 'side seam' }, { k: 'hem', x: W, y: len, en: 'hem' }, { k: 'sideL', x: -W, y: len, en: 'side seam' }];
  } else if (d.skirt === 'yoke') {
    // a yoke fitted over the hip, and a straight panel with extra ease gathered onto it
    const dep = r2(hd * 0.5), q = cutQuad([ww, 0], [hw, hd * 0.45], [hw, hd], dep), yx = q.p[0], W = r2(yx * 1.7);
    const yoke = piece(back ? 'Back yoke' : 'Front yoke', col, [{ k: 'waist', x: -ww, y: 0, c: [0, 1.4], hd: 1, en: 'waist' }, { k: 'sideR', x: ww, y: 0, c: q.c, en: 'side seam' }, { k: 'low', x: yx, y: dep, c: [0, dep + 1.4], en: 'yoke seam' }, { k: 'sideL', x: -yx, y: dep, c: [-q.c[0], q.c[1]], en: 'side seam' }], { ...onFold, placement: place(snap) });
    const low = piece(name, PIECE_COLORS[back ? 5 : 4], [{ k: 'top', x: -W, y: 0, en: 'yoke seam' }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W + 2, y: len - dep, en: 'hem' }, { k: 'sideL', x: -W - 2, y: len - dep, en: 'side seam' }], { ...onFold, placement: place(snap, { dv: -dep }) });
    return { ...yoke, low };
  } else {
    // circular skirts: front and back are each a part of a ring whose inner edges together make the waist
    // (a quarter circle in all for the flared skirt, a half circle, or a whole one)
    pts = ringPanel((m.waist + 2) / 4, len, al || RINGS.flared);
  }
  return piece(name, col, pts, { ...onFold, placement: flat ? flat((m.waist + 2) / 4) : place(snap) });
}
function skirtLength(d, m, drop) {
  const knee = m.waistToKnee, full = { peplum: 16 + drop, mini: Math.max(m.waistToHip + 10, knee * 0.6), knee: knee - 2, midi: m.waistToCalf || knee + 13, maxi: m.waistToFloor - 5 }[d.skirtlen];
  return Math.max(12, full - drop - (frilled(d) ? 14 : 0));
}
/** Part of a ring: its inner edge is 2q long and spans the angle 2 * al; len is the length of the skirt. */
function ringPanel(q, len, al) {
  const r = q / al, R = r + len, n = al > 0.9 ? 2 : 1, st = 2 * al / n, kk = 4 / 3 * Math.tan(st / 4), P = (rad, th) => [rad * Math.sin(th), rad * Math.cos(th) - r];
  const arc = (rad, t0, t1) => { const a = P(rad, t0), b = P(rad, t1), s = Math.sign(t1 - t0); return [a[0] + s * kk * rad * Math.cos(t0), a[1] - s * kk * rad * Math.sin(t0), b[0] - s * kk * rad * Math.cos(t1), b[1] + s * kk * rad * Math.sin(t1)]; };
  const pts = [];
  for (let i = 0; i < n; i++) { const t0 = -al + st * i, a = P(r, t0); pts.push({ x: a[0], y: a[1], c: arc(r, t0, t0 + st), ...(i ? { smooth: true } : { k: 'waist', en: 'waist', hd: 1 }) }); }
  const wr = P(r, al); pts.push({ k: 'sideR', x: wr[0], y: wr[1], en: 'side seam' });
  for (let i = 0; i < n; i++) { const t0 = al - st * i, a = P(R, t0); pts.push({ x: a[0], y: a[1], c: arc(R, t0, t0 - st), ...(i ? { smooth: true } : { k: 'hem', en: 'hem' }) }); }
  const hl = P(R, -al); pts.push({ k: 'sideL', x: hl[0], y: hl[1], en: 'side seam' });
  return pts;
}
/**
 * A skirt in gores: six panels that hang straight, or eight gores that flare. Every gore is the same: an equal share of
 * the waist and of the hip, shaped over the hip at both sides. Returns { pieces, join, waistF, waistB } with the waists
 * listed from the piece's left to its right, as the hems of a top are.
 */
function draftGores(d, m, fromF, fromB) {
  const n = { panel: 3, gore4: 2 }[d.skirt] || 4, flare = { panel: 0.03, gore4: 0.2 }[d.skirt] || 0.16, out = { pieces: [], join: [], waistF: [], waistB: [] }, rows = [];
  for (const back of [false, true]) {
    const from = back ? fromB : fromF, drop = from ? from.drop : 0, len = skirtLength(d, m, drop), hy = from ? 0 : m.waistToHip;
    const w0 = from ? from.q * 2 / n : (m.waist + 2) / (2 * n), w1 = from ? w0 : (m.hip + 4) / (2 * n), w2 = w1 + (len - hy) * flare * 2, step = Math.max(w1, (m.hip + 4) / (2 * n)), row = [];
    for (let i = 0; i < n; i++) {
      const G = piece(`${back ? 'Back' : 'Front'} ${n === 3 ? 'panel' : 'gore'} ${i + 1}`, PIECE_COLORS[(back ? 5 : 3) + (i % 2)], [
        { k: 'waist', x: -w0 / 2, y: 0, en: 'waist', ...(from ? {} : { hd: 1 }) }, { k: 'r', x: w0 / 2, y: 0, en: 'gore seam', ...(hy ? { c: [w1 / 2, hy * 0.45] } : {}) },
        ...(hy ? [{ x: w1 / 2, y: hy, smooth: true }] : []), { k: 'hem', x: w2 / 2, y: len, en: 'hem' }, { k: 'l', x: -w2 / 2, y: len, en: 'gore seam' },
        ...(hy ? [{ x: -w1 / 2, y: hy, smooth: true, c: [-w1 / 2, hy * 0.45] }] : [])],
      { placement: place(back ? 'hips-back' : 'hips-front', { du: r2((i - (n - 1) / 2) * step), dv: -r2(drop), offset: 3 + (i % 2) * 1.2 }) });
      row.push(G); out.pieces.push(G.piece); (back ? out.waistB : out.waistF).push(ref(G, 'waist'));
      if (i) out.join.push([ref(row[i - 1], 'r'), ref(G, 'l')]);
    }
    for (let i = 0; i < n >> 1; i++) twins(row[i], row[n - 1 - i]);
    rows.push(row);
  }
  out.join.push([ref(rows[0][n - 1], 'r'), ref(rows[1][0], 'l')], [ref(rows[0][0], 'l'), ref(rows[1][n - 1], 'r')]);
  return out;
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
function wrapFronts(m, len, from, tulip) {
  let list;
  const mk = (xc, T, X, mid, wa, W, hip, H, hm, Bm) => [{ ...T, k: 'wrap', en: 'wrap waist', hd: 1 }, ...mid, { ...X, k: 'waist', en: 'waist', hd: 1 }, ...wa, W, ...hip, { ...H, k: 'hem', en: 'hem' }, ...hm, { ...Bm, k: 'edge', en: 'wrap edge' }];
  if (from) {
    const q = from.q, xc = q * 0.55, hx = q + len * 0.18;
    list = mk(xc, { x: -xc, y: 0 }, { x: xc, y: 0 }, [], [], { x: q, y: 0, k: 'side', en: 'side seam' }, [], { x: hx, y: len }, [], tulip ? { x: q * 0.35, y: len, c: [-xc - 1.5, len * 0.8] } : { x: -xc, y: len });
    for (const p of list) delete p.hd;
  } else {
    const o = skirtBlock(m, 'aline', len).front, pts = o.pts, iW = pts.findIndex(p => p.id === o.ids.sideR), iH = pts.findIndex(p => p.id === o.ids.hemR), nB = pts.findIndex((p, i) => i > iH && Math.abs(p.x) < 0.01);
    const sm = p => ({ x: p.x, y: p.y, smooth: true }), mir = p => ({ x: -p.x, y: p.y, smooth: true });
    const waist = [...pts.slice(1, iW + 1).reverse().map(mir), sm(pts[0]), ...pts.slice(1, iW + 1).map(sm)], hem = [...pts.slice(iH, nB).map(mir), sm(pts[nB]), ...pts.slice(iH, nB).reverse().map(sm)];
    const yAt = (line, x) => { for (let i = 1; i < line.length; i++) if (x <= line[i].x) return lerp(line[i - 1].y, line[i].y, (x - line[i - 1].x) / (line[i].x - line[i - 1].x || 1)); return line[line.length - 1].y; };
    const xc = pts[iW].x * 0.55, W = { ...pts[iW], k: 'side', en: 'side seam' }, bx = tulip ? pts[iW].x * 0.35 : -xc; delete W.id;
    list = mk(xc, { x: -xc, y: yAt(waist, -xc) }, { x: xc, y: yAt(waist, xc) }, waist.filter(p => p.x > -xc + 0.3 && p.x < xc - 0.3), waist.filter(p => p.x > xc + 0.3 && p.x < pts[iW].x - 0.01), W,
      pts.slice(iW + 1, iH).map(p => { const q = { ...p }; delete q.id; return q; }), { x: pts[iH].x, y: pts[iH].y }, hem.filter(p => p.x > bx + 0.3 && p.x < pts[iH].x - 0.01).reverse(), { x: bx, y: yAt(hem, bx), ...(tulip ? { c: [-xc - 1.5, len * 0.8] } : {}) });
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
      const cuffed = cuffOn(d), wrist = d.sleeve === 'long', cuffH = !cuffed ? 0 : d.cuff === 'wide' ? (wrist ? 10 : 6) : (wrist ? 5 : 3);
      const L = draftSleeve(d, m, top.armhole, true, cuffH, top.raglan), R = draftSleeve(d, m, top.armhole, false, cuffH, top.raglan);
      twins(L, R);
      pieces.push(L.piece, R.piece);
      if (L.low) { twins(L.low, R.low); pieces.push(L.low.piece, R.low.piece); }
      const cuffs = [];
      for (const [S, arm, left] of [[L, top.arm.L, true], [R, top.arm.R, false]]) {
        seam(S.piece, S.ids.underB, S.piece, S.ids.underF);
        sew(ref(S, 'capF'), arm.f, true, arm.fx ? { bx: [arm.fx] } : {}); sew(ref(S, 'capB'), arm.b, true, arm.bx ? { bx: [arm.bx] } : {});
        if (top.raglan) { sew(ref(S, 'ragF'), arm.rf, true); sew(ref(S, 'ragB'), arm.rb, true); }
        if (S.low) { sew(ref(S.low, 'top'), ref(S, 'hem'), true); sew(ref(S.low, 'a'), ref(S.low, 'b')); }
        if (cuffed) {
          // a straight band: at the wrist it is the wrist plus 3 cm (a wide one plus 5), higher up it is as wide as the sleeve before any fullness was added
          const E = S.end, hemL = edges(E.piece).find(e => e.id === E.ids.hem).length, W = wrist ? Math.min(hemL, measures(m).wrist + (d.cuff === 'wide' ? 5 : 3)) : hemL * Math.min(1, E.natural || 1), down = Math.max(...S.piece.pts.map(p => p.y)) + (S.lowH || 0) + (S.off || 0);
          // (a cuff at the wrist goes round the arm with 4.5 cm to spare at both its edges, so a deep one is wider at the top)
          const Wb = wrist ? Math.max(W, Math.min(hemL, armGirth(m, m.armLength) + 4.5)) : W, Wt = wrist ? Math.max(Wb, Math.min(hemL, armGirth(m, m.armLength - cuffH) + 4.5)) : W;
          const C = piece(left ? 'Left cuff' : 'Right cuff', PIECE_COLORS[6], [{ k: 'top', x: -Wt / 2, y: 0, en: 'cuff seam' }, { k: 'a', x: Wt / 2, y: 0, en: 'cuff end' }, { k: 'hem', x: Wb / 2, y: cuffH, en: 'cuff edge' }, { k: 'b', x: -Wb / 2, y: cuffH, en: 'cuff end' }], { placement: place(left ? 'arm-left' : 'arm-right', { dv: -r2(down), offset: 0.5 }) });      // (put on close, so it goes most of the way round the arm before its ends are joined)
          pieces.push(C.piece); cuffs.push(C);
          sew(ref(C, 'top'), ref(S.end, 'hem'), true); sew(ref(C, 'a'), ref(C, 'b'));
        }
      }
      if (cuffs.length === 2) twins(cuffs[0], cuffs[1]);
      if (shaped(d) && d.cuff === 'frill') {
        // a frill on the sleeve hem: a strip, more than half as long again, gathered onto it
        const fr = [];
        for (const [S, left] of [[L, true], [R, false]]) {
          const E = S.end, hemL = edges(E.piece).find(e => e.id === E.ids.hem).length, W = hemL * 1.6, down = Math.max(...S.piece.pts.map(p => p.y)) + (S.lowH || 0) + (S.off || 0);
          const C = piece(left ? 'Left sleeve frill' : 'Right sleeve frill', PIECE_COLORS[6], [{ k: 'top', x: -W / 2, y: 0, en: 'frill seam', g: 0.625 }, { k: 'a', x: W / 2, y: 0, en: 'frill end' }, { k: 'hem', x: W / 2, y: 6, en: 'hem' }, { k: 'b', x: -W / 2, y: 6, en: 'frill end' }], { placement: place(left ? 'arm-left' : 'arm-right', { dv: -r2(down) }) });
          pieces.push(C.piece); fr.push(C); sew(ref(C, 'top'), ref(E, 'hem'), true); sew(ref(C, 'a'), ref(C, 'b'));
        }
        twins(fr[0], fr[1]);
      }
      if (top.raglan) top.neck = [top.neck[0], { ...ref(R, 'neck'), rev: false }, top.neck[1], { ...ref(L, 'neck'), rev: true }, top.neck[2]];
    }
    if (top.neck && d.collar !== 'none') {
      // a straight band the length of the neckline: closed in a ring, or (mandarin) open at the centre front with its corners rounded off
      // The neckline in order round the neck, from the centre front by the wearer's right; the band has a stretch for each part of it.
      const by = new Map(pieces.map(p => [p.id, p])), neck = top.neck.map(e => { const x = edges(by.get(e.p)).find(x => x.id === e.e); return { ...e, L: x ? x.length * (x.gather || 1) : 0 }; });
      const Ln = neck.reduce((t, e) => t + e.L, 0), h = d.collar === 'funnel' ? 8 : 3.5, open = ['mandarin', 'peterpan', 'shirt', 'hood'].includes(d.collar), end = d.collar === 'mandarin' ? 1.2 : 0;
      let x = Ln / 2;
      const low = neck.map((e, i) => { const q = { k: 'n' + i, x, y: h, en: 'neck seam' }; x -= e.L; return q; });
      const flatC = d.collar === 'peterpan';
      let C;
      if (d.collar === 'hood') {
        // A hood in one piece: its middle is the fold down the back of the head, its top edge is sewn together from the
        // fold to the face, and its lower edge, a little longer than the neckline, is eased onto it.
        const k = Math.max(1, 54 / Ln), W = Ln * k, hh = 36; let xx = W / 2;
        const lowH = neck.map((e, i) => { const q = { k: 'n' + i, x: xx, y: hh, en: 'neck seam', ...(k > 1.01 ? { g: r2(1 / k) } : {}) }; xx -= e.L * k; return q; });
        C = piece('Hood', PIECE_COLORS[6], [{ k: 'topA', x: -W / 2, y: 0, en: 'crown seam' }, { k: 'topB', x: 0, y: 0, en: 'crown seam' }, { k: 'a', x: W / 2, y: 0, en: 'face edge' }, ...lowH, { k: 'b', x: -W / 2, y: hh, en: 'face edge' }], { placement: place('head-back', { offset: 2 }) });
        sew(ref(C, 'topA'), ref(C, 'topB'));
      } else if (flatC) {
        // A flat collar: a ring whose inner edge is the neckline, open at the centre front. It is put on level round the
        // neck and falls onto the shoulders. (The inner edge runs from the centre front by the wearer's right, as the neckline is listed.)
        const eps = 0.06, r = Ln / (2 * Math.PI - 2 * eps), R = r + 6.5, P = (rad, th) => ({ x: rad * Math.sin(th), y: rad * Math.cos(th) }), ctl = (rad, t0, t1) => { const q = P(rad / Math.cos((t1 - t0) / 2), (t0 + t1) / 2); return [q.x, q.y]; };
        const arc = (rad, t0, t1, first) => { const n = Math.max(1, Math.ceil(Math.abs(t1 - t0) / 0.7)), o = []; for (let i = 0; i < n; i++) { const a = t0 + (t1 - t0) * i / n, b = t0 + (t1 - t0) * (i + 1) / n; o.push({ ...(i ? { smooth: true } : first), ...P(rad, a), c: ctl(rad, a, b) }); } return o; };
        let th = -eps;
        const inner = neck.flatMap((e, i) => { const t1 = th - e.L / r, o = arc(r, th, t1, { k: 'n' + i, en: 'neck seam' }); th = t1; return o; });
        C = piece('Collar', PIECE_COLORS[6], [...arc(R, -2 * Math.PI + eps, -eps, { k: 'top', en: 'collar edge' }), { k: 'a', ...P(R, -eps), en: 'centre front' }, ...inner, { k: 'b', ...P(r, -2 * Math.PI + eps), en: 'centre front' }], { placement: place('flat-neck', { offset: 1.5 }) });
      } else C = piece('Collar', PIECE_COLORS[6], [{ k: 'top', x: -Ln / 2 + end, y: 0, en: 'collar edge' }, { k: 'a', x: Ln / 2 - end, y: 0, ...(open ? { c: [Ln / 2, 0] } : {}), en: 'centre front' }, ...low, { k: 'b', x: -Ln / 2, y: h, ...(open ? { c: [-Ln / 2, 0] } : {}), en: 'centre front' }], { placement: place('neck-back', { dv: -2 }) });
      pieces.push(C.piece);
      // (each part of the neckline is listed running the other way round the neck from the band, so the seam is reversed)
      neck.forEach((e, i) => sew(ref(C, 'n' + i), { p: e.p, e: e.e }, true, { rev: e.rev ?? true }));
      if (!open) sew(ref(C, 'a'), ref(C, 'b'));
      if (d.collar === 'shirt') {
        // the fall: sewn to the top of the stand and turned down over it, its outer edge longer, with a point at each end
        const Fp = piece('Collar fall', PIECE_COLORS[4], [{ k: 'top', x: -Ln / 2, y: 0, en: 'collar seam' }, { k: 'a', x: Ln / 2, y: 0, en: 'collar point' }, { k: 'edge', x: Ln / 2 + 1.5, y: 5.5, en: 'collar edge' }, { k: 'b', x: -Ln / 2 - 1.5, y: 5.5, en: 'collar point' }], { placement: place('neck-back', { dv: -2, offset: 3.2 }) });
        pieces.push(Fp.piece); sew(ref(Fp, 'top'), ref(C, 'top'), true);
      }
    }
  }
  /** A strip sewn to the hem of the top, front and back: wT wide at the top (as a share of that hem), wB at the bottom, h deep. */
  const hemBands = (names, col, h, wT, wB, gTop, gHem) => {
    const by = new Map(pieces.map(p => [p.id, p])), bands = [];
    for (const [hem, back] of [[top.hemF, false], [top.hemB, true]]) {
      const es = hem.map(e => edges(by.get(e.p)).find(x => x.id === e.e)), q = es.reduce((t, x) => t + x.sew * (x.gather || 1), 0) / 2, host = by.get(hem[0].p), hb = bounds(host);
      if (gHem) for (const e of hem) { const pt = by.get(e.p).pts.find(x => x.id === e.e); if (pt) pt.g = r2((pt.g || 1) * gHem); }
      const a = wT(q, back) * (gHem || 1), b = wB(q, back);
      const Bd = piece(names[back ? 1 : 0], col, [{ k: 'top', x: -a, y: 0, en: 'band seam', ...(gTop ? { g: gTop } : {}) }, { k: 'sideR', x: a, y: 0, en: 'side seam' }, { k: 'hem', x: b, y: h, en: 'hem' }, { k: 'sideL', x: -b, y: h, en: 'side seam' }],
        { ...onFold, placement: place(back ? 'torso-back' : 'torso-front', { dv: r2((host.placement.dv || 0) - hb.h) }) });
      pieces.push(Bd.piece); bands.push(Bd);
      sew(ref(Bd, 'top'), hem[0], true, hem.length > 1 ? { bx: hem.slice(1) } : {});
    }
    sew(ref(bands[0], 'sideR'), ref(bands[1], 'sideL')); sew(ref(bands[0], 'sideL'), ref(bands[1], 'sideR'));
    return bands;
  };
  if (top && top.hemF && d.midriff === 'band' && d.toplen === 'empire' && hasTop(d) && top.hem.drop < -2) {
    // a midriff band: from the seam under the bust down to the waist, where a skirt or trousers can join it
    const qW = m.waist / 4 + 0.75, bands = hemBands(['Front midriff band', 'Back midriff band'], PIECE_COLORS[4], -top.hem.drop, q => q, q => Math.min(q, qW));
    top.hemF = [ref(bands[0], 'hem')]; top.hemB = [ref(bands[1], 'hem')]; top.hem = { ...top.hem, drop: 0 }; top.midriff = true;
  }
  let waistRefs = null, nFront = 0, waistTarget = m.waist + 2, bandDrop = 0;      // what a waistband would be sewn to
  if (d.skirt !== 'none') {
    // a skirt worn with a top that reaches the waist or below hangs from the hem of the top
    // It starts as wide as that hem, unless the hem is at the waist and fits the skirt block's own waist.
    const hung = top && (strapless(d) || d.toplen !== 'crop'), by = new Map(pieces.map(p => [p.id, p]));
    const half = hem => hem.reduce((t, e) => { const x = edges(by.get(e.p)).find(x => x.id === e.e); return t + (x ? x.sew * (x.gather || 1) : 0); }, 0) / 2;
    const qF = hung ? half(top.hemF) : 0, qB = hung ? half(top.hemB) : 0, drop = hung ? (d.toplen === 'empire' && !strapless(d) ? top.hem.drop : Math.max(0, top.hem.drop)) : 0;
    const low = hung && (d.skirtlen === 'peplum' || Math.abs(drop) > 0.5 || Math.abs(qF - (m.waist / 4 + 0.5)) > 2);
    // an elasticated waist has no darts: the skirt is as wide as the hips at the top, and the elastic draws it in
    const elastic = !hung && d.legs === 'none' && d.waistband === 'elastic', qe = m.hip / 4 + 1.5;
    const fromF = elastic ? { q: qe, drop: 0 } : low ? { q: qF, drop } : null, fromB = elastic ? { q: qe, drop: 0 } : low ? { q: qB, drop } : null;
    const wrap = WRAPS.includes(d.skirt), dk = wrap ? { ...d, skirt: 'aline' } : d, mine = [];
    let waistF, waistB, F = {}, B = {};
    if (['panel', 'gored', 'gore4'].includes(d.skirt)) {
      const G = draftGores(d, m, fromF, fromB);
      pieces.push(...G.pieces); mine.push(...G.pieces); for (const [a, b] of G.join) sew(a, b);
      waistF = G.waistF; waistB = G.waistB;
    } else {
      F = draftSkirt(dk, m, false, fromF); B = draftSkirt(dk, m, true, fromB);
      waistF = [ref(F, 'waist')]; waistB = [ref(B, 'waist')]; mine.push(F.piece, B.piece);
      if (wrap) {
        const len = Math.max(...F.piece.pts.map(p => p.y)), [WL, WR] = wrapFronts(m, len, fromF, d.skirt === 'tulip');
        pieces.push(WL.piece, WR.piece, B.piece); mine.push(WL.piece, WR.piece);
        sew(ref(WL, 'side'), ref(B, 'sideL')); sew(ref(WR, 'side'), ref(B, 'sideR')); sew(ref(WL, 'wrap'), ref(WR, 'wrap'));
        waistF = [{ ...ref(WR, 'waist'), rev: false }, ref(WL, 'wrap'), ref(WL, 'waist')];
      } else {
        pieces.push(F.piece, B.piece);
        seam(F.piece, F.ids.sideR, B.piece, B.ids.sideL); seam(F.piece, F.ids.sideL, B.piece, B.ids.sideR);
      }
    }
    if (hung) {
      for (const [wa, hem] of [[waistF, top.hemF], [waistB, top.hemB]]) sew({ p: wa[0].p, e: wa[0].e }, hem[0], true, { ...(wa.length > 1 ? { ax: wa.slice(1).map(e => ({ p: e.p, e: e.e })) } : {}), ...(hem.length > 1 ? { bx: hem.slice(1) } : {}) });
      for (const p of mine) for (const q of p.pts) delete q.hd;
    } else {
      // a skirt on its own is held at the waist
      for (const e of [...waistF, ...waistB]) { const q = pieces.find(p => p.id === e.p).pts.find(q => q.id === e.e); if (q) q.hd = 1; }
      if (d.legs === 'none') { waistRefs = [...waistF.slice().reverse(), ...waistB.slice().reverse()]; nFront = waistF.length; }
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
    if (d.skirt === 'tiered' && F.piece) {
      // each lower tier is a strip 1.4 times as long as the hem above it, gathered onto that hem
      let up = [F, B];
      for (let i = 2; i <= 3; i++) {
        const row = up.map((P, bi) => {
          const e = edges(P.piece).find(x => x.id === P.ids.hem), W = e.length * 0.7, bb = bounds(P.piece), h = bb.y1 - Math.max(0, bb.y0);
          const T = piece(`${bi ? 'Back' : 'Front'} tier ${i}`, PIECE_COLORS[(bi ? 5 : 2) + (i % 2)], [{ k: 'top', x: -W, y: 0, en: 'tier seam', g: 0.71 }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W, y: h, en: 'hem' }, { k: 'sideL', x: -W, y: h, en: 'side seam' }],
            { ...onFold, placement: place(bi ? 'hips-back' : 'hips-front', { dv: r2((P.piece.placement.dv || 0) - (bb.y1 - bb.y0)), offset: i === 2 ? 10 : 19 }) });       // (put on further out, as it is that much wider)
          pieces.push(T.piece); sew(ref(T, 'top'), ref(P, 'hem'), true); return T;
        });
        sew(ref(row[0], 'sideR'), ref(row[1], 'sideL')); sew(ref(row[0], 'sideL'), ref(row[1], 'sideR'));
        up = row;
      }
    }
    if (frilled(d) && F.piece) {
      // a frill: a strip half as long again as the hem, gathered onto it
      const fr = [];
      for (const [P, back] of [[F.low || F, false], [B.low || B, true]]) {
        const id = P.ids.hem ?? P.ids.hemR, e = edges(P.piece).find(x => x.id === id), W = e.length * 0.75, bb = bounds(P.piece);
        const Fr = piece(back ? 'Back frill' : 'Front frill', PIECE_COLORS[back ? 0 : 2], [{ k: 'top', x: -W, y: 0, en: 'frill seam', g: 0.67 }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W + 1, y: 14, en: 'hem' }, { k: 'sideL', x: -W - 1, y: 14, en: 'side seam' }],
          { ...onFold, placement: place(back ? 'hips-back' : 'hips-front', { dv: r2((P.piece.placement.dv || 0) - (bb.y1 - bb.y0)) }) });
        pieces.push(Fr.piece); sew(ref(Fr, 'top'), { p: P.piece.id, e: id }, true); fr.push(Fr);
      }
      sew(ref(fr[0], 'sideR'), ref(fr[1], 'sideL')); sew(ref(fr[0], 'sideL'), ref(fr[1], 'sideR'));
    }
  }
  if (d.legs !== 'none') {
    // trousers: a front and a back for each leg, joined down the side and the inside leg, and to each other along the crutch
    const dropT = d.rise === 'hip' ? 6 : 0, cuffL = d.leghem === 'cuff', lenT0 = { knee: m.waistToKnee - 1, crop: (m.waistToCalf || m.waistToKnee + 13) + 3 }[d.leglen], lenT = cuffL && d.leglen !== 'shorts' ? (lenT0 || (m.waistToFloor || m.waistToKnee * 1.75) - 5) - 5 : lenT0;
    const t = trousers(m, { kind: d.legs, drop: dropT, easy: d.waistband === 'elastic' && !joined(d), pleat: d.pleat === 'pleated', ...(d.leglen === 'shorts' ? { below: 7 } : lenT ? { len: lenT } : {}) });
    const mk = (name, col, list, sgn, snap) => { const P = seat(made(name, col, ring(list, sgn)), snap, { offset: 7 }); P.piece.placement.dv = r2(P.piece.placement.dv - dropT); pieces.push(P.piece); return P; };
    const FL = mk('Left trouser front', PIECE_COLORS[3], t.front, 1, 'leg-left-front'), FR = mk('Right trouser front', PIECE_COLORS[3], t.front, -1, 'leg-right-front');
    const BL = mk('Left trouser back', PIECE_COLORS[6], t.back, -1, 'leg-left-back'), BR = mk('Right trouser back', PIECE_COLORS[6], t.back, 1, 'leg-right-back');
    twins(FL, FR); twins(BL, BR);
    for (const [Fp, Bp] of [[FL, BL], [FR, BR]]) { sew(ref(Fp, 'side'), ref(Bp, 'side'), true); sew(ref(Fp, 'inside'), ref(Bp, 'inside'), true); }
    sew(ref(FL, 'crutch'), ref(FR, 'crutch')); sew(ref(BL, 'crutch'), ref(BR, 'crutch'));
    waistRefs = [{ ...ref(FL, 'waist'), rev: true }, { ...ref(FR, 'waist'), rev: false }, { ...ref(BR, 'waist'), rev: true }, { ...ref(BL, 'waist'), rev: false }];
    nFront = 2; waistTarget = t.waist + 2; bandDrop = dropT;
    if (cuffL) {
      // each leg is gathered into a cuff at its hem: a strip for the front and one for the back, joined at the seams
      const cf = {};
      for (const [P, key, name, snap] of [[FL, 'FL', 'Left front', 'leg-left-front'], [FR, 'FR', 'Right front', 'leg-right-front'], [BL, 'BL', 'Left back', 'leg-left-back'], [BR, 'BR', 'Right back', 'leg-right-back']]) {
        const e = edges(P.piece).find(x => x.id === P.ids.hem), a = P.piece.pts[e.from], b = P.piece.pts[e.to], cx = (a.x + b.x) / 2, w = e.length * 0.36, sg = Math.sign(a.x - b.x) || 1, y = Math.max(a.y, b.y);
        a.g = 0.72;
        const C = seat(piece(`${name} leg cuff`, PIECE_COLORS[1], [{ k: 'top', x: cx - sg * w, y, en: 'cuff seam' }, { k: 'side', x: cx + sg * w, y, en: 'cuff end' }, { k: 'hem', x: cx + sg * w, y: y + 6, en: 'cuff edge' }, { k: 'in', x: cx - sg * w, y: y + 6, en: 'cuff end' }]), snap, { offset: 7 });
        C.piece.placement.dv = r2(-dropT - y); pieces.push(C.piece); cf[key] = C; sew(ref(C, 'top'), ref(P, 'hem'), true);
      }
      twins(cf.FL, cf.FR); twins(cf.BL, cf.BR);
      for (const s of ['L', 'R']) { sew(ref(cf['F' + s], 'side'), ref(cf['B' + s], 'side')); sew(ref(cf['F' + s], 'in'), ref(cf['B' + s], 'in')); }
    }
    if (joined(d) && top && top.hemF) {
      // a jumpsuit: the trousers hang from the hem of the top
      for (const [wa, hem] of [[[ref(FR, 'waist'), ref(FL, 'waist')], top.hemF], [[ref(BL, 'waist'), ref(BR, 'waist')], top.hemB]]) sew(wa[0], hem[0], true, { ax: [wa[1]], ...(hem.length > 1 ? { bx: hem.slice(1) } : {}) });
      for (const P of [FL, FR, BL, BR]) { const q = P.piece.pts.find(q => q.id === P.ids.waist); if (q) delete q.hd; }
      waistRefs = null;
    }
  }
  if (waistRefs && d.waistband !== 'none') {
    // A straight waistband opens at the wearer's left side: a strip as long as the waist it is sewn to, with a stretch of
    // its lower edge for each part of that waist. Elastic is a shorter strip, and the waist is gathered onto it.
    const by = new Map(pieces.map(p => [p.id, p])), kind = d.waistband, h = kind === 'shaped' ? 5 : 3.5;
    const list = waistRefs.map(e => { const x = edges(by.get(e.p)).find(x => x.id === e.e); return { ...e, full: x ? x.sew : 0, L: x ? x.sew * (x.gather || 1) : 0, pt: by.get(e.p).pts.find(q => q.id === e.e) }; });
    if (kind === 'elastic') { const k = Math.min(1, waistTarget / list.reduce((t, e) => t + e.full, 0)); for (const e of list) { e.L = e.full * k; if (k < 0.99) e.pt.g = r2(k); else delete e.pt.g; } }
    if (kind === 'shaped') {
      // Shaped: cut in a front and a back, each curved so that its top edge is shorter than its lower one and it lies
      // against the body where that narrows. They join at the sides.
      const halves = [list.slice(0, nFront), list.slice(nFront)].map((part, bi) => {
        const L = part.reduce((t, e) => t + e.L, 0), phi = 0.05 * L / h, Ro = L / phi, Ri = Ro - h, P = (rad, th) => ({ x: rad * Math.sin(th), y: rad * Math.cos(th) - Ri }), ctl = (rad, t0, t1) => { const q = P(rad / Math.cos((t1 - t0) / 2), (t0 + t1) / 2); return [q.x, q.y]; };
        let th = phi / 2;
        const low = part.map((e, i) => { const t1 = th - e.L / Ro, q = { k: 'n' + i, ...P(Ro, th), c: ctl(Ro, th, t1), en: 'waist seam' }; th = t1; return q; });
        const W = piece(bi ? 'Back waistband' : 'Front waistband', PIECE_COLORS[1], [{ k: 'top', ...P(Ri, -phi / 2), c: ctl(Ri, -phi / 2, 0), en: 'waistband edge', hd: 1 }, { ...P(Ri, 0), smooth: true, c: ctl(Ri, 0, phi / 2) }, { k: 'a', ...P(Ri, phi / 2), en: 'side seam' }, ...low, { k: 'b', ...P(Ro, -phi / 2), en: 'side seam' }],
          { placement: place(bi ? 'hips-back' : 'hips-front', { dv: r2(h - 1 - bandDrop), offset: 3.5 }) });
        pieces.push(W.piece);
        part.forEach((e, i) => sew(ref(W, 'n' + i), { p: e.p, e: e.e }, true, { rev: e.rev ?? true }));
        return W;
      });
      sew(ref(halves[0], 'a'), ref(halves[1], 'b')); sew(ref(halves[0], 'b'), ref(halves[1], 'a'));
    } else {
      const L = list.reduce((t, e) => t + e.L, 0);
      let x = L / 2;
      const low = list.map((e, i) => { const q = { k: 'n' + i, x, y: h, en: 'waist seam' }; x -= e.L; return q; });
      const W = piece('Waistband', PIECE_COLORS[1], [{ k: 'top', x: -L / 2, y: 0, en: 'waistband edge', hd: 1 }, { k: 'a', x: L / 2, y: 0, en: 'waistband end' }, ...low, { k: 'b', x: -L / 2, y: h, en: 'waistband end' }], { placement: place('hips-right', { dv: r2(h - 1 - bandDrop), offset: 3.5 }) });
      pieces.push(W.piece);
      list.forEach((e, i) => sew(ref(W, 'n' + i), { p: e.p, e: e.e }, true, { rev: e.rev ?? true }));
      sew(ref(W, 'a'), ref(W, 'b'));
    }
  }
  if (top && top.hemF && hasTop(d) && !hangs(d) && !joined(d) && d.tophem === 'band') {
    // the hem gathered into a band
    hemBands(['Front hem band', 'Back hem band'], PIECE_COLORS[4], 5, q => q, q => q * 0.8, 0, 0.8);
  } else if (top && top.hemF && hasTop(d) && !hangs(d) && !joined(d) && d.tophem === 'frill') {
    // a frill round the hem: a strip half as long again, gathered onto it
    hemBands(['Front hem frill', 'Back hem frill'], PIECE_COLORS[2], 9, q => q * 1.5, q => q * 1.5 + 1, 0.67);
  } else if (top && bustGathers(d) && d.bustdart === 'waist' && !hangs(d) && !joined(d)) {
    // gathers in the waist of a top worn on its own are sewn onto a band, which holds them
    const by = new Map(pieces.map(p => [p.id, p])), bands = [];
    for (const [hem, back] of [[top.hemF, false], [top.hemB, true]]) {
      const es = hem.map(e => edges(by.get(e.p)).find(x => x.id === e.e)), W = es.reduce((t, x) => t + x.sew * (x.gather || 1), 0) / 2, host = by.get(hem[0].p), hb = bounds(host);
      const Bd = piece(back ? 'Back waist band' : 'Front waist band', PIECE_COLORS[4], [{ k: 'top', x: -W, y: 0, en: 'waist seam' }, { k: 'sideR', x: W, y: 0, en: 'side seam' }, { k: 'hem', x: W, y: 3, en: 'hem' }, { k: 'sideL', x: -W, y: 3, en: 'side seam' }],
        { ...onFold, placement: place(back ? 'torso-back' : 'torso-front', { dv: r2((host.placement.dv || 0) - hb.h) }) });
      pieces.push(Bd.piece); bands.push(Bd);
      sew(ref(Bd, 'top'), hem[0], true, hem.length > 1 ? { bx: hem.slice(1) } : {});
    }
    sew(ref(bands[0], 'sideR'), ref(bands[1], 'sideL')); sew(ref(bands[0], 'sideL'), ref(bands[1], 'sideR'));
  }
  if (top && openable(d) && d.yoke !== 'none') {
    // a yoke: the piece is cut straight across through the armholes, and the two parts are sewn together again
    const g = { pieces, seams };
    for (const name of d.yoke === 'both' ? ['Back', 'Front'] : ['Back']) {
      const P = g.pieces.find(p => p.name === name); if (!P) continue;
      const b = bounds(P), y = b.y0 + (name === 'Back' ? 10 : 9.5), cutP = cutPiece(g, P, [b.x0 - 5, y], [b.x1 + 5, y]);
      if (!Array.isArray(cutP)) continue;
      const [up, lo] = bounds(cutP[0]).cy < bounds(cutP[1]).cy ? cutP : [cutP[1], cutP[0]];
      up.name = `${name} yoke`; lo.name = name; up.color = PIECE_COLORS[5];
      for (const e of edges(up)) if (e.name === 'cut') up.pts[e.from].en = 'yoke seam';
      for (const e of edges(lo)) if (e.name === 'cut') lo.pts[e.from].en = 'yoke seam';
      const eu = edges(up).find(e => e.name === 'yoke seam'), el = edges(lo).find(e => e.name === 'yoke seam');
      if (eu && el) g.seams.push({ id: uid('s'), a: { p: up.id, e: eu.id }, b: { p: lo.id, e: el.id }, rev: null, color: SEAM_COLORS[g.seams.length % SEAM_COLORS.length] });
    }
    if (g.pieces !== pieces) { pieces.length = 0; pieces.push(...g.pieces); }
    if (g.seams !== seams) { seams.length = 0; seams.push(...g.seams); }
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
