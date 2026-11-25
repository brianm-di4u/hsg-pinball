// Pipeline wave 2, batch W2-B03: what stands on the table is where the ball meets it. W2-S3-02: the inner guides stand on flanges near the width a
// ball stops at, the Arlington's hidden wall is the hotel's own footprint, and no keyline is painted for a wall nobody sees.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R, K, createWorld, addBall, step as simStep } from '../src/js/sim/physics.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { paintPlayfield } from '../src/js/gfx/playfield.js';
import { flanges, FLANGE } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec), L = buildLamps();
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b03', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const still = async (t, seed = 5, o = {}) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true }); await t.game('newGame', { seed, ...o }); await t.game('pause'); await t.game('step', 241); };
const toSeg = (s, x, y) => { const ux = s.bx - s.ax, uy = s.by - s.ay, q = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / (ux * ux + uy * uy))); return Math.hypot(x - s.ax - ux * q, y - s.ay - uy * q); };
const inner = T.segs.filter((s) => s.kind === K.WALL && s.mask & LAYER.FIELD && s.group !== 'rail' && s.vis !== 'none');

/** The corner points of a model in art-src/models, [x, y, z] in its own millimetres (z up, y away from its front). */
function modelPoints(name) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), out = [];
  for (const nd of j.nodes) if (nd.mesh != null) for (const p of j.meshes[nd.mesh].primitives) {
    const a = j.accessors[p.attributes.POSITION], v = j.bufferViews[a.bufferView], t = nd.translation || [0, 0, 0];
    for (let i = 0; i < a.count; i++) { const q = (v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 12); out.push([(bin.readFloatLE(q) + t[0]) * 1000, -(bin.readFloatLE(q + 8) + t[2]) * 1000, (bin.readFloatLE(q + 4) + t[1]) * 1000]); }
  }
  return out;
}

// a stand-in for the page's canvas in a node test: it keeps every call, with the colours in force
function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    const get = (o, k) => (k in o ? o[k] : /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k === 'measureText' ? (q) => ({ width: q.length * 5 }) : (...a) => { calls.push({ k, a, stroke: st.strokeStyle }); });
    return new Proxy(st, { get, set: (o, k, v) => { o[k] = v; return true; } });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, done() { delete globalThis.document; } };
}

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-S3-02
  {
    name: 'W2-S3-02 every inner guide stands on a bevelled flange 4.5 to 5.5 mm wide, under its blade, inside the wall the ball meets and within 1.3 mm of it, its whole length',
    node: true,
    async run(t) {
      const fl = flanges(T);
      t.expect(fl.length === inner.length && fl.every((f, i) => f.seg === inner[i]), 'one for each inner guide, and for nothing else');
      for (const n of ['laneGuide', 'lockLaneL', 'lockLaneR', 'vaporsLane', 'inlaneGuideL', 'inlaneGuideR', 'orbitWall', 'laneWall', 'bankBack', 'rampBlockL', 'rampMouthR']) t.expect(fl.some((f) => f.seg.name === n), n + ' has one');
      for (const { seg, half, a, b, side } of fl) {
        t.expect(2 * half >= 4.5 && 2 * half <= 5.5, `${seg.name}: ${2 * half} mm wide`);
        t.expect(seg.r - half <= 1.3, `${seg.name}: a ball stops ${(seg.r - half).toFixed(2)} mm from it (2.9 mm from the blade alone)`);
        t.expect(side[0][0] === half && side[0][1] === 0 && side.every(([x, z], i) => !i || (x <= side[i - 1][0] && z > side[i - 1][1])), seg.name + ': it only narrows, upward from the floor');
        t.expect(side[2][0] < half && side[2][0] >= 1.1 && side[2][1] < 12, seg.name + ': bevelled in to the blade, below its top');
        // the part as built: every corner of it inside the wall's capsule, and past both ends of the blade
        const u = [seg.bx - seg.ax, seg.by - seg.ay], len = Math.hypot(...u), n = [-u[1] / len, u[0] / len];
        for (const p of [a, b]) for (const s of [1, -1]) { const q = [p[0] + n[0] * half * s, p[1] + n[1] * half * s]; t.expect(toSeg(seg, ...q) <= seg.r, `${seg.name}: an end corner at ${q.map(Math.round)} is ${(toSeg(seg, ...q) - seg.r).toFixed(2)} mm out of the wall`); }
        t.expect(Math.hypot(b[0] - a[0], b[1] - a[1]) > len + 1.5, seg.name + ': it reaches past the ends');
      }
      t.equal([FLANGE.w, FLANGE.blade], [5.5, 2.2], 'the sizes');
    },
  },
  {
    name: 'W2-S3-02 the Arlington\'s hidden wall is the hotel\'s own footprint: its back within 1 mm, its sides within 3, 3.5 mm at most past it in the middle, closed to the lock lane',
    node: true,
    async run(t) {
      const block = T.segs.filter((s) => s.name === 'arlingtonBlock'), r = block[0].r;
      const wall = modelPoints('arlington').map(([x, y, z]) => [CX + x * 1.05, 766 + y * 1.15, z * 2.1]).filter((p) => p[2] < 2 * BALL_R);   // MODE_ART.arlSize
      const house = { x0: Math.min(...wall.map((p) => p[0])), x1: Math.max(...wall.map((p) => p[0])), y1: Math.max(...wall.map((p) => p[1])) };
      const ends = block.flatMap((s) => [[s.ax, s.ay], [s.bx, s.by]]), top = Math.max(...ends.map((p) => p[1])) + r, mid = ends.find((p) => p[1] + r === top);
      const solid = [Math.min(...ends.map((p) => p[0])) - r, Math.max(...ends.map((p) => p[0])) + r], back = Math.max(...ends.filter((p) => Math.abs(p[0] - CX) > 20).map((p) => p[1])) + r;
      t.equal([...solid, back, top, mid[0]], [216, 269, 786, 790, CX], 'its sides, its back at the corners and in the middle (mm)');
      t.expect(solid[0] - house.x0 > 0 && solid[0] - house.x0 < 3 && house.x1 - solid[1] < 3, 'the hotel as drawn: ' + [house.x0, house.x1].map((v) => v.toFixed(1)));
      t.expect(Math.abs(house.y1 - back) < 1, 'it ends at y ' + house.y1.toFixed(1));
      t.expect(top - house.y1 <= 3.5 && top - back >= 3, 'past it in the middle: ' + (top - house.y1).toFixed(1) + ' mm (it was 13.3), and never flat');
      // no point of the hotel lower than a ball is tall is farther out of the wall than one of its corners
      const out = ([x, y]) => (x > 219 && x < 266 && y < 783 + 4 * (1 - Math.abs(x - CX) / 23.5) ? 0 : Math.max(0, Math.min(...block.map((s) => toSeg(s, x, y) - s.r))));
      const worst = Math.max(...wall.map(out));
      t.expect(worst <= 4, 'the hotel comes out of it by ' + worst.toFixed(2) + ' mm, at a back corner');
      for (const x of [219, 266]) t.expect(ends.some((p) => p[0] === x && T.segs.some((q) => q.name === 'lockBack' && toSeg(q, ...p) <= q.r + 0.2)), 'it starts at the back of the lock lane');
    },
  },
  {
    name: 'W2-S3-02 no ball rests on the Arlington\'s back: dropped all along it, still or drifting, each is off it in under 3.5 s',
    node: true,
    async run(t) {
      let worst = 0, at = null, n = 0;
      for (let x = 203.13; x < 283; x += 1.37) for (const vx of [0, 35, -35]) for (const vy of [0, -500]) {
        const w = createWorld(T), b = addBall(w, x, 812, vx, vy); let on = 0, rest = 0;
        for (let k = 0; k < 120 * 8 && b.y > 770 && b.y < 850; k++) { simStep(w); on++; rest = Math.max(rest, b.still); }
        n++; if (on / 120 > worst) { worst = on / 120; at = [x.toFixed(2), vx, vy]; }
        t.expect(rest < 2, `at ${x.toFixed(2)} (${vx}, ${vy}) a ball lay still for ${rest.toFixed(1)} s`);
      }
      t.expect(n > 300 && worst < 3.5, `the longest of ${n} was ${worst.toFixed(2)} s, at ${at}`);
    },
  },
  {
    name: 'W2-S3-02 the floor has a keyline along every wall a player can see, and none on the pond behind the Arlington',
    node: true,
    async run(t) {
      const f = fakeCanvas();
      try {
        paintPlayfield(T, L, {}, 2);
        const gold = f.calls.flatMap((q, i) => (q.stroke === 'rgba(212,175,55,0.55)' && q.k === 'moveTo' && f.calls[i + 1].k === 'lineTo' && f.calls[i + 2].k === 'stroke' ? [q, f.calls[i + 1]] : [])).map((q) => [q.a[0] / 2, T.height - q.a[1] / 2]);
        const keyed = T.segs.filter((s) => s.vis !== 'none' && s.mask === LAYER.FIELD && s.kind !== K.GATE && s.kind !== K.TARGET && Math.hypot(s.bx - s.ax, s.by - s.ay) >= 14);
        t.equal(T.segs.filter((s) => s.vis === 'none').length, 4, 'the hidden walls: the Arlington\'s four');
        t.equal(gold.length, keyed.length * 4, 'two keylines for each wall that is seen, no more and no fewer');
        t.equal(gold.filter(([x, y]) => x > 205 && x < 280 && y > 771 && y < 830).map((p) => p.map(Math.round)), [], 'on the pond');
      } finally { f.done(); }
    },
  },
  {
    name: 'W2-S3-02 in the game: the flanges are built at the foot of the guides and nothing of them stands in a lane; the pond behind the Arlington shows no line',
    async run(t) {
      await still(t);
      t.equal((await t.state()).view, '3d', 'the view');
      const count = (lo, hi) => t.game('solidPoints', lo, hi);
      for (const [name, x, y] of [['lockLaneL', 218, 700], ['lockLaneR', 267, 760], ['laneGuide', 376, 902], ['orbitWall', 62, 880]]) {   // its corners at one end
        const sides = [await count([x - 2.8, y - 4, -0.1], [x - 2.7, y + 4, 1.6]), await count([x + 2.7, y - 4, -0.1], [x + 2.8, y + 4, 1.6])];
        t.expect(sides.every((n) => n > 0), name + ': its foot is 5.5 mm wide, both sides: ' + sides);
      }
      t.equal(await count([484, 150, -1], [511, 840, 26]), 0, 'nothing in the shooter lane');
      t.equal(await count([228, 706, -1], [257, 723, 26]), 0, 'nothing in the lock lane');
      await shot(t, 'w2-s3-02-play');
      for (const [name, cam] of [['lock', { x: 242, y: 735, dist: 260, pitch: 0.6, yaw: 0 }], ['spa', { x: 396, y: 960, dist: 340, pitch: 0.5, yaw: 0 }], ['vapors', { x: 150, y: 570, dist: 300, pitch: 0.6, yaw: 0.2 }], ['pond', { x: 242, y: 800, dist: 300, pitch: 0.2, yaw: 0 }]]) { await t.game('act', 'camera', cam); await t.waitFrames(3); await shot(t, 'w2-s3-02-close-' + name); }
    },
  },
];
