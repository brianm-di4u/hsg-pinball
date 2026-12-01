// Pipeline wave 4, batch W4-B06: WF-3 materials and lighting.
// W3-S2-05: the dead materials M.woodTop and M.plasticRed are gone, and the table's lighting (exposure, room reflection, sky, key and rim
//           lights, GI fill, flashers and their glow, bloom, insert gain, sling glow, moods) is read from one exported LIGHTING_SPEC, at the
//           numbers it had inline before; ANGLE's upstream warning X4122 is documented beside it (CD-WF3-06).
// W3-S3-09: the buildings carry roof and cornice weathering and their crevices' shade in their vertex colours (art-src/blender/toys.py): no UVs,
//           textures, triangles or draw parts (CD-WF3-01).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIGHTING_SPEC, BLOOM, LAMP_GAIN, SLING_GLOW } from '../src/js/gfx/view3d.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec, VAP } from '../src/js/sim/table-spa-city.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;
const T = compileTable(spec);

// Before and after pictures of the weathered buildings (ruling 15): the play camera on desktop and phone, High and Low, the whole table and
// close crops of the Row's two halves, the Arlington and the Vapors. B06_PICTURES=1 runs them, B06_TAG=before|after names them.
const TAG = process.env.B06_TAG || 'after';
const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w4-b06', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
async function crop(t, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([a, b, q]) => { const r = document.getElementById('gl').getBoundingClientRect(), p = window.__game.viewScreen(a, b, q); return [r.left + p[0], r.top + p[1]]; }, [x, y, z]);
  const vw = t.page.viewportSize();
  const x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
const rowMid = (names) => { const s = T.segs.filter((q) => names.includes(q.name)); return [s.reduce((a, q) => a + (q.ax + q.bx) / 2, 0) / s.length, s.reduce((a, q) => a + (q.ay + q.by) / 2, 0) / s.length + 8]; };

// ------------------------------------------------------------------------------------------------- W3-S3-09
// A model's triangles as committed: corners in mm, z up, with their colours (0..1, or null)
function tris(name) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const read = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], [size, get, one] = { 5120: [1, 'readInt8', 127], 5121: [1, 'readUInt8', 255], 5122: [2, 'readInt16LE', 32767], 5123: [2, 'readUInt16LE', 65535], 5125: [4, 'readUInt32LE', 1], 5126: [4, 'readFloatLE', 1] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size) / (a.normalized ? one : 1)));
  };
  const out = [];
  for (const q of j.nodes.filter((q) => q.mesh != null)) for (const p of j.meshes[q.mesh].primitives) {
    const tr = q.translation || [0, 0, 0], P = read(p.attributes.POSITION).map(([x, y, z]) => [(x + tr[0]) * 1000, -(z + tr[2]) * 1000, (y + tr[1]) * 1000]);
    const I = read(p.indices).map((r) => r[0]), C = p.attributes.COLOR_0 != null ? read(p.attributes.COLOR_0).map((c) => c.slice(0, 3)) : null;
    for (let i = 0; i < I.length; i += 3) {
      const c3 = [I[i], I[i + 1], I[i + 2]], [a, b2, c] = c3.map((x) => P[x]), u = b2.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...nn);
      if (l > 1e-9) out.push({ mat: j.materials[p.material].name, p: [a, b2, c], n: nn.map((x) => x / l), col: C ? c3.map((x) => C[x]) : null });
    }
  }
  return out;
}
const GROUND_MM = 3.2;   // toys.py GROUND: under it the ground's shade, over it the walls and what tops them
const lum = (c) => c[0] + c[1] + c[2];
// the tops (faces that look up) over the ground's shade, of what carries colour and is not glass, neon or the sign
const tops = (name) => tris(name).filter((q) => q.col && q.n[2] > 0.9 && Math.min(...q.p.map((v) => v[2])) > GROUND_MM && !/glass|neon|sign/.test(q.mat));
// a top is one even colour when its corners differ by no more than 3.5/255 in grey (an unweathered roof away from walls is)
const even = (q) => { const L = q.col.map(lum); return Math.max(...L) - Math.min(...L) <= 3.5 / 255; };
const grey = (c) => lum(c) / 3;
const ROW = ['bh_superior', 'bh_hale', 'bh_maurice', 'bh_fordyce', 'bh_quapaw', 'bh_ozark', 'bh_buckstaff', 'bh_lamar'];

const pictures = [
  {
    name: 'W4-B06 pictures: the Row, the Arlington and the Vapors at the play camera, High and Low',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true });
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const mob = t.viewport === 'mobile', R = mob ? [200, 130] : [320, 200], A = mob ? [170, 130] : [280, 210];
      const left = rowMid(['bhSuperior', 'bhHale', 'bhMaurice', 'bhFordyce']), right = rowMid(['bhQuapaw', 'bhOzark', 'bhBuckstaff', 'bhLamar']);
      for (const tier of ['high', 'low']) {
        await t.game('act', 'tier', tier); await t.waitFrames(4);
        await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241); await t.waitFrames(6);
        await t.page.screenshot({ path: path.join(DIR(t), tier + '-table-' + TAG + '.png') });
        await crop(t, tier + '-row-left', [...left, 12], ...R);
        await crop(t, tier + '-row-right', [...right, 12], ...R);
        await crop(t, tier + '-arlington', [242.5, 776, 16], ...A);
        await crop(t, tier + '-vapors', [VAP.x - 8, VAP.y + 12, 14], ...A);
      }
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
];

// the lights as they were written inline before W3-S2-05 (view3d.js on f9c747f): a refactor that moves them must leave every one as it was
const OLD = { exposure: 1, env: 0.32, sky: '#9fb4ff', hemi: { high: 0.42, medium: 0.42, low: 0.85 }, key: 1.35, rim: 0.25, gi: { high: [1320, 1320, 1320, 1320], medium: [2640, 2640], low: [] } };

export const tests = [
  {
    name: 'W3-S2-05 one LIGHTING_SPEC holds the table\'s lighting at the numbers it had inline; BLOOM, LAMP_GAIN and SLING_GLOW are its own entries',
    node: true,
    async run(t) {
      const L = LIGHTING_SPEC;
      t.equal(Object.keys(L), ['exposure', 'env', 'hemi', 'key', 'rim', 'gi', 'flasher', 'bloom', 'lamp', 'sling', 'mood'], 'what it holds');
      t.expect(BLOOM === L.bloom && LAMP_GAIN === L.lamp && SLING_GLOW === L.sling, 'the older names are the same objects, not copies');
      t.equal(L.bloom, { strength: 0.48, radius: 0.3, threshold: 1.25 }, 'bloom (W3-S2-02)');
      t.equal(L.lamp, { floor: 0.1, shot: 2.9, row: 1.8, wizard: 1.5, ldr: [0.08, 0.95], valleyArrow: 2 }, 'insert gain (W2-S1-01), and the arrows of the Valley (W6-S4-02)');
      t.equal(L.sling, { rest: 0.12, kick: 2.2 }, 'sling glow (W3-S2-02)');
      t.equal([L.exposure, L.env, L.hemi, L.key, L.rim], [1, 0.32, { sky: '#9fb4ff', ground: '#3a2418', intensity: 0.42, low: 0.85 }, { color: '#ffe6c4', intensity: 1.35 }, { color: '#8fb0ff', intensity: 0.25 }], 'exposure, room, sky, key and rim lights');
      t.equal(L.gi, { color: '#ffcf88', intensity: 2200, distance: 560, decay: 2, h: 110, at: [[60, 300], [420, 300], [150, 900], [330, 900]], share: 0.6, pulse: 1.25, pulseS: 0.06 }, 'the GI fill');
      t.equal(L.flasher, { color: '#ffb070', distance: 260, decay: 2, h: 70, glowH: 60, hit: { s: 0.2, light: 9000, glow: 0.85 }, big: { s: 0.26, light: 12000, glow: 0.95 }, search: { s: 0.16, light: 6500, glow: 0.65 } }, 'the flashers and their glow');
      t.equal(L.mood.fadeS, 0.6, 'a mood comes in over 0.6 s');
      t.equal(L.mood.mb, { valley: ['#b48cff', 0.9, '#ffdc94', 0.15], soak: ['#5fe8d0', 0.55], arlington: ['#ffc860', 0.55] }, 'the multiball moods (the Valley: W6-S4-02, a gold key at 0.9, 1.05 while its painting opens)');
      t.equal(L.mood.mode, { soak: ['#8fe6d6', 0.75], derby: ['#ffc070', 0.75], raid: ['#ff8a8a', 0.65], tower: ['#9cc8ff', 0.75], tub: ['#7fe0e8', 0.75], coaster: ['#ff9ad6', 0.75] }, 'the mode moods');
    },
  },
  {
    name: 'W3-S2-05 the dead materials are gone, the lights, flashers and moods read LIGHTING_SPEC instead of numbers of their own, and X4122 is documented as upstream',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      t.expect(!/woodTop|plasticRed/.test(src), 'no M.woodTop or M.plasticRed: nothing drew them');
      const at = src.indexOf('    draw(G, alpha, lampOn, interp, o) {'), draw = src.slice(at, src.indexOf('\n  return view;\n', at));
      const lights = src.slice(src.indexOf('// ------------------------------------------------------------------------------------------- lights'), src.indexOf('  applyLights();\n'));
      t.expect(at > 0 && draw.length > 8000 && lights.length > 1000, 'the draw function and the lights section');
      for (const [where, body] of [['draw', draw], ['the lights section', lights]]) {
        const inline = body.match(/'#9fb4ff'|'#ffe6c4'|'#ffcf88'|'#ffb070'|\b(?:2200|12000|9000|6500)\b|\b0\.32\b|\* 1\.35|\/ 1\.35|0\.85 : 0\.42|\/ 0\.6\)|\? 0\.26 :|MOOD_(?:MB|MODE) = \{/g);
        t.equal(inline, null, where + ' writes none of the lighting numbers itself');
      }
      t.expect(/new THREE\.HemisphereLight\(LS\.hemi\.sky, LS\.hemi\.ground, LS\.hemi\.intensity\)/.test(src) && /new THREE\.DirectionalLight\(LS\.key\.color, LS\.key\.intensity\)/.test(src), 'the sky and key lights are built from it');
      t.expect(/UnrealBloomPass\([^)]*\), BLOOM\.strength, BLOOM\.radius, BLOOM\.threshold\)/.test(src), 'the bloom pass is built from it');
      t.expect(/toneMappingExposure = LIGHTING_SPEC\.exposure/.test(src) && /environmentIntensity = LIGHTING_SPEC\.env/.test(src), 'exposure and the room reflection too');
      t.expect(/X4122/.test(src) && /CD-WF3-06/.test(src) && /0\.996094/.test(src), 'the upstream ANGLE warning X4122 is written down beside it (CD-WF3-06)');
    },
  },
  {
    name: 'W3-S2-05 in the page the lights are what they were: sky, key, rim, room and GI on High, Medium and Low at rest, and a mode\'s mood settles at its share',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const lights = async () => (await t.game('timingInfo')).visual.lights;
      for (const tier of ['high', 'medium', 'low']) {
        await t.game('act', 'tier', tier); await t.waitFrames(4);
        await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 241);
        const l = await lights();
        t.equal([l.exposure, l.env, l.sky, l.hemi, l.key, l.rim], [OLD.exposure, OLD.env, OLD.sky, OLD.hemi[tier], OLD.key, OLD.rim], tier + ': exposure, room, sky colour and strength, key, rim at rest');
        t.equal(l.gi, OLD.gi[tier], tier + ': the GI fill lights');
        if (tier === 'low') continue;
        await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
        await t.game('act', 'mode', 1);   // Derby: [#ffc070, 0.75]
        await t.game('step', 1); await t.game('step', 120);   // a second: past its 0.6 s fade
        const m = await lights(), v = (await t.game('timingInfo')).visual;
        t.equal(v.moodKey, 'mode:derby', tier + ': the Derby mood is on');
        t.expect(near(m.key, 1.35 * 0.75) && near(m.hemi, OLD.hemi[tier] * 0.75) && near(m.env, 0.32 * 0.75) && m.sky === '#ffc070', `${tier}: Derby's mood settles at 0.75 of the lights and its colour: key ${m.key}, sky ${m.hemi} #${m.sky}, room ${m.env}`);
        t.expect(m.gi.every((x, i) => Math.abs(x - OLD.gi[tier][i] * 0.75) <= 1), tier + ': and the GI at 0.75 of theirs: ' + m.gi);
      }
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  {
    name: 'W3-S3-09 the Row\'s roofs, domes and cornice tops carry the weather in their vertex colour: none as light as its tile or stone was laid, and few one even colour',
    node: true,
    async run(t) {
      const toys = read('art-src', 'blender', 'toys.py');
      t.expect(/\* \(1 - dark \* hit \/ len\(AO_DIRS\)\) \* weather\(v, n\.z\)/.test(toys), 'bake() multiplies the weather into the Row\'s colour');
      t.expect(/WEATHER = \{'cell': 0\.003, 'up': 0\.2, 'face': 0\.35, 'least': 0\.4\}/.test(toys), 'a flat top loses 8 to 20% of its colour, as a smooth noise 3 mm across says');
      let n = 0, flat = 0;
      for (const m of ROW) {
        const T = tops(m), light = Math.max(...T.flatMap((q) => q.col.map(grey)));
        t.expect(T.length > 0 && light <= 0.81, `${m}: its lightest top is ${light.toFixed(3)} grey (the lightest stone it is laid in is 0.872: the weather takes 7.5% or more off a top)`);
        n += T.length; flat += T.filter(even).length;
      }
      t.expect(flat < 50, `over the eight houses ${flat} of ${n} tops are one even colour (75 before the weather)`);
    },
  },
  {
    name: 'W3-S3-09 the Arlington\'s tile roofs, cornices and copings carry the weather and their crevices\' shade: every top over the ground\'s shade is coloured, none white, none one even colour',
    node: true,
    async run(t) {
      const toys = read('art-src', 'blender', 'toys.py');
      t.expect(/^WEATHERED = \{[^}]*'arlington'/m.test(toys) && /UNWORN = \{'red_tile_shadow', 'iron'\}/.test(toys), 'toys.py weathers the Arlington, all but its tile fascia and its canopy\'s iron');
      const T = tris('arlington').filter((q) => q.n[2] > 0.9 && Math.min(...q.p.map((v) => v[2])) > GROUND_MM && !/glass|red_tile_shadow|iron/.test(q.mat));
      t.expect(T.length >= 40 && T.every((q) => q.col), `its ${T.length} tops (tile, brick, stone) carry a colour in their vertices (4 did before; the rest were left white and dropped)`);
      const light = Math.max(...T.filter((q) => q.col).flatMap((q) => q.col.map(grey)));
      t.expect(light < 0.99, 'none is left at full colour: the lightest is ' + light.toFixed(3));
      t.equal(T.filter((q) => q.col && even(q)).length, 0, 'and none is one even colour');
    },
  },
  {
    name: 'W3-S3-09 the Vapors\' roof, canopy and stone tops carry the weather and their crevices\' shade: every top over the ground\'s shade is coloured, none one even colour, the marquee and neon untouched',
    node: true,
    async run(t) {
      const toys = read('art-src', 'blender', 'toys.py');
      t.expect(/^WEATHERED = \{[^}]*'vapors'/m.test(toys), 'toys.py weathers the Vapors');
      const all = tris('vapors'), T = all.filter((q) => q.n[2] > 0.9 && Math.min(...q.p.map((v) => v[2])) > GROUND_MM && !/glass|neon|sign_panel/.test(q.mat));
      t.expect(T.length >= 40 && T.every((q) => q.col), `its ${T.length} tops (stone, canopy, sign body, brass, starburst) carry a colour in their vertices (none did before: they were left white and dropped)`);
      const mean = T.filter((q) => q.col).flatMap((q) => q.col.map(grey)).reduce((a, b, _, l) => a + b / l.length, 0);
      t.expect(mean < 0.95, 'and are darker than they were laid, on average ' + mean.toFixed(3));
      t.equal(T.filter((q) => q.col && even(q)).length, 0, 'none is one even colour');
      t.expect(all.filter((q) => /neon|sign_panel/.test(q.mat)).every((q) => !q.col), 'the neon and the marquee\'s panel carry no colour of their own (the game paints and lights them)');
    },
  },
  ...(process.env.B06_PICTURES ? pictures : []),
];
