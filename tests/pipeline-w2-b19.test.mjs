// Pipeline wave 2, batch W2-B19: materials and lighting. W3-S2-03: each contact shadow is as dark as what stands on it, a flipper's shadow swings
// with its bat, and the Mountain Tower and the pop bumpers carry the ground's shade in their vertices like the other buildings. W3-S2-01: on Low
// no clearcoat is drawn, and a ball on the wire ramp throws its shadow on the floor, fainter the higher it rides. W3-S2-02: the bloom is tighter,
// a resting slingshot is calm, and the Thermal Springs bumpers and the pool's light warm from teal at 100 F through amber to white-gold at 143 F.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER } from '../src/js/sim/physics.js';
import { TOYS } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAG = process.env.B19_TAG || 'after';
const T = compileTable(spec);
const BUMPERS = T.circles.filter((c) => /^bumper/.test(c.name || ''));
const WIRE = T.ramps.find((r) => r.layer === LAYER.WIRE);

const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w2-b19', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
const shot = async (t, name) => t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png') });
// a close crop of the page round a point of the table (mm, height mm) at the play camera, `w` x `h` CSS px
async function crop(t, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([a, b, c]) => { const r = document.getElementById('gl').getBoundingClientRect(), p = window.__game.viewScreen(a, b, c); return [r.left + p[0], r.top + p[1]]; }, [x, y, z]);
  const vw = t.page.viewportSize();
  const x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
// a game in the page held still, its ball waiting in the shooter lane, the opening over
async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
}
// run the game and the picture together: `n` frames of `ms` each on the render clock, `ticks` of the game a frame
const play = (t, from, n, ms = 100, ticks = 12) => t.page.evaluate(([a, b, c, d]) => { const g = window.__game; for (let i = 1; i <= b; i++) { g.act('clock', a + i * c); g.step(d); } return a + b * c; }, [from, n, ms, ticks]);
const mid = (pts) => [(BUMPERS.reduce((s, b) => s + b.x, 0)) / pts.length, (BUMPERS.reduce((s, b) => s + b.y, 0)) / pts.length];

// Before and after pictures (ruling 15): the play camera on High and on Low, and close crops of what this batch changes
export const pictures = [
  {
    name: 'W2-B19 pictures: the table, the bumpers cold and boiling, the tower, the flippers up, the slings and a ball on the wire, on High and Low',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const mob = t.viewport === 'mobile', BU = mob ? [190, 150] : [300, 230], TW = mob ? [120, 150] : [180, 220], FL = mob ? [300, 150] : [460, 220], WI = mob ? [150, 200] : [220, 300];
      const [bx, by] = mid(BUMPERS);
      for (const tier of ['high', 'low']) {
        await t.game('act', 'tier', tier); await t.waitFrames(4);
        await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
        let at = await play(t, 900000, 4); await t.waitFrames(6);
        await shot(t, tier + '-serve');
        await crop(t, tier + '-bumpers-cold', [bx, by, 10], ...BU);
        await crop(t, tier + '-tower', [TOYS.tower.x, TOYS.tower.y, 40], ...TW);
        await crop(t, tier + '-slings', [242.5, 220, 10], ...FL);
        await t.game('setState', { features: { springTemp: 122 } }); at = await play(t, at, 3); await t.waitFrames(4);
        await crop(t, tier + '-bumpers-warm', [bx, by, 10], ...BU);
        await t.game('setState', { features: { springTemp: 143 } }); at = await play(t, at, 3); await t.waitFrames(4);
        await crop(t, tier + '-bumpers-hot', [bx, by, 10], ...BU);
        await t.game('act', 'flip', 'L', true); await t.game('act', 'flip', 'R', true); at = await play(t, at, 3, 50, 6); await t.waitFrames(4);
        await crop(t, tier + '-flippers-up', [242.5, 150, 0], ...FL);
        await t.game('act', 'flip', 'L', false); await t.game('act', 'flip', 'R', false);
        const [x, y] = WIRE.pts[1];
        await t.game('act', 'placeBall', x, y, 0, 0, LAYER.WIRE); at = await play(t, at, 1, 16, 1); await t.waitFrames(4);
        await crop(t, tier + '-wire-ball', [x, y, 30], ...WI);
      }
      await t.game('act', 'clock', null);
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
];

const near = (a, b, e = 0.05) => Math.abs(a - b) <= e;

/** A model's parts as committed: node, material, points [x, y, z] in mm with z up (node offsets added) and their colours (0..1, or null). */
function parts(name) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const num = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], [size, get, one] = { 5120: [1, 'readInt8', 127], 5121: [1, 'readUInt8', 255], 5122: [2, 'readInt16LE', 32767], 5123: [2, 'readUInt16LE', 65535], 5126: [4, 'readFloatLE', 1] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size) / (a.normalized ? one : 1)));
  };
  return j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => { const tr = q.translation || [0, 0, 0]; return { node: q.name, mat: j.materials[p.material].name, pts: num(p.attributes.POSITION).map(([x, y, z]) => [(x + tr[0]) * 1000, -(z + tr[2]) * 1000, (y + tr[1]) * 1000]), colors: p.attributes.COLOR_0 == null ? null : num(p.attributes.COLOR_0).map((c) => c[0]) }; }));
}
// the ground's shade toys.py bakes (add_ao): `floor` at and under the seat's top `ground`, white `h` above it, a smoothstep between (mm)
const shade = (z, ground, h = 3.2, floor = 0.5) => { const u = Math.max(0, Math.min(1, (z - ground) / h)); return floor + (1 - floor) * u * u * (3 - 2 * u); };
function aoCheck(t, name, node, ground, why) {
  const ps = parts(name), mine = ps.filter((p) => p.node === node), rest = ps.filter((p) => p.node !== node);
  t.expect(mine.length > 0 && mine.some((p) => p.colors), `${name}: ${node} carries the ground's shade in its vertices (${why})`);
  let worst = 0, low = 0;
  for (const p of mine) if (p.colors) p.pts.forEach(([, , z], i) => { if (!/glass|neon|sign/.test(p.mat)) { worst = Math.max(worst, Math.abs(p.colors[i] - shade(z, ground))); if (z <= ground) low++; } });
  t.expect(worst < 0.01, `${name}: every corner of ${node} as the shade from ${ground} mm says (worst ${worst.toFixed(4)})`);
  t.expect(low > 0, `${name}: and its foot, under the seat, is the darkest (${low} corners)`);
  t.equal(rest.filter((p) => p.colors).map((p) => p.node), [], `${name}: the parts the game moves carry none`);
}
const modelTests = [
  {
    name: 'W3-S2-03 the Mountain Tower carries the ground\'s shade from the top of its rock\'s first step (2.6 mm), as the other buildings carry theirs',
    node: true,
    async run(t) {
      aoCheck(t, 'tower', 'tower_base', 2.6, 'TOWER_ROCK\'s first step');
      const { TOWER_ROCK } = await import('../src/js/gfx/hardware.js');
      t.equal(TOWER_ROCK.tiers[0].h, 2.6, 'the step the shade starts at is the rock\'s first');
    },
  },
  {
    name: 'W3-S2-03 each pop bumper carries the ground\'s shade from the top of its tufa collar (2.2 mm): its base\'s rim and the foot of its body; the skirt none',
    node: true,
    async run(t) {
      aoCheck(t, 'bumper', 'bumper_static', 2.2, 'BUMPER_COLLAR.h');
      const { BUMPER_COLLAR } = await import('../src/js/gfx/hardware.js');
      t.equal(BUMPER_COLLAR.h, 2.2, 'the collar the shade starts at');
      const body = parts('bumper').find((p) => p.mat === 'bumper_body');
      t.expect(body.colors && Math.min(...body.colors) < 0.85, 'the body is darker at its foot: ' + (body.colors ? Math.min(...body.colors).toFixed(3) : 'no shade'));
    },
  },
];
const shadows = async (t) => (await t.state()).gfx.shadows;

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W3-S2-03 (contact shadows)
  {
    name: 'W3-S2-03 each contact shadow is as dark as what stands on it (0.75 under a bumper, 0.45 under a sling), and the program that draws them reads it',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const sh = await shadows(t), count = (v) => sh.dark.filter((d) => near(d, v, 1e-6)).length;
      t.equal(sh.opacity, 1, 'the material no longer sets one darkness for all (it was 0.85)');
      t.equal(count(0.75), BUMPERS.length, 'a spot of 0.75 under each pop bumper');
      t.equal(count(0.45), 2, 'and 0.45 under each sling plastic');
      t.expect(count(0.5) >= 5 && count(0.7) >= 8, `posts at 0.5 (${count(0.5)}), bathhouse targets at 0.7 (${count(0.7)})`);
      t.expect(Math.min(...sh.dark) >= 0.45 - 1e-6 && Math.max(...sh.dark) <= 0.75 + 1e-6, 'every spot between 0.45 and 0.75: ' + [Math.min(...sh.dark), Math.max(...sh.dark)]);
      t.equal(sh.shader, true, 'its shader multiplies each spot\'s alpha by its own darkness');
    },
  },
  {
    name: 'W3-S2-03 a flipper\'s contact shadow swings with its bat: at rest and held up its spot lies along the bat at the bat\'s own angle',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const want = (f, a) => [f.x + Math.cos(a) * f.len * 0.45 + 3, f.y + Math.sin(a) * f.len * 0.45 - 4];
      const check = async (what) => {
        const sh = await shadows(t), drawn = await t.game('drawnFlippers', 1);
        T.flippers.forEach((f, i) => {
          const s = sh.flippers[i], a = drawn[i], [x, y] = want(f, a), da = Math.atan2(Math.sin(s.angle - a), Math.cos(s.angle - a));
          t.expect(Math.abs(da) < 0.01, `${what} ${f.side}: the spot points along the bat (${s.angle.toFixed(3)} against ${a.toFixed(3)})`);
          t.expect(near(s.at[0], x, 0.3) && near(s.at[1], y, 0.3) && near(s.at[2], 0.25, 0.01), `${what} ${f.side}: its middle at ${s.at.slice(0, 2)} (${x.toFixed(2)}, ${y.toFixed(2)})`);
          t.equal(s.opacity, 0.5, `${what} ${f.side}: as dark as a post's`);
        });
        return drawn;
      };
      const rest = await check('at rest');
      T.flippers.forEach((f, i) => t.expect(near(rest[i], f.rest, 1e-3), f.side + ' rests'));
      await t.game('act', 'flip', 'L', true); await t.game('act', 'flip', 'R', true); await t.game('step', 12);
      const up = await check('held up');
      T.flippers.forEach((f, i) => t.expect(Math.abs(up[i] - f.rest) > 0.5, `${f.side} is up (${up[i].toFixed(2)} from ${f.rest.toFixed(2)})`));
      await t.game('act', 'flip', 'L', false); await t.game('act', 'flip', 'R', false); await t.game('step', 12);
      await check('down again');
    },
  },
  ...modelTests,
  // ------------------------------------------------------------------------------------------------------ W3-S2-01 (Low, the ball's shadow)
  {
    name: 'W3-S2-01 on Low nothing is drawn with a clearcoat, the scene\'s lacquer and plastics nor the toys\' (Arlington tiles, bumper caps, flippers); on High as built',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'tier', 'high'); await t.waitFrames(4);
      let m = (await t.state()).gfx.metal;
      t.expect(m.coats >= 10, 'the clearcoated materials are found, the toys\' among them: ' + m.coats);
      t.expect(m.coat >= 0.8, 'on High they keep their coat: ' + m.coat);
      await t.game('act', 'tier', 'low'); await t.waitFrames(4);
      m = (await t.state()).gfx.metal;
      t.equal(m.coat, 0, 'on Low none has one');
      t.expect(m.most <= 0.35, 'and the metals stay brushed (W2-P-N01): ' + m.most);
      await t.game('act', 'tier', 'medium'); await t.waitFrames(4);
      t.expect((await t.state()).gfx.metal.coat >= 0.8, 'on Medium as built again');
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  {
    name: 'W3-S2-01 a ball on the wire ramp throws its shadow on the floor, fainter the higher it rides; on the solid ramp a soft one on the ramp; on the floor as before',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const ball = async (x, y, layer) => {
        await t.game('act', 'placeBall', x, y, 0, 0, layer); await t.game('step', 1);
        const sh = (await t.state()).gfx.shadows.balls[0];
        return { sh, z: sh.z };
      };
      for (const [x, y] of WIRE.pts.slice(0, 3)) {
        const { sh, z } = await ball(x, y, LAYER.WIRE);
        t.expect(z > 20, `on the wire at (${x}, ${y}) the ball rides ${z && z.toFixed(1)} mm up`);
        t.expect(near(sh.y, 0.6, 0.01), `its shadow lies on the floor (${sh.y}), not in the air between the wires`);
        t.expect(near(sh.opacity, 0.55 * Math.max(0.18, 1 - z / 110), 0.01), `and is fainter with height: ${sh.opacity.toFixed(3)} at ${z.toFixed(1)} mm`);
      }
      const R = T.ramps.find((r) => r.layer === LAYER.RAMP), [rx, ry] = R.pts[2];
      const on = await ball(rx, ry, LAYER.RAMP);
      t.expect(on.z > 20 && near(on.sh.y, on.z + 0.6, 0.05), `on the ramp at ${on.z && on.z.toFixed(1)} mm its shadow lies on the ramp (${on.sh.y})`);
      t.expect(near(on.sh.opacity, 0.25, 0.001), 'soft there: ' + on.sh.opacity);
      const fl = await ball(250, 500, LAYER.FIELD);
      t.equal([fl.sh.y, fl.sh.opacity], [0.6, 0.55], 'on the floor as before');
    },
  },
  ...(process.env.B19_PICTURES ? pictures : []),
];
