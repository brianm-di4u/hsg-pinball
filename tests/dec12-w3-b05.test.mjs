// Wave 3, Batch W3-B05 (WF-4 animation_craft):
//   - W4-S1-02 (w4-pose-bat-contact): resolve nearby field steel against the swept drawn bat at the same contact phase
//     in main.js interpolated (preserving immediate first-tick bat motion, approach side, 54 deg bounds, body/rim/trail/shadow
//     cohesion, and bit-identical simulation across 3D & 2D, keyboard & lower touch).
//   - W4-S1-04 (w4-pose-cup-warning): flat saucer contact-shadow ease-in, held-ID & hole-matched kickPrep release-side lip mark,
//     steady reduced-motion cue, immediate clear on kick/removal/reset, and READY freeze parity.
import fs from 'node:fs';
import path from 'node:path';
import * as P from '../src/js/sim/physics.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX } from '../src/js/sim/table-spa-city.js';
import * as R from '../src/js/sim/rules.js';
import { allLabels } from '../src/js/sim/labels.js';

const ALPHAS = [0, 0.25, 0.5, 0.75, 0.999];
const FLIP_PIVOTS = { L: [147.5, 130], R: [2 * CX - 147.5, 130] };

function batCapsule(bx, by, f, ang) {
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const qx = bx - f.x, qy = by - f.y;
  const l = qx * ux + qy * uy;
  const h = Math.max(0, Math.min(1, l / f.len));
  const cx = f.x + f.len * h * ux, cy = f.y + f.len * h * uy;
  const d = Math.hypot(bx - cx, by - cy);
  const fr = f.r0 + (f.r1 - f.r0) * h;
  const rr = P.BALL_R + fr;
  const nx = -f.dir * uy, ny = f.dir * ux;
  const side = qx * nx + qy * ny;
  return { gap: d - rr, h, l, side, d, fr, rr, cx, cy, nx, ny };
}

export const tests = [
  // ============================================================================================ W4-S1-02 (Node)
  {
    name: 'W4-S1-02 (w4-pose-bat-contact) node: resolveFlipperBall keeps steel on the approach side with <=0.05 mm penetration across Expert return, mirror, near miss, underside drop, cradle, release, reversals, dual flip, and leaves free flight & sim untouched',
    node: true,
    async run(t) {
      t.expect(typeof P.resolveFlipperBall === 'function', 'physics.js exports resolveFlipperBall');
      if (typeof P.resolveFlipperBall !== 'function') return;
      const T = compileTable(spec);

      // 1. Exact worked trace from wf-4/seat-1.md:12-14 (tick 3: [-0.205641 -> 0.061026], ball [229.90, 134.83] -> [236.32, 160.87])
      {
        const w = P.createWorld(T);
        const fL = w.flippers[0];
        const prevAngles = [-0.205641, w.flippers[1].angle];
        fL.angle = 0.061026;
        fL.theta = (fL.angle - fL.rest) * fL.dir;
        fL.tipX = fL.x + Math.cos(fL.angle) * fL.len;
        fL.tipY = fL.y + Math.sin(fL.angle) * fL.len;
        fL.omega = 32;
        fL.held = true;
        const p0 = [229.899269, 134.829102];
        const b = P.addBall(w, 236.317637, 160.870428, 770.2, 3125.0);
        const rawMidAngle = P.flipperDrawAngle(fL, prevAngles[0], 0.5);
        const rawMid = batCapsule((p0[0] + b.x) / 2, (p0[1] + b.y) / 2, fL, rawMidAngle);
        t.expect(rawMid.gap < -18, 'raw unfixed seat-1.md midpoint overlaps heavily: ' + rawMid.gap.toFixed(2));
        for (const a of ALPHAS) {
          const ix = p0[0] + (b.x - p0[0]) * a, iy = p0[1] + (b.y - p0[1]) * a;
          const das = w.flippers.map((f, fi) => P.flipperDrawAngle(f, prevAngles[fi], a));
          const [rx, ry] = P.resolveFlipperBall(w, ix, iy, b, p0, prevAngles, das, a, [1, 0]);
          const res = batCapsule(rx, ry, fL, das[0]);
          t.expect(res.gap >= -0.05, `seat-1.md alpha=${a} gap >= 0: got ${res.gap.toFixed(3)} mm`);
          t.expect(res.side > 0, `seat-1.md alpha=${a} stays on playfield approach side (+): side=${res.side.toFixed(2)}`);
        }
      }

      // 2. Natural 72-tick Expert return + bit-identical control simulation comparison
      {
        const runNatural = (withResolve) => {
          const G = R.createGame(compileTable(spec));
          R.newGame(G, { difficulty: 'expert' });
          R.plunger(G, true);
          for (let i = 0; i < 72; i++) R.tick(G);
          R.plunger(G, false);
          for (let i = 0; i < 685; i++) R.tick(G);
          R.flipper(G, 'L', true, G.w.time);
          const active = G.w.flippers.map(() => 0);
          let minGap = Infinity, rawMinGap = Infinity, flipHits = 0, firstTickMoved = false, maxStrokeErr = 0;
          for (let k = 1; k <= 10; k++) {
            const pb = G.w.balls.map((b) => [b.id, b.x, b.y]);
            const pf = G.w.flippers.map((f) => f.angle);
            R.tick(G);
            if (k === 1) firstTickMoved = Math.abs(P.flipperDrawAngle(G.w.flippers[0], pf[0], 0) - G.w.flippers[0].rest) > 0.05;
            if (G.cues.some((c) => c.k === 'sound' && c.name === 'flipHit')) flipHits++;
            for (let fi = 0; fi < G.w.flippers.length; fi++) {
              const da = Math.abs(G.w.flippers[fi].angle - pf[fi]);
              active[fi] = da > 1e-6 ? 1 : Math.max(0, active[fi] - 0.2);
            }
            const b = G.w.balls[0], p0 = pb.find((q) => q[0] === b.id);
            if (b && p0 && !b.held && b.layer === P.LAYER.FIELD) {
              for (const a of ALPHAS) {
                const ix = p0[1] + (b.x - p0[1]) * a, iy = p0[2] + (b.y - p0[2]) * a;
                const das = G.w.flippers.map((f, fi) => P.flipperDrawAngle(f, pf[fi], a));
                for (let fi = 0; fi < G.w.flippers.length; fi++) {
                  const f = G.w.flippers[fi], e = f.rest + f.dir * f.stroke;
                  const lo = Math.min(f.rest, e), hi = Math.max(f.rest, e);
                  maxStrokeErr = Math.max(maxStrokeErr, Math.max(0, lo - das[fi], das[fi] - hi));
                }
                const rawG = batCapsule(ix, iy, G.w.flippers[0], das[0]).gap;
                if (rawG < rawMinGap) rawMinGap = rawG;
                if (withResolve) {
                  const [rx, ry] = P.resolveFlipperBall(G.w, ix, iy, b, [p0[1], p0[2]], pf, das, a, active);
                  const res = batCapsule(rx, ry, G.w.flippers[0], das[0]);
                  if (res.gap < minGap) minGap = res.gap;
                }
              }
            }
          }
          const b = G.w.balls[0];
          return { x: b.x, y: b.y, vx: b.vx, vy: b.vy, score: G.player.score, flipHits, minGap, rawMinGap, firstTickMoved, maxStrokeErr };
        };
        const ctrl = runNatural(false);
        const test = runNatural(true);
        t.expect(ctrl.flipHits >= 1, 'natural Expert return produces flipHit: ' + ctrl.flipHits);
        t.expect(ctrl.rawMinGap < -15, 'natural Expert raw unfixed gap < -15 mm: ' + ctrl.rawMinGap.toFixed(2));
        t.expect(test.minGap >= -0.05, 'natural Expert resolved gap >= 0 mm: ' + test.minGap.toFixed(3));
        t.expect(test.firstTickMoved, 'first flip tick draws immediate bat motion');
        t.expect(test.maxStrokeErr < 1e-12, 'drawn bat angle stays bounded within 54 deg stroke');
        t.equal([test.x, test.y, test.vx, test.vy, test.score, test.flipHits], [ctrl.x, ctrl.y, ctrl.vx, ctrl.vy, ctrl.score, ctrl.flipHits],
          'resolveFlipperBall leaves simulated ball trajectory, contact, and score bit-identical to control');
      }

      // 3. Comprehensive scenario matrix (mirror R, near miss, underside drop, cradle, release, reversals, dual, free flight)
      const scenarios = [
        ['mirror-R-return', (w) => { P.addBall(w, 2 * CX - 215, 147, -495, -160); P.setFlipper(w, 'R', true); }, 10],
        ['fast-tip-fall', (w) => { P.addBall(w, 222, 130, 0, -1200); P.setFlipper(w, 'L', true); }, 8],
        ['near-miss-no-hit', (w) => { P.addBall(w, 250, 175, 40, -150); P.setFlipper(w, 'L', true); }, 8],
        ['underside-falling', (w) => { P.setFlipper(w, 'L', true); for (let i = 0; i < 15; i++) P.step(w); P.addBall(w, 205, 128, 0, -50); P.setFlipper(w, 'L', false); }, 10],
        ['cradle-settle', (w) => { P.setFlipper(w, 'L', true); for (let i = 0; i < 15; i++) P.step(w); P.addBall(w, 175, 170, -50, -200); }, 35],
        ['cradle-release', (w) => { P.setFlipper(w, 'L', true); for (let i = 0; i < 15; i++) P.step(w); P.addBall(w, 175, 170, -50, -200); for (let i = 0; i < 30; i++) P.step(w); P.setFlipper(w, 'L', false); }, 15],
        ['reversal-drop-up', (w) => { P.setFlipper(w, 'L', true); for (let i = 0; i < 15; i++) P.step(w); P.addBall(w, 185, 175, 120, -150); for (let i = 0; i < 10; i++) P.step(w); P.setFlipper(w, 'L', false); return (w2, k) => { if (k === 4) P.setFlipper(w2, 'L', true); }; }, 15],
        ['reversal-up-drop', (w) => { P.addBall(w, 215, 147, 495, -160); P.setFlipper(w, 'L', true); return (w2, k) => { if (k === 3) P.setFlipper(w2, 'L', false); }; }, 12],
        ['dual-center-gap', (w) => { P.addBall(w, CX, 140, 0, -800); P.setFlipper(w, 'L', true); P.setFlipper(w, 'R', true); }, 8],
        ['free-flight-high', (w) => { P.addBall(w, 240, 520, 300, -400); P.setFlipper(w, 'L', true); }, 8],
      ];
      for (const [name, setupFn, ticks] of scenarios) {
        const w = P.createWorld(T);
        const act = setupFn(w);
        const active = w.flippers.map(() => 0);
        let minGap = Infinity, wrongSide = 0, maxFreeDelta = 0, hits = 0;
        for (let k = 1; k <= ticks; k++) {
          if (act) act(w, k);
          const pb = w.balls.map((b) => [b.id, b.x, b.y]);
          const pf = w.flippers.map((f) => f.angle);
          w.events.length = 0;
          P.step(w);
          if (w.events.some((e) => e.t === 'flipHit')) hits++;
          for (let fi = 0; fi < w.flippers.length; fi++) {
            const da = Math.abs(w.flippers[fi].angle - pf[fi]);
            active[fi] = da > 1e-6 ? 1 : Math.max(0, active[fi] - 0.2);
          }
          const b = w.balls[0], p0 = b && pb.find((q) => q[0] === b.id);
          if (!b || !p0 || b.held) continue;
          for (const a of ALPHAS) {
            const ix = p0[1] + (b.x - p0[1]) * a, iy = p0[2] + (b.y - p0[2]) * a;
            const das = w.flippers.map((f, fi) => P.flipperDrawAngle(f, pf[fi], a));
            const [rx, ry] = P.resolveFlipperBall(w, ix, iy, b, [p0[1], p0[2]], pf, das, a, active);
            if (name === 'free-flight-high') maxFreeDelta = Math.max(maxFreeDelta, Math.hypot(rx - ix, ry - iy));
            for (let fi = 0; fi < w.flippers.length; fi++) {
              const f = w.flippers[fi];
              const res = batCapsule(rx, ry, f, das[fi]);
              if (res.gap < minGap) minGap = res.gap;
              const simR = batCapsule(b.x, b.y, f, f.angle);
              if (res.l >= 0 && res.l <= f.len && simR.l >= 0 && simR.l <= f.len && Math.abs(simR.side) > 1 && res.side * simR.side < 0) wrongSide++;
            }
          }
        }
        if (name === 'near-miss-no-hit') t.equal(hits, 0, 'near-miss scenario registers 0 sim flipHits');
        if (name === 'free-flight-high') t.equal(maxFreeDelta, 0, 'free flight outside flipper zone is untouched (0 mm delta)');
        t.expect(minGap >= -0.05, `${name}: minGap >= -0.05 mm (got ${minGap.toFixed(3)})`);
        t.equal(wrongSide, 0, `${name}: zero wrong-side crossings`);
      }

      // 4. Both raised 54 deg bat tips remain clear of SHOOT AGAIN save lettering
      const saveLabel = allLabels(T.lamps).find((l) => l.text === 'SHOOT AGAIN');
      t.expect(!!saveLabel, 'SHOOT AGAIN label found');
      for (const f of T.flippers) {
        const upAng = f.rest + f.dir * f.stroke;
        const tipTopY = f.y + Math.sin(upAng) * f.len + f.r1;
        t.expect(tipTopY < saveLabel.y - saveLabel.size, `raised ${f.side} bat tip top (${tipTopY.toFixed(1)}) stays below SHOOT AGAIN (${saveLabel.y})`);
      }
    },
  },

  // ============================================================================================ W4-S1-02 (Browser 3D & 2D)
  {
    name: 'W4-S1-02 (w4-pose-bat-contact) live browser: 3D & 2D drawn bat + 27 mm ball stay on approach side with <=1 CSS px penetration across alpha 0..0.999, keyboard & lower touch flips, mirror, near miss, cradle, release & reversal, keeping body/rim/trail/shadow cohesive',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const shotDir = process.env.W3_B05_SHOT_DIR || '';
      const saveShot = async (name) => {
        if (!shotDir) return;
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `${t.viewport}-${name}.png`) });
      };

      const tiers = ['2d', 'high'];
      for (const tier of tiers) {
        await t.game('applySettings', { tipsSeen: true, tier, ballGlow: true, sound: false, music: false, ambience: false });
        await t.waitIdle(20000);
        // Single newGame per tier avoids redundant 6-face CubeCamera rebuilds on SwiftShader
        await t.page.evaluate(() => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 7, difficulty: 'expert' });
          g.pause();
          g.step(2);
        });

        const measureSweep = async (cfg) => {
          return t.page.evaluate((c) => {
            const g = window.__game;
            const ALPHAS_LOCAL = [0, 0.25, 0.5, 0.75, 0.999];
            // Pre-locate canvas & rect BEFORE timing-sensitive input dispatch
            const cv = [...document.querySelectorAll('canvas')].filter((el) => el.getBoundingClientRect().width > 0).sort((a, b) => b.width * b.height - a.width * a.height)[0];
            const rect = cv.getBoundingClientRect();
            const touchCx = c.side === 'L' ? rect.left + rect.width * 0.25 : rect.left + rect.width * 0.75;
            const touchCy = rect.top + rect.height * 0.72;
            const tid = c.side === 'L' ? 11 : 12;

            g.act('flip', 'L', false);
            g.act('flip', 'R', false);
            g.act('placeBall', 250, 700, 0, 0);
            g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 } });
            g.step(14);
            if (c.preHold) {
              g.act('flip', c.side, true);
              g.step(14);
            }
            g.act('placeBall', c.ball[0], c.ball[1], c.ball[2], c.ball[3]);
            g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 } });
            if (c.preTicks) g.step(c.preTicks);
            const fi = c.side === 'L' ? 0 : 1;
            const restAngle = g.drawnFlippers(0)[fi];

            const fireInput = (down) => {
              if (c.input === 'key') {
                const code = c.side === 'L' ? 'KeyZ' : 'Slash', key = c.side === 'L' ? 'z' : '/';
                g.resume(); g.pause();
                window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key, bubbles: true }));
              } else if (c.input === 'touch') {
                const pt = new Touch({ identifier: tid, target: cv, clientX: touchCx, clientY: touchCy, pageX: touchCx, pageY: touchCy });
                g.resume(); g.pause();
                cv.dispatchEvent(new TouchEvent(down ? 'touchstart' : 'touchend', { bubbles: true, cancelable: true, touches: down ? [pt] : [], targetTouches: down ? [pt] : [], changedTouches: [pt] }));
              } else {
                g.act('flip', c.side, down);
              }
            };

            if (c.initDown != null) fireInput(c.initDown);

            const [fx, fy] = c.pivots[c.side];
            const BALL_R_MM = 13.5, LEN = 87, R0 = 13, R1 = 6.5, DIR = c.side === 'L' ? 1 : -1;
            const REST = c.side === 'L' ? (-32 * Math.PI) / 180 : ((180 + 32) * Math.PI) / 180;
            const STROKE = (54 * Math.PI) / 180;
            const END = REST + DIR * STROKE;
            const loA = Math.min(REST, END), hiA = Math.max(REST, END);

            let minGapMm = Infinity, minGapPx = Infinity, wrongSide = 0, firstTickDelta = 0, maxStrokeOver = 0, hitObserved = false, maxVisMismatch = 0;
            let bestSample = null;
            const ticks = c.ticks || 6;
            const renderSet = new Set(c.renderTicks || [3]);

            for (let k = 1; k <= ticks; k++) {
              if (c.flipAtTick && k === c.flipAtTick) fireInput(c.flipAtDown);
              const prevVy = g.getState().physics.balls[0]?.vy ?? 0;
              g.step(1, 0);
              if (k === 1) firstTickDelta = Math.abs(g.drawnFlippers(0)[fi] - restAngle);
              const simS = g.getState();
              const simB = simS.physics.balls[0];
              const simF = simS.physics.flippers[fi];
              if (!simB || simB.held) continue;
              if (simB.vy - prevVy > 400) hitObserved = true;
              const simAng = REST + DIR * simF.theta;
              const simUx = Math.cos(simAng), simUy = Math.sin(simAng);
              const simNx = -DIR * simUy, simNy = DIR * simUx;
              const simL = (simB.x - fx) * simUx + (simB.y - fy) * simUy;
              const simSide = (simB.x - fx) * simNx + (simB.y - fy) * simNy;

              for (const a of ALPHAS_LOCAL) {
                const needRender = c.tier === '2d' || (renderSet.has(k) && (c.allAlphas || a === 0.5));
                const pose = g.drawnPose ? g.drawnPose(a) : null;
                const vi = needRender ? g.renderAlpha(a) : null;
                if (!vi && !pose) continue;
                const ang = pose ? pose.flippers[fi].angle : g.drawnFlippers(a)[fi];
                const db = vi && vi.balls && vi.balls[0] ? vi.balls[0] : (pose && pose.balls && pose.balls[0]);
                if (!db) continue;
                if (vi && vi.balls && vi.balls[0] && pose && pose.balls && pose.balls[0]) {
                  maxVisMismatch = Math.max(maxVisMismatch, Math.hypot(vi.balls[0].x - pose.balls[0].x, vi.balls[0].y - pose.balls[0].y));
                }
                maxStrokeOver = Math.max(maxStrokeOver, Math.max(0, loA - ang, ang - hiA));
                const ux = Math.cos(ang), uy = Math.sin(ang);
                const qx = db.x - fx, qy = db.y - fy;
                const l = qx * ux + qy * uy;
                const h = Math.max(0, Math.min(1, l / LEN));
                const cx = fx + LEN * h * ux, cy = fy + LEN * h * uy;
                const d = Math.hypot(db.x - cx, db.y - cy);
                const fr = R0 + (R1 - R0) * h;
                const rr = BALL_R_MM + fr;
                const gapMm = d - rr;
                const nx = -DIR * uy, ny = DIR * ux;
                const side = qx * nx + qy * ny;
                if (l >= 0 && l <= LEN && simL >= 0 && simL <= LEN && Math.abs(simSide) > 1 && side * simSide < 0) wrongSide++;

                const pBall = g.viewScreen(db.x, db.y, BALL_R_MM);
                const pBat = g.viewScreen(cx, cy, BALL_R_MM);
                const pxPerMm = g.viewScale(cx, cy);
                const dPx = Math.hypot(pBall[0] - pBat[0], pBall[1] - pBat[1]);
                const gapPx = dPx - rr * pxPerMm;
                if (gapMm < minGapMm) {
                  minGapMm = gapMm;
                  bestSample = { k, a, gapMm: +gapMm.toFixed(3), gapPx: +gapPx.toFixed(3), db: [+db.x.toFixed(2), +db.y.toFixed(2)], ang: +ang.toFixed(4), h: +h.toFixed(3), side: +side.toFixed(2) };
                }
                if (gapPx < minGapPx) minGapPx = gapPx;
              }
            }
            if (c.initDown || c.flipAtDown) fireInput(false);
            const endS = g.getState();
            return {
              view: endS.view,
              minGapMm: Number.isFinite(minGapMm) ? +minGapMm.toFixed(3) : null,
              minGapPx: Number.isFinite(minGapPx) ? +minGapPx.toFixed(3) : null,
              wrongSide,
              firstTickDelta: +firstTickDelta.toFixed(4),
              maxStrokeOver: +maxStrokeOver.toFixed(6),
              maxVisMismatch: +maxVisMismatch.toFixed(3),
              hitObserved,
              endBall: endS.physics.balls[0] ? { x: +endS.physics.balls[0].x.toFixed(2), y: +endS.physics.balls[0].y.toFixed(2), vx: +endS.physics.balls[0].vx.toFixed(1), vy: +endS.physics.balls[0].vy.toFixed(1) } : null,
              score: endS.player.score,
              bestSample,
            };
          }, { ...cfg, tier, pivots: FLIP_PIVOTS });
        };

        // (a) Left return via keyboard AND lower-left touch (verify identical sim outcome & <=1 CSS px penetration)
        const keyL = await measureSweep({ side: 'L', ball: [215, 147, 495, -160], initDown: true, input: 'key', ticks: 6, renderTicks: [3], allAlphas: true });
        const touchL = await measureSweep({ side: 'L', ball: [215, 147, 495, -160], initDown: true, input: 'touch', ticks: 6, renderTicks: [3] });
        t.expect(keyL.hitObserved, `${tier} key L return struck ball: ${JSON.stringify(keyL)}`);
        t.expect(keyL.firstTickDelta > 0.05, `${tier} key L first tick shows motion: ${keyL.firstTickDelta}`);
        t.expect(keyL.maxStrokeOver < 1e-5, `${tier} key L stays inside 54 deg stroke: ${keyL.maxStrokeOver}`);
        t.expect(keyL.minGapPx != null && keyL.minGapPx >= -1.0 && keyL.minGapMm >= -0.05, `${tier} key L penetration <= 1 CSS px & 0 mm: ${JSON.stringify(keyL.bestSample)}`);
        t.equal(keyL.wrongSide, 0, `${tier} key L stays on correct approach side`);
        t.expect(keyL.maxVisMismatch <= 0.15, `${tier} rendered ball matches drawnPose: ${keyL.maxVisMismatch} mm`);
        t.expect(touchL.hitObserved && touchL.minGapPx != null && touchL.minGapPx >= -1.0 && touchL.minGapMm >= -0.05 && touchL.wrongSide === 0,
          `${tier} lower-touch L return passes with <=1 CSS px penetration: ${JSON.stringify(touchL)}`);
        if (touchL.firstTickDelta === keyL.firstTickDelta) {
          t.equal(touchL.endBall, keyL.endBall, `${tier} lower-touch L outgoing ball matches keyboard L identically on same substep`);
        }

        // Capture visual contact frame at tick 3 alpha=0.5 for inspection
        await t.page.evaluate(() => {
          const g = window.__game;
          g.act('flip', 'L', false); g.act('flip', 'R', false);
          g.act('placeBall', 250, 700, 0, 0);
          g.step(14);
          g.act('placeBall', 215, 147, 495, -160);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 } });
          g.act('flip', 'L', true);
          g.step(3, 0.5);
        });
        await saveShot(`bat-contact-${tier}`);

        // (b) Mirrored Right return via keyboard & lower-right touch
        const keyR = await measureSweep({ side: 'R', ball: [2 * CX - 215, 147, -495, -160], initDown: true, input: 'key', ticks: 6, renderTicks: [3] });
        const touchR = await measureSweep({ side: 'R', ball: [2 * CX - 215, 147, -495, -160], initDown: true, input: 'touch', ticks: 6, renderTicks: [3] });
        t.expect(keyR.hitObserved && keyR.minGapPx != null && keyR.minGapPx >= -1.0 && keyR.minGapMm >= -0.05 && keyR.wrongSide === 0,
          `${tier} mirrored key R return passes: ${JSON.stringify(keyR)}`);
        t.expect(touchR.hitObserved && touchR.minGapPx != null && touchR.minGapPx >= -1.0 && touchR.minGapMm >= -0.05 && touchR.wrongSide === 0,
          `${tier} mirrored lower-touch R return passes: ${JSON.stringify(touchR)}`);
        if (touchR.firstTickDelta === keyR.firstTickDelta) {
          t.equal(touchR.endBall, keyR.endBall, `${tier} lower-touch R matches keyboard R on same substep`);
        }

        // (c) Near miss (0 hit), cradle + release, and immediate reversals
        const nearMiss = await measureSweep({ side: 'L', ball: [250, 175, 40, -150], initDown: true, input: 'key', ticks: 6, renderTicks: [3] });
        t.equal(nearMiss.hitObserved, false, `${tier} near-miss produces 0 upward flip strike`);
        t.expect(nearMiss.minGapPx != null && nearMiss.minGapPx >= -1.0 && nearMiss.wrongSide === 0, `${tier} near-miss clean: ${JSON.stringify(nearMiss)}`);

        const cradleRel = await measureSweep({ side: 'L', ball: [175, 170, -50, -200], preHold: true, preTicks: 20, initDown: false, input: 'act', ticks: 6, renderTicks: [2] });
        t.expect(cradleRel.minGapPx != null && cradleRel.minGapPx >= -1.0 && cradleRel.wrongSide === 0, `${tier} cradle+release clean: ${JSON.stringify(cradleRel)}`);

        const revUpDrop = await measureSweep({ side: 'L', ball: [215, 147, 495, -160], initDown: true, flipAtTick: 3, flipAtDown: false, input: 'key', ticks: 6, renderTicks: [3] });
        t.expect(revUpDrop.minGapPx != null && revUpDrop.minGapPx >= -1.0 && revUpDrop.minGapMm >= -0.05 && revUpDrop.wrongSide === 0, `${tier} reversal up->drop clean: ${JSON.stringify(revUpDrop)}`);

        const revDropUp = await measureSweep({ side: 'L', ball: [185, 175, 120, -150], preHold: true, preTicks: 8, initDown: false, flipAtTick: 4, flipAtDown: true, input: 'act', ticks: 6, renderTicks: [5] });
        t.expect(revDropUp.minGapPx != null && revDropUp.minGapPx >= -1.0 && revDropUp.minGapMm >= -0.05 && revDropUp.wrongSide === 0, `${tier} reversal drop->up clean: ${JSON.stringify(revDropUp)}`);
      }
      await t.game('applySettings', { tier: 'high' });
    },
  },

  // ============================================================================================ W4-S1-04 (Node)
  {
    name: 'W4-S1-04 (w4-pose-cup-warning) node: view2d exports shared SAUCER_ANIM & activeKickPrep keyed by held ball ID and hole, rejecting removed/swapped balls and omitting <60 ms preps',
    node: true,
    async run(t) {
      const V2 = await import('../src/js/gfx/view2d.js');
      const V3 = await import('../src/js/gfx/view3d.js');
      t.expect(typeof V2.activeKickPrep === 'function', 'view2d.js exports activeKickPrep');
      t.expect(!!V2.SAUCER_ANIM, 'view2d.js exports SAUCER_ANIM');
      if (typeof V2.activeKickPrep !== 'function' || !V2.SAUCER_ANIM) return;
      t.equal(V2.SAUCER_ANIM, V3.SAUCER_ANIM, 'view2d and view3d share identical SAUCER_ANIM constants');
      t.equal([V2.SAUCER_ANIM.easeDur, V2.SAUCER_ANIM.drop, V2.SAUCER_ANIM.popDur], [0.085, 5.5, 0.07], 'SAUCER_ANIM holds 85 ms / 5.5 mm / 70 ms contract');

      const T = compileTable(spec);
      const G = R.createGame(T, { seed: 5 });
      R.newGame(G, { difficulty: 'standard', seed: 5 });
      G.ball.inLane = false; G.ball.launched = true;
      G.f.locksLit = 0; G.f.locks = 0;
      const lockHole = T.holes.find((h) => h.name === 'lock');
      const vapHole = T.holes.find((h) => h.name === 'vapors');

      // Place ball 1 into lock -> 0.6 s hold -> kickPrep (0.16 s) fires at 0.44 s
      P.removeBall(G.w, G.w.balls[0]);
      const b1 = P.addBall(G.w, lockHole.x, lockHole.y, 0, 0);
      let kpCue = null, kpStartT = null, kickT = null;
      const fx = [];
      for (let i = 0; i < 80; i++) {
        R.tick(G);
        for (const c of G.cues) {
          if (c.k === 'kickPrep') { kpCue = { ...c, startT: G.t, t: G.t }; kpStartT = G.t; fx.push(kpCue); }
          if (c.k === 'flash' && c.name === 'kick') kickT = G.t;
        }
        G.cues.length = 0;
        if (kpCue && i === 60) {
          const ageFn = (e) => G.t - e.startT;
          const hitLock = V2.activeKickPrep(G, fx, 'lock', ageFn);
          const hitVap = V2.activeKickPrep(G, fx, 'vapors', ageFn);
          t.expect(hitLock && hitLock.ball === b1.id && hitLock.sw === 'lock', 'activeKickPrep matches held ball ID on lock');
          t.equal(hitVap, null, 'activeKickPrep is null on unoccupied vapors');
          // Frozen simT holds exact age; advancing wall clock alone does not expire it
          const frozenAge = ageFn(hitLock);
          t.expect(frozenAge > 0 && frozenAge < 0.16, 'prep age inside 160 ms window: ' + frozenAge.toFixed(4));
          // Removing b1 and inserting a different ball b2 into lock MUST NOT inherit b1 kickPrep
          const snap = P.snapshot(G.w);
          P.removeBall(G.w, b1);
          t.equal(V2.activeKickPrep(G, fx, 'lock', ageFn), null, 'removing held ball clears activeKickPrep immediately');
          const b2 = P.addBall(G.w, lockHole.x, lockHole.y, 0, 0);
          b2.held = { sw: lockHole.sw };
          t.equal(V2.activeKickPrep(G, fx, 'lock', ageFn), null, 'different ball ID in same hole does not inherit stale kickPrep');
          P.restore(G.w, snap);
        }
      }
      t.expect(kpCue != null && kickT != null && Math.abs((kickT - kpStartT) - 0.16) < 0.02,
        `lock kickPrep leads kick by 160 ms: lead=${(kickT - kpStartT).toFixed(3)}`);
      t.equal(V2.activeKickPrep(G, fx, 'lock', (e) => G.t - e.startT), null, 'after kickOut, activeKickPrep clears immediately');

      // Also verify Vapors kickPrep matches only vapors, and short (<60 ms prep) cues are rejected
      P.removeBall(G.w, G.w.balls[0]);
      const bv = P.addBall(G.w, vapHole.x, vapHole.y, 0, 0);
      G.mode = { id: 'soak', i: 0, t0: 0, end: 999, progress: 0, need: 4, phase: 1, lit: [], data: {} };
      let vapPrep = null;
      const fxV = [];
      for (let i = 0; i < 95; i++) {
        R.tick(G);
        for (const c of G.cues) if (c.k === 'kickPrep' && c.sw === 'vapors') { vapPrep = { ...c, startT: G.t, t: G.t }; fxV.push(vapPrep); }
        G.cues.length = 0;
        if (vapPrep && bv.held) {
          const hit = V2.activeKickPrep(G, fxV, 'vapors', (e) => G.t - e.startT);
          t.expect(hit && hit.ball === bv.id, 'vapors activeKickPrep matches held ball ID');
          t.equal(V2.activeKickPrep(G, fxV, 'lock', (e) => G.t - e.startT), null, 'lock stays null while vapors prepares');
          break;
        }
      }
      t.expect(vapPrep != null, 'vapors emitted kickPrep');
      t.equal(V2.activeKickPrep(G, [{ k: 'kickPrep', ball: bv.id, sw: 'vapors', dur: 0.04, startT: G.t, t: G.t }], 'vapors', () => 0.01), null,
        'activeKickPrep ignores durations below 60 ms contract floor');
    },
  },

  // ============================================================================================ W4-S1-04 (Browser 2D & 3D, Full & Reduced)
  {
    name: 'W4-S1-04 (w4-pose-cup-warning) live browser: muted flat saucers ease contact shadow in, mark only the occupied release lip during 160 ms prep (steady in Reduced), clear on kick/removal/other-hole/reset, freeze through READY, and stay paired with 3D High',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const origVp = t.page.viewportSize();
      const shotDir = process.env.W3_B05_SHOT_DIR || '';
      const saveShot = async (name) => {
        if (!shotDir) return;
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `${t.viewport}-${name}.png`) });
      };
      const LOCK = spec.holes.find((h) => h.name === 'lock');
      const VAP = spec.holes.find((h) => h.name === 'vapors');

      // Sample mean grayscale luminance in a tiny canvas patch around table (x, y) on the active 2D canvas
      const samplePatch2D = (pts) => t.page.evaluate((list) => {
        const g = window.__game;
        const cv = [...document.querySelectorAll('canvas')].filter((el) => el.getBoundingClientRect().width > 0).sort((a, b) => b.width * b.height - a.width * b.height)[0];
        const ctx = cv.getContext('2d');
        const r = cv.getBoundingClientRect(), dpr = cv.width / Math.max(1, r.width);
        const out = {};
        for (const [key, x, y, radCss = 3] of list) {
          const [sx, sy] = g.viewScreen(x, y);
          const px = Math.round(sx * dpr), py = Math.round(sy * dpr), rr = Math.max(1, Math.round(radCss * dpr));
          const x0 = Math.max(0, px - rr), y0 = Math.max(0, py - rr);
          const w = Math.min(cv.width - x0, rr * 2 + 1), h = Math.min(cv.height - y0, rr * 2 + 1);
          const d = ctx.getImageData(x0, y0, w, h).data;
          let sum = 0, maxL = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) {
            const L = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            sum += L; if (L > maxL) maxL = L; n++;
          }
          out[key] = { mean: +(sum / Math.max(1, n)).toFixed(1), max: +maxL.toFixed(1) };
        }
        return out;
      }, pts);

      const lockLipX = LOCK.x + Math.cos(LOCK.kickAngle) * (LOCK.r + 9.5);
      const lockLipY = LOCK.y + Math.sin(LOCK.kickAngle) * (LOCK.r + 9.5);
      const lockOppX = LOCK.x - Math.cos(LOCK.kickAngle) * (LOCK.r + 9.5);
      const lockOppY = LOCK.y - Math.sin(LOCK.kickAngle) * (LOCK.r + 9.5);
      const vapLipX = VAP.x + Math.cos(VAP.kickAngle) * (VAP.r + 9.5);
      const vapLipY = VAP.y + Math.sin(VAP.kickAngle) * (VAP.r + 9.5);
      const PATCHES = [
        ['lockLip', lockLipX, lockLipY, 3.5],
        ['lockOpp', lockOppX, lockOppY, 3],
        ['hotelDoor', CX, 769, 2],
        ['vapLip', vapLipX, vapLipY, 3.5],
      ];

      try {
        // ---- 1. Flat 2D Full motion: unlit hotel (lock) return ----
        await t.game('applySettings', { tipsSeen: true, tier: '2d', motion: 'full', sound: false, music: false, ambience: false });
        await t.waitIdle(15000);
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0, locks: 0 } });
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(2);
        }, LOCK);

        const atEntry = await t.page.evaluate(() => ({ vi: window.__game.visualInfo(), s: window.__game.getState() }));
        t.expect(atEntry.vi && atEntry.vi.holePrep && atEntry.vi.holeGlow, '2D visualInfo exposes holePrep and holeGlow: ' + JSON.stringify(atEntry.vi));
        if (!atEntry.vi || !atEntry.vi.holePrep) return;
        const bLockId = atEntry.s.physics.balls[0].id;

        // Step to settled hold (15 ticks = 125 ms > 85 ms easeDur, well before 440 ms kickPrep)
        await t.game('step', 13);
        const atHold = await t.page.evaluate(() => window.__game.visualInfo());
        const holdPx = await samplePatch2D(PATCHES);
        t.equal([atHold.holePrep.lock.active, atHold.holePrep.vapors.active, atHold.holeGlow.lock, atHold.holeGlow.vapors], [false, false, 0, 0],
          '2D early hold has no pre-kick mark on either hole');
        t.expect(atHold.balls[0].sinkU >= 0.99 && atHold.balls[0].shadowOff < 0.05 && atHold.balls[0].z <= 8.2,
          '2D held ball eased its contact shadow into the cup and dropped 5.5 mm: ' + JSON.stringify(atHold.balls[0]));
        await saveShot('cup-lock-hold-2d');

        // Step into 160 ms kickPrep window (total ~60 ticks = 500 ms -> ~60 ms into kickPrep)
        let rattleMax = 0;
        for (let k = 0; k < 46; k++) {
          await t.game('step', 1);
          const vi = await t.game('visualInfo');
          if (vi.holePrep.lock.active && vi.balls[0]) {
            rattleMax = Math.max(rattleMax, Math.hypot(vi.balls[0].x - LOCK.x, vi.balls[0].y - LOCK.y));
          }
        }
        const atPrep = await t.page.evaluate(() => ({ vi: window.__game.visualInfo(), ti: window.__game.timingInfo() }));
        const prepPx = await samplePatch2D(PATCHES);
        t.equal([atPrep.vi.holePrep.lock.active, atPrep.vi.holePrep.lock.ball, atPrep.vi.holePrep.vapors.active], [true, bLockId, false],
          '2D kickPrep activates ONLY on occupied lock for exact held ball ID: ' + JSON.stringify(atPrep.vi.holePrep));
        t.expect(atPrep.vi.holeGlow.lock > 0.2 && atPrep.vi.holeGlow.vapors === 0, '2D lock holeGlow rises while vapors stays 0: ' + JSON.stringify(atPrep.vi.holeGlow));
        t.expect(rattleMax > 0.25, '2D Full motion kickPrep shows micro-rattle: ' + rattleMax.toFixed(3));
        t.expect(prepPx.lockLip.max - holdPx.lockLip.max > 45 && prepPx.lockLip.mean > holdPx.lockLip.mean + 10,
          `2D release-side lip brightens unmistakably in grayscale pixels: hold=${JSON.stringify(holdPx.lockLip)}, prep=${JSON.stringify(prepPx.lockLip)}`);
        t.expect(Math.abs(prepPx.vapLip.mean - holdPx.vapLip.mean) < 6,
          `unoccupied vapors lip pixels stay unchanged: hold=${JSON.stringify(holdPx.vapLip)}, prep=${JSON.stringify(prepPx.vapLip)}`);
        t.expect(prepPx.hotelDoor.mean < 35, 'Arlington dark hotel entrance remains dark during lock kickPrep: ' + JSON.stringify(prepPx.hotelDoor));
        await saveShot('cup-lock-prep-2d');

        // Step through ejection (kickOut at 0.60 s -> ~15 more ticks) and verify immediate clear + 70 ms launch pop
        let popPeakZ = 0, clearedOnKick = false;
        for (let k = 0; k < 20; k++) {
          await t.game('step', 1);
          const snap = await t.page.evaluate(() => ({ s: window.__game.getState(), vi: window.__game.visualInfo() }));
          const b = snap.s.physics.balls[0];
          if (b && !b.held) {
            if (!clearedOnKick) {
              clearedOnKick = !snap.vi.holePrep.lock.active && snap.vi.holeGlow.lock === 0;
            }
            if (snap.vi.balls[0]) popPeakZ = Math.max(popPeakZ, snap.vi.balls[0].z);
          }
        }
        const postKickPx = await samplePatch2D(PATCHES);
        t.expect(clearedOnKick, '2D lock kickPrep mark clears immediately on ejection');
        t.expect(popPeakZ > 15.0, '2D Full motion ejection shows 70 ms launch pop (z > 15.0 mm): ' + popPeakZ.toFixed(2));
        t.expect(Math.abs(postKickPx.lockLip.mean - holdPx.lockLip.mean) < 12,
          `2D lock lip pixels clear cleanly after kick: hold=${JSON.stringify(holdPx.lockLip)}, post=${JSON.stringify(postKickPx.lockLip)}`);
        await saveShot('cup-lock-postkick-2d');

        // ---- 2. Flat 2D Vapors return ----
        await t.page.evaluate((V) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.act('mode', 0);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 } });
          g.act('addBall', V.x, V.y, 0, 0);
          g.step(20);
        }, VAP);
        const vapHoldPx = await samplePatch2D(PATCHES);
        const vapHoldVi = await t.game('visualInfo');
        t.equal([vapHoldVi.holePrep.vapors.active, vapHoldVi.holePrep.lock.active], [false, false], '2D vapors early hold has no pre-kick mark');
        // 0.7 s hold -> kickPrep at 0.54 s (~66 ticks); advance 54 more ticks to tick 74 (~0.617 s, mid-prep)
        await t.game('step', 54);
        const vapPrepVi = await t.game('visualInfo');
        const vapPrepPx = await samplePatch2D(PATCHES);
        t.equal([vapPrepVi.holePrep.vapors.active, vapPrepVi.holePrep.lock.active], [true, false],
          '2D vapors kickPrep activates ONLY on vapors: ' + JSON.stringify(vapPrepVi.holePrep));
        t.expect(vapPrepPx.vapLip.max - vapHoldPx.vapLip.max > 40,
          `2D vapors release lip brightens cleanly: hold=${JSON.stringify(vapHoldPx.vapLip)}, prep=${JSON.stringify(vapPrepPx.vapLip)}`);
        await saveShot('cup-vapors-prep-2d');
        await t.game('step', 20);
        const vapPostVi = await t.game('visualInfo');
        t.equal([vapPostVi.holePrep.vapors.active, vapPostVi.holeGlow.vapors], [false, 0], '2D vapors mark clears after kick');

        // ---- 3. Third lock (Arlington multiball) with competing feed ----
        const lock3BallId = await t.page.evaluate((L) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locks: 2, locksLit: 1 } });
          const id = g.act('addBall', L.x, L.y, 0, 0);
          // 1.6 s hold on lock -> kickPrep at 1.44 s (~173 ticks); step to 180 ticks (1.50 s) while competing feed is active!
          g.step(180);
          return id;
        }, LOCK);
        const lock3Snap = await t.page.evaluate(() => ({ s: window.__game.getState(), vi: window.__game.visualInfo() }));
        t.expect(lock3Snap.s.physics.balls.length >= 2, '3rd lock has competing multiball feed active: ' + lock3Snap.s.physics.balls.length);
        t.equal([lock3Snap.vi.holePrep.lock.active, lock3Snap.vi.holePrep.lock.ball, lock3Snap.vi.holePrep.vapors.active], [true, lock3BallId, false],
          '3rd lock marks ONLY lock for the held ball ID while competing feed stays readable');
        await saveShot('cup-lock3-competing-2d');
        await t.game('step', 20);
        const lock3End = await t.game('visualInfo');
        t.equal([lock3End.holePrep.lock.active, lock3End.holeGlow.lock], [false, 0], '3rd lock mark clears when held ball kicks');

        // ---- 4. Ball removal / cancellation + fresh ball in same hole + other hole ----
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0, locks: 0 } });
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(60);
        }, LOCK);
        const preCancel = await t.game('visualInfo');
        t.equal(preCancel.holePrep.lock.active, true, 'pre-cancel lock kickPrep active');
        await t.page.evaluate(() => { window.__game.act('clearBalls'); window.__game.renderAlpha(0); });
        const afterCancel = await t.game('visualInfo');
        const cancelPx = await samplePatch2D(PATCHES);
        t.equal([afterCancel.holePrep.lock.active, afterCancel.holeGlow.lock], [false, 0], 'removing held ball clears 2D kickPrep immediately');
        t.expect(cancelPx.lockLip.max <= holdPx.lockLip.max + 15, 'canceled kick leaves zero visual residue on lock lip');
        // Insert a brand-new ball B into lock immediately (still inside old ball A's 160 ms prep window!)
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(2);
        }, LOCK);
        const freshInSame = await t.game('visualInfo');
        t.equal([freshInSame.holePrep.lock.active, freshInSame.holeGlow.lock], [false, 0], 'fresh ball in same hole does NOT inherit canceled kickPrep');

        // ---- 5. Reduced motion in Flat 2D: steady shaped lip mark, zero rattle, zero pop ----
        await t.game('applySettings', { motion: 'reduced' });
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0, locks: 0 } });
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(58);
        }, LOCK);
        const redA = await t.game('visualInfo');
        const redPxA = await samplePatch2D(PATCHES);
        await saveShot('cup-lock-prep-reduced-2d');
        await t.game('step', 6);
        const redB = await t.game('visualInfo');
        const redPxB = await samplePatch2D(PATCHES);
        t.equal([redA.holePrep.lock.active, redA.holePrep.lock.steady, redB.holePrep.lock.active, redB.holePrep.lock.steady], [true, true, true, true],
          '2D Reduced motion marks lock steadily across prep ticks');
        t.equal(redA.holeGlow.lock, redB.holeGlow.lock, '2D Reduced holeGlow stays constant (no pulse)');
        t.expect(Math.abs(redA.holeGlow.lock - 0.76) < 0.02, '2D Reduced steady holeGlow matches 3D (0.76): ' + redA.holeGlow.lock);
        t.expect(Math.hypot(redA.balls[0].x - LOCK.x, redA.balls[0].y - LOCK.y) < 0.05 && Math.hypot(redB.balls[0].x - LOCK.x, redB.balls[0].y - LOCK.y) < 0.05,
          '2D Reduced kickPrep has zero rattle');
        t.expect(redPxA.lockLip.max - holdPx.lockLip.max > 45 && Math.abs(redPxA.lockLip.mean - redPxB.lockLip.mean) < 1.0,
          `2D Reduced shaped lip is bright and completely still: A=${JSON.stringify(redPxA.lockLip)}, B=${JSON.stringify(redPxB.lockLip)}`);
        let redPopMaxZ = 0;
        for (let k = 0; k < 16; k++) {
          await t.game('step', 1);
          const vi = await t.game('visualInfo');
          if (vi.balls[0] && !vi.balls[0].held) redPopMaxZ = Math.max(redPopMaxZ, vi.balls[0].z);
        }
        t.expect(redPopMaxZ <= 13.55, '2D Reduced motion suppresses decorative 70 ms launch pop: ' + redPopMaxZ.toFixed(2));

        // ---- 6. Pause + rotate + 800 ms READY freeze parity in Flat 2D (W3-B03) ----
        await t.game('applySettings', { motion: 'full' });
        const b2Ready = await t.page.evaluate((L) => {
          const g = window.__game;
          g.readyMs = null;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('placeBall', 250, 780, 0, 0);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0, locks: 0 } });
          const id = g.act('addBall', L.x, L.y, 0, 0);
          g.step(60);
          g.renderAlpha(0.5);
          return id;
        }, LOCK);
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.waitFrames(2);
        const preReady2d = await t.page.evaluate(() => ({ vi: window.__game.visualInfo(), ti: window.__game.timingInfo() }));
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(340);
        const midReady2d = await t.page.evaluate(() => ({ ready: window.__game.getState().ready, vi: window.__game.visualInfo(), ti: window.__game.timingInfo() }));
        t.expect(midReady2d.ready > 0 && midReady2d.vi.holePrep.lock.active, '2D kickPrep stays active & frozen mid-READY (>2x 160 ms prep)');
        t.expect(Math.abs(midReady2d.vi.holeGlow.lock - preReady2d.vi.holeGlow.lock) < 0.02,
          `2D holeGlow frozen through Pause+rotate+READY: pre=${preReady2d.vi.holeGlow.lock}, mid=${midReady2d.vi.holeGlow.lock}`);
        await t.page.waitForFunction((id) => {
          const s = window.__game.getState();
          return s.ready === 0 && !s.physics.balls.some((b) => b.id === id && b.held);
        }, b2Ready, { timeout: 10000, polling: 'raf' });
        await t.waitFrames(2);
        const postReady2d = await t.game('visualInfo');
        t.equal([postReady2d.holePrep.lock.active, postReady2d.holeGlow.lock], [false, 0], '2D kickPrep finishes cleanly into kick after READY');
        await t.page.setViewportSize(origVp);
        await t.waitFrames(2);

        // ---- 7. Paired 3D High verification (muted, Full + removal/swap isolation) ----
        await t.game('applySettings', { tier: 'high', motion: 'full' });
        await t.waitIdle(20000);
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.newGame({ balls: 3, seed: 5, difficulty: 'standard' });
          g.pause();
          g.act('clearBalls');
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0, locks: 0 } });
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(60);
        }, LOCK);
        const hiPrep = await t.game('visualInfo');
        t.expect(hiPrep && hiPrep.holeGlow && hiPrep.holeGlow.lock > 0.15, '3D High lock holeGlow active in kickPrep: ' + JSON.stringify(hiPrep && hiPrep.holeGlow));
        await saveShot('cup-lock-prep-high');
        await t.page.evaluate((L) => {
          const g = window.__game;
          g.act('clearBalls');
          g.act('addBall', L.x, L.y, 0, 0);
          g.step(2);
        }, LOCK);
        const hiSwapped = await t.game('visualInfo');
        t.equal(hiSwapped.holeGlow.lock, 0, '3D High clears lock holeGlow immediately when ball is replaced with fresh ball ID');
      } finally {
        await t.page.setViewportSize(origVp).catch(() => {});
        await t.game('applySettings', { tier: 'high', motion: 'full' }).catch(() => {});
      }
    },
  },
];
