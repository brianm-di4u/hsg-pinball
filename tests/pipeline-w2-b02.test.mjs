// Pipeline wave 2, batch W2-B02: the table's hardware is where it looks. W2-S3-01: the wire hangs from brackets on the walls, nothing stands in a
// lane. W2-S3-04: the table is drawn in its own shape beside the cabinet, a phone in landscape too, and a tip there stays off it.
// W2-S3-03: Reserve Street, the rollovers, the outlanes, the scoop, the saucer and the lane gate look like what they do.
// W2-P-N04: the ramp stands on posts, and nothing tall is seen over a label, an insert or the wire.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R, K } from '../src/js/sim/physics.js';
import { wireBrackets, pathZ, pathOf, LANE_WALL, RAIL_X } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b02', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const still = async (t, seed = 5, o = {}) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true }); await t.game('newGame', { seed, ...o }); await t.game('pause'); await t.game('step', 241); };

// ---- parts against the physics table
const pointsOf = ({ a, b }, n = 40) => Array.from({ length: n + 1 }, (_, i) => a.map((v, k) => v + ((b[k] - v) * i) / n));
const toSeg = (s, x, y) => { const ux = s.bx - s.ax, uy = s.by - s.ay, q = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / (ux * ux + uy * uy))); return Math.hypot(x - s.ax - ux * q, y - s.ay - uy * q); };
/** The worst place of a part against the balls on the playfield: how far (mm) it comes out of every wall there, or 0 if nothing that low does. */
function inLane(rods) {
  let worst = 0, at = null;
  for (const r of rods) for (const p of pointsOf(r)) {
    if (p[2] - r.r > 2 * BALL_R) continue;   // over the top of a ball
    const out = Math.min(...T.segs.filter((s) => s.mask & LAYER.FIELD && s.kind !== K.GATE).map((s) => toSeg(s, p[0], p[1]) + r.r - s.r));
    if (out > worst) { worst = out; at = p.map(Math.round); }
  }
  return { worst, at };
}
/** How deep (mm) any part reaches into a ball that follows the middle of a ramp or wire. */
function inPath(rods, path) {
  let worst = -Infinity;
  for (let i = 1; i < path.pts.length; i++) for (const c of pointsOf({ a: path.pts[i - 1], b: path.pts[i] }, 60)) for (const r of rods) for (const p of pointsOf(r, 20)) worst = Math.max(worst, BALL_R + r.r - Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2] - BALL_R));
  return worst;
}


export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-S3-01
  {
    name: 'W2-S3-01 the wire hangs from the lane wall, the ramp block and the cabinet rail: no bracket comes out of a wall lower than a ball is tall, or into a ball on the wire or the ramp',
    node: true,
    async run(t) {
      const rods = wireBrackets(T), wire = pathOf(T, LAYER.WIRE);
      const low = inLane(rods);
      t.expect(low.worst <= 0.001, 'out of a wall by ' + low.worst.toFixed(2) + ' mm at ' + low.at);
      for (const layer of [LAYER.WIRE, LAYER.RAMP]) { const d = inPath(rods, pathOf(T, layer)); t.expect(d <= 0.01, 'into a ball on layer ' + layer + ' by ' + d.toFixed(2) + ' mm'); }
      // every part hangs together with a wall: walk from the parts that start in one
      const touch = (p, q) => pointsOf(p, 60).some((u) => pointsOf(q, 60).some((v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) <= p.r + q.r + 0.6));
      const held = rods.filter((r) => T.segs.some((s) => s.mask & LAYER.FIELD && toSeg(s, r.a[0], r.a[1]) <= s.r) && r.a[2] < 40);
      for (let n = -1; n !== held.length;) { n = held.length; for (const r of rods) if (!held.includes(r) && held.some((h) => touch(h, r))) held.push(r); }
      t.equal(held.length, rods.length, 'parts that hang from a wall');
      // and the arms reach the wire's own rails, along its whole length
      const rails = T.segs.filter((s) => s.mask === LAYER.WIRE), ends = rods.filter((r) => rails.some((s) => toSeg(s, r.b[0], r.b[1]) < 5) && Math.abs(r.b[2] - pathZ(wire, r.b[0], r.b[1])) < 6);
      for (const [y0, y1] of [[380, 430], [430, 500], [500, 560], [560, 640], [640, 720], [720, 800]]) t.expect(ends.some((r) => r.b[1] >= y0 && r.b[1] < y1), 'one carries it between y ' + y0 + ' and ' + y1);
      t.expect([LANE_WALL, RAIL_X].every((x) => rods.some((r) => r.a[0] === x)), 'on the lane wall and the cabinet rail');
      // where the poles stood: in the middle of the shooter lane and over the inlane, they would have been caught
      for (const p of [[498, 600, 58], [458, 382, 24], [414, 352, 8]]) t.expect(inLane([{ a: [p[0], p[1], 0], b: [p[0], p[1], p[2]], r: 1.4 }]).worst > 1, 'a pole at ' + p.slice(0, 2) + ' is found');
    },
  },
  {
    name: 'W2-S3-01 in the game: nothing solid stands in the shooter lane or where the poles stood over the right inlane',
    async run(t) {
      await still(t);
      t.equal((await t.state()).view, '3d', 'the view');
      t.equal(await t.game('solidPoints', [485, 150, -1], [512, 840, 26]), 0, 'solid parts in the shooter lane');
      t.equal(await t.game('solidPoints', [450, 374, -1], [466, 390, 20]), 0, 'over the right outlane');
      t.equal(await t.game('solidPoints', [408, 346, -1], [420, 358, 7]), 0, 'at the mouth of the right inlane');
      t.expect(await t.game('solidPoints', [476, 150, 0], [482, 840, 70]) > 100, 'the lane wall and its brackets are there');
      await shot(t, 'w2-s3-01-serve');
      await t.game('act', 'camera', { x: 480, y: 480, z: 20, dist: 520, pitch: 0.7, yaw: -0.35 }); await t.waitFrames(3);
      await shot(t, 'w2-s3-01-close');
    },
  },
];
