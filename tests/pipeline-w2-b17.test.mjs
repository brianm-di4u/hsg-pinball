// Pipeline wave 2, batch W2-B17: environment, storytelling and scale. W3-S4-09: the plunger is held by a strike plate at the cabinet's front, with a
// spring the pull squeezes, so nothing of it is drawn in front of the table; each outlane's kicker is a brass plate that flashes with its solenoid
// when it gives a ball back. W3-S3-01: the bathhouses are drawn tall in toys.py instead of stretched 1.72 times by the game, and stand on a stone
// curb along each bank instead of sunk 2.2 mm into the table.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { PLUNGER, plungerSpan, KICKER, kickerAt, chevronX, rollovers, CHEVRONS, ROW_CURB, rowCurbs } from '../src/js/gfx/hardware.js';

const T = compileTable(spec);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function serve(t, seed = 2) { await t.game('newGame', { balls: 3, seed }); await t.game('pause'); await t.game('step', 60); }

const plungerTests = [
  {
    name: 'W3-S4-09 the plunger: its rod and spring run from the plate at y 0 to the back of the tip at every pull, and the spring is squeezed as it is pulled',
    node: true,
    async run(t) {
      const pl = T.plunger;
      for (let pull = 0; pull <= pl.maxPull; pull += 5) {
        const s = plungerSpan(pl, pull);
        t.expect(s.from >= 0 && s.to - s.from > 10 && Math.abs(s.to - (pl.y - pull - PLUNGER.tip)) < 1e-9, `pull ${pull}: from ${s.from} to ${s.to}`);
      }
      const rest = plungerSpan(pl, 0), full = plungerSpan(pl, pl.maxPull);
      t.equal(rest.squeeze, 1, 'at rest the spring is at its length');
      t.expect(full.squeeze < 0.45 && full.squeeze > 0.25, 'at a full pull it is squeezed to ' + full.squeeze.toFixed(2));
      t.expect(PLUNGER.plate.y >= 0 && PLUNGER.spring.r > PLUNGER.rod + PLUNGER.spring.wire && PLUNGER.spring.r + PLUNGER.spring.wire < (pl.x1 - pl.x0) / 2, 'the spring is round the rod and inside the lane');
    },
  },
  {
    name: 'W3-S4-09 a kicker plate lies in each outlane under its switch, clear of the chevrons and the rollover wire, and low enough to roll over',
    node: true,
    async run(t) {
      const ks = kickerAt(T), cx = chevronX(T), wire = rollovers(T).filter(([n]) => n === 'outL' || n === 'outR');
      t.equal(ks.map((k) => k.side), ['L', 'R']);
      ks.forEach((k, i) => {
        t.equal(k.x, cx[i], k.side + ': in the middle of its outlane');
        t.expect(k.y - KICKER.len / 2 > Math.max(...CHEVRONS.y) + CHEVRONS.h / 2 && k.y + KICKER.len / 2 < wire[i][2] - wire[i][3] / 2, `${k.side}: between the chevrons and the switch's wire (y ${k.y - KICKER.len / 2} to ${k.y + KICKER.len / 2})`);
        const walls = T.segs.filter((s) => s.mask & 1).map((s) => { const dx = s.bx - s.ax, dy = s.by - s.ay, q = Math.max(0, Math.min(1, ((k.x - s.ax) * dx + (k.y - s.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(k.x - s.ax - q * dx, k.y - s.ay - q * dy) - s.r; });
        t.expect(Math.min(...walls) > KICKER.w / 2, `${k.side}: clear of every wall (${Math.min(...walls).toFixed(1)} mm from the nearest)`);
      });
      t.expect(KICKER.h <= 1, 'it stands no higher than a rollover wire');
    },
  },
  {
    name: 'W3-S4-09 nothing of the plunger is drawn in front of the table at a full pull, and the spring is squeezed',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await serve(t);
      let h = await t.game('hardwareInfo');
      t.expect(h.plunger.rod[0] >= -0.01 && h.plunger.spring[0] >= -0.5 && h.plunger.squeeze > 0.95, 'at rest: ' + JSON.stringify(h.plunger));
      t.expect(h.plunger.plate[0] >= -0.01 && h.plunger.plate[1] <= PLUNGER.plate.t + 0.01, 'the plate stands at the cabinet\'s front');
      const FRONT = [[470, -80, 0.5], [525, -0.6, 40]], before = await t.game('solidPoints', ...FRONT);   // what stands in front of the table over the lane at rest (the rails' ends)
      await t.game('resume');
      await t.page.keyboard.down('Space');
      await t.page.waitForFunction(() => window.__game.getState().physics.plunger.pull >= 49.9, null, { timeout: 8000 });
      await t.game('pause'); await t.waitFrames(3);
      h = await t.game('hardwareInfo');
      t.expect(h.plunger.rod[0] >= -0.01 && h.plunger.spring[0] >= -0.5 && h.plunger.tip[0] > 25, 'at a full pull: ' + JSON.stringify(h.plunger));
      t.expect(Math.abs(h.plunger.rod[1] - h.plunger.tip[0]) < 0.5, 'the rod reaches the tip');
      t.expect(h.plunger.squeeze < 0.4, 'the spring is squeezed: ' + h.plunger.squeeze);
      t.equal(await t.game('solidPoints', ...FRONT), before, 'and the pull brings nothing in front of the table over the lane (the rod reached y -8)');
      await t.page.keyboard.up('Space');
    },
  },
  {
    name: 'W3-S4-09 a kickback lights its kicker plate and fires a flasher (or the glow on a tier without one) at its outlane; the other side stays dark',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      for (const [i, side] of ['L', 'R'].entries()) {
        const at = 5000 + i * 4000;   // a clock of its own: the other side's flash is long over
        await serve(t);
        let h = await t.game('hardwareInfo');
        t.expect(h.kickers.every((k) => k.glow === 0), 'before: both kickers dark');
        await t.game('act', 'clock', at); await t.game('act', 'switch', 'out' + side); await t.game('step', 1); await t.waitFrames(3);
        const st = await t.state(); t.expect(st.dmd.text === 'KICKBACK' || (st.dmd.queue || []).includes('KICKBACK'), 'the kickback fired');
        h = await t.game('hardwareInfo');
        const me = h.kickers.find((k) => k.side === side), other = h.kickers.find((k) => k.side !== side);
        t.expect(me.glow > 1.5 && other.glow === 0, `${side}: its kicker glows ${me.glow}, the other ${other.glow}`);
        const near = (p) => p && Math.hypot(p[0] - me.x, p[1] - me.y) < 2;
        t.expect(h.flash.lights.some((l) => near(l) && l[2] > 0) || (near(h.flash.glow) && h.flash.glow[2] > 0.5), `${side}: a flash at its outlane: ` + JSON.stringify(h.flash));
        await t.game('act', 'clock', at + KICKER.flashS * 1000 + 50); await t.waitFrames(3);
        h = await t.game('hardwareInfo');
        t.expect(h.kickers.every((k) => k.glow === 0) && !h.flash.lights.some(near), `${side}: out again after ${KICKER.flashS} s`);
        await t.game('act', 'clock', null);
      }
    },
  },
];


/** The triangles of a model in art-src/models, [x, y, z] in its own mm: x right, y back from its front, z up. */
function glbTris(name, material) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n), out = [];
  const read = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size)));
  };
  for (const nd of j.nodes) if (nd.mesh != null) for (const p of j.meshes[nd.mesh].primitives) {
    if (material && j.materials[p.material].name !== material) continue;
    const tr = nd.translation || [0, 0, 0], at = read(p.attributes.POSITION).map(([x, y, z]) => [(x + tr[0]) * 1000, -(z + tr[2]) * 1000, (y + tr[1]) * 1000]), ids = p.indices == null ? at.map((_, i) => i) : read(p.indices).map((q) => q[0]);
    for (let i = 0; i < ids.length; i += 3) out.push([at[ids[i]], at[ids[i + 1]], at[ids[i + 2]]]);
  }
  return out;
}
// ------------------------------------------------------------------------------------------------------ W3-S3-01
// toys.py's lift (ROW_LIFT, GROUND, ROW_EAVES): from 3.2 mm to its eaves a house's walls are 1.25 times as tall as drawn, over them nothing is stretched
const ROW_LIFT = 1.25, GROUND = 3.2, EAVES = { superior: 11.45, hale: 11.2, maurice: 14.25, fordyce: 14.5, quapaw: 10.15, ozark: 12.0, buckstaff: 12.85, lamar: 11.42 };
const lift = (h, z) => (z <= GROUND ? z : GROUND + (Math.min(z, EAVES[h]) - GROUND) * ROW_LIFT + Math.max(0, z - EAVES[h]));
// each house's height before W3-S3-01 (c1f74bb's rooflines, pipeline-w2-b06), and its depth now
const WAS_TOP = { superior: 14, hale: 16, maurice: 18, fordyce: 20, quapaw: 30, ozark: 26.1, buckstaff: 18, lamar: 13.8 };
const rowTests = [
  {
    name: 'W3-S3-01 each bathhouse is drawn tall in toys.py: its walls 1.25 times as tall from 3.2 mm to its eaves, its roof, dome or towers over them unstretched, and its foot at 0',
    node: true,
    async run(t) {
      for (const h of Object.keys(EAVES)) {
        const pts = glbTris('bh_' + h).flat(), top = Math.max(...pts.map((p) => p[2])), low = Math.min(...pts.map((p) => p[2]));
        t.expect(Math.abs(top - lift(h, WAS_TOP[h])) < 0.15, `${h}: ${top.toFixed(2)} mm tall (${WAS_TOP[h]} drawn, ${(EAVES[h] - GROUND) * (ROW_LIFT - 1)} more in its walls)`);
        t.expect(top - lift(h, EAVES[h]) > WAS_TOP[h] - EAVES[h] - 0.15, `${h}: what stands over its eaves is as tall as it was drawn: ${(top - lift(h, EAVES[h])).toFixed(2)} mm`);
        t.expect(Math.abs(low) < 0.01, `${h}: its foot is at 0 (${low.toFixed(3)})`);
      }
      // a round-headed door keeps a half circle for its head: the Superior's (2.6 mm wide, 0.6 to 5.4 mm drawn) is 1.3 mm from its springing to its top
      const door = glbTris('bh_superior', 'glass_lit').flat().filter((p) => Math.abs(p[0]) < 1.31 && p[2] < 7 && p[1] < 1.2), dtop = Math.max(...door.map((p) => p[2]));
      t.expect(Math.abs(dtop - lift('superior', 5.4)) < 0.05, 'the Superior\'s door is as tall as its lifted wall gives it: ' + dtop.toFixed(2));
      const at = (z) => Math.max(...door.filter((p) => Math.abs(p[2] - z) < 0.12).map((p) => Math.abs(p[0])));
      t.expect(Math.abs(at(dtop - 1.3 * (1 - Math.cos(Math.PI / 4))) - 1.3 * Math.sin(Math.PI / 4)) < 0.12, 'and its head is round, not an egg: half width ' + at(dtop - 0.38).toFixed(2) + ' mm at 45 deg');
    },
  },
  {
    name: 'W3-S3-01 the Row stands on a stone curb along each bank: 2 to 3 mm high, under all four houses, behind the targets and out of the way of a ball behind the bank',
    node: true,
    async run(t) {
      const curbs = rowCurbs(T);
      t.equal(curbs.length, 2, 'one a bank');
      t.expect(ROW_CURB.h >= 2 && ROW_CURB.h <= 3, 'its height ' + ROW_CURB.h);
      const back = T.segs.filter((s) => s.name === 'bankBack'), R = 13.5, reach = Math.sqrt(R * R - (R - ROW_CURB.h) ** 2);
      for (const c of curbs) {
        const bb = back.find((s) => Math.abs(Math.atan2(s.by - s.ay, s.bx - s.ax) - c.angle) < 0.01 || Math.abs(Math.abs(Math.atan2(s.by - s.ay, s.bx - s.ax) - c.angle) - Math.PI) < 0.01);
        const railOff = Math.abs((bb.ax - c.a[0]) * c.n[0] + (bb.ay - c.a[1]) * c.n[1]);
        t.expect(railOff + bb.r + R - reach > ROW_CURB.back, `a ball behind the bank, lower than the curb, stops ${(railOff + bb.r + R - reach).toFixed(1)} mm off the line; the curb ends at ${ROW_CURB.back}`);
        t.expect(ROW_CURB.front > 1.5 && ROW_CURB.front < ROW_CURB.house, 'it starts behind the targets\' faces (1.5 mm) and in front of the houses');
      }
      for (const h of Object.keys(EAVES)) {
        const pts = glbTris('bh_' + h).flat(), depth = (Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]))) * 0.9, w = (Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))) * 0.9;
        t.expect(ROW_CURB.house + depth < ROW_CURB.back && w < 24.15, `${h}: on it from ${ROW_CURB.house} to ${(ROW_CURB.house + depth).toFixed(1)} mm, ${w.toFixed(1)} mm wide in its 24.15 mm slot`);
      }
    },
  },
  {
    name: 'W3-S3-01 the bathhouses stand unstretched on the curb, none of them sunk into the table',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const L = await t.game('landmarkInfo');
      t.equal(Object.keys(L.seats).length, 8, 'eight houses');
      for (const [h, q] of Object.entries(L.seats)) {
        t.expect(q.scale[0] === q.scale[1] && q.scale[1] === q.scale[2], `${h}: the same scale every way (${q.scale.join(', ')}; it was 900, 1550, 900)`);
        t.expect(Math.abs(q.low - ROW_CURB.h) < 0.02, `${h}: its foot on the curb at ${ROW_CURB.h} mm: ${q.low} (it was 2.2 mm under the floor)`);
      }
      t.equal(L.curbs.length, 2, 'two curbs');
      for (const c of L.curbs) t.expect(Math.abs(c[0]) < 0.01 && Math.abs(c[1] - ROW_CURB.h) < 0.01, 'a curb from the floor to ' + c[1]);
    },
  },
];

export const tests = [...plungerTests, ...rowTests];
