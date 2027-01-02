// Pipeline wave 2, batch W2-B05 (W3-S5-03): the flat table downloads nothing it does not draw, the model and page packers refuse what is broken or
// stale, and one command (npm run verify) holds every headless check, on a pull request too.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');

/** How many times the page has asked for each of its packs, as scripts on the page or as downloads (a second script of a file it holds need not be one). */
const asked = (t) => t.page.evaluate(() => Object.fromEntries(['art.js', 'art3d.js', 'models.js', 'three-r186.min.js'].map((f) => [f, Math.max(document.querySelectorAll(`script[src$="/${f}"]`).length, performance.getEntriesByType('resource').filter((e) => e.name.endsWith('/' + f)).length)])));
const FLAT = { 'art.js': 1, 'art3d.js': 0, 'models.js': 0, 'three-r186.min.js': 0 }, ALL = { 'art.js': 1, 'art3d.js': 1, 'models.js': 1, 'three-r186.min.js': 1 };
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
      let give; const held = new Promise((res) => { give = res; });
      await t.page.route(/\/assets\/models\.js$/, async (route) => { await held; await route.continue(); });
      await t.game('applySettings', { tier: 'high' });
      await t.page.waitForFunction(() => !!window.THREE && !!window.__PB_ART3D, null, { timeout: 20000 }); await t.waitFrames(60);
      t.equal(await t.page.evaluate(() => [document.body.dataset.view, document.getElementById('boot-strip').hidden, document.getElementById('boot-strip').style.getPropertyValue('--p')]), ['2d', false, '38%'], 'art.js, art3d.js and three.js are here and the models are not: the flat table, the line at three of four packs, and nothing being built');
      give();
      await seen(t, '3d');
      t.equal(await asked(t), ALL, 'picked: each is downloaded once');
      t.equal((await t.state()).gfx.toys.models, 14, 'every model, placed on the table (W3-S4-04: the page lets go of the pack text once they are)');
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
      t.equal((await t.state()).gfx.toys.models, 14, 'this time with its models, placed on the table (W3-S4-04)');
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

const PACK = ['tools/pack-models.mjs', 'art-src/models', 'src/js', 'assets/models.js'], pack = (args, change) => inCopy(PACK, 'tools/pack-models.mjs', args, change);
export const packTests = [
  {
    name: 'W3-S5-03 the model pack is refused, and left as it was, when a model is missing, unplaced, unpaintable, jointless or too much',
    node: true,
    async run(t) {
      const ships = read('assets', 'models.js');
      const ok = pack([], () => {});
      t.expect(ok.code === 0 && ok.keep === ships, 'as committed it packs, to the byte: ' + ok.out);
      const BREAKS = {
        'no model': [(d) => fs.rmSync(path.join(d, 'art-src', 'models', 'bh_ozark.glb')), /bh_ozark: the game places it and there is no/],
        'a model nothing places': [(d) => fs.copyFileSync(path.join(d, 'art-src', 'models', 'spinner.glb'), path.join(d, 'art-src', 'models', 'gazebo.glb')), /gazebo: nothing in view3d\.js places it/],
        'no node': [(d) => reGlb(d, 'bumper', (j) => { j.nodes.find((n) => n.name === 'bumper_skirt').name = 'skirt'; }), /bumper: no node bumper_skirt/],
        'no beacon': [(d) => reGlb(d, 'tower', (j) => { j.nodes.find((n) => n.name === 'tower_beacon').name = 'x'; }), /tower: no node tower_beacon/],
        'no spinning plate': [(d) => reGlb(d, 'spinner', (j) => { j.nodes.find((n) => n.name === 'spinner_plate').name = 'x'; }), /spinner: no node spinner_plate/],
        'no part to paint': [(d) => reGlb(d, 'vapors', (j) => { j.materials.find((m) => m.name === 'sign_panel').name = 'sign'; }), /sign_panel has no UVs/],
        'an image': [(d) => reGlb(d, 'spinner', (j) => { j.images = [{ uri: 'x.png' }]; }), /spinner: it brings images/],
        'too many triangles': [(d) => reGlb(d, 'spinner', (j) => { j.accessors[j.meshes[0].primitives[0].indices].count += 300000; }), /triangles, over /],
        'too many draw parts': [(d) => reGlb(d, 'spinner', (j) => { const m = j.meshes[0]; for (let i = 0; i < 200; i++) m.primitives.push({ ...m.primitives[0] }); }), /draw parts, over /],
        'too many bytes': [(d) => reGlb(d, 'spinner', (j) => { j.asset.extras = 'x'.repeat(3e6); }), /models\.js would be .* KB, over /],
      };
      for (const [part, name] of [['flipper_body', 'flipper'], ['bumper_cap', 'bumper'], ['spinner_plate', 'spinner'], ['sign_panel', 'vapors']]) {
        const prims = (j) => j.meshes.flatMap((m) => m.primitives).filter((p) => j.materials[p.material].name === part);
        BREAKS['no UVs on ' + part] = [(d) => reGlb(d, name, (j) => { for (const p of prims(j)) delete p.attributes.TEXCOORD_0; }), new RegExp(part + ' has no UVs')];
        BREAKS['UVs of another part on ' + part] = [(d) => reGlb(d, name, (j) => { for (const p of prims(j)) j.accessors[p.attributes.TEXCOORD_0].count = 1; }), new RegExp('the UVs of ' + part + ' do not fill')];
      }
      for (const [what, [change, says]] of Object.entries(BREAKS)) for (const args of [[], ['--check']]) {
        const r = pack(args, change);
        t.expect(r.code === 1 && says.test(r.out), `${what} ${args}: exit ${r.code}, ${r.out.trim()}`);
        t.expect(r.keep === ships, `${what} ${args}: the pack that ships is untouched`);
      }
    },
  },
  {
    name: 'W3-S5-03 --check finds a pack that is not made of the committed models',
    node: true,
    async run(t) {
      const ok = pack(['--check'], () => {});
      t.expect(ok.code === 0 && /it is the pack of these GLBs/.test(ok.out), 'what ships is: ' + ok.out);
      const stale = pack(['--check'], (d) => reGlb(d, 'spinner', (j) => { j.asset.generator = 'another export'; }));
      t.expect(stale.code === 1 && /not the pack of these GLBs/.test(stale.out), 'a model exported and not packed: ' + stale.out);
      const none = pack(['--check'], (d) => fs.rmSync(path.join(d, 'assets', 'models.js')));
      t.expect(none.code === 1 && /not the pack/.test(none.out), 'no pack at all: ' + none.out);
    },
  },
  {
    name: 'W3-S5-03 toys.py ends with an error on every miss; with BLENDER_BIN set it starts Blender and gives the committed models',
    node: true,
    async run(t) {
      const toys = read('art-src', 'blender', 'toys.py');
      t.expect(!/OVER BUDGET/.test(toys) && !/'warn'/.test(toys) && !/Program Files/.test(toys), 'no warning that lets an export through, no fixed place for Blender');
      for (const s of [/if i\['tris'\] > tris: i\['fail'\]/, /if i\['kb'\] > kb: i\['fail'\]/, /if i\['images'\]: i\['fail'\]/, /except Exception: traceback\.print_exc\(\); sys\.exit\(1\)/, /if bad: .*sys\.exit\(1\)/, /os\.environ\.get\('BLENDER_BIN'\)/]) t.expect(s.test(toys), String(s));
      if (!process.env.BLENDER_BIN) { t.log('BLENDER_BIN is not set: the export itself is not run'); return; }
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w2-b05-'));
      try {
        const py = process.platform === 'win32' ? 'python' : 'python3', run = (file, ...names) => spawnSync(py, [file, path.join(dir, 'out'), ...names, '--no-preview'], { encoding: 'utf8' });
        const names = ['bumper', 'flipper', 'spinner'], r = run(path.join(GAME, 'art-src', 'blender', 'toys.py'), ...names);
        t.expect(r.status === 0, 'the export: ' + r.stderr);
        for (const n of names) t.expect(fs.readFileSync(path.join(dir, 'out', n + '.glb')).equals(fs.readFileSync(path.join(GAME, 'art-src', 'models', n + '.glb'))), n + ' is the committed one');
        const [line, most, kb] = /\('flipper', flipper, (\d+), (\d+)\)/.exec(toys);
        for (const [a, b, says] of [[line, `('flipper', flipper, 9, ${kb})`, /triangles, over its 9/], [line, `('flipper', flipper, ${most}, 9)`, /KB, over its 9/], ["'flipper': 'flipper_body'", "'flipper': 'flipper_rubber'", /its UVs do not fill/], ['def build():', 'def build():\n    raise RuntimeError("broken")\ndef unused():', /broken/]]) {
          t.expect(toys.includes(a), a); fs.writeFileSync(path.join(dir, 'toys.py'), toys.replace(a, b));
          const q = run(path.join(dir, 'toys.py'), 'flipper');
          t.expect(q.status === 1 && says.test(q.stdout + q.stderr), `${b}: exit ${q.status}`);
        }
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
];

const BUILD = ['tools/check-build.mjs', 'shared/tools', 'src', 'data', 'assets', 'index.html', 'art-src/art.json'];
export const buildTests = [
  {
    name: 'W3-S5-03 check-build finds a page, a pack list or a picture pack that is not what its source makes, and touches nothing',
    node: true,
    async run(t) {
      const run = (change) => inCopy([...BUILD, ...(fs.existsSync(path.join(GAME, 'shared', 'package.json')) ? ['shared/package.json'] : [])], 'tools/check-build.mjs', [], change);
      let before;
      const ok = run((d) => { before = fs.readFileSync(path.join(d, 'index.html'), 'utf8'); });
      t.expect(ok.code === 0, 'what is committed is fresh: ' + ok.out);
      const BREAKS = {
        'a script edited and not built': [(d) => fs.appendFileSync(path.join(d, 'src', 'js', 'main.js'), '\nconst neverBuilt = 1;\n'), /index\.html is not what src\/ builds/],
        'a style edited and not built': [(d) => fs.appendFileSync(path.join(d, 'src', 'styles', 'main.css'), '\n.never { color: red; }\n'), /index\.html is not what src\/ builds/],
        'the built page edited': [(d) => swap(d, 'index.html', 'Warming the springs', 'Warming the spring'), /index\.html is not what src\/ builds/],
        'a source that does not build': [(d) => fs.appendFileSync(path.join(d, 'src', 'js', 'main.js'), '\nexport * from "./gone.js";\n'), /the build fails/],
        'a pack that is not listed': [(d) => fs.writeFileSync(path.join(d, 'assets', 'more.js'), ''), /assets\.json does not list/],
        'a listed pack that is gone': [(d) => fs.rmSync(path.join(d, 'assets', 'models.js')), /assets\.json does not list/],
        'a picture taken out of art.json': [(d) => { const f = path.join(d, 'art-src', 'art.json'), j = JSON.parse(fs.readFileSync(f, 'utf8')); j.items.pop(); fs.writeFileSync(f, JSON.stringify(j)); }, /art(?:3d)?\.js does not hold[\s\S]*manifest\.json does not list/],
      };
      for (const [what, [change, says]] of Object.entries(BREAKS)) { const r = run(change); t.expect(r.code === 1 && says.test(r.out), `${what}: exit ${r.code}, ${r.out.trim()}`); }
      const again = run((d) => { const f = path.join(d, 'index.html'); fs.writeFileSync(f, before.replace(/(inline\.mjs from src\/ – edit src\/, not this file\. )\S+/, '$12001-01-01T00:00:00.000Z')); });
      t.expect(again.code === 0, 'a page built on another day is still fresh: ' + again.out);
    },
  },
];

const tool = (s) => s.split('&&').map((c) => c.trim()).filter((c) => c.startsWith('node ')).map((c) => c.split(' ')[1]);
export const scriptTests = [
  {
    name: 'W3-S5-03 every npm script runs a tool that is there, and verify is every headless check',
    node: true,
    async run(t) {
      const { scripts } = JSON.parse(read('package.json'));
      for (const [name, s] of Object.entries(scripts)) for (const f of tool(s)) t.expect(fs.existsSync(path.join(GAME, f)), `npm run ${name}: ${f}`);
      t.expect(!scripts.table, 'the dead table script is gone');
      t.equal([scripts['pack:art'], scripts['pack:models']], ['node tools/build-art.mjs', 'node tools/pack-models.mjs'], 'the packers have names');
      for (const c of ['check-facts.mjs', 'check-layout.mjs', 'check-build.mjs', 'pack-models.mjs --check', 'flow.mjs', 'balance.mjs --check']) t.expect(scripts.verify.split(' && ').includes('node tools/' + c), 'verify runs ' + c);
      t.expect(!/\|\||;/.test(scripts.verify), 'and stops at the first that fails');
    },
  },
];

export const ciTests = [
  {
    name: 'W3-S5-03 a pull request runs verify, and the one required check needs it',
    node: true,
    async run(t) {
      const yml = read('.github', 'workflows', 'test.yml'), jobs = Object.fromEntries(yml.slice(yml.indexOf('\njobs:')).split(/\n(?=  [a-z]+:\n)/).slice(1).map((b) => [b.split(':')[0].trim(), b]));
      t.expect(/- run: npm run verify\n/.test(jobs.verify) && !/continue-on-error|if:/.test(jobs.verify), 'a job runs it and fails with it: ' + Object.keys(jobs));
      t.expect(/needs: \[suite, verify\]/.test(jobs.test) && jobs.test.includes('needs.verify.result }}" = success') && jobs.test.includes('needs.suite.result }}" = success'), 'the required check needs both');
      t.expect(/npm run verify/.test(read('README.md')), 'and the README says so');
    },
  },
];

export const tests = [...loadTests, ...packTests, ...buildTests, ...scriptTests, ...ciTests];
