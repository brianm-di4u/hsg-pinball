// Pipeline wave 2, batch W2-B04: the 3D table's life on the GPU, and the pipeline behind its art and toys. W3-P-N01: one 3D table, kept while the flat
// one shows, and a lost WebGL context falls back to the flat one. W3-S5-02: a change of tier leaves nothing behind and nothing frozen, the lettering
// included (ruling 20). W3-P-N03: the art packs rebuild from the repo alone. W3-S5-01: the flippers, bumpers and tower are rigged as they play.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
];

const SIZES = { high: { pf: 1931, label: 1566, cube: 256, shadow: 2048 }, medium: { pf: 1148, label: 940, cube: 128, shadow: 1024 }, low: { pf: 835, label: 679, cube: 128, shadow: 0 } };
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
      await t.game('act', 'placeBall', 254, 600, 0, 0); await t.game('act', 'tier', 'medium'); await t.waitFrames(6);
      let b = (await gfx(t)).buffers;
      t.equal([b.pf, b.shadow], [SIZES.high.pf, SIZES.medium.shadow], 'with a ball loose the painting is still the sharper one, and the rest is the new tier\'s');
      await t.game('act', 'clearBalls'); await t.waitFrames(4);
      b = (await gfx(t)).buffers;
      t.equal(b.pf, SIZES.medium.pf, 'and it changes when no ball is');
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

export const tests = [...lifeTests, ...tierTests];
