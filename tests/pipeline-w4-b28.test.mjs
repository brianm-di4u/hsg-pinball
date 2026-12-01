// Pipeline wave 4, batch W4-B28: WF-2 spatial_blockout (W2-S3-05 split winged apron framing recessed dark drain trough x=196..290 with draining-ball drop below 4 mm lip before drainY=30, and linearly tapered Mountain Tower ramp floor 26->19 mm over first 70 mm).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX, RAMP } from '../src/js/sim/table-spa-city.js';
// W6-S3-02 (wave 5) widened the mouth from 26/19 mm half widths to RAMP.hw/RAMP.hw1 (29/21); the taper is checked against the table's own numbers
const HW0 = RAMP.hw, HW1 = RAMP.hw1;
import { BALL_R, LAYER } from '../src/js/sim/physics.js';
import { APRON, apronParts, drainDropZ, rampMouth, rampFloorHW, rampFloorStrip } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);

const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b28', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const toSeg = (s, x, y) => {
  const ux = s.bx - s.ax, uy = s.by - s.ay;
  const q = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / (ux * ux + uy * uy)));
  return Math.hypot(x - s.ax - ux * q, y - s.ay - uy * q);
};

export const tests = [
  {
    name: 'W2-S3-05 node: split apron parts frame a recessed drain trough (x=196..290) and drainDropZ drops balls below the 4 mm lip before drainY=30 without touching the shooter lane',
    node: true,
    async run(t) {
      const parts = apronParts(), by = Object.fromEntries(parts.map((p) => [p.kind, p]));
      t.equal(parts.map((p) => p.kind), ['wingL', 'wingR', 'sill', 'trough'], 'four split apron parts');
      t.equal([by.wingL.x0, by.wingL.x1, by.wingL.z1], [13.5, 196, 4], 'left apron wing covers x=13.5..196 at h=4 mm');
      t.equal([by.wingR.x0, by.wingR.x1, by.wingR.z1], [290, 475.5, 4], 'right apron wing covers x=290..475.5 at h=4 mm');
      t.equal([by.sill.x0, by.sill.x1, by.sill.y0, by.sill.y1, by.sill.z1], [196, 290, -1, 23, 4], 'front Deco sill spans x=196..290 below trough');
      t.equal([by.trough.x0, by.trough.x1, by.trough.y0, by.trough.y1], [196, 290, 23, 63], 'recessed drain trough spans x=196..290, y=23..63');
      t.expect(by.trough.z1 > 0.25 && by.trough.z1 < 1.0, `recessed trough floor (${by.trough.z1} mm) sits cleanly above playfield/labels and >=3 mm below 4 mm apron lip`);

      // No z=4 solid apron part overlaps the open trough interior (x=196..290, y=23..63)
      const solidAtLip = parts.filter((p) => p.z1 >= APRON.h);
      for (const p of solidAtLip) {
        const overlaps = p.x0 < 290 && p.x1 > 196 && p.y0 < 63 && p.y1 > 23;
        t.equal(overlaps, false, `${p.kind} leaves trough x=196..290, y=23..63 open`);
      }

      // drainDropZ: zero on playfield (y >= 63) and zero in shooter lane (x >= 479 even at full plunger pull y=53.5)
      t.equal(drainDropZ(CX, 63, T.drainY), 0, 'no drop at upper apron lip y=63');
      t.equal(drainDropZ(CX, 120, T.drainY), 0, 'no drop on playfield y=120');
      t.equal(drainDropZ(498.5, 53.5, T.drainY), 0, 'shooter lane ball at full pull is unaffected');
      t.equal(drainDropZ(498.5, 40, T.drainY), 0, 'shooter lane ball at low y is unaffected');

      // Monotonic drop across y=63 -> drainY=30; entire ball top drops below 4 mm apron lip at y=30 and clears y=23 front sill everywhere
      let prev = -1;
      for (let y = 63; y >= T.drainY; y -= 1) {
        const d = drainDropZ(CX, y, T.drainY), rz = BALL_R - d;
        t.expect(d >= prev, `y=${y}: drop increases monotonically (${prev.toFixed(2)} -> ${d.toFixed(2)})`);
        prev = d;
        const dy = y - by.sill.y1;
        if (dy < BALL_R) {
          const zAtSill = rz + Math.sqrt(BALL_R * BALL_R - dy * dy);
          t.expect(zAtSill < APRON.h, `y=${y}: draining ball top at front sill y=23 (${zAtSill.toFixed(2)} mm) clears 4 mm apron lip`);
        }
      }
      const full = T.drainY + APRON.trough.lead;
      t.expect(full - T.drainY >= 10 && BALL_R - drainDropZ(CX, full, T.drainY) + BALL_R < APRON.h,
        `the whole drop is reached ${full - T.drainY} mm (>= 10 mm, one 60 Hz frame at 600 mm/s) before drainY: ball top ${(2 * BALL_R - drainDropZ(CX, full, T.drainY)).toFixed(2)} mm at y=${full}`);
      const rzAtDrain = BALL_R - drainDropZ(CX, T.drainY, T.drainY);
      t.expect(rzAtDrain + BALL_R < APRON.h, `at drainY=${T.drainY}, ball top (${(rzAtDrain + BALL_R).toFixed(2)} mm) drops below 4 mm apron lip`);
    },
  },
  {
    name: 'W2-S3-05 node: Mountain Tower ramp floor linearly tapers half-width from RAMP.hw to RAMP.hw1 (29 mm to 21 mm since W6-S3-02) over first 70 mm and locks inside rampBlockL/rampMouthR with zero step jump',
    node: true,
    async run(t) {
      const mo = rampMouth(T);
      t.expect(Math.abs(mo.width / 2 - HW0) < 0.05 && Math.abs(mo.endWidth / 2 - HW1) < 0.05 && Math.abs(mo.taperLen - 70) < 0.05,
        `rampMouth reads ${HW0}->${HW1} mm over 70 mm: ${JSON.stringify({ hw0: mo.width / 2, hw1: mo.endWidth / 2, len: mo.taperLen })}`);
      t.expect(Math.abs(rampFloorHW(0, mo) - HW0) < 0.05, 's=0 -> hw=' + HW0 + ' mm');
      t.expect(Math.abs(rampFloorHW(35, mo) - (HW0 + HW1) / 2) < 0.05, 's=35 -> hw=' + (HW0 + HW1) / 2 + ' mm (linear midpoint)');
      t.expect(Math.abs(rampFloorHW(70, mo) - HW1) < 0.05, 's=70 -> hw=' + HW1 + ' mm');
      t.expect(Math.abs(rampFloorHW(150, mo) - HW1) < 0.05, 's=150 -> hw=' + HW1 + ' mm');

      const strip = rampFloorStrip(T);
      t.expect(strip.length >= 40, `densified ramp floor has ${strip.length} quads`);
      let maxJump = 0, maxSegDelta = 0;
      for (let i = 0; i < strip.length; i++) {
        const q = strip[i];
        maxSegDelta = Math.max(maxSegDelta, Math.abs(q.hw1 - q.hw0));
        if (i > 0) maxJump = Math.max(maxJump, Math.abs(q.hw0 - strip[i - 1].hw1));
      }
      t.expect(maxJump < 1e-6, `zero abrupt width step between adjacent ramp quads (maxJump=${maxJump.toFixed(6)} mm; was 6.00 mm)`);
      t.expect(maxSegDelta <= 1.1, `smooth per-segment taper delta (${maxSegDelta.toFixed(2)} mm <= 1.1 mm)`);

      // Verify every vertex in the first 70 mm mouth locks tightly to rampBlockL and rampMouthR (within 0.5 mm of rail centerlines)
      const railL = T.segs.find((s) => s.name === 'rampBlockL');
      const railR = T.segs.find((s) => s.name === 'rampMouthR');
      const mouthQuads = strip.filter((q) => q.s1 <= 70.5);
      t.expect(mouthQuads.length >= 6, `mouth taper spans ${mouthQuads.length} densified quads`);
      let worstMouthErr = 0;
      for (const q of mouthQuads) {
        worstMouthErr = Math.max(worstMouthErr, toSeg(railL, ...q.L0), toSeg(railL, ...q.L1), toSeg(railR, ...q.R0), toSeg(railR, ...q.R1));
      }
      t.expect(worstMouthErr <= 0.5, `first 70 mm ramp floor edges lock within ${worstMouthErr.toFixed(2)} mm of rampBlockL/rampMouthR (was ~6.0 mm overshoot)`);
    },
  },
  {
    name: 'W2-S3-05 browser: 3D split apron frames recessed dark drain trough (x=196..290) in one draw call, draining ball visibly drops below 4 mm lip before drainY=30, and 3D ramp floor smoothly tapers RAMP.hw->RAMP.hw1 (29->21 mm)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 10);

      const s0 = await t.state();
      t.equal(s0.view, '3d', '3D view active');
      const hw = await t.game('hardwareInfo');

      // 1. Live 3D split apron geometry: wings + sill at 4 mm, trough recessed to 0.35 mm, 1 draw call, open space above trough floor
      t.equal(hw.apron.draws, 1, 'split apron stays 1 M.apron draw call (W3-S4-03)');
      t.equal([hw.apron.wingLZ, hw.apron.wingRZ, hw.apron.sillZ], [4, 4, 4], 'left wing, right wing, and front sill sit at 4 mm');
      t.expect(hw.apron.troughMidZ > 0.2 && hw.apron.troughMidZ < 1.0, `center trough floor is recessed (${hw.apron.troughMidZ} mm, was 4.0 mm)`);
      t.equal(await t.game('solidPoints', [197, 24, 0.6], [289, 62, 4.5]), 0, 'zero solid apron slab inside drain trough x=196..290 above recessed floor');
      t.expect(await t.game('solidPoints', [195.5, 22, 0], [196.5, 64, 4.5]) > 0, 'left apron wing inner wall present at x=196');
      t.expect(await t.game('solidPoints', [289.5, 22, 0], [290.5, 64, 4.5]) > 0, 'right apron wing inner wall present at x=290');

      // 2. Live 3D Mountain Tower ramp floor taper: RAMP.hw -> RAMP.hw1 (29 mm -> 21 mm) smoothly with zero abrupt jump
      const rf = hw.rampFloor;
      t.expect(!!rf && rf.quads >= 40, 'hardwareInfo() reports live rampFloor mesh geometry: ' + JSON.stringify(rf));
      t.expect(Math.abs(rf.hwStart - HW0) < 0.1, `ramp floor starts at hw=${rf.hwStart} mm (want ${HW0})`);
      t.expect(rf.hwMid > HW1 + 2.5 && rf.hwMid < HW0 - 2, `ramp floor smoothly narrows at midpoint (hw=${rf.hwMid} mm)`);
      t.expect(Math.abs(rf.hwEnd - HW1) < 0.25, `ramp floor reaches hw=${rf.hwEnd} mm by 70 mm (want ${HW1})`);
      t.expect(Math.abs(rf.hwClimb - HW1) < 0.1, `ramp climb holds hw=${rf.hwClimb} mm (want ${HW1}, was 20)`);
      t.expect(rf.maxStep < 0.01, `zero abrupt width step in live 3D ramp floor (maxStep=${rf.maxStep} mm, was 6.00 mm)`);

      // 3. Draining ball drops below the 4 mm apron lip before despawning at drainY=30, while shooter-lane & playfield balls stay at z=13.5
      // Check shooter lane ball at low y (full plunger pull) stays at z=13.5
      await t.game('act', 'placeBall', 498.5, 53.5, 0, 0);
      await t.game('step', 0);
      const laneBall = (await t.game('timingInfo')).visual.balls[0];
      t.expect(laneBall && Math.abs(laneBall.z - BALL_R) < 0.05, `shooter-lane ball at y=53.5 keeps full height z=${laneBall && laneBall.z}`);

      // Check ball draining between flippers in both full and reduced motion
      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { motion });
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
        await t.game('act', 'placeBall', CX, 75, 0, -240);
        await t.game('step', 0);
        const startBall = (await t.game('timingInfo')).visual.balls[0];
        t.expect(startBall && Math.abs(startBall.z - BALL_R) < 0.05, `${motion}: playfield ball at y=75 sits at z=${startBall && startBall.z}`);

        const samples = [];
        for (let k = 0; k < 28; k++) {
          await t.game('step', 1);
          const bs = (await t.game('timingInfo')).visual.balls;
          if (!bs.length || bs[0].x > 475) break;
          samples.push({ y: bs[0].y, z: bs[0].z });
        }
        const inTrough = samples.filter((p) => p.y < 63 && p.y >= 30);
        t.expect(inTrough.length >= 6, `${motion}: captured ${inTrough.length} frames of ball rolling through drain trough`);
        const minZ = Math.min(...inTrough.map((p) => p.z));
        const maxZ = Math.max(...inTrough.map((p) => p.z));
        t.expect(maxZ > 10 && minZ < 0, `${motion}: ball center drops from ${maxZ.toFixed(2)} mm down to ${minZ.toFixed(2)} mm (< 0, well below 4 mm apron lip)`);
        // every drawn frame in the last 10 mm before drainY (at this speed there are always some) shows the ball's top below the 4 mm lip
        const last = inTrough.filter((p) => p.y <= T.drainY + 10);   // a fixed window, not the tuning constant
        t.expect(last.length >= 1 && last.every((p) => p.z + BALL_R < APRON.h), `${motion}: ball top below the 4 mm lip in every frame of the last 10 mm: ${JSON.stringify(last.map((p) => [p.y, +(p.z + BALL_R).toFixed(2)]))}`);
      }

      // 4. Visual inspection screenshots: full table, close-up of ball dropping into recessed drain trough, and close-up of tapered ramp mouth
      await t.game('applySettings', { motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 10);
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', CX, 42, 0, -180);
      await t.game('step', 0);
      await t.waitFrames(3);
      await shot(t, 'w2-s3-05-table');

      await t.game('act', 'camera', { x: CX, y: 42, z: 0, dist: 210, pitch: 0.72, yaw: 0 });
      await t.waitFrames(3);
      await shot(t, 'w2-s3-05-drain-trough');

      await t.game('act', 'camera', { x: 412, y: 505, z: 12, dist: 230, pitch: 0.55, yaw: -0.25 });
      await t.waitFrames(3);
      await shot(t, 'w2-s3-05-ramp-mouth');

      await t.game('act', 'camera', 'full');
    },
  },
];
