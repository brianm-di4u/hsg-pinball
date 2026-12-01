// Pipeline wave 2, batch W2-B21: the hero toys' character. W3-S1-01: the flippers' crimson rubber stands 1.7 mm out of the body, so the play camera
// sees it all round. W3-S1-02: the spinner has no crossbar over the lane, its posts stand on the lane's edges and its pivot over a ball's top,
// so a 27 mm ball and the plate's whole turn clear the bracket (toys.py and tools/pack-models.mjs check it). W3-S1-01 too: the bats' SPA CITY is in
// the game's Rokkitt Bold, fitted to the narrower body, and the flat table's bats taper as the ball meets them, in their rubber round a cream body.
// W3-S1-04: each Thermal Springs bumper's cap has a sign of its own round the shared Rokkitt Bold 143°F; Derby Day's horses gallop as 7×5 horses,
// and the Raid's picture is a club's door under a searchlight, not a slot machine. B21_PICTURES=1 adds the before and after pictures (B21_TAG).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R } from '../src/js/sim/physics.js';
import { TOYS } from '../src/js/gfx/hardware.js';
import { DMD, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAG = process.env.B21_TAG || 'after';
const BUMPERS = compileTable(spec).circles.filter((c) => /^bumper/.test(c.name || ''));
const T = compileTable(spec);

/** A model in art-src/models: its nodes, each with its parts (material, points [x, y, z] in mm with z up and the node's offset added, and `fill`:
 *  points 8 steps across each of its triangles, as a strut has points only at its two ends). */
function model(name, file = path.join(GAME, 'art-src', 'models', name + '.glb')) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const at = (a, v) => (v.byteOffset || 0) + (a.byteOffset || 0);
  const vec = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView]; return Array.from({ length: a.count }, (_, q) => [0, 1, 2].map((c) => bin.readFloatLE(at(a, v) + q * (v.byteStride || 12) + 4 * c))); };
  const ids = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'] }[a.componentType]; return Array.from({ length: a.count }, (_, q) => bin[get](at(a, v) + q * size)); };
  const nodes = {};
  for (const q of j.nodes.filter((o) => o.mesh != null)) {
    const t = q.translation || [0, 0, 0];
    nodes[q.name] = { at: t.map((v) => v * 1000), parts: j.meshes[q.mesh].primitives.map((p) => {
      const pts = vec(p.attributes.POSITION).map(([x, y, z]) => [(x + t[0]) * 1000, -(z + t[2]) * 1000, (y + t[1]) * 1000]), id = ids(p.indices), fill = [];
      for (let k = 0; k < id.length; k += 3) { const [A, B, C] = [0, 1, 2].map((e) => pts[id[k + e]]); for (let s = 0; s <= 8; s++) for (let u = 0; u <= 8 - s; u++) fill.push([0, 1, 2].map((c) => A[c] + ((B[c] - A[c]) * s) / 8 + ((C[c] - A[c]) * u) / 8)); }
      return { mat: j.materials[p.material].name, pts, fill };
    }) };
  }
  return nodes;
}

// how far a point (bat mm, pivot at 0, along +x) is outside the bat the ball meets: the capsule of its two circles (negative inside)
const outside = (f) => (px, py) => { const b = (f.r0 - f.r1) / f.len, a = Math.sqrt(1 - b * b), yy = Math.abs(py), k = a * px - b * yy; return k < 0 ? Math.hypot(px, yy) - f.r0 : k > a * f.len ? Math.hypot(px - f.len, yy) - f.r1 : a * yy + b * px - f.r0; };
const range = (v) => [Math.min(...v), Math.max(...v)];

/** Runs a Node tool of a copy of the game in a folder of its own, after `change(dir)`. */
function inCopy(parts, tool, args, change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pinball-w2-b21-'));
  try {
    for (const p of ['package.json', ...parts]) fs.cpSync(path.join(GAME, p), path.join(dir, p), { recursive: true });
    change(dir);
    const r = spawnSync(process.execPath, [path.join(dir, tool), ...args], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
/** Rewrites the JSON half of a GLB. */
function reGlb(dir, name, edit) {
  const f = path.join(dir, 'art-src', 'models', name + '.glb'), b = fs.readFileSync(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n));
  edit(j);
  let s = Buffer.from(JSON.stringify(j)); s = Buffer.concat([s, Buffer.alloc((4 - (s.length % 4)) % 4, 32)]);
  const head = Buffer.from(b.subarray(0, 20)); head.writeUInt32LE(s.length, 12); head.writeUInt32LE(20 + s.length + b.length - 20 - n, 8);
  fs.writeFileSync(f, Buffer.concat([head, s, b.subarray(20 + n)]));
}

// a game in the page held still, its ball waiting in the shooter lane, the opening over
async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
}
// the colours of the flat table's canvas at table points [x, y] (mm)
const flatAt = (t, pts) => t.page.evaluate((list) => { const c = document.getElementById('c2d'), r = c.getBoundingClientRect(), k = c.width / r.width, g = c.getContext('2d'); return list.map(([x, y]) => { const [sx, sy] = window.__game.viewScreen(x, y); return Array.from(g.getImageData(Math.round(sx * k), Math.round(sy * k), 1, 1).data.slice(0, 3)); }); }, pts);
const red = ([r, g]) => r > 140 && g < 110 && r - g > 70, cream = ([r, g, b]) => r > 200 && g > 190 && b > 175;

const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w2-b21', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
// a close crop of the page round a point of the table (mm, height mm) at the play camera, `w` x `h` CSS px
async function crop(t, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([a, b, q]) => { const r = document.getElementById('gl').getBoundingClientRect(), p = window.__game.viewScreen(a, b, q); return [r.left + p[0], r.top + p[1]]; }, [x, y, z]);
  const vw = t.page.viewportSize(), x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
const play = (t, from, n, ms = 100, ticks = 12) => t.page.evaluate(([a, b, c, d]) => { const g = window.__game; for (let i = 1; i <= b; i++) { g.act('clock', a + i * c); g.step(d); } return a + b * c; }, [from, n, ms, ticks]);
// Before and after pictures (ruling 15): the play camera, the bats at rest and up, the spinner still and turning, the bumpers' caps, the flat bats and the
// Raid's picture on the display (the Derby's horses are tested on the display's dots, below)
export const pictures = [
  {
    name: 'W2-B21 pictures: the table, the flippers, the spinner, the bumpers, the flat table\'s flippers and the display',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.page.waitForTimeout(1500);   // the display face, if it was still loading
      const mob = t.viewport === 'mobile', FL = mob ? [300, 150] : [460, 220], SP = mob ? [120, 150] : [200, 220], BU = mob ? [190, 150] : [300, 230];
      const bx = BUMPERS.reduce((q, b) => q + b.x, 0) / BUMPERS.length, by = BUMPERS.reduce((q, b) => q + b.y, 0) / BUMPERS.length;
      let at = await play(t, 900000, 4); await t.waitFrames(6);
      await t.page.screenshot({ path: path.join(DIR(t), 'serve-' + TAG + '.png') });
      await crop(t, 'flippers', [242.5, 150, 0], ...FL);
      await crop(t, 'spinner', [TOYS.spinner.x, TOYS.spinner.y, 15], ...SP);
      await crop(t, 'bumpers', [bx, by, 10], ...BU);
      await t.game('act', 'camera', { x: 150, y: 140, dist: 190, pitch: 0.32, yaw: 0 }); at = await play(t, at, 2); await t.waitFrames(4);
      await t.page.screenshot({ path: path.join(DIR(t), 'close-flipper-' + TAG + '.png') });
      await t.game('act', 'camera', { x: 36, y: 690, dist: 170, pitch: 0.9, yaw: 0 }); at = await play(t, at, 2); await t.waitFrames(4);
      await t.page.screenshot({ path: path.join(DIR(t), 'close-spinner-' + TAG + '.png') });
      await t.game('act', 'camera', { x: bx, y: by, dist: 260, pitch: 0.32, yaw: 0 }); at = await play(t, at, 2); await t.waitFrames(4);
      await t.page.screenshot({ path: path.join(DIR(t), 'close-bumpers-' + TAG + '.png') });
      await t.game('act', 'camera', null); at = await play(t, at, 2); await t.waitFrames(4);
      await t.game('act', 'flip', 'L', true); await t.game('act', 'flip', 'R', true); at = await play(t, at, 3, 50, 6); await t.waitFrames(4);
      await crop(t, 'flippers-up', [242.5, 150, 0], ...FL);
      await t.game('act', 'flip', 'L', false); await t.game('act', 'flip', 'R', false);
      await t.game('act', 'switch', 'spinner'); at = await play(t, at, 1, 40, 4); await t.waitFrames(3);
      await crop(t, 'spinner-turning', [TOYS.spinner.x, TOYS.spinner.y, 15], ...SP);
      await t.game('act', 'tier', '2d'); await t.waitFrames(4);
      await crop(t, 'flat-flippers', [242.5, 150, 0], ...FL);
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      await t.game('applySettings', { motion: 'reduced' }); await t.game('act', 'mode', 2); await t.game('step', 2); await t.waitFrames(3);
      await t.page.locator('#dmd').screenshot({ path: path.join(DIR(t), 'dmd-raid-' + TAG + '.png') });
      await t.game('applySettings', { motion: 'full' }); await t.game('act', 'clock', null);
    },
  },
];

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W3-S1-01
  {
    name: 'W3-S1-01 the flipper\'s crimson rubber stands 1.6 to 1.8 mm out of the body all round, its edge still the bat the ball meets',
    node: true,
    async run(t) {
      const f = T.flippers[0], m = model('flipper').flipper, out = outside(f);
      const rubber = m.parts.find((p) => p.mat === 'flipper_rubber'), body = m.parts.find((p) => p.mat === 'flipper_body');
      const edge = range(rubber.pts.filter((p) => Math.abs(p[2] - 5) < 0.01).map((p) => out(p[0], p[1])));
      t.expect(edge[0] > -0.02 && edge[1] < 0.02, 'the rubber\'s edge is the bat\'s all round: ' + edge.map((v) => v.toFixed(3)));
      const flange = range(body.pts.filter((p) => p[2] > 7.5 && p[2] < 9.5).map((p) => out(p[0], p[1])));
      t.expect(flange[0] > -1.8 - 0.02 && flange[1] < -1.6 + 0.02, 'the top flange stands 1.6 to 1.8 mm inside it all round: ' + flange.map((v) => v.toFixed(3)));
      const widest = Math.max(...body.pts.map((p) => out(p[0], p[1])));
      t.expect(widest <= -1.6 + 0.02, 'and nothing of the body reaches further: ' + widest.toFixed(3));
      const rz = range(rubber.pts.map((p) => p[2])), bz = range(body.pts.map((p) => p[2]));
      t.expect(rz[0] > bz[0] && rz[1] < bz[1], 'the rubber sits in the body\'s groove, between its flanges: z ' + rz.map((v) => v.toFixed(1)) + ' in ' + bz.map((v) => v.toFixed(1)));
    },
  },
  {
    name: 'W3-S1-01 the bats\' SPA CITY is painted in the game\'s Rokkitt Bold once it has loaded, each bat with its own, turned to read upright',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.page.waitForFunction(() => window.__game.hardwareInfo().flippers.every((f) => f.fontLoaded), null, { timeout: 15000 });
      const f = (await t.game('hardwareInfo')).flippers;
      t.equal(f.map((q) => q.decal), ['L', 'R'], 'each bat its own lettering, the right one turned');
      t.expect(f.every((q) => /^(700|bold) .*Rokkitt/.test(q.font || '')), 'in Rokkitt Bold: ' + f.map((q) => q.font));
    },
  },
  {
    name: 'W3-S1-01 on the flat table a bat tapers from its pivot to its tip as the ball meets it, its crimson rubber round a cream body',
    async run(t) {
      await still(t);
      const s0 = await t.state();
      await t.game('act', 'tier', '2d'); await t.waitFrames(4);
      for (const F of T.flippers) {
        const b = (F.r0 - F.r1) / F.len, a = Math.sqrt(1 - b * b), half = (u) => (F.r0 - b * u) / a;   // the bat's half width along its straight sides
        const at = (u, v) => [F.x + u * Math.cos(F.rest) - v * Math.sin(F.rest), F.y + u * Math.sin(F.rest) + v * Math.cos(F.rest)];
        const vs = Array.from({ length: 81 }, (_, i) => -16 + i * 0.4);
        const mid = await flatAt(t, vs.map((v) => at(44, v))), tip = await flatAt(t, vs.map((v) => at(F.len, v)));
        t.expect(cream(mid[40]), `${F.side}: the middle of the bat is its cream body: ${mid[40]}`);
        for (const sgn of [-1, 1]) {
          const edge = vs.map((v, i) => [v * sgn, mid[i]]).filter(([v, c]) => v > half(44) - 2.4 && v < half(44) + 0.6 && red(c));
          t.expect(edge.length > 0, `${F.side}: its crimson rubber along the ${sgn < 0 ? 'right' : 'left'} edge, ${half(44).toFixed(1)} mm out`);
        }
        // the tip: what the bat covers at rest and not raised, across the line through its tip's middle
        await t.game('act', 'flip', F.side, true); await t.game('step', 12); await t.waitFrames(3);
        const up = await flatAt(t, vs.map((v) => at(F.len, v)));
        await t.game('act', 'flip', F.side, false); await t.game('step', 24); await t.waitFrames(3);
        const covered = vs.filter((v, i) => Math.abs(tip[i][0] - up[i][0]) + Math.abs(tip[i][1] - up[i][1]) + Math.abs(tip[i][2] - up[i][2]) > 60).map(Math.abs);
        t.expect(covered.length > 0 && Math.max(...covered) <= F.r1 + 1, `${F.side}: at its tip the bat is ${F.r1} mm either side, as it plays: it covers ${covered.length ? Math.max(...covered).toFixed(1) : 'nothing'} mm`);
      }
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W3-S1-04
  {
    name: 'W3-S1-04 each Thermal Springs bumper wears its own cap, a sign of its own (the springs, the mountain, a bathhouse) round the shared 143°F in Rokkitt Bold',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.page.waitForFunction(() => window.__game.bumperInfo().every((b) => b.capFontLoaded), null, { timeout: 15000 });
      const b = await t.game('bumperInfo');
      t.equal(b.map((q) => q.emblem), ['springs', 'mountain', 'bathhouse'], 'three signs, one each');
      t.expect(b.every((q) => q.capOwn), 'each cap its own material and picture: ' + b.map((q) => q.capOwn));
      t.expect(b.every((q) => /^(700|bold) .*Rokkitt/.test(q.capFont || '')), 'the 143°F in Rokkitt Bold: ' + b[0].capFont);
      // the caps still warm with the springs, all three (W3-S2-02)
      await t.game('setState', { features: { springTemp: 143, boilUntil: 0 } }); await t.game('step', 1);
      const hot = await t.game('bumperInfo');
      t.expect(hot.every((q) => q.capStep === 12) && hot[0].cap !== b[0].cap, 'and they warm with the springs: ' + b[0].cap + ' to ' + hot[0].cap);
      await t.game('setState', { features: { springTemp: 100, boilUntil: 0 } }); await t.game('step', 1);
    },
  },
  {
    name: 'W3-S1-04 Derby Day\'s race runs four 7×5 horses, their noses at their places, galloping in full motion and still under reduced motion',
    node: true,
    async run(t) {
      const horses = [40, 63, 20, 0], c = { text: 'DERBY DAY', sub: 'YOU 2ND · 40%', ms: 900, prio: 2, anim: { kind: 'derby', horses } };
      const at = (still, age) => { const d = new DMD(); d.push(c); d.frame(0, () => {}, still); d.frame(age, () => {}, still); return d.buf; };
      const lane = (buf, i) => { const y = 1 + i * 8, pts = []; for (let r = y + 1; r <= y + 5; r++) for (let x = 18; x < 125; x++) if (buf[r * DW + x] >= 2) pts.push([x, r]); return pts; };
      for (let i = 0; i < 4; i++) {
        const p = lane(at(true, 300), i), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
        const box = [Math.max(...xs) - Math.min(...xs) + 1, Math.max(...ys) - Math.min(...ys) + 1];
        t.equal(box, [7, 5], `horse ${i + 1} is 7 by 5 dots`);
        t.equal(Math.max(...xs), Math.max(18 + 6, 22 + Math.round(horses[i])), `horse ${i + 1}: its nose at its place`);
        t.expect(p.length < 20, `and a horse's shape, not a block: ${p.length} dots`);
      }
      const key = (b) => Array.from(b).join('');
      t.expect(key(at(false, 0)) !== key(at(false, 120)), 'they gallop in full motion');
      t.expect(key(at(true, 0)) === key(at(true, 120)) && key(at(true, 0)) === key(at(true, 600)), 'and hold still under reduced motion');
    },
  },
  {
    name: 'W3-S1-04 the Raid\'s picture on the display is a club\'s shut door on the Row under a searchlight\'s beam, not a slot machine',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true });
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      await t.game('act', 'mode', 2); await t.game('step', 2);
      await t.page.waitForFunction(() => { window.__game.step(0); return /RAID/.test(window.__game.getState().dmd.text || ''); }, null, { timeout: 8000 });
      const rows = await t.game('dmdRows'), dot = (x, y) => +rows[y][x];
      t.expect(dot(6, 26) === 3 && dot(22, 26) === 3, 'the club\'s front either side of its door: ' + [dot(6, 26), dot(22, 26)]);
      t.expect(dot(14, 24) === 0 && dot(14, 27) === 0, 'its door shut and dark: ' + [dot(14, 24), dot(14, 27)]);
      let beam = 0; for (let y = 2; y < 14; y++) for (let x = 25; x < 36; x++) if (dot(x, y) > 0) beam++;
      t.expect(beam > 12, 'a searchlight\'s beam over it: ' + beam + ' dots');
      await t.game('applySettings', { motion: 'full' });
    },
  },
  // ------------------------------------------------------------------------------------------------------ W3-S1-02
  {
    name: 'W3-S1-02 a 27 mm ball anywhere across Central Avenue meets nothing of the spinner but its plate, and the plate turns all the way round clear of the bracket and the floor',
    node: true,
    async run(t) {
      const m = model('spinner'), trig = spec.triggers.find((q) => q.name === 'spinner'), c = Math.abs(trig.b[0] - trig.a[0]) / 2 - BALL_R;   // a ball's middle runs up to c either side
      t.equal([trig.a[0] + c + BALL_R, trig.b[0] - c - BALL_R], [TOYS.spinner.x, TOYS.spinner.x], 'the spinner stands in the middle of its lane');
      let deep = [-Infinity, ''];
      for (const [node, q] of Object.entries(m)) for (const p of q.parts) if (p.mat !== 'spinner_plate') for (const [x, , z] of p.fill) { const d = BALL_R - Math.hypot(Math.max(0, Math.abs(x) - c), z - BALL_R); if (d > deep[0]) deep = [d, node + ' ' + p.mat]; }
      t.expect(deep[0] < 0, `the nearest part to a ball (${deep[1]}) is ${(-deep[0]).toFixed(2)} mm clear of it`);
      const pivot = m.spinner_plate.at[1], plate = m.spinner_plate.parts.filter((p) => p.mat === 'spinner_plate').flatMap((p) => p.fill);
      const R = Math.max(...plate.map(([, y, z]) => Math.hypot(y, z - pivot))), X = Math.max(...plate.map(([x]) => Math.abs(x)));
      const near = Math.min(...m.spinner_bracket.parts.flatMap((p) => p.fill).filter(([x]) => Math.abs(x) <= X + 1).map(([, y, z]) => Math.hypot(y, z - pivot)));
      t.expect(near > R, `nothing of the bracket within the plate's ${X.toFixed(1)} mm (and 1 more) either side and ${R.toFixed(1)} mm of its pivot: the nearest ${near}`);
      t.expect(pivot - R > 0 && pivot - 0.45 > 2 * BALL_R, `the plate's turn stays over the floor (${(pivot - R).toFixed(1)} mm) and the axle over a ball's top: pivot ${pivot.toFixed(1)} mm`);
      t.equal([+pivot.toFixed(2), Math.round(R)], [TOYS.spinner.axle, TOYS.spinner.swing], 'hardware.js has the pivot and the plate (check-layout projects the plate swung flat there)');
    },
  },
  {
    name: 'W3-S1-02 tools/pack-models.mjs refuses a spinner in a ball\'s way, one whose plate meets its bracket, and one whose pivot is not where hardware.js says',
    node: true,
    async run(t) {
      const parts = ['tools/pack-models.mjs', 'src', 'art-src/models', 'assets/models.js'];
      const ok = inCopy(parts, 'tools/pack-models.mjs', ['--check'], () => {});
      t.expect(ok.code === 0, 'as committed it passes: ' + ok.out.trim());
      const across = inCopy(parts, 'tools/pack-models.mjs', ['--check'], (d) => reGlb(d, 'spinner', (j) => { j.nodes.find((q) => q.name === 'spinner_bracket').translation = [0.003, 0, 0]; }));
      t.expect(across.code === 1 && /spinner_bracket \(chrome\) reaches [\d.]+ mm into a 27 mm ball's way/.test(across.out) && /the plate's turn \([\d.]+ mm about its pivot\) meets the bracket/.test(across.out), 'the bracket 3 mm across the lane: ' + across.out.trim());
      const low = inCopy(parts, 'tools/pack-models.mjs', ['--check'], (d) => reGlb(d, 'spinner', (j) => { j.nodes.find((q) => q.name === 'spinner_plate').translation[1] = 0.018; }));
      t.expect(low.code === 1 && /spinner_plate \(chrome\) reaches [\d.]+ mm into a 27 mm ball's way/.test(low.out) && /its pivot is at 18\.00 mm/.test(low.out), 'the pivot at 18 mm, where it was: ' + low.out.trim());
      const told = inCopy(parts, 'tools/pack-models.mjs', ['--check'], (d) => { const f = path.join(d, 'src', 'js', 'gfx', 'hardware.js'), s = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, s.replace(/swing: 14, axle: 28/, 'swing: 14, axle: 18')); });
      t.expect(told.code === 1 && /hardware\.js TOYS\.spinner says 18 and 14/.test(told.out), 'hardware.js left at 18: ' + told.out.trim());
      const toys = fs.readFileSync(path.join(GAME, 'art-src', 'blender', 'toys.py'), 'utf8');
      t.expect(/if name == 'spinner': i\['fail'\] \+= spinner_clear\(p\)/.test(toys), 'toys.py checks it too, and an export that fails it ends with exit 1');
    },
  },
  ...(process.env.B21_PICTURES ? pictures : []),
];
