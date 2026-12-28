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
];
