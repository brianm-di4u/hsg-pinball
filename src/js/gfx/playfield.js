// The playfield artwork, composed in code on a canvas aligned 1:1 with the physics table (mm → px): a deco-neon
// base, the painted Codex vignettes masked into their zones, gold pinstripes along the walls and unlit insert plastics.
// Returns the canvas. The lettering is a layer of its own
// (paintLabels), sized for the screen it is shown on.
import { CX } from '../sim/table-spa-city.js';
import { SKILL_LANES } from '../sim/physics.js';
import { allLabels, grownCentre } from '../sim/labels.js';
import { rollovers, RESERVE_INLAY, CHEVRONS, chevronX, ARL_PAVING, RESERVE_KERB, RESERVE_FOUNTAIN, CENTRAL_AVE, springStones } from './hardware.js';

// W5-S2-02 / CD-WF0-03: unified canvas typography — Rokkitt Bold (display) + one geometric sans stack matching CSS --font / --display
export const DISPLAY_FONT = '"Rokkitt", "Rockwell", "Bookman Old Style", Georgia, serif';
export const SANS_FONT = '"Avenir Next", "Segoe UI", "Helvetica Neue", system-ui, sans-serif';
const FONT = SANS_FONT;
const SERIF = DISPLAY_FONT;

export function paintPlayfield(T, lamps, art, pxPerMm = 2, { rowTints = true } = {}) {
  const W = Math.round(T.width * pxPerMm), H = Math.round(T.height * pxPerMm);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const k = pxPerMm;
  const X = (x) => x * k, Y = (y) => (T.height - y) * k;
  // outline of the playable area (left wall, arch, shooter lane)
  const outline = () => { g.beginPath(); g.moveTo(X(10), Y(0)); g.lineTo(X(10), Y(830)); g.arc(X(264), Y(830), 254 * k, Math.PI, 0); g.lineTo(X(518), Y(0)); g.closePath(); };

  // 1. base: midnight to violet to warm brick, like the backglass sky over the Row
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#16213a'); bg.addColorStop(0.32, '#1d1838'); bg.addColorStop(0.62, '#2a1c33'); bg.addColorStop(1, '#3b2324');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);

  // 2. painted vignettes in their zones, feathered
  const zone = (img, x0, y0, x1, y1, alpha = 1, feather = 0.18) => {
    if (!img) return;
    const zx = X(x0), zy = Y(y1), zw = X(x1) - X(x0), zh = Y(y0) - Y(y1);
    const tmp = document.createElement('canvas'); tmp.width = Math.max(1, Math.round(zw)); tmp.height = Math.max(1, Math.round(zh));
    const t = tmp.getContext('2d');
    // cover-fit the image into the zone
    const s = Math.max(zw / img.width, zh / img.height);
    t.drawImage(img, (zw - img.width * s) / 2, (zh - img.height * s) / 2, img.width * s, img.height * s);
    t.globalCompositeOperation = 'destination-in';
    const m = t.createRadialGradient(zw / 2, zh / 2, Math.min(zw, zh) * (0.5 - feather), zw / 2, zh / 2, Math.max(zw, zh) * 0.62);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    t.fillStyle = m; t.fillRect(0, 0, zw, zh);
    g.save(); g.globalAlpha = alpha; g.drawImage(tmp, zx, zy); g.restore();
  };
  g.save(); outline(); g.clip();
  if (art['pf-full']) {
    // one continuous painting composed around the layout (art-src/playfield-guide.png), stretched to the table
    g.drawImage(art['pf-full'], 0, 0, W, H);
    // night grade: pull the cream terrazzo down toward the deco-neon palette so the chrome ball stands out
    g.globalCompositeOperation = 'multiply'; g.fillStyle = '#b3a9cc'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
  } else {
    zone(art['pf-mountain'], 10, 740, 518, 1100, 0.9, 0.05);
    zone(art['pf-row'], 60, 560, 430, 770, 0.55, 0.1);
  }
  // readability: darken under the ball's busiest paths, keep the edges rich
  const dk = g.createLinearGradient(0, 0, 0, H);
  const f = art['pf-full'] ? 0.4 : 1;   // the full painting is already graded
  dk.addColorStop(0, `rgba(10,8,20,${0.30 * f})`); dk.addColorStop(0.5, `rgba(10,8,20,${0.42 * f})`); dk.addColorStop(1, `rgba(10,8,20,${0.55 * f + 0.1})`);
  g.fillStyle = dk; g.fillRect(0, 0, W, H);
  // deco sunburst behind the mode arc (only over the old zoned art)
  if (!art['pf-full']) {
  g.save(); g.translate(X(CX), Y(330));
  for (let i = 0; i < 36; i++) { g.rotate(Math.PI / 36); g.fillStyle = i % 2 ? 'rgba(212,175,55,0.07)' : 'rgba(79,195,255,0.04)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(-12 * k, -200 * k); g.lineTo(12 * k, -200 * k); g.fill(); }
  g.restore();
  }
  g.restore();

  // 3. shooter lane and apron area: lived-in walnut wood, ball-roll groove, and brass strike-plate floor trim (W3-S3-03)
  paintShooterLane(g, T, X, Y, k);

  // W3-S3-02: the Arlington's paving and Central Avenue's kerbs and creek grate, under the keylines
  paintPaving(g, X, Y, k);
  paintCentralAve(g, X, Y, k);
  paintSpringPath(g, X, Y, k);   // W2-S3-13

  // 4. pinstripes along every playfield wall (gold), and a glow line round the outline
  g.strokeStyle = 'rgba(212,175,55,0.55)'; g.lineWidth = 1.2 * k; g.lineCap = 'round';
  for (const s of T.segs) {
    if (s.vis === 'none' || s.mask !== 1 || s.kind === 4 || s.kind === 3) continue;   // a wall nobody sees has no keyline (the Arlington's, on the pond)
    const L = Math.hypot(s.bx - s.ax, s.by - s.ay); if (L < 14) continue;
    const off = s.r + 4, ux = (s.bx - s.ax) / L, uy = (s.by - s.ay) / L, ins = 4;   // keylines hug the part and stop short of its ends
    for (const sgn of [1, -1]) {
      g.beginPath(); g.moveTo(X(s.ax + ux * ins + s.nx * off * sgn), Y(s.ay + uy * ins + s.ny * off * sgn)); g.lineTo(X(s.bx - ux * ins + s.nx * off * sgn), Y(s.by - uy * ins + s.ny * off * sgn)); g.stroke();
    }
  }
  g.save(); outline(); g.strokeStyle = 'rgba(79,195,255,0.35)'; g.lineWidth = 3 * k; g.stroke(); g.restore();

  paintReserve(g, X, Y, k);
  paintChevrons(g, T, X, Y, k);
  for (const [, x, y, len] of rollovers(T)) paintSlot(g, X(x), Y(y), len * k, k);
  paintThermometer(g, lamps.filter((l) => l.group === 'temp'), X, Y, k);

  // 5. (the lettering is its own layer: paintLabels, below, so it can be sized for the screen and sit over the mode art)

  // 6. inserts: the unlit plastics (INSERT_ART). The lit glow is drawn over them (view3d's lamps). Post-wave-6 H3: each Row house's own tint
  // (`rowTints`; the 3D table's Low tier keeps 0.28 under its LDR glow)
  const tints = {};
  for (const l of lamps) tints[l.name] = (rowTints && l.group === 'row' && INSERT_ART.rowTint[l.name.slice(2)]) || INSERT_ART.base;
  for (const l of lamps) paintInsert(g, l, X(l.x), Y(l.y), k, tints[l.name]);
  return { canvas: cv, W, H, k, tints };
}

// Post-wave-6 H3 (owner decision OQ-WF6-R3-05, STANDARDS ruling 90): the unlit inserts are period jewel lenses, not a flat dark tint. Each sits
// in a thin dark-brass bezel of its own (`bezel`: mm outside its edge; the insert's setting, so the painting round it is not touched, CD-WF6-13),
// its tinted body falls from its middle to a deeper edge (`lens`: its tint times lens[0] in the middle, as tinted lens[1] of the way out, times
// lens[2] at the edge), a small soft facet glint lies near its edge toward the table's upper left (`glint`), and the light rim stays. An unhit
// insert stays unlit (CD-WF2-07): its lamp is 0, and the plastic itself carries the contrast.
// Each Row house has its own tint (`rowTint`, its colour times the tint), chosen against the painting round it as the 3D table shows it with
// bloom (W6-B04's insert probe, the band 2.5 to 4 mm outside its edge, High and Medium on a desktop and a phone): a deep amber where the painting
// round it is light (Fordyce, Ozark, Buckstaff; under a near-black plastic the room light still reads about 0.01), a pale one where it is dark
// or where a deep one would not reach 1.5:1 (Superior, Hale, Maurice, Lamar), and Quapaw's between. A pale tint stays near 0.1 on screen, so a
// house a mode wants still stands 4:1 over it (W6-S4-01). Every other insert keeps `base` (0.28, the 3D floor's tint before); the flat table
// measures its own (view2d.js), and the 3D table's Low keeps `base` under its LDR glow (view3d.js).
// W6-S4-05 (round 4): Superior is paler (0.5 -> 0.6). When Hale beside it is lit in the Raid or Soak, Hale's bloom brightens Superior's surround,
// and at 0.5 it read 1.18-1.49:1 on a phone (High and Medium). At 0.6 it reads 1.66:1 or more on a desktop and a phone at High and Medium, and a
// wanted house still stands 3.3:1 or more over it (0.7 fell to 2.7:1). The flat table measures its own and is not changed by this tint.
export const INSERT_ART = {
  base: 0.28, rowTint: { Superior: 0.6, Hale: 0.41, Maurice: 0.48, Fordyce: 0.05, Quapaw: 0.16, Ozark: 0.1, Buckstaff: 0.06, Lamar: 0.49 },
  lens: [1.08, 0.55, 0.72], glint: { at: [-0.72, 0.3], r: 0.2, alpha: 0.16 },
  bezel: { color: '#2b200e', mm: 0.8 }, rim: { color: 'rgba(255,240,210,0.55)', mm: 0.9 },
};
/** Paint insert `l`'s plastic (INSERT_ART) on `g` at (cx, cy) px, `k` px a mm, at tint `f` of its colour. */
export function paintInsert(g, l, cx, cy, k, f) {
  const A = INSERT_ART, r = l.size * k;
  g.save(); g.translate(cx, cy); g.rotate(-l.angle); g.lineJoin = 'round';
  shapePath(g, l.shape, r); g.lineWidth = 2 * A.bezel.mm * k; g.strokeStyle = A.bezel.color; g.stroke();   // the bezel: its inner half is under the body
  const lens = g.createRadialGradient(0, 0, 0, 0, 0, r);
  lens.addColorStop(0, shade(l.color, f * A.lens[0])); lens.addColorStop(A.lens[1], shade(l.color, f)); lens.addColorStop(1, shade(l.color, f * A.lens[2]));
  g.fillStyle = lens; g.fill();
  // the glint: toward the table's upper left whatever the insert's angle
  const ca = Math.cos(l.angle), sa = Math.sin(l.angle), [wx, wy] = A.glint.at, gx = (wx * ca + wy * sa) * r, gy = (wx * sa - wy * ca) * r, gr = A.glint.r * r;
  g.save(); g.clip();
  const gl = g.createRadialGradient(gx, gy, 0, gx, gy, gr);
  gl.addColorStop(0, `rgba(255,250,236,${A.glint.alpha})`); gl.addColorStop(1, 'rgba(255,250,236,0)');
  g.fillStyle = gl; g.fillRect(gx - gr, gy - gr, 2 * gr, 2 * gr);
  g.restore();
  g.lineWidth = A.rim.mm * k; g.strokeStyle = A.rim.color; g.stroke();   // the light rim
  g.restore();
}


// W3-S3-03: shooter lane walnut planking, subtle dark ball-roll groove along the plunge line, resting-ball dimple, and brass plunger strike-plate floor trim.
export const SHOOTER_WEAR = { x0: 479, x1: 518, y0: 0, y1: 840, grooveY0: 96, grooveY1: 836, grooveW: 11, dimpleY: 104, plate: { x0: 483, x1: 514, y0: 0.5, y1: 10 } };
function paintShooterLane(g, T, X, Y, k) {
  const S = SHOOTER_WEAR, pl = T.plunger || { x0: 485, x1: 512, y: 90 };
  const cx = (pl.x0 + pl.x1) / 2, lw = (S.x1 - S.x0) * k, lh = (S.y1 - S.y0) * k;
  g.save();
  // base dark walnut with subtle edge shadow beside the lane walls
  const base = g.createLinearGradient(X(S.x0), 0, X(S.x1), 0);
  base.addColorStop(0, '#120b07'); base.addColorStop(0.16, '#23160d'); base.addColorStop(0.5, '#291a10'); base.addColorStop(0.84, '#23160d'); base.addColorStop(1, '#120b07');
  g.fillStyle = base; g.fillRect(X(S.x0), Y(S.y1), lw, lh);
  // deterministic longitudinal walnut grain streaks
  for (let i = 0; i < 18; i++) {
    const gx = S.x0 + 1.4 + i * 2.05;
    const tone = i % 3 === 0 ? 'rgba(96,62,32,0.12)' : i % 3 === 1 ? 'rgba(18,10,6,0.22)' : 'rgba(122,82,42,0.08)';
    g.fillStyle = tone;
    g.fillRect(X(gx), Y(S.y1), (0.9 + (i % 2) * 0.5) * k, lh);
  }
  // subtle dark ball-roll groove down the plunge track (y = 96..836) with faint polished satin rims
  const gw = S.grooveW;
  const groove = g.createLinearGradient(X(cx - gw / 2), 0, X(cx + gw / 2), 0);
  groove.addColorStop(0, 'rgba(148,112,68,0.14)');
  groove.addColorStop(0.16, 'rgba(8,5,3,0.18)');
  groove.addColorStop(0.5, 'rgba(5,3,2,0.58)');
  groove.addColorStop(0.84, 'rgba(8,5,3,0.18)');
  groove.addColorStop(1, 'rgba(148,112,68,0.14)');
  g.fillStyle = groove;
  g.fillRect(X(cx - gw / 2), Y(S.grooveY1), gw * k, (S.grooveY1 - S.grooveY0) * k);
  // resting-ball patina dimple just above the plunger tip
  const dimple = g.createRadialGradient(X(cx), Y(S.dimpleY), 0, X(cx), Y(S.dimpleY), 8.5 * k);
  dimple.addColorStop(0, 'rgba(4,2,1,0.52)'); dimple.addColorStop(0.55, 'rgba(4,2,1,0.22)'); dimple.addColorStop(1, 'rgba(4,2,1,0)');
  g.fillStyle = dimple;
  g.beginPath(); g.arc(X(cx), Y(S.dimpleY), 8.5 * k, 0, Math.PI * 2); g.fill();
  // brushed-brass plunger strike-plate floor trim at the foot of the lane (complements 3D plungerPlate & gives 2D parity)
  const P = S.plate, plateGrad = g.createLinearGradient(X(P.x0), 0, X(P.x1), 0);
  plateGrad.addColorStop(0, '#7d5d1d'); plateGrad.addColorStop(0.25, '#c9a23f'); plateGrad.addColorStop(0.5, '#e2be62'); plateGrad.addColorStop(0.75, '#b88f30'); plateGrad.addColorStop(1, '#7d5d1d');
  g.fillStyle = plateGrad;
  g.fillRect(X(P.x0), Y(P.y1), (P.x1 - P.x0) * k, (P.y1 - P.y0) * k);
  g.strokeStyle = '#3c290c'; g.lineWidth = 0.8 * k;
  g.strokeRect(X(P.x0), Y(P.y1), (P.x1 - P.x0) * k, (P.y1 - P.y0) * k);
  for (const sx of [P.x0 + 4, P.x1 - 4]) {
    g.fillStyle = '#5c4214'; g.beginPath(); g.arc(X(sx), Y((P.y0 + P.y1) / 2), 1.4 * k, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

// Reserve Street's lane (W2-S3-03): flagstones set in the floor inside a brass line, over the painted garden. Flat: a ball rolls over it.
function paintReserve(g, X, Y, k) {
  const { x0, x1, y0, y1 } = RESERVE_INLAY, rows = 5, rh = (y1 - y0) / rows, tones = ['#8a8176', '#7a7268', '#978d80', '#6f685f', '#85796a'];
  const slab = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(X(x), Y(y + h), w * k, h * k, r * k); else g.rect(X(x), Y(y + h), w * k, h * k); };
  g.save();
  slab(x0, y0, x1 - x0, y1 - y0, 3); g.clip(); g.globalAlpha = 0.9; g.fillStyle = '#2b2622'; g.fillRect(X(x0), Y(y1), (x1 - x0) * k, (y1 - y0) * k);
  for (let r = 0; r < rows; r++) {
    for (let i = 0, x = x0 - (r % 2 ? 9 : 0); x < x1; i++) {
      const w = 13 + ((r * 7 + i * 5) % 4) * 2.5;
      g.fillStyle = tones[(r * 3 + i * 2) % tones.length]; slab(x + 0.7, y0 + r * rh + 0.7, w - 1.4, rh - 1.4, 1.8); g.fill();
      x += w;
    }
  }
  // W3-S3-02: a kerb of long pale stones down each side
  for (const kx of [x0, x1 - RESERVE_KERB]) for (let y = y0; y < y1; y += 9.5) { g.fillStyle = ((y - y0) / 9.5) % 2 ? '#b2aa9c' : '#a39b8d'; slab(kx + 0.3, y + 0.3, RESERVE_KERB - 0.6, Math.min(9.5, y1 - y) - 0.6, 0.8); g.fill(); }
  g.restore();
  g.save(); g.strokeStyle = 'rgba(212,175,55,0.6)'; g.lineWidth = 1.4 * k; slab(x0 + 0.7, y0 + 0.7, x1 - x0 - 1.4, y1 - y0 - 1.4, 2.6); g.stroke(); g.restore();
  paintFountain(g, X, Y, k);
}

// W3-S3-02: a brass jug fountain on Reserve Street's sidewalk, beside its switch, seen from above: its post and spout over a little basin, a jug by it.
function paintFountain(g, X, Y, k) {
  const { x, basin: [by, br], post: [py, pr], jug: [jy, jr] } = RESERVE_FOUNTAIN, brass = '#d4af37';
  g.save(); g.lineWidth = 1.1 * k; g.strokeStyle = brass;
  g.fillStyle = '#2f5a5e'; g.beginPath(); g.arc(X(x), Y(by), br * k, 0, Math.PI * 2); g.fill(); g.stroke();   // the basin, spring water in it
  g.fillStyle = 'rgba(160,236,230,0.55)'; g.beginPath(); g.arc(X(x), Y(by), br * 0.45 * k, 0, Math.PI * 2); g.fill();   // where the water falls
  g.fillStyle = '#9c7424'; g.beginPath(); if (g.roundRect) g.roundRect(X(x - pr), Y(py + pr), 2 * pr * k, 2 * pr * k, 0.6 * k); else g.rect(X(x - pr), Y(py + pr), 2 * pr * k, 2 * pr * k); g.fill(); g.stroke();   // the post
  g.lineWidth = 1.2 * k; g.beginPath(); g.moveTo(X(x), Y(py - pr)); g.quadraticCurveTo(X(x + 1.6), Y(by + br + 0.6), X(x), Y(by + br * 0.35)); g.stroke();   // the spout
  g.lineWidth = 0.8 * k; g.strokeStyle = '#7a5a20'; g.fillStyle = '#e6d9bb';   // the jug: a stoneware body, its neck and its handle
  g.beginPath(); g.ellipse(X(x), Y(jy), jr * 0.8 * k, jr * k, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath(); g.rect(X(x - jr * 0.32), Y(jy + jr * 1.45), jr * 0.64 * k, jr * 0.5 * k); g.fill(); g.stroke();
  g.beginPath(); g.arc(X(x + jr * 0.8), Y(jy + jr * 0.2), jr * 0.45 * k, -Math.PI / 2, Math.PI / 2); g.stroke();
  g.restore();
}

// W3-S3-02: the paving the Arlington's terrace stands in (the 3D view puts the terrace and the hotel on it): stone flags inside a darker kerb,
// pointed back where the two streets of its Y meet. Flat: a ball rolls over it.
function paintPaving(g, X, Y, k) {
  const pts = ARL_PAVING, ys = pts.map((p) => p[1]), xs = pts.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), tones = ['#a89c84', '#9a8f79', '#b3a78e', '#8f846f', '#a1957d'];
  const path = () => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); };
  g.save(); path(); g.clip(); g.globalAlpha = 0.92; g.fillStyle = '#3a332c'; g.fillRect(X(x0), Y(y1), (x1 - x0) * k, (y1 - y0) * k);
  for (let r = 0, y = y0; y < y1; r++, y += 7) for (let i = 0, x = x0 - (r % 2 ? 6 : 0); x < x1; i++) {
    const w = 10 + ((r * 5 + i * 3) % 4) * 1.5; g.fillStyle = tones[(r * 2 + i * 3) % tones.length];
    g.beginPath(); if (g.roundRect) g.roundRect(X(x + 0.6), Y(y + 6.4), (w - 1.2) * k, 5.8 * k, 1.2 * k); else g.rect(X(x + 0.6), Y(y + 6.4), (w - 1.2) * k, 5.8 * k); g.fill();
    x += w;
  }
  g.restore();
  g.save(); g.globalAlpha = 0.9; g.strokeStyle = '#6e6352'; g.lineWidth = 1.8 * k; g.lineJoin = 'round'; path(); g.stroke(); g.restore();
}

// W2-S3-13: the spring path up the alley left of the Row into the Thermal Springs bumpers: pale tufa stepping stones, each a little larger and
// brighter than the last. Flat, under the keylines and the inserts. The flat (2D) table paints it into its copy of the painting too (view2d.js).
export const SPRING_TONES = ['#cfc4a8', '#bdb195', '#d9cfb4'];
export function paintSpringPath(g, X, Y, k) {
  g.save(); g.lineWidth = 0.7 * k; g.strokeStyle = '#4a4034';
  springStones().forEach((s, i) => {
    g.globalAlpha = 0.42 + 0.3 * s.f; g.fillStyle = SPRING_TONES[i % SPRING_TONES.length];
    g.beginPath(); g.ellipse(X(s.x), Y(s.y), (s.len / 2) * k, (s.wid / 2) * k, -s.a, 0, Math.PI * 2); g.fill(); g.stroke();
  });
  g.restore();
}

// W3-S3-02: Central Avenue: a brick kerb down each side of the lane, and an iron grate over the creek that runs in a tunnel under the street.
function paintCentralAve(g, X, Y, k) {
  const { kerbs, brick, grate: q } = CENTRAL_AVE, bricks = ['#7a3b28', '#8a4a32', '#6e3524'];
  g.save(); g.globalAlpha = 0.78; g.fillStyle = '#2a1a14';
  for (const c of kerbs) {
    g.fillRect(X(c.x0), Y(c.y1), (c.x1 - c.x0) * k, (c.y1 - c.y0) * k);   // the mortar
    for (let i = 0, y = c.y0; y < c.y1; i++, y += brick) { g.fillStyle = bricks[i % 3]; g.fillRect(X(c.x0 + 0.3), Y(Math.min(c.y1, y + brick) - 0.3), (c.x1 - c.x0 - 0.6) * k, (Math.min(brick, c.y1 - y) - 0.6) * k); }
  }
  g.restore();
  const gx0 = q.x - q.w / 2, gy1 = q.y + q.h / 2;
  g.save(); g.fillStyle = '#100d0c'; g.strokeStyle = '#6a635b'; g.lineWidth = 1.3 * k;
  g.beginPath(); if (g.roundRect) g.roundRect(X(gx0), Y(gy1), q.w * k, q.h * k, 1 * k); else g.rect(X(gx0), Y(gy1), q.w * k, q.h * k); g.fill(); g.stroke();
  g.fillStyle = '#4c4640';
  for (let i = 0; i < q.bars; i++) { const bx = gx0 + 1.8 + (i + 0.5) * ((q.w - 3.6) / q.bars) - 0.6; g.fillRect(X(bx), Y(gy1 - 1.6), 1.2 * k, (q.h - 3.2) * k); }
  g.restore();
}

// The outlanes' warning (W2-S3-03): three chevrons down the lane, pointing the way the ball is lost, amber to red.
function paintChevrons(g, T, X, Y, k) {
  const { y: ys, w, h, colors } = CHEVRONS;
  g.save(); g.lineCap = 'butt'; g.lineJoin = 'miter';
  for (const x of chevronX(T)) ys.forEach((y, i) => {
    for (const [lw, c, al] of [[7, '#0a0812', 0.55], [4.4, colors[i], 0.62]]) {
      g.lineWidth = lw * k; g.globalAlpha = al; g.strokeStyle = c;
      g.beginPath(); g.moveTo(X(x - w / 2), Y(y + h / 2)); g.lineTo(X(x), Y(y - h / 2)); g.lineTo(X(x + w / 2), Y(y + h / 2)); g.stroke();
    }
  });
  g.restore();
}

// A rollover's slot (W2-S3-03): a dark cut in the floor with a worn steel edge; its wire is a part of the 3D table (hardware.js).
function paintSlot(g, x, y, len, k) {
  const w = 5.2 * k, h = len + 2 * k;
  g.save(); g.fillStyle = '#07060b'; g.strokeStyle = '#8b8f98'; g.lineWidth = 1.1 * k;
  g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - h / 2, w, h, w / 2); else g.rect(x - w / 2, y - h / 2, w, h); g.fill(); g.stroke();
  g.restore();
}

// The springs' thermometer (W2-S2-10): a brass tube round the heat inserts, a red bulb at its foot and a tick at each insert. Its cap is the 143°F BOIL label.
function paintThermometer(g, temps, X, Y, k) {
  if (!temps.length) return;
  const x = temps[0].x, y0 = temps[0].y, y1 = temps[temps.length - 1].y, w = 7.6, foot = y0 - 14, top = y1 + 4;
  g.save();
  g.fillStyle = 'rgba(10,8,18,0.72)'; g.strokeStyle = '#d4af37'; g.lineWidth = 1.6 * k;
  g.beginPath(); g.moveTo(X(x - w), Y(foot)); g.lineTo(X(x - w), Y(top)); g.arc(X(x), Y(top), w * k, Math.PI, 0); g.lineTo(X(x + w), Y(foot)); g.closePath(); g.fill(); g.stroke();
  g.lineWidth = 0.8 * k; g.strokeStyle = 'rgba(255,236,190,0.75)';
  for (const l of temps) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(X(x + s * w), Y(l.y)); g.lineTo(X(x + s * (w + 3)), Y(l.y)); g.stroke(); }
  g.fillStyle = '#a9432c'; g.strokeStyle = '#d4af37'; g.lineWidth = 1.6 * k;
  g.beginPath(); g.arc(X(x), Y(foot), 8.4 * k, 0, Math.PI * 2); g.fill(); g.stroke();
  g.restore();
}

// The plunger's scale (W2-S2-10): where its tip stands at the pulls that drop the ball in A, P and S (SKILL_LANES, the nearest first, as on
// Launch), a letter on the left of the slot and a bracket on the right. As tall as the whole pull, the resting tip at its top edge.
export const PULL_SCALE = { x0: 481, x1: 516 };
export function paintPullScale(T, pxPerMm) {
  const p = T.plunger, k = pxPerMm, y = (f) => f * p.maxPull * k;
  const cv = document.createElement('canvas'); cv.width = Math.round((PULL_SCALE.x1 - PULL_SCALE.x0) * k); cv.height = Math.round(p.maxPull * k);
  const g = cv.getContext('2d'), X = (x) => (x - PULL_SCALE.x0) * k;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 0.9 * k; g.font = `700 ${6.4 * k}px ${FONT}`;
  const all = SKILL_LANES.flat(), y0 = y(Math.min(...all) - 0.03), y1 = y(Math.max(...all) + 0.03);
  g.fillStyle = 'rgba(16,10,8,0.9)'; for (const x of [482.6, 507.6]) g.fillRect(X(x), y0, 6.6 * k, y1 - y0);   // a dark strip each side, over the wood and its keylines
  SKILL_LANES.forEach(([lo, hi], i) => {
    g.strokeStyle = 'rgba(212,175,55,0.8)';
    g.beginPath(); g.moveTo(X(508.6), y(lo)); g.lineTo(X(512.6), y(lo)); g.lineTo(X(512.6), y(hi)); g.lineTo(X(508.6), y(hi)); g.stroke();
    g.fillStyle = '#ffd877'; g.fillText('SPA'[i], X(485.9), y((lo + hi) / 2));
  });
  return cv;
}

/**
 * The playfield's lettering on a transparent canvas the size of the painting, to be laid over it. `scaleOf(label)` gives the
 * factor that makes a label readable on this screen (see labelScale in sim/labels.js); without it the lettering is drawn at
 * its printed size. `into`: a lettering canvas painted earlier, repainted (and resized) in place instead of making another
 * (CD-WF3-03: one lettering canvas; the flat table repaints its own once the fonts are ready, W5-S2-02).
 */
export function paintLabels(T, lamps, pxPerMm = 2, scaleOf = () => 1, list = allLabels(lamps), into = null) {
  const W = Math.round(T.width * pxPerMm), H = Math.round(T.height * pxPerMm);
  const cv = into || document.createElement('canvas');
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }   // a new size clears the canvas and its state
  const g = cv.getContext('2d');
  if (into) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); }
  const k = pxPerMm;
  const X = (x) => x * k, Y = (y) => (T.height - y) * k;
  const label = (txt, x, y, size, color = '#f2e6c8', angle = 0, font = FONT, weight = 700, spacing = 0.12, plate = false, maxW = 0, grow = null, f = 1) => {
    [x, y] = grownCentre({ x, y, size, plate, grow }, f); size *= f; maxW *= f;
    g.save(); g.translate(X(x), Y(y)); g.rotate(-angle);
    const wt = font === SERIF ? 700 : weight;
    g.font = `${wt} ${size * k}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    // shrink to fit a slot (bathhouse names share the bank's width)
    if (maxW) { const w0 = g.measureText(txt).width + size * k * 0.9; if (w0 > maxW * k) { size *= (maxW * k) / w0; g.font = `${wt} ${size * k}px ${font}`; } }
    if ('letterSpacing' in g) g.letterSpacing = `${size * k * spacing}px`;
    if (plate) { const tw = g.measureText(txt).width, ph = size * k * 1.5, pw = tw + size * k * 0.9; g.fillStyle = 'rgba(10,8,18,0.78)'; g.beginPath(); g.roundRect ? g.roundRect(-pw / 2, -ph / 2, pw, ph, ph * 0.3) : g.rect(-pw / 2, -ph / 2, pw, ph); g.fill(); g.strokeStyle = 'rgba(212,175,55,0.55)'; g.lineWidth = 0.5 * k; g.stroke(); }
    g.lineWidth = size * k * 0.22; g.strokeStyle = 'rgba(8,6,14,0.85)'; g.strokeText(txt, 0, 0);
    g.fillStyle = color; g.fillText(txt, 0, 0);
    g.restore();
  };
  for (const l of list) label(l.text, l.x, l.y, l.size, l.color, l.angle, l.serif ? SERIF : FONT, l.weight, l.spacing, l.plate, l.maxW, l.grow, scaleOf(l));
  return cv;
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  return `rgb(${Math.min(255, Math.round(r * f))},${Math.min(255, Math.round(gg * f))},${Math.min(255, Math.round(b * f))})`;
}

export function shape(ctx, kind, r) { shapePath(ctx, kind, r); ctx.fill(); }
/** An insert's outline as the current path (shape fills it). */
export function shapePath(ctx, kind, r) {
  ctx.beginPath();
  if (kind === 'arrow') { ctx.moveTo(r, 0); ctx.lineTo(-r * 0.6, r * 0.65); ctx.lineTo(-r * 0.25, 0); ctx.lineTo(-r * 0.6, -r * 0.65); }
  else if (kind === 'rect') ctx.rect(-r, -r * 0.45, r * 2, r * 0.9);
  else if (kind === 'triangle') { ctx.moveTo(0, -r); ctx.lineTo(r * 0.9, r * 0.7); ctx.lineTo(-r * 0.9, r * 0.7); }
  else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } }
  else ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.closePath();
}
