// Pipeline wave 3, batch W3-B09: VFX readability, restraint, curves, bursts & tracking (W4-S3-04, W4-S3-01 already_done, W4-S3-02, W4-S3-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');

async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed });
  await t.game('pause');
  await t.game('step', 241);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-S3-04
  {
    name: 'W4-S3-04 view3d.js shares one singleton softTexture() and draw()/nameFlash() use allocation-free reverse loops (zero fx.filter or array-copy reverse)',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      const softCalls = src.match(/softTexture\(/g) || [];
      t.equal(softCalls.length, 2, 'softTexture() is defined once and called once as a singleton (got ' + softCalls.length + ')');
      const drawAt = src.indexOf('    draw(G, alpha, lampOn, interp, o) {');
      const drawBody = src.slice(drawAt, src.indexOf('\n  return view;\n', drawAt));
      t.expect(drawAt > 0 && drawBody.length > 5000, 'located view3d draw() body');
      t.equal(drawBody.match(/\.filter\s*\(|\[\.\.\.fx\]|Object\.entries\s*\(/g), null, 'draw() contains zero .filter(), [...fx], or Object.entries() allocations');
      const nfAt = src.indexOf('function nameFlash(');
      const nfBody = src.slice(nfAt, src.indexOf('\n  }\n', nfAt) + 4);
      t.equal(nfBody.match(/\[\.\.\.fx\]|\.reverse\s*\(/g), null, 'nameFlash() uses allocation-free reverse scan (no [...fx].reverse())');
    },
  },
  {
    name: 'W4-S3-04 dirty-checked lampInst/halo/rim GPU uploads skip redundant uploads on steady frames and upload immediately on lamp or tier change',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('applySettings', { motion: 'reduced', litRim: true });
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);
      const steady = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 600000); g.step(0);
        const u0 = g.vfxInfo().uploads;
        for (let k = 1; k <= 8; k++) { g.act('clock', 600000 + k * 50); g.step(0); }
        const u1 = g.vfxInfo().uploads;
        return { u0, u1 };
      });
      t.expect(steady.u0.lamps > 0 && steady.u0.halos > 0 && steady.u0.rims > 0, 'initial frame uploaded lamps/halos/rims: ' + JSON.stringify(steady.u0));
      t.equal(steady.u1, steady.u0, '8 consecutive steady frames trigger ZERO redundant lamp, halo, or rim GPU uploads: ' + JSON.stringify(steady));

      // Changing a lamp state (bathhouse row hit) uploads only the changed mesh(es), and switching High -> Low uploads new LDR gains immediately
      await t.game('setState', { features: { row: [1, 0, 0, 0, 0, 0, 0, 0] } });
      await t.page.evaluate(() => { window.__game.act('clock', 600500); window.__game.step(0); });
      const uRow = (await t.game('vfxInfo')).uploads;
      t.expect(uRow.lamps > steady.u1.lamps && uRow.lamps < steady.u1.lamps + 5, 'changing one row lamp uploads only its shape mesh (' + (uRow.lamps - steady.u1.lamps) + ' mesh(es))');
      t.expect(uRow.halos > steady.u1.halos, 'halos uploaded for changed lamp');
      t.expect(uRow.rims > steady.u1.rims, 'rims uploaded for changed lamp');

      // Steady again after the change -> zero uploads
      const uRowHold = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600600); g.step(0); g.act('clock', 600700); g.step(0); return g.vfxInfo().uploads; });
      t.equal(uRowHold, uRow, 'steady frames after lamp change trigger zero uploads');

      // Switching to Low tier recalculates LDR gains (0.08..0.95) and uploads cleanly
      await t.game('act', 'tier', 'low');
      await t.waitFrames(4);
      const uLow = (await t.game('vfxInfo')).uploads;
      t.expect(uLow.lamps > uRowHold.lamps, 'switching High -> Low uploads LDR lamp gains');
      const lowLvl = await t.game('act', 'lampLevel', 'bhSuperior');
      t.expect(Math.abs(lowLvl - 0.95) < 0.02, 'Low tier lit lamp uploads at LDR 0.95: ' + lowLvl);
      await t.game('act', 'clock', null);
      await t.game('applySettings', { motion: 'full', litRim: false });
      await t.game('act', 'tier', s0.tier);
    },
  },
];
