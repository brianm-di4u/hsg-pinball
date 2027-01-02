// Pipeline dec12 Wave 2, Batch W2-B11 (WF-2 concept_constraints — W2-S2-02, merged W2-S1-05, W2-S3-04, W3-S4-03, W3-S2-07, W3-S3-09, W3-S5-05):
// Flat Tower ramp mouth taper (58->42 mm over 70 mm), entry flap, smoked-amber lip, two-tone raised mouth bevels,
// height-tapered elevated wire underside & drop break, cooler separated twin wire rails, pivoted one-way gate (gateOpen),
// and elevation-ordered ball precedence at crossings — with unchanged physics and >= 40 KiB flat download reserve.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, RAMP } from '../src/js/sim/table-spa-city.js';
import { LAYER, createWorld, addBall, step as physStep, K } from '../src/js/sim/physics.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { rampMouth, rampFloorStrip, wireTies, GATE, LIP, pathOf, pathZ, gateOpen } from '../src/js/gfx/hardware.js';
import * as V2 from '../src/js/gfx/view2d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const LAMPS = buildLamps();

const distToSeg = (s, x, y) => {
  const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy || 1;
  const u = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / L2));
  return Math.hypot(x - (s.ax + dx * u), y - (s.ay + dy * u));
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W2-S2-02 (Node)
  {
    name: 'W2-S2-02 flatRampGeom caches tapered 58->42 mm mouth, flap, amber lip, height-tapered wire underside, drop collars & gate pivot, with unchanged physics & 40 KiB reserve',
    node: true,
    async run(t) {
      t.expect(typeof V2.flatRampGeom === 'function', 'view2d exports cached flatRampGeom(T) helper');
      const g = V2.flatRampGeom(T);
      const mo = rampMouth(T);
      const strip = rampFloorStrip(T);
      const wire = pathOf(T, LAYER.WIRE);
      const railL = T.segs.find((s) => s.name === 'rampBlockL');
      const railR = T.segs.find((s) => s.name === 'rampMouthR');

      // 1. Mouth geometry & 58->42 mm taper over 70 mm locked to physical rails
      t.expect(Math.abs(g.mo.width - 58) < 0.2 && Math.abs(g.mo.endWidth - 42) < 0.2 && Math.abs(g.mo.taperLen - 70) < 0.2,
        `mouth taper 58->42 mm over 70 mm: ${JSON.stringify({ w: g.mo.width, e: g.mo.endWidth, l: g.mo.taperLen })}`);
      t.expect(g.rMouthL.length >= 6 && g.rMouthR.length >= 6, `mouth bevel strips sampled (${g.rMouthL.length}, ${g.rMouthR.length})`);
      let maxRailErr = 0;
      for (const p of g.rMouthL) maxRailErr = Math.max(maxRailErr, distToSeg(railL, p[0], p[1]));
      for (const p of g.rMouthR) maxRailErr = Math.max(maxRailErr, distToSeg(railR, p[0], p[1]));
      t.expect(maxRailErr <= 0.5, `flat mouth bevel edges lock within <=0.5 mm of rampBlockL/rampMouthR (got ${maxRailErr.toFixed(3)} mm)`);
      t.equal(g.rPoly.length, (strip.length + 1) * 2, 'rPoly reuses complete rampFloorStrip closed outline');

      // 2. Entry flap clears arrowRamp tip & fits inside mouth posts; amber lip matches LIP.from..LIP.to
      t.expect(Array.isArray(g.rFlap) && g.rFlap.length === 4, 'short entry flap polygon cached');
      const arrow = LAMPS.find((l) => l.name === 'arrowRamp');
      const [dx, dy] = mo.dir;
      const arrowTipS = (arrow.x - mo.at[0]) * dx + (arrow.y - mo.at[1]) * dy + arrow.size;
      const flapMinS = Math.min(...g.rFlap.map(([x, y]) => (x - mo.at[0]) * dx + (y - mo.at[1]) * dy));
      t.expect(flapMinS - arrowTipS >= 10, `entry flap (${flapMinS.toFixed(1)} mm) clears arrowRamp tip (${arrowTipS.toFixed(1)} mm) by >=10 mm`);
      t.expect(Array.isArray(g.rLip) && g.rLip.length === 4, 'smoked-amber mouth lip quad cached');
      const lipS = g.rLip.map(([x, y]) => (x - mo.at[0]) * dx + (y - mo.at[1]) * dy);
      t.expect(Math.abs(Math.min(...lipS) - LIP.from) < 0.2 && Math.abs(Math.max(...lipS) - LIP.to) < 0.2,
        `amber lip spans LIP.from..LIP.to (${Math.min(...lipS).toFixed(1)}..${Math.max(...lipS).toFixed(1)})`);

      // 3. Elevation-tapered wire underside converges toward deck at wireDrop landing
      t.expect(g.wireSegs.length >= 6, `cached wire segments (${g.wireSegs.length})`);
      const hiSeg = g.wireSegs.find((w) => w.za >= 65);
      const loSeg = g.wireSegs.find((w) => w.zb <= 13);
      t.expect(!!hiSeg && !!loSeg, 'high crossing and low drop wire segments found');
      const hiOff = Math.hypot(hiSeg.sa[0] - hiSeg.sg.ax, hiSeg.sa[1] - hiSeg.sg.ay);
      const loOff = Math.hypot(loSeg.sb[0] - loSeg.sg.bx, loSeg.sb[1] - loSeg.sg.by);
      t.expect(hiOff > loOff * 3 && hiOff >= 4 && loOff <= 1.5,
        `wire underside shadow tapers with elevation (high=${hiOff.toFixed(2)} mm -> drop=${loOff.toFixed(2)} mm)`);
      t.equal(g.wTies.length, wireTies(T).length, 'reuses exact hardware.js wireTies count');

      // 4. Drop break terminal endpoints match wireDrop trigger & wireL/wireR ends
      const wd = T.triggers.find((q) => q.name === 'wireDrop');
      t.equal(g.wDrop.length, 2, 'two wire drop terminal collars cached');
      t.expect(Math.hypot(g.wDrop[0][0] - wd.ax, g.wDrop[0][1] - wd.ay) <= 3 && Math.hypot(g.wDrop[1][0] - wd.bx, g.wDrop[1][1] - wd.by) <= 3,
        'wire drop terminals lock to wireDrop trigger endpoints');

      // 5. One-way gate pivot & directional break match hardware.js GATE
      t.equal([g.gate.a, g.gate.b], [GATE.a, GATE.b], 'gate pivot endpoints match hardware.js GATE');
      t.expect(g.gate.n[1] > 0.7, `gate exit normal points upward out of shooter lane (${g.gate.n.map((v) => v.toFixed(2))})`);

      // 6. Deterministic physics ramp shot (rampEnter -> rampMade -> wireDrop), short rollback, and shooter gate launch unchanged
      const simShot = (speed) => {
        const w = createWorld(T);
        const [ex, ey] = RAMP.E0, [rx, ry] = RAMP.d;
        const b = addBall(w, ex - rx * 18, ey - ry * 18, rx * speed, ry * speed);
        const seen = [];
        const layers = [b.layer];
        for (let i = 0; i < 600; i++) {
          physStep(w);
          for (const e of w.events) if (e.t === 'roll') seen.push({ sw: T.swName[e.sw], tick: i, layer: b.layer });
          w.events.length = 0;
          if (layers[layers.length - 1] !== b.layer) layers.push(b.layer);
          if (b.y < 290 && b.layer === LAYER.FIELD && i > 40) break;
        }
        return { seen, layers, end: [Math.round(b.x), Math.round(b.y), b.layer] };
      };
      const made = simShot(2200);
      const madeNames = made.seen.map((e) => e.sw);
      t.expect(madeNames.includes('rampEnter') && madeNames.includes('rampMade') && madeNames.includes('wireDrop'),
        'clean left-flipper ramp shot triggers rampEnter -> rampMade -> wireDrop: ' + JSON.stringify(madeNames));
      t.expect(madeNames.indexOf('rampEnter') < madeNames.indexOf('rampMade') && madeNames.indexOf('rampMade') < madeNames.indexOf('wireDrop'),
        'ramp switch order preserved: rampEnter < rampMade < wireDrop');
      t.equal(made.layers.slice(0, 4), [LAYER.FIELD, LAYER.RAMP, LAYER.WIRE, LAYER.FIELD], 'layer progression FIELD -> RAMP -> WIRE -> FIELD');

      const shortShot = simShot(650);
      const shortNames = shortShot.seen.map((e) => e.sw);
      t.expect(shortNames.includes('rampEnter') && !shortNames.includes('rampMade'),
        'short ramp shot enters and rolls back without rampMade: ' + JSON.stringify(shortNames));
      t.equal(shortShot.end[2], LAYER.FIELD, 'rollback ball returns to LAYER.FIELD');

      // Shooter upward launch opens gateOpen and crosses shooterLane
      const wGate = createWorld(T);
      const gb = addBall(wGate, 498.5, 760, 0, 1450);
      let opened = false, exited = false;
      for (let i = 0; i < 80; i++) {
        physStep(wGate);
        if (gateOpen(wGate.balls)) opened = true;
        for (const e of wGate.events) if (e.t === 'roll' && T.swName[e.sw] === 'shooterLane') exited = true;
        wGate.events.length = 0;
      }
      t.equal([opened, exited], [true, true], 'clean shooter launch opens gateOpen and triggers shooterLane');
      t.expect(pathZ(wire, 498, 600) > 50, 'wire remains elevated over shooter lane');

      // 7. Flat download >= 40 KiB reserve & assets/ strictly 3 files
      const idxB = fs.statSync(path.join(GAME, 'index.html')).size;
      const artB = fs.statSync(path.join(GAME, 'assets', 'art.js')).size;
      const freeB = 1536 * 1024 - (idxB + artB);
      t.expect(freeB >= 40 * 1024, `flat download keeps >= 40 KiB reserve (${(freeB / 1024).toFixed(2)} KiB free)`);
      t.equal(fs.readdirSync(path.join(GAME, 'assets')).sort(), ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ strictly 4 files (W3-S4-02 deferred art3d.js)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W2-S2-02 (Browser: Seat-2 mouth + wire + viewports)
  {
    name: 'W2-S2-02 browser (2D ordinary, Arlington busy, reduced, narrow 320 & short landscape): Seat-2 two-tone mouth separation on both rails, cooler wire, below active arrow & steel',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(25000);
      await t.page.waitForFunction(() => !!(window.__game && window.__game.art2d && window.__game.art2d()), null, { timeout: 20000 });
      const sample = () => t.page.evaluate(([ex, ey, dx, dy, hw0, hw1]) => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dprX = c.width / Math.max(1, r.width), dprY = c.height / Math.max(1, r.height);
        const pxAt = (tx, ty) => {
          const [sx, sy] = g.viewScreen(tx, ty);
          const px = Math.max(0, Math.min(c.width - 1, Math.round(sx * dprX)));
          const py = Math.max(0, Math.min(c.height - 1, Math.round(sy * dprY)));
          const d = ctx.getImageData(px, py, 1, 1).data;
          return { rgb: [d[0], d[1], d[2]], lum: Math.round(0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2]) };
        };
        const left = [], right = [], inside = [];
        for (let u = 12; u <= 60; u += 3) {
          const hw = hw0 - ((hw0 - hw1) * u) / 70;
          left.push(pxAt(ex + dx * u - dy * hw, ey + dy * u + dx * hw).lum);
          right.push(pxAt(ex + dx * u + dy * hw, ey + dy * u - dx * hw).lum);
          inside.push(pxAt(ex + dx * u - dy * (hw - 8), ey + dy * u + dx * (hw - 8)).lum);
          inside.push(pxAt(ex + dx * u + dy * (hw - 8), ey + dy * u - dx * (hw - 8)).lum);
        }
        const arrow = pxAt(ex - dx * 52, ey - dy * 52);
        const climb = pxAt(441, 720);
        const wireL = pxAt(481, 600);
        const shooterMid = pxAt(498.5, 600);
        return {
          leftMin: Math.min(...left), leftMax: Math.max(...left), leftAbove: left.filter((v) => v >= 128).length,
          rightMin: Math.min(...right), rightMax: Math.max(...right), rightAbove: right.filter((v) => v >= 128).length,
          insideMax: Math.max(...inside), insideMean: Math.round(inside.reduce((a, b) => a + b, 0) / inside.length),
          arrow, climb, wireL, shooterMid, mat: g.materialInfo(),
        };
      }, [RAMP.E0[0], RAMP.E0[1], RAMP.d[0], RAMP.d[1], RAMP.hw, RAMP.hw1]);

      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { tier: '2d', motion, highlight: true, sound: false, tipsSeen: true, callouts: false });
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'placeBall', 246, 560, 0, 0, 1);
        await t.game('step', 2);
        await t.waitFrames(3);
        const ord = await sample();
        t.log(`${t.viewport} ${motion} ordinary:`, JSON.stringify(ord));
        t.expect(ord.leftAbove >= 15 && ord.rightAbove >= 15,
          `${motion} ordinary: both mouth rails separate above 128 split (L=${ord.leftAbove}/17 [${ord.leftMin}-${ord.leftMax}], R=${ord.rightAbove}/17 [${ord.rightMin}-${ord.rightMax}])`);
        t.expect(Math.min(ord.leftMin, ord.rightMin) - ord.insideMean >= 40,
          `${motion} ordinary: mouth edges clearly brighter than interior bed (${ord.insideMean})`);
        t.expect(ord.climb.lum < 140 && ord.climb.rgb[0] > ord.climb.rgb[2],
          `${motion} ordinary: upper climb (441,720) remains muted brass (${ord.climb.lum})`);
        t.expect(ord.wireL.lum < 145 && ord.wireL.rgb[2] > ord.wireL.rgb[0] && ord.wireL.lum - ord.shooterMid.lum >= 45,
          `${motion} ordinary: wireL cooler steel (${ord.wireL.lum}, ${JSON.stringify(ord.wireL.rgb)}) distinct from dark shooter (${ord.shooterMid.lum})`);
        t.equal([ord.mat.rampTaper, ord.mat.rampFlap, ord.mat.wireDrop, ord.mat.gate], [true, true, true, 0],
          `${motion} ordinary: materialInfo reports tapered ramp, entry flap, wire drop, closed gate`);

        // Arlington busy multiball: arrowRamp lit bright (~203); raised mouth rails stay strictly below active arrow!
        await t.game('act', 'multiball', 'arlington');
        await t.game('step', 2);
        await t.waitFrames(3);
        const busy = await sample();
        t.log(`${t.viewport} ${motion} busy:`, JSON.stringify(busy));
        t.expect(busy.leftAbove >= 15 && busy.rightAbove >= 15,
          `${motion} busy: both mouth rails stay separated above 128 split (L=${busy.leftAbove}/17, R=${busy.rightAbove}/17)`);
        t.expect(busy.arrow.lum > busy.leftMax && busy.arrow.lum > busy.rightMax,
          `${motion} busy: active arrow (${busy.arrow.lum}) stays brighter than raised mouth rails (${busy.leftMax}/${busy.rightMax})`);
      }

      // Resize stability: narrow 320x568 portrait and 568x320 short landscape on mobile
      if (t.viewport === 'mobile') {
        const orig = t.page.viewportSize();
        for (const [label, sz] of [['320x568', { width: 320, height: 568 }], ['568x320', { width: 568, height: 320 }]]) {
          await t.page.setViewportSize(sz);
          await t.waitFrames(4);
          const s = await sample();
          t.expect(s.leftAbove >= 14 && s.rightAbove >= 14,
            `${label}: mouth taper stays separated above 128 after resize (L=${s.leftAbove}/17, R=${s.rightAbove}/17)`);
          t.expect(s.wireL.lum < 145 && s.wireL.rgb[2] > s.wireL.rgb[0],
            `${label}: cooler wire stays distinct after resize (${s.wireL.lum})`);
        }
        if (orig) await t.page.setViewportSize(orig);
        await t.waitFrames(3);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W2-S2-02 (Browser: Crossings, ball precedence & one-way gate)
  {
    name: 'W2-S2-02 browser (2D): ball foremost at mouth, shooter ball visible beneath wire, wire ball draws over shooter ball in any array order, and one-way gate opens/closes via gateOpen',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(25000);
      await t.page.waitForFunction(() => !!(window.__game && window.__game.art2d && window.__game.art2d()), null, { timeout: 20000 });
      await t.game('applySettings', { tier: '2d', motion: 'full', highlight: false, sound: false, tipsSeen: true, callouts: false });
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');

      const patchMaxLum = (tx, ty, half = 7) => t.page.evaluate(({ tx, ty, half }) => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dprX = c.width / Math.max(1, r.width), dprY = c.height / Math.max(1, r.height);
        const a = g.viewScreen(tx - half, ty + half), b = g.viewScreen(tx + half, ty - half);
        const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dprX)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dprY));
        const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dprX)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dprY));
        const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
        let max = 0;
        for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (y > max) max = y; }
        return Math.round(max);
      }, { tx, ty, half });

      // 1. Field ball at ramp mouth stays foremost
      await t.game('act', 'clearBalls');
      await t.game('act', 'placeBall', 381, 466, 0, 0, 1);
      await t.game('step', 0);
      await t.waitFrames(3);
      const mouthBallLum = await patchMaxLum(381, 466, 8);
      t.expect(mouthBallLum >= 190, `field ball at ramp mouth stays bright & foremost (${mouthBallLum})`);

      // 2. Shooter ball under wire stays identifiable with bright chrome core/contour
      await t.game('act', 'placeBall', 498.5, 550, 0, 0, 1);
      await t.game('step', 0);
      await t.waitFrames(3);
      const shMidLum = await patchMaxLum(498.5, 550, 8);
      t.expect(shMidLum >= 190, `shooter ball under open twin wire rails stays clearly identifiable (${shMidLum})`);

      await t.game('act', 'placeBall', 498.5, 430, 0, 0, 1);
      await t.game('step', 0);
      await t.waitFrames(3);
      const shCrossLum = await patchMaxLum(498.5, 430, 9);
      t.expect(shCrossLum >= 180, `shooter ball beneath diagonal wire crossing retains visible steel core/contour (${shCrossLum})`);

      // 3. Wire ball draws ABOVE shooter ball regardless of array order ([wire, field] vs [field, wire])
      const snapCrossing = async (wireFirst) => {
        await t.page.evaluate((wf) => {
          const g = window.__game;
          const p = g.getState().physics;
          const bWire = { id: 10, x: 498.5, y: 550, px: 498.5, py: 550, vx: 0, vy: 0, z: 54, layer: 4, held: null };
          const bField = { id: 11, x: 498.5, y: 558, px: 498.5, py: 558, vx: 0, vy: 0, z: 0, layer: 1, held: null };
          p.balls = wf ? [bWire, bField] : [bField, bWire];
          g.setState({ physics: p });
          g.step(0);
        }, wireFirst);
        await t.waitFrames(3);
        return t.page.evaluate(() => {
          const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
          const r = c.getBoundingClientRect(), dprX = c.width / Math.max(1, r.width), dprY = c.height / Math.max(1, r.height);
          const [sx, sy] = g.viewScreen(498.5, 554);
          const d = ctx.getImageData(Math.round(sx * dprX), Math.round(sy * dprY), 1, 1).data;
          return [d[0], d[1], d[2]];
        });
      };
      const pxWF = await snapCrossing(true);
      const pxFW = await snapCrossing(false);
      t.equal(pxWF, pxFW, `wire ball draws identically over shooter ball regardless of array order (${JSON.stringify(pxWF)} vs ${JSON.stringify(pxFW)})`);

      // 4. One-way gate opens via gateOpen(interp.balls) on upward shooter pass and closes cleanly (full & reduced)
      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { motion });
        await t.game('act', 'clock', 8000);
        await t.game('act', 'placeBall', 250, 500, 0, 0, 1);
        await t.game('step', 0);
        await t.waitFrames(2);
        const closedMat = await t.game('materialInfo');
        t.equal(closedMat.gate, 0, `${motion}: gate closed (0) when no ball passes upward`);

        // Ball ascending through gate at (497, 856, vy=900) -> gate opens to GATE.open (1.25)
        await t.game('act', 'placeBall', 497, 856, 0, 900, 1);
        await t.game('step', 0);
        await t.waitFrames(2);
        const openMat = await t.game('materialInfo');
        t.expect(openMat.gate >= 1.2, `${motion}: gate opens to GATE.open on upward shooter pass (${openMat.gate})`);

        // Ball past gate -> closes (immediately in reduced, settled within 650 ms in full)
        await t.game('act', 'placeBall', 450, 940, -300, 0, 1);
        await t.game('act', 'clock', motion === 'reduced' ? 8010 : 8700);
        await t.game('step', 0);
        await t.waitFrames(2);
        const settledMat = await t.game('materialInfo');
        t.equal(settledMat.gate, 0, `${motion}: gate settles cleanly back to 0 after exit (${settledMat.gate})`);
        await t.game('act', 'clock', null);
      }
      await t.game('applySettings', { motion: 'full', highlight: true });
    },
  },
];
