// Block patterns drafted from body measurements, following Winifred Aldrich,
// "Metric Pattern Cutting for Women's Wear" (6th edition): the close fitting and easy fitting bodice
// blocks (pp. 62-64) with waist shaping (p. 77), the one-piece sleeve block (p. 70) and the basic
// skirt block (p. 24) with its A-line adaptation (p. 34). Point numbers in the comments are the book's.
//
// Each draft is worked as a half (centre line at x = 0, y running down) and then mirrored into a
// whole piece that is cut on the fold.

const r2 = v => Math.round(v * 100) / 100;
const lerp = (a, b, t) => a + (b - a) * t;

/** The measurements the drafts need. Those the body does not have are taken from the book's size chart (p. 10), which is linear in the bust. */
export function measures(m) {
  const bust = m.bust;
  return {
    bust, waist: m.waist, hip: m.hip, neck: m.neck || 0.25 * bust + 15,
    backWidth: m.backWidth || 0.25 * bust + 12.4,
    chest: m.chest || 0.3 * bust + 6,
    dart: m.bustDart || Math.max(3, 0.15 * bust - 6.2),
    wrist: m.wrist || 0.0625 * bust + 10.5,
    // the body has the shoulder width across the back and its slope, not the length of the shoulder seam
    shoulder: m.shoulder || Math.hypot(m.shoulderWidth / 2 - (m.neck / 5 - 0.2), m.shoulderSlope) - 0.6,
    // heights on the body are measured from the neck point; the book measures from the nape, 1.5 cm lower
    napeToWaist: m.napeToWaist || m.shoulderToBust + m.bustToWaist - 1.5,
    // the bust point lies 2.5 cm below the armscye line; the chart's depth, in proportion to this back length, is the least it may be
    armscyeDepth: m.armscyeDepth || Math.max(m.shoulderToBust - 2.5 - 2, (0.1 * bust + 12.2) * (m.shoulderToBust + m.bustToWaist - 1.5) / 41),
    bustLevel: m.shoulderToBust,
    waistToHip: m.waistToHip, waistToKnee: m.waistToKnee, sleeveLength: m.armLength,
  };
}

/** Round the arm, d cm down from the shoulder: the upper arm tapering to the wrist, as the mannequin is built. */
export function armGirth(m, d) {
  const up = m.upperArm || 0.3 * m.bust, wr = Math.max(13.8, 0.17 * m.bust), f = Math.max(0, Math.min(1, d / (m.armLength || 58)));
  const keys = [[0, 1.08 * up], [0.22, up], [0.5, 0.82 * up], [0.57, 0.8 * up], [0.68, 0.8 * up], [0.97, wr], [1, wr]];
  for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
  return wr;
}

// ---------- small geometry ----------
const rot = (p, o, a) => { const c = Math.cos(a), s = Math.sin(a), x = p[0] - o[0], y = p[1] - o[1]; return [o[0] + x * c - y * s, o[1] + x * s + y * c]; };
const quadAt = (a, c, b, t) => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]];
/** where two lines meet: through p along d, and through q along e */
function meet(p, d, q, e) { const k = d[0] * e[1] - d[1] * e[0]; if (Math.abs(k) < 1e-9) return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / k; return [p[0] + d[0] * t, p[1] + d[1] * t]; }
/** a run of quadratic curves as a polyline: [[a, c, b], ...] */
function sample(curves, n = 24) { const out = [curves[0][0]]; for (const [a, c, b] of curves) for (let i = 1; i <= n; i++) out.push(quadAt(a, c, b, i / n)); return out; }
const polyLen = p => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; };
/** length of a polyline from its start to where it first reaches height y (going up, y falling) or the whole of it */
function lenBelow(poly, y) { let L = 0; for (let i = 1; i < poly.length; i++) { const a = poly[i - 1], b = poly[i]; if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) { const t = (a[1] - y) / (a[1] - b[1]); return L + Math.hypot(b[0] - a[0], b[1] - a[1]) * t; } L += Math.hypot(b[0] - a[0], b[1] - a[1]); } return L; }

/**
 * A half outline, from the centre at the top round to the centre at the bottom, made into a whole
 * symmetric ring. Each point: { x, y, k?: key, smooth?, dart?, and, for the line that leaves it, c?, en?, hd?, g? }.
 * Returns { pts, ids } where ids[key + 'R' | 'L'] is the point's id (an edge is named by the point it starts at).
 */
export function whole(half) {
  const n = half.length - 1, hard = i => i >= 0 && i <= n && !half[i].smooth && !half[i].dart;
  const mc = c => (c.length === 2 ? [-c[0], c[1]] : [-c[2], c[3], -c[0], c[1]]);
  const EDGE = ['en', 'hd', 'g'], ring = [], keys = [];
  // the corner (or the top centre point) at which the edge through point j - 1 -> j starts
  const startOf = j => { let i = j - 1; while (i > 0 && !hard(i)) i--; return i; };
  half.forEach((p, i) => {
    const q = { x: p.x, y: p.y }; if (p.smooth) q.smooth = true; if (p.dart) q.dart = p.dart; if (p.c && i < n) q.c = p.c.slice();
    if (hard(i)) for (const a of EDGE) if (p[a] !== undefined) q[a] = p[a];
    ring.push(q); keys.push(p.k && hard(i) ? p.k + 'R' : null);
  });
  for (let j = n; j >= 1; j--) {
    // the mirror image of point j (the bottom centre point is its own), which the mirrored line to point j - 1 leaves
    const p = half[j], prev = half[j - 1], q = j === n ? ring[n] : { x: -p.x, y: p.y };
    if (j < n) { if (p.smooth) q.smooth = true; if (p.dart) q.dart = 4 - p.dart; ring.push(q); keys.push(null); }
    if (prev.c) q.c = mc(prev.c);
    if (hard(j)) { const st = half[startOf(j)]; for (const a of EDGE) if (st[a] !== undefined) q[a] = st[a]; if (st.k) keys[j === n ? n : ring.length - 1] = st.k + 'L'; }
  }
  const ids = {}, pts = ring.map((q, i) => { q.id = i + 1; q.x = r2(q.x); q.y = r2(q.y); if (q.c) q.c = q.c.map(r2); if (keys[i]) ids[keys[i]] = i + 1; return q; });
  return { pts, ids };
}

/** A one-sided outline as a piece's points; s = -1 gives its mirror image. Returns { pts, ids }. */
export function ring(list, s = 1) {
  const ids = {}, pts = list.map((p, i) => { const { k, ...q } = p; if (k) ids[k] = i + 1; q.id = i + 1; q.x = r2(q.x * s); q.y = r2(q.y); if (q.c) q.c = q.c.map((v, j) => r2(j % 2 ? v : v * s)); return q; });
  return { pts, ids };
}
/** Make the run of points list[i0] .. list[i1] one flowing curve through them (i1 may be list.length: back to the first point). */
function through(list, i0, i1) {
  const n = list.length, P = []; for (let i = i0; i <= i1; i++) P.push(list[i % n]);
  for (let k = 0; k < P.length - 1; k++) {
    const a = P[Math.max(0, k - 1)], b = P[k], c = P[k + 1], d = P[Math.min(P.length - 1, k + 2)];
    b.c = [b.x + (c.x - a.x) / 6, b.y + (c.y - a.y) / 6, c.x - (d.x - b.x) / 6, c.y - (d.y - b.y) / 6];
  }
}

// ---------- bodice (pp. 62-64, 77, 79, 84) ----------

const NECK_WIDE = { cowl: 5, round: 0, scoop: 4, v: 1.5, square: 3, boat: 8, sweetheart: 4 };
const NECK_DEEP = { round: 0, scoop: 9, v: 11, square: 6.5, boat: -3.5, sweetheart: 8.5 };

/**
 * Front and back bodice. opt: { easy, neck, length: 'crop' | 'waist' | 'hip' | 'tunic' | 'dress' }.
 * Returns { front: { pts, ids, cuts }, back: {...}, armhole: { fu, fl, bu, bl, H } } for the sleeve draft.
 */
export function bodice(m0, opt = {}) {
  const m = measures(m0), easy = !!opt.easy, neckKind = opt.neck || 'round', length = opt.length || 'waist';
  const y1 = 1.5, y2 = y1 + m.armscyeDepth + (easy ? 2.5 : 0.5), y5 = y1 + m.napeToWaist, y7 = y5 + m.waistToHip;
  const y10 = y1 + m.armscyeDepth / 5 - (easy ? 1 : 0.7);
  const half = m.bust / 2 + (easy ? 7 : 5);                               // 2-3
  const dart = easy ? m.dart / 2 : m.dart;
  // back, from the centre back (x = 0)
  const nb = m.neck / 5 - 0.2;                                            // 0-9
  // 9-11 is the shoulder plus a 1 cm dart; here the dart is left out and its 1 cm taken off at the armscye end (as on p. 135)
  const full = m.shoulder + 1, bdx = Math.sqrt(Math.max(1, full * full - y10 * y10)), bsx = bdx / full, bsy = y10 / full;
  const b11 = [nb + bsx * (m.shoulder + (easy ? 1 : 0)), bsy * (m.shoulder + (easy ? 1 : 0))];
  const x14 = m.backWidth / 2 + (easy ? 1 : 0.5), b16 = [x14, (y2 + y10) / 2];
  // front, from the centre front (x = 0)
  const nf = m.neck / 5 - 0.7, y21 = m.neck / 5 - 0.2;                    // 4-20, 4-21
  const x22 = m.chest / 2 + (easy ? 1 : 0) + dart / 2;                    // 3-22
  const bp = [x22 / 2, Math.max(y2 + (easy ? 0 : 2.5), Math.min(y2 + 4, m.bustLevel || 0))];           // 26
  const f27 = [nf + dart, 0], y30 = y10 + 1.5, fsh = m.shoulder + (easy ? 0.5 : 0);
  const f30 = [f27[0] + Math.sqrt(Math.max(1, fsh * fsh - y30 * y30)), y30];
  const f31 = [x22, easy ? y2 - ((y2 - y21) / 2 - 2) : y2 - (y2 - y21) / 3];
  // the side seam is midway between the back and the front armscye lines (32)
  const sideB = (x14 + (half - x22)) / 2, sideF = half - sideB;
  const kb = 2.5 / Math.SQRT2, kf = (easy ? 2.25 : 2) / Math.SQRT2;
  const Db = [x14 + kb, y2 - kb], Df = [x22 + kf, y2 - kf];
  // armscye curves, each from the underarm up to the shoulder
  let backArm = [[[sideB, y2], meet([sideB, y2], [1, 0], Db, [1, 1]), Db], [Db, meet(Db, [1, 1], b16, [0, 1]), b16], [b16, [x14, lerp(b16[1], b11[1], 0.55)], b11]];
  let frontArm = [[[sideF, y2], meet([sideF, y2], [1, 0], Df, [1, 1]), Df], [Df, meet(Df, [1, 1], f31, [0, 1]), f31], [f31, [x22, lerp(f31[1], f30[1], 0.6)], f30]];
  // opt.dropSh: a dropped shoulder. The shoulder seam runs on that far down the arm, the underarm is lowered, and the
  // armscye between them is one shallow curve; the sleeve head is that much flatter.
  const dropSh = opt.dropSh && !opt.raglan && !opt.kimono ? opt.dropSh : 0;
  if (dropSh) {
    const sub = (p0, c, p1, t0, t1) => { const B = (u, v) => [0, 1].map(i => (1 - u) * (1 - v) * p0[i] + (u * (1 - v) + v * (1 - u)) * c[i] + u * v * p1[i]); return [B(t0, t0), B(t0, t1), B(t1, t1)]; };
    const flat = (tip, neck, sx) => {
      const dx = tip[0] - neck[0], dy = tip[1] - neck[1], l = Math.hypot(dx, dy) || 1; tip[0] += dx / l * dropSh; tip[1] += dy / l * dropSh;
      const U = [sx, y2 + 2.5], C = [Math.min(sx, tip[0]) - 2.5, (U[1] + tip[1]) / 2];
      return [sub(U, C, tip, 0, 1 / 3), sub(U, C, tip, 1 / 3, 2 / 3), sub(U, C, tip, 2 / 3, 1)];
    };
    frontArm = flat(f30, f27, sideF); backArm = flat(b11, [nb, 0], sideB);
  }
  // the sleeve block needs the armscye lengths below and above its balance points
  const H = Math.max(5, (polyLen(sample(backArm)) + polyLen(sample(frontArm))) / 3 - 0.5 - dropSh * 0.9);
  const fl = lenBelow(sample(frontArm), y2 - H / 4), fu = polyLen(sample(frontArm)) - fl, bl = lenBelow(sample(backArm), y2 - H / 2), bu = polyLen(sample(backArm)) - bl;

  // waist shaping (p. 77): 12 cm on the half block for the book's figure, shared out in proportion for any other
  // (opt.close, for a corset: 2 cm of ease round the waist instead of 6)
  const need = Math.max(0, half - (m.waist / 2 + (opt.close ? 1 : 3))), f = easy || opt.trapeze ? 0 : Math.min(opt.close ? 1.6 : 1.25, need / 12);
  // opt.shape: 'darts' (bust and waist darts), 'bust' (no waist darts), 'princess' (seams from the shoulder through the bust point)
  const shape0 = easy ? 'darts' : opt.raglan || opt.kimono || dropSh ? (opt.shape === 'bust' ? 'bust' : 'darts') : opt.shape || 'darts', fromArm = shape0 === 'princessA', shape = fromArm ? 'princess' : shape0, wd = shape === 'bust' ? 0 : 1;
  const wDartB = 3.5 * f * wd, wDartF = 4.5 * f * wd, inB = 1.5 * f, inF = 2.5 * f;
  // the hip line must hold half the hip plus 2.5 cm
  const hipAdd = Math.max(0, (m.hip / 2 + 2.5 - half) / 2);
  // (a cropped hem stays 3 cm clear of the bust dart, which opens 5 cm below the underarm)
  const hemY = { crop: Math.min(y5, Math.max(y5 - 8, y2 + 8)), empire: Math.min(y5 - 2, Math.max(bp[1] + 7.5, y2 + 8)), waist: y5, hip: y7, tunic: y7 + 14, dress: y5 + m.waistToKnee - 2 }[length] ?? y5;
  const flare = length === 'dress' ? 3 : length === 'tunic' ? 1.5 : 0;

  // neckline of the design, on the shoulder line
  const wide = NECK_WIDE[neckKind] ?? 0;
  function side(isBack) {
    const sx = isBack ? sideB : sideF, inn = isBack ? inB : inF, pts = [];
    const waist = [sx - inn, y5];
    // opt.trapeze: the side seam runs straight out from the underarm to a wide hem
    if (opt.trapeze && hemY > y5 + 0.01) return [{ x: sx + (hemY - y2) * 0.2, y: hemY, k: 'hem', en: 'hem' }];
    if (hemY <= y5 + 0.01) {
      const t = (hemY - y2) / (y5 - y2);
      pts.push({ x: lerp(sx, waist[0], t), y: hemY, k: 'hem', en: 'hem' });
    } else {
      pts.push({ x: waist[0], y: y5, smooth: true });
      const hipX = sx + hipAdd, t = Math.min(1, (hemY - y5) / (y7 - y5));
      if (hemY > y7 + 0.01) { pts.push({ x: hipX, y: y7, smooth: true }); pts.push({ x: hipX + flare, y: hemY, k: 'hem', en: 'hem' }); }
      else pts.push({ x: lerp(waist[0], hipX, t), y: hemY, k: 'hem', en: 'hem' });
    }
    return pts;
  }
  /** a waist dart on a line x = dx: open at a hem at or above the waist, a diamond below it */
  function waistDart(dx, w, tipY, lowLen, hemPts, hem, drop) {
    if (w < 0.6) return null;
    if (hem <= y5 + 0.01) {
      const ww = w * Math.max(0, (hem - tipY) / (y5 - tipY)); if (ww < 0.5) return null;
      return { open: [{ x: dx + ww / 2, y: hem + drop(dx + ww / 2), dart: 1 }, { x: dx, y: tipY, dart: 2 }, { x: dx - ww / 2, y: hem + drop(dx - ww / 2), dart: 3 }] };
    }
    const low = Math.min(y5 + lowLen, hem - 3);
    return { cut: [[dx, tipY], [dx + w / 2, y5], [dx, low], [dx - w / 2, y5]] };
  }

  // ----- front -----
  // The bust dart is drafted in the shoulder (20-26-27). It is closed there and opened in the side seam (p. 84).
  const a = Math.atan2(0 - bp[1], nf - bp[0]) - Math.atan2(f27[1] - bp[1], f27[0] - bp[0]);
  const R = p => rot(p, bp, a);
  const shTip = R(f30), dirS = [shTip[0] - nf, shTip[1]], sl = Math.hypot(dirS[0], dirS[1]);
  const nwF = Math.min(wide, sl - 3), neckPt = [nf + dirS[0] / sl * nwF, dirS[1] / sl * nwF];
  const ndF = Math.max(neckPt[1] + 2.5, y21 + (NECK_DEEP[neckKind] ?? 0));
  const N = { en: 'neckline' };
  const neckF = neckKind === 'v' ? [{ x: 0, y: ndF, ...N }]
    : neckKind === 'square' ? [{ x: 0, y: ndF, smooth: true, ...N }, { x: neckPt[0] - 0.6, y: ndF, ...N }]
    : neckKind === 'sweetheart' ? [{ x: 0, y: ndF, c: [neckPt[0] * 0.45, lerp(neckPt[1], ndF, 0.2)], ...N }, { x: neckPt[0] * 0.9, y: lerp(neckPt[1], ndF, 0.68), smooth: true, ...N }]
    : neckKind === 'scoop' ? [{ x: 0, y: ndF, smooth: true, c: [neckPt[0] * 0.8, ndF, neckPt[0], lerp(neckPt[1], ndF, 0.5)], ...N }]
    : [{ x: 0, y: ndF, smooth: true, c: [neckPt[0] * (neckKind === 'boat' ? 0.5 : 0.92), ndF], ...N }];
  neckF[0].k = 'neck';
  if (opt.splitNeck) delete neckF[0].smooth;       // a collar that opens at the centre front needs the neckline to end there
  const rc = cv => cv.map(([p0, c, p1]) => [R(p0), R(c), R(p1)]);
  const fa = rc(frontArm);                                                 // underarm -> shoulder, rotated
  const under = fa[0][0];
  // slash from the side seam, 5 cm below the underarm, to the bust point
  const sdx = (sideF - inF) - sideF, sdy = y5 - y2, sL = Math.hypot(sdx, sdy), S = [sideF + sdx / sL * 5, y2 + sdy / sL * 5], S2 = R(S);
  const mid = [(S[0] + S2[0]) / 2, (S[1] + S2[1]) / 2], back2 = Math.hypot(mid[0] - bp[0], mid[1] - bp[1]), tip = [bp[0] + (mid[0] - bp[0]) / back2 * 2, bp[1] + (mid[1] - bp[1]) / back2 * 2];
  const dropF = x => (1 - x / Math.max(1, sideF)) * (hemY <= y5 + 0.01 ? 1 : 0);   // separate bodices: 1 cm lower at the centre front
  const sidePtsF = side(false), hemF = sidePtsF[sidePtsF.length - 1];
  const wdF = waistDart(bp[0], wDartF, bp[1] + 2, 11, sidePtsF, hemY, dropF);
  const front = [
    ...neckF,
    { x: neckPt[0], y: neckPt[1], k: 'sh', en: 'shoulder' },
    { x: shTip[0], y: shTip[1], k: 'arm', en: 'armhole', c: fa[2][1] },
    { x: fa[2][0][0], y: fa[2][0][1], smooth: true, c: fa[1][1] },
    { x: fa[1][0][0], y: fa[1][0][1], smooth: true, c: fa[0][1] },
    { x: under[0], y: under[1], k: 'side', en: 'side seam' },
    ...(dart > 1 ? [{ x: S2[0], y: S2[1], dart: 1 }, { x: tip[0], y: tip[1], dart: 2 }, { x: S[0], y: S[1], dart: 3 }] : []),
    ...sidePtsF.map(p => ({ ...p })),
    ...(wdF?.open || []),
    { x: 0, y: hemY + dropF(0), smooth: true },
  ];
  // the curve controls above run shoulder -> underarm, so each belongs to the point it leaves
  // opt.bust: { at: 'shoulder' | 'armhole' | 'neck' | 'waist', gathers } moves the bust dart by pivoting about the bust
  // point (p. 84): the side dart closes, and the part of the outline between it and the new place swings round.
  let gathered = null;
  if (opt.bust && opt.bust.at && opt.bust.at !== 'side' && dart > 1 && !opt.raglan && !opt.kimono && !opt.cami && shape !== 'princess') {
    const at = opt.bust.at, i1 = front.findIndex(q => q.dart === 1), turn = (q, ang) => { [q.x, q.y] = rot([q.x, q.y], bp, ang); if (q.c) { const c = []; for (let k = 0; k < q.c.length; k += 2) c.push(...rot([q.c[k], q.c[k + 1]], bp, ang)); q.c = c; } return q; };
    const mouth = (A, B) => { const mx = (A.x + B.x) / 2 - bp[0], my = (A.y + B.y) / 2 - bp[1], l = Math.hypot(mx, my) || 1, back = Math.min(3, l * 0.3); return { x: bp[0] + mx / l * back, y: bp[1] + my / l * back, dart: 2 }; };
    const open = (X0, X1) => (opt.bust.gathers ? [{ ...X0, smooth: true }, { ...X1, smooth: true }] : [{ ...X0, dart: 1 }, mouth(X0, X1), { ...X1, dart: 3 }]);
    let w = 0, key = null;
    if (at === 'waist' && hemY <= y5 + 0.01) {
      // everything from the dart down to the new place on the hem swings up
      // (if there is a waist dart already, the bust dart is added to it)
      const iH = front.findIndex(q => q.k === 'hem'), H = front[iH], C = front[front.length - 1], t = Math.max(0.15, Math.min(0.85, (H.x - bp[0]) / (H.x - C.x || 1)));
      const iW = front.findIndex((q, i) => i > iH && q.dart === 1), Xa = iW >= 0 ? front[iW] : { x: lerp(H.x, C.x, t), y: lerp(H.y, C.y, t) }, Xb = iW >= 0 ? front[iW + 2] : Xa;
      const X = { x: Xb.x, y: Xb.y }, moved = front.slice(i1 + 3, iH + 1).map(q => turn({ ...q }, a)), X1 = turn({ x: Xa.x, y: Xa.y }, a);
      front.splice(i1, front.length - i1, ...moved, ...open(X1, X), C);
      w = Math.hypot(X1.x - X.x, X1.y - X.y); key = 'hem';
    } else if (at !== 'waist') {
      let j, X0, X1;
      if (at === 'armhole') { j = front.findIndex(q => q.k === 'arm') + 1; const q = front[j]; X0 = { x: q.x, y: q.y }; X1 = { x: q.x, y: q.y, c: q.c }; key = 'arm'; }
      else if (at === 'shoulder') { j = front.findIndex(q => q.k === 'sh'); const A = front[j], B = front[j + 1]; X0 = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }; X1 = { ...X0 }; front.splice(j + 1, 0, null); j++; key = 'sh'; }
      else {
        // the neckline is cut in two half way along its last stretch
        j = front.findIndex(q => q.k === 'sh'); const A = front[j - 1], B = front[j], cs = A.c ? (A.c.length === 4 ? [[A.c[0], A.c[1]], [A.c[2], A.c[3]]] : [A.c]) : [];
        const row0 = [[A.x, A.y], ...cs, [B.x, B.y]]; let row = row0; const lft = [row[0]], rgt = [row[row.length - 1]];
        while (row.length > 1) { row = row.slice(1).map((q, i) => [lerp(row[i][0], q[0], 0.5), lerp(row[i][1], q[1], 0.5)]); lft.push(row[0]); rgt.unshift(row[row.length - 1]); }
        if (A.c) A.c = lft.slice(1, -1).flat();
        X0 = { x: row[0][0], y: row[0][1] }; X1 = { ...X0, ...(A.c ? { c: rgt.slice(1, -1).flat() } : {}) }; front.splice(j, 0, null); key = 'neck';
      }
      // everything from the new place round to the dart swings down, closing the dart in the side seam
      const i1b = front.findIndex(q => q && q.dart === 1), moved = front.slice(j + 1, i1b).map(q => turn({ ...q }, -a));
      turn(X1, -a);
      front.splice(j, i1b + 3 - j, ...open(X0, X1), ...moved);
      w = Math.hypot(X1.x - X0.x, X1.y - X0.y);
    }
    if (key && opt.bust.gathers) gathered = { key, w };
  }

  // opt.cowl: the whole front is swung out about the centre of its hem, and the neckline drawn in a shallow curve from the
  // neck point to the fold. The wedge of cloth this adds down the centre front falls in folds below the neck.
  if (opt.cowl && !opt.raglan && !opt.kimono && !opt.cami && !opt.lap && shape !== 'princess' && !(opt.bust && opt.bust.at === 'neck')) {
    const iSh = front.findIndex(q => q.k === 'sh'), o = [0, front[front.length - 1].y], th = Math.atan(8 / Math.max(20, o[1] - front[iSh].y));
    for (let i = iSh; i < front.length - 1; i++) { const q = front[i]; [q.x, q.y] = rot([q.x, q.y], o, th); if (q.c) { const c = []; for (let k = 0; k < q.c.length; k += 2) c.push(...rot([q.c[k], q.c[k + 1]], o, th)); q.c = c; } }
    if (wdF?.cut) wdF.cut = wdF.cut.map(q => rot(q, o, th));
    front.splice(0, iSh, { x: 0, y: front[iSh].y + 9, smooth: true, c: [front[iSh].x * 0.5, front[iSh].y + 9], k: 'neck', en: 'neckline' });
  }

  // ----- back -----
  const dirB = [b11[0] - nb, b11[1]], slB = Math.hypot(dirB[0], dirB[1]), nwB = Math.min(wide, slB - 3), neckB = [nb + dirB[0] / slB * nwB, dirB[1] / slB * nwB];
  const ndB = Math.max(neckB[1] + 1, y1 + (neckKind === 'boat' ? 0.5 : neckKind === 'scoop' ? 2 : 0));
  const sidePtsB = side(true);
  const wdB = waistDart(x14 / 2, wDartB, y2 + 1, 13, sidePtsB, hemY, () => 0);
  const back = [
    { x: 0, y: ndB, smooth: true, c: [neckB[0] * 0.75, ndB], k: 'neck', en: 'neckline' },
    { x: neckB[0], y: neckB[1], k: 'sh', en: 'shoulder' },
    { x: b11[0], y: b11[1], k: 'arm', en: 'armhole', c: backArm[2][1] },
    { x: backArm[2][0][0], y: backArm[2][0][1], smooth: true, c: backArm[1][1] },
    { x: backArm[1][0][0], y: backArm[1][0][1], smooth: true, c: backArm[0][1] },
    { x: backArm[0][0][0], y: backArm[0][0][1], k: 'side', en: 'side seam' },
    ...sidePtsB.map(p => ({ ...p })),
    ...(wdB?.open || []),
    { x: 0, y: hemY, smooth: true },
  ];
  // de Casteljau: a curve from p0 to p1 with controls cs (none, one or two points), cut at t
  const cut = (p0, cs, p1, t) => { let row = [p0, ...cs, p1]; const lft = [row[0]], rgt = [row[row.length - 1]]; while (row.length > 1) { row = row.slice(1).map((q, i) => [lerp(row[i][0], q[0], t), lerp(row[i][1], q[1], t)]); lft.push(row[0]); rgt.unshift(row[row.length - 1]); } return { pt: row[0], c1: lft.slice(1, -1), c2: rgt.slice(1, -1) }; };
  let raglan = null, kimono = null, cami = null, fronts = null;
  if (opt.cami && shape !== 'princess') {
    // A camisole: no shoulders. The front is cut across above the bust and the back straight across at the underarm;
    // a short edge is marked off on each for the end of a strap.
    const w = opt.cami.w || 1, yT = bp[1] - 9, iS = front.findIndex(q => q.k === 'side'), und = front[iS], xb = x14 / 2 + 2, yB = y2 + 0.5;
    front.splice(0, iS, { x: 0, y: opt.cami.v ? bp[1] - 1.5 : yT + 1.5, ...(opt.cami.v ? {} : { smooth: true }), k: 'top', en: 'top edge' }, { x: bp[0] - w / 2, y: yT, k: 'tab', en: 'strap' }, { x: bp[0] + w / 2, y: yT, k: 'arm', en: 'armhole edge', c: [lerp(bp[0], und.x, 0.45), und.y - 1] });
    back.splice(0, back.findIndex(q => q.k === 'side'), { x: 0, y: yB, smooth: true, k: 'top', en: 'top edge' }, { x: xb - w / 2, y: yB, k: 'tab', en: 'strap' }, { x: xb + w / 2, y: yB, k: 'arm', en: 'armhole edge' });
    cami = { front: yT, back: yB, xf: bp[0], xb };
  } else if (opt.lap && !opt.raglan && !opt.kimono && shape !== 'princess') {
    // A front that opens: two fronts, each carried `lap` past the centre front as a button stand, so they overlap by
    // twice that. The part of the neckline and of the hem that lies in the overlap is an edge of its own, so the two
    // fronts can be joined there.
    const iSh = front.findIndex(q => q.k === 'sh'), lap = Math.min(opt.lap, front[iSh].x - 2);
    let j = 0; while (j < iSh - 1 && front[j + 1].x < lap) j++;
    const A = front[j], Bn = front[j + 1], cs = A.c ? (A.c.length === 4 ? [[A.c[0], A.c[1]], [A.c[2], A.c[3]]] : [A.c]) : [];
    let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const t = (lo + hi) / 2; if (cut([A.x, A.y], cs, [Bn.x, Bn.y], t).pt[0] < lap) lo = t; else hi = t; }
    const sp = cut([A.x, A.y], cs, [Bn.x, Bn.y], lo), plain = q => { const o = { x: q.x, y: q.y, smooth: true }; if (q.c) o.c = q.c; return o; };
    const C = front[front.length - 1], prev = front[front.length - 2], list = [{ x: -lap, y: front[0].y, k: 'lap', en: 'button stand' }, ...front.slice(0, j).map(plain), { x: A.x, y: A.y, smooth: true, ...(A.c ? { c: sp.c1.flat() } : {}) },
      { x: sp.pt[0], y: sp.pt[1], k: 'neck', en: 'neckline', ...(A.c ? { c: sp.c2.flat() } : {}) }, ...front.slice(j + 1, -1),
      ...(prev.x > lap + 0.5 ? [{ x: lap, y: lerp(C.y, prev.y, lap / prev.x), k: 'lapHem', en: 'button stand' }] : []), { x: 0, y: C.y, smooth: true }, { x: -lap, y: C.y, k: 'edge', en: 'front edge' }];
    fronts = sd => { const o = ring(list, sd); let next = o.pts.length + 1; if (wdF?.cut) o.cuts = [(sd > 0 ? wdF.cut : wdF.cut.map(q => [-q[0], q[1]]).reverse()).map(q => ({ id: next++, x: r2(q[0]), y: r2(q[1]) }))]; o.nextPt = next; return o; };
  }
  if (opt.raglan) {
    // Raglan (pp. 100-101): the shoulder of the bodice, above a line from the neck to the balance point of the armscye,
    // is cut away and becomes part of the sleeve. take(list, curves, lower) does that to one half outline.
    const take = (list, curves, lower) => {
      const iSh = list.findIndex(q => q.k === 'sh'), iSide = list.findIndex(q => q.k === 'side'), N = list[iSh], T = list[iSh + 1], prev = list[iSh - 1];
      // the neck point of the raglan line: 3 cm round the neckline from the shoulder
      const cs = prev.c ? (prev.c.length === 4 ? [[prev.c[0], prev.c[1]], [prev.c[2], prev.c[3]]] : [prev.c]) : [];
      let t = 1, L = 0, last = [N.x, N.y];
      while (t > 0.05 && L < 3) { t -= 0.01; const q = cut([prev.x, prev.y], cs, [N.x, N.y], t).pt; L += Math.hypot(q[0] - last[0], q[1] - last[1]); last = q; }
      const nk = cut([prev.x, prev.y], cs, [N.x, N.y], t); if (prev.c) prev.c = nk.c1.flat();
      // the balance point: `lower` along the armscye from the underarm
      let acc = 0, ci = 0, tt = 1;
      for (; ci < curves.length; ci++) { const len = polyLen(sample([curves[ci]])); if (acc + len >= lower || ci === curves.length - 1) { tt = Math.min(1, (lower - acc) / len); break; } acc += len; }
      const [a0, c0] = curves[ci], bal = quadAt(a0, c0, curves[ci][2], tt), ctl = [lerp(a0[0], c0[0], tt), lerp(a0[1], c0[1], tt)];
      const low = []; for (let k = ci; k >= 1; k--) low.push({ x: curves[k][0][0], y: curves[k][0][1], smooth: true, c: curves[k - 1][1] });
      list.splice(iSh, iSide - iSh, { x: nk.pt[0], y: nk.pt[1], k: 'rag', en: 'raglan seam' }, { x: bal[0], y: bal[1], k: 'arm', en: 'armhole', c: ctl }, ...low);
      return { T: [T.x, T.y], N: [N.x, N.y], R: nk.pt, A: bal };
    };
    raglan = { f: take(front, fa, fl), b: take(back, backArm, bl) };
  } else if (opt.kimono) {
    // Kimono: the sleeve is cut in one with the bodice. The overarm seam carries on from the shoulder, the underarm seam
    // runs from the wrist to a lowered underarm and curves into the side seam. The bust dart is left unsewn: it opens into the underarm, as ease.
    const { below, half: wH, deep = 3 } = opt.kimono;      // deep: how far down the side seam the underarm is (dolman, batwing)
    let underLen = null;
    const build = (list, sidePts, under, wdOpen) => {
      const iSh = list.findIndex(q => q.k === 'sh'), N = list[iSh], T = list[iSh + 1], l = Math.hypot(T.x - N.x, T.y - N.y), nx = sidePts[0];
      let dx = (T.x - N.x) / l, dy = (T.y - N.y) / l;
      const s1 = Math.hypot(nx.x - under[0], nx.y - under[1]) || 1, dp = Math.max(1, Math.min(deep, s1 - 1.5, y5 - y2 - 1)), U = [under[0] + (nx.x - under[0]) / s1 * dp, under[1] + (nx.y - under[1]) / s1 * dp];
      const wrist = () => { const WT = [T.x + dx * (H + below), T.y + dy * (H + below)]; return [WT, [WT[0] - dy * wH, WT[1] + dx * wH]]; };
      // The front shoulder has turned with the bust dart, so its sleeve would hang at another angle and its underarm seam would
      // not match the back's: the front sleeve is swung about the shoulder point until the two seams are the same length.
      if (underLen !== null) {
        const a0 = Math.atan2(dy, dx), len = t => { dx = Math.cos(a0 + t); dy = Math.sin(a0 + t); const WB = wrist()[1]; return Math.hypot(WB[0] - U[0], WB[1] - U[1]); };
        // the nearest angle, either way, at which the length is right
        const d0 = len(0) - underLen; let best = 0;
        scan: for (let k = 1; k <= 35; k++) for (const sg of [1, -1]) {
          if ((len(sg * k * 0.02) - underLen) * (len(sg * (k - 1) * 0.02) - underLen) <= 0) {
            let lo = sg * (k - 1) * 0.02, hi = sg * k * 0.02; const sLo = Math.sign(len(lo) - underLen) || Math.sign(d0) || 1;
            for (let q = 0; q < 30; q++) { const mid = (lo + hi) / 2; if (Math.sign(len(mid) - underLen) === sLo) lo = mid; else hi = mid; }
            best = (lo + hi) / 2; break scan;
          }
        }
        len(best);
      }
      const [WT, WB] = wrist();
      // a very short sleeve cannot be swung far enough: its cuff is made wider or narrower on the front instead
      if (underLen !== null && Math.abs(Math.hypot(WB[0] - U[0], WB[1] - U[1]) - underLen) > 0.2) {
        const along = (U[0] - WT[0]) * -dy + (U[1] - WT[1]) * dx, off2 = (U[0] - WT[0]) ** 2 + (U[1] - WT[1]) ** 2 - along * along;
        const w = Math.max(5, along - Math.sqrt(Math.max(0, underLen * underLen - off2)));
        WB[0] = WT[0] - dy * w; WB[1] = WT[1] + dx * w;
      }
      const l1 = Math.hypot(WB[0] - U[0], WB[1] - U[1]) || 1;
      if (underLen === null) underLen = l1;
      const l2 = Math.hypot(nx.x - U[0], nx.y - U[1]) || 1, r1 = Math.min(8, l1 * 0.4), r2x = Math.min(8, l2 * 0.5);
      const out = [...list.slice(0, iSh), { x: N.x, y: N.y, k: 'over', en: 'overarm seam' }, { x: WT[0], y: WT[1], k: 'cuff', en: 'cuff' }, { x: WB[0], y: WB[1], k: 'side', en: 'side seam' },
        { x: U[0] + (WB[0] - U[0]) / l1 * r1, y: U[1] + (WB[1] - U[1]) / l1 * r1, smooth: true, c: U }, { x: U[0] + (nx.x - U[0]) / l2 * r2x, y: U[1] + (nx.y - U[1]) / l2 * r2x, smooth: true },
        ...sidePts.map(q => ({ ...q })), ...(wdOpen || []), { ...list[list.length - 1] }];
      list.splice(0, list.length, ...out);
      return [T.x, T.y, Math.atan2(dy, dx) * 180 / Math.PI];
    };
    const kb = build(back, sidePtsB, [sideB, y2], wdB?.open);
    kimono = { f: build(front, sidePtsF, [sideF, y2], wdF?.open), b: kb };
  }
  const finish = (halfPts, wd) => {
    const w = whole(halfPts); let next = w.pts.length + 1;
    const cuts = wd?.cut ? [1, -1].map(s => (s > 0 ? wd.cut : wd.cut.map(p => [-p[0], p[1]]).reverse()).map(p => ({ id: next++, x: r2(p[0]), y: r2(p[1]) }))) : null;
    // a point on the centre line that the neckline or hem only passes through keeps the edge in one piece
    return { pts: w.pts, ids: w.ids, cuts, nextPt: next };
  };
  const hem = { f: hemF.x, b: sidePtsB[sidePtsB.length - 1].x, y: hemY, drop: hemY - y5 };
  if (shape === 'princess') {
    // Princess seams (the bust dart moved to the shoulder and carried on through the waist dart, pp. 86-87): each side
    // of the seam is one leg of the bust dart and one side of the waist dart, so the side panel is the draft before the
    // dart was moved, and the centre panel is the draft with it closed.
    const P = { en: 'princess seam' }, back1 = q => rot(q, bp, -a);
    const line = (x, w, tipY, sgn, drop) => {
      if (hemY <= y5 + 0.01) { const ww = w * Math.max(0, (hemY - tipY) / (y5 - tipY)), hx = x + sgn * ww / 2; return [{ x: hx, y: hemY + drop(hx) }]; }
      const low = Math.min(y5 + 12, hemY - 3);
      return [{ x: x + sgn * w / 2, y: y5 }, { x, y: low }, { x, y: hemY }];
    };
    const M = [lerp(neckPt[0], shTip[0], 0.5), lerp(neckPt[1], shTip[1], 0.5)], M1 = back1(M);
    const inF2 = line(bp[0], wDartF, bp[1], -1, dropF), outF = line(bp[0], wDartF, bp[1], 1, dropF);
    // (fromArm: the seams start in the armholes instead, at the point where the armscye turns into the shoulder part)
    const upF = fromArm ? [{ x: shTip[0], y: shTip[1], k: 'arm', en: 'armhole', c: fa[2][1] }, { x: fa[2][0][0], y: fa[2][0][1], k: 'pr', ...P }] : [{ x: M[0], y: M[1], k: 'pr', ...P }];
    const cf = [...neckF, { x: neckPt[0], y: neckPt[1], k: 'sh', en: 'shoulder' }, ...upF, { x: bp[0], y: bp[1], smooth: true },
      ...inF2.map((q, i) => (i === inF2.length - 1 ? { ...q, k: 'hem', en: 'hem' } : { ...q, smooth: true })), { x: 0, y: hemY + dropF(0), smooth: true }];
    through(cf, cf.findIndex(q => q.k === 'pr'), cf.findIndex(q => q.k === 'hem'));
    const sf = [...(fromArm ? [{ x: f31[0], y: f31[1], k: 'arm', en: 'armhole', c: frontArm[1][1] }] : [{ x: M1[0], y: M1[1], k: 'sh', en: 'shoulder' }, { x: f30[0], y: f30[1], k: 'arm', en: 'armhole', c: frontArm[2][1] }, { x: f31[0], y: f31[1], smooth: true, c: frontArm[1][1] }]), { x: Df[0], y: Df[1], smooth: true, c: frontArm[0][1] },
      { x: sideF, y: y2, k: 'side', en: 'side seam' }, ...sidePtsF.map(q => ({ ...q })),
      ...outF.reverse().map((q, i) => (i === 0 ? { ...q, k: 'pr', ...P } : { ...q, smooth: true })), { x: bp[0], y: bp[1], smooth: true }];
    through(sf, sf.findIndex(q => q.k === 'pr'), sf.length);
    const xd = x14 / 2, tipB = y2 + 1, Mb = [lerp(neckB[0], b11[0], 0.5), lerp(neckB[1], b11[1], 0.5)];
    const inB2 = line(xd, wDartB, tipB, -1, () => 0), outB = line(xd, wDartB, tipB, 1, () => 0);
    const cb = [{ x: 0, y: ndB, smooth: true, c: [neckB[0] * 0.75, ndB], k: 'neck', en: 'neckline' }, { x: neckB[0], y: neckB[1], k: 'sh', en: 'shoulder' }, ...(fromArm ? [{ x: b11[0], y: b11[1], k: 'arm', en: 'armhole', c: backArm[2][1] }, { x: b16[0], y: b16[1], k: 'pr', ...P }] : [{ x: Mb[0], y: Mb[1], k: 'pr', ...P }]), { x: xd, y: tipB, smooth: true },
      ...inB2.map((q, i) => (i === inB2.length - 1 ? { ...q, k: 'hem', en: 'hem' } : { ...q, smooth: true })), { x: 0, y: hemY, smooth: true }];
    through(cb, cb.findIndex(q => q.k === 'pr'), cb.findIndex(q => q.k === 'hem'));
    const sb = [...(fromArm ? [{ x: b16[0], y: b16[1], k: 'arm', en: 'armhole', c: backArm[1][1] }] : [{ x: Mb[0], y: Mb[1], k: 'sh', en: 'shoulder' }, { x: b11[0], y: b11[1], k: 'arm', en: 'armhole', c: backArm[2][1] }, { x: b16[0], y: b16[1], smooth: true, c: backArm[1][1] }]), { x: Db[0], y: Db[1], smooth: true, c: backArm[0][1] },
      { x: sideB, y: y2, k: 'side', en: 'side seam' }, ...sidePtsB.map(q => ({ ...q })),
      ...outB.reverse().map((q, i) => (i === 0 ? { ...q, k: 'pr', ...P } : { ...q, smooth: true })), { x: xd, y: tipB, smooth: true }];
    through(sb, sb.findIndex(q => q.k === 'pr'), sb.length);
    return { fromArm, panels: { cf: whole(cf), sf: s => ring(sf, s), cb: whole(cb), sb: s => ring(sb, s) }, armhole: { fu, fl, bu, bl, H }, hem, m };
  }
  return { front: finish(front, wdF), back: finish(back, wdB), armhole: { fu, fl, bu, bl, H, drop: dropSh }, hem, raglan, kimono, gathered, cami, fronts, m };
}

// ---------- one-piece sleeve (p. 70) ----------

/**
 * arm: the armscye lengths from bodice(). opt: { below: length below the sleeve head (cm), full: true for the block's own length,
 * widen: factor at the hem, head: extra cm of sleeve head height, spread: factor on the width of the head }.
 * Returns { pts, ids } with edges cap back (ids.capB), underarm back (ids.underB), hem (ids.hem), underarm front (ids.underF), cap front (ids.capF).
 * The front of the sleeve is at +x when left is false.
 */
export function sleeve(m0, arm, opt = {}) {
  const m = measures(m0), H0 = arm.H, H = H0 + (opt.head || 0), sp = opt.spread || 1, s = opt.left ? -1 : 1;
  const root = (d, h) => Math.sqrt(Math.max(0.25, d * d - h * h));
  // 5-7: front upper armscye + 1; 7-9: back upper + 1; 5-11: front lower - 0.3; 9-12: back lower - 0.3
  const x5 = root(arm.fu + 1, 0.75 * H0) * sp, x11 = x5 + root(arm.fl - 0.3, 0.25 * H0) * sp;
  const x9 = root(arm.bu + 1, 0.5 * H0) * sp, x12 = x9 + root(arm.bl - 0.3, 0.5 * H0) * sp;
  const P7 = [0, 0], P5 = [s * x5, 0.75 * H], P11 = [s * x11, H], P9 = [-s * x9, 0.5 * H], P12 = [-s * x12, H];
  /** control of a quadratic from a to b that bows by `rise` (cm) at the fraction t along it, to the left of a -> b when positive */
  const bow = (a2, b2, rise, t = 0.5) => { const dx = b2[0] - a2[0], dy = b2[1] - a2[1], L = Math.hypot(dx, dy) || 1, k = rise / (2 * t * (1 - t)); return [lerp(a2[0], b2[0], t) - dy / L * k, lerp(a2[1], b2[1], t) + dx / L * k]; };
  const up = (a2, b2, rise, t) => { const c = bow(a2, b2, rise, t), d = bow(a2, b2, -rise, t); return c[1] < d[1] ? c : d; };      // bows upward (raise)
  const down = (a2, b2, rise, t) => { const c = bow(a2, b2, rise, t), d = bow(a2, b2, -rise, t); return c[1] > d[1] ? c : d; };  // bows downward (hollow)
  const full = Math.max(H + 12, m.sleeveLength), below = opt.full ? full - H : Math.min(full - H, opt.below ?? full - H), len = H + below, t = below / (full - H);
  // the wrist is the underarm width squared down and narrowed 4 cm (the book says 3 to 5)
  const narrow = (opt.narrow ?? 4) * t, wf = (x11 - narrow / 2) * (opt.widen || 1), wb = (x12 - narrow / 2) * (opt.widen || 1);
  const pts = [
    { x: P7[0], y: P7[1], k: 'capB', en: 'cap', c: up(P7, P9, 1) },
    { x: P9[0], y: P9[1], smooth: true, c: down(P9, P12, 0.75) },
    { x: P12[0], y: P12[1], k: 'underB', en: 'underarm' },
    { x: -s * wb, y: len, k: 'hem', en: 'cuff', ...(opt.g ? { g: opt.g } : {}) },
    { x: s * wf, y: len, k: 'underF', en: 'underarm' },
    { x: P11[0], y: P11[1], k: 'capF', en: 'cap', c: down(P11, P5, 1) },
    { x: P5[0], y: P5[1], smooth: true, c: up(P5, P7, 2, 2 / 3) },
  ];
  if (opt.raglan) {
    // The two pieces cut from the bodice shoulders are laid on the sleeve head with their shoulder points at its top and
    // their armscye ends at the balance points; the gap left between the two shoulder lines is the shoulder dart.
    const lay = (sec, bal) => {
      let best = null;
      for (const fl of [1, -1]) {
        const rel = q => [fl * (q[0] - sec.T[0]), q[1] - sec.T[1]], A = rel(sec.A), ang = Math.atan2(bal[1], bal[0]) - Math.atan2(A[1], A[0]);
        const put = q => rot(rel(q), [0, 0], ang), N = put(sec.N);
        if (!best || N[1] < best.N[1]) best = { N, R: put(sec.R) };
      }
      return best;
    };
    const F = lay(opt.raglan.f, P5), B = lay(opt.raglan.b, P9);
    pts.splice(0, pts.length,
      { x: P5[0], y: P5[1], k: 'ragF', en: 'raglan seam' }, { x: F.R[0], y: F.R[1], k: 'neck', en: 'neckline' },
      { x: F.N[0], y: F.N[1], dart: 1 }, { x: 0, y: 0, dart: 2 }, { x: B.N[0], y: B.N[1], dart: 3 },
      { x: B.R[0], y: B.R[1], k: 'ragB', en: 'raglan seam' }, { x: P9[0], y: P9[1], k: 'capB', en: 'cap', c: down(P9, P12, 0.75) },
      { x: P12[0], y: P12[1], k: 'underB', en: 'underarm' }, { x: -s * wb, y: len, k: 'hem', en: 'cuff', ...(opt.g ? { g: opt.g } : {}) },
      { x: s * wf, y: len, k: 'underF', en: 'underarm' }, { x: P11[0], y: P11[1], k: 'capF', en: 'cap', c: down(P11, P5, 1) });
  }
  const ids = {}, out = pts.map((p, i) => { const { k, ...q } = p; if (k) ids[k] = i + 1; q.id = i + 1; q.x = r2(q.x); q.y = r2(q.y); if (q.c) q.c = q.c.map(r2); return q; });
  return { pts: out, ids, natural: (x11 + x12 - narrow) / (wf + wb) };
}

// ---------- skirt (pp. 24, 26, 34) ----------

/** kind: 'straight' | 'aline'; len: skirt length. Returns { front, back } each { pts, ids } with edges waist, side seams, hem. */
export function skirt(m0, kind, len, opt = {}) {
  const m = measures(m0), hd = m.waistToHip, god = opt.godet ? Math.min(opt.godet, len - hd - 3) : 0;
  function panel(isBack) {
    const hipW = m.hip / 4 + (isBack ? 1.5 : 0);                        // 5-7; the front is what is left of half the hip plus 1.5
    // 1-9 quarter waist plus 4 (two 2 cm darts); 2-15 quarter waist plus 2.5 (one dart). A straighter figure gets smaller darts.
    const book = isBack ? [[1 / 3, 2, 14], [2 / 3, 2, 13]] : [[2 / 3, 2.5, 12]];
    // (the book's waist has no ease at all; 0.5 cm a quarter is added here so the cloth, which has thickness, can close)
    const k = Math.max(0, Math.min(1, (hipW - m.waist / 4 - 1.5) / book.reduce((t, d) => t + d[1], 0)));
    const total = book.reduce((t, d) => t + d[1], 0) * k;
    let W = [m.waist / 4 + 0.5 + total, -1.25];                                 // 9-10, 15-16: 1.25 cm up at the side
    const wl = Math.hypot(W[0], W[1]), ux = W[0] / wl, uy = W[1] / wl;
    // a dart of width w and length L whose middle is at `at` along the waist line, squared down from that line
    const dartAt = (at, w, L) => ({ a: [ux * (wl * at - w / 2), uy * (wl * at - w / 2)], b: [ux * (wl * at + w / 2), uy * (wl * at + w / 2)], tip: [ux * wl * at - uy * L, uy * wl * at + ux * L], w });
    let darts = book.map(([at, w, L]) => dartAt(at, w * k, L)).filter(d => d.w > 0.5), hip = [hipW, hd], hem = [hipW, len];
    const through = [];                                                   // waist points left where a dart was closed
    let slashX = 0;
    if (kind === 'aline') {
      // p. 34. Front: the dart becomes two, at the thirds of the waist, and both are closed. Back: the two darts are
      // halved and closed, and the halves left over make one dart midway between them. Closing a dart swings all that is
      // outside it round the dart point and opens the hem. Then 2.5 cm of flare is added at the side seam.
      const closing = isBack ? book.map(([at, w, L]) => dartAt(at, w * k / 2, L)) : [1 / 3, 2 / 3].map(at => dartAt(at, total / 2, 12));
      const keepW = isBack ? total / 2 : 0;
      // the halves that stay in the back waist are taken out of its length here and put back as the new dart below
      if (keepW) { W = [W[0] - ux * keepW, W[1] - uy * keepW]; closing[1].a = [closing[1].a[0] - ux * keepW / 2, closing[1].a[1] - uy * keepW / 2]; closing[1].b = [closing[1].b[0] - ux * keepW / 2, closing[1].b[1] - uy * keepW / 2]; closing[1].tip = [closing[1].tip[0] - ux * keepW / 2, closing[1].tip[1] - uy * keepW / 2]; }
      for (let i = 0; i < closing.length; i++) {
        const d = closing[i], ang = Math.atan2(d.a[1] - d.tip[1], d.a[0] - d.tip[0]) - Math.atan2(d.b[1] - d.tip[1], d.b[0] - d.tip[0]), R = q => rot(q, d.tip, ang);
        W = R(W); hip = R(hip); hem = R(hem);
        for (let j = i + 1; j < closing.length; j++) for (const key of ['a', 'b', 'tip']) closing[j][key] = R(closing[j][key]);
        through.push(d.a.slice()); slashX = Math.max(slashX, d.tip[0]);
      }
      hem = [hem[0] + 2.5, hem[1]];
      darts = [];
      if (keepW > 0.5 && through.length > 1) {
        const A = through[0], B = through[1], vx = B[0] - A[0], vy = B[1] - A[1], l = Math.hypot(vx, vy) || 1, c = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        // open the waist by the dart's width at its place: everything outside it moves out along the waist
        const sh = q => [q[0] + vx / l * keepW, q[1] + vy / l * keepW];
        through[1] = sh(through[1]); W = sh(W); hip = sh(hip); hem = sh(hem);
        darts = [{ a: c, b: sh(c), tip: [c[0] + vx / l * keepW / 2 - vy / l * 13.5, c[1] + vy / l * keepW / 2 + vx / l * 13.5], w: keepW }];
      }
    }
    // half outline: centre waist, along the waist to the side, down the side seam, the hem back to the centre
    const items = [...through.map(q => ({ x: q[0], pts: [{ x: q[0], y: q[1], smooth: true }] })), ...darts.map(d => ({ x: d.a[0], pts: [{ x: d.a[0], y: d.a[1], dart: 1 }, { x: d.tip[0], y: d.tip[1], dart: 2 }, { x: d.b[0], y: d.b[1], dart: 3 }] }))].sort((p, q) => p.x - q.x);
    const sdx = hip[0] - W[0], sdy = hip[1] - W[1], sLen = Math.hypot(sdx, sdy) || 1;
    const pts = [
      { x: 0, y: 0, smooth: true, k: 'waist', en: 'waist', hd: 1 },
      ...items.flatMap(it => it.pts),
      // the side seam curves outwards 0.5 cm between the waist and the hip
      { x: W[0], y: W[1], k: 'side', en: 'side seam', c: [(W[0] + hip[0]) / 2 + sdy / sLen, (W[1] + hip[1]) / 2 - sdx / sLen] },
      { x: hip[0], y: hip[1], smooth: true },
      // godets: the side seam is left open below `low`, and the hem is slit half way across each quarter
      ...(god > 0 ? [{ x: hem[0], y: len - god, k: 'low', en: 'godet seam' }] : []),
      { x: hem[0], y: hem[1], k: 'hem', en: 'hem' },
      ...(god > 0 ? [{ x: hipW / 2 + 0.3, y: len, k: 'gA', en: 'godet seam' }, { x: hipW / 2, y: len - god, k: 'gB', en: 'godet seam' }, { x: hipW / 2 - 0.3, y: len, k: 'hem2', en: 'hem' }] : []),
      ...(slashX > 0 ? [{ x: slashX, y: len, smooth: true }] : []),
      { x: 0, y: len, smooth: true },
    ];
    return whole(pts);
  }
  return { front: panel(false), back: panel(true), godet: god };
}

// ---------- trousers (pp. 44-48) ----------

/** Flat width of the leg at the knee and at the ankle (cm), for each leg shape. */
export const LEGS = { straight: [24.6, 22], tapered: [21, 16], bootcut: [21, 25], wide: [31, 32], culottes: [40, 46] };
/**
 * The trouser block: one front and one back leg, each drawn about its crease line (x = 0), the side seam at +x, y down
 * from the waist. opt: { kind (a key of LEGS), len (waist to hem), drop (how far below the natural waist the top is cut),
 * easy (no darts: the waist is as wide as the hip, for elastic) }.
 * Returns { front, back: lists for ring(), rise, len, waist: the waist the top edge is drafted to }.
 */
export function trousers(m0, opt = {}) {
  const m = measures(m0), drop = opt.drop || 0, floor = m0.waistToFloor || m.waistToKnee * 1.75;
  const R0 = Math.max(m.waistToHip + 4, 0.29 * floor + 3), R = R0 - drop, hd = Math.max(2, m.waistToHip - drop), full = floor - 5 - drop;
  const len = opt.below != null ? R + opt.below : Math.max(R + 3, Math.min(full, (opt.len || full + drop) - drop)), yK = R + (full - R) / 2 - 5;
  const waist = lerp(m.waist, m.hip, Math.min(1, drop / m.waistToHip)), [kw, bw] = LEGS[opt.kind] || LEGS.straight;
  const a5 = m.hip / 12 + 1.5, fk = m.hip / 16 + 0.5, spare = (m.hip - waist) / 4;
  function leg(isBack) {
    const add = isBack ? 1 : 0, cx = isBack ? -0.75 * a5 : -a5;                       // the centre line: 5-6-7, or 16-17-18 on the back
    const pl = !isBack && opt.pleat && !opt.easy ? 4 : 0, hipX = cx + m.hip / 4 + (isBack ? 1.5 : 0.5) + pl / 2, forkX = isBack ? -a5 - fk - (fk / 2 + 0.5) : -a5 - fk, forkY = R + (isBack ? 0.5 : 0);
    const kn = kw / 2 - 0.5 + 0.8 + add, bt = bw / 2 - 0.5 + add;                     // half widths at the knee and the hem
    // the leg seams as lines through the hip (or fork), the knee and the hem; a short leg is cut across them
    const at = (pts, y) => { for (let i = 1; i < pts.length; i++) if (y <= pts[i][1] || i === pts.length - 1) return lerp(pts[i - 1][0], pts[i][0], (y - pts[i - 1][1]) / (pts[i][1] - pts[i - 1][1] || 1)); };
    const sideLine = [[hipX, hd], [kn, yK], [bt, full]], inLine = [[forkX, forkY], [-kn, yK], [-bt, full]];
    const dartW = opt.easy ? 0 : Math.max(0, Math.min(isBack ? 3.5 : 2, spare * (isBack ? 0.55 : 0.35))), W0 = isBack ? [cx + 2, -2] : [cx + 1, 0];
    let W1, darts = [], gW = 0;
    if (opt.easy) { W0[0] = cx; W1 = [hipX, 0]; }
    else {
      const L = waist / 4 + 0.5 + dartW + pl; W1 = [W0[0] + Math.sqrt(Math.max(1, L * L - W0[1] * W0[1])), 0];
      if (W1[0] > hipX) W1[0] = hipX;
      // opt.pleat: the front is cut wider, and the extra, with the dart, is folded into the waist
      if (pl) gW = (waist / 4 + 0.5) / Math.hypot(W1[0] - W0[0], W1[1] - W0[1]);
      else if (dartW > 0.5) {
        const wl = Math.hypot(W1[0] - W0[0], W1[1] - W0[1]), ux = (W1[0] - W0[0]) / wl, uy = (W1[1] - W0[1]) / wl, mid = isBack ? wl / 2 : Math.max(dartW, Math.min(wl - dartW, -W0[0] / ux)), dl = Math.min(isBack ? 12 : 10, hd - 2);
        darts = [{ x: W0[0] + ux * (mid - dartW / 2), y: W0[1] + uy * (mid - dartW / 2), dart: 1 }, { x: W0[0] + ux * mid - uy * dl, y: W0[1] + uy * mid + ux * dl, dart: 2 }, { x: W0[0] + ux * (mid + dartW / 2), y: W0[1] + uy * (mid + dartW / 2), dart: 3 }];
      }
    }
    const short = len < yK - 2, sdx = hipX - W1[0], sL = Math.hypot(sdx, hd) || 1;
    const midIn = [(forkX - kn) / 2 + (isBack ? 1.25 : 0.75) * 2, (forkY + yK) / 2];
    return [
      { x: W0[0], y: W0[1], k: 'waist', en: 'waist', hd: 1, ...(opt.easy ? { g: r2((waist / 4 + 0.5) / (hipX - cx)) } : gW ? { g: r2(gW) } : {}) },
      ...darts,
      { x: W1[0], y: W1[1], k: 'side', en: 'side seam', c: [(W1[0] + hipX) / 2 + hd / sL * 0.6, hd / 2 - sdx / sL * 0.6] },
      { x: hipX, y: hd, smooth: true },
      ...(short ? [] : [{ x: kn, y: yK, smooth: true }]),
      { x: at(sideLine, len), y: len, k: 'hem', en: 'hem' },
      { x: at(inLine, len), y: len, k: 'inside', en: 'inside leg' },
      ...(short ? [] : [{ x: -kn, y: yK, smooth: true, c: midIn }]),
      // the crutch seam: a curve from the fork into the centre line at the hip, then straight up to the waist
      { x: forkX, y: forkY, k: 'crutch', en: 'crutch seam', c: [cx, forkY] },
      { x: cx, y: isBack ? R / 2 : hd, smooth: true },
    ];
  }
  return { front: leg(false), back: leg(true), rise: R, len, waist };
}

// ---------- corset ----------

/**
 * A strapless corset in panels: centre front, two side fronts, two side backs and centre back, from above the bust to
 * the high hip, with no ease. Each panel is as wide at every level as its share of the body there, and is drawn about
 * its own middle, so that the seams between the panels carry all of the shaping (as the gores of a globe do).
 * Returns { cf, cb (whole pieces), sf(s), sb(s) (one-sided, s = -1 for the mirror image), at: { sf, sb } (how far the
 * middle of a side panel is from the centre line, round the body at the bust) }.
 */
export function corset(m0) {
  const m = measures(m0), yb = m.bustLevel, yw = yb + (m0.bustToWaist || m.napeToWaist - yb + 1.5), yh = yw + 10;
  const high = m.waist + (m.hip - m.waist) * Math.min(1, 10 / m.waistToHip) ** 0.7;
  const pw = (ys, vs) => y => { if (y <= ys[0]) return vs[0]; for (let i = 1; i < ys.length; i++) if (y <= ys[i]) return lerp(vs[i - 1], vs[i], (y - ys[i - 1]) / (ys[i] - ys[i - 1])); return vs[vs.length - 1]; };
  const L = [yb - 9, yb, yw, yh];
  const G = pw(L, [0.92 * m.bust / 2, m.bust / 2 + 0.5, m.waist / 2 + 0.5, high / 2 + 0.5]);       // half the body, centre front to centre back
  const xbp = (m.chest + m.dart) / 4, sF = pw(L, [xbp - 0.5, xbp, xbp * 0.68, xbp * 0.8]);           // the front seam passes over the bust point
  const eS = pw(L, [1.2, 1.2, 0.3, -0.3]), sS = y => G(y) / 2 + eS(y), sB = y => (sS(y) + G(y)) / 2;
  // the top and bottom edges, at each seam: centre front, front seam, side, back seam, centre back
  const T = [yb - 5, yb - 8.5, yb + 0.5, yb + 1, yb + 1.5], B = [yw + 13, yw + 10.5, yw + 8, yw + 9, yw + 10];
  const levels = (y0, y1) => [y0, ...[yb, yw].filter(y => y > y0 + 1.5 && y < y1 - 1.5), y1];
  const P = { en: 'princess seam' };
  // a centre panel, as a half: w(y) is its half width
  const centre = (w, t0, t1, b0, b1) => {
    const ys = levels(t1, b1), list = [{ x: 0, y: t0, smooth: true, en: 'top edge', hd: 1 }, ...ys.map((y, i) => ({ x: w(y), y, ...(i === 0 ? { k: 'pr', ...P } : i === ys.length - 1 ? { k: 'hem', en: 'hem' } : { smooth: true }) })), { x: 0, y: b0, smooth: true }];
    through(list, 1, ys.length);
    return whole(list);
  };
  // a side panel about its own middle: edge `a` (at -x) and edge `b` (at +x), each with its key and name
  const side = (w, ta, tb, ba, bb, ka, kb) => {
    const ya = levels(ta, ba), yv = levels(tb, bb);
    const list = [...yv.map((y, i) => ({ x: w(y) / 2, y, ...(i === 0 ? { k: kb[0], en: kb[1] } : i === yv.length - 1 ? { k: 'hem', en: 'hem' } : { smooth: true }) })),
      ...ya.slice().reverse().map((y, i) => ({ x: -w(y) / 2, y, ...(i === 0 ? { k: ka[0], en: ka[1] } : i === ya.length - 1 ? { k: 'top', en: 'top edge' } : { smooth: true }) }))];
    through(list, 0, yv.length - 1); through(list, yv.length, list.length - 1);
    return s => ring(list, s);
  };
  return {
    cf: centre(sF, T[0], T[1], B[0], B[1]), cb: centre(y => G(y) - sB(y), T[4], T[3], B[4], B[3]),
    sf: side(y => sS(y) - sF(y), T[1], T[2], B[1], B[2], ['pr', 'princess seam'], ['side', 'side seam']),
    sb: side(y => sB(y) - sS(y), T[3], T[2], B[3], B[2], ['pr', 'princess seam'], ['side', 'side seam']),
    at: { sf: (sF(yb) + sS(yb)) / 2, sb: G(yb) - (sS(yb) + sB(yb)) / 2 }, drop: 9,
  };
}
