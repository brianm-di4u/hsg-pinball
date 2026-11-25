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
const art = () => JSON.parse(/window\.__PB_ART = (\{.*\});/.exec(read('assets', 'art.js'))[1]);
const USED = ['pf-full', ...Object.values(MODE_ART.map)];   // what the 3D table draws

/** Which of art.js's pictures the page has decoded as an image, and how often. */
const countImages = () => {
  const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), list = (window.__decoded = []);
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...d, set(v) { list.push(String(v)); d.set.call(this, v); } });
};
const decoded = (t) => t.page.evaluate(() => Object.fromEntries(Object.entries(window.__PB_ART).map(([k, u]) => [k, window.__decoded.filter((s) => s === u).length])));

export const artTests = [
  {
    name: 'W3-S4-02 the art pack is 0.85 MB: no painting without a use, the two spare ones are 512 px squares of about 40 KB or less, and every painting it ever shipped is archived in full',
    node: true,
    async run(t) {
      const pack = art(), items = JSON.parse(read('art-src', 'art.json')).items, kb = fs.statSync(path.join(GAME, 'assets', 'art.js')).size / 1024;
      t.log(`art.js ${kb.toFixed(0)} KB`);
      t.expect(kb <= 0.85 * 1024, `assets/art.js is ${kb.toFixed(0)} KB, under 870`);
      t.equal(Object.keys(pack).sort(), ['backglass', 'pf-mountain', 'pf-row', ...USED].sort(), 'what it holds: what the table draws, the backglass, and the two the modes are to get (OQ-WF1-02)');
      for (const n of ['pf-mountain', 'pf-row']) {
        const b = Buffer.from(pack[n].split(',')[1], 'base64');
        t.equal(webpSize(b), [512, 512], n); t.expect(b.length <= 41 * 1024, `${n}: ${b.length} bytes`);
        t.expect(b.equals(fs.readFileSync(path.join(GAME, 'art-src', 'packed', n + '-512x512.webp'))), n + ': the archive at this size is what ships, so a build encodes nothing');
      }
      const full = { backglass: [768, 1152], 'pf-full': [640, 1349], 'pf-mountain': [1536, 1024], 'pf-promenade': [1280, 853], 'pf-row': [1024, 683] };
      for (const [n, size] of Object.entries(full)) t.equal(webpSize(fs.readFileSync(path.join(GAME, 'art-src', 'packed', n + '.webp'))), size, n + ': its archive is still the whole painting');
      for (const i of items) t.expect(i.name !== 'pf-promenade', 'pf-promenade is not packed');
      t.expect(!/pf-promenade/.test(read('index.html')), 'and nothing in the game asks for it');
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
        t.expect(Buffer.from(JSON.parse(/window\.__PB_ART = (\{.*\});/.exec(fs.readFileSync(at('assets', 'art.js'), 'utf8'))[1])['pf-mountain'].split(',')[1], 'base64').equals(other), 'the archived picture, byte for byte');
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
      for (const k of ['pf-mountain', 'pf-row', 'backglass']) t.equal(n[k], 0, k + ' is not');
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
  const parts = j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => ({ node: q.name, mat: j.materials[p.material].name, tris: j.accessors[p.indices].count / 3, prim: p, normals: num(p.attributes.NORMAL), colors: p.attributes.COLOR_0 == null ? null : num(p.attributes.COLOR_0), pts: num(p.attributes.POSITION).map(([x, y, z]) => { const t = q.translation || [0, 0, 0]; return [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]; }) })));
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

export const tests = [...artTests, ...modelTests];
