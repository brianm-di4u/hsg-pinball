// The table's small hardware as plain numbers (table mm), so a test can hold each part against the physics table and the 3D view only builds
// what is listed here. A part is a rod {a: [x, y, z], b: [x, y, z], r}. The rule for every one of them (W2-S3-01): below the height of a ball
// it stands inside a wall's own capsule, so no ball on the playfield can ever roll through it.
import { LAYER, K } from '../sim/physics.js';
import { VAP } from '../sim/table-spa-city.js';

/** The height of a ramp's or wire's centre line nearest to (x, y). */
export function pathZ(r, x, y) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const p = r.pts[i], q = r.pts[i + 1], ux = q[0] - p[0], uy = q[1] - p[1], L2 = ux * ux + uy * uy;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * ux + (y - p[1]) * uy) / L2));
    const d = (x - p[0] - ux * t) ** 2 + (y - p[1] - uy * t) ** 2;
    if (d < bd) { bd = d; best = p[2] + (q[2] - p[2]) * t; }
  }
  return best;
}
export const pathOf = (T, layer) => T.ramps.find((r) => r.layer === layer);

// the tops of the walls the parts stand on: the lane wall's and ramp block's blades, and the cabinet rail
export const BLADE = 12, ROLL = 1.5, RAIL = 35.5;   // ROLL: the radius of a blade's rolled top (view3d.js)
export const LANE_WALL = 479, RAIL_X = 518;

// W2-S3-01: the wire over the shooter lane is carried by L brackets, a post on the lane wall and one on the cabinet rail, each with an arm in
// under the wire's own rail. No inner one stands between y 452 and 584, where the Mountain Tower's crown is seen against that wall. The bend
// down to the inlane hangs from three more: the ramp block's lower wall, the lane wall under the crossing, and the cabinet rail.
const INNER_Y = [446, 590, 680, 770], OUTER_Y = [446, 520, 600, 680, 770];
export function wireBrackets(T) {
  const wire = pathOf(T, LAYER.WIRE), rods = [];
  if (!wire) return rods;
  const z = (x, y) => pathZ(wire, x, y);
  const bracket = (x, y, from, to, h) => rods.push({ a: [x, y, from], b: [x, y, from + 2.5], r: 2.4 }, { a: [x, y, from], b: [x, y, h], r: 1.4 }, { a: [x, y, h], b: [...to, h], r: 1.3 });   // a foot, the post, the arm
  for (const y of INNER_Y) bracket(LANE_WALL, y, BLADE, [485, y], z(498, y) + 0.5);
  for (const y of OUTER_Y) bracket(RAIL_X, y, RAIL, [511, y], z(498, y) + 0.5);
  const lowY = T.spec.walls.find((w) => w.name === 'rampBlockLow').pts[0][1];   // on the ramp block's low wall, wherever the ramp's mouth puts it (W6-S3-02)
  bracket(452, lowY, BLADE, [452, 416], z(452, 415) + 0.5);
  bracket(RAIL_X, 412, RAIL, [500, 412], z(500, 412) + 0.5);
  rods.push({ a: [LANE_WALL, 412.5, BLADE], b: [LANE_WALL, 412.5, 31], r: 1.4 }, { a: [465, 422.1, 31], b: [493, 402.9, 31], r: 1.3 });   // a T under the crossing
  return rods;
}

// W2-S3-03: what a feature does, shown by what it is made of.
// The rollover switches: a dark slot in the floor (painted, playfield.js) and the wire in it, along the lane the ball rolls.
// [trigger, x, y, length]; Reserve Street's lane is wide, so it has two; a top lane's is short, between its letter and its insert.
export function rollovers(T) {
  const at = (name) => { const t = T.triggers.find((q) => q.name === name); return [(t.ax + t.bx) / 2, (t.ay + t.by) / 2]; };
  return [...['outL', 'inL', 'outR', 'inR'].map((n) => [n, ...at(n), 24]), ...['laneS', 'laneP', 'laneA'].map((n) => [n, at(n)[0], at(n)[1] + 1.5, 7]), ['reserve', 388, at('reserve')[1], 24], ['reserve', 405, at('reserve')[1], 24]];
}
export const rolloverWires = (T) => rollovers(T).map(([, x, y, len]) => ({ a: [x, y - len / 2 + 1, 0.9], b: [x, y + len / 2 - 1, 0.9], r: 0.8 }));
/** Reserve Street's stone lane inlay (painted), and the chevrons down each outlane, pointing the way the ball is lost. */
export const RESERVE_INLAY = { x0: 372, x1: 437, y0: 735, y1: 785 };
export const CHEVRONS = { y: [238, 222, 206], w: 22, h: 9, colors: ['#ffc24a', '#ff9a3d', '#ff5a3c'] };
export const chevronX = (T) => ['outL', 'outR'].map((n) => { const t = T.triggers.find((q) => q.name === n); return (t.ax + t.bx) / 2; });

// The scoop's hood: an arch of brushed steel over the Vapors hole, its legs inside the walls of the lane, high enough for a ball to roll under.
// `s` is where it starts, from the hole toward the flipper.
export const HOOD = { half: 17.8, wall: 2, leg: 18, s: 1, depth: 8 };

// The one-way gate at the top of the shooter lane: a bar from the lane wall to the cabinet rail, over a ball's height, and a wire flap hung from it.
export const GATE = { a: [480, 846.2], b: [514.6, 869.3], bar: 32, foot: 5, from: 0.16, to: 0.84, open: 1.25, reach: 22, closeRate: 9 };
const gateAxes = () => { const { a, b } = GATE, L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { L, u, n: [-u[1], u[0]] }; };
export function gateMount() {
  const { a, b, bar } = GATE, { u } = gateAxes();
  const collar = (p, s) => ({ a: [...p, bar], b: [p[0] + u[0] * s, p[1] + u[1] * s, bar], r: 2.4 });
  return [{ a: [...a, BLADE], b: [...a, bar + 3], r: 1.8 }, { a: [...a, bar], b: [...b, bar], r: 1.3 }, collar(a, 5), collar(b, -5), { a: [...b, bar - 4], b: [...b, RAIL + 4], r: 1.8 }];
}
/** The gate swings out of the way of a ball going out through it, and of no other: whether one of these balls ({x, y, vx, vy, layer}) holds it open. */
export function gateOpen(balls) {
  const { a, reach } = GATE, { L, u, n } = gateAxes();
  return balls.some((q) => {
    if (q.layer !== LAYER.FIELD) return false;
    const dx = q.x - a[0], dy = q.y - a[1], along = dx * u[0] + dy * u[1], off = dx * n[0] + dy * n[1];
    return along > -6 && along < L + 6 && Math.abs(off) < reach && (q.vx || 0) * n[0] + (q.vy || 0) * n[1] > 0;
  });
}

// W2-P-N04: the ramp stands on posts: along the wall it climbs beside, along the lane wall, at the turnaround's foot and on the cabinet rail. None
// stands under the turnaround itself, over the mouth of the shooter lane. Each has a saddle that the ramp's edge lies on.
const RAMP_POSTS = [[441, 620], [441, 690], [441, 760], [441, 832], [LANE_WALL, 635], [LANE_WALL, 725], [LANE_WALL, 845], [RAIL_X, 782], [RAIL_X, 822]];
export function rampPosts(T) {
  const ramp = pathOf(T, LAYER.RAMP), rods = [];
  if (!ramp) return rods;
  for (const [x, y] of RAMP_POSTS) {
    const top = pathZ(ramp, x, y) - 2.1, from = x === RAIL_X ? RAIL : x === LANE_WALL ? BLADE : 20, side = x === 441 ? 1 : -1;
    rods.push({ a: [x, y, from], b: [x, y, from + 2.5], r: 2.6 }, { a: [x, y, from], b: [x, y, top], r: 1.6 }, { a: [x, y, top - 0.6], b: [x + side * 4, y, top - 0.6], r: 1.4 });   // a foot, the post, the saddle
  }
  return rods;
}

// Where the tall toys stand (table mm) and the scale of each model (thousandths: the models are in metres). The Mountain Tower is capped at 105 mm
// so it is seen clear of the wire behind it (it was 189 mm). It is made at that size, its deck wide, which is what shows its height from above; its
// mast is `sections` of `step` mm, one raised a level from 0 to 3 (W3-S5-01).
export const TOYS = {
  tower: { x: 458, y: 487, scale: [1000, 1000, 1000], sections: 3, step: 16 },
  vapors: { x: VAP.x, y: VAP.y, back: 15, scale: [1250, 1250, 1250] },   // W3-P-N02 (OQ-WF7-W2-02): 15 mm behind its scoop's middle (8 before), in the V of its lane, clear of the guides and the hole
  spinner: { x: 36, y: 700, scale: [1000, 1000, 1000], swing: 14, axle: 28 },   // its pivot over a 27 mm ball (W3-S1-02: it was 18, under a ball's top)
};
/** Where the Vapors stands for a table centre `cx` and its scoop `vap`: TOYS.vapors.back mm behind the scoop's middle, its front (fx, fy) looking at
 *  the right flipper, as view3d.js places it (W3-S1-03: the flat table marks it there too). */
export function vaporsAt(cx, vap) {
  const fx = 2 * cx - 177.5 - vap.x, fy = 110 - vap.y, L = Math.hypot(fx, fy);
  return { x: vap.x - (fx / L) * TOYS.vapors.back, y: vap.y - (fy / L) * TOYS.vapors.back, fx: fx / L, fy: fy / L };
}

// W2-S3-02: an inner metal guide is a 2.2 mm blade, and a ball stops at the wall's own capsule, 8 mm wide. Each blade stands on a bevelled flange:
// `w` wide at most and never out of the capsule, upright to `lip`, then sloping up to the blade at `top`; its ends reach as far as the capsule
// lets them, so two guides that meet at a corner meet here too. [half width, height] up one side.
export const FLANGE = { w: 5.5, lip: 1.5, top: 4.5, blade: 2.2, inset: 0.25 };
export function flanges(T) {
  return T.segs.filter((s) => s.kind === K.WALL && s.mask & LAYER.FIELD && s.group !== 'rail' && s.vis !== 'none').map((s) => {
    const half = Math.min(FLANGE.w / 2, s.r - FLANGE.inset), end = Math.sqrt(s.r * s.r - half * half) - 0.05, L = Math.hypot(s.bx - s.ax, s.by - s.ay), ux = (s.bx - s.ax) / L, uy = (s.by - s.ay) / L;
    return { seg: s, half, a: [s.ax - ux * end, s.ay - uy * end], b: [s.bx + ux * end, s.by + uy * end], side: [[half, 0], [half, FLANGE.lip], [FLANGE.blade / 2, FLANGE.top]] };
  });
}

/** How far each section of the tower's mast, and then the deck and beacon over them, stand below their full height (mm), with the tower at a level (0 to 3, and between): a section rises out of the one below it, the lowest first. */
export function towerDrops(level) { const { sections, step } = TOYS.tower, out = []; let d = 0; for (let k = 0; k < sections; k++) { d += step * (1 - Math.max(0, Math.min(1, level - k))); out.push(d); } return out; }

/** A path's points with no more than `step` mm between them. */
export function densify(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) { const t = k / n; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// W2-S5-09: the wire's two rails are tied every ~45 mm, except beside the Mountain Tower, where its brackets leave the crown room as well.
export const TOWER_WINDOW = [452, 584];
export function wireTies(T) {
  const wire = pathOf(T, LAYER.WIRE), pts = wire ? densify(wire.pts, 45) : [], rods = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i + 1], L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L, ny = (x1 - x0) / L, [x, y, z] = pts[i];
    if (x > LANE_WALL && y > TOWER_WINDOW[0] && y < TOWER_WINDOW[1]) continue;
    rods.push({ a: [x - nx * 20, y - ny * 20, z + 2], b: [x + nx * 20, y + ny * 20, z + 2], r: 1.1 });
  }
  return rods;
}

// The two posts at the mouth of the ramp and at the mouth of the Arlington's lane: a gold shaft up out of the rubber, a collar over it, and on top a
// gold ball (the ramp) or a warm lamp (the lock). They stand on the table's own posts, by name, so they go where those go.
export const ENTRY = { ramp: ['rampPostL', 'rampPostR'], lock: ['lockPostL', 'lockPostR'], shaft: 2.4, top: 23, collar: [16.5, 19], inset: 0.4, ball: 3.8 };
export function entryPosts(T) {
  return [...ENTRY.ramp, ...ENTRY.lock].map((name) => {
    const c = T.circles.find((q) => q.name === name), r = Math.min(5, c.r - ENTRY.inset);
    return { name, lamp: ENTRY.lock.includes(name), rods: [{ a: [c.x, c.y, 0], b: [c.x, c.y, ENTRY.top], r: ENTRY.shaft }, { a: [c.x, c.y, ENTRY.collar[0]], b: [c.x, c.y, ENTRY.collar[1]], r }], ball: [c.x, c.y, ENTRY.top + 1.5] };
  });
}
// The ramp's mouth as the table has it: the middle of the line across it, the way in, how wide it is there and how steep. Its smoked-amber lip lies
// across it just past the flap, `from` to `to` mm in, and runs up the top edges of both its walls as far as they narrow.
export const LIP = { from: 4, to: 21, t: 1.3, lift: 1.1 };
export function rampMouth(T) {
  const wall = (n) => T.spec.walls.find((w) => w.name === n).pts, ramp = pathOf(T, LAYER.RAMP).pts, span = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]), mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const [L0, L1] = wall('rampBlockL'), [R0, R1] = wall('rampMouthR'), a = mid(L0, R0), b = mid(L1, R1), len = span(a, b), width = span(L0, R0), endWidth = span(L1, R1);
  return { at: a, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len], width, endWidth, taperLen: len, slope: Math.atan2(ramp[1][2] - ramp[0][2], span(ramp[0], ramp[1])), lipWidth: width + ((endWidth - width) * LIP.to) / len - 8 };
}
// W2-S3-05: the ramp floor's half width at s mm up its centre line: linear from the mouth's (26 mm) to its narrow end's (19 mm) over the
// mouth's length (70 mm), then held, so its edges follow rampBlockL / rampMouthR instead of stepping 26 -> 20 mm.
export function rampFloorHW(s, mo) {
  const u = Math.max(0, Math.min(1, s / mo.taperLen));
  return (mo.width + (mo.endWidth - mo.width) * u) / 2;
}
/** Densified ramp floor quads [{ s0, s1, hw0, hw1, L0, R0, L1, R1, z0, z1 }] in table mm, linearly tapered over the entry mouth. */
export function rampFloorStrip(T) {
  const ramp = pathOf(T, LAYER.RAMP);
  if (!ramp) return [];
  const mo = rampMouth(T), pts = densify(ramp.pts, 10), out = [];
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1];
    const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
    const s0 = s, s1 = s + L, hw0 = rampFloorHW(s0, mo), hw1 = rampFloorHW(s1, mo);
    out.push({
      s0, s1, hw0, hw1, z0, z1,
      L0: [x0 + nx * hw0, y0 + ny * hw0], R0: [x0 - nx * hw0, y0 - ny * hw0],
      L1: [x1 + nx * hw1, y1 + ny * hw1], R1: [x1 - nx * hw1, y1 - ny * hw1],
    });
    s = s1;
  }
  return out;
}
// W2-S3-05: split enamelled apron wings framing a recessed dark drain trough (x 196..290) so draining balls drop below the 4 mm lip before drainY=30.
// The drop is whole `lead` mm before drainY, so at least one drawn frame shows the ball sunk even at 600 mm/s (10 mm a 60 Hz frame).
export const APRON = {
  x0: 13.5, x1: 475.5, y0: -1, y1: 63, h: 4,
  trough: { x0: 196, x1: 290, y0: 23, y1: 63, floorZ: 0.35, drop: 23.5, exp: 1.6, lead: 10 },
};
/** The four boxes of the split apron mesh (table mm): left wing, right wing, front Deco sill, and recessed dark drain trough floor. */
export function apronParts() {
  const A = APRON, G = A.trough;
  return [
    { kind: 'wingL', x0: A.x0, x1: G.x0, y0: A.y0, y1: A.y1, z0: 0, z1: A.h },
    { kind: 'wingR', x0: G.x1, x1: A.x1, y0: A.y0, y1: A.y1, z0: 0, z1: A.h },
    { kind: 'sill', x0: G.x0, x1: G.x1, y0: A.y0, y1: G.y0, z0: 0, z1: A.h },
    { kind: 'trough', x0: G.x0, x1: G.x1, y0: G.y0, y1: G.y1, z0: 0, z1: G.floorZ },
  ];
}
/** Visual Z drop (mm) for a field ball under the apron (x within APRON, y < APRON.y1): 0 at the lip, the whole drop (ball top below the 4 mm lip) from drainY + lead on. */
export function drainDropZ(x, y, drainY = 30) {
  const A = APRON, G = A.trough;
  if (x < A.x0 || x > A.x1 || y >= A.y1) return 0;
  const u = Math.max(0, Math.min(1, (A.y1 - y) / Math.max(1, A.y1 - drainY - G.lead)));
  return G.drop * Math.pow(u, G.exp);
}
// How bright the lock's two lamps are: standing by, and while a lock is lit. Steady: they do not blink with the arrow.
export const LOCK_LAMP = { standby: 0.62, lit: 1.2, halo: 0.5, size: 44 };

// W3-S4-09: the plunger's housing. A brass strike plate stands across the shooter lane at the cabinet's front (y 0 to `t`), the rod runs from it
// to the back of the tip, and a coil spring round the rod is squeezed between the two as the plunger is pulled. Nothing of it is drawn in front of
// y 0: the rod was a fixed 40 mm behind the tip, so at a full pull it reached y -8, through the front of the cabinet.
// W3-S1-05: the housing's brass collar, a turned bushing on the plate's back that the rod runs through: `len` mm from the plate, `r0` round at the
// plate and `r1` at its far end, wider than the spring (whose first turn it hides, as a real housing does) and well inside the lane and the tip's reach.
export const PLUNGER = { tip: 8, rod: 5, z: 14, plate: { y: 0, t: 3, w: 30, h: 26 }, spring: { r: 6.6, wire: 0.75, turns: 9 }, collar: { len: 5, r0: 9.2, r1: 7.9 } };
/** Where the plunger's rod and spring run (table y, from the plate to the back of the tip) for a pull (mm), and how far the spring is squeezed (1 at rest). */
export function plungerSpan(pl, pull = pl.pull) {
  const from = PLUNGER.plate.y + PLUNGER.plate.t, to = pl.y - pull - PLUNGER.tip, rest = pl.y - PLUNGER.tip - from;
  return { from, to, len: to - from, squeeze: (to - from) / rest };
}
/** W3-P-N03: shared presentation-only automatic pull pose tied strictly to the seated fed ball ID (0 mm tip-ball gap; null when reduced, displaced, missing, or physics-driven). */
export function autoPullPose(pl, balls, cue, simT, reduced = false) {
  if (reduced || !pl || !cue || cue.ball == null || pl.holding || pl.pull > 0 || pl.vel > 0) return null;
  const b = balls && balls.find((q) => q.id === cue.ball);
  if (!b || b.held || b.layer !== LAYER.FIELD) return null;
  if (b.x < pl.x0 - 2 || b.x > pl.x1 + 2 || Math.abs(b.y - (pl.y + SEAT_BALL)) > 3) return null;
  if (Math.abs(b.vx || 0) >= 40 || (b.vy || 0) > 40 || (b.vy || 0) < -120) return null;
  const dur = cue.dur > 0 ? cue.dur : 0.18, age = simT - cue.startT;
  if (age > dur + 0.05) return null;
  const u = Math.max(0, Math.min(1, age / dur));
  const pull = Math.max(0, Math.min(pl.maxPull, (cue.strength || 0.82) * pl.maxPull * (1 - (1 - u) * (1 - u))));
  const tipTop = pl.y - pull;
  return { ball: b.id, pull, tipTop, ballY: tipTop + SEAT_BALL, u };
}

// W3-S4-09: the kickback's hardware in each outlane: a brass kicker plate set in the floor below the lane's switch (on the floor, so a ball rolls
// over it as over a rollover wire), and the flash of its solenoid when it gives a ball back: the kicker glows for `flashS` and a flasher fires there.
export const KICKER = { y: 262, len: 20, w: 12, h: 0.6, flashS: 0.3 };
export const kickerAt = (T) => chevronX(T).map((x, i) => ({ side: i ? 'R' : 'L', x, y: KICKER.y }));
// W2-S3-01: raised kickback star socket and layer z-heights anchored to KICKER.h, above brass and well below moving steel
export const KICK_SOCKET = {
  socketZ: +(KICKER.h + 0.06).toFixed(2),
  fillZ: +(KICKER.h + 0.12).toFixed(2),
  haloZ: +(KICKER.h + 0.16).toFixed(2),
  rimZ: +(KICKER.h + 0.2).toFixed(2),
  socketScale: 1.24,
  keyColor: '#0b0a12',
};

// W3-S3-01: Bathhouse Row stands on a stone curb, one along each bank under its four houses, `h` high, from just behind the targets' faces (`front`
// from the bank's line) to past the backs of the houses (`back`); each house stands on it, unstretched (toys.py draws them tall), its front `house`
// behind the line. Behind a bank a ball stops at the back rail, 12 mm off the line, and lower than `h` it comes no nearer than 17.7 mm.
export const ROW_CURB = { h: 2.5, front: 2.0, back: 17.4, house: 2.5 };

// W3-S3-02: the hero toys stand in pieces of their own places instead of on bare floor: the Mountain Tower on a mossy rock with the Peak Trail
// round its foot, the Arlington on a stone terrace at its Y, each Thermal Springs bumper in a low tufa terrace. Table mm, `h` high. A seat lies
// where no ball can touch it: a ball stops at a wall's capsule, and a seat `h` high may reach out of that capsule by no more than
// BALL - seatReach(h); or it lies where no ball on the playfield goes (the tower's rock, in the corner the ramp's mouth closes, x > 476 is the
// lane wall). The toys are not moved or stretched: the tower's legs and the hotel's own plinth go down into their seats.
export const SEAT_BALL = 13.5;
export const seatReach = (h) => Math.sqrt(SEAT_BALL ** 2 - (SEAT_BALL - Math.min(h, SEAT_BALL)) ** 2);   // how far from a ball's middle its side is, h up
export const TOWER_ROCK = {
  tiers: [
    { h: 2.6, pts: [[430, 471], [439, 463.5], [455, 462.5], [469, 462.6], [476, 466], [476, 486], [475.6, 506], [469, 514], [455, 517], [444, 514], [438, 504], [432, 488]] },
    { h: 5.0, pts: [[441, 473], [449, 468.8], [464, 468.8], [473.6, 472], [474.4, 489], [473, 503.5], [462, 507.5], [446, 507], [439.5, 496]] },
    { h: 7.5, pts: [[450, 481], [458, 477.5], [466, 481], [467.5, 489], [463, 496], [454, 496.5], [448.5, 490]] },   // the summit, inside the legs
  ],
  trail: { w: 1.6, h: 0.1, pts: [[433, 474], [440, 466.5], [452, 465.2], [466, 465.3], [474, 468.5]] },   // the Peak Trail, along the foot of the summit
  boulders: [[438.5, 497, 2.0], [473.5, 509, 1.8], [450, 513, 1.6]],   // x, y, radius
};
export const ARL_TERRACE = { h: 1.8, pts: [[210.5, 757], [274.5, 757], [274.5, 784], [264, 791.3], [242.5, 795.2], [221, 791.3], [210.5, 784]] };   // under the hotel's own 2.5 mm plinth
// round each bumper: an inner step to `step` mm out, `h` high, and an outer one to a lobed edge (`out`), lower; the bumper's base is 26 mm round
export const BUMPER_COLLAR = { inner: 25.8, step: 28.4, h: 2.2, out: [30.2, 31.2], lobes: 9, low: 1.2 };
/** A bumper collar's outer edge (mm from the bumper's middle), at an angle. */
export const collarEdge = (a, k = 0) => BUMPER_COLLAR.out[0] + (BUMPER_COLLAR.out[1] - BUMPER_COLLAR.out[0]) * (0.5 + 0.5 * Math.cos(BUMPER_COLLAR.lobes * a + k * 1.7));
// W3-S5-07 / W3-S1-08: shared Thermal Springs bumper cap identities, dark-enamel seat palette, compact-size threshold (CSS px), and cached vector emblem paths
export const CAP_EMBLEMS = ['springs', 'mountain', 'bathhouse'];
export const CAP_COMPACT_PX = 24;
export const CAP_STYLE = { seat: '#07050c', seatRim: '#d4af37', glyph: '#fff7e4', hitGlyph: '#ffffff', text: '#ffebb3' };
const CAP_SPRINGS_PLUMES = [-0.52, 0, 0.52].map((dx, j) => Array.from({ length: 11 }, (_, k) => {
  const u = k / 10;
  return [dx + Math.sin(u * Math.PI * 2 + j * 1.1) * 0.13, 0.54 - u * 1.12];
}));
const CAP_MOUNTAIN_RIDGE = [[-0.88, 0.54], [-0.34, -0.06], [-0.08, 0.16], [0.32, -0.26], [0.88, 0.54]];
/** Draw one Thermal Springs bumper cap motif (`springs`, `mountain`, `bathhouse`) with dark-enamel separation at (cx, cy) scaled by radius r; zero canvas allocations. */
export function drawCapEmblem(g, kind, cx, cy, r, opts = {}) {
  const compact = !!opts.compact, fg = opts.hit ? CAP_STYLE.hitGlyph : CAP_STYLE.glyph, bg = CAP_STYLE.seat;
  const lwDark = Math.max(2.6, r * (compact ? 0.44 : 0.34));
  const lwFg = Math.max(1.2, r * (compact ? 0.18 : 0.14));
  g.save();
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'springs') {
    const strokePlumes = (col, lw) => {
      g.strokeStyle = col; g.lineWidth = lw;
      for (const pts of CAP_SPRINGS_PLUMES) {
        g.beginPath();
        for (let k = 0; k < pts.length; k++) {
          const px = cx + pts[k][0] * r, py = cy + pts[k][1] * r;
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.stroke();
      }
    };
    strokePlumes(bg, lwDark + lwFg * 0.65);
    strokePlumes(fg, lwFg);
  } else if (kind === 'mountain') {
    const ridge = () => {
      g.beginPath();
      for (let k = 0; k < CAP_MOUNTAIN_RIDGE.length; k++) {
        const px = cx + CAP_MOUNTAIN_RIDGE[k][0] * r, py = cy + CAP_MOUNTAIN_RIDGE[k][1] * r;
        if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    };
    const tx = cx + 0.32 * r, ty0 = cy - 0.24 * r, ty1 = cy - 0.66 * r;
    const cw = r * (compact ? 0.38 : 0.34), ch = r * (compact ? 0.20 : 0.17);
    g.strokeStyle = bg; g.lineWidth = lwDark;
    ridge(); g.stroke();
    g.beginPath(); g.moveTo(tx, ty0); g.lineTo(tx, ty1); g.stroke();
    g.lineWidth = lwDark * 0.85; g.strokeRect(tx - cw / 2, ty1 - ch, cw, ch);
    g.fillStyle = fg; ridge(); g.fill();
    g.strokeStyle = fg; g.lineWidth = Math.max(1.2, r * (compact ? 0.14 : 0.11));
    g.beginPath(); g.moveTo(tx, ty0); g.lineTo(tx, ty1); g.stroke();
    g.fillRect(tx - cw / 2, ty1 - ch, cw, ch);
  } else {
    const bw = r * 1.54, bh = r * 0.48, bx = cx - bw / 2, by = cy + 0.06 * r, domeR = r * 0.46;
    const sw = r * 0.16, sh = r * 0.26, sy = by - domeR - sh * 0.65;
    const shell = () => {
      g.beginPath();
      g.moveTo(bx, by + bh); g.lineTo(bx, by); g.lineTo(cx - domeR, by);
      g.arc(cx, by, domeR, Math.PI, 0);
      g.lineTo(bx + bw, by); g.lineTo(bx + bw, by + bh); g.closePath();
    };
    g.strokeStyle = bg; g.lineWidth = lwDark;
    shell(); g.stroke();
    g.lineWidth = lwDark * 0.8; g.strokeRect(cx - sw / 2, sy, sw, sh);
    g.fillStyle = fg; shell(); g.fill();
    g.fillRect(cx - sw / 2, sy, sw, sh);
    if (!compact) {
      g.fillStyle = bg;
      const dr = r * 0.125, dy = by + bh * 0.56;
      for (const dx of [-0.44, 0, 0.44]) {
        const ax = cx + dx * r;
        g.beginPath(); g.arc(ax, dy, dr, Math.PI, 0); g.lineTo(ax + dr, by + bh); g.lineTo(ax - dr, by + bh); g.closePath(); g.fill();
      }
    }
  }
  g.restore();
}
// W3-S3-02, painted in the floor (flat: a ball rolls over all of it). The paving the Arlington's terrace stands in, pointed back where Central
// Avenue and Fountain Street meet at its Y; Reserve Street's stone kerbs and a brass jug fountain beside its switch (the Administration Building's
// jug fountains on the sidewalk, research/town-content.md 4.1); Central Avenue's brick kerbs and an iron grate over Hot Springs Creek, which runs
// in a tunnel under it (town-content.md 6).
export const ARL_PAVING = [[199, 752], [286, 752], [286, 786], [242.5, 806], [199, 786]];
export const RESERVE_KERB = 2.6;
export const RESERVE_FOUNTAIN = { x: 379.5, basin: [770, 3.6], post: [779, 2.2], jug: [759, 3.2] };   // its x; the basin's, the spout's post's and the jug's y and size
export const CENTRAL_AVE = { kerbs: [{ x0: 14, x1: 17.2, y0: 500, y1: 880 }, { x0: 54.8, x1: 58, y0: 566, y1: 874 }], brick: 6, grate: { x: 38, y: 678, w: 22, h: 10, bars: 7 } };
// W2-S3-13: the spring path. Pale tufa stepping stones painted in the floor of the alley between Central Avenue's wall (x 62) and the Superior
// end of the Row (x 117), from the alley's mouth up past THERMAL SPRINGS and its thermometer into the three spring bumpers; each stone a little
// larger and brighter than the last, so the eye is led up to the springs. Flat paint only: no switch, no score, nothing a ball touches (CD-WF2-06).
export const SPRING_PATH = { pts: [[104, 658], [122, 686], [136, 728], [142, 766], [146, 804], [150, 836]], n: 14, len: 7.2, wid: 4.6, grow: 0.34 };
/** The spring path's stones: middle (table mm), heading along the path (radians), length and width (mm), and f, 0 at the alley's mouth to 1 at the springs. */
export function springStones(p = SPRING_PATH) {
  const P = p.pts, seg = P.slice(1).map((q, i) => Math.hypot(q[0] - P[i][0], q[1] - P[i][1])), tot = seg.reduce((a, b) => a + b, 0);
  return Array.from({ length: p.n }, (_, j) => {
    const f = j / (p.n - 1), s = 1 + p.grow * (f - 0.5);
    let d = tot * f, i = 0;
    while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
    const q = Math.min(1, d / seg[i]), [ax, ay] = P[i], [bx, by] = P[i + 1];
    return { x: ax + (bx - ax) * q, y: ay + (by - ay) * q, a: Math.atan2(by - ay, bx - ax), len: p.len * s, wid: p.wid * s, f };
  });
}
/** The Peak Trail as a flat strip: its outline (table mm). */
export function trailOutline(t = TOWER_ROCK.trail) {
  const L = [], R = [], p = t.pts;
  p.forEach((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
    L.push([q[0] + nx * t.w / 2, q[1] + ny * t.w / 2]); R.push([q[0] - nx * t.w / 2, q[1] - ny * t.w / 2]);
  });
  return [...L, ...R.reverse()];
}
/** The two curbs: middle (table mm), length, depth and turn (radians, as the targets'), from the first bathhouse target of a bank to its last. */
export function rowCurbs(T) {
  const bh = T.segs.filter((s) => s.kind === K.TARGET && /^bh/.test(s.name || ''));
  return [bh.slice(0, 4), bh.slice(4)].filter((b) => b.length).map((b) => {
    const a = [b[0].ax, b[0].ay], e = [b[b.length - 1].bx, b[b.length - 1].by], L = Math.hypot(e[0] - a[0], e[1] - a[1]);
    let nx = -(e[1] - a[1]) / L, ny = (e[0] - a[0]) / L; if (ny < 0) { nx = -nx; ny = -ny; }   // back: up the table
    const off = (ROW_CURB.front + ROW_CURB.back) / 2;
    return { x: (a[0] + e[0]) / 2 + nx * off, y: (a[1] + e[1]) / 2 + ny * off, len: L, depth: ROW_CURB.back - ROW_CURB.front, angle: Math.atan2(e[1] - a[1], e[0] - a[0]), n: [nx, ny], a, b: e };
  });
}

/** W3-S2-04 / W3-S4-01: map each scoring/contact switch name (target face, sling, bumper, hole, trigger) to its exact table center { x, y } (mm). */
export function switchCenters(T) {
  const m = Object.create(null);
  for (const s of T.segs) {
    if (s.kind === K.TARGET && s.name) m[s.name] = { x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2 };
    else if (s.kind === K.SLING && s.sw >= 0 && T.swName[s.sw]) m[T.swName[s.sw]] = { x: (s.ax + s.bx) / 2, y: (s.ay + s.by) / 2 };
  }
  for (const c of T.circles) if (c.kind === K.BUMPER && c.name) m[c.name] = { x: c.x, y: c.y };
  for (const h of T.holes) if (h.name) m[h.name] = { x: h.x, y: h.y };
  for (const tr of T.triggers) if (tr.name) m[tr.name] = { x: (tr.ax + tr.bx) / 2, y: (tr.ay + tr.by) / 2 };
  return m;
}

const CLIMAX_SW = {
  boil: 'bumper2', lock: 'lock', superJackpot: 'vapors', valleyCollect: 'vapors',
  valleySuperCollect: 'vapors', wizard: 'vapors', extraBall: 'vapors',
  jackpot: 'rampMade', multiball: 'lock', complete: 'bhFordyce',
};
/** W4-S3-03: single shared contact-origin resolver (table mm) used by main.js, view3d.js, and view2d.js. */
export function visualOrigin(e, swAt, opts = null) {
  if (!e) return null;
  if (e.x != null && e.y != null) return e;
  if (e.sw && swAt[e.sw]) return swAt[e.sw];
  if (e.hole && swAt[e.hole]) return swAt[e.hole];
  if (e.k === 'kickback') {
    const k = opts && opts.kickers && opts.kickers.find((q) => q.side === e.side);
    return k || swAt[e.side === 'L' ? 'outL' : 'outR'] || (opts && opts.fallback) || null;
  }
  if (e.k === 'search') {
    const tmp = opts && opts.tmp;
    const x = e.at && e.at[0] ? e.at[0][0] : 242.5, y = e.at && e.at[0] ? e.at[0][1] : 360;
    if (tmp) { tmp.x = x; tmp.y = y; return tmp; }
    return { x, y };
  }
  if (e.k === 'climax' || e.k === 'burst') {
    if (e.name === 'skill') return swAt['lane' + 'SPA'[e.lane >= 0 && e.lane < 3 ? e.lane : 1]] || swAt.laneP || null;
    if (e.name === 'multiball' && e.kind === 'soak') return swAt.vapors || swAt.lock || null;
    if (e.name === 'combo' && e.x != null) {
      const tmp = opts && opts.tmp;
      if (tmp) { tmp.x = e.x; tmp.y = 680; return tmp; }
      return { x: e.x, y: 680 };
    }
    const def = CLIMAX_SW[e.name];
    if (def && swAt[def]) return swAt[def];
  }
  if (e.name && swAt[e.name]) return swAt[e.name];
  return (opts && opts.fallback) || null;
}

/** W4-S3-04: single shared accent priority, region mapping, duration, and admission arbitrator for 3D and 2D draws. */
export const ACCENT_RANK = { search: 1, flash: 1, kickback: 2, burst: 2, climax: 3 };
export function accentRegion(sw) {
  const s = sw || '';
  if (/^bumper/.test(s)) return 'springs';
  if (/^bh(Superior|Hale|Maurice|Fordyce)$/.test(s)) return 'rowL';
  if (/^bh(Quapaw|Ozark|Buckstaff|Lamar)$/.test(s)) return 'rowR';
  if (/^sling/.test(s)) return 'slings';
  if (/^lane/.test(s)) return 'lanes';
  if (/^(out|in)[LR]$/.test(s)) return 'apron';
  if (s === 'lock' || s === 'vapors') return s;
  if (s === 'rampMade' || s === 'rampEnter') return 'ramp';
  if (s === 'orbitTop' || s === 'reserve') return 'upper';
  return s || 'table';
}
export function accentDuration(e) {
  if (!e) return 0;
  const k = e.k, n = e.name || '';
  if (k === 'climax' || k === 'burst') return 0.26;
  if (k === 'kickback') return 0.30;
  if (k === 'search') return 0.16;
  if (k === 'flash') return n[0] === 'b' && n[1] === 'h' ? 0.25 : n[0] === 'b' ? 0.18 : 0.20;
  return 0;
}
/** Arbitrate live effects once before both 3D and 2D draws: highest rank wins slot 0 ('peak'), at most 2 distinct switch accents. */
export function arbitrateAccents(fx, t, reduced = false) {
  const cands = [], seenCause = Object.create(null);
  for (let i = fx.length - 1; i >= 0; i--) {
    const e = fx[i], rank = ACCENT_RANK[e.k] || 0;
    if (!rank || e.coalesced || e.heldLight) continue;
    if (reduced) {
      if (e.k === 'flash' && /^bumper/.test(e.name || '')) continue;
    } else if (e.still) {
      continue;
    }
    const dur = accentDuration(e), age = t - e.t;
    if (!dur || age < 0 || age >= dur) continue;
    if (e.cause) {
      const prev = seenCause[e.cause];
      if (prev) {
        if (rank > prev.rank) { prev.e = e; prev.rank = rank; prev.dur = dur; prev.age = age; prev.idx = i; }
        continue;
      }
      const item = { e, rank, dur, age, idx: i };
      seenCause[e.cause] = item;
      cands.push(item);
    } else {
      cands.push({ e, rank, dur, age, idx: i });
    }
  }
  cands.sort((a, b) => (b.rank - a.rank) || (b.e.t - a.e.t) || (b.idx - a.idx));
  const out = [], seenSw = Object.create(null);
  for (const c of cands) {
    const sw = c.e.sw || c.e.hole || c.e.name || '';
    if (sw && seenSw[sw]) continue;
    if (sw) seenSw[sw] = true;
    out.push({ e: c.e, rank: c.rank, dur: c.dur, age: c.age, sw, role: out.length === 0 ? 'peak' : 'accent' });
    if (out.length === 2) break;
  }
  return out;
}

