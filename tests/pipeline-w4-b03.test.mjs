// Pipeline wave 4, batch W4-B03: WF-2 visual hierarchy polish.
// W2-S1-11: tighten and darken the ball's centered contact shadow (BALL_R * 2.2, offset +1.5/+1.5, opacity 0.72).
// W2-S1-04: playfield label legibility & mid-field restraint (plates on LOCK/THERMAL SPRINGS/VALLEY OF THE VAPORS,
//           EXTRA BALL clear of VALLEY OF THE VAPORS, horizontal THE VAPORS, muted inlaid brass SPA CITY,
//           CENTRAL AVENUE clear of 3D spinner, plus bloom/sling constants from W3-S2-02).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, LAYER } from '../src/js/sim/physics.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale } from '../src/js/sim/labels.js';
import { BALL_SHADOW, BLOOM, SLING_GLOW } from '../src/js/gfx/view3d.js';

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
  // ------------------------------------------------------------------------------------------------------ W2-S1-04
  {
    name: 'W2-S1-04 plated landmark labels, separated EXTRA BALL / VALLEY OF THE VAPORS, readable THE VAPORS angle, muted brass SPA CITY, and check-layout passes',
    node: true,
    async run(t) {
      const L = buildLamps();
      const labs = allLabels(L);
      const by = Object.fromEntries(labs.map((l) => [l.text, l]));

      // CENTRAL AVENUE stays upward (y >= 792) clear of the 3D spinner
      t.expect(by['CENTRAL AVENUE'].y >= 792 && by['CENTRAL AVENUE'].plate, `CENTRAL AVENUE at y=${by['CENTRAL AVENUE'].y} with plate=${by['CENTRAL AVENUE'].plate}`);

      // Backing plates enabled on LOCK, THERMAL SPRINGS, and VALLEY OF THE VAPORS
      for (const name of ['LOCK', 'THERMAL SPRINGS', 'VALLEY OF THE VAPORS']) {
        t.equal(by[name].plate, true, `${name} wears a dark backing plate`);
      }

      // EXTRA BALL separated cleanly from VALLEY OF THE VAPORS (grown boxes have >= 20 mm vertical gap)
      const eb = labelBox(by['EXTRA BALL'], labelScale(0.55, by['EXTRA BALL'].size, by['EXTRA BALL'].cap));
      const vv = labelBox(by['VALLEY OF THE VAPORS'], labelScale(0.55, by['VALLEY OF THE VAPORS'].size, by['VALLEY OF THE VAPORS'].cap));
      const vGap = Math.abs(vv.y - eb.y) - (vv.hh + eb.hh);
      t.expect(vGap >= 20, `VALLEY OF THE VAPORS and EXTRA BALL vertically separated by ${vGap.toFixed(1)} mm (want >= 20 mm)`);

      // THE VAPORS glance angle improved from steep -76 deg (-1.33 rad) to easy-to-read near-horizontal (|angle| <= 0.35 rad) and vertically clear of LOCK
      t.expect(Math.abs(by['THE VAPORS'].angle) <= 0.35, `THE VAPORS angle ${by['THE VAPORS'].angle.toFixed(3)} rad (${(by['THE VAPORS'].angle * 180 / Math.PI).toFixed(1)} deg)`);
      const tv = labelBox(by['THE VAPORS'], labelScale(0.55, by['THE VAPORS'].size, by['THE VAPORS'].cap));
      const lk = labelBox(by['LOCK'], labelScale(0.55, by['LOCK'].size, by['LOCK'].cap));
      const tvLockGap = Math.abs(lk.y - tv.y) - (lk.hh + tv.hh);
      t.expect(tvLockGap >= 8, `THE VAPORS vertically clear of grown plated LOCK by ${tvLockGap.toFixed(1)} mm (want >= 8 mm)`);

      // SPA CITY watermark softened from bright #ffd877 (luma 217) to muted inlaid brass (luma <= 145)
      const hex = by['SPA CITY'].color;
      t.expect(/^#[0-9a-f]{6}$/i.test(hex), `SPA CITY color is hex: ${hex}`);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      t.expect(luma <= 145 && r > g && g > b, `SPA CITY is muted warm inlaid brass (${hex}, luma ${luma.toFixed(1)} <= 145)`);

      // Bloom and slingshot rest constants from W3-S2-02 stay intact
      t.equal(BLOOM, { strength: 0.48, radius: 0.3, threshold: 1.25 }, 'bloom tightened to 0.48 / 0.30 / 1.25');
      t.equal(SLING_GLOW.rest, 0.12, 'resting slingshot emissive calmed to 0.12');

      // Full 2D + 3D play-camera layout verification
      let out = '';
      try { out = execFileSync(process.execPath, ['tools/check-layout.mjs'], { cwd: GAME, encoding: 'utf8' }); }
      catch (e) { out = 'FAILED ' + (e.stdout || '') + (e.stderr || ''); }
      t.expect(/clear of inserts, walls, posts and holes, and of the spinner, the tower, the Vapors and the ramp from the play camera/.test(out), 'check-layout passes: ' + out.trim());
    },
  },
  {
    name: 'W2-S1-04 in 3D: playfield lettering renders cleanly on desktop and mobile with readable scales and captures playfield reference shots',
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const info = await t.page.evaluate(() => window.__game.labelInfo());
      const by = Object.fromEntries(info.map((l) => [l.text, l]));
      for (const n of ['CENTRAL AVENUE', 'LOCK', 'THERMAL SPRINGS', 'VALLEY OF THE VAPORS', 'EXTRA BALL', 'THE VAPORS', 'SPA CITY']) {
        t.expect(by[n] && by[n].px > 0, `${n} rendered at ${by[n] && by[n].px.toFixed(1)} CSS px (x${by[n] && by[n].scale})`);
      }
      t.equal(s0.gfx.bloom, { strength: 0.48, radius: 0.3, threshold: 1.25 }, 'live 3D bloom matches contract');
      t.equal(s0.gfx.slings, [0.12, 0.12], 'live 3D slingshots calm at 0.12');
      await shot(t, 'w2-s1-04-labels');
    },
  },
];
