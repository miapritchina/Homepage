// Parametric mannequin.
// Units are centimetres. y is up, +z is the front of the body, +x is the
// body's left (the viewer's right when looking at the front).
//
// The torso is one radial function r(theta, y) sampled into a table, so the
// mesh you see and the surface the cloth collides with are the same thing.
// Limbs, neck and head are chains of tapered capsules.

import * as THREE from '../vendor/three.bundle.min.js';

const TAU = Math.PI * 2;
const NT = 128;          // angular samples in the torso table
const DY = 0.5;          // row height of the torso table, cm

/** Poses. `arm` is the angle of the arms away from hanging straight down, in degrees. */
export const POSES = {
  stand: { label: 'Standing', arm: 27 },
  t: { label: 'T-pose', arm: 90 },
  up: { label: 'Arms up', arm: 155 },
  sit: { label: 'Sitting', arm: 27, sit: true },
};

/** Measurements read from Mia's sheet. Anything the sheet does not give is estimated and marked. */
export const MIA = {
  bust: 88, waist: 75.5, hip: 93,
  shoulderWidth: 38, shoulderSlope: 4,
  shoulderToBust: 19, bustToWaist: 13, waistToHip: 22,
  waistToFloor: 91, waistToKnee: 59.5, waistToCalf: 71,
  armLength: 50, handLength: 13,
  neck: 34,          // estimate
  head: 56,          // estimate (sheet says 68, see README)
  upperArm: null, thigh: null, // null = derive from bust / hip
};

/** A generic size-38 (EU) body, 168 cm tall. */
export const STANDARD = {
  bust: 88, waist: 70, hip: 96,
  shoulderWidth: 39, shoulderSlope: 4.5,
  shoulderToBust: 21.5, bustToWaist: 16.5, waistToHip: 20,
  waistToFloor: 104, waistToKnee: 58, waistToCalf: 72,
  armLength: 58, handLength: 18,
  neck: 35, head: 56, upperArm: null, thigh: null,
};

export const FIELDS = [
  // key, label, group, min, max
  ['bust', 'Bust', 'main', 60, 160],
  ['waist', 'Waist', 'main', 45, 160],
  ['hip', 'Hip', 'main', 60, 170],
  ['shoulderWidth', 'Shoulder width, across back', 'upper', 28, 55],
  ['shoulderSlope', 'Shoulder slope (drop)', 'upper', 0, 10],
  ['shoulderToBust', 'Shoulder to bust line', 'upper', 12, 35],
  ['bustToWaist', 'Bust line to waist', 'upper', 8, 30],
  ['neck', 'Neck', 'upper', 25, 55],
  ['head', 'Head', 'upper', 48, 66],
  ['armLength', 'Arm, shoulder to wrist', 'arm', 35, 75],
  ['handLength', 'Hand, wrist to fingertip', 'arm', 10, 25],
  ['upperArm', 'Upper arm (blank = auto)', 'arm', 18, 60],
  ['waistToHip', 'Waist to hip line', 'lower', 12, 32],
  ['waistToFloor', 'Waist to floor', 'lower', 70, 130],
  ['waistToKnee', 'Waist to knee', 'lower', 40, 80],
  ['waistToCalf', 'Waist to widest calf', 'lower', 50, 100],
  ['thigh', 'Thigh (blank = auto)', 'lower', 35, 95],
];

const VERTICAL = ['shoulderToBust', 'bustToWaist', 'waistToHip', 'waistToFloor', 'waistToKnee', 'waistToCalf', 'armLength', 'handLength'];

const aboveNeck = yNeck => 14 + 0.11 * yNeck;

export function statureOf(m) {
  const yNeck = m.waistToFloor + m.bustToWaist + m.shoulderToBust;
  return yNeck + aboveNeck(yNeck);
}

/** Returns a copy of m with every vertical measurement rescaled to the given stature. */
export function withStature(m, stature) {
  const oldNeck = m.waistToFloor + m.bustToWaist + m.shoulderToBust;
  const k = ((stature - 14) / 1.11) / oldNeck;
  const out = { ...m };
  for (const key of VERTICAL) out[key] = Math.round(m[key] * k * 10) / 10;
  return out;
}

// ---------- small numeric helpers ----------

function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  return x => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

function superR(th, a, bf, bb, n) {
  const c = Math.abs(Math.cos(th)), s = Math.sin(th);
  const b = s >= 0 ? bf : bb;
  return Math.pow(Math.pow(c / a, n) + Math.pow(Math.abs(s) / b, n), -1 / n);
}

/** Tape-measure length of a closed polar curve: the perimeter of its convex hull. */
function tape(radii) {
  const pts = [];
  for (let j = 0; j < radii.length; j++) { const th = j / radii.length * TAU; pts.push([radii[j] * Math.cos(th), radii[j] * Math.sin(th)]); }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  let L = 0;
  for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; L += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return L;
}

// ---------- the body ----------

/**
 * The body is built standing with the arms down, as a garment is put on;
 * `setArm` and `setSit` then move it, a little at a time, to where the pose wants it.
 */
export function buildBody(mIn) {
  const m = { ...mIn };
  let armNow = POSES.stand.arm, sitNow = 0;
  m.upperArm = m.upperArm || 0.3 * m.bust;
  m.thigh = m.thigh || 0.59 * m.hip;
  m.shoulderSlope = Math.max(0.5, Math.min(m.shoulderSlope, 0.6 * m.shoulderToBust));

  // Landmarks (heights from the floor).
  const yWaist = m.waistToFloor;
  const yHip = yWaist - m.waistToHip;
  const yBust = yWaist + m.bustToWaist;
  const yNeck = yBust + m.shoulderToBust;          // shoulder point at the side of the neck
  const yAcr = yNeck - m.shoulderSlope;            // outer shoulder point
  const yArmpit = yBust + 0.2 * m.shoulderToBust;
  const yUnder = yBust - 0.45 * m.bustToWaist;
  const yCrotch = Math.min(yHip - 3, yWaist * 0.71);
  const yKnee = yWaist - m.waistToKnee;
  const yCalf = yWaist - m.waistToCalf;
  const neckLen = 0.045 * yNeck;
  const yChin = yNeck + neckLen;
  const yTop = yNeck + aboveNeck(yNeck);
  const neckR = m.neck / TAU;
  const L = { yWaist, yHip, yBust, yNeck, yAcr, yArmpit, yUnder, yCrotch, yKnee, yCalf, yChin, yTop, stature: yTop };

  // Sitting: the legs fold forward at the hips and down again at the knees, as on a flat stool. Everything keeps
  // its height, so the floor comes up to meet the feet. `sitNow` runs from 0, standing, to 1, sat down.
  const yPivot = yCrotch + 4, thighLen = yPivot - yKnee, sitR = (m.thigh || 0.59 * m.hip) / TAU;
  const seatY = yPivot - sitR - 1.4;
  let floorY = 0, seat = null;
  /** Where a point of the standing body goes when the legs are folded this far. */
  const bend = p => {
    if (!sitNow || p[1] >= yPivot) return p;
    const a = sitNow * Math.PI / 2, c = Math.cos(a), sn = Math.sin(a), y = p[1], z = p[2];
    if (y >= yKnee) { const d = yPivot - y; p[1] = yPivot - d * c + z * sn; p[2] = d * sn + z * c; }
    else { p[1] = y + thighLen * (1 - c); p[2] = z + thighLen * sn; }
    return p;
  };

  // Bust shaping: two soft bumps on the front of the chest ring.
  const under = Math.max(m.bust - 11, m.waist * 0.92);
  const bumpA = Math.min(10, Math.max(1, (m.bust - under) * 0.5));
  const bumpPhi = 0.6, bumpSigTh = 0.38, bumpSigY = 5.2;
  const bump = (th, y) => {
    const dy = (y - yBust) / bumpSigY;
    if (dy * dy > 12) return 0;
    const d1 = (th - (Math.PI / 2 - bumpPhi)) / bumpSigTh, d2 = (th - (Math.PI / 2 + bumpPhi)) / bumpSigTh;
    return bumpA * Math.exp(-0.5 * dy * dy) * (Math.exp(-0.5 * d1 * d1) + Math.exp(-0.5 * d2 * d2));
  };

  // Find the ring width that gives a wanted tape measurement.
  const ring = (W, aspect, fr, n, y) => {
    const out = new Float32Array(NT), D = aspect * W;
    for (let j = 0; j < NT; j++) { const th = j / NT * TAU; out[j] = superR(th, W / 2, fr * D, (1 - fr) * D, n) + (y === undefined ? 0 : bump(th, y)); }
    return out;
  };
  const solveW = (C, aspect, fr, n, y) => {
    let lo = 5, hi = 120;
    for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (tape(ring(mid, aspect, fr, n, y)) < C) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };

  const wHip = solveW(m.hip, 0.70, 0.43, 2.3);
  const wWaist = solveW(m.waist, 0.72, 0.52, 2.15);
  const wUnder = solveW(under, 0.70, 0.5, 2.15);
  const wBust = solveW(m.bust, 0.68, 0.5, 2.15, yBust);
  const key = (y, W, aspect, fr, n) => ({ y, a: W / 2, bf: fr * aspect * W, bb: (1 - fr) * aspect * W, n });
  const keys = [
    key(yCrotch, wHip * 0.97, 0.6, 0.46, 2.4),
    key(yHip, wHip, 0.70, 0.43, 2.3),
    key(yWaist, wWaist, 0.72, 0.52, 2.15),
    key(yUnder, wUnder, 0.70, 0.5, 2.15),
    key(yBust, wBust, 0.68, 0.5, 2.15),
    key(yArmpit, wBust * 0.985, 0.64, 0.48, 2.1),
    { y: yAcr, a: m.shoulderWidth / 2 - 1.5, bf: 6.5, bb: 7.5, n: 1.9 },
    { y: yNeck, a: neckR + 1.2, bf: neckR + 0.8, bb: neckR + 1.2, n: 2 },
  ];
  const ys = keys.map(k => k.y);
  const fa = pchip(ys, keys.map(k => k.a)), fbf = pchip(ys, keys.map(k => k.bf)),
    fbb = pchip(ys, keys.map(k => k.bb)), fn = pchip(ys, keys.map(k => k.n));

  // Torso table.
  const capH = 7, yBot = yCrotch - capH;
  const rows = Math.max(4, Math.ceil((yNeck - yBot) / DY) + 1);
  const table = new Float32Array(rows * NT), flat = []; // flat: the rows that are sat flat on the stool
  for (let i = 0; i < rows; i++) {
    const y = Math.min(yNeck, yBot + i * DY);
    let k = 1;
    if (y < yCrotch) { const t = (yCrotch - y) / capH; k = Math.max(0.04, Math.sqrt(Math.max(0, 1 - t * t))); }
    const a = fa(y) * k, bf = fbf(y) * k, bb = fbb(y) * k, n = fn(y);
    for (let j = 0; j < NT; j++) { const th = j / NT * TAU; table[i * NT + j] = superR(th, a, bf, bb, n) + bump(th, y) * k; }
    if (y < seatY + 1) flat.push({ i, stand: table.slice(i * NT, i * NT + NT), k: 0.04 / k });
  }
  const torso = { table, rows, yBot, yTop: yNeck };
  const rowAt = y => Math.max(0, Math.min(rows - 1, Math.round((y - yBot) / DY)));
  const tapeAt = y => tape(table.subarray(rowAt(y) * NT, rowAt(y) * NT + NT));
  // How much of the way round the body, at a height, lies in front of the side seams.
  const frontShare = y => {
    const r = table.subarray(rowAt(y) * NT, rowAt(y) * NT + NT); let front = 0, all = 0;
    for (let j = 0; j < NT; j++) { const k = (j + 1) % NT, a = j / NT * TAU, b = (j + 1) / NT * TAU, d = Math.hypot(r[k] * Math.cos(b) - r[j] * Math.cos(a), r[k] * Math.sin(b) - r[j] * Math.sin(a)); all += d; if (j < NT / 2) front += d; }
    return front / (all || 1);
  };

  // Limbs.
  const upperR = m.upperArm / TAU, wristR = Math.max(2.2, 0.17 * m.bust / TAU);
  const thighR = m.thigh / TAU, kneeR = 0.385 * m.hip / TAU, calfR = 0.375 * m.hip / TAU, ankleR = 0.235 * m.hip / TAU;
  const aHip = wHip / 2;
  const limbs = [];
  const sides = [1, -1];
  for (const s of sides) {
    // Leg
    const lx = Math.max(thighR * 0.8, aHip * 0.97 - thighR), fx = Math.max(6, lx * 0.9), fk = Math.max(0.85, Math.min(1.2, yTop / 168));
    limbs.push({
      name: s > 0 ? 'legL' : 'legR', cap: [false, false], keys: [
        [s * lx, yCrotch + 7, -0.5, thighR * 0.98],
        [s * lx, yCrotch - 1, -0.3, thighR],
        [s * (lx * 0.6 + fx * 0.4), (yCrotch + yKnee) / 2, 0, thighR * 0.86],
        [s * fx, yKnee + 5, 0.2, kneeR * 1.06],
        [s * fx, yKnee, 0.3, kneeR],
        [s * fx, (yKnee + yCalf) / 2, -0.4, (kneeR + calfR) / 2 * 0.97],
        [s * fx, yCalf, -1.0, calfR],
        [s * fx, yCalf * 0.5 + 4, -0.6, (calfR + ankleR) / 2 * 0.9],
        [s * fx, 7.5, 0, ankleR],
        [s * fx, 3.4, 0.3, ankleR * 0.95],
      ],
    });
    // Foot: heel, instep, arch, ball and toes, each an oval (width, height) so the sole lies flat and the toes fan out.
    const F = (dx, y, z, r, sx, sz) => [s * (fx + dx), y * fk, z * fk, r * fk, sx, sz];
    limbs.push({ name: 'foot', ref: [0, 1, 0], cap: [true, true], keys: [
      F(0, 2.7, -4.2, 2.3, 1, 1.1), F(0, 3.3, -1.5, 3.1, 0.95, 1.06), F(0.1, 3.7, 2.5, 3.3, 1, 1.1), F(0.3, 2.9, 6.5, 3, 1.12, 0.95),
      F(0.6, 2.1, 10.5, 2.9, 1.42, 0.7), F(0.9, 1.5, 14.2, 2.2, 1.6, 0.64), F(1.1, 1.2, 16.3, 1.3, 1.9, 0.8)] });
    // Arm, and a thumb that is only drawn: cloth does not catch on it.
    const arm = armAt(s, armNow);
    limbs.push({ name: s > 0 ? 'armL' : 'armR', side: s, cap: [true, true], keys: arm.keys, axis: arm.axis });
    limbs.push({ name: 'thumb', side: s, soft: true, cap: [true, true], keys: arm.thumb });
  }
  function armAt(s, deg) {
    const ang = deg * Math.PI / 180, sx = m.shoulderWidth / 2 - upperR * 0.85, sy = yAcr - upperR * 0.75;
    const dir = [s * Math.sin(ang), -Math.cos(ang), 0];
    const at = (d, fz = 0) => [s * sx + dir[0] * d, sy + dir[1] * d, fz];
    const A = m.armLength, H = m.handLength, W = wristR;
    // The hand is a flat oval, thin through the palm and wide across it, tapering to the fingertips.
    const hand = (f, fz, r, sx, sz) => [...at(A + H * f, fz), W * r, sx, sz];
    const th = (f, fz, r) => [...at(A + H * f, fz), W * r, 0.85, 1];
    return {
      keys: [
        [...at(0), upperR * 1.08, 1, 1],
        [...at(A * 0.22, 0), upperR, 1, 1],
        [...at(A * 0.5, 0.3), upperR * 0.82, 1, 1],
        [...at(A * 0.57, 0.8), upperR * 0.8, 1, 1],
        [...at(A * 0.68, 1.5), upperR * 0.8, 1, 1],
        [...at(A * 0.97, 3.2), W, 0.85, 1.05],
        hand(0.2, 3.7, 1.12, 0.66, 1.2),
        hand(0.45, 4.3, 1.2, 0.58, 1.28),
        hand(0.72, 5.1, 1, 0.5, 1.2),
        hand(0.9, 5.8, 0.72, 0.5, 1.1),
      ],
      thumb: [th(0.1, 3.5 + W * 0.5, 0.5), th(0.28, 4 + W * 1.25, 0.46), th(0.44, 4.5 + W * 1.5, 0.36)],
      axis: { top: at(0), bottom: at(A, 3.2), out: [s * Math.cos(ang), Math.sin(ang), 0], r: upperR * 1.08 },
    };
  }
  for (const limb of limbs) if (limb.name === 'legL' || limb.name === 'legR' || limb.name === 'foot') limb.base = limb.keys.map(k => k.slice());
  limbs.push({ name: 'neck', cap: [false, false], keys: [[0, yNeck - 3, -0.6, neckR * 1.08], [0, yNeck + 1, -0.2, neckR], [0, yChin + 3, 0.6, neckR * 0.98]] });
  // Head: an egg, a little narrower at the chin.
  const headR = m.head / TAU, headH = yTop - yChin + 1.5, headKeys = [];
  for (let k = 0; k <= 12; k++) {
    const phi = -Math.PI / 2 + Math.PI * k / 12, up = (Math.sin(phi) + 1) / 2;
    headKeys.push([0, yTop - headH + headH * up, 1.6 - up * 1.2, Math.max(0.35, headR * (0.8 + 0.2 * Math.min(1, up * 1.6)) * Math.cos(phi))]);
  }
  limbs.push({ name: 'head', cap: [false, false], keys: headKeys });

  // Capsules for collision, sampled along each limb.
  const caps = [];
  for (const limb of limbs) {
    limb.fine = limb.soft ? 8 : limb.name === 'foot' ? 16 : 26;
    limb.samples = sampleLimb(limb.keys, limb.fine);
    limb.cap0 = caps.length;
    if (limb.soft) continue;
    limb.nc = limb.name === 'neck' ? 3 : limb.name === 'foot' ? 5 : limb.name === 'head' ? 7 : limb.base ? 15 : 9; // legs: enough to follow a bent knee
    const smp = sampleLimb(limb.keys, limb.nc);
    for (let i = 0; i < smp.length - 1; i++) caps.push(makeCapsule(smp[i], smp[i + 1]));
  }
  const capData = new Float32Array(caps.length * 14);
  caps.forEach((c, i) => capData.set(c, i * 14));
  /** Move the arms to an angle; cloth already on the body is carried along by the next `resolve`. */
  let moving = false;
  function setArm(deg) {
    moving = Math.abs(deg - armNow) > 1e-6;
    if (!moving) return;
    armNow = deg;
    for (const limb of limbs) if (limb.side) {
      const a = armAt(limb.side, deg);
      limb.samples = null; // drawn only now and then: sampled again when the body is next shown
      if (limb.soft) { limb.keys = a.thumb; continue; }
      limb.keys = a.keys; limb.axis = a.axis;
      const smp = sampleLimb(limb.keys, limb.nc);
      for (let i = 0; i < smp.length - 1; i++) capData.set(makeCapsule(smp[i], smp[i + 1]), (limb.cap0 + i) * 14);
    }
    armSnaps();
  }
  /**
   * Fold the legs: 0 is standing, 1 is sat on the stool. The stool stands where the body will come down on it, so on
   * the way it comes up from behind and below, as the floor does from below.
   */
  function setSit(t) {
    t = Math.max(0, Math.min(1, t));
    if (t === sitNow) return;
    sitNow = t;
    const a = t * Math.PI / 2;
    floorY = thighLen * (1 - Math.cos(a));
    for (const limb of limbs) if (limb.base) {
      limb.keys = limb.base.map(k => bend(k.slice()));
      limb.samples = null;
      const smp = sampleLimb(limb.keys, limb.nc);
      for (let i = 0; i < smp.length - 1; i++) capData.set(makeCapsule(smp[i], smp[i + 1]), (limb.cap0 + i) * 14);
    }
    for (const f of flat) for (let j = 0; j < NT; j++) table[f.i * NT + j] = f.stand[j] * (1 + (f.k - 1) * t);
    seat = t > 0 ? { y: seatY - (thighLen - floorY), cx: 0, cz: thighLen * (Math.sin(a) - 0.7), r: aHip + 7 } : null;
  }

  /**
   * Push cloth particles out of the body and off the floor.
   * pos/prev are xyz arrays; friction removes part of the sideways slide of a touching particle.
   */
  /** `rest`, if given, is set to 1 for each point that lies on top of the body (or the floor) and is carried by it. */
  function resolve(pos, prev, inv, count, margin, mu, rest) {
    const nc = caps.length;
    for (let i = 0; i < count; i++) {
      if (rest) rest[i] = 0;
      if (inv[i] === 0) continue;
      const o = i * 3;
      let x = pos[o], y = pos[o + 1], z = pos[o + 2];
      let nx = 0, ny = 0, nz = 0, depth = 0, hit = -1;
      if (y < floorY + margin) { depth = floorY + margin - y; y = floorY + margin; ny = 1; }
      if (seat && y < seat.y + margin && y > seat.y - 3 && (x - seat.cx) ** 2 + (z - seat.cz) ** 2 < seat.r * seat.r) { depth = seat.y + margin - y; y = seat.y + margin; nx = 0; ny = 1; nz = 0; }
      // Torso
      if (y > yBot - margin && y < yNeck) {
        const rho = Math.hypot(x, z);
        if (rho < 40) {
          let th = Math.atan2(z, x); if (th < 0) th += TAU;
          const fj = th / TAU * NT, j0 = Math.floor(fj) % NT, j1 = (j0 + 1) % NT, tj = fj - Math.floor(fj);
          const fi = Math.max(0, Math.min(rows - 1.001, (y - yBot) / DY)), i0 = Math.floor(fi), ti = fi - i0;
          const r00 = table[i0 * NT + j0], r01 = table[i0 * NT + j1], r10 = table[(i0 + 1) * NT + j0], r11 = table[(i0 + 1) * NT + j1];
          const r = (r00 * (1 - tj) + r01 * tj) * (1 - ti) + (r10 * (1 - tj) + r11 * tj) * ti;
          const f = rho - (r + margin);
          if (f < 0) {
            const drdy = ((r10 - r00) * (1 - tj) + (r11 - r01) * tj) / DY;
            const drdth = ((r01 - r00) * (1 - ti) + (r11 - r10) * ti) / (TAU / NT);
            const rs = Math.max(rho, 1e-3), cx = rho > 1e-3 ? x / rho : 0, cz = rho > 1e-3 ? z / rho : 1;
            const gt = -drdth / rs;
            let gx = cx - gt * cz, gy = -drdy, gz = cz + gt * cx;
            const g2 = gx * gx + gy * gy + gz * gz, k = -f / g2;
            x += gx * k; y += gy * k; z += gz * k;
            const gl = Math.sqrt(g2); nx = gx / gl; ny = gy / gl; nz = gz / gl; depth = -f / gl;
          }
        }
      }
      // Limbs
      for (let c = 0; c < nc; c++) {
        const q = c * 14;
        if (x < capData[q + 8] - margin || x > capData[q + 11] + margin || y < capData[q + 9] - margin || y > capData[q + 12] + margin || z < capData[q + 10] - margin || z > capData[q + 13] + margin) continue;
        const ax = capData[q], ay = capData[q + 1], az = capData[q + 2], bx = capData[q + 3], by = capData[q + 4], bz = capData[q + 5];
        const ex = bx - ax, ey = by - ay, ez = bz - az;
        let t = ((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / (ex * ex + ey * ey + ez * ez);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - (ax + ex * t), dy = y - (ay + ey * t), dz = z - (az + ez * t);
        const rr = capData[q + 6] + (capData[q + 7] - capData[q + 6]) * t + margin;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) {
          const d = Math.sqrt(d2), k = rr / d;
          x = ax + ex * t + dx * k; y = ay + ey * t + dy * k; z = az + ez * t + dz * k;
          nx = dx / d; ny = dy / d; nz = dz / d; depth = rr - d; hit = c;
        }
      }
      if (depth > 0) {
        if (rest && ny > 0.5) rest[i] = 1;
        // Friction: a touching particle loses part of its sideways motion this step.
        let tx = x - prev[o], ty = y - prev[o + 1], tz = z - prev[o + 2];
        const dn = tx * nx + ty * ny + tz * nz;
        tx -= dn * nx; ty -= dn * ny; tz -= dn * nz;
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
        // (cloth that lies on top of the body, on the shoulders above all, carries the weight of the garment: it grips
        // whatever the cloth is, or a slippery dress with a heavy skirt slides off the shoulders and down)
        const mu2 = ny > 0.6 ? Math.max(mu, 0.65) : mu;
        if (tl > 1e-7) { const k = Math.min(1, mu2 * depth / tl + mu2 * 0.35); x -= tx * k; y -= ty * k; z -= tz * k; }
        // An arm that is moving has moved on from where the cloth last touched it: friction may not hold the cloth back inside it.
        if (hit >= 0 && moving) {
          const q = hit * 14, ax = capData[q], ay = capData[q + 1], az = capData[q + 2], ex = capData[q + 3] - ax, ey = capData[q + 4] - ay, ez = capData[q + 5] - az;
          let t = ((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / (ex * ex + ey * ey + ez * ez);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - (ax + ex * t), dy = y - (ay + ey * t), dz = z - (az + ez * t), rr = capData[q + 6] + (capData[q + 7] - capData[q + 6]) * t + margin, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < rr * rr && d2 > 1e-8) { const k = rr / Math.sqrt(d2); x = ax + ex * t + dx * k; y = ay + ey * t + dy * k; z = az + ez * t + dz * k; }
        }
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
      }
    }
  }

  /**
   * While the arms move, cloth is also kept off them between its particles: an arm is thin enough to slip
   * between two particles of a cloth that has stretched. `links` holds i, j, rest length for each link of the cloth.
   */
  function resolveLinks(pos, inv, links, margin) {
    if (!moving) return;
    for (const limb of limbs) if (limb.name === 'armL' || limb.name === 'armR') for (let c = limb.cap0 + 3; c < limb.cap0 + 8; c++) { // the forearm and hand: the upper arm is too thick to slip through
      const q = c * 14, ax = capData[q], ay = capData[q + 1], az = capData[q + 2], ex = capData[q + 3] - ax, ey = capData[q + 4] - ay, ez = capData[q + 5] - az, e2 = ex * ex + ey * ey + ez * ez;
      const x0 = capData[q + 8] - margin, y0 = capData[q + 9] - margin, z0 = capData[q + 10] - margin, x1 = capData[q + 11] + margin, y1 = capData[q + 12] + margin, z1 = capData[q + 13] + margin;
      for (let k = 0; k < links.length; k += 3) {
        const i = links[k] * 3, j = links[k + 1] * 3, x = (pos[i] + pos[j]) / 2, y = (pos[i + 1] + pos[j + 1]) / 2, z = (pos[i + 2] + pos[j + 2]) / 2;
        if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue;
        let t = ((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / e2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - (ax + ex * t), dy = y - (ay + ey * t), dz = z - (az + ez * t), rr = capData[q + 6] + (capData[q + 7] - capData[q + 6]) * t + margin, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-8) continue;
        const f = rr / Math.sqrt(d2) - 1, px = dx * f, py = dy * f, pz = dz * f;
        if (inv[links[k]] !== 0) { pos[i] += px; pos[i + 1] += py; pos[i + 2] += pz; }
        if (inv[links[k + 1]] !== 0) { pos[j] += px; pos[j + 1] += py; pos[j + 2] += pz; }
      }
    }
  }

  // ---------- wrap surfaces: where flat pieces are laid around the body ----------

  /** The outline of the torso between two heights, pushed out by `off`, as an arc-length table. */
  function envelope(yLo, yHi, off) {
    const i0 = rowAt(Math.min(yLo, yHi)), i1 = rowAt(Math.max(yLo, yHi));
    const px = new Float32Array(NT + 1), pz = new Float32Array(NT + 1), s = new Float32Array(NT + 1);
    for (let j = 0; j < NT; j++) {
      let r = 0; for (let i = i0; i <= i1; i++) r = Math.max(r, table[i * NT + j]);
      const th = j / NT * TAU; px[j] = (r + off) * Math.cos(th); pz[j] = (r + off) * Math.sin(th);
    }
    px[NT] = px[0]; pz[NT] = pz[0];
    for (let j = 1; j <= NT; j++) s[j] = s[j - 1] + Math.hypot(px[j] - px[j - 1], pz[j] - pz[j - 1]);
    return { px, pz, s, total: s[NT] };
  }

  const snaps = [];
  const torsoSnap = (id, label, th, yTopA, yMark, mirror) => {
    const r = table[rowAt(yMark) * NT + Math.round(th / TAU * NT) % NT] + 5;
    snaps.push({ id, label, kind: 'torso', theta: th, yTop: yTopA, mirror, pos: [r * Math.cos(th), yMark, r * Math.sin(th)], normal: [Math.cos(th), 0, Math.sin(th)] });
  };
  const yChest = (yBust + yArmpit) / 2 + 2, PI = Math.PI;
  torsoSnap('torso-front', 'Front', PI / 2, yNeck + 1, yChest, 'torso-front');
  torsoSnap('torso-back', 'Back', 3 * PI / 2, yNeck + 1, yChest, 'torso-back');
  torsoSnap('torso-left', 'Left side', 0, yArmpit, (yWaist + yBust) / 2, 'torso-right');
  torsoSnap('torso-right', 'Right side', PI, yArmpit, (yWaist + yBust) / 2, 'torso-left');
  torsoSnap('hips-front', 'Hips front', PI / 2, yWaist + 1, yHip + 4, 'hips-front');
  torsoSnap('hips-back', 'Hips back', 3 * PI / 2, yWaist + 1, yHip + 4, 'hips-back');
  torsoSnap('hips-left', 'Left hip', 0, yWaist + 1, yHip + 4, 'hips-right');
  torsoSnap('hips-right', 'Right hip', PI, yWaist + 1, yHip + 4, 'hips-left');
  const tube = (top, bottom, out, r, mark) => {
    const up = norm(sub(top, bottom));
    const o = norm(sub(out, scale(up, dot(out, up))));
    return { top, up, out: o, right: cross(up, o), r, pos: add(lerp(top, bottom, mark), scale(o, r + 5)), normal: o };
  };
  const tubeSnap = (id, label, top, bottom, out, r, mark, mirror, center) => snaps.push({ id, label, kind: 'tube', mirror, center: !!center, ...tube(top, bottom, out, r, mark) });
  const armTube = a => tube(add(a.top, scale(norm(sub(a.top, a.bottom)), a.r + 1)), a.bottom, a.out, a.r, 0.4);
  /** The arm slots follow the arms. */
  function armSnaps() {
    for (const limb of limbs) if (limb.axis) Object.assign(snaps.find(sn => sn.id === (limb.side > 0 ? 'arm-left' : 'arm-right')), armTube(limb.axis));
  }
  for (const limb of limbs) {
    if (limb.name === 'armL' || limb.name === 'armR') {
      const a = limb.axis, isL = limb.name === 'armL';
      snaps.push({ id: isL ? 'arm-left' : 'arm-right', label: isL ? 'Left arm' : 'Right arm', kind: 'tube', mirror: isL ? 'arm-right' : 'arm-left', center: false, ...armTube(a) });
    }
    if (limb.name === 'legL' || limb.name === 'legR') {
      const isL = limb.name === 'legL', k = limb.keys, x = k[4][0];
      const top = [x, yWaist + 1, 0], bottom = [x, 0, 0], r = thighR;
      const side = isL ? 'left' : 'right', other = isL ? 'right' : 'left';
      tubeSnap(`leg-${side}-front`, isL ? 'Left leg' : 'Right leg', top, bottom, [0, 0, 1], r, 0.62, `leg-${other}-front`);
      tubeSnap(`leg-${side}-back`, isL ? 'Left leg back' : 'Right leg back', top, bottom, [0, 0, -1], r, 0.62, `leg-${other}-back`);
    }
  }
  tubeSnap('neck-front', 'Neck', [0, yNeck + neckLen * 0.5, 0], [0, yNeck - 10, 0], [0, 0, 1], neckR + 1, 0, 'neck-front', true);
  // round the head, from above the crown down: where a hood is put on
  tubeSnap('head-back', 'Head', [0, yTop + 2, 0], [0, yNeck, 0], [0, 0, -1], headR + 1.5, 0.3, 'head-back', false);
  tubeSnap('neck-back', 'Neck back', [0, yNeck + neckLen * 0.5, 0], [0, yNeck - 10, 0], [0, 0, -1], neckR + 1, 0, 'neck-back', true);

  // Flat round the body: the piece lies level, like a table top, with the body through its middle. A circular skirt
  // or a cape is put on like this, and falls from there.
  const flatSnap = (id, label, y, r) => snaps.push({ id, label, kind: 'flat', y, mirror: id, pos: [0, y, r + 5], normal: [0, 0, 1] });
  flatSnap('flat-neck', 'Flat round the neck', yNeck, neckR);
  flatSnap('flat-waist', 'Flat round the waist', yWaist, wWaist / 2);
  flatSnap('flat-hips', 'Flat round the hips', yHip, wHip / 2);

  // Over a shoulder: the piece hangs across it like a strap, its middle on top, its top end down the back and its
  // bottom end down the front. The line it follows is the body's own profile at that distance from the middle.
  const surfZ = (x, y, front) => {
    const i = rowAt(y); let best = null, bd = 1.2;
    for (let j = 0; j < NT / 2; j++) { const jj = front ? j : j + NT / 2, th = jj / NT * TAU, r = table[i * NT + jj], d = Math.abs(r * Math.cos(th) - x); if (d < bd) { bd = d; best = r * Math.sin(th); } }
    return best;
  };
  const shoulderLine = (x, off) => {
    const pts = [], yLo = yWaist;
    let top = yNeck; while (top > yBust && surfZ(x, top, true) === null) top -= DY;
    for (let y = yLo; y <= top; y += 1) { const z = surfZ(x, y, false); if (z !== null) pts.push([y, z - off]); }
    const nb = pts.length;
    pts.push([top + off, (surfZ(x, top, false) + surfZ(x, top, true)) / 2]);
    for (let y = top; y >= yLo; y -= 1) { const z = surfZ(x, y, true); if (z !== null) pts.push([y, z + off]); }
    const s = [0]; for (let k = 1; k < pts.length; k++) s.push(s[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    return { pts, s, apex: s[nb], top };
  };
  for (const sd of [1, -1]) {
    const x = sd * (neckR + 1.2 + m.shoulderWidth / 2 - 1.5) / 2, line = shoulderLine(x, 0);
    snaps.push({ id: sd > 0 ? 'shoulder-left' : 'shoulder-right', label: sd > 0 ? 'Over the left shoulder' : 'Over the right shoulder', kind: 'over', x, mirror: sd > 0 ? 'shoulder-right' : 'shoulder-left', pos: [x, line.top + 6, 0], normal: [0, 1, 0] });
  }

  /** Cloth laid on the standing body follows the legs when they are folded, and is lifted onto the stool where it would be under it. */
  const posed = (sn, f) => {
    if (sn.id.startsWith('arm-') || sn.id.startsWith('neck-') || sn.kind === 'flat') return f;
    return (u, v, out) => {
      f(u, v, out);
      if (!sitNow) return out;
      bend(out);
      if (seat && out[1] < seat.y + 0.7 && out[1] > seat.y - 14 && (out[0] - seat.cx) ** 2 + (out[2] - seat.cz) ** 2 < seat.r * seat.r) out[1] = seat.y + 0.7;
      return out;
    };
  };


  /**
   * Returns a function mapping a flat point (u to the viewer's right, v up, both in cm,
   * v = 0 at the top of the piece) to a 3D position on the wrap surface of a snap point.
   */
  function wrapper(snapId, vMin, vMax, offset, dv = 0) {
    const sn = snaps.find(s => s.id === snapId) || snaps[0];
    if (sn.kind === 'flat') {
      // the top of the piece points to the back; `offset` is how far above the level it starts
      const mid = (vMin + vMax) / 2 - dv, y = sn.y + offset;
      return (u, v, out) => { out[0] = u; out[1] = y; out[2] = mid - v; return out; };
    }
    if (sn.kind === 'over') {
      const L = shoulderLine(sn.x, offset), mid = (vMin + vMax) / 2 - dv, { pts, s } = L, n = pts.length;
      return (u, v, out) => {
        const t = Math.max(0, Math.min(s[n - 1], L.apex + (mid - v)));
        let k = 1; while (k < n - 1 && s[k] < t) k++;
        const f = (t - s[k - 1]) / Math.max(1e-6, s[k] - s[k - 1]);
        out[0] = sn.x + u; out[1] = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f; out[2] = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f;
        return out;
      };
    }
    if (sn.kind === 'torso') {
      // a piece that lies wholly below the hips (a flounce on the hem of a dress) still goes round the hips' width, not between the legs
      const env = envelope(sn.yTop + vMin, Math.max(sn.yTop + vMax, yHip), offset);
      // arc position of the anchor angle
      const s0 = sn.theta / TAU * NT;
      const sA = env.s[Math.floor(s0)] + (env.s[Math.min(NT, Math.floor(s0) + 1)] - env.s[Math.floor(s0)]) * (s0 - Math.floor(s0));
      return posed(sn, (u, v, out) => {
        let s = (sA - u) % env.total; if (s < 0) s += env.total;
        let lo = 0, hi = NT; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (env.s[mid] <= s) lo = mid; else hi = mid; }
        const t = (s - env.s[lo]) / Math.max(1e-6, env.s[hi] - env.s[lo]);
        out[0] = env.px[lo] + (env.px[hi] - env.px[lo]) * t; out[1] = sn.yTop + v; out[2] = env.pz[lo] + (env.pz[hi] - env.pz[lo]) * t;
        return out;
      });
    }
    const R = sn.r + offset, mid = sn.center ? -(vMin + vMax) / 2 : 0;
    return posed(sn, (u, v, out) => {
      const phi = u / R, c = Math.cos(phi) * R, s = Math.sin(phi) * R, h = v + mid;
      out[0] = sn.top[0] + sn.up[0] * h + sn.out[0] * c + sn.right[0] * s;
      out[1] = sn.top[1] + sn.up[1] * h + sn.out[1] * c + sn.right[1] * s;
      out[2] = sn.top[2] + sn.up[2] * h + sn.out[2] * c + sn.right[2] * s;
      return out;
    });
  }

  return { m, L, get floorY() { return floorY; }, get seat() { return seat; }, torso, limbs, snaps, resolve, resolveLinks, wrapper, setArm, setSit, get arm() { return armNow; }, get sit() { return sitNow; }, tapeAt, frontShare, geometry: () => { for (const limb of limbs) limb.samples ||= sampleLimb(limb.keys, limb.fine); return buildGeometry(torso, limbs); } };
}

// ---------- vectors ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function sampleLimb(keys, n) {
  const t = [0];
  for (let i = 1; i < keys.length; i++) t.push(t[i - 1] + Math.hypot(keys[i][0] - keys[i - 1][0], keys[i][1] - keys[i - 1][1], keys[i][2] - keys[i - 1][2]));
  const f = keys[0].map((_, c) => pchip(t, keys.map(k => k[c])));
  const out = [];
  for (let i = 0; i < n; i++) { const s = t[t.length - 1] * i / (n - 1); out.push(f.map(g => g(s))); }
  return out;
}

function makeCapsule(a, b) {
  const r = Math.max(a[3], b[3]);
  return [a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3],
    Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r,
    Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r];
}

function buildGeometry(torso, limbs) {
  const pos = [], idx = [];
  const grid = (ringCount, seg, vertex) => {
    const base = pos.length / 3;
    for (let i = 0; i < ringCount; i++) for (let j = 0; j < seg; j++) pos.push(...vertex(i, j));
    for (let i = 0; i < ringCount - 1; i++) for (let j = 0; j < seg; j++) {
      const a = base + i * seg + j, b = base + i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
    return base;
  };
  // Torso: every second row and column of the table, plus a closing ring at the top.
  const { table, rows, yBot } = torso, seg = NT / 2, tr = Math.ceil(rows / 2);
  grid(tr + 1, seg, (i, j) => {
    const row = Math.min(rows - 1, i * 2), k = i === tr ? 0.02 : 1;
    const r = table[row * NT + j * 2] * k, th = j * 2 / NT * TAU;
    return [r * Math.cos(th), yBot + row * DY, r * Math.sin(th)];
  });
  // Limbs: rings around a smooth centre line, closed with round caps.
  const RS = 20;
  for (const limb of limbs) {
    const s = limb.samples.map(p => p.slice()), n0 = s.length;
    const tangent = i => norm(sub(s[Math.min(n0 - 1, i + 1)], s[Math.max(0, i - 1)]));
    const rings = s.map((p, i) => ({ c: p, r: p[3], sx: p[4] ?? 1, sz: p[5] ?? 1, t: tangent(i) }));
    const capRings = (p, t, sign) => [1, 2, 3, 4, 5].map(k => { const a = k / 5 * Math.PI / 2; return { c: add(p, scale(t, sign * p[3] * Math.sin(a))), r: p[3] * Math.max(0.02, Math.cos(a)), sx: p[4] ?? 1, sz: p[5] ?? 1, t }; });
    const all = [...(limb.cap[0] ? capRings(s[0], rings[0].t, -1).reverse() : []), ...rings, ...(limb.cap[1] ? capRings(s[n0 - 1], rings[n0 - 1].t, 1) : [])];
    const ref = limb.ref || [0, 0, 1];
    grid(all.length, RS, (i, j) => {
      const g = all[i], ex = norm(cross(ref, g.t)), ez = cross(g.t, ex), a = j / RS * TAU;
      return add(g.c, add(scale(ex, g.r * g.sx * Math.cos(a)), scale(ez, g.r * g.sz * Math.sin(a))));
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
