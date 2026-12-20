// Pipeline wave 2 (dec12), batch W2-B06 (W3-P-N02 / CD-WF3-09):
// An incomplete model load (models.js failure alone, missing house, or corrupted GLB) while three.js succeeds
// must never promote or cache a partial 3D table; flat 2D stays playable, only the failed pack is invalidated,
// and one subsequent explicit 3D selection restores all 14 models (including all 8 Bathhouse Row roofs) across
// flat start, cold automatic mode, and WebGL context restoration, plus intact file:// startup.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import * as V3 from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const T = compileTable(spec);

const PACK_DATA = JSON.parse(/window\.__PB_MODELS = (\{.*\});/.exec(read('assets', 'models.js'))[1]);
const MISSING_HOUSE_JS = (() => {
  const copy = { ...PACK_DATA };
  delete copy.bh_ozark;
  return `window.__PB_MODELS = ${JSON.stringify(copy)};\n`;
})();
const CORRUPT_GLB_JS = (() => {
  const copy = { ...PACK_DATA, bh_ozark: Buffer.from('NOT_A_VALID_GLB_PAYLOAD').toString('base64') };
  return `window.__PB_MODELS = ${JSON.stringify(copy)};\n`;
})();

const asked = (t) => t.page.evaluate(() => Object.fromEntries(
  ['art.js', 'models.js', 'three-r186.min.js'].map((f) => [
    f,
    Math.max(
      document.querySelectorAll(`script[src$="/${f}"]`).length,
      performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/' + f)).length,
    ),
  ]),
));
const settled = async (t, view) => {
  await t.page.waitForFunction(
    () => document.getElementById('boot-strip').hidden && (!window.__game.loadInfo || !window.__game.loadInfo().upgrading),
    null,
    { timeout: 30000 },
  );
  const got = await t.page.evaluate(() => document.body.dataset.view);
  t.equal(got, view, `settled view is ${view} (got ${got})`);
};
const canvases = (t) => t.page.evaluate(() => ({
  view: document.body.dataset.view,
  stripHidden: document.getElementById('boot-strip').hidden,
  c2dVis: getComputedStyle(document.getElementById('c2d')).visibility,
  glVis: getComputedStyle(document.getElementById('gl')).visibility,
  three: !!window.THREE,
}));
const stateDigest = (s) => JSON.stringify({
  scene: s.scene,
  demo: s.demo,
  score: s.player.score,
  ball: s.player.ball,
  ballsPerGame: s.player.ballsPerGame,
  ballsInPlay: s.ballsInPlay,
});
const flatPlayer = () => {
  if (!localStorage.getItem('hsg-pinball:settings')) {
    localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' }));
  }
};

export const tests = [
  {
    name: 'W3-P-N02 required model & mode-art validators reject incomplete packs and match the 14-model inventory',
    node: true,
    async run(t) {
      t.expect(typeof V3.requiredModels === 'function', 'view3d exports requiredModels(T)');
      t.expect(typeof V3.requiredModeArt === 'function', 'view3d exports requiredModeArt()');
      t.expect(typeof V3.validateModelPack === 'function', 'view3d exports validateModelPack(T, raw)');
      t.expect(typeof V3.validateArtPack === 'function', 'view3d exports validateArtPack(art)');
      const req = V3.requiredModels(T).sort();
      const disk = fs.readdirSync(path.join(GAME, 'art-src', 'models')).filter((f) => f.endsWith('.glb')).map((f) => f.replace(/\.glb$/, '')).sort();
      t.equal(req, disk, 'requiredModels(T) matches exact 14 committed GLB models');
      t.equal(req.filter((k) => k.startsWith('bh_')).length, BATHHOUSES.length, 'includes all 8 Bathhouse Row roofs');
      const okAll = V3.validateModelPack(T, PACK_DATA);
      t.equal([okAll.ok, okAll.missing], [true, []], 'intact 14-model pack passes validation');
      const empty = V3.validateModelPack(T, {});
      t.equal([empty.ok, empty.missing.length], [false, 14], 'empty model pack rejected with 14 missing keys');
      const noOzark = { ...PACK_DATA }; delete noOzark.bh_ozark;
      const missOne = V3.validateModelPack(T, noOzark);
      t.equal([missOne.ok, missOne.missing], [false, ['bh_ozark']], 'missing single house bh_ozark rejected');
      const blankOne = { ...PACK_DATA, tower: '' };
      const missBlank = V3.validateModelPack(T, blankOne);
      t.equal([missBlank.ok, missBlank.missing], [false, ['tower']], 'empty string model payload rejected');

      const reqArt = V3.requiredModeArt().sort();
      t.equal(reqArt.length, 6, '6 unique required mode paintings');
      const fullArt = Object.fromEntries(reqArt.map((k) => [k, { complete: true }]));
      t.equal(V3.validateArtPack(fullArt).ok, true, 'complete 6 mode images pass');
      const partArt = { ...fullArt }; delete partArt['pf-derby'];
      const missArt = V3.validateArtPack(partArt);
      t.equal([missArt.ok, missArt.missing], [false, ['pf-derby']], 'missing mode image rejected');

      const mainSrc = read('src', 'js', 'main.js');
      const v3Src = read('src', 'js', 'gfx', 'view3d.js');
      t.equal((mainSrc + v3Src).match(/function loadScript\(/g).length, 1, 'still one loadScript in main.js');
      t.expect(!/loadScript/.test(v3Src), 'view3d.js does not define loadScript');
    },
  },
  {
    name: 'W3-P-N02 flat start: models-only abort, missing house, and corrupted GLB never promote partial 3D; recovery loads 14 models & 8 roofs and toggles reuse it',
    initScript: flatPlayer,
    allowConsoleErrors: true,
    async run(t) {
      await t.waitIdle(10000);
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 0, 'three-r186.min.js': 0 }, 'flat start loads only art.js');
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 100);
      await t.game('scene', 'pause');
      const baseScore = (await t.state()).player.score;

      // 1. Fail ONLY models.js while three-r186.min.js succeeds
      let mode = 'abort';
      let hits = 0;
      await t.page.route(/\/assets\/models\.js$/, (route) => {
        hits++;
        if (mode === 'abort') return route.abort();
        if (mode === 'missing') return route.fulfill({ status: 200, contentType: 'application/javascript', body: MISSING_HOUSE_JS });
        if (mode === 'corrupt') return route.fulfill({ status: 200, contentType: 'application/javascript', body: CORRUPT_GLB_JS });
        return route.continue();
      });

      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => !!window.THREE, null, { timeout: 20000 });
      await settled(t, '2d');
      let cv = await canvases(t);
      t.equal([cv.view, cv.stripHidden, cv.c2dVis, cv.glVis, cv.three], ['2d', true, 'visible', 'hidden', true], 'models-only abort: three.js loaded, view stays 2d, strip hidden');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'models-only abort: each requested once');
      t.expect(!(await t.game('loadInfo')).view3d, 'models-only abort: no partial view3d cached');

      // Continue flipping on playable flat table
      await t.game('act', 'flip', 'L', true);
      await t.game('step', 12);
      t.expect((await t.state()).physics.flippers[0].held, 'flat table still flips after models-only abort');
      await t.game('act', 'flip', 'L', false);
      await t.game('step', 8);

      // 2. Missing Bathhouse Row house (bh_ozark) in HTTP 200 models.js
      mode = 'missing';
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => document.querySelectorAll('script[src$="/models.js"]').length >= 2, null, { timeout: 15000 });
      await settled(t, '2d');
      cv = await canvases(t);
      t.equal([cv.view, cv.stripHidden, cv.c2dVis, cv.glVis], ['2d', true, 'visible', 'hidden'], 'missing house: view stays 2d, strip hidden');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 2, 'three-r186.min.js': 1 }, 'missing house: only models.js retried; art.js and three.js reused');
      t.expect(!(await t.game('loadInfo')).view3d, 'missing house: no partial view3d cached');

      // 3. Corrupted GLB payload for bh_ozark in HTTP 200 models.js
      mode = 'corrupt';
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => document.querySelectorAll('script[src$="/models.js"]').length >= 3, null, { timeout: 15000 });
      await settled(t, '2d');
      cv = await canvases(t);
      t.equal([cv.view, cv.stripHidden, cv.c2dVis, cv.glVis], ['2d', true, 'visible', 'hidden'], 'corrupted GLB: view stays 2d, strip hidden');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 3, 'three-r186.min.js': 1 }, 'corrupted GLB: only models.js retried; art.js and three.js reused');
      t.expect(!(await t.game('loadInfo')).view3d, 'corrupted GLB: no partial view3d cached');

      const beforeRec = stateDigest(await t.state());
      t.expect((await t.state()).player.score >= baseScore, 'score preserved through all three failures');

      // 4. Restore complete pack and reselect 3D while paused
      mode = 'ok';
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '3d');
      cv = await canvases(t);
      const afterRec = await t.state();
      const li = await t.game('loadInfo');
      const artKeys = Object.keys(await t.game('artInfo') || {}).sort();
      t.equal([cv.view, cv.stripHidden, cv.c2dVis, cv.glVis], ['3d', true, 'hidden', 'visible'], 'recovery promotes complete 3D view');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 4, 'three-r186.min.js': 1 }, 'recovery fetches only models.js once more');
      t.equal(afterRec.gfx.toys.models, 14, 'all 14 models placed on recovered 3D table');
      t.equal(li.houses, 8, 'all 8 Bathhouse Row roofs placed');
      t.equal([li.parsed, li.placed], [14, 14], 'parse and placement counts both 14');
      t.equal(artKeys.length, 6, 'all 6 mode paintings present');
      t.equal(stateDigest(afterRec), beforeRec, 'game, score, and live ball preserved across recovery');
      // Verify flipper input still works cleanly on recovered 3D table
      await t.game('act', 'flip', 'L', true);
      await t.game('step', 4);
      t.expect((await t.state()).physics.flippers[0].held, 'left flipper responds after recovery to 3D');
      await t.game('act', 'flip', 'L', false);
      t.log(`flat->3D recovery: hits=${hits}, toys=${JSON.stringify(afterRec.gfx.toys)}, loadInfo=${JSON.stringify(li)}`);

      // 5. Subsequent toggles reuse the complete cached 3D table without re-requesting scripts
      for (const tier of ['2d', 'high', 'medium', 'high']) {
        await t.game('applySettings', { tier });
        await settled(t, tier === '2d' ? '2d' : '3d');
      }
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 4, 'three-r186.min.js': 1 }, 'subsequent toggles make zero extra requests');
      t.equal((await t.state()).gfx.toys.models, 14, 'cached 3D table still holds all 14 models');
    },
  },
  {
    name: 'W3-P-N02 cold automatic mode: models-only failure keeps playable flat table, then explicit 3D reselection restores all 14 models',
    allowConsoleErrors: true,
    async run(t) {
      let block = true;
      await t.page.route(/\/assets\/models\.js$/, (route) => (block ? route.abort() : route.continue()));
      await t.reload();
      await t.waitIdle(20000);
      await settled(t, '2d');
      const cv0 = await canvases(t);
      t.equal([cv0.view, cv0.stripHidden, cv0.three], ['2d', true, true], 'cold auto models-only failure: three.js loaded, stays playable 2d, strip hidden');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'cold auto attempted each pack once');
      t.expect(!(await t.game('loadInfo')).view3d, 'no partial view3d cached on cold auto failure');

      await t.game('newGame', { balls: 3, seed: 11 });
      await t.game('act', 'plunge', 0.85);
      await t.game('step', 80);
      await t.game('scene', 'pause');
      const snap = stateDigest(await t.state());

      block = false;
      await t.game('applySettings', { tier: 'auto' });
      await settled(t, '3d');
      const s = await t.state();
      const li = await t.game('loadInfo');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 2, 'three-r186.min.js': 1 }, 'cold auto recovery retries only models.js');
      t.equal([s.view, s.gfx.toys.models, li.houses], ['3d', 14, 8], 'cold auto recovery builds complete 14-model, 8-roof 3D table');
      t.equal(stateDigest(s), snap, 'cold auto recovery preserves game and score');
    },
  },
  {
    name: 'W3-P-N02 WebGL context restoration failure keeps playable flat table until restored pack is reselected, plus double-failure control',
    viewports: ['desktop'],
    allowConsoleErrors: true,
    async run(t) {
      // Part 1: WebGL context restoration with incomplete models.js (missing house)
      await t.waitIdle(30000);
      await settled(t, '3d');
      t.equal((await t.state()).gfx.toys.models, 14, 'initial 3D table has all 14 models');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 1, 'three-r186.min.js': 1 }, 'initial 3D downloaded each once');

      await t.game('newGame', { balls: 3, seed: 13 });
      await t.game('act', 'plunge', 0.85);
      await t.game('step', 60);
      await t.game('scene', 'pause');

      let restoreMode = 'missing';
      await t.page.route(/\/assets\/models\.js$/, (route) => (
        restoreMode === 'missing'
          ? route.fulfill({ status: 200, contentType: 'application/javascript', body: MISSING_HOUSE_JS })
          : route.continue()
      ));

      await t.page.evaluate(() => {
        window.__loseW2B06 = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context');
        window.__loseW2B06.loseContext();
      });
      await settled(t, '2d');
      await t.page.evaluate(() => window.__loseW2B06.restoreContext());
      await t.page.waitForFunction(() => document.querySelectorAll('script[src$="/models.js"]').length >= 2, null, { timeout: 20000 });
      await settled(t, '2d');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 2, 'three-r186.min.js': 1 }, 'failed context restore retried only models.js');
      t.expect(!(await t.game('loadInfo')).view3d, 'failed context restore did not cache partial view3d');

      // Flip on flat table, then restore intact models.js and reselect 3D
      await t.game('act', 'flip', 'R', true);
      await t.game('step', 10);
      t.expect((await t.state()).physics.flippers[1].held, 'flat table flips after failed context restore');
      await t.game('act', 'flip', 'R', false);
      const snap = stateDigest(await t.state());
      restoreMode = 'ok';
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '3d');
      const rec = await t.state();
      const li = await t.game('loadInfo');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 3, 'three-r186.min.js': 1 }, 'post-restore recovery fetches only models.js once more');
      t.equal([rec.view, rec.gfx.toys.models, li.houses], ['3d', 14, 8], 'post-restore recovery places 14 models and 8 roofs');
      t.equal(Object.keys(await t.game('artInfo') || {}).length, 6, 'all 6 decoded mode paintings survive failed restore');
      t.equal(stateDigest(rec), snap, 'game, score, and ball survive failed restore + recovery');
      await t.game('applySettings', { tier: '2d' }); await settled(t, '2d');
      await t.game('applySettings', { tier: 'high' }); await settled(t, '3d');
      t.equal(await asked(t), { 'art.js': 1, 'models.js': 3, 'three-r186.min.js': 1 }, 'subsequent toggle reuses recovered 3D table');

      // Part 2: double-failure control (models.js + three-r186.min.js both aborted from flat start)
      await t.page.unroute(/\/assets\/models\.js$/);
      await t.page.evaluate(() => { localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' })); });
      await t.reload();
      await t.waitIdle(10000);
      const BOTH = /\/(assets\/models\.js|vendor\/three-r186\.min\.js)$/;
      let aborted = 0;
      await t.page.route(BOTH, (route) => { aborted++; return route.abort(); });
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '2d');
      t.equal([aborted, (await t.state()).view], [2, '2d'], 'double-failure control: both packs aborted, stays flat 2d');
      await t.page.unroute(BOTH);
      await t.game('applySettings', { tier: 'high' });
      await settled(t, '3d');
      t.equal((await t.state()).gfx.toys.models, 14, 'double-failure control recovers all 14 models on reselection');
    },
  },
  {
    name: 'W3-P-N02 intact local file:// startup boots cleanly to 3D with all 14 models and 6 mode paintings',
    viewports: ['desktop'],
    fileUrl: true,
    async run(t) {
      await t.waitIdle(30000);
      await settled(t, '3d');
      const s = await t.state();
      const li = await t.game('loadInfo');
      t.equal(s.view, '3d', 'file:// boots cleanly to 3D');
      t.equal([s.gfx.toys.models, li.houses], [14, 8], 'file:// places all 14 models and 8 Bathhouse Row roofs');
      t.equal(Object.keys(await t.game('artInfo') || {}).length, 6, 'file:// decodes all 6 mode paintings');
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 40);
      t.expect((await t.state()).ballsInPlay > 0, 'file:// plays a ball cleanly');
    },
  },
];
