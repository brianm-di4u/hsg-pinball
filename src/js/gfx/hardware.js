// The table's small hardware as plain numbers (table mm), so a test can hold each part against the physics table and the 3D view only builds
// what is listed here. A part is a rod {a: [x, y, z], b: [x, y, z], r}. The rule for every one of them (W2-S3-01): below the height of a ball
// it stands inside a wall's own capsule, so no ball on the playfield can ever roll through it.
import { LAYER } from '../sim/physics.js';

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
const BLADE = 12, RAIL = 35.5;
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
  bracket(452, 458, BLADE, [452, 416], z(452, 415) + 0.5);
  bracket(RAIL_X, 412, RAIL, [500, 412], z(500, 412) + 0.5);
  rods.push({ a: [LANE_WALL, 412.5, BLADE], b: [LANE_WALL, 412.5, 31], r: 1.4 }, { a: [465, 422.1, 31], b: [493, 402.9, 31], r: 1.3 });   // a T under the crossing
  return rods;
}
