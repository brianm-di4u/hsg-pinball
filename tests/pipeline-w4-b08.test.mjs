// Pipeline wave 4, batch W4-B08: WF-3 tech-art pipeline.
// W3-S3-16: art-src/blender/toys.py authors each toy's own finish (base colour and opacity, metal, roughness, and the chrome of each toy), and
//           src/js/gfx/view3d.js adds only what a GLB cannot carry, from one declarative table (TOY_FINISH): the pictures the game paints on a
//           part, the light a part gives off, and how much of the room it reflects. The toys look as they did.
// W3-S5-04: tools/balance.mjs's usage lines say what package.json runs, and the CI-skipped tests that waited on the runner's clock wait for the
//           game's state or drive the display's own clock (act('clock')) instead; tests/ci-skip.json keeps only the tests that measure the machine.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as V3 from '../src/js/gfx/view3d.js';
import { spec, VAP } from '../src/js/sim/table-spa-city.js';
import { TOYS } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const glb = (name) => { const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + n)); };
const lin = (hex) => [0, 2, 4].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; });
const TOY_FINISH = V3.TOY_FINISH || {};   // read through the namespace, so the pictures can be taken on a tree without it
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
const sameHex = (a, b) => [0, 2, 4].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);

// What the game drew each toy's parts with before W3-S3-16 (view3d.js finish() and the bumpers' and spinner's chrome fix-ups, 638e5a6), at High.
// The game must draw them the same now: the colours, metal and roughness come from the GLB instead, the rest from TOY_FINISH.
const DRAWN = {
  'bumper bumper_body': { color: '1f7f78', opacity: 0.72, transparent: true, roughness: 0.15, metalness: 0, emissive: '3fe0c5' },
  'bumper bumper_cap': { color: 'ffffff', roughness: 0.6, metalness: 0, env: 0.3, map: true },
  'bumper bumper_base': { color: '141414', roughness: 0.45, metalness: 0, env: 0.2 },
  'bumper chrome': { color: 'e6e8ea', roughness: 0.45, metalness: 1, env: 0.2 },
  'spinner spinner_plate': { color: 'f0ece2', roughness: 0.75, metalness: 0, env: 0.2, map: true },
  'spinner chrome': { color: 'e6e8ea', roughness: 0.5, metalness: 1, env: 0.2 },
  'flipper flipper_body': { color: 'ffffff', roughness: 0.36, metalness: 0, map: true },
  'flipper chrome': { color: 'e6e8ea', roughness: 0.12, metalness: 1, env: 0.45 },
  'vapors sign_panel': { color: 'ffffff', roughness: 0.4, metalness: 0, map: true, emissive: 'ffffff' },
};
// What toys.py now writes into each GLB for those parts (glTF: base colour in linear light with its alpha, metallic (1 when left out), roughness).
// A model is listed here by the commit that re-exported it.
const AUTHORED = {
  'bumper bumper_body': { color: '1f7f78', opacity: 0.72, roughness: 0.15, metalness: 0 },
  'bumper bumper_cap': { color: 'ffffff', roughness: 0.6, metalness: 0 },
  'bumper bumper_base': { color: '141414', roughness: 0.45, metalness: 0 },
  'bumper chrome': { color: 'e6e8ea', roughness: 0.45, metalness: 1 },
  'spinner spinner_plate': { color: 'f0ece2', roughness: 0.75, metalness: 0 },
  'spinner chrome': { color: 'e6e8ea', roughness: 0.5, metalness: 1 },
  'flipper flipper_body': { color: 'ffffff', roughness: 0.36, metalness: 0 },
  'flipper chrome': { color: 'e6e8ea', roughness: 0.12, metalness: 1 },
  'vapors sign_panel': { color: 'ffffff', roughness: 0.4, metalness: 0 },
};
const FACTORS = ['color', 'opacity', 'transparent', 'roughness', 'metalness'];   // a GLB carries these: TOY_FINISH may not set them for an authored part

// Before and after pictures (ruling 15): the play camera on desktop and phone, the display's clock held still so the two are alike frame for
// frame. B08_PICTURES=1 runs them, B08_TAG=before|after names them.
const TAG = process.env.B08_TAG || 'after';
const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w4-b08', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
async function crop(t, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([a, b, q]) => { const r = document.getElementById('gl').getBoundingClientRect(), p = window.__game.viewScreen(a, b, q); return [r.left + p[0], r.top + p[1]]; }, [x, y, z]);
  const vw = t.page.viewportSize();
  const x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
const BUMPERS = spec.circles.filter((c) => c.kind === 'BUMPER');
const mid = (pts) => [0, 1].map((k) => pts.reduce((a, p) => a + p[k], 0) / pts.length);

const pictures = [
  {
    name: 'W4-B08 pictures: the table, the pop bumpers, the spinner, the flippers and the Vapors at the play camera',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true });
      if ((await t.state()).view !== '3d') { t.log('no 3D view here: no pictures'); return; }
      await t.game('act', 'tier', 'high'); await t.waitFrames(4);
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('act', 'clock', 4000); await t.game('step', 60); await t.waitFrames(6);
      const mob = t.viewport === 'mobile', S = mob ? [160, 150] : [260, 220], R = mob ? [220, 160] : [340, 240];
      await t.page.screenshot({ path: path.join(DIR(t), 'table-' + TAG + '.png') });
      await crop(t, 'bumpers', [...mid(BUMPERS.map((c) => [c.x, c.y])), 20], ...R);
      await crop(t, 'spinner', [TOYS.spinner.x, TOYS.spinner.y, 20], ...S);
      await crop(t, 'flippers', [242, 130, 10], ...R);
      await crop(t, 'vapors', [VAP.x, VAP.y + 20, 20], ...S);
      await t.game('act', 'clock', null);
    },
  },
];

export const tests = [
  {
    name: 'W3-S3-16 TOY_FINISH is one declarative table of what a GLB cannot carry, and view3d.js sets nothing else on a toy\'s materials',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      const hooks = new Set(['map', 'emissiveMap', 'emissive', 'emissiveIntensity', 'envMapIntensity', 'glow', ...FACTORS]);
      for (const [k, row] of Object.entries(TOY_FINISH)) t.expect(Object.keys(row).every((q) => hooks.has(q)), `${k}: only finish keys (${Object.keys(row)})`);
      for (const k of Object.keys(TOY_FINISH)) t.expect(/^(\w+ )?\w+$/.test(k), `${k}: a material name, or a toy's own as "<model> <name>"`);
      t.expect(!/name === '\w+'\)? ?\{? ?(n\.material|m)\.(color|roughness|metalness|opacity|envMapIntensity) ?=/.test(src) && !/n\.material\.(roughness|envMapIntensity) =/.test(src), 'no material is finished by name outside the table (each bumper\'s own cap emblem and the right bat\'s turned lettering stay where those toys are placed)');
      t.expect(!/material\.name === 'chrome'\) \{ n\.material\.roughness/.test(src) && !/m\.roughness = 0\.45/.test(src), 'the bumpers\' and the spinner\'s chrome are not fixed up after they are placed');
      t.expect(Object.keys(TOY_FINISH).length <= 16, 'one short table: ' + Object.keys(TOY_FINISH).length + ' rows');
      for (const [k, row] of Object.entries(TOY_FINISH)) t.expect(FACTORS.every((q) => !(q in row)), `${k}: no colour, opacity, metal or roughness: toys.py authors them (${Object.keys(row)})`);
    },
  },
  {
    name: 'W3-S3-16 toys.py authors the finish of the toys it has re-exported, and TOY_FINISH no longer sets it for them',
    node: true,
    async run(t) {
      for (const [key, want] of Object.entries(AUTHORED)) {
        const [model, name] = key.split(' '), m = glb(model).materials.find((q) => q.name === name), pbr = m.pbrMetallicRoughness || {}, c = pbr.baseColorFactor || [1, 1, 1, 1];
        t.expect(lin(want.color).every((v, i) => near(v, c[i], 2e-3)), `${key}: base colour #${want.color} (${c.slice(0, 3).map((v) => v.toFixed(4))})`);
        t.expect(near(c[3], want.opacity ?? 1) && (m.alphaMode === 'BLEND') === ((want.opacity ?? 1) < 1), `${key}: opacity ${want.opacity ?? 1}, ${m.alphaMode || 'OPAQUE'}`);
        t.expect(near(pbr.metallicFactor ?? 1, want.metalness) && near(pbr.roughnessFactor ?? 1, want.roughness), `${key}: metal ${pbr.metallicFactor ?? 1} and roughness ${pbr.roughnessFactor}`);
        for (const row of [TOY_FINISH[name], TOY_FINISH[key]]) if (row) t.expect(FACTORS.every((q) => !(q in row)), `${key}: TOY_FINISH sets no ${FACTORS.join('/')} for it (${Object.keys(row)})`);
      }
    },
  },
  {
    name: 'W3-S3-16 the game draws the toys\' parts as it did before toys.py authored their finish',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      if ((await t.state()).view !== '3d') { t.log('no 3D view here'); return; }
      await t.game('act', 'tier', 'high'); await t.waitFrames(4);
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('step', 30);
      const got = (await t.game('hardwareInfo')).finish;
      for (const [key, want] of Object.entries(DRAWN)) {
        const m = got[key];
        t.expect(!!m, key + ': drawn');
        if (!m) continue;
        t.expect(sameHex(m.color, want.color), `${key}: colour #${m.color}, want #${want.color}`);
        for (const q of ['roughness', 'metalness']) t.expect(near(m[q], want[q], 2e-3), `${key}: ${q} ${m[q]}, want ${want[q]}`);
        t.expect(near(m.opacity, want.opacity ?? 1, 2e-3) && m.transparent === !!want.transparent, `${key}: opacity ${m.opacity} (transparent ${m.transparent})`);
        if (want.env != null) t.expect(near(m.env, want.env), `${key}: room reflection ${m.env}, want ${want.env}`);
        t.equal(m.map, !!want.map, key + ': its picture');
        if (want.emissive) t.expect(sameHex(m.emissive, want.emissive), `${key}: its light #${m.emissive}, want #${want.emissive}`);
      }
    },
  },
  {
    name: 'W3-S5-04 tools/balance.mjs says what each npm script that runs it does, as package.json has it',
    node: true,
    async run(t) {
      const scripts = JSON.parse(read('package.json')).scripts, head = read('tools', 'balance.mjs').split('\n').filter((l) => l.startsWith('//'));
      const said = [...head.join('\n').matchAll(/npm run ([\w:]+)\s+is\s+(node tools\/balance\.mjs[^;(\n]*?)\s*(?:;|\(|$)/gm)].map(([, k, cmd]) => [k, cmd.trim()]);
      t.expect(said.length >= 2, 'it names the scripts: ' + JSON.stringify(said));
      for (const [k, cmd] of said) t.equal(cmd, scripts[k], `npm run ${k}`);
      for (const [k, cmd] of Object.entries(scripts)) if (/^node tools\/balance\.mjs/.test(cmd)) t.expect(said.some(([q]) => q === k), `the header names npm run ${k} (${cmd})`);
    },
  },
  {
    name: 'W3-S5-04 tests/ci-skip.json skips only tests that measure the machine: the six that waited on the runner\'s clock wait for the game\'s state or drive its display clock',
    node: true,
    async run(t) {
      const skip = JSON.parse(read('tests', 'ci-skip.json')), files = fs.readdirSync(path.join(GAME, 'tests')).filter((f) => f.endsWith('.test.mjs'));
      const all = files.map((f) => read('tests', f)).join('\n');
      for (const s of skip) t.expect(all.includes(s.test), `"${s.test}" is a test of the suite`);
      const MOVED = [['council-w1-a1', 'S2-03 Restart and Quit in the pause menu need a second tap'], ['dmdart', 'DMD shows the mode silhouette at a mode start'],
        ['m2', 'AC18 extra ball, match and high-score persistence'], ['m2', 'AC21 DMD shows score, ball and callouts'], ['m2', 'AC28 keyboard flippers and plunger'],
        ['input', 'input: a key released behind the pause menu flips on its first press after resume']];
      for (const [file, name] of MOVED) {
        const src = read('tests', file + '.test.mjs'), at = src.indexOf(`name: '${name}`), end = src.indexOf('\n  {\n    name:', at + 1), body = src.slice(at, end < 0 ? undefined : end);
        t.expect(at >= 0, `${name}: in ${file}`);
        t.expect(!skip.some((s) => name.includes(s.test)), `${name}: CI runs it`);
        t.expect(!/waitForTimeout/.test(body), `${name}: it waits for no fixed time`);
      }
    },
  },
  ...(process.env.B08_PICTURES ? pictures : []),
];
