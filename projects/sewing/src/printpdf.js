// The pattern as a PDF at full size, tiled over sheets of paper that are glued together on their marks.
// The PDF is written here directly (lines and standard Helvetica only), so nothing is fetched or bundled.
import { bounds, edges, seamSides } from './pattern.js';

const PT = 72 / 2.54;                       // points per centimetre
const PAPER = { letter: [612, 792, 'Letter'], a4: [595.28, 841.89, 'A4'] };
const MARGIN = 36;                          // half an inch: inside what a home inkjet can print
const INKS = [[0.75, 0.1, 0.1], [0.05, 0.3, 0.7], [0.05, 0.5, 0.2], [0.55, 0.2, 0.65], [0.85, 0.45, 0], [0, 0.5, 0.55], [0.35, 0.35, 0.35], [0.6, 0.35, 0.1]];
const n = v => (Math.round(v * 100) / 100).toString();
const esc = s => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');

/** What will be printed: one entry per piece, mirrored twins once, pieces on the fold as their drawn half. */
function sheets(garment) {
  const out = [], done = new Set();
  for (const p of garment.pieces) {
    if (done.has(p.id)) continue;
    const twin = p.twin && garment.pieces.find(q => q.id === p.twin.id);
    if (twin) done.add(twin.id);
    const f = p.fold, fold = f ? { p: f.u ? f.p : [f.ax, 0], u: f.u || [0, 1], side: f.side === 1 ? 1 : -1 } : null;
    const off = fold ? (x, y) => ((x - fold.p[0]) * fold.u[1] - (y - fold.p[1]) * fold.u[0]) * fold.side : null;
    const lines = edges(p).map(e => ({ poly: e.poly, id: e.id, ring: e.ring, dart: e.dart, name: e.name, length: e.length }));
    // the area the piece takes on paper
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of lines) for (const [x, y] of l.poly) { if (off && off(x, y) < -0.05) continue; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (!(x1 > x0)) { const b = bounds({ ...p, pos: { x: 0, y: 0 } }); x0 = b.x0; y0 = b.y0; x1 = b.x1; y1 = b.y1; }
    const how = fold ? 'cut 1 on the fold' : twin ? 'cut 2, one of them turned over' : 'cut 1';
    out.push({ piece: p, name: twin ? p.name.replace(/^(left|right)\s+/i, '').replace(/^./, c => c.toUpperCase()) : p.name, how, fold, off, lines, box: [x0, y0, x1, y1] });
  }
  return out;
}

/**
 * Build the PDF. Options: paper 'letter' | 'a4', stack (pieces laid over one another to save paper), units 'cm' | 'in'.
 * Returns { blob, pages, cols, rows }.
 */
export function patternPdf(garment, { paper = 'letter', stack = true, units = 'cm' } = {}) {
  const [PW, PH, paperName] = PAPER[paper] || PAPER.letter, TW = PW - 2 * MARGIN, TH = PH - 2 * MARGIN;
  const list = sheets(garment), gap = 2;
  // where each piece goes on the big sheet, in cm
  let x = 0, y = 0, rowH = 0, W = 0, H = 0;
  const maxW = Math.max(3 * TW / PT, ...list.map(s => s.box[2] - s.box[0]));
  for (const s of list) {
    const w = s.box[2] - s.box[0], h = s.box[3] - s.box[1];
    if (stack) { s.at = [0.6, 0.6]; }
    else { if (x > 0 && x + w > maxW) { x = 0; y += rowH + gap; rowH = 0; } s.at = [x + 0.6, y + 0.6]; x += w + gap; rowH = Math.max(rowH, h); }
    W = Math.max(W, s.at[0] + w + 0.6); H = Math.max(H, s.at[1] + h + 0.6);
  }
  const cols = Math.max(1, Math.ceil(W * PT / TW - 1e-6)), rows = Math.max(1, Math.ceil(H * PT / TH - 1e-6));
  const seamNo = new Map();
  garment.seams.forEach((sm, k) => { for (const e of seamSides(sm).flat()) seamNo.set(`${e.p}:${e.e}`, k + 1); });

  // ---- the whole sheet, drawn once (PDF y runs up, so y is flipped) ----
  const X = cx => cx * PT, Y = cy => (H - cy) * PT;
  let g = '1 J 1 j\n';
  const text = (str, px, py, size, rgb = [0, 0, 0], centre = false) => { const w = centre ? str.length * size * 0.26 : 0; g += `BT /F1 ${size} Tf ${rgb.map(n).join(' ')} rg ${n(px - w)} ${n(py)} Td (${esc(str)}) Tj ET\n`; };
  const used = []; // boxes in points, for skipping blank pages
  list.forEach((s, k) => {
    const ink = INKS[k % INKS.length], ox = s.at[0] - s.box[0], oy = s.at[1] - s.box[1], px = (x, y) => `${n(X(x + ox))} ${n(Y(y + oy))}`;
    used.push([X(s.at[0]) - 6, Y(s.at[1] + s.box[3] - s.box[1]) - 6, X(s.at[0] + s.box[2] - s.box[0]) + 6, Y(s.at[1]) + 6]);
    g += `q ${ink.map(n).join(' ')} RG 1.1 w\n`;
    if (s.fold) {
      // only the half that is drawn; the fold line itself is dash-dot
      const { p, u, side } = s.fold, B = 2000, nx = u[1] * side, ny = -u[0] * side, a = [p[0] - u[0] * B, p[1] - u[1] * B], b = [p[0] + u[0] * B, p[1] + u[1] * B];
      g += `q ${px(a[0] - nx * 0.02, a[1] - ny * 0.02)} m ${px(b[0] - nx * 0.02, b[1] - ny * 0.02)} l ${px(b[0] + nx * B, b[1] + ny * B)} l ${px(a[0] + nx * B, a[1] + ny * B)} l h W n\n`;
    }
    for (const l of s.lines) { g += l.dart ? '[4 3] 0 d ' : '[] 0 d '; l.poly.forEach(([x, y], i) => { g += `${px(x, y)} ${i ? 'l' : 'm'} `; }); g += 'S\n'; }
    if (s.fold) {
      g += 'Q\n';
      // the fold line, between the two places where the outline meets it
      const hits = []; for (const l of s.lines) for (const [x, y] of l.poly) if (Math.abs(s.off(x, y)) < 0.06) hits.push([x, y]);
      const t = q => (q[0] - s.fold.p[0]) * s.fold.u[0] + (q[1] - s.fold.p[1]) * s.fold.u[1]; hits.sort((a, b) => t(a) - t(b));
      if (hits.length > 1) {
        const a = hits[0], b = hits[hits.length - 1], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        g += `[10 3 2 3] 0 d ${px(a[0], a[1])} m ${px(b[0], b[1])} l S [] 0 d\n`;
        const ang = Math.atan2(-(b[1] - a[1]), b[0] - a[0]), c = Math.cos(ang), sn = Math.sin(ang), inx = s.fold.u[1] * s.fold.side, iny = -s.fold.u[0] * s.fold.side;
        g += `BT /F1 9 Tf ${ink.map(n).join(' ')} rg ${n(c)} ${n(sn)} ${n(-sn)} ${n(c)} ${n(X(mx + ox + inx * 0.45) - c * 34)} ${n(Y(my + oy + iny * 0.45) - sn * 34)} Tm (PLACE ON FOLD) Tj ET\n`;
      }
    }
    // seam numbers: edges with the same number are sewn together
    for (const l of s.lines) {
      const no = seamNo.get(`${s.piece.id}:${l.id}`); if (!no || l.dart || l.ring) continue;
      const mid = l.poly[Math.floor(l.poly.length / 2)], prev = l.poly[Math.max(0, Math.floor(l.poly.length / 2) - 1)];
      if (s.off && s.off(mid[0], mid[1]) < 0.3) continue;
      const cxp = X(mid[0] + ox), cyp = Y(mid[1] + oy), r = 6.5, kk = r * 0.5523;
      g += `1 1 1 rg 0.8 w ${n(cxp + r)} ${n(cyp)} m ${n(cxp + r)} ${n(cyp + kk)} ${n(cxp + kk)} ${n(cyp + r)} ${n(cxp)} ${n(cyp + r)} c ${n(cxp - kk)} ${n(cyp + r)} ${n(cxp - r)} ${n(cyp + kk)} ${n(cxp - r)} ${n(cyp)} c ${n(cxp - r)} ${n(cyp - kk)} ${n(cxp - kk)} ${n(cyp - r)} ${n(cxp)} ${n(cyp - r)} c ${n(cxp + kk)} ${n(cyp - r)} ${n(cxp + r)} ${n(cyp - kk)} ${n(cxp + r)} ${n(cyp)} c B\n`;
      text(String(no), cxp, cyp - 2.8, 8, ink, true); void prev;
    }
    // name, how many to cut, and the straight grain
    const lx = X(s.at[0] + 1.2), ly = Y(s.at[1] + 2 + (stack ? k * 1.5 : 0));
    text(s.name, lx, ly, 12, ink); text(s.how, lx, ly - 11, 8, ink);
    const gx = X(s.at[0] + (s.box[2] - s.box[0]) * (s.fold ? 0.5 : 0.5) + (stack ? (k - list.length / 2) * 0.8 : 0)), gy0 = Y(s.at[1] + (s.box[3] - s.box[1]) * 0.35), gy1 = Y(s.at[1] + (s.box[3] - s.box[1]) * 0.75);
    if (gy0 - gy1 > 60) g += `0.7 w ${n(gx)} ${n(gy0)} m ${n(gx)} ${n(gy1)} l S ${n(gx - 3)} ${n(gy0 - 7)} m ${n(gx)} ${n(gy0)} l ${n(gx + 3)} ${n(gy0 - 7)} l S ${n(gx - 3)} ${n(gy1 + 7)} m ${n(gx)} ${n(gy1)} l ${n(gx + 3)} ${n(gy1 + 7)} l S\n`;
    g += 'Q\n';
  });

  // ---- pages ----
  const objs = []; const add = body => { objs.push(body); return objs.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const formId = add(`<< /Type /XObject /Subtype /Form /BBox [-10 -10 ${n(W * PT + 10)} ${n(H * PT + 10)}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Length ${g.length} >>\nstream\n${g}\nendstream`);
  const pagesId = objs.length + 1; objs.push(null);
  const kids = [], label = (r, c) => `${String.fromCharCode(65 + r % 26)}${c + 1}`;
  const page = body => { const cid = add(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`); kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(PW)} ${n(PH)}] /Resources << /Font << /F1 ${fontId} 0 R >> /XObject << /P ${formId} 0 R >> >> /Contents ${cid} 0 R >>`)); };
  const T = (str, px, py, size, grey = 0) => `BT /F1 ${size} Tf ${grey} g ${n(px)} ${n(py)} Td (${esc(str)}) Tj ET\n`;
  const tiles = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const bx0 = c * TW, by1 = H * PT - r * TH, by0 = by1 - TH, bx1 = bx0 + TW;
    if (used.some(u => u[0] < bx1 && u[2] > bx0 && u[1] < by1 && u[3] > by0)) tiles.push([r, c]);
  }
  const dia = (px, py, grey = 0.3) => `${grey} g ${n(px)} ${n(py + 7)} m ${n(px + 7)} ${n(py)} l ${n(px)} ${n(py - 7)} l ${n(px - 7)} ${n(py)} l f\n`;
  const bar = units === 'in' ? 144 : 5 * PT;
  const scaleBar = () => `0 G 1 w ${n(MARGIN)} 18 m ${n(MARGIN + bar)} 18 l S ${n(MARGIN)} 14 m ${n(MARGIN)} 22 l S ${n(MARGIN + bar)} 14 m ${n(MARGIN + bar)} 22 l S\n` + T(units === 'in' ? '2 in' : '5 cm', MARGIN + bar + 5, 15, 8);
  // cover sheet: how the pages go together
  {
    const k = Math.min((PW - 2 * MARGIN - 24) / (cols * TW), 300 / (rows * TH)), mx = MARGIN + 12, my = PH - MARGIN - 160 - rows * TH * k;
    const notes = [`${tiles.length} page${tiles.length === 1 ? '' : 's'} on ${paperName} paper. Print at 100% ("actual size"), not "fit to page".`,
      `Check the scale: the bar at the foot of every page must measure exactly ${units === 'in' ? '2 inches' : '5 cm'}, and the square below ${units === 'in' ? '4 inches' : '10 cm'}.`,
      'Glue the pages edge to edge on their frames. The diamonds on a shared edge meet,', 'and each edge names the page that lies beyond it.',
      'No seam allowance is included. Edges with the same number are sewn together.',
      ...(stack ? ['The pieces lie over one another to save paper: trace each colour separately.'] : [])];
    let b = T(garment.name || 'Pattern', mx, PH - MARGIN - 30, 20) + notes.map((t, i) => T(t, mx, PH - MARGIN - 54 - i * 14, 10)).join('');
    b += `q 1 0 0 1 ${n(mx)} ${n(my)} cm ${n(k)} 0 0 ${n(k)} 0 0 cm 1 0 0 1 0 ${n(rows * TH - H * PT)} cm /P Do Q\n`;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = tiles.some(t => t[0] === r && t[1] === c), px = mx + c * TW * k, py = my + (rows - 1 - r) * TH * k;
      b += `0.6 G 0.5 w ${n(px)} ${n(py)} ${n(TW * k)} ${n(TH * k)} re S\n` + T(on ? label(r, c) : '-', px + 3, py + TH * k - 11, 9, 0.45);
    }
    list.forEach((s, i) => { b += `BT /F1 10 Tf ${INKS[i % INKS.length].map(n).join(' ')} rg ${n(mx)} ${n(my - 22 - i * 14)} Td (${esc(`${s.name}: ${s.how}`)}) Tj ET\n`; });
    // the same frame, diamonds and scale bar as the pattern pages, so this sheet alone is enough for a test print
    b += `0.55 G 0.5 w ${n(MARGIN)} ${n(MARGIN)} ${n(TW)} ${n(TH)} re S\n`;
    for (const t of [0.2, 0.5, 0.8]) b += dia(MARGIN, MARGIN + TH * t, 0.6) + dia(PW - MARGIN, MARGIN + TH * t, 0.6) + dia(MARGIN + TW * t, MARGIN, 0.6) + dia(MARGIN + TW * t, PH - MARGIN, 0.6);
    // a test square
    const sq = units === 'in' ? 288 : 10 * PT, sx = PW - MARGIN - sq - 24, sy = MARGIN + 30;
    b += `0 G 0.8 w ${n(sx)} ${n(sy)} ${n(sq)} ${n(sq)} re S\n` + T(units === 'in' ? 'Test square: 4 in x 4 in' : 'Test square: 10 cm x 10 cm', sx + 8, sy + sq - 16, 10) + T('Print this page alone first and measure it.', sx + 8, sy + sq - 30, 9, 0.3)
      + T(`The frame measures ${units === 'in' ? `${n(TW / 72)} x ${n(TH / 72)} in` : `${n(TW / PT)} x ${n(TH / PT)} cm`}.`, sx + 8, sy + sq - 43, 9, 0.3);
    b += scaleBar() + T(`${garment.name || 'Pattern'}  -  cover`, PW / 2 - 40, 15, 8, 0.3);
    page(b);
  }
  for (const [r, c] of tiles) {
    const has = (rr, cc) => rr >= 0 && cc >= 0 && rr < rows && cc < cols && tiles.some(t => t[0] === rr && t[1] === cc);
    let b = `q ${n(MARGIN)} ${n(MARGIN)} ${n(TW)} ${n(TH)} re W n 1 0 0 1 ${n(MARGIN - c * TW)} ${n(MARGIN - (H * PT - (r + 1) * TH))} cm /P Do Q\n`;
    b += `0.55 G 0.5 w ${n(MARGIN)} ${n(MARGIN)} ${n(TW)} ${n(TH)} re S\n`;
    b += `BT /F1 60 Tf 0.9 g ${n(PW / 2 - 34)} ${n(PH / 2 - 20)} Td (${label(r, c)}) Tj ET\n`;
    if (has(r, c + 1)) b += dia(PW - MARGIN, PH / 2) + dia(PW - MARGIN, MARGIN + TH * 0.2) + dia(PW - MARGIN, MARGIN + TH * 0.8) + T(`> ${label(r, c + 1)}`, PW - MARGIN - 30, PH / 2 + 12, 9, 0.3);
    if (has(r, c - 1)) b += dia(MARGIN, PH / 2) + dia(MARGIN, MARGIN + TH * 0.2) + dia(MARGIN, MARGIN + TH * 0.8) + T(`${label(r, c - 1)} <`, MARGIN + 6, PH / 2 + 12, 9, 0.3);
    if (has(r - 1, c)) b += dia(PW / 2, PH - MARGIN) + dia(MARGIN + TW * 0.2, PH - MARGIN) + dia(MARGIN + TW * 0.8, PH - MARGIN) + T(`^ ${label(r - 1, c)}`, PW / 2 + 12, PH - MARGIN - 14, 9, 0.3);
    if (has(r + 1, c)) b += dia(PW / 2, MARGIN) + dia(MARGIN + TW * 0.2, MARGIN) + dia(MARGIN + TW * 0.8, MARGIN) + T(`v ${label(r + 1, c)}`, PW / 2 + 12, MARGIN + 8, 9, 0.3);
    b += scaleBar() + T(`${garment.name || 'Pattern'}  -  page ${label(r, c)}`, PW / 2 - 40, 15, 8, 0.3);
    page(b);
  }
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const catId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let pdf = '%PDF-1.4\n', xref = [];
  objs.forEach((o, i) => { xref.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const start = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catId} 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return { blob: new Blob([pdf], { type: 'application/pdf' }), pages: kids.length, cols, rows };
}
