// The playfield's fixed lettering: text, position (table mm), size, angle and style. Shared by the playfield painter
// (gfx/playfield.js) and tools/check-layout.mjs, which fails when a label's box hits an insert, a wall or a toy.
import { CX, VAP, BATHHOUSES, BANKS, BANK_PTS, RAMP } from './table-spa-city.js';
import { MODES } from './rules.js';

// Lettering size for the screen (S4-11). The printed sizes below are in table mm; on a phone the whole table is about 0.7 CSS
// pixels per mm, so a 6.5 mm label is 5 px tall. A label is enlarged so its type is at least LABEL_MIN_PX CSS pixels tall,
// but never past a cap, because the room round it is fixed. Reverse the change by setting LABEL_MIN_PX to 0.
export const LABEL_MIN_PX = 9;         // the smallest type height on screen, in CSS pixels
export const LABEL_MAX_SCALE = 1.7;    // the most any label may grow, whatever its room
export const BATH_MAX_SCALE = 1.2;     // the bathhouse names: eight plates in a bank that is already full of inserts and walls
export const MODE_MAX_SCALE = 1.05;    // the six mode names under their inserts
export const BATH_ROW_GAP = 10;        // mm between the two rows of bathhouse names
// How far each feature label may grow before its box meets an insert, a wall, a toy or another label: measured with
// tools/check-layout.mjs, which fails if any of these is too big. A label with no entry may grow to LABEL_MAX_SCALE.
export const LABEL_CAPS = { 'SPA CITY': 1, 'MOUNTAIN TOWER': 1, 'THE VAPORS': 1, 'THE ARLINGTON': 1.2, 'EXTRA BALL': 1.15, 'VALLEY OF THE VAPORS': 1.05, 'SHOOT AGAIN': 1.7, '2X': 1.3, '3X': 1.3, '4X': 1.3, '5X': 1.3, '143°F BOIL': 1.45, 'FIFTH SEASON': 1.5 };
/** The factor for a label printed at `size` mm where the table shows cssPerMm CSS pixels per mm. */
export const labelScale = (cssPerMm, size, cap = LABEL_MAX_SCALE) => (cssPerMm > 0 ? Math.min(cap, Math.max(1, LABEL_MIN_PX / (size * cssPerMm))) : 1);

export const FEATURE_LABELS = [
  // [text, x, y, size, colour, angle, weight, plate, font]
  ['SPA CITY', CX + 14, 528, 27, '#8e743b', 0, 900, false, 'serif'],
  ['CENTRAL AVENUE', 40, 800, 7.5, '#9fdcff', Math.PI / 2, 700, true],
  ['RESERVE ST', 424, 735, 7.2, '#8ff0dc', Math.PI / 2, 700, false],
  ['MOUNTAIN TOWER', 308, 330, 8.5, '#ffd877', Math.atan2(RAMP.d[1], RAMP.d[0]), 800, true],   // along the ramp's line (W6-S3-02 moved the ramp: the name stands 11 mm left of where it was, clear of the moved tower inserts, of COASTER and of 5X)
  ['THE VAPORS', 200, 582, 7, '#ff9a7e', 0, 800, true],
  ['LOCK', CX, 610, 8, '#ff7e70', 0, 700, true],
  ['THE ARLINGTON', CX, 678, 6.5, '#ffb0a8', 0, 700, false],
  ['SHOOT AGAIN', CX, 205, 8, '#ffb0a6', 0, 800, true],   // W3-S5-02: above the red star (y 178) and clear of both raised 54° bat sweeps (max projected y ~171) and 2X-5X labels
  ['EXTRA BALL', VAP.x + 30, VAP.y - 140, 6.5, '#c8ffc0', 0, 800, true],
  ['THERMAL SPRINGS', 76.5, 648, 7.2, '#ffb08a', Math.PI / 2, 700, true],
  ['VALLEY OF THE VAPORS', CX, 498, 6.5, '#ffffff', 0, 700, true],
  ['FIFTH SEASON', 23, 630, 6, '#9fdcff', Math.PI / 2, 700, true],   // the spinner's meter, beside its three inserts (W2-S2-10)
  ['143°F BOIL', 92, 949, 6.5, '#fff4e6', 0, 800, true],               // the cap of the thermometer the playfield paints round the heat inserts (W3-S5-07: >=4.5:1 on Low & 320px too)
];

/**
 * Every label on the playfield as one list of {text, x, y, size, color, angle, weight, spacing, plate, maxW, cap, serif, grow}:
 * the feature labels above, the S P A lane letters, the bathhouse names (south of their targets, on two rows so the larger
 * lettering of neighbours does not run together) and the mode and bonus-multiplier names beside their inserts.
 * `grow` (a unit vector, or none) is the way a label moves its centre as it is enlarged, so that the edge nearest its insert stays put.
 * `lamps` is the insert list (sim/lamps.js).
 */
export function allLabels(lamps) {
  const out = FEATURE_LABELS.map(([text, x, y, size, color, angle, weight, plate, font]) => ({ text, x, y, size, color, angle, weight, plate: !!plate, spacing: text === 'SPA CITY' ? 0.08 : 0.12, maxW: 0, cap: LABEL_CAPS[text] || LABEL_MAX_SCALE, serif: font === 'serif' }));
  ['S', 'P', 'A'].forEach((text, i) => out.push({ text, x: 356 + i * 40, y: 908, size: 11, color: '#ffd877', angle: 0, weight: 700, plate: false, spacing: 0.12, maxW: 0, cap: 1.3 }));
  for (const [a, b, off] of BANKS) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; if (ny > 0) { nx = -nx; ny = -ny; }
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      // W3-P-N02 (OQ-WF7-W2-02): the Superior's name stands at the foot of its own target, between it and its insert (11.6 mm out, at its full phone size),
      // parallel to the articulated north targets so it stays clear of bhHale and of the Vapors' marquee from the play camera.
      const sup = off + i === 0;
      const tUse = sup ? 0.133 : t;
      const o = (sup ? 11.95 : 35) + (i % 2 ? BATH_ROW_GAP : 0);
      const aUse = sup ? Math.atan2(BANK_PTS[0][2][1] - BANK_PTS[0][1][1], BANK_PTS[0][2][0] - BANK_PTS[0][1][0]) * 0.95 : angle;
      out.push({ text: BATHHOUSES[off + i].toUpperCase(), x: a[0] + (b[0] - a[0]) * tUse + nx * o, y: a[1] + (b[1] - a[1]) * tUse + ny * o, size: 4.6, color: '#f4ecd8', angle: aUse, weight: 800, plate: true, spacing: 0, maxW: 22.5, cap: BATH_MAX_SCALE, grow: [nx, ny] });
    }
  }
  MODES.forEach((m, k) => { const l = lamps.find((q) => q.name === 'mode' + k); if (l) out.push({ text: m.short, x: l.x, y: l.y - 18, size: 8.6, color: '#ecd8ff', angle: 0, weight: 800, plate: true, spacing: 0.02, maxW: 34, cap: MODE_MAX_SCALE, grow: [0, -1] }); });
  for (const l of lamps) if (l.label && l.group === 'bonusx') out.push({ text: l.label, x: l.x, y: l.y - 15, size: 8, color: '#ffd877', angle: 0, weight: 800, plate: true, spacing: 0.04, maxW: 0, cap: LABEL_CAPS[l.label] || LABEL_MAX_SCALE, grow: [0, -1] });
  return out;
}

// W6-S4-03: the printed bathhouse names stay as they are (the micro-plates, CD-WF0-11, OQ-WF7-W2-02), and while a house is a live target (lamps.js
// rowLiveMask: Soak's pair, the Raid's lit targets, a Grand Soak's houses not yet had, the Valley's houses not yet hit) its name is also shown in a
// tag in the hit flash's style (view3d.js NAME_FLASH: a dark plaque, a gold rule, cream type), its type `px` CSS pixels tall (LABEL_MIN_PX or more)
// whatever the screen, steady while it stays live (no motion, so the same under reduced motion). `pad`: the plaque's room each side of the name,
// and `k` its height, in type sizes (a tighter plaque than the flash's 128/84, so four rows fit over the left bank, W6-S4-01).
// W6-S4-01 (W6-S4-08, W6-S1-04): the tags and the hit flash had kept one anchor chosen for a single short-lived pill (x from 14 mm, inside the
// Central Avenue orbit lane, x 14..58 and its wall at 62; over the CENTRAL AVENUE and THERMAL SPRINGS plates). Each bank's tags now stand in their
// own band beside it, TAG_BANDS, in table mm as the play camera sees them on the floor (the 3D table draws them at `lift` 0, so the flat and the 3D
// tables put them in the same place): the left bank's above it, between the THERMAL SPRINGS plate fully grown (x 84.3; the lane is never narrowed
// or moved, CD-WF6-06) and the Arlington (its model, as the camera sees it, from x 211), from over the houses' roofs as the camera sees them
// (Fordyce's at 710) to under the Thermal Springs bumper (793); its top corner starts at x 98, past the thermometer's inserts (from y 784). The
// flash may reach x 212 (`flashX`), clear of the Arlington's footprint (213), so a long name stays 9 px or more. The right bank's under it, as
// before (its first row on the flash's line, y 600), off the Arlington's side and Reserve Street. Rows run in Row order from the top of the band
// down (top to bottom, left to right, reads Superior to Fordyce and Quapaw to Lamar), each row centred on its own houses where the band lets it.
// Where a bank's rows (or one long name) would not fit their band, the type is made smaller, never under LABEL_MIN_PX. tools/check-layout.mjs holds every tag and
// flash off the orbit lane, the feature plates, the thermometer, the bumpers, the Arlington, its lock and Reserve Street on a phone and a desktop.
export const NAME_TAG = { px: 10, pad: 0.2, k: 100 / 84, gap: 2, lift: 0 };
export const TAG_BANDS = [
  { x: [86, 200], y: [711, 790], hot: [784, 98], flash: 735, flashX: [92, 212] },   // the left bank (Superior..Fordyce); `hot`: above y 784 it starts at x 98; flashX starts at 92 so raised flash parallax stays clear of THERMAL SPRINGS at all camera pitches
  { x: [292.5, 472], y: [470, 612], flash: 600 },                 // the right bank (Quapaw..Lamar)
];
/** Where house i stands along its bank (table mm, x): the middle of its target, as table-spa-city.js lays the bank out. */
export const houseX = (i) => { const [a, b, first] = BANKS[i < 4 ? 0 : 1]; return a[0] + ((b[0] - a[0]) * (i - first + 0.5)) / 4; };
/** Where the live houses' tags stand, for the houses set in `mask` (bit i: BATHHOUSES[i]); `size(i, y)` is a tag's [width, height] in table mm
 * at NAME_TAG.px type on its row at table y. Returns [{ i, x, y, w, h, px, dock, side, overflow }] in Row order.
 * W3-S5-01: if a bank still overflows its band at LABEL_MIN_PX, try any measured clear margin (`opts.margins[side]`), otherwise route the bank
 * cleanly to reserved passive strip space (`dock: 'strip'`, `overflow: true`) instead of returning overlapping or out-of-band on-field rows. */
export function nameTagLayout(mask, size, opts = null) {
  const N = NAME_TAG, out = [];
  // In 3D a camera-facing sprite tilted by `pitch` projects taller on the floor (~1/cos(pitch)); pad row spacing so projected boxes stay apart.
  const projMul = opts && opts.pitch > 0 ? 1 / Math.cos(opts.pitch) : 1;
  const packIn = (live, B, s) => {
    const rows = []; let top = B.y[1], row = [], used = 0, lo = B.x[0];
    const close = () => {
      if (!row.length) return;
      const h = Math.max(...row.map((q) => q.h));
      const pad = h * (projMul - 1);
      rows.push({ row, used, lo, top, h });
      top -= h + Math.max(N.gap, pad + 0.6);
      row = []; used = 0;
    };
    for (const i of live) {
      if (!row.length) lo = B.hot && top > B.hot[0] ? B.hot[1] : B.x[0];
      let [w, h] = size(i, top).map((v) => v * s);
      if (row.length && used + N.gap + w > B.x[1] - lo) { close(); lo = B.hot && top > B.hot[0] ? B.hot[1] : B.x[0]; [w, h] = size(i, top).map((v) => v * s); }
      used += (row.length ? N.gap : 0) + w; row.push({ i, w, h });
    }
    close();
    return rows;
  };
  const fitsIn = (rows, B) => {
    const bot = rows.length ? rows[rows.length - 1].top - rows[rows.length - 1].h : B.y[1];
    return bot >= B.y[0] - 1e-9 && rows.every((q) => q.used <= B.x[1] - q.lo + 1e-9);
  };
  const tryFit = (live, B) => {
    let s = 1, rows = packIn(live, B, 1);
    while (!fitsIn(rows, B) && s > LABEL_MIN_PX / N.px + 1e-9) { s = Math.max(LABEL_MIN_PX / N.px, s - 0.01); rows = packIn(live, B, s); }
    return fitsIn(rows, B) ? { rows, s } : null;
  };
  BANKS.forEach(([, , first], side) => {
    const B = TAG_BANDS[side], live = [0, 1, 2, 3].map((j) => first + j).filter((i) => (mask >> i) & 1);
    if (!live.length) return;
    let fitted = tryFit(live, B), box = B, dock = 'band';
    const margin = !fitted && opts && opts.margins && opts.margins[side];
    if (margin) { fitted = tryFit(live, margin); if (fitted) { box = margin; dock = 'margin'; } }
    if (!fitted) {
      for (const i of live) out.push({ i, x: houseX(i), y: B.flash, w: 0, h: 0, px: LABEL_MIN_PX, dock: 'strip', side, overflow: true });
      return;
    }
    for (const { row, used, lo, top, h } of fitted.rows) {
      const mid = row.reduce((a, q) => a + houseX(q.i), 0) / row.length;
      let x = Math.max(lo, Math.min(box.x[1] - used, mid - used / 2));
      for (const q of row) { out.push({ i: q.i, x: x + q.w / 2, y: top - h / 2, w: q.w, h: q.h, px: +(N.px * fitted.s).toFixed(2), dock, side, overflow: false }); x += q.w + N.gap; }
    }
  });
  return out.sort((p, q) => p.i - q.i);
}
/** Where the hit flash of house i stands (W6-S4-01): on its band's flash line, centred on the house where the band lets it (`flashX`: the
 * flash floats 30-44 mm up, so the camera sees its edge a few mm further out than it stands), and made smaller (by
 * `s`) where it is wider than the band. When `minScale > 0` and fitting would shrink below `minScale`, flags `overflow: true, dock: 'strip'` (W3-S5-01). */
export function nameFlashAt(i, w, minScale = 0, h = 0) {
  const B = TAG_BANDS[i < 4 ? 0 : 1], [x0, x1] = B.flashX || B.x;
  const maxH = B.hot ? 44 : B.y[1] - B.y[0];
  const s = Math.min(1, (x1 - x0) / w, h > 0 ? maxH / h : 1), hw = (w * s) / 2;
  const overflow = minScale > 0 && s < minScale;
  return { x: Math.max(x0 + hw, Math.min(x1 - hw, houseX(i))), y: B.flash, s, overflow, dock: overflow ? 'strip' : 'band' };
}

/** Where a label's centre is once it is enlarged by `scale`: it grows away from `grow`'s opposite side (see allLabels). */
export function grownCentre(l, scale) {
  if (!l.grow || scale <= 1) return [l.x, l.y];
  const dh = ((l.plate ? 1.5 : 1.1) * l.size * (scale - 1)) / 2;
  return [l.x + l.grow[0] * dh, l.y + l.grow[1] * dh];
}

// how wide a letter and its space are, in type sizes: 0.66 for most labels, more for the wide-lettered names in SANS_FONT + 0.12 letterSpacing
const EM = { 'MOUNTAIN TOWER': 0.84, 'CENTRAL AVENUE': 0.72 };
/** Approximate rotated box of a label (for layout checks), at `scale` times its printed size: centre, half extents along and across, angle. */
export function labelBox(lab, scale = 1) {
  const l = Array.isArray(lab) ? { text: lab[0], x: lab[1], y: lab[2], size: lab[3], angle: lab[5], plate: !!lab[7], maxW: 0 } : lab;
  let size = l.size * scale, w = l.text.length * size * (EM[l.text] || 0.66) + (l.plate ? size * 0.9 : 0);
  if (l.maxW && w > l.maxW * scale) { size *= (l.maxW * scale) / w; w = l.maxW * scale; }   // the painter shrinks the type to fit the slot
  const [x, y] = grownCentre(l, scale);
  return { x, y, hw: w / 2, hh: size * (l.plate ? 1.5 : 1.1) / 2, angle: l.angle };
}
