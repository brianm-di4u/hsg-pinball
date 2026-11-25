// Pipeline wave 2, batch W2-B05 (W3-S5-03): the flat table downloads nothing it does not draw, the model and page packers refuse what is broken or
// stale, and one command (npm run verify) holds every headless check, on a pull request too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');

/** How many times the page has asked for each of its packs. */
const asked = (t) => t.page.evaluate(() => Object.fromEntries(['art.js', 'models.js', 'three-r186.min.js'].map((f) => [f, performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/' + f)).length])));
const FLAT = { 'art.js': 1, 'models.js': 0, 'three-r186.min.js': 0 }, ALL = { 'art.js': 1, 'models.js': 1, 'three-r186.min.js': 1 };
const seen = (t, v) => t.page.waitForFunction((q) => document.body.dataset.view === q && document.getElementById('boot-strip').hidden, v, { timeout: 30000 });
const flatPlayer = () => { if (!localStorage.getItem('hsg-pinball:settings')) localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' })); };   // a visitor whose saved Quality is Flat 2D

/** Runs a Node tool of a copy of the game in a folder of its own, after `change(dir)`. */
function inCopy(parts, tool, args, change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w2-b05-'));
  try {
    for (const p of ['package.json', ...parts]) fs.cpSync(path.join(GAME, p), path.join(dir, p), { recursive: true });
    change(dir);
    const r = spawnSync(process.execPath, [path.join(dir, tool), ...args], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr, dir: (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8'), keep: fs.existsSync(path.join(dir, 'assets', 'models.js')) && fs.readFileSync(path.join(dir, 'assets', 'models.js'), 'utf8') };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const swap = (dir, file, a, b) => { const f = path.join(dir, file), s = fs.readFileSync(f, 'utf8'); if (!s.includes(a)) throw new Error(`${file} has no ${a}`); fs.writeFileSync(f, s.replace(a, b)); };
/** Rewrites the JSON half of a GLB. */
function reGlb(dir, name, edit) {
  const f = path.join(dir, 'art-src', 'models', name + '.glb'), b = fs.readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
  edit(j);
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const head = Buffer.from(b.subarray(0, 20)); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(20 + s.length + b.length - 20 - n, 8);
  fs.writeFileSync(f, Buffer.concat([head, s, b.subarray(20 + n)]));
}

export const loadTests = [
  {
    name: 'W3-S5-03 the flat table downloads its paintings and neither the models nor three.js',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(8000);
      t.equal(await asked(t), FLAT, 'what the page asked for');
      t.equal((await t.state()).view, '2d', 'and it is the flat table');
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('act', 'plunge', 0.9); await t.game('step', 240);
      t.equal(await asked(t), FLAT, 'nor does it in play');
    },
  },
  {
    name: 'W3-S5-03 a player on the flat table who picks a 3D tier gets the models then, once, and the same table as a page that began in 3D',
    initScript: flatPlayer,
    async run(t) {
      await t.waitIdle(8000);
      t.equal(await asked(t), FLAT, 'a saved Flat 2D boots without them');
      const settle = async () => { await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 1); await t.waitFrames(12); return (await t.state()).gfx.memory.geometries; };
      await t.game('applySettings', { tier: 'high' });
      await seen(t, '3d');
      t.equal(await asked(t), ALL, 'picked: each is downloaded once');
      t.equal(await t.page.evaluate(() => Object.keys(window.__PB_MODELS).length), 14, 'every model');
      const lazy = await settle();
      for (const tier of ['2d', 'high', '2d', 'medium', 'high']) await t.game('applySettings', { tier });
      t.equal(await asked(t), ALL, 'and never again');
      await t.reload(); await seen(t, '3d');
      t.equal(await asked(t), ALL, 'the next visit, saved as High, downloads all three at once');
      const boot = await settle();
      t.log('shapes on the GPU: picked from the flat table', lazy, ', begun in 3D', boot);
      t.equal(lazy, boot, 'and builds the same table, toy for toy');
    },
  },
  {
    name: 'W3-S5-03 a 3D download that fails leaves the flat table, and the next pick tries it again',
    viewports: ['desktop'],
    initScript: flatPlayer,
    allowConsoleErrors: true,
    async run(t) {
      await t.waitIdle(8000);
      const PACKS = /\/(assets\/models\.js|vendor\/three-r186\.min\.js)$/; let failed = 0;
      await t.page.route(PACKS, (route) => { failed++; return route.abort(); });
      await t.game('applySettings', { tier: 'high' });
      await seen(t, '2d');
      t.equal([failed, (await t.state()).view], [2, '2d'], 'both failed, the flat table stays and the line is gone');
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('act', 'plunge', 0.9); await t.game('step', 120);
      t.expect((await t.state()).ballsInPlay > 0, 'a ball can be played');
      await t.game('act', 'clearBalls'); await t.game('pause');
      await t.page.unroute(PACKS);
      await t.game('applySettings', { tier: '2d' }); await t.game('applySettings', { tier: 'high' });
      await seen(t, '3d');
      t.equal(await t.page.evaluate(() => Object.keys(window.__PB_MODELS || {}).length), 14, 'this time with its models');
    },
  },
  {
    name: 'W3-S5-03 the packs are loaded in one place',
    node: true,
    async run(t) {
      t.equal((read('src', 'js', 'gfx', 'view3d.js') + read('src', 'js', 'main.js')).match(/function loadScript\(/g).length, 1, 'one loadScript');
      t.expect(!/loadScript/.test(read('src', 'js', 'gfx', 'view3d.js')), 'and it is main.js\'s');
    },
  },
];

export const tests = [...loadTests];
