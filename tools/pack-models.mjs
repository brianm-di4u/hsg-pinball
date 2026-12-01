// Blender exports (art-src/models/*.glb, built by art-src/blender/toys.py) → assets/models.js, a classic script
// setting window.__PB_MODELS = {name: base64 GLB}. The game parses them with GLTFLoader.parse (file:// safe).
//   node tools/pack-models.mjs            check the GLBs, then write the pack
//   node tools/pack-models.mjs --check    check them, and that the pack that ships is made of them (npm run verify)
// Exit 1, and nothing written, when a model the game places is missing or one it never places is there, a part it paints on has no UVs that fill
// 0..1, a node it moves is gone, a model brings images or is not quantized, the flipper or a pop bumper is not the shape the ball meets in
// table-spa-city.js, or the pack is over its ceilings.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BATHHOUSES, spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R } from '../src/js/sim/physics.js';
import { TOYS } from '../src/js/gfx/hardware.js';
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(GAME, 'art-src', 'models'), PACK = path.join(GAME, 'assets', 'models.js');
const MOST = { tris: 14000, prims: 68, kb: 760 };   // the whole pack: triangles, draw parts, KB of models.js. They only come down
const UV = { bumper: 'bumper_cap', spinner: 'spinner_plate', vapors: 'sign_panel', flipper: 'flipper_body' };
const MOVES = { bumper: ['bumper_skirt'], spinner: ['spinner_plate'], tower: ['tower_mast1', 'tower_mast2', 'tower_mast3', 'tower_deck', 'tower_beacon'] };
const problems = [], out = {}, sum = { tris: 0, prims: 0 };
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.glb')).sort()) {
  const name = f.replace(/\.glb$/, ''), b = fs.readFileSync(path.join(dir, f)), bad = (s) => problems.push(`${name}: ${s}`);
  out[name] = b.toString('base64');
  const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), prims = j.meshes.flatMap((m) => m.primitives);
  sum.prims += prims.length;
  for (const p of prims) sum.tris += j.accessors[p.indices ?? p.attributes.POSITION].count / 3;
  if (!(j.extensionsRequired || []).includes('KHR_mesh_quantization') || prims.some((p) => j.accessors[p.attributes.NORMAL].componentType === 5126)) bad('it is not quantized (toys.py does it)');
  if ((j.images || []).length) bad('it brings images: materials are plain colours');
  for (const k of MOVES[name] || []) if (!j.nodes.some((q) => q.name === k)) bad(`no node ${k}, which the game moves`);
  if (!UV[name]) continue;
  const uv = prims.filter((p) => j.materials[p.material]?.name === UV[name] && p.attributes.TEXCOORD_0 != null).flatMap((p) => {   // floats, or the 8- and 16-bit fractions of a quantized export
    const a = j.accessors[p.attributes.TEXCOORD_0], v = j.bufferViews[a.bufferView], [size, get, one] = { 5121: [1, 'readUInt8', 255], 5123: [2, 'readUInt16LE', 65535], 5126: [4, 'readFloatLE', 1] }[a.componentType];
    return Array.from({ length: a.count }, (_, i) => [0, 1].map((c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 2 * size) + c * size) / one));
  });
  if (!uv.length) bad(`${UV[name]} has no UVs`);
  else if ([0, 1].some((c) => Math.abs(Math.min(...uv.map((q) => q[c]))) > 0.02 || Math.abs(Math.max(...uv.map((q) => q[c])) - 1) > 0.02)) bad(`the UVs of ${UV[name]} do not fill 0..1`);
}
// W3-S1-02: a ball runs anywhere across Central Avenue under the spinner (its switch spans the lane): nothing of the spinner but its plate may stand
// in a 27 mm ball's way, the plate's whole turn about its pivot meets nothing of the bracket and stays over the floor, and the pivot is where
// hardware.js says (tools/check-layout.mjs projects the plate swung flat at that height). Points are checked across every triangle, not only at its corners.
if (out.spinner) try {
  const b = Buffer.from(out.spinner, 'base64'), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), bad = (s) => problems.push('spinner: ' + s);
  const parts = j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => {
    const a = j.accessors[p.attributes.POSITION], v = j.bufferViews[a.bufferView], t = q.translation || [0, 0, 0];
    const pt = (i) => [0, 1, 2].map((c) => bin.readFloatLE((v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 12) + 4 * c) + t[c]);
    const ia = j.accessors[p.indices], iv = j.bufferViews[ia.bufferView], [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'] }[ia.componentType];
    const pts = [];
    for (let k = 0; k < ia.count; k += 3) {
      const [A, B, C] = [0, 1, 2].map((e) => pt(bin[get]((iv.byteOffset || 0) + (ia.byteOffset || 0) + (k + e) * size)));
      for (let s = 0; s <= 8; s++) for (let u = 0; u <= 8 - s; u++) { const q = [0, 1, 2].map((c) => A[c] + ((B[c] - A[c]) * s) / 8 + ((C[c] - A[c]) * u) / 8); pts.push([q[0] * 1000, -q[2] * 1000, q[1] * 1000]); }   // mm, z up
    }
    return { node: q.name, mat: j.materials[p.material].name, pts };
  }));
  const trig = spec.triggers.find((q) => q.name === 'spinner'), lane = Math.abs(trig.b[0] - trig.a[0]) / 2, c = lane - BALL_R;   // a ball's middle runs up to c either side
  const plateNode = j.nodes.find((q) => q.name === 'spinner_plate'), pivot = plateNode ? (plateNode.translation || [0, 0, 0])[1] * 1000 : 0;
  let deep = [-1, ''];
  for (const p of parts) if (p.mat !== 'spinner_plate') for (const [x, , z] of p.pts) { const d = BALL_R - Math.hypot(Math.max(0, Math.abs(x) - c), z - BALL_R); if (d > deep[0]) deep = [d, `${p.node} (${p.mat})`]; }
  if (deep[0] > 0) bad(`${deep[1]} reaches ${deep[0].toFixed(2)} mm into a ${2 * BALL_R} mm ball's way`);
  const plate = parts.filter((p) => p.mat === 'spinner_plate').flatMap((p) => p.pts);
  const R = plate.reduce((m, [, y, z]) => Math.max(m, Math.hypot(y, z - pivot)), 0), X = plate.reduce((m, [x]) => Math.max(m, Math.abs(x)), 0);
  let hit = -1;
  for (const p of parts) if (p.node === 'spinner_bracket') for (const [x, y, z] of p.pts) if (Math.abs(x) <= X) hit = Math.max(hit, R - Math.hypot(y, z - pivot));
  if (hit > 0) bad(`the plate's turn (${R.toFixed(1)} mm about its pivot) meets the bracket by ${hit.toFixed(2)} mm`);
  if (pivot - R < 0) bad(`the plate's turn goes ${(R - pivot).toFixed(2)} mm under the floor`);
  if (Math.abs(pivot - TOYS.spinner.axle) > 0.05 || Math.abs(Math.round(R) - TOYS.spinner.swing) > 0.5) bad(`its pivot is at ${pivot.toFixed(2)} mm and its plate ${R.toFixed(1)} mm long; hardware.js TOYS.spinner says ${TOYS.spinner.axle} and ${TOYS.spinner.swing}`);
} catch (e) { problems.push('spinner: its points could not be read: ' + e.message); }
// W6-S6-04 / W3-S5-04 (CD-WF3-05): the flipper and the pop bumper are the shapes the ball meets in table-spa-city.js. The flipper's rubber reaches
// the bat's heel and tip and its width and stays inside the capsule of its two circles (as view3d.js places it, at scale 1000); the bumper, drawn at
// r/25 of its 25 mm toy, meets a ball at the physics circle with its cap and nothing of it reaches into a ball touching that circle.
const verts = (name) => { const b = Buffer.from(out[name], 'base64'), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  return j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => { const a = j.accessors[p.attributes.POSITION], v = j.bufferViews[a.bufferView], t = q.translation || [0, 0, 0];
    return { mat: j.materials[p.material].name, pts: Array.from({ length: a.count }, (_, i) => [0, 1, 2].map((c) => (bin.readFloatLE((v.byteOffset || 0) + (a.byteOffset || 0) + i * (v.byteStride || 12) + 4 * c) + t[c]) * 1000)).map(([x, y, z]) => [x, -z, y]) }; })); };
if (out.flipper) try {
  const F = spec.flippers[0], all = verts('flipper'), rub = all.filter((p) => p.mat === 'flipper_rubber').flatMap((p) => p.pts), ext = (k, f) => f(...rub.map((q) => q[k]));
  const b = (F.r0 - F.r1) / F.len, a = Math.sqrt(1 - b * b), past = ([x, y]) => { const u = Math.abs(y), k = a * x - b * u; return k < 0 ? Math.hypot(x, u) - F.r0 : k > a * F.len ? Math.hypot(x - F.len, u) - F.r1 : a * u + b * x - F.r0; };
  const span = [ext(0, Math.min) + F.r0, ext(0, Math.max) - F.len - F.r1, ext(1, Math.min) + F.r0, ext(1, Math.max) - F.r0], most = Math.max(...all.flatMap((p) => p.pts.map(past)));
  if (!rub.length || span.some((d) => Math.abs(d) > 0.05)) problems.push(`flipper: its rubber spans ${ext(0, Math.min).toFixed(2)}..${ext(0, Math.max).toFixed(2)} by ${ext(1, Math.min).toFixed(2)}..${ext(1, Math.max).toFixed(2)} mm; the bat is -${F.r0}..${F.len + F.r1} by ±${F.r0}`);
  if (most > 0.05) problems.push(`flipper: it stands ${most.toFixed(2)} mm outside the bat the ball meets`);
} catch (e) { problems.push('flipper: its points could not be read: ' + e.message); }
if (out.bumper) try {
  const R = spec.circles.find((c) => c.kind === 'BUMPER').r, s = R / 25, pts = verts('bumper').flatMap((p) => p.pts.map(([x, y, z]) => [Math.hypot(x, y) * s, z * s, p.mat]));
  const into = Math.max(...pts.map(([r, z]) => BALL_R - Math.hypot(R + BALL_R - r, z - BALL_R))), cap = Math.max(...pts.filter((q) => q[2] === 'bumper_cap').map((q) => q[0]));
  if (into > 0.05) problems.push(`bumper: it reaches ${into.toFixed(2)} mm into a ball touching its ${R} mm circle`);
  if (!(Math.abs(cap - R) <= 0.05)) problems.push(`bumper: its cap is ${cap.toFixed(2)} mm round, the circle the ball meets ${R}`);
  const meet = Math.max(0, ...pts.filter(([, z]) => z >= 0 && z <= 2 * BALL_R).map(([r]) => r)), low = Math.min(...pts.map(([, z]) => z));
  if (meet < R - 0.5 || low < -0.01) problems.push(`bumper: at a ball's height (0..${2 * BALL_R} mm) it is ${meet.toFixed(2)} mm round, not the ${R} mm the ball meets, and its foot is at ${low.toFixed(2)} mm`);
} catch (e) { problems.push('bumper: its points could not be read: ' + e.message); }
const view = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view3d.js'), 'utf8');
const placed = [...view.matchAll(/place\('(\w+)'/g)].flatMap(([, n]) => (n === 'bh_' ? BATHHOUSES.map((h) => n + h.toLowerCase()) : [n]));
for (const n of placed) if (!out[n]) problems.push(`${n}: the game places it and there is no ${n}.glb`);
for (const n of Object.keys(out)) if (!placed.includes(n)) problems.push(`${n}: nothing in view3d.js places it`);
const js = `/* GENERATED by tools/pack-models.mjs from art-src/models/*.glb (art-src/blender/toys.py). */\nwindow.__PB_MODELS = ${JSON.stringify(out)};\n`, kb = js.length / 1024;
if (sum.tris > MOST.tris) problems.push(`${sum.tris} triangles, over ${MOST.tris}`);
if (sum.prims > MOST.prims) problems.push(`${sum.prims} draw parts, over ${MOST.prims}`);
if (kb > MOST.kb) problems.push(`assets/models.js would be ${kb.toFixed(0)} KB, over ${MOST.kb}`);
const check = process.argv.includes('--check');
if (check && (!fs.existsSync(PACK) || fs.readFileSync(PACK, 'utf8') !== js)) problems.push('assets/models.js is not the pack of these GLBs: run npm run pack:models');
if (!check && !problems.length) fs.writeFileSync(PACK, js);
if (problems.length) { console.log(problems.map((p) => 'pack-models: ' + p).join('\n')); process.exitCode = 1; }
else console.log(`assets/models.js: ${Object.keys(out).length} models, ${kb.toFixed(0)} KB, ${sum.tris} triangles in ${sum.prims} draw parts${check ? ', and it is the pack of these GLBs' : ''}`);
