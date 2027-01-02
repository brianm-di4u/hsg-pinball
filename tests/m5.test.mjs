// M5: performance, tiers, size and load. PRD AC31–AC33. Frame budgets only mean something with --gpu.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { governorUnderLoad } from './governor-load.mjs';
import { deferredPacks } from '../tools/report-stats.mjs';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const kb = (f) => fs.statSync(path.join(GAME, f)).size / 1024;

// exports of tools/three-entry.js that nothing used when the check was made (W3-S5-03). The list only shrinks: pruning the entry (W3-S4-04) empties it.
// W3-S2-03 (W2-B19): InstancedBufferAttribute left it, the contact shadows' darkness per spot.
// W5-S5-03 (5cf892e) / Ruling 46: NormalBlending left it, used by the steady high-contrast insert rim.
// W6-S6-03 (W3-B21): the entry is pruned to what src/js uses; the 50 names still listed here went with it, so the list is empty and stays so.
const UNUSED_YET = [];

export const tests = [
  {
    name: 'AC33 size budgets', node: true,
    async run(t) {
      const html = kb('index.html');
      const assetJs = fs.readdirSync(path.join(GAME, 'assets')).filter((f) => f.endsWith('.js')).sort();
      const lazySet = new Set(deferredPacks(GAME));
      const eagerAssets = assetJs.filter((f) => !lazySet.has(f)).reduce((a, f) => a + kb('assets/' + f), 0);
      const assets = assetJs.reduce((a, f) => a + kb('assets/' + f), 0);
      const vendor = kb('vendor/three-r186.min.js');
      t.log(`index.html ${html.toFixed(0)} KB, eager packs ${eagerAssets.toFixed(0)} KB, all asset packs ${assets.toFixed(0)} KB, vendor ${vendor.toFixed(0)} KB`);
      t.expect(html <= 2048, 'index.html ≤ 2 MB');
      t.expect(assets + vendor <= 2560, 'lazy packs ≤ 2.5 MB (6 MB before W3-S4-02 and W3-S4-01)');
      t.expect(html + eagerAssets <= 1536, 'all the flat table downloads ≤ 1.5 MB (2.5 MB before W3-S4-02)');
      t.expect(html + assets + vendor <= 3584, `all a 3D page downloads ≤ 3.5 MB: ${(html + assets + vendor).toFixed(0)} KB (6.2 MB before W3-S4-01, W3-S4-02 and W3-S4-04; W6-S6-03)`);
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'and nothing else ships in assets/');
    },
  },
  {
    name: 'AC33 the three.js bundle holds what its entry asks for, and the entry asks for nothing new the game never uses', node: true,
    async run(t) {
      const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
      const asked = [...read('tools', 'three-entry.js').matchAll(/export \{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean)).sort();
      const held = [...(/\{(?:[\w$]+:\(\)=>[\w$]+,?){20,}\}/.exec(read('vendor', 'three-r186.min.js')) || [''])[0].matchAll(/([\w$]+):\(\)=>/g)].map((m) => m[1]).sort();
      t.equal(held, asked, 'vendor/three-r186.min.js was built from tools/three-entry.js (npm run vendor)');
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
      const src = walk(path.join(GAME, 'src', 'js')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
      const unused = asked.filter((n) => !new RegExp(`\\bTHREE\\.${n}\\b`).test(src));
      t.log(`${asked.length} exports, ${unused.length} of them unused`);
      t.equal(unused.filter((n) => !UNUSED_YET.includes(n)), [], 'no export that nothing in src/js uses');
      t.equal(UNUSED_YET.filter((n) => !unused.includes(n)), [], 'and the list of those still to go has only those');
    },
  },
  {
    name: 'AC33 interactive quickly',
    async run(t) {
      await t.reload();
      await t.waitIdle(8000);
      const boot = await t.page.evaluate(() => window.__bootMs);
      t.log('first load', t.loadMs, 'ms; warm boot to interactive', boot, 'ms');
      t.expect(boot < (t.gpu ? 2000 : 6000), 'interactive within 2 s (warm, real GPU)');
    },
  },
  {
    name: 'AC31 frame cost in play',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);   // the 3D table is built behind the title now: measure the table, not its arrival
      await t.game('newGame', { balls: 3, seed: 3 });
      await t.game('act', 'plunge', 0.9);
      await t.page.waitForTimeout(800);
      const fc = await t.frameCost(3000);
      const s = await t.state();
      t.log('tier', s.tier, 'fps', fc.fps, 'taskMs', fc.taskMs, 'scriptMs', fc.scriptMs);
      if (t.gpu) t.expect(fc.taskMs < 14, 'main-thread work per frame under 14 ms');
    },
  },
  {
    name: 'AC31 frame spikes: ball in the lane vs in play',
    viewports: ['desktop'],
    async run(t) {
      // long frames are what used to reorder flips (a frame steps at most 0.1 s); report gaps and long tasks
      const probe = (ms) => t.page.evaluate((ms) => new Promise((res) => {
        const gaps = [], long = []; let last = performance.now();
        const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
        try { po.observe({ type: 'longtask', buffered: false }); } catch { /* not supported */ }
        const end = last + ms;
        const f = (ts) => { gaps.push(ts - last); last = ts; if (ts < end) requestAnimationFrame(f); else { po.disconnect(); gaps.sort((a, b) => a - b); res({ n: gaps.length, p50: gaps[gaps.length >> 1], p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps[gaps.length - 1], over100: gaps.filter((g) => g > 100).length, longTasks: long.length, longMax: Math.max(0, ...long) }); } };
        requestAnimationFrame(f);
      }), ms);
      await t.waitIdle(30000);   // the 3D table is built behind the title now: measure the table, not its arrival
      await t.game('newGame', { balls: 3, seed: 3 });
      await t.page.waitForTimeout(500);
      const lane = await probe(3000);
      await t.game('act', 'plunge', 0.9);
      const play = await probe(6000);
      const s = await t.state();
      const fmt = (r) => `p50 ${r.p50.toFixed(1)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(1)} ms, ${r.over100} over 100 ms, ${r.longTasks} long tasks (max ${r.longMax.toFixed(0)} ms)`;
      t.log('tier', s.tier, '| lane:', fmt(lane), '| play:', fmt(play));
      if (t.gpu) t.expect(play.over100 === 0, 'no frame over 100 ms in play on a real GPU');
    },
  },
  {
    name: 'AC31 throttled phone-class CPU',
    viewports: ['mobile'],
    initScript: () => { window.__GOVERNOR__ = true; },   // the quality governor is off under __TEST__; a player has it
    async run(t) {
      await t.waitIdle(30000);   // the 3D table is built behind the title now: the throttle is for playing it, not for building it
      await t.game('newGame', { balls: 3, seed: 3 });
      await t.game('act', 'plunge', 0.9);
      const { load, s, fc } = await governorUnderLoad(t);   // W6-S6-01: s is read at the settled point, before the load is released
      t.log('tier', s.tier, load ? `(frames slow at ${load.rate}x: ${load.fps} fps)` : '(frames never slow, even at 32x)', '; at 4x: fps', fc.fps, 'taskMs', fc.taskMs);
      if (load) t.expect(!t.gpu || s.tier === 'low' || s.view === '2d', 'the governor fell to the low tier under load: ' + s.tier);
      else t.log('skipped the step-down check: this machine stays fast even at 32x');
      t.expect(fc.fps > 20 || !t.gpu, 'playable frame rate at 4× throttle');
    },
  },
  {
    name: 'AC31 quality tiers switch',
    viewports: ['desktop'],
    async run(t) {
      // W6-S6-04: each tier's picture is of the table, not of the Title over it (m5-tier-low.png was the blurred Title): a game is started, its
      // first-game tips seen, and no menu is open when it is taken
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 3 });
      for (const tier of ['low', 'medium', 'high', '2d']) {
        const r = await t.game('act', 'tier', tier);
        await t.waitFrames(6);
        t.log(tier, '→', r);
        t.expect(await t.page.evaluate(() => document.getElementById('screens').hidden && document.body.dataset.scene === 'game'), tier + ': no menu over the table in its picture');
        await t.shot('m5-tier-' + tier, { wait: false });
      }
      const s = await t.state(); t.equal(s.view, '2d', 'flat 2D fallback active');
    },
  },
];
