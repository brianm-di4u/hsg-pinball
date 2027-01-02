// Pipeline wave 4, batch W4-B10: WF-3 modular economy. W3-S4-04: once the 3D table is built the page lets go of what it no longer reads: the parsed
// models and the model pack's text, and every painting of the art pack but the two the flat table and the backglass read. A table built again after
// a lost context downloads the model pack again and draws the paintings it decoded. (Its other two parts are on the branch already: three-entry.js
// pruned in e31ceb0, one GLTFLoader for every model in 207c371.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODE_ART } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const MODELS = Object.keys(JSON.parse(/window\.__PB_MODELS = (\{.*\});/.exec(read('assets', 'models.js'))[1])).length;
const PAINTINGS = [...new Set(Object.values(MODE_ART.map))].sort();   // the mode paintings the 3D table draws
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w4-b10', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const seen = (t, v) => t.page.waitForFunction((q) => document.body.dataset.view === q && document.getElementById('boot-strip').hidden, v, { timeout: 30000 });
/** What the page still holds of the packs, and what the 3D table has of them. */
const held = (t) => t.page.evaluate(() => {
  const s = window.__game.getState(), a = window.__game.artInfo();
  return { models: window.__PB_MODELS === null ? null : Object.keys(window.__PB_MODELS || {}).length, art: Object.keys(window.__PB_ART || {}).sort(),
    art3d: window.__PB_ART3D === null ? null : Object.keys(window.__PB_ART3D || {}).sort(),
    toys: s.gfx && s.gfx.toys ? s.gfx.toys.models : -1, drawn: a ? Object.keys(a).sort() : null };
});
/** How many times the page asked for each pack (a script element each time it is loaded). */
const asked = (t) => t.page.evaluate(() => Object.fromEntries(['art.js', 'art3d.js', 'models.js'].map((f) => [f, document.querySelectorAll(`script[src$="/${f}"]`).length])));

export const tests = [
  {
    name: 'W3-S4-04 the paintings the page keeps after the 3D table is built are exactly those the flat table and the backglass read',
    node: true,
    async run(t) {
      const keep = JSON.parse(/const FLAT_ART = (\[[^\]]*\]);/.exec(read('src', 'js', 'gfx', 'view3d.js'))[1].replace(/'/g, '"')).sort();
      const reads = new Set();
      const files = fs.readdirSync(path.join(GAME, 'src', 'js'), { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => f.endsWith('.js') && f !== 'gfx/view3d.js');
      t.expect(files.includes('main.js') && files.includes('gfx/view2d.js'), 'the page\'s scripts are read: ' + files.length);
      for (const f of files) for (const m of read('src', 'js', f).matchAll(/__PB_ART(?:\.([\w$]+)|\[\s*'([^']+)'\s*\])/g)) reads.add(m[1] || m[2]);
      t.equal(keep, ['backglass', 'pf-full'], 'view3d.js keeps the flat table\'s painting and the backglass');
      t.equal([...reads].sort(), keep, 'and that is every painting the rest of the page reads from the art pack');
      t.expect(/letGoOfPacks\(\);/.test(read('src', 'js', 'gfx', 'view3d.js')), 'the 3D table lets go of the packs once its toys are placed');
    },
  },
  {
    name: 'W3-S4-04 once the 3D table is built the page holds no model pack, only the flat table\'s paintings, and the table has every model and mode painting; the flat table keeps its painting',
    async run(t) {
      await seen(t, '3d');
      const h = await held(t);
      t.log('after the build: ' + JSON.stringify(h));
      t.equal(h.models, null, 'the model pack is let go');
      t.equal(h.art, ['backglass', 'pf-full'], 'the art pack keeps the flat table\'s painting and the backglass only');
      t.equal(h.art3d, null, 'the deferred 3D art pack is let go');
      t.equal(h.toys, MODELS, `the table placed all ${MODELS} models`);
      t.equal(h.drawn, PAINTINGS, 'and draws every mode painting');
      t.equal(await asked(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 1 }, 'each pack downloaded once');
      await shot(t, 'w3-s4-04-3d');
      // the flat table still has its painting to draw: a page switched to it paints the floor from pf-full
      await t.game('applySettings', { tier: '2d' }); await seen(t, '2d'); await t.waitFrames(6);
      const floor = await t.page.evaluate(() => { const c = document.getElementById('c2d'), g = c.getContext('2d'), d = g.getImageData(0, Math.round(c.height * 0.55), c.width, Math.round(c.height * 0.2)).data, seen = new Set(); for (let i = 0; i < d.length; i += 64) seen.add((d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4)); return seen.size; });
      t.expect(floor > 60, `the flat table's floor is painted, not flat colour: ${floor} colours`);
      await shot(t, 'w3-s4-04-flat');
      await t.game('applySettings', { tier: 'high' }); await seen(t, '3d');
      t.equal((await held(t)).toys, MODELS, 'and back in 3D it is the same table');
      t.equal(await asked(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 1 }, 'with nothing downloaded again');
    },
  },
  {
    name: 'W3-S4-04 a 3D table built again after a lost context downloads the model pack again, draws every model and mode painting as before, and lets go of the pack again',
    viewports: ['desktop'],
    async run(t) {
      await seen(t, '3d');
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true }); await t.game('newGame', { seed: 5 }); await t.game('pause');
      const before = await held(t);
      await t.page.evaluate(() => { window.__lose = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext(); });
      await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 10000 });
      await t.page.evaluate(() => window.__lose.restoreContext());
      await seen(t, '3d');
      const after = await held(t);
      t.log('before the loss ' + JSON.stringify(before) + ', after the rebuild ' + JSON.stringify(after));
      t.equal(after.toys, MODELS, `the rebuilt table placed all ${MODELS} models`);
      t.equal(after.drawn, before.drawn, 'and draws the same mode paintings');
      t.equal(after.drawn, PAINTINGS, 'all of them');
      t.equal([after.models, after.art, after.art3d], [null, ['backglass', 'pf-full'], null], 'and the page lets go of the packs again');
      t.equal(await asked(t), { 'art.js': 1, 'art3d.js': 1, 'models.js': 2 }, 'the model pack was downloaded again, the art packs were not');
      await shot(t, 'w3-s4-04-rebuilt');
    },
  },
];
