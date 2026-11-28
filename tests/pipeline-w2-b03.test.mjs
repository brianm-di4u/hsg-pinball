// Pipeline wave 2, batch W2-B03: what stands on the table is where the ball meets it. W2-S3-02: the inner guides stand on flanges near the width a
// ball stops at, the Arlington's hidden wall is the hotel's own footprint, and no keyline is painted for a wall nobody sees.
// W2-S5-09: the Mountain Tower's crown is clear of the wire's ties, and the ramp's mouth and the Arlington's lane are framed in gold, amber and light.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R, K, createWorld, addBall, step as simStep } from '../src/js/sim/physics.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { paintPlayfield } from '../src/js/gfx/playfield.js';
import { flanges, FLANGE, wireTies, TOWER_WINDOW, entryPosts, ENTRY, rampMouth, LIP, LOCK_LAMP, wireBrackets, pathOf, pathZ, TOYS } from '../src/js/gfx/hardware.js';
import { cameraFor, seenOnFloor } from '../src/js/gfx/camera.js';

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
      for (const [name, x, y] of [['lockLaneL', 218, 760], ['lockLaneR', 267, 760], ['laneGuide', 376, 902], ['orbitWall', 62, 880]]) {   // its corners at one end (W1-S2-03: the lock lane's foot is flared, so its upright top end is the one)
        const sides = [await count([x - 2.8, y - 4, -0.1], [x - 2.7, y + 4, 1.6]), await count([x + 2.7, y - 4, -0.1], [x + 2.8, y + 4, 1.6])];
        t.expect(sides.every((n) => n > 0), name + ': its foot is 5.5 mm wide, both sides: ' + sides);
      }
      t.equal(await count([484, 150, -1], [511, 840, 26]), 0, 'nothing in the shooter lane');
      t.equal(await count([228, 706, -1], [257, 723, 26]), 0, 'nothing in the lock lane');
      await shot(t, 'w2-s3-02-play');
      for (const [name, cam] of [['lock', { x: 242, y: 735, dist: 260, pitch: 0.6, yaw: 0 }], ['spa', { x: 396, y: 960, dist: 340, pitch: 0.5, yaw: 0 }], ['vapors', { x: 150, y: 570, dist: 300, pitch: 0.6, yaw: 0.2 }], ['pond', { x: 242, y: 800, dist: 300, pitch: 0.2, yaw: 0 }]]) { await t.game('act', 'camera', cam); await t.waitFrames(3); await shot(t, 'w2-s3-02-close-' + name); }
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S5-09
  {
    name: 'W2-S5-09 no tie or bracket of the wire is seen within 12 mm of the Mountain Tower, at any level and in any canvas; elsewhere the rails are tied as before',
    node: true,
    async run(t) {
      const ties = wireTies(T), wire = pathOf(T, LAYER.WIRE), D = TOYS.tower, seenAt = seenOnFloor;
      const line = ({ a, b }, n = 24) => Array.from({ length: n + 1 }, (_, i) => a.map((v, k) => v + ((b[k] - v) * i) / n));
      t.expect(ties.length >= 8, ties.length + ' ties');
      for (const q of ties) { const [x, y, z] = q.a.map((v, k) => (v + q.b[k]) / 2); t.expect(Math.abs(pathZ(wire, x, y) + 2 - z) < 0.5 && Math.abs(Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - 40) < 0.01, 'a tie lies across the wire at ' + [x, y].map(Math.round)); }
      // the long run over the shooter lane: none beside the tower, and no other gap over 45 mm
      const ys = ties.filter((q) => q.a[0] + q.b[0] > 2 * 490).map((q) => (q.a[1] + q.b[1]) / 2).sort((a, b) => a - b);
      t.expect(ys.every((y) => y <= TOWER_WINDOW[0] || y >= TOWER_WINDOW[1]) && TOWER_WINDOW[0] < D.y && TOWER_WINDOW[1] > D.y + 60, 'at ' + ys);
      t.equal(ys.filter((y, i) => i && y - ys[i - 1] > 45).length, 1, 'gaps');
      // the tower at its tallest as a fat line from its foot to its top, seen from the play camera
      let tie = Infinity, any = Infinity, was = Infinity;
      for (const aspect of [0.48, 0.56, 0.62, 0.72]) {
        const cam = cameraFor(aspect, T.width, T.height), mast = line({ a: [D.x, D.y, 0], b: [D.x, D.y, 105] }, 40).map((p) => [seenAt(p, cam), p[2] > 80 ? 14.2 : 8]);
        const gap = (rods) => Math.min(...rods.flatMap((q) => line(q).map((p) => { const s = seenAt(p, cam); return Math.min(...mast.map(([m, r]) => Math.hypot(m[0] - s[0], m[1] - s[1]) - r - q.r)); })));
        tie = Math.min(tie, gap(ties)); any = Math.min(any, gap([...ties, ...wireBrackets(T).filter((q) => q.b[2] > 35)]));
        was = Math.min(was, gap([[478, 520, 52], [478, 480, 48]].map(([x, y, z]) => ({ a: [x, y, z], b: [x + 40, y, z], r: 1.1 }))));
      }
      t.expect(tie >= 12, 'the nearest tie is seen ' + tie.toFixed(1) + ' mm from it (the old ones: ' + was.toFixed(1) + ')');
      t.expect(any >= 12, 'the nearest tie or bracket ' + any.toFixed(1) + ' mm');
      t.expect(was < 8, 'the ties that were there would be found: ' + was.toFixed(1));
    },
  },
  {
    name: 'W2-S5-09 the gold posts stand on the table\'s own posts at the two mouths, inside them, and the amber lip lies across the ramp\'s mouth between its walls; move the mouth and they go with it',
    node: true,
    async run(t) {
      const check = (tab, at) => {
        const posts = entryPosts(tab);
        t.equal(posts.map((p) => p.name), ['rampPostL', 'rampPostR', 'lockPostL', 'lockPostR'], at + 'which posts');
        t.equal(posts.map((p) => p.lamp), [false, false, true, true], at + 'the lock\'s carry lamps');
        for (const p of posts) {
          const c = tab.circles.find((q) => q.name === p.name);
          for (const q of p.rods) t.expect(q.a[0] === c.x && q.a[1] === c.y && q.b[0] === c.x && q.b[1] === c.y && q.r <= c.r, at + p.name + ' stands in its own post');
          t.expect(p.ball[0] === c.x && p.ball[1] === c.y && ENTRY.ball <= c.r && p.ball[2] + ENTRY.ball > 2 * BALL_R, at + p.name + ' has a ball on top, over a pinball\'s height');
          t.expect(p.rods[0].b[2] >= 20 && p.rods[1].a[2] > 9.5, at + p.name + ': its collar is over the rubber');
        }
        const m = rampMouth(tab), L0 = tab.circles.find((q) => q.name === 'rampPostL'), R0 = tab.circles.find((q) => q.name === 'rampPostR');
        t.expect(Math.abs(Math.hypot(R0.x - L0.x, R0.y - L0.y) - m.width) < 0.01 && Math.hypot((L0.x + R0.x) / 2 - m.at[0], (L0.y + R0.y) / 2 - m.at[1]) < 0.01, at + 'the mouth lies between its posts: ' + m.width.toFixed(1));
        // the lip's corners: between the walls, at least a blade off each one's line, and just over the ramp's floor
        const px = m.dir[1], py = -m.dir[0], ramp = pathOf(tab, LAYER.RAMP), mouthWalls = ['rampBlockL', 'rampMouthR'].map((n) => tab.segs.find((s) => s.name === n));
        for (const s of [LIP.from, LIP.to]) for (const side of [-1, 1]) {
          const p = [m.at[0] + m.dir[0] * s + (px * side * m.lipWidth) / 2, m.at[1] + m.dir[1] * s + (py * side * m.lipWidth) / 2], d = Math.min(...mouthWalls.map((w) => toSeg(w, ...p)));
          const within = mouthWalls.every((w) => { const u = [w.bx - w.ax, w.by - w.ay], cr = (q) => Math.sign(u[0] * (q[1] - w.ay) - u[1] * (q[0] - w.ax)); return cr(p) === cr([m.at[0] + m.dir[0] * s, m.at[1] + m.dir[1] * s]); });
          t.expect(within && d > 1.5 && d < 8, at + 'a corner of the lip is ' + d.toFixed(1) + ' mm from a wall\'s line');
        }
        const z = (s) => s * Math.tan(m.slope) + LIP.lift;
        for (const s of [LIP.from, LIP.to]) { const over = z(s) - pathZ(ramp, m.at[0] + m.dir[0] * s, m.at[1] + m.dir[1] * s); t.expect(over > 0.5 && over < 2, at + 'it lies ' + over.toFixed(2) + ' mm over the ramp, under the ball\'s curve'); }
        return m;
      };
      const now = check(T, '');
      // W1-S2-03 is to flare both mouths: the same table with the ramp 58 mm wide there and the lock's posts 4 mm out
      const wide = { ...spec, walls: spec.walls.map((w) => (w.name === 'rampBlockL' ? { ...w, pts: [[w.pts[0][0] - 2.68, w.pts[0][1] + 1.35], ...w.pts.slice(1)] } : w.name === 'rampMouthR' ? { ...w, pts: [[w.pts[0][0] + 2.68, w.pts[0][1] - 1.35], w.pts[1]] } : w)), circles: spec.circles.map((c) => ({ rampPostL: { ...c, x: c.x - 2.68, y: c.y + 1.35 }, rampPostR: { ...c, x: c.x + 2.68, y: c.y - 1.35 }, lockPostL: { ...c, x: c.x - 4 }, lockPostR: { ...c, x: c.x + 4 } })[c.name] || c) };
      const flared = check(compileTable(wide), 'flared: ');
      t.expect(flared.width - now.width > 5.5 && flared.lipWidth > now.lipWidth + 3, 'and the lip is wider with it: ' + [now.lipWidth, flared.lipWidth].map((v) => v.toFixed(1)));
    },
  },
  {
    name: 'W2-S5-09 the layout check holds the posts off every label and insert and the ties off the tower, and finds one that is not',
    node: true,
    async run(t) {
      const run = (dir) => { try { return { ok: true, out: execFileSync(process.execPath, ['tools/check-layout.mjs'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: (e.stdout || '') + (e.stderr || '') }; } };
      const now = run(GAME); t.expect(now.ok, now.out);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2-b03-layout-'));
      try {
        fs.cpSync(path.join(GAME, 'src', 'js'), path.join(dir, 'src', 'js'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'tools')); fs.copyFileSync(path.join(GAME, 'tools', 'check-layout.mjs'), path.join(dir, 'tools', 'check-layout.mjs'));
        fs.mkdirSync(path.join(dir, 'art-src', 'models'), { recursive: true }); for (const m of ['spinner', 'tower', 'vapors']) fs.copyFileSync(path.join(GAME, 'art-src', 'models', m + '.glb'), path.join(dir, 'art-src', 'models', m + '.glb'));
        fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
        for (const [file, from, to, says] of [
          ['src/js/gfx/hardware.js', 'TOWER_WINDOW = [452, 584]', 'TOWER_WINDOW = [0, 0]', /a tie of the wire crowds the tower/],
          ['src/js/sim/labels.js', "['THE ARLINGTON', CX, 678", "['THE ARLINGTON', CX - 14, 705", /THE ARLINGTON.* ↔ the posts at the mouths/],
        ]) {
          const p = path.join(dir, file), was = fs.readFileSync(p, 'utf8');
          t.expect(was.includes(from), file + ' holds ' + from);
          fs.writeFileSync(p, was.replace(from, to)); const r = run(dir); fs.writeFileSync(p, was);
          t.expect(!r.ok && says.test(r.out), to + ' is found: ' + r.out.slice(0, 200));
        }
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
  {
    name: 'W2-S5-09 in the game: the wire is darker and cooler than the gold and amber at the ramp\'s mouth; the lock\'s lamps stand warm, brighten while a lock is lit, do not blink, and go back; in both motions',
    async run(t) {
      await still(t);
      const hw = () => t.game('hardwareInfo'), c = (await hw()).colors;
      t.expect(c.wire.h > 0.55 && c.wire.h < 0.65 && c.wire.l < 0.45, 'the wire: ' + JSON.stringify(c.wire));
      for (const n of ['gold', 'amber']) t.expect(c[n].h > 0.03 && c[n].h < 0.15 && c[n].s > 0.4, n + ': ' + JSON.stringify(c[n]));
      const count = (lo, hi) => t.game('solidPoints', lo, hi);
      // the ramp's posts by name (W6-S3-02 moved the mouth; these boxes were written round the old posts at (368.8, 481.7) and (415.2, 458.3)), boxes as big as before
      const rp = ['rampPostL', 'rampPostR'].map((n) => T.circles.find((q) => q.name === n));
      t.expect((await Promise.all(rp.map((c) => count([c.x - 6, c.y - 6, 24], [c.x + 6.5, c.y + 6.5, 30])))).every((n) => n > 20), 'a gold ball on each post at the ramp\'s mouth, at ' + rp.map((c) => c.x.toFixed(1) + ',' + c.y.toFixed(1)).join(' and '));
      for (const n of ['lockPostL', 'lockPostR']) { const c = T.circles.find((q) => q.name === n); t.expect(await count([c.x - 5, c.y - 5, 16], [c.x + 5, c.y + 5, 24]) > 20, 'a post at the mouth of the lock, x ' + c.x); }   // W1-S2-03 moved them out to the flare (they were at x 218 and 267, y 700)
      for (const y of [480, 520, 560]) t.equal(await count([477, y - 3, 44], [479, y + 3, 60]), 0, 'no tie at ' + y);   // a tie's points are at its ends
      for (const y of [640, 720]) t.expect(await count([516.5, y - 2, 60], [519, y + 2, 70]) > 4, 'one at ' + y);
      const settle = async (lit) => { await t.game('setState', { features: { lockLit: lit } }); await t.page.waitForFunction((want) => { window.__game.step(1); return Math.abs(window.__game.hardwareInfo().lockLamps[0] - want) < 0.003; }, lit ? LOCK_LAMP.lit : LOCK_LAMP.standby, { timeout: 15000 }); };
      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { motion });
        await settle(false);
        const off = (await hw()).lockLamps;
        t.expect(off[0] > 0.5 && off[0] < 0.75 && off[1] > 0.2, motion + ': standing by ' + off);
        await settle(true);
        const on = await t.page.evaluate(() => { const g = window.__game, out = []; for (let i = 0; i < 150; i++) { g.step(1); out.push(g.hardwareInfo().lockLamps); } return out; });
        const lamp = on.map((v) => v[0]);
        t.expect(Math.min(...lamp) > 1.1 && Math.max(...lamp) - Math.min(...lamp) < 0.01, motion + ': lit and steady: ' + Math.min(...lamp) + ' to ' + Math.max(...lamp));
        t.expect(Math.max(...on.map((v) => v[1])) > off[1] * 1.7, motion + ': and its light on the floor');
        if (motion === 'full') await shot(t, 'w2-s5-09-lit');
      }
      await t.game('applySettings', { motion: 'full' }); await settle(false);
      await shot(t, 'w2-s5-09-play');
      for (const [name, cam] of [['mouth', { x: 400, y: 490, dist: 330, pitch: 0.6, yaw: -0.2 }], ['lock', { x: 242, y: 715, dist: 260, pitch: 0.6, yaw: 0 }], ['tower', { x: 460, y: 500, z: 40, dist: 420, pitch: 0.32, yaw: 0 }]]) { await t.game('act', 'camera', cam); await t.waitFrames(3); await shot(t, 'w2-s5-09-close-' + name); }
    },
  },
];
