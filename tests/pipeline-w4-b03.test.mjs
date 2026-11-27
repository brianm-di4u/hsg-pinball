// Pipeline wave 4, batch W4-B03: WF-2 visual hierarchy polish.
// W2-S1-11: tighten and darken the ball's centered contact shadow (BALL_R * 2.2, offset +1.5/+1.5, opacity 0.72).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, LAYER } from '../src/js/sim/physics.js';
import { BALL_SHADOW } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const RAMP = T.ramps.find((r) => r.layer === LAYER.RAMP);
const WIRE = T.ramps.find((r) => r.layer === LAYER.WIRE);
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b03', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed });
  await t.game('pause');
  await t.game('step', 241);
}

export const tests = [
  {
    name: 'W2-S1-11 BALL_SHADOW locks the tight dark centered contact collar constants (size 2.2x, offset +1.5/+1.5, field opacity 0.72)',
    node: true,
    async run(t) {
      t.equal(BALL_SHADOW.size, 2.2, 'shadow disc diameter is BALL_R * 2.2 (was 3.0)');
      t.equal(BALL_SHADOW.offset, [1.5, 1.5], 'contact shadow offset is +1.5/+1.5 mm (was +4/+3)');
      t.equal(BALL_SHADOW.field, 0.72, 'floor contact shadow opacity is 0.72 (was 0.55)');
      t.equal(BALL_SHADOW.ramp, 0.25, 'ramp soft shadow opacity preserved for W3-S2-01');
      t.equal(BALL_SHADOW.wire.at, 0.55, 'wire cast shadow base opacity preserved for W3-S2-01');
    },
  },
  {
    name: 'W2-S1-11 in 3D: the ball wears a tight BALL_R*2.2 dark contact collar (+1.5/+1.5, opacity 0.72) over bright water and ramp',
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const wantSize = +(BALL_R * 2.2).toFixed(2);
      const readShadow = async (x, y, layer = LAYER.FIELD) => {
        await t.game('act', 'placeBall', x, y, 0, 0, layer);
        await t.game('step', 2);
        await t.waitFrames(2);
        return (await t.state()).gfx.shadows.balls[0];
      };
      // Bright upper Display Spring pool (y > 750, beyond floorTo: 0.6)
      const pool = await readShadow(250, 930, LAYER.FIELD);
      t.expect(near(pool.size, wantSize, 0.05), `pool shadow diameter ${pool.size} mm (want ${wantSize})`);
      t.expect(near(pool.dx, 1.5, 0.05) && near(pool.dz, 1.5, 0.05), `pool centered offset (${pool.dx}, ${pool.dz}) mm`);
      t.expect(near(pool.y, 0.6, 0.01) && near(pool.opacity, 0.72, 0.001), `pool floor collar y=${pool.y}, opacity=${pool.opacity}`);
      await shot(t, 'w2-s1-11-pool');

      // Translucent acrylic ramp: tight centered contact collar right beneath the ball on the ramp
      const [rx, ry] = RAMP.pts[2];
      const ramp = await readShadow(rx, ry, LAYER.RAMP);
      t.expect(ramp.z > 20 && near(ramp.y, ramp.z + 0.6, 0.05), `ramp collar rests on ramp y=${ramp.y} at z=${ramp.z}`);
      t.expect(near(ramp.size, wantSize, 0.05), `ramp collar diameter ${ramp.size} mm`);
      t.expect(near(ramp.dx, 1.5, 0.05) && near(ramp.dz, 1.5, 0.05), `ramp collar centered (${ramp.dx}, ${ramp.dz}) mm`);
      t.expect(near(ramp.opacity, 0.25, 0.001), `ramp collar opacity ${ramp.opacity}`);
      await shot(t, 'w2-s1-11-ramp');

      // Wire return: shadow cast on floor below with height-scaled horizontal offset and height fade
      const [wx, wy] = WIRE.pts[1];
      const wire = await readShadow(wx, wy, LAYER.WIRE);
      t.expect(wire.z > 20 && near(wire.y, 0.6, 0.01), `wire cast shadow on floor y=${wire.y} at z=${wire.z}`);
      t.expect(wire.dx > 10 && wire.dz > 8, `wire cast shadow shifts with height (${wire.dx}, ${wire.dz})`);
      t.expect(near(wire.opacity, 0.55 * Math.max(0.18, 1 - wire.z / 110), 0.01), `wire fade opacity=${wire.opacity}`);
    },
  },
];
