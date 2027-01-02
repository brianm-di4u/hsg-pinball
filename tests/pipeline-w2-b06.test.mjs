// Pipeline wave 2, batch W2-B06: what the table weighs. W3-S4-02: the art pack holds only pictures the game has a use for, at the size it needs, and the
// 3D table decodes only those it draws. W3-S4-01: Bathhouse Row is a low-poly kit and the model pack is quantized. W3-S4-03: the 3D table's canvases,
// materials and reflection cost what they show.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MODE_ART } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b06', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };

// the sizes of a WebP from its own bytes
function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; }
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
}
const art = () => {
  const flat = JSON.parse(/window\.__PB_ART = (\{.*\});/.exec(read('assets', 'art.js'))[1]);
  const lazy = JSON.parse(/window\.__PB_ART3D = (\{.*\});/.exec(read('assets', 'art3d.js'))[1]);
  const overlap = Object.keys(flat).filter((k) => k in lazy);
  if (overlap.length) throw new Error('art.js and art3d.js overlap: ' + overlap.join(', '));
  return { ...flat, ...lazy };
};
const USED = [...new Set(['pf-full', ...Object.values(MODE_ART.map)])];   // what the 3D table draws (deduplicated: tower & valley share pf-mountain after W1-S1-11)

/** Which of art.js + art3d.js's pictures the page has decoded as an image, and how often. */
const countImages = () => {
  const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), list = (window.__decoded = []);
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(v) { list.push(String(v)); d.set.call(this, v); } });
};
// (the packs as shipped, read here: once the 3D table is built the page keeps only the flat table's paintings of them, W3-S4-04)
const decoded = (t) => t.page.evaluate((pack) => Object.fromEntries(Object.entries(pack).map(([k, u]) => [k, window.__decoded.filter((s) => s === u).length])), art());

export const artTests = [
  {
    name: 'W3-S4-02 the art pack is 0.85 MB: no painting without a use, the two spare ones are 512 px squares of about 40 KB or less, and every painting it ever shipped is archived in full',
    node: true,
    async run(t) {
      const pack = art(), items = JSON.parse(read('art-src', 'art.json')).items;
      const flatKb = fs.statSync(path.join(GAME, 'assets', 'art.js')).size / 1024;
      const lazyKb = fs.statSync(path.join(GAME, 'assets', 'art3d.js')).size / 1024;
      const kb = flatKb + lazyKb;
      t.log(`art.js ${flatKb.toFixed(0)} KB + art3d.js ${lazyKb.toFixed(0)} KB = ${kb.toFixed(0)} KB`);
      t.expect(kb <= 0.85 * 1024, `assets/art.js + assets/art3d.js is ${kb.toFixed(0)} KB, under 870`);
      t.expect(flatKb <= 670, `eager assets/art.js is ${flatKb.toFixed(0)} KB, under 670`);
      t.equal(Object.keys(pack).sort(), ['backglass', ...USED].sort(), 'what it holds: what the table draws and the backglass (W1-S1-11 mapped tower/valley to pf-mountain and soak to pf-row; ruling 41 took the undrawn pf-vapors out)');
      for (const n of ['pf-mountain', 'pf-row']) {
        const b = Buffer.from(pack[n].split(',')[1], 'base64');
        t.equal(webpSize(b), [512, 512], n); t.expect(b.length <= 41 * 1024, `${n}: ${b.length} bytes`);
        t.expect(b.equals(fs.readFileSync(path.join(GAME, 'art-src', 'packed', n + '-512x512.webp'))), n + ': the archive at this size is what ships, so a build encodes nothing');
      }
      const full = { backglass: [768, 1152], 'pf-full': [640, 1349], 'pf-mountain': [1536, 1024], 'pf-promenade': [1280, 853], 'pf-row': [1024, 683] };
      for (const [n, size] of Object.entries(full)) t.equal(webpSize(fs.readFileSync(path.join(GAME, 'art-src', 'packed', n + '.webp'))), size, n + ': its archive is still the whole painting');
      for (const n of ['pf-promenade', 'pf-vapors']) {
        for (const i of items) t.expect(i.name !== n, n + ' is not packed');
        t.expect(!read('index.html').includes(n), 'and nothing in the game asks for ' + n);
      }
      t.equal(webpSize(fs.readFileSync(path.join(GAME, 'art-src', 'packed', 'pf-vapors.webp'))), [256, 256], 'pf-vapors (CD-WF1-07\'s palms): its archive is the picture as it shipped');
    },
  },
  {
    name: 'W3-S4-02 a build takes a picture that is archived at its shipped size as it is, and encodes nothing',
    node: true,
    async run(t) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w2-b06-')), at = (...p) => path.join(dir, ...p), link = at('shared', 'test-harness', 'node_modules');
      try {
        for (const d of ['tools', 'shared/test-harness', 'assets', 'art-src/packed']) fs.mkdirSync(at(d), { recursive: true });
        for (const f of ['tools/build-art.mjs', 'shared/test-harness/art-pack.mjs', 'art-src/art.json', 'package.json', ...fs.readdirSync(path.join(GAME, 'art-src', 'packed')).map((n) => 'art-src/packed/' + n)]) fs.copyFileSync(path.join(GAME, f), at(f));
        fs.symlinkSync(path.join(GAME, 'shared', 'test-harness', 'node_modules'), link, 'junction');
        // another picture of that size under its name: what is built can only have come from that file
        const other = fs.readFileSync(at('art-src', 'packed', 'pf-row-512x512.webp')); fs.writeFileSync(at('art-src', 'packed', 'pf-mountain-512x512.webp'), other);
        const r = spawnSync(process.execPath, ['tools/build-art.mjs', '--only', 'pf-mountain'], { cwd: dir, encoding: 'utf8' });
        t.equal(r.status, 0, 'exit code: ' + r.stdout + r.stderr);
        t.expect(Buffer.from(JSON.parse(/window\.__PB_ART3D = (\{.*\});/.exec(fs.readFileSync(at('assets', 'art3d.js'), 'utf8'))[1])['pf-mountain'].split(',')[1], 'base64').equals(other), 'the archived picture, byte for byte');
      } finally { try { fs.rmdirSync(link); } catch { try { fs.unlinkSync(link); } catch { /* not made */ } } fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
  {
    name: 'W3-S4-02 the 3D table decodes the paintings it draws and no other',
    initScript: countImages,
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '3d', 'the 3D table');
      const n = await decoded(t);
      for (const k of USED) t.expect(n[k] >= 1, `${k} is decoded: ${n[k]}`);
      t.equal(n.backglass, 0, 'backglass is not');
      t.expect(!('pf-vapors' in n), 'and pf-vapors is not in the pack at all (ruling 41)');
      await shot(t, 'w3-s4-02-table');
    },
  },
  {
    name: 'W3-S4-02 a floor painting that cannot be read still gives the floor painted in zones',
    viewports: ['desktop'],
    initScript: () => {
      let art; Object.defineProperty(window, '__PB_ART', { configurable: true, get: () => art, set(v) { art = { ...v, 'pf-full': 'data:image/webp;base64,AAAA' }; } });
      const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), list = (window.__decoded = []);
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(v) { list.push(String(v)); d.set.call(this, v); } });
    },
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '3d', 'the 3D table is built');
      const n = await decoded(t);
      t.expect(n['pf-mountain'] === 1 && n['pf-row'] === 1 && n.backglass === 0, 'from the two zone paintings: ' + JSON.stringify(n));
      await shot(t, 'w3-s4-02-zones');
    },
  },
];

const MODELS = fs.readdirSync(path.join(GAME, 'art-src', 'models')).filter((f) => f.endsWith('.glb')).map((f) => f.replace('.glb', ''));
/** A model in art-src/models: its JSON, its parts (material, triangles, points [x, y, z] in mm with z up, colours 0..1 or null), and a reader of its numbers. */
function model(name, file = path.join(GAME, 'art-src', 'models', name + '.glb')) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const num = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], [size, get, one] = { 5120: [1, 'readInt8', 127], 5121: [1, 'readUInt8', 255], 5122: [2, 'readInt16LE', 32767], 5123: [2, 'readUInt16LE', 65535], 5126: [4, 'readFloatLE', 1] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size) / (a.normalized ? one : 1)));
  };
  const parts = j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => ({ node: q.name, mat: j.materials[p.material].name, tris: j.accessors[p.indices].count / 3, ids: num(p.indices).map((r) => r[0]), prim: p, normals: num(p.attributes.NORMAL), colors: p.attributes.COLOR_0 == null ? null : num(p.attributes.COLOR_0), pts: num(p.attributes.POSITION).map(([x, y, z]) => { const t = q.translation || [0, 0, 0]; return [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]; }) })));
  const pts = parts.flatMap((p) => p.pts);
  return { j, parts, bytes: b.length, tris: parts.reduce((s, p) => s + p.tris, 0), span: [0, 1, 2].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]) };
}

export const modelTests = [
  {
    name: 'W3-S4-01 every model is quantized: whole-number normals of length 1 and colours, points still to the hair, and no node needs a scale',
    node: true,
    async run(t) {
      t.equal(MODELS.length, 14, 'models');
      for (const name of MODELS) {
        const m = model(name);
        t.expect(m.j.extensionsRequired.includes('KHR_mesh_quantization') && m.j.extensionsUsed.includes('KHR_mesh_quantization'), name + ' says so');
        t.expect(m.j.nodes.every((q) => !q.scale && !q.rotation), name + ': no node is scaled or turned');
        for (const p of m.parts) {
          const type = (k) => m.j.accessors[p.prim.attributes[k]];
          t.equal([type('POSITION').componentType, type('NORMAL').componentType, type('NORMAL').normalized], [5126, ['bumper', 'flipper', 'spinner'].includes(name) ? 5122 : 5120, true], `${name} ${p.mat}: points float, normals 8 bits (16 on the big smooth parts)`);
          t.expect(p.normals.every((q) => Math.abs(Math.hypot(...q) - 1) < 0.02), `${name} ${p.mat}: the normals are of length 1`);
          if (p.colors) t.expect(type('COLOR_0').componentType === 5121 && type('COLOR_0').normalized && p.colors.some((c) => c.some((v) => v < 1)), `${name} ${p.mat}: 8-bit colours, and not all white`);
        }
        for (const v of m.j.bufferViews) t.equal(v.byteOffset % 4, 0, name + ': its data is aligned');
      }
    },
  },
  {
    name: 'W3-S4-01 the model pack is refused when a model in it is not quantized',
    node: true,
    async run(t) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w2-b06-'));
      try {
        for (const p of ['package.json', 'tools/pack-models.mjs', 'art-src/models', 'src/js', 'assets/models.js']) fs.cpSync(path.join(GAME, p), path.join(dir, p), { recursive: true });
        const f = path.join(dir, 'art-src', 'models', 'bh_hale.glb'), run = () => { const r = spawnSync(process.execPath, [path.join(dir, 'tools', 'pack-models.mjs')], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
        t.equal(run().code, 0, 'as committed it packs');
        fs.writeFileSync(f, Buffer.from(fs.readFileSync(f).toString('latin1').replaceAll('KHR_mesh_quantization', 'KHR_mesh_quantizatioX'), 'latin1'));
        const r = run();
        t.expect(r.code === 1 && /bh_hale: it is not quantized/.test(r.out), r.out);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
];

/** The top of a model (mm) over each of `n` strips of its front, from x = lo to hi: its roofline as a row of heights. */
function roofline(m, lo, hi, n) {
  const out = Array(n).fill(0);
  for (const t of m.parts.flatMap(trisOf)) for (let e = 0; e < 3; e++) { const a = t.p[e], b = t.p[(e + 1) % 3]; for (let s = 0; s <= 24; s++) { const u = s / 24, i = Math.floor((a[0] + (b[0] - a[0]) * u - lo) / (hi - lo) * n); if (i >= 0 && i < n) out[i] = Math.max(out[i], a[2] + (b[2] - a[2]) * u); } }
  return out;
}
/** The triangles of a part: their points, their colour (the middle of the three) and which way they face. */
function trisOf(p) {
  const out = [];
  for (let i = 0; i < p.ids.length; i += 3) {
    const v = [0, 1, 2].map((k) => p.ids[i + k]), [a, b, c] = v.map((k) => p.pts[k]), u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n);
    out.push({ p: [a, b, c], area: L / 2, up: L ? n[2] / L : 0, out: L ? -n[1] / L : 0, color: p.colors ? [0, 1, 2].map((k) => (p.colors[v[0]][k] + p.colors[v[1]][k] + p.colors[v[2]][k]) / 3) : null });
  }
  return out;
}
// the roofline of each house before it was made low-poly (c1f74bb), in 1 mm strips: what is recognised, from the Historic American Buildings Survey
const ROOFLINE = {
  superior: [0, 13.5, 13.5, 13.5, 13.5, 13.5, 13.5, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 13.5, 13.5, 13.5, 13.5, 13.5, 13.5, 0],
  hale: [0, 11.7, 12.3, 12.9, 13.5, 14.1, 14.7, 15.2, 15.5, 15.5, 15.5, 15.5, 15.5, 15.5, 15.5, 15.5, 15.2, 16, 16, 13.5, 12.9, 12.3, 11.7, 0],
  maurice: [0, 14.7, 15.4, 16.2, 16.9, 17.6, 17.6, 17.6, 17.6, 18, 18, 18, 18, 18, 18, 17.6, 17.6, 17.6, 17.6, 16.9, 16.2, 15.4, 14.7, 0],
  fordyce: [0, 16.7, 18.5, 20, 18.8, 17, 16.7, 16.8, 17.5, 18.2, 18.7, 18.7, 18.7, 18.7, 18.2, 17.5, 16.8, 16.7, 17.1, 18.9, 20, 18.4, 16.7, 0],
  quapaw: [10.1, 12.2, 12.2, 12.4, 12.2, 14.8, 17, 18.1, 18.8, 23.5, 25, 30, 30, 25, 23.5, 18.8, 18.1, 17, 14.8, 12.2, 12.4, 12.2, 12.2, 10.1],
  ozark: [14.6, 21.7, 23.6, 25.3, 26.1, 24.3, 22.4, 18, 13.3, 13.8, 13.9, 13.9, 13.9, 13.9, 13.8, 13.3, 18, 22.4, 24.3, 26.1, 25.5, 23.6, 21.7, 14.6],
  buckstaff: [0, 15.4, 15.4, 15.4, 15.4, 15.4, 15.4, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 15.4, 15.4, 15.4, 15.4, 15.4, 15.4, 0],
  lamar: [0, 13.4, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.8, 13.4, 0],
};
// W3-S3-01 (W2-B17): toys.py now draws each house's walls ROW_LIFT times as tall from GROUND to its eaves, and lifts what stands over them by what
// the walls gained (the game no longer stretches the houses 1.72 times). The rooflines above are those of c1f74bb, so they are held lifted the same way.
const ROW_LIFT = 1.25, GROUND = 3.2, EAVES = { superior: 11.45, hale: 11.2, maurice: 14.25, fordyce: 14.5, quapaw: 10.15, ozark: 12.0, buckstaff: 12.85, lamar: 11.42 };
const lifted = (h, z) => (z <= GROUND ? z : GROUND + (Math.min(z, EAVES[h]) - GROUND) * ROW_LIFT + Math.max(0, z - EAVES[h]));
// unlifted: where a height was drawn. The Lamar is 13.70 drawn against 13.8 here: under 0.1 only by its float rounding before, so 1e-6 is allowed for
// the lift's own rounding; the 0.1 mm is as it was.
const unlifted = (h, z) => (z <= GROUND ? z : z <= lifted(h, EAVES[h]) ? GROUND + (z - GROUND) / ROW_LIFT : z - (EAVES[h] - GROUND) * (ROW_LIFT - 1));
const HUE = { red: ([r, g, b]) => r > 3 * g && r > 3 * b, green: ([r, g, b]) => g > 1.5 * r && g > 1.3 * b, blue: ([r, g, b]) => b > 3 * r, amber: ([r, g, b]) => r > 1.5 * g && g > 4 * b, brass: ([r, g, b]) => r > 1.4 * g && r < 2.2 * g && g > 4 * b, turquoise: ([r, g, b]) => g > 4 * r && b > 4 * r, pale: ([r, g, b]) => b > 0.3 && r < 1.8 * b, dark: ([r, g, b]) => r < 0.12 && g < 0.13 && b < 0.14 };
// what each roof shows from above: the share of what faces up, at least
const ROOF = { superior: { green: 0.02 }, hale: { red: 0.5 }, maurice: { green: 0.3 }, fordyce: { red: 0.3, blue: 0.04, amber: 0.03 }, quapaw: { pale: 0.1 }, ozark: { red: 0.1 }, buckstaff: { brass: 0.02, dark: 0.3 }, lamar: { red: 0.04 } };

export const rowTests = [
  {
    name: 'W3-S4-01 (CD-WF3-01) Bathhouse Row is a low-poly kit: 800 triangles a house, 5,500 in all, three draw parts each (matte, gloss and its own lit glass), its colours in the vertices, no UVs',
    node: true,
    async run(t) {
      let tris = 0, prims = 0;
      for (const h of Object.keys(ROOFLINE)) {
        const m = model('bh_' + h); tris += m.tris; prims += m.parts.length;
        t.expect(m.tris <= 800 && m.bytes <= 40 * 1024, `${h}: ${m.tris} triangles, ${m.bytes} bytes`);
        t.equal(m.parts.map((p) => p.mat).sort(), ['bh_body', 'bh_gloss', 'glass_lit'], h + ': its parts');
        t.expect(m.parts.every((p) => p.prim.attributes.TEXCOORD_0 == null) && !m.j.textures && !m.j.images, h + ': no UVs and no pictures');
        for (const p of m.parts) t.expect(p.mat === 'glass_lit' ? p.colors === null : p.colors && new Set(p.colors.map(String)).size > 5, `${h} ${p.mat}: ` + (p.mat === 'glass_lit' ? 'its colour is the material\'s' : 'many colours in the vertices'));
        t.expect(m.j.materials.filter((q) => /^bh_/.test(q.name)).every((q) => (q.pbrMetallicRoughness.baseColorFactor || [1, 1, 1]).slice(0, 3).every((v) => v === 1) && !(q.extensions || {}).KHR_materials_clearcoat), h + ': the material itself is white and plain, so the two are the same in all eight');
      }
      t.log(`${tris} triangles in ${prims} draw parts`);
      t.expect(tris <= 5500 && prims <= 24, `${tris} triangles in ${prims} parts`);
    },
  },
  {
    name: 'W3-S4-01 (CD-WF3-02) the eight rooflines are the eight they were, no two alike, and each roof shows its own tile, glass or brass from above',
    node: true,
    async run(t) {
      const lines = {};
      for (const [h, was] of Object.entries(ROOFLINE)) {
        const m = model('bh_' + h), now = (lines[h] = roofline(m, -12, 12, 24));
        now.forEach((v, i) => t.expect(Math.abs(v - lifted(h, was[i])) <= 1, `${h}, strip ${i}: ${v.toFixed(1)} mm, it was ${was[i]} (${lifted(h, was[i]).toFixed(1)} lifted)`));
        t.expect(Math.abs(unlifted(h, Math.max(...now)) - Math.max(...was)) < 0.1 + 1e-6, `${h}: as tall as it was (drawn ${unlifted(h, Math.max(...now)).toFixed(2)}, lifted to ${Math.max(...now).toFixed(2)})`);
        const up = m.parts.flatMap(trisOf).filter((q) => q.up > 0.3 && q.color), all = up.reduce((s, q) => s + q.area, 0);
        for (const [hue, least] of Object.entries(ROOF[h])) { const share = up.filter((q) => HUE[hue](q.color)).reduce((s, q) => s + q.area, 0) / all; t.expect(share >= least, `${h}: ${(100 * share).toFixed(1)}% of its roof is ${hue}`); }
        if (h === 'quapaw') t.expect(m.parts.flatMap(trisOf).some((q) => q.color && HUE.turquoise(q.color)), 'quapaw: turquoise tile on its dome');
        const lit = m.parts.find((p) => p.mat === 'glass_lit');
        t.expect(trisOf(lit).some((q) => q.out > 0.5), h + ': lit windows on its front');
      }
      const names = Object.keys(lines);
      names.forEach((a, i) => names.slice(i + 1).forEach((b) => t.expect(Math.max(...lines[a].map((v, k) => Math.abs(v - lines[b][k]))) > 0.5 || JSON.stringify(ROOF[a]) !== JSON.stringify(ROOF[b]), `${a} and ${b} are told apart`)));
    },
  },
  {
    name: 'W3-S4-01 (CD-WF3-01) the shade is baked: a wall is darker at the ground and under an eave or behind a parapet than in the open',
    node: true,
    async run(t) {
      for (const h of Object.keys(ROOFLINE)) {
        const b = model('bh_' + h).parts.find((p) => p.mat === 'bh_body'), lum = (i) => b.colors[i][0] + b.colors[i][1] + b.colors[i][2], at = (f) => { const l = b.pts.map((p, i) => (f(p, i) ? lum(i) : null)).filter((v) => v != null); return l.reduce((s, v) => s + v, 0) / Math.max(1, l.length); };
        const wall = (p, i) => b.normals[i][2] < -0.9;   // the plain back wall: glTF's z is the front
        t.expect(at((p, i) => wall(p, i) && p[2] < 0.61) < 0.75 * at((p, i) => wall(p, i) && Math.abs(p[2] - 3.2) < 0.1), h + ': the foot of its walls is in the ground\'s shade');
        if (h === 'superior') t.expect(at((p, i) => b.normals[i][1] > 0.9 && Math.abs(p[2] - lifted(h, 11.45)) < 0.05 && Math.abs(p[0]) < 9.5) < 0.85 * at((p, i) => b.normals[i][1] > 0.9 && Math.abs(p[2] - lifted(h, 12.7)) < 0.05), h + ': its roof is darker behind the parapet than on top of the hatch, of the same colour');
      }
    },
  },
];

export const arlingtonTests = [
  {
    name: 'W3-S4-01 the Arlington is the size and roofline it was, with its windows on its front, in 1,300 triangles; the whole pack is 14,000 triangles and 1.1 MB at most',
    node: true,
    async run(t) {
      const m = model('arlington'), line = roofline(m, -28, 28, 28);
      t.expect(m.tris <= 1300, m.tris + ' triangles');
      const was = [[-28, 28], [0, 18], [0, 33.8]]; m.span.forEach((s, k) => s.forEach((v, i) => t.expect(Math.abs(v - was[k][i]) < 0.1, `its box: ${JSON.stringify(m.span)}`)));
      [...line.slice(0, 14)].forEach((v, i) => t.expect(Math.abs(v - line[27 - i]) < 0.6, `strip ${i}: the same on both sides`));
      t.expect(Math.max(...line.slice(6, 12)) > 33.7 && Math.max(...line.slice(13, 15)) < 26 && Math.max(...line.slice(0, 5)) < 23.5, 'two towers over a central block and two wings: ' + line.map((v) => v.toFixed(0)));
      const front = (mat) => m.parts.filter((p) => p.mat === mat).flatMap(trisOf).filter((q) => q.out > 0.5).length / 2;
      t.expect(front('glass_lit') >= 45 && front('glass_lit') + front('glass_dark') >= 84, `windows on its front: ${front('glass_lit')} lit, ${front('glass_dark')} dark`);
      const pack = MODELS.map((n) => model(n)), tris = pack.reduce((s, q) => s + q.tris, 0), prims = pack.reduce((s, q) => s + q.parts.length, 0), kb = fs.statSync(path.join(GAME, 'assets', 'models.js')).size / 1024;
      t.log(`the pack: ${tris} triangles, ${prims} draw parts, ${kb.toFixed(0)} KB`);
      t.expect(tris <= 14000 && prims <= 68 && kb <= 1.1 * 1024, `${tris} triangles in ${prims} parts, ${kb.toFixed(0)} KB`);
    },
  },
];

export const loaderTests = [
  {
    name: 'W3-S4-01 one GLTFLoader reads all fourteen models, and every one of them is on the table',
    initScript: () => {
      let three; window.__loaders = 0; window.__parsed = 0;
      Object.defineProperty(window, 'THREE', { configurable: true, get: () => three, set(v) {
        class Loader extends v.GLTFLoader { constructor(...a) { super(...a); window.__loaders++; } parse(...a) { window.__parsed++; return super.parse(...a); } }
        three = new Proxy(v, { get: (o, k) => (k === 'GLTFLoader' ? Loader : o[k]) });
      } });
    },
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).view, '3d', 'the 3D table');
      t.equal(await t.page.evaluate(() => [window.__loaders, window.__parsed]), [1, 14], 'loaders made, models read');
      t.equal(Object.keys((await t.game('landmarkInfo')).houses).length, 8, 'houses');
      t.equal([(await t.game('hardwareInfo')).flippers.map((f) => f.decal), (await t.game('bumperInfo')).length, !!(await t.game('modeInfo')).tower, (await t.game('modeInfo')).arlington.windows], [['L', 'R'], 3, true, 1], 'flippers, bumpers, tower, the Arlington with its windows');
    },
  },
];

const still = async (t, seed = 5) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true }); await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241); };
const tier = async (t, name) => { await t.game('act', 'tier', name); await t.waitFrames(8); };
const gfx = async (t) => (await t.state()).gfx;

export const gpuTests = [
  {
    name: 'W3-S4-03 (CD-WF3-03) the painting and the lettering are 20 MB or less at every tier, no second canvas of the inserts is painted, and a change of tier gives the old ones back at once; one soft disc serves every glow and shadow',
    initScript: () => { if (!localStorage.getItem('hsg-pinball:settings')) localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' })); const make = document.createElement.bind(document), list = (window.__canvases = []); document.createElement = (n, ...a) => { const e = make(n, ...a); if (/^canvas$/i.test(n)) list.push(e); return e; }; },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      await t.page.evaluate(() => { window.__canvases.length = 0; });   // the flat table has its own by now: what comes is the 3D table's
      await t.game('act', 'tier', 'high'); await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
      await still(t);
      const big = () => t.page.evaluate(() => window.__canvases.filter((c) => c.width * c.height > 400000).map((c) => [c.width, c.height]).sort((a, b) => a[0] - b[0]));
      const first = {};
      for (const name of ['high', 'medium', 'low', 'high', 'low', 'medium', 'high']) {
        await tier(t, name);
        const list = await big(), mb = list.reduce((s, [w, h]) => s + w * h * 4, 0) / 1e6, b = (await gfx(t)).buffers;
        t.equal(list.map((q) => q[0]), [b.pf, b.label].sort((p, q) => p - q), name + ': the two canvases there are, and no other');
        t.expect(mb <= 20, `${name}: ${mb.toFixed(1)} MB (it was 83.6 on high)`); first[name] ||= mb;
        t.expect(b.pf <= 2 * 522 && b.label <= 2 * 522, name + ': at most 2 px a mm');
      }
      t.log(JSON.stringify(first));
      t.expect(!/\bmask\b(?!ed)/.test(read('src', 'js', 'gfx', 'playfield.js').replace(/s\.mask/g, '')), 'playfield.js paints no mask');
      t.equal(await t.page.evaluate(() => window.__canvases.filter((c) => c.width === 64 && c.height === 64).length), 2, '64 px canvases: the soft disc, and the glow that stands in for a flasher');
      await shot(t, 'w3-s4-03-high');
    },
  },
  {
    name: 'W3-S4-03 the toys share their materials, and what the game lights or paints by itself is its own: a hit lights one bumper, each flipper has its lettering',
    async run(t) {
      await still(t);
      const { parts, mats } = (await gfx(t)).toys;
      t.log(`${parts} parts, ${mats} materials`);
      t.expect(parts <= 80 && mats <= 50, `${parts} parts in ${mats} materials (before: 136 parts with a material each)`);
      const lit = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600000); g.step(0); const rest = g.bumperInfo().map((b) => b.lit); g.act('switch', 'bumper2'); g.step(2); g.step(0); return { rest, hit: g.bumperInfo().map((b) => b.lit) }; });
      t.expect(lit.rest.every((l) => l.length === 1 && l[0] === lit.rest[0][0]), 'one lit part each, alike at rest: ' + JSON.stringify(lit.rest));
      t.expect(lit.hit[1][0] > 3 && lit.hit[0][0] === lit.rest[0][0] && lit.hit[2][0] === lit.rest[2][0], 'only the one that is hit flares: ' + JSON.stringify(lit.hit));
      t.equal((await t.game('hardwareInfo')).flippers.map((f) => f.decal), ['L', 'R'], 'each flipper its own lettering');
      const v3 = read('src', 'js', 'gfx', 'view3d.js');
      t.expect((v3.match(/, M\.apron\)/g) || []).length === 1 && /const apron = new THREE\.Mesh\(merge\(\w+\), M\.apron\)/.test(v3) && !/\[M\.apron/.test(v3), 'the apron is one draw, not six (W2-S3-05: its wings, sill and drain trough are one merged mesh, the only one in M.apron)');
    },
  },
  {
    name: 'W3-S4-03 (CD-WF3-07) the reflection on the ball is drawn when the lights change, as they begin and when they have, and every 121 frames besides, on High and on Medium; on Low once',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const frames = (n, ticks = 0) => t.page.evaluate(([k, s]) => { const g = window.__game, a = g.getState(); for (let i = 0; i < k; i++) g.step(s); const b = g.getState(); return { drawn: b.drawn - a.drawn, cubes: b.gfx.cubes - a.gfx.cubes, t: b.t }; }, [n, ticks]);
      const start = async (name) => { await tier(t, name); await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241); await frames(20, 8); };   // the lights are as they are at rest
      for (const name of ['high', 'medium']) {
        await start(name);
        t.expect((await gfx(t)).cubes > 0, name + ': it is there from the start');
        const rest = await frames(363); t.expect(rest.drawn >= 363 && Math.abs(rest.cubes - rest.drawn / 121) <= 1, `${name}: at rest ${rest.cubes} times in ${rest.drawn} frames`);
        const got = await t.page.evaluate(() => {
          const g = window.__game, n = () => g.getState().gfx.cubes, out = [n()];
          g.act('multiball', 'soak'); g.step(0); out.push(n());           // the first frame of the change
          g.step(30); g.step(0); out.push(n());                           // a quarter of a second: still changing
          g.step(60); g.step(0); out.push(n());                           // 0.75 s: it has changed
          g.step(0); g.step(0); out.push(n()); return out.map((v) => v - out[0]);
        });
        t.equal(got.slice(0, 2), [0, 1], name + ': at once when the lights begin to change');
        t.equal(got, [0, 1, 1, 2, 2], name + ': not while they change, and once more when they have');
      }
      await start('low'); const c = (await gfx(t)).cubes, l = await frames(300);
      t.equal(l.cubes, 0, 'Low: not again at rest');
      await t.page.evaluate(() => { const g = window.__game; g.act('multiball', 'soak'); g.step(0); g.step(100); g.step(0); });
      t.equal((await gfx(t)).cubes, c, 'nor when the lights change');
      t.equal((await gfx(t)).buffers.cube, 128, 'and it still has one');
    },
  },
];

export const tests = [...artTests, ...modelTests, ...rowTests, ...arlingtonTests, ...loaderTests, ...gpuTests];
