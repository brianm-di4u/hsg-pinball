// Pipeline wave 2, batch W2-B04: the 3D table's life on the GPU, and the pipeline behind its art and toys. W3-P-N01: one 3D table, kept while the flat
// one shows, and a lost WebGL context falls back to the flat one. W3-S5-02: a change of tier leaves nothing behind and nothing frozen, the lettering
// included (ruling 20). W3-P-N03: the art packs rebuild from the repo alone. W3-S5-01: the flippers, bumpers and tower are rigged as they play.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { K } from '../src/js/sim/physics.js';
import { TOYS, towerDrops } from '../src/js/gfx/hardware.js';
import { BUMPER_SKIRT, MODE_ART } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b04', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const still = async (t, seed = 5, o = {}) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true }); await t.game('newGame', { seed, ...o }); await t.game('pause'); await t.game('step', 241); };

// Counts what the page has alive on the table's own WebGL context: every object it makes less every one it deletes.
const countGL = () => {
  const P = WebGL2RenderingContext.prototype, live = (window.__live = {}), made = (window.__made = {});
  for (const k of ['Framebuffer', 'Texture', 'Renderbuffer', 'Buffer', 'Program', 'VertexArray']) {
    const make = P['create' + k], del = P['delete' + k], set = (live[k] = new Set()); made[k] = 0;
    P['create' + k] = function (...a) { const o = make.apply(this, a); if (this.canvas.id === 'gl') { set.add(o); made[k]++; } return o; };
    P['delete' + k] = function (o) { set.delete(o); return del.call(this, o); };
  }
};
const live = (t) => t.page.evaluate(() => Object.fromEntries(Object.entries(window.__live).map(([k, s]) => [k, s.size])));
const gfx = async (t) => (await t.state()).gfx;
// draw a few frames at a held clock, then count
const settled = async (t) => { await t.waitFrames(8); return live(t); };
const tier = async (t, name) => { const r = await t.game('act', 'tier', name); await t.waitFrames(8); return r; };

// the table's own canvas at a held moment: drawn and read in one go
const picture = (t) => t.page.evaluate(() => { const g = window.__game; g.act('clock', 900000); g.step(0); g.act('clock', 900100); g.step(0); return document.getElementById('gl').toDataURL(); });
/** The share of the canvas's pixels that differ clearly between two pictures, in the parts of the table the labels cover and over the whole of it. */
const differ = (t, a, b) => t.page.evaluate(async ([p, q]) => {
  const load = async (u) => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const [A, B] = [await load(p), await load(q)];
  if (A.width !== B.width || A.height !== B.height) return 1;
  let n = 0; for (let i = 0; i < A.data.length; i += 4) if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 30) n++;
  return n / (A.data.length / 4);
}, [a, b]);
const held = async (t) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'reduced', tipsSeen: true }); await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241); await t.waitFrames(30); };

export const lifeTests = [
  // ------------------------------------------------------------------------------------------------------ W3-P-N01
  {
    name: 'W3-P-N01 3D to flat and back keeps the one 3D table: it is there at once, at the size the page has by then, and nothing is left behind on the GPU',
    initScript: countGL,
    async run(t) {
      await still(t);
      await tier(t, 'high');
      const s0 = await t.state(), first = await settled(t);
      t.equal([s0.view, s0.tier], ['3d', 'high'], 'the 3D table');
      t.equal(s0.gfx.posts <= 2, true, 'its post chain was built once a tier: ' + s0.gfx.posts);
      for (let i = 0; i < 3; i++) {
        t.equal(await t.game('act', 'tier', '2d'), '2d:', 'the flat table');
        t.equal(await t.page.evaluate(() => [document.body.dataset.view, getComputedStyle(document.getElementById('gl')).visibility]), ['2d', 'hidden'], 'and the 3D canvas is out of sight');
        await t.waitFrames(4);
        t.equal(await t.game('act', 'tier', 'high'), '3d:high', 'back at once: the table is not built again');
        t.equal(await t.page.evaluate(() => [document.body.dataset.view, document.getElementById('boot-strip').hidden, getComputedStyle(document.getElementById('gl')).visibility]), ['3d', true, 'visible'], 'and shown, with no progress line');
      }
      const then = await settled(t);
      for (const k of Object.keys(first)) t.expect(then[k] <= first[k], `${k}: ${then[k]} alive after three rounds, ${first[k]} before`);
      // another tier on the way back and then the same one again, each time with a page that changed size while the flat table showed
      const v = t.page.viewportSize();
      for (const [dw, dh] of [[-60, -80], [0, 0]]) {
        await tier(t, '2d');
        await t.page.setViewportSize({ width: v.width + dw, height: v.height + dh });
        await t.waitFrames(4);
        t.equal(await t.game('act', 'tier', 'medium'), '3d:medium', 'a 3D tier picked from the flat table is the tier that comes');
        await t.waitFrames(6);
        const size = await t.page.evaluate(() => { const c = document.getElementById('gl'), r = document.getElementById('table').getBoundingClientRect(), k = Math.min(devicePixelRatio, 1.5); return [c.width, c.height, Math.floor(r.width * k), Math.floor(r.height * k)]; });
        t.expect(Math.abs(size[0] - size[2]) <= 1 && Math.abs(size[1] - size[3]) <= 1, 'drawn at the size the table has now: ' + size);
      }
      await shot(t, 'w3-p-n01-back');
    },
  },
  {
    name: 'W3-P-N01 the page builds its post chain once at boot, and sizing the window again adds nothing on the GPU',
    initScript: countGL,
    async run(t) {
      await t.waitIdle(30000); await t.waitFrames(6);
      t.equal((await gfx(t)).posts, 1, 'post chains built at boot');
      const first = await settled(t), v = t.page.viewportSize();
      for (const [w, h] of [[-40, -60], [0, 0], [-90, -20], [0, 0]]) { await t.page.setViewportSize({ width: v.width + w, height: v.height + h }); await t.waitFrames(6); }
      const then = await settled(t);
      t.equal((await gfx(t)).posts, 1, 'and none for a new size');
      for (const k of ['Framebuffer', 'Texture', 'Renderbuffer', 'Program']) t.expect(then[k] <= first[k], `${k}: ${then[k]} alive, ${first[k]} before`);
    },
  },
  {
    name: 'W3-P-N01 a tier picked while the 3D table is building is the one it comes in with, and the flat table picked then keeps the 3D one for later',
    viewports: ['desktop'],
    async run(t) {
      const packs = async (ms) => { await t.page.route(/assets\/models\.js/, async (r) => { await new Promise((q) => setTimeout(q, ms)); await r.continue(); }); await t.page.reload({ waitUntil: 'commit' }); await t.page.waitForFunction(() => window.__titleMs != null, null, { timeout: 8000 }); };
      await packs(1200);
      await t.game('act', 'tier', 'low');
      await t.waitIdle(30000);
      const s = await t.state();
      t.equal([s.view, s.tier], ['3d', 'low'], 'the tier picked');
      await t.game('act', 'tier', 'auto'); await t.waitFrames(4);
      await packs(1200);
      await t.game('act', 'tier', '2d');
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '2d', 'the flat table stays');
      t.equal(await t.game('act', 'tier', 'medium'), '3d:medium', 'and the 3D one that was built is there when it is asked for');
      await t.waitFrames(4);
      t.expect((await t.state()).gfx.posts <= 2, 'its post chain was built at most once for each tier it had');
    },
  },
  {
    name: 'W3-P-N01 when the system takes the WebGL context the flat table takes over and the game goes on, everything the 3D table held is let go, and the 3D table is back when the context is',
    initScript: countGL,
    async run(t) {
      await still(t);
      await tier(t, 'medium');
      const before = await settled(t);
      await t.page.evaluate(() => { const c = document.getElementById('gl'); window.__lose = c.getContext('webgl2').getExtension('WEBGL_lose_context'); c.addEventListener('webglcontextlost', (e) => { window.__kept = e.defaultPrevented; }); window.__lose.loseContext(); });
      await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 10000 });
      let s = await t.state();
      t.equal([s.view, s.scene, await t.page.evaluate(() => window.__kept)], ['2d', 'game', true], 'the flat table, the game still on, and the browser may give the context back');
      const left = await live(t);
      t.log('alive before and after the loss: ' + JSON.stringify(before) + ' ' + JSON.stringify(left));
      // what three.js itself keeps and gives no way to free: three blank framebuffers and its filter's one, four blank textures, its lookup table and its filter's, and the programs of its filter and shadow pass
      t.expect(left.Framebuffer <= 4 && left.Texture <= 6 && left.Renderbuffer === 0 && left.Buffer <= 1 && left.VertexArray <= 1 && left.Program <= 4, 'nothing of the table is kept: ' + JSON.stringify(left));
      // it plays on
      await t.game('act', 'placeBall', 254, 500, 0, 0); const tick = await t.game('step', 30);
      await t.waitFrames(6);
      t.expect((await t.game('step', 1)) === tick + 1, 'the sim runs');
      const ink = await t.page.evaluate(() => { const c = document.getElementById('c2d'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return [n, getComputedStyle(c).visibility]; });
      t.expect(ink[0] > 100 && ink[1] === 'visible', 'the flat table is drawn: ' + ink);
      await shot(t, 'w3-p-n01-lost');
      await t.game('act', 'clearBalls');   // the rebuild waits for a table with no ball loose on it
      // a tier picked meanwhile waits for the context
      t.equal(await t.game('act', 'tier', 'low'), '2d:', 'a 3D tier picked with no context leaves the flat table');
      await t.page.evaluate(() => window.__lose.restoreContext());
      await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
      s = await t.state();
      t.equal([s.view, s.tier], ['3d', 'low'], 'the 3D table is back, at the tier picked');
      await tier(t, 'medium');
      const lit = await t.page.evaluate(() => { const g = document.createElement('canvas'); g.width = 64; g.height = 96; const x = g.getContext('2d'); window.__game.step(0); x.drawImage(document.getElementById('gl'), 0, 0, 64, 96); const d = x.getImageData(0, 0, 64, 96).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] + d[i + 1] + d[i + 2]; return n; });
      t.expect(lit > 20000, 'with a picture on it: ' + lit);
      const again = await settled(t);
      for (const k of ['Framebuffer', 'Texture', 'Renderbuffer']) t.expect(again[k] <= before[k] + 4, `${k}: ${again[k]} alive after the rebuild, ${before[k]} before the loss`);
      await shot(t, 'w3-p-n01-restored');
    },
  },
  {
    name: 'W3-P-N01 a context lost while the 3D table is building does not leave a broken one, and a page that keeps losing it stays flat until a 3D tier is picked',
    viewports: ['desktop'],
    async run(t) {
      const lose = () => t.page.evaluate(() => { (window.__lose ||= document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context')).loseContext(); });
      const back = () => t.page.evaluate(() => window.__lose.restoreContext());
      const seen = (v) => t.page.waitForFunction((q) => document.body.dataset.view === q, v, { timeout: 30000 });
      await held(t); await tier(t, 'medium'); await t.reload(); await held(t);
      const was = await picture(t);
      // lost, given back, and lost again while the new table is half built
      await lose(); await seen('2d'); await back();
      await t.page.waitForFunction(() => { const q = document.getElementById('boot-strip'); return !q.hidden && parseFloat(q.style.getPropertyValue('--p')) >= 20; }, null, { timeout: 20000 });
      await lose(); await t.waitFrames(10); await back();
      await seen('3d');
      t.equal((await t.state()).tier, 'medium', 'it is built again and shown');
      const d = await differ(t, was, await picture(t));
      t.expect(d < 0.01, `as it was: ${(100 * d).toFixed(2)}% of the picture differs`);
      await lose(); await seen('2d'); await back(); await seen('3d');
      await lose(); await seen('2d'); await back();
      // the fourth loss: it does not come back by itself
      await t.waitFrames(20);
      t.equal([await t.page.evaluate(() => document.getElementById('boot-strip').hidden), (await t.state()).view], [true, '2d'], 'after a fourth loss it stays flat');
      await t.game('act', 'tier', 'low');
      await seen('3d');
      t.equal((await t.state()).tier, 'low', 'until a 3D tier is picked');
    },
  },
  {
    // W6-S6-02 (round 4): the idle slow suite timed out above with '3D view failed, using 2D' after three.js read a null shader precision. A build can
    // start on a context that is already lost when the system's lost event has not come yet (Chrome may run a finished download's task first): the
    // build fails, and the lost event that follows must still owe the rebuild. Here that event is held back at the window until the build has failed,
    // so the order is the same every run. Then a restore that lands while a rebuild is still running brings the 3D table back too.
    name: 'W6-S6-02 (W3-P-N01) a context lost or given back while the 3D table is being built brings it back: a lost event that comes after the build failed on the lost context, and a restore that lands mid-build',
    viewports: ['desktop'],
    allowConsoleErrors: true,   // the build on the lost context fails as it does on a phone; every console error is checked below
    initScript: () => { window.addEventListener('webglcontextlost', (e) => { if (window.__holdLost) { e.stopImmediatePropagation(); e.preventDefault(); window.__heldLost = (window.__heldLost || 0) + 1; } }, true); },
    async run(t) {
      const errors = []; t.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      t.page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
      const lose = () => t.page.evaluate(() => { (window.__lose ||= document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context')).loseContext(); });
      const back = () => t.page.evaluate(() => window.__lose.restoreContext());
      const seen = (v) => t.page.waitForFunction((q) => document.body.dataset.view === q, v, { timeout: 30000 });
      const building = () => t.page.evaluate(() => !document.getElementById('boot-strip').hidden);
      await held(t); await tier(t, 'medium');
      // (1) lost: the flat table. The context is given back and the rebuild starts; the moment it has started, the context is lost again and its
      // event held, so the rebuild finds its context lost (W7-B06-hotfix: it is not built on, quietly; before, it made its renderer there and failed)
      await lose(); await seen('2d');
      const met0 = (await t.game('glInfo')).met, err0 = errors.length;
      await t.page.evaluate(() => { document.getElementById('gl').addEventListener('webglcontextrestored', () => { window.__holdLost = true; window.__lose.loseContext(); }, { once: true }); window.__lose.restoreContext(); });
      await t.page.waitForFunction(() => window.__heldLost === 1 && document.getElementById('boot-strip').hidden, null, { timeout: 30000 });
      t.equal((await t.state()).view, '2d', 'the rebuild on the lost context did not show a broken table');
      // W7-B06-hotfix (ruling 39/97): was `errors.some(/3D view failed/)` ('and it failed, as it does on a phone'); the build now checks the context first
      t.equal([(await t.game('glInfo')).met - met0, errors.slice(err0)], [1, []], 'and it found the context lost and was not built on it, with no console error');
      // the system's lost event comes now, after the failure; then the context is given back
      await t.page.evaluate(() => { window.__holdLost = false; document.getElementById('gl').dispatchEvent(new Event('webglcontextlost', { cancelable: true })); });
      await back();
      await seen('3d');
      t.equal((await t.state()).tier, 'medium', 'the 3D table is back when the context is, at its tier');
      // (2) on a fresh page (the losses are counted per page): lost, given back, lost again while the rebuild runs, and given back while it is still
      // running. A ball held still on the table (the sim paused) holds the rebuild at its gate (whenQuiet), so it is still running when the context comes back.
      await t.reload(); await held(t);
      await lose(); await seen('2d');
      await t.game('act', 'placeBall', 254, 500, 0, 0);
      await back();
      await t.page.waitForFunction(() => !document.getElementById('boot-strip').hidden, null, { timeout: 20000 });
      await t.waitFrames(10);
      await lose(); await t.waitFrames(10);
      await back(); await t.waitFrames(10);
      t.expect(await building(), 'the context was given back while the rebuild was still running');
      await t.game('act', 'clearBalls');
      await seen('3d');
      t.equal((await t.state()).tier, 'medium', 'and the 3D table is back');
      const stray = errors.filter((e) => !/3D view failed|THREE\.WebGLRenderer|precision|context lost|CONTEXT_LOST/i.test(e));
      t.equal(stray, [], 'no console error but the lost context\'s');
      t.log('console errors (all from the lost context): ' + errors.length);
    },
  },
];

const SIZES = { high: { pf: 1044, label: 1044, cube: 256, shadow: 2048 }, medium: { pf: 1044, label: 940, cube: 128, shadow: 1024 }, low: { pf: 835, label: 679, cube: 128, shadow: 0 } };
const STEAM = { high: 220, medium: 120, low: 24 };

export const tierTests = [
  // ------------------------------------------------------------------------------------------------------ W3-S5-02
  {
    name: 'W3-S5-02 (ruling 20) after a change of tier the table, its lettering included, is the picture a page opened at that tier has',
    async run(t) {
      await held(t);
      const now = {};
      for (const name of ['high', 'medium', 'low', 'high']) { await tier(t, name); now[name] = await picture(t); if (name === 'medium') await shot(t, 'w3-s5-02-high-to-medium'); }
      for (const name of ['medium', 'low', 'high']) {
        await t.game('act', 'tier', name);
        await t.reload(); await held(t);
        t.equal((await t.state()).tier, name, 'opened at');
        const fresh = await picture(t), d = await differ(t, now[name], fresh);
        if (name === 'medium') await shot(t, 'w3-s5-02-medium-fresh');
        t.expect(d < 0.002, `${name}: ${(100 * d).toFixed(3)}% of the picture differs from a fresh page's`);
      }
    },
  },
  {
    name: 'W3-S5-02 each tier has its own painting, lettering, reflection, shadow map and steam, whatever tier the page opened at, and going round the tiers leaves nothing behind on the GPU',
    initScript: countGL,
    async run(t) {
      await still(t);
      const counts = {};
      for (const name of ['low', 'high', 'medium', 'high', 'low', 'medium', 'high', 'low', 'high', 'medium', 'low']) {
        await tier(t, name);
        const g = await gfx(t), { steam, ...buffers } = g.buffers;
        t.equal(buffers, SIZES[name], name + ': widths (px) of the painting, the lettering, the reflection and the shadow map');
        t.equal(steam, 220, name + ': room for the most steam any tier shows');
        t.expect(g.steam.shown === Math.ceil(STEAM[name] * 0.55), `${name}: ${g.steam.shown} particles at 100 F`);
        const l = await settled(t);
        if (!counts[name]) counts[name] = l;
        else for (const k of ['Framebuffer', 'Renderbuffer', 'Texture', 'Buffer']) t.expect(l[k] <= counts[name][k] + (k === 'Texture' ? 1 : 0), `${name}: ${k} ${l[k]} alive, ${counts[name][k]} the first time`);
      }
      t.log(JSON.stringify(counts));
      // one change of tier is one post chain
      const p0 = (await gfx(t)).posts; await tier(t, 'medium');
      t.equal((await gfx(t)).posts - p0, 1, 'post chains built for one change of tier');
    },
  },
  {
    name: 'W3-S5-02 the steam has its own seeded randomness: the same page is the same steam; in play the painting waits for a quiet table before it changes with the tier',
    viewports: ['desktop'],
    async run(t) {
      const run = async () => {
        await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true });
        return t.page.evaluate(() => { const g = window.__game; g.newGame({ seed: 5 }); g.pause(); g.act('tier', 'high'); return g.glowInfo().at.length; });
      };
      t.equal(await run(), 660, 'numbers for 220 particles');
      const src = read('src', 'js', 'gfx', 'view3d.js');
      t.expect(!/Math\.random/.test(src) && /steamRnd = mulberry32\(/.test(src), 'nothing in the 3D view draws from Math.random');
      t.equal(await t.page.evaluate(() => Object.keys(window).filter((k) => /^__pb/.test(k))), [], 'and it keeps nothing on the page: window.__pb*');
      // a loose ball: the old painting stays, and goes at the next quiet moment
      await t.game('act', 'placeBall', 254, 600, 0, 0); await t.game('act', 'tier', 'low'); await t.waitFrames(6);   // high and medium have the same painting since W3-S4-03
      let b = (await gfx(t)).buffers;
      t.equal([b.pf, b.shadow], [SIZES.high.pf, SIZES.low.shadow], 'with a ball loose the painting is still the sharper one, and the rest is the new tier\'s');
      await t.game('act', 'clearBalls'); await t.waitFrames(4);
      b = (await gfx(t)).buffers;
      t.equal(b.pf, SIZES.low.pf, 'and it changes when no ball is');
    },
  },
  {
    name: 'W3-S5-02 the baked room light keeps one target, the dark floor has its own shader key, and drawing a frame makes no vector, quaternion or colour of its own',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      const bake = src.indexOf('pmrem.fromScene('), free = src.indexOf('pmrem.dispose()');
      t.expect(bake > 0 && free > bake && src.slice(bake, free).split('\n').length <= 3, 'the PMREM generator is let go as soon as it has baked');
      t.expect(/pfMat\.customProgramCacheKey = pfLow\.customProgramCacheKey = \(\) => 'pf-dark';/.test(src), 'the key');
      const at = src.indexOf('    draw(G, alpha, lampOn, interp, o) {'), body = src.slice(at, src.indexOf('\n  return view;\n', at));
      t.expect(at > 0 && body.length > 8000, 'the draw function');
      t.equal(body.match(/new THREE\.\w+|\.clone\(\)/g), null, 'things made in a frame');
      const calls = [...body.matchAll(/(?<![\w.])P\(/g)].map((m) => { let d = 0, args = 1, i = m.index + 1; do { const c = body[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 1) args++; i++; } while (d); return args; });
      t.expect(calls.length >= 5 && calls.every((n) => n === 4), 'every point is written to a vector that is there: arguments of P in draw ' + calls);
      for (const fn of ['function cssPerMm(', 'function nameFlash(']) { const i = src.indexOf(fn), s = src.slice(i, src.indexOf('\n  }', i) < 0 ? i + 400 : Math.max(src.indexOf('\n', i), src.indexOf('\n  }', i))); t.expect(!/new THREE/.test(fn === 'function cssPerMm(' ? src.slice(i, src.indexOf('\n', i)) : s), fn + ' makes none either'); }
    },
  },
];

// the sizes of a WebP from its own bytes
function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; }
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
}
const artPack = (file, sym) => Object.fromEntries(Object.entries(JSON.parse(new RegExp(`window\\.${sym} = (\\{.*\\});`).exec(fs.readFileSync(file, 'utf8'))[1])).map(([k, v]) => [k, Buffer.from(v.split(',')[1], 'base64')]));
const artOf = (dir) => {
  const flat = artPack(path.join(dir, 'assets', 'art.js'), '__PB_ART');
  const lazy = artPack(path.join(dir, 'assets', 'art3d.js'), '__PB_ART3D');
  const overlap = Object.keys(flat).filter((k) => k in lazy);
  if (overlap.length) throw new Error('art.js and art3d.js overlap: ' + overlap.join(', '));
  return { ...flat, ...lazy };
};

export const artTests = [
  // ------------------------------------------------------------------------------------------------------ W3-P-N03
  {
    name: 'W3-P-N03 every painting is archived in art-src/packed as it ships, and assets/ holds only the packs',
    node: true,
    async run(t) {
      const items = JSON.parse(read('art-src', 'art.json')).items, art = artOf(GAME);
      for (const it of items) t.expect(fs.existsSync(path.join(GAME, 'art-src', 'packed', it.name + '.webp')), it.name + ' is archived');
      for (const [k, b] of Object.entries(art)) t.equal(webpSize(b), (({ w, h }) => [w, h])(items.find((i) => i.name === k)), k + ': its size is the one art.json asks for');
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/');
      const ignored = (() => { try { return execFileSync('git', ['check-ignore', 'art-src/packed/backglass.webp'], { cwd: GAME, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } })();
      t.equal(ignored, '', 'the archive is not git-ignored');
    },
  },
  {
    name: 'W3-P-N03 build-art.mjs rebuilds the art pack that ships from a clean checkout with no raw paintings, resizes from the archive, takes a raw painting when there is one, and fails if both are missing',
    node: true,
    async run(t) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2-b04-art-'));
      const build = (...a) => { try { return { code: 0, out: execFileSync(process.execPath, ['tools/build-art.mjs', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { code: e.status, out: (e.stdout || '') + (e.stderr || '') }; } };
      const at = (...p) => path.join(dir, ...p), link = at('shared', 'test-harness', 'node_modules');
      try {
        for (const d of ['tools', 'shared/test-harness', 'assets', 'art-src/packed']) fs.mkdirSync(at(d), { recursive: true });
        for (const f of ['tools/build-art.mjs', 'shared/test-harness/art-pack.mjs', 'art-src/art.json', 'package.json', ...fs.readdirSync(path.join(GAME, 'art-src', 'packed')).map((n) => 'art-src/packed/' + n)]) fs.copyFileSync(path.join(GAME, f), at(f));
        fs.symlinkSync(path.join(GAME, 'shared', 'test-harness', 'node_modules'), link, 'junction');
        // a clean checkout: no PNG, not even an old pack
        let r = build();
        t.equal(r.code, 0, 'exit code: ' + r.out.slice(-300));
        const same = (a, b) => fs.readFileSync(a, 'utf8').replace(/\r/g, '') === fs.readFileSync(b, 'utf8').replace(/\r/g, '');
        t.expect(same(at('assets', 'art.js'), path.join(GAME, 'assets', 'art.js')), 'the flat art pack it makes is the one that ships');
        t.expect(same(at('assets', 'art3d.js'), path.join(GAME, 'assets', 'art3d.js')), 'the deferred 3D art pack it makes is the one that ships');
        t.expect(same(at('assets', 'manifest.json'), path.join(GAME, 'assets', 'manifest.json')), 'and its manifest');
        t.equal(fs.readdirSync(at('assets')).sort(), ['art.js', 'art3d.js', 'manifest.json'], 'nothing else is put in assets/');
        // a smaller size asked for is made from the archive, and the archive stays as it was
        const spec = JSON.parse(fs.readFileSync(at('art-src', 'art.json'), 'utf8')), one = spec.items.find((i) => i.name === 'pf-full'), before = artOf(dir), kept = fs.readFileSync(at('art-src', 'packed', 'pf-full.webp'));
        Object.assign(one, { w: 320, h: 675 }); fs.writeFileSync(at('art-src', 'art.json'), JSON.stringify(spec));
        r = build('--only', 'pf-full');
        const after = artOf(dir);
        t.equal([r.code, webpSize(after['pf-full'])], [0, [320, 675]], 'resized');
        delete one.crop; fs.writeFileSync(at('art-src', 'art.json'), JSON.stringify(spec)); build('--only', 'pf-full');
        t.expect(artOf(dir)['pf-full'].equals(after['pf-full']), 'the archive is cropped already: the crop of the raw painting is not applied to it again');
        t.expect(kept.equals(fs.readFileSync(at('art-src', 'packed', 'pf-full.webp'))), 'the archive is untouched');
        t.expect(Object.keys(before).length === Object.keys(after).length && Object.keys(before).every((k) => k === 'pf-full' || before[k].equals(after[k])), '--only leaves the others as they are');
        // a raw painting beats the archive (any picture will do: one of the archive's under another name)
        fs.copyFileSync(at('art-src', 'packed', 'pf-derby.webp'), at('art-src', spec.items.find((i) => i.name === 'pf-tub').src));
        r = build('--only', 'pf-tub');
        t.expect(r.code === 0 && /packed +pf-tub .*KB\s*$/m.test(r.out) && !artOf(dir)['pf-tub'].equals(before['pf-tub']), 'the raw painting is used: ' + r.out.slice(0, 120));
        fs.rmSync(at('art-src', 'packed', 'pf-raid.webp'));
        r = build();
        t.expect(r.code !== 0 && /missing +pf-raid/.test(r.out), 'with neither it says so and fails: ' + r.code);
      } finally { try { fs.rmdirSync(link); } catch { try { fs.unlinkSync(link); } catch { /* not made */ } } fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
];

/** A model in art-src/models: its nodes, each with its parts (material, uv or not, points [x, y, z] in mm, z up, and uvs). */
function model(name) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const vec = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { VEC2: 2, VEC3: 3 }[a.type]; return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin.readFloatLE((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || 4 * k) + 4 * c))); };
  const nodes = Object.fromEntries(j.nodes.filter((q) => q.mesh != null).map((q) => [q.name, { at: q.translation || [0, 0, 0], parts: j.meshes[q.mesh].primitives.map((p) => ({ mat: j.materials[p.material].name, pts: vec(p.attributes.POSITION).map(([x, y, z]) => { const t = q.translation || [0, 0, 0]; return [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]; }), uv: p.attributes.TEXCOORD_0 == null ? null : vec(p.attributes.TEXCOORD_0) })) }]));
  const span = (pts) => [0, 1, 2].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
  return { nodes, span: (...names) => span((names.length ? names : Object.keys(nodes)).flatMap((q) => nodes[q].parts.flatMap((p) => p.pts))) };
}
const near = (a, b, e) => Math.abs(a - b) <= e;

export const rigTests = [
  // ------------------------------------------------------------------------------------------------------ W3-S5-01
  {
    name: 'W3-S5-01 the flipper model is the bat the ball meets, to its tip and its heel, and its body carries a flat picture from above; every part that wears a picture has its UVs',
    node: true,
    async run(t) {
      const f = T.flippers[0], m = model('flipper'), [x, y, z] = m.span();
      t.expect(near(x[0], -f.r0, 0.02) && near(x[1], f.len + f.r1, 0.02) && near(y[0], -f.r0, 0.03) && near(y[1], f.r0, 0.03) && near(z[0], 0, 0.001), `the model ${[x, y, z].map((q) => q.map((v) => v.toFixed(2)).join(' to '))}; the bat -${f.r0} to ${f.len + f.r1}, ${f.r0} either side`);
      const body = m.nodes.flipper.parts.find((p) => p.mat === 'flipper_body'), rubber = m.nodes.flipper.parts.find((p) => p.mat === 'flipper_rubber');
      // its outline is the physics outline: every point of the rubber inside the capsule of the two circles, and its edge on it
      const inside = (px, py) => { const b = (f.r0 - f.r1) / f.len, a = Math.sqrt(1 - b * b), yy = Math.abs(py), k = a * px - b * yy; return k < 0 ? Math.hypot(px, yy) - f.r0 : k > a * f.len ? Math.hypot(px - f.len, yy) - f.r1 : a * yy + b * px - f.r0; };
      const out = Math.max(...rubber.pts.map((p) => inside(p[0], p[1])));
      t.expect(out < 0.02 && out > -0.1, 'the rubber\'s edge is the bat\'s: ' + out.toFixed(3) + ' mm');
      t.expect(!!body.uv, 'the body has UVs');
      const sx = [Math.min(...body.pts.map((p) => p[0])), Math.max(...body.pts.map((p) => p[0]))], sy = [Math.min(...body.pts.map((p) => p[1])), Math.max(...body.pts.map((p) => p[1]))];
      t.expect(body.pts.every((p, i) => near(body.uv[i][0], (p[0] - sx[0]) / (sx[1] - sx[0]), 0.002) && near(1 - body.uv[i][1], (p[1] - sy[0]) / (sy[1] - sy[0]), 0.005)), 'a flat projection from above that fills 0 to 1');
      for (const [name, part] of [['bumper', 'bumper_cap'], ['spinner', 'spinner_plate'], ['vapors', 'sign_panel']]) t.expect(Object.values(model(name).nodes).some((q) => q.parts.some((p) => p.mat === part && p.uv)), part + ' has UVs');
      const toys = read('art-src', 'blender', 'toys.py');
      t.expect(/'flipper': 'flipper_body'/.test(toys) && /sys\.exit\(1\)/.test(toys), 'toys.py checks it and fails without it');
    },
  },
  {
    name: 'W3-S5-01 in the game the flippers are drawn at one scale, reach as far as they play and no further, and each has the lettering that reads its way up',
    async run(t) {
      await still(t);
      const f = (await t.game('hardwareInfo')).flippers;
      t.equal(f.map((q) => q.scale.map((v) => +v.toFixed(3))), [[1000, 1000, 1000], [1000, 1000, 1000]], 'scale');
      t.equal(f.map((q) => q.decal), ['L', 'R'], 'lettering');
      for (const F of T.flippers) {
        const at = (d, e = 0.7) => { const px = F.x + Math.cos(F.rest) * d, py = F.y + Math.sin(F.rest) * d; return t.game('solidPoints', [px - e, py - e, 2], [px + e, py + e, 9]); };
        t.expect(await at(F.len + F.r1 - 0.4) > 0 && await at(F.len + F.r1 + 1.6) === 0, F.side + ': the tip\'s edge');
        t.expect(await at(-F.r0 + 0.4) > 0 && await at(-F.r0 - 1.6) === 0, F.side + ': the heel');
      }
      await shot(t, 'w3-s5-01-flippers');
      for (const [side, x] of [['l', 185], ['r', 300]]) { await t.game('act', 'camera', { x, y: 105, dist: 190, pitch: 0.32, yaw: 0 }); await t.waitFrames(3); await shot(t, 'w3-s5-01-flipper-' + side); }
    },
  },
];
const bumperTests = [
  {
    name: 'W3-S5-01 a pop bumper is two parts, and a hit pulls only its skirt down: the base and cap stay where they are bolted and nothing goes under the floor',
    async run(t) {
      const m = model('bumper'), still0 = m.span('bumper_static'), sk = m.span('bumper_skirt');
      t.equal(Object.keys(m.nodes).sort(), ['bumper_skirt', 'bumper_static'], 'nodes');
      t.equal(m.nodes.bumper_skirt.parts.map((p) => p.mat), ['chrome'], 'the skirt');
      t.equal(m.nodes.bumper_static.parts.map((p) => p.mat).sort(), ['bumper_base', 'bumper_body', 'bumper_cap'], 'and the rest');
      t.expect(near(still0[2][0], 0, 0.001) && near(still0[2][1], 32, 0.01) && near(still0[0][1], 26, 0.01) && sk[2][0] - BUMPER_SKIRT.drop >= 0.4, 'the same toy as it was, and the skirt has room over the floor: ' + JSON.stringify([still0, sk]));
      await still(t);
      const all = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600000); g.step(0); const rest = g.bumperInfo(); g.act('switch', 'bumper2'); g.step(2); g.step(0); const hit = g.bumperInfo(); g.act('clock', 600130); g.step(0); const mid = g.bumperInfo(); g.act('clock', 600400); g.step(0); return { rest, hit, mid, then: g.bumperInfo() }; });
      for (const [k, list] of Object.entries(all)) list.forEach((b, i) => {
        t.expect(b.toy === 0 && b.still.every((v) => v === 0), `${k}, bumper ${i + 1}: the toy stands where it is bolted`);
        t.expect(b.low >= -0.01, `${k}, bumper ${i + 1}: nothing under the floor: ${b.low.toFixed(2)}`);
      });
      t.expect(all.rest.every((b) => b.skirt === 0) && all.then.every((b) => b.skirt === 0), 'the skirts are up before and after');
      const scale = T.circles.find((c) => c.kind === K.BUMPER).r / 25;
      t.expect(near(all.hit[1].skirt, -BUMPER_SKIRT.drop * scale, 0.01) && all.hit[0].skirt === 0 && all.hit[2].skirt === 0, 'the skirt of the one that was hit is down ' + all.hit.map((b) => b.skirt.toFixed(2)));
      t.expect(all.mid[1].skirt < 0 && all.mid[1].skirt > all.hit[1].skirt, 'and comes back up: ' + all.mid[1].skirt.toFixed(2));
      await t.page.evaluate(() => { const g = window.__game; g.act('clock', 700000); g.act('switch', 'bumper2'); g.step(2); g.act('camera', { x: 150, y: 890, dist: 330, pitch: 0.9, yaw: 0 }); g.step(0); });
      await shot(t, 'w3-s5-01-bumper-hit');
    },
  },
];
rigTests.push(...bumperTests);
const towerTests = [
  {
    name: 'W3-S5-01 the Mountain Tower is a base, three sections of mast, a deck and a beacon at their own size: at every level the sections stand in one another with no gap, never under the floor, and no taller than 105 mm',
    node: true,
    async run(t) {
      const m = model('tower'), mast = ['tower_mast1', 'tower_mast2', 'tower_mast3'];
      t.equal(Object.keys(m.nodes).sort(), ['tower_base', 'tower_beacon', 'tower_deck', ...mast], 'nodes');
      t.equal(TOYS.tower.scale, [1000, 1000, 1000], 'it is placed at one scale');
      const all = m.span();
      t.expect(near(all[2][0], 0, 0.01) && all[2][1] <= 105.01 && all[2][1] > 104 && all[0][1] < 18, 'its size: ' + JSON.stringify(all));
      const sp = Object.fromEntries(Object.keys(m.nodes).map((k) => [k, m.span(k)]));
      for (const [a, b] of [['tower_base', mast[0]], [mast[0], mast[1]], [mast[1], mast[2]]]) t.expect(sp[b][0][1] < sp[a][0][1] && sp[b][1][1] < sp[a][1][1], b + ' is slimmer than ' + a + ', so it nests');
      t.expect(near(m.nodes.tower_deck.at[1] * 1000, sp.tower_deck[2][0], 0.01), 'the deck turns and grows about its own foot');
      t.equal(towerDrops(3), [0, 0, 0], 'level 3 is its full height');
      const height = [];
      for (let lv = 0; lv <= 3.001; lv += 0.25) {
        const d = towerDrops(lv), at = (k) => sp[k][2].map((v) => v - (k === 'tower_base' ? 0 : d[Math.min(2, [...mast, 'tower_deck', 'tower_beacon'].indexOf(k))]));
        const chain = ['tower_base', ...mast, 'tower_deck', 'tower_beacon'].map(at);
        chain.forEach(([lo, hi], i) => { t.expect(lo >= -0.001, 'level ' + lv + ': nothing under the floor: ' + lo.toFixed(2)); if (i) t.expect(lo <= chain[i - 1][1] + 0.01 && hi >= chain[i - 1][1] - 3, `level ${lv}: part ${i} starts inside the one below and ends no lower: ${lo.toFixed(1)} to ${hi.toFixed(1)} over ${chain[i - 1][1].toFixed(1)}`); });
        if (Number.isInteger(lv)) height.push(Math.max(...chain.map((c) => c[1])));
      }
      t.expect(height.every((h, i) => !i || near(h - height[i - 1], 16, 0.01)), 'a section of 16 mm a level: ' + height.map((h) => h.toFixed(1)));
    },
  },
  {
    name: 'W3-S5-01 in the game the tower rises a section a level, is never stretched, and its beacon lights with it; reduced motion goes straight there',
    async run(t) {
      await still(t);
      const set = async (lv) => { await t.game('setState', { features: { towerLevel: lv } }); await t.page.waitForFunction((want) => Math.abs(window.__game.modeInfo().tower.level - want) < 0.003, lv, { timeout: 15000 }); await t.waitFrames(2); return (await t.game('modeInfo')).tower; };
      const list = [];
      for (const lv of [0, 1, 2, 3]) {
        const i = await set(lv); list.push(i);
        t.expect(i.scales.every(([a, b, c]) => near(a, b, 1e-6) && near(b, c, 1e-6)), 'level ' + lv + ': the same scale every way: ' + JSON.stringify(i.scales));
        t.expect(i.scales.slice(0, 4).every(([a], k) => near(a, k ? 1 : 1000, 1e-6)) && near(i.scales[4][0], MODE_ART.towerDeck[lv], 0.002), 'level ' + lv + ': the lattice at its own size, the deck a little smaller below level 3');
        const d = towerDrops(lv); t.expect([...d, d[2], d[2]].every((v, k) => near(i.down[k], v, 0.06)), 'level ' + lv + ': sections, deck and beacon down ' + i.down);
        t.expect(i.low > -0.05, 'level ' + lv + ': nothing under the floor: ' + i.low);
        await t.game('act', 'camera', { x: 460, y: 500, z: 40, dist: 420, pitch: 0.75, yaw: -0.3 }); await t.waitFrames(3); await shot(t, 'w3-s5-01-tower-' + lv); await t.game('act', 'camera', 'full');
      }
      t.expect(list.every((q, i) => !i || (q.height > list[i - 1].height + 12 && q.beacon[0] > list[i - 1].beacon[0])), 'taller and its beacon brighter at each level: ' + list.map((q) => q.height + '/' + q.beacon[0].toFixed(2)));
      t.expect(near(list[0].beacon[0], 0, 0.01) && list[3].beacon[0] > 2 && list[3].height < 106, 'dark at 0, shining at 3');
      await t.game('applySettings', { motion: 'reduced' }); await t.game('setState', { features: { towerLevel: 1 } }); await t.waitFrames(4);
      const r = (await t.game('modeInfo')).tower;
      t.expect(near(r.level, 1, 0.001) && near(r.down[2], towerDrops(1)[2], 0.01), 'reduced motion: at its level at once');
    },
  },
];
rigTests.push(...towerTests);

export const tests = [...lifeTests, ...tierTests, ...artTests, ...rigTests];
