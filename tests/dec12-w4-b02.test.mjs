// Pipeline dec12 Wave 4, Batch W4-B02: WF-1 opposition_pacing
// W1-S3-07: shared derbySurging predicate across rules.js tickMode, main.js derbyScreen, and music.js sceneMix crowd updates.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import * as RULES from '../src/js/sim/rules.js';
import { LAYER, TICK } from '../src/js/sim/physics.js';
import { sceneMix } from '../src/js/ui/music.js';

const { createGame, newGame, tick, api, MODES, DERBY } = RULES;
const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const saveDmdCrop = async (t, name) => {
  const dir = path.resolve(GAME, 'screenshots', 'w4-b02', t.viewport);
  fs.mkdirSync(dir, { recursive: true });
  const el = await t.page.$('#dmd');
  if (el) await el.screenshot({ path: path.join(dir, name + '.png') });
};

function inPlay(seed = 17) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}

const runTicks = (G, n) => { for (let i = 0; i < n; i++) { tick(G); G.cues.length = 0; } };
const runUntil = (G, targetT) => {
  let guard = 0;
  while (G.t + TICK * 0.5 < targetT && guard++ < 120 * 60) { tick(G); G.cues.length = 0; }
};

/** Inspect rival k (1..3) on derbyScreen DMD rows: marker level at x and static 4-dot surge trail pixels. */
function inspectRivalRow(rows, horseVal, k) {
  const y = 8 + k * 4;
  const x = 2 + Math.round((Math.min(100, horseVal) / 100) * 118);
  const dot = (px, py) => +rows[py][px];
  const marker = [dot(x - 1, y), dot(x, y), dot(x + 1, y), dot(x - 1, y + 1), dot(x, y + 1), dot(x + 1, y + 1)];
  // Row y has NO background track dots (track dots sit on y + 1 every 4 px), so (x - 3, y) and (x - 5, y) are pure surge trail shape.
  const topTrail = [dot(x - 3, y), dot(x - 5, y)];
  const botTrail = [dot(x - 2, y + 1), dot(x - 4, y + 1)];
  return { x, y, marker, topTrail, botTrail };
}

export const tests = [
  {
    name: 'W1-S3-07 (s3-derby-second-surge) Node: shared derbySurging predicate governs both surge and surge2 across tickMode velocity, sceneMix crowd boost, and pause shifts (saucer/ramp clock pause and Valley pause)',
    node: true,
    async run(t) {
      t.expect(typeof RULES.derbySurging === 'function', 'rules.js exports shared derbySurging predicate');
      const { derbySurging } = RULES;

      // 1. Round 2 (player round 3) Derby with seed 17 has two clean disjoint surge intervals for rival 0
      const G = inPlay(17);
      G.f.round = 2;
      api.startMode(G, MODE.derby);
      const m = G.mode;
      t.expect(Array.isArray(m.data.surge) && Array.isArray(m.data.surge2) && m.data.surge2.length === 3, 'Round 2+ Derby arms both surge and surge2');
      const s1 = m.data.surge[0], s2 = m.data.surge2[0];
      t.expect(s2 > s1 + DERBY.surgeSecs + 5, `rival 0 has disjoint surge1 (${s1.toFixed(2)}) and surge2 (${s2.toFixed(2)})`);

      // Predicate guard checks: before flag drop, non-derby, paused, per-rival & any-rival
      t.equal(derbySurging(m, m.t0 - 0.1, 0), false, 'never surging before mode flag drops (t < t0)');
      t.equal(derbySurging({ id: 'soak', data: m.data }, s1 + 1, 0), false, 'non-derby mode returns false');
      t.equal(derbySurging({ ...m, paused: s1 + 1 }, s1 + 1, 0), false, 'paused Derby mode returns false');
      t.equal(derbySurging(m, s1 - 0.05, 0), false, 'false just before surge1');
      t.equal(derbySurging(m, s1, 0), true, 'true at exact start of surge1');
      t.equal(derbySurging(m, s1 + DERBY.surgeSecs - 0.01, 0), true, 'true just before end of surge1');
      t.equal(derbySurging(m, s1 + DERBY.surgeSecs, 0), false, 'false at exact end of surge1');
      t.equal(derbySurging(m, s2 - 0.05, 0), false, 'false just before surge2');
      t.equal(derbySurging(m, s2, 0), true, 'true at exact start of surge2');
      t.equal(derbySurging(m, s2 + DERBY.surgeSecs - 0.01, 0), true, 'true just before end of surge2');
      t.equal(derbySurging(m, s2 + DERBY.surgeSecs, 0), false, 'false at exact end of surge2');
      t.equal(derbySurging(m, s2 + 1, 1), false, 'other rival index stays false during rival 0 surge2');
      t.equal(derbySurging(m, s2 + 1), true, 'any-rival check (k == null) returns true during rival 0 surge2');

      // 2. Step through pre-surge1, surge1, between, pre-surge2, surge2, post-surge2: verify speed jump & sceneMix crowd agree
      const sampleStep = (targetT) => {
        runUntil(G, targetT);
        const h0 = G.mode.data.horses[1];
        const t0 = G.t;
        const pred = derbySurging(G.mode, G.t, 0);
        const mix = sceneMix({ demo: false, scene: 'game', mode: G.mode, t: G.t, modeLeft: RULES.modeLeft(G), surgeSecs: DERBY.surgeSecs, f: G.f });
        const lead = Math.max(...G.mode.data.horses) / 100;
        runTicks(G, 30); // 0.25 s
        const rate = (G.mode.data.horses[1] - h0) / (G.t - t0);
        return { t: +t0.toFixed(3), pred, rate: +rate.toFixed(2), crowd: mix.crowd, lead: +lead.toFixed(3), boost: +(mix.crowd - lead).toFixed(3) };
      };
      const pre1 = sampleStep(s1 - 0.6);
      const mid1 = sampleStep(s1 + 0.5);
      const midGap = sampleStep(s1 + DERBY.surgeSecs + 0.5);
      const pre2 = sampleStep(s2 - 0.6);
      const mid2 = sampleStep(s2 + 0.5);
      const post2 = sampleStep(s2 + DERBY.surgeSecs + 0.5);
      t.log('W1-S3-07 Node timeline: ' + JSON.stringify({ pre1, mid1, midGap, pre2, mid2, post2 }));
      t.equal([pre1.pred, mid1.pred, midGap.pred, pre2.pred, mid2.pred, post2.pred], [false, true, false, false, true, false], 'predicate flips on/off cleanly across both surges');
      t.expect(mid1.rate > pre1.rate * 1.8 && mid1.rate > midGap.rate * 1.8, `surge1 accelerates rival 0 (${pre1.rate} -> ${mid1.rate} -> ${midGap.rate} %/s)`);
      t.expect(mid2.rate > pre2.rate * 1.8 && mid2.rate > post2.rate * 1.8, `surge2 accelerates rival 0 (${pre2.rate} -> ${mid2.rate} -> ${post2.rate} %/s)`);
      t.expect(Math.abs(pre1.boost) < 0.01 && Math.abs(mid1.boost - 0.2) < 0.01 && Math.abs(midGap.boost) < 0.01, 'sceneMix crowd tracks surge1 (+0.2 inside, 0 outside)');
      t.expect(Math.abs(pre2.boost) < 0.01 && Math.abs(mid2.boost - 0.2) < 0.01 && Math.abs(post2.boost) < 0.01, 'sceneMix crowd tracks surge2 (+0.2 inside, 0 outside)');

      // 3. Pause shift check A: modeClockPaused (ball on LAYER.RAMP for 2.0 s) shifts race AND both surge arrays equally
      const P = inPlay(17);
      P.f.round = 2;
      api.startMode(P, MODE.derby);
      const origS1 = P.mode.data.surge[0], origS2 = P.mode.data.surge2[0];
      runUntil(P, origS1 - 1.0);
      const hBeforePause = [...P.mode.data.horses];
      P.w.balls[0].held = null;
      P.w.balls[0].layer = LAYER.RAMP;
      const pauseTicks = Math.round(2.0 / TICK);
      for (let i = 0; i < pauseTicks; i++) {
        // Hold ball on elevated layer so modeClockPaused(P) stays true
        Object.assign(P.w.balls[0], { x: 460, y: 700, vx: 0, vy: 0, layer: LAYER.RAMP, held: null });
        tick(P); P.cues.length = 0;
      }
      P.w.balls[0].layer = LAYER.FIELD;
      P.w.balls[0].held = { sw: -2, since: P.t };
      t.equal(P.mode.data.horses, hBeforePause, 'modeClockPaused freezes all horse positions');
      t.expect(Math.abs((P.mode.data.surge[0] - origS1) - 2.0) < 0.02, `surge1 shifted by +2.0 s: ${(P.mode.data.surge[0] - origS1).toFixed(3)}`);
      t.expect(Math.abs((P.mode.data.surge2[0] - origS2) - 2.0) < 0.02, `surge2 shifted by +2.0 s: ${(P.mode.data.surge2[0] - origS2).toFixed(3)}`);
      // At old origS2 + 0.5, shifted surge2 has NOT started yet; at origS2 + 2.5 it IS active; at origS2 + 2.0 + surgeSecs + 0.2 it has ended
      runUntil(P, origS2 + 0.5);
      t.equal(derbySurging(P.mode, P.t, 0), false, 'at unshifted surge2+0.5 after 2 s pause, surge2 is not yet active');
      runUntil(P, origS2 + 2.5);
      t.equal(derbySurging(P.mode, P.t, 0), true, 'at shifted surge2+2.5 after 2 s pause, surge2 is active');
      const mixShifted = sceneMix({ demo: false, scene: 'game', mode: P.mode, t: P.t, modeLeft: RULES.modeLeft(P), surgeSecs: DERBY.surgeSecs, f: P.f });
      t.expect(Math.abs(mixShifted.crowd - Math.min(1, Math.max(...P.mode.data.horses) / 100 + 0.2)) < 0.01, 'sceneMix crowd boosts at shifted surge2');

      // 4. Pause shift check B: Valley pauses Derby (pauseMode / resumeMode) and shifts both surge & surge2 equally
      const V = inPlay(17);
      V.f.round = 2;
      api.startMode(V, MODE.derby);
      const vS1 = V.mode.data.surge[0], vS2 = V.mode.data.surge2[0];
      runUntil(V, vS1 - 1.0);
      const tPause = V.t;
      api.startValley(V);
      t.equal(derbySurging(V.mode, V.t, 0), false, 'Valley-paused Derby reports derbySurging false');
      runTicks(V, Math.round(3.0 / TICK));
      const dPause = V.t - tPause;
      api.endMultiball(V);
      t.expect(Math.abs((V.mode.data.surge[0] - vS1) - dPause) < 0.02, `Valley pause shifted surge1 by +${dPause.toFixed(2)} s`);
      t.expect(Math.abs((V.mode.data.surge2[0] - vS2) - dPause) < 0.02, `Valley pause shifted surge2 by +${dPause.toFixed(2)} s`);
    },
  },
  {
    name: 'W1-S3-07 (s3-derby-second-surge) live browser: Round 3 Derby visibly distinguishes rival in BOTH surge1 and surge2 on DMD and crowd, keeps still shape-based trail under reduced motion, and shifts equally across Pause',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });

      const setupDerby = async (motion) => {
        await t.game('applySettings', { tipsSeen: true, motion, callouts: true });
        await t.game('newGame', { balls: 3, seed: 17 });
        await t.game('pause');
        const s0 = await t.state();
        const b0 = s0.physics.balls[0];
        await t.game('setState', {
          features: { round: 2 },
          ball: { inLane: false, launched: true, saveUntil: 0 },
          physics: { ...s0.physics, balls: [{ ...b0, x: 250, y: 500, px: 250, py: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } }] },
        });
        await t.game('act', 'mode', MODE.derby);
        await t.game('step', 280); // past 2.2 s intro
        await t.game('act', 'dmdClear');
        await t.game('step', 1);
        return t.state();
      };

      const stepTo = async (targetT) => {
        let s = await t.state();
        const need = Math.max(0, Math.round((targetT - s.t) / TICK));
        if (need > 0) await t.game('step', need);
        await t.game('act', 'dmdClear');
        await t.game('step', 1);
        s = await t.state();
        const rows = await t.game('dmdRows');
        const info = inspectRivalRow(rows, s.mode.data.horses[1], 1);
        const lead = Math.max(...s.mode.data.horses) / 100;
        const crowd = s.audio.ambienceParams.crowd;
        return { s, rows, info, lead, crowd, boost: +(crowd - lead).toFixed(3) };
      };

      const assertNormal = (snap, label) => {
        t.equal(snap.info.marker, [2, 2, 2, 2, 2, 2], `${label}: rival 0 marker is ordinary brightness 2 (got ${snap.info.marker})`);
        t.equal(snap.info.topTrail, [0, 0], `${label}: rival 0 has zero surge trail dots on top row (got ${snap.info.topTrail})`);
        t.expect(Math.abs(snap.boost) < 0.025, `${label}: crowd matches lead without +0.2 surge boost (crowd=${snap.crowd}, lead=${snap.lead.toFixed(3)})`);
      };
      const assertSurging = (snap, label) => {
        t.equal(snap.info.marker, [3, 3, 3, 3, 3, 3], `${label}: rival 0 marker is bright level 3 (got ${snap.info.marker})`);
        t.equal(snap.info.topTrail, [1, 1], `${label}: rival 0 has visible top-row surge trail dots (got ${snap.info.topTrail})`);
        t.equal(snap.info.botTrail, [1, 1], `${label}: rival 0 has visible bottom-row surge trail dots (got ${snap.info.botTrail})`);
        t.expect(Math.abs(snap.crowd - Math.min(1, snap.lead + 0.2)) < 0.025, `${label}: crowd includes +0.2 surge boost (crowd=${snap.crowd}, lead=${snap.lead.toFixed(3)})`);
      };

      // A. Full motion: pre1 -> surge1 -> between -> pre2 -> surge2 -> post2
      const startFull = await setupDerby('full');
      const s1 = startFull.mode.data.surge[0], s2 = startFull.mode.data.surge2[0];
      t.expect(s2 > s1 + DERBY.surgeSecs + 5, `live Round 3 Derby has disjoint surge1 (${s1.toFixed(2)}) and surge2 (${s2.toFixed(2)})`);

      const pre1 = await stepTo(s1 - 0.6);
      assertNormal(pre1, 'full pre-surge1');
      const mid1 = await stepTo(s1 + 1.0);
      assertSurging(mid1, 'full mid-surge1');
      await saveDmdCrop(t, 'derby-full-surge1');
      const between = await stepTo(s1 + DERBY.surgeSecs + 0.6);
      assertNormal(between, 'full post-surge1');
      await saveDmdCrop(t, 'derby-full-between');
      const pre2 = await stepTo(s2 - 0.6);
      assertNormal(pre2, 'full pre-surge2');
      const mid2 = await stepTo(s2 + 1.0);
      assertSurging(mid2, 'full mid-surge2');
      await saveDmdCrop(t, 'derby-full-surge2');
      const post2 = await stepTo(s2 + DERBY.surgeSecs + 0.5);
      assertNormal(post2, 'full post-surge2');
      await saveDmdCrop(t, 'derby-full-post2');

      // B. Reduced motion: still, shape-based indication identical across both intervals and across consecutive frames (zero blink)
      const startRed = await setupDerby('reduced');
      const rs1 = startRed.mode.data.surge[0], rs2 = startRed.mode.data.surge2[0];
      const rMid1 = await stepTo(rs1 + 1.0);
      assertSurging(rMid1, 'reduced mid-surge1');
      const rPre2 = await stepTo(rs2 - 0.6);
      assertNormal(rPre2, 'reduced pre-surge2');
      const rMid2a = await stepTo(rs2 + 1.0);
      assertSurging(rMid2a, 'reduced mid-surge2 frame A');
      await saveDmdCrop(t, 'derby-reduced-surge2');
      // Advance wall clock / render frames without moving sim time -> still shape must not blink or oscillate
      await t.game('act', 'clock', 5000);
      await t.game('renderAlpha', 1);
      const rowsStillA = await t.game('dmdRows');
      await t.game('act', 'clock', 5250);
      await t.game('renderAlpha', 1);
      const rowsStillB = await t.game('dmdRows');
      await t.game('act', 'clock', null);
      t.equal(rowsStillB, rowsStillA, 'reduced motion: surge2 DMD frame is completely still across clock ticks (no blink)');
      const rPost2 = await stepTo(rs2 + DERBY.surgeSecs + 0.5);
      assertNormal(rPost2, 'reduced post-surge2');

      // C. Pause test: Pause menu freezes race & cue, and saucer/ramp modeClockPaused shifts both surge cues and race equally
      const startP = await setupDerby('full');
      const ps2 = startP.mode.data.surge2[0];
      await stepTo(ps2 - 1.0);
      // 1) UI Pause menu freezes t, horses, and DMD dots
      const beforeMenuPause = await t.state();
      const rowsBeforeMenu = await t.game('dmdRows');
      await t.game('scene', 'pause');
      await t.waitFrames(6);
      const duringMenuPause = await t.state();
      t.equal([duringMenuPause.t, duringMenuPause.mode.data.horses], [beforeMenuPause.t, beforeMenuPause.mode.data.horses], 'Pause menu freezes race time and horse positions');
      t.equal(await t.game('dmdRows'), rowsBeforeMenu, 'Pause menu preserves exact DMD race display');
      await t.page.click('#b-resume');
      await t.waitFrames(3);
      await t.game('pause');
      // 2) In-play modeClockPaused (ball on LAYER.RAMP for 2.0 s) shifts surge2 + race + crowd equally
      const sPreRamp = await t.state();
      const bPre = sPreRamp.physics.balls[0];
      const horsesPreRamp = [...sPreRamp.mode.data.horses];
      await t.game('setState', {
        physics: { ...sPreRamp.physics, balls: [{ ...bPre, x: 460, y: 700, px: 460, py: 700, vx: 0, vy: 0, layer: LAYER.RAMP, held: null }] },
      });
      for (let i = 0; i < 12; i++) {
        // Re-anchor ball on ramp each 20 ticks (total 240 ticks = 2.0 s)
        const cur = await t.state();
        const cb = cur.physics.balls[0];
        await t.game('setState', {
          physics: { ...cur.physics, balls: [{ ...cb, x: 460, y: 700, px: 460, py: 700, vx: 0, vy: 0, layer: LAYER.RAMP, held: null }] },
        });
        await t.game('step', 20);
      }
      const sPostRamp = await t.state();
      const bPost = sPostRamp.physics.balls[0];
      await t.game('setState', {
        physics: { ...sPostRamp.physics, balls: [{ ...bPost, x: 250, y: 500, px: 250, py: 500, vx: 0, vy: 0, layer: LAYER.FIELD, held: { sw: -2, since: 0 } }] },
      });
      t.equal(sPostRamp.mode.data.horses, horsesPreRamp, 'ramp pause holds horse positions still for the entire 2.0 s pause');
      t.expect(Math.abs((sPostRamp.mode.data.surge2[0] - ps2) - 2.0) < 0.03, `ramp pause shifts surge2 by +2.0 s: ${(sPostRamp.mode.data.surge2[0] - ps2).toFixed(3)}`);
      // At old unshifted ps2 + 0.5 -> still normal (not surging yet); at shifted ps2 + 2.5 -> surging (DMD + crowd); at ps2 + 2.0 + surgeSecs + 0.5 -> normal again
      const atOld = await stepTo(ps2 + 0.5);
      assertNormal(atOld, 'after 2 s pause: unshifted surge2+0.5 stays normal');
      const atShifted = await stepTo(ps2 + 2.5);
      assertSurging(atShifted, 'after 2 s pause: shifted surge2+2.5 activates both DMD trail/level-3 and crowd boost');
      const atShiftedEnd = await stepTo(ps2 + 2.0 + DERBY.surgeSecs + 0.5);
      assertNormal(atShiftedEnd, 'after 2 s pause: shifted surge2 end returns cleanly to normal');

      await t.game('applySettings', { motion: 'full' });
      await t.game('resume');
    },
  },
];
