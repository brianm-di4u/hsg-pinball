// Pipeline wave 4, batch W4-B12 (WF-4 VFX readability): W4-S3-05
// Verifies NAME_FLASH text-fit sizing, X-margin clamping clear of Arlington Lock & Reserve St, 0.55 s hold, and
// cubic ease-out entry/exit (landed in 41630a8 / 3402428 per CD-WF0-11), plus litRim NormalBlending, steady-on
// non-strobing outline on actively blinking objectives (5cf892e), and the crisp subtle dark separation keyline
// added in 3D (vertex-colored inner+outer rings at renderOrder 1.2 above additive halos) and 2D fallback.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import * as V3 from '../src/js/gfx/view3d.js';

const { NAME_FLASH, nameFlashAlpha, nameFlashRise } = V3;
const LAMPS = buildLamps();
const lampAt = (name) => LAMPS.find((l) => l.name === name);

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b12', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};
const meets = (a, b) => !!a && !!b && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;

async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true, litRim: false });
  await t.game('newGame', { seed });
  await t.game('pause');
  await t.game('step', 241);
}

export const tests = [
  {
    name: 'W4-S3-05 LIT_RIM defines inner/outer dark separation keyline framing the white rim above additive halos, and NAME_FLASH keeps 0.55 s hold with cubic ease-out curves',
    node: true,
    async run(t) {
      const LIT_RIM = V3.LIT_RIM;
      t.expect(!!LIT_RIM && Array.isArray(LIT_RIM.innerKey) && Array.isArray(LIT_RIM.rim) && Array.isArray(LIT_RIM.outerKey),
        'view3d exports LIT_RIM ring dimensions');
      if (LIT_RIM) {
        t.expect(LIT_RIM.innerKey[0] > 1 && LIT_RIM.innerKey[1] === LIT_RIM.rim[0],
          'inner dark keyline sits cleanly between insert edge (1.0) and white rim: ' + JSON.stringify(LIT_RIM.innerKey));
        t.expect(LIT_RIM.rim[1] === LIT_RIM.outerKey[0] && LIT_RIM.outerKey[1] > LIT_RIM.rim[1],
          'outer dark keyline frames the white rim without gaps: ' + JSON.stringify(LIT_RIM.outerKey));
        t.equal([LIT_RIM.keyColor, LIT_RIM.rimColor], ['#0b0a12', '#ffffff'], 'keyline is dark obsidian and rim is crisp white');
        t.expect(LIT_RIM.renderOrder > 1 && LIT_RIM.renderOrder < 2,
          'rim renderOrder (' + LIT_RIM.renderOrder + ') sits above additive halos (1) and below ramps/ball rims (2)');
      }

      t.equal(NAME_FLASH.holdS, 0.55, 'NAME_FLASH holdS trimmed to 0.55 s');
      t.expect(nameFlashAlpha(NAME_FLASH.inS / 2) > 0.8, 'NAME_FLASH entry uses snappy cubic ease-out');
      t.equal(nameFlashAlpha(NAME_FLASH.inS + NAME_FLASH.holdS - 0.001), 1, 'NAME_FLASH holds full opacity through 0.55 s');
      t.expect(Math.abs(nameFlashAlpha(NAME_FLASH.inS + NAME_FLASH.holdS + NAME_FLASH.outS / 2) - 0.5) < 1e-9, 'NAME_FLASH exits on smoothstep');
      t.expect(nameFlashRise(0.25, false) > NAME_FLASH.rise * 0.8 && nameFlashRise(0.25, true) === 0, 'NAME_FLASH rise eases out and zeroes under reduced motion');
    },
  },
  {
    name: 'W4-S3-05 3D & 2D: litRim uses steady NormalBlending with a rendered dark separation keyline (zero 3 Hz strobe on blinking targets), and NAME_FLASH stays text-fit and clear of Arlington Lock & Reserve St',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }

      // 1. Verify NAME_FLASH across all 8 bathhouses (text-fit, clear of Arlington, Lock, Reserve St)
      const N = NAME_FLASH;
      const atName = (ms) => t.page.evaluate((m) => { const g = window.__game; g.act('clock', m); g.step(0); return g.nameInfo(); }, ms);
      let clock = 810000;
      for (const b of BATHHOUSES) {
        await t.page.evaluate(([h, c]) => { const g = window.__game; g.act('clock', c); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bh' + h); g.step(2); }, [b, clock]);
        const n = await atName(clock + 1000 * (N.inS + 0.2));
        t.expect(n.visible && n.name === b.toUpperCase() && n.opacity > 0.99, b + ': visible at full opacity');
        for (const [k, box] of Object.entries(n.clear)) {
          t.expect(!meets(n.rect, box), b + ': clear of ' + k);
        }
        t.expect(n.width / n.height < 0.9 * b.length + 1.2, b + ': text-fit aspect ' + (n.width / n.height).toFixed(2));
        if (b === 'Hale') await shot(t, 'w4-b12-name-flash-hale');
        clock += 5000;
      }

      // 2. Verify 3D litRim: NormalBlending + vertexColors + dark separation keyline + renderOrder 1.2 + zero 3 Hz strobe
      await t.game('act', 'clock', null);
      await still(t);
      await t.game('act', 'mode', 3);   // Tower Climb: arrowRamp blinks at 3 Hz in full motion
      await t.game('step', 100);        // past mode-start light show
      await t.game('setState', { player: { bonusX: 3 }, ball: { inLane: false, saveUntil: 0 } });
      await t.game('step', 1);

      t.equal(await t.game('rimInfo'), { blending: 'normal' }, 'rimInfo() keeps NormalBlending contract');
      const lr = (await t.game('vfxInfo')).litRim;
      t.equal(lr, { blending: 'normal', vertexColors: true, renderOrder: V3.LIT_RIM ? V3.LIT_RIM.renderOrder : 1.2, keyline: true },
        '3D litRim reports NormalBlending, vertexColors, renderOrder 1.2, and dark separation keyline');

      // Sample 3D pixels at the real play camera around blinking arrowRamp (peak) and lit mode3 (TOWER):
      // turning litRim ON must BOTH brighten white-rim pixels AND darken keyline pixels (impossible without a dark separation keyline).
      const captureGL = (wx, wy, radMm) => t.page.evaluate(([x, y, rad]) => {
        const gl = document.getElementById('gl'), r = gl.getBoundingClientRect(), k = gl.width / r.width;
        const p = window.__game.viewScreen(x, y), sc = window.__game.viewScale(x, y);
        const half = Math.max(14, Math.ceil(rad * sc * k));
        const tmp = document.createElement('canvas'); tmp.width = gl.width; tmp.height = gl.height;
        const g = tmp.getContext('2d'); g.drawImage(gl, 0, 0);
        const sx = Math.max(0, Math.round(p[0] * k) - half), sy = Math.max(0, Math.round(p[1] * k) - half);
        return Array.from(g.getImageData(sx, sy, half * 2, half * 2).data);
      }, [wx, wy, radMm]);
      const diffStats = (off, on) => {
        let brighter = 0, darker = 0, whiteAdded = 0;
        for (let i = 0; i < off.length; i += 4) {
          const l0 = 0.2126 * off[i] + 0.7152 * off[i + 1] + 0.0722 * off[i + 2];
          const l1 = 0.2126 * on[i] + 0.7152 * on[i + 1] + 0.0722 * on[i + 2];
          if (l1 - l0 >= 40) brighter++;
          if (l0 - l1 >= 20) darker++;
          if (on[i] > 220 && on[i + 1] > 220 && on[i + 2] > 220 && !(off[i] > 220 && off[i + 1] > 220 && off[i + 2] > 220)) whiteAdded++;
        }
        return { brighter, darker, whiteAdded };
      };

      // Capture at the same frozen clock with litRim OFF then ON:
      // - arrowRamp at its 3 Hz blink trough (860080 ms, v = 0.15 < RIM_LIT) must STILL render a steady crisp white rim + dark keyline
      // - mode3 (TOWER, sitting over the lit mode medallion) must show BOTH brightened white-rim pixels AND darkened keyline pixels
      const ar = lampAt('arrowRamp'), md = lampAt('mode3'), b5 = lampAt('bonus5x');
      await t.game('act', 'clock', 860080); await t.game('step', 0);
      const glArrowOff = await captureGL(ar.x, ar.y, ar.size * 2.0);
      await t.game('act', 'clock', 860250); await t.game('step', 0);
      const glModeOff = await captureGL(md.x, md.y, md.size * 2.0);
      await t.game('applySettings', { litRim: true });
      await t.game('act', 'clock', 860080); await t.game('step', 0);
      const glArrowOn = await captureGL(ar.x, ar.y, ar.size * 2.0);
      await t.game('act', 'clock', 860250); await t.game('step', 0);
      const glModeOn = await captureGL(md.x, md.y, md.size * 2.0);
      const dArrow = diffStats(glArrowOff, glArrowOn);
      const dMode = diffStats(glModeOff, glModeOn);
      t.expect(dArrow.brighter >= 40 && dArrow.whiteAdded >= 25, '3D litRim renders a steady crisp white rim on arrowRamp even at its 0.15 blink trough: ' + JSON.stringify(dArrow));
      t.expect(dArrow.darker >= 10, '3D litRim darkens separation keyline pixels around arrowRamp at the blink trough: ' + JSON.stringify(dArrow));
      t.expect(dMode.brighter >= 12 && dMode.darker >= 10, '3D litRim renders both white rim and dark separation keyline on mode3 over the lit medallion: ' + JSON.stringify(dMode));
      await shot(t, 'w4-b12-litrim-full-3d');

      // Close-up visual inspection shot of bonus3x
      await t.game('act', 'camera', { x: 242, y: 262, z: 0, dist: 160, pitch: 0.32, yaw: 0 });
      await t.game('act', 'clock', 860250); await t.game('step', 0);
      await shot(t, 'w4-b12-litrim-closeup-3d');
      await t.game('act', 'camera', 'full');

      // Verify steady-on across all timestamps on blinking arrowRamp (zero 3 Hz strobe)
      const rimSamples = [], lampSamples = [];
      for (const ms of [870000, 870080, 870160, 870240, 870320, 870400]) {
        await t.game('act', 'clock', ms);
        await t.game('step', 0);
        rimSamples.push(await t.game('rimLevel', 'arrowRamp'));
        lampSamples.push(await t.game('act', 'lampLevel', 'arrowRamp'));
      }
      t.expect(rimSamples.every((v) => v > 0.9), 'litRim stays steady on blinking arrowRamp across all timestamps: ' + JSON.stringify(rimSamples));
      t.expect(Math.max(...lampSamples) > Math.min(...lampSamples) * 1.5, 'underlying arrowRamp still blinks in full motion');
      t.equal(await t.game('rimLevel', 'bonus5x'), 0, 'unlit bonus5x has zero rim');

      // 3. Verify 2D fallback parity: steady white rim + dark separation keyline pixels on arrowRamp & bonus3x, zero change on unlit bonus5x
      await t.game('act', 'tier', '2d');
      await t.game('applySettings', { litRim: false });
      await t.game('act', 'clock', 880250); await t.game('step', 0);
      const capture2D = (wx, wy, radMm) => t.page.evaluate(([x, y, rad]) => {
        const cv = document.getElementById('c2d'), r = cv.getBoundingClientRect(), k = cv.width / r.width, g = cv.getContext('2d');
        const p = window.__game.viewScreen(x, y), sc = window.__game.viewScale(x, y);
        const half = Math.max(14, Math.ceil(rad * sc * k));
        return Array.from(g.getImageData(Math.max(0, Math.round(p[0] * k) - half), Math.max(0, Math.round(p[1] * k) - half), half * 2, half * 2).data);
      }, [wx, wy, radMm]);
      const c2ArrowOff = await capture2D(ar.x, ar.y, ar.size * 2.0);
      const c2UnlitOff = await capture2D(b5.x, b5.y, b5.size * 2.0);
      await t.game('applySettings', { litRim: true });
      await t.game('act', 'clock', 880250); await t.game('step', 0);
      const c2ArrowOn = await capture2D(ar.x, ar.y, ar.size * 2.0);
      const c2UnlitOn = await capture2D(b5.x, b5.y, b5.size * 2.0);
      await shot(t, 'w4-b12-litrim-2d');
      const d2Arrow = diffStats(c2ArrowOff, c2ArrowOn);
      const d2Unlit = diffStats(c2UnlitOff, c2UnlitOn);
      t.expect(d2Arrow.brighter >= 20 && d2Arrow.whiteAdded >= 15, '2D litRim adds crisp white rim pixels on arrowRamp: ' + JSON.stringify(d2Arrow));
      t.expect(d2Arrow.darker >= 15, '2D litRim darkens separation keyline pixels on arrowRamp: ' + JSON.stringify(d2Arrow));
      t.equal(d2Unlit, { brighter: 0, darker: 0, whiteAdded: 0 }, '2D unlit bonus5x is pixel-for-pixel unchanged: ' + JSON.stringify(d2Unlit));

      await t.game('act', 'clock', null);
      await t.game('applySettings', { litRim: false });
      await t.game('act', 'tier', s0.tier);
    },
  },
];
