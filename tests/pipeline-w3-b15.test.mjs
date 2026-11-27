// Pipeline wave 3, batch W3-B15: W6-S5-07 articulated mechanical toy animation & anticipation cues
// (base-pivoted standup recoil, corner-anchored slingshot flex & plastic tilt, pendulum-damped spinner settle,
// plunger autoPull pre-cue + release rebound + cancel glide, saucer -5.5 mm Z drop-in + kickPrep rattle + launch pop,
// and interruptible 140 ms #callout choreography). Note: W6-S5-09 is already_done (verified by pipeline-w3-b10,
// desktop-layout, pipeline-w2-b13, pipeline-w2-b15).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, VAP, CX } from '../src/js/sim/table-spa-city.js';
import { BALL_R } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, nudge } from '../src/js/sim/rules.js';
import { TARGET_RECOIL, targetRecoilRad, SLING_FLEX, SPINNER_PENDULUM, PLUNGER_ANIM, SAUCER_ANIM } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b15', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed });
  await t.game('pause');
  await t.game('step', 241);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S5-07 (Node)
  {
    name: 'W6-S5-07 targetRecoilRad peaks at 9 deg (8-10 deg) with damped oscillation; rules.js emits {k:"autoPull"} 180 ms before autoPlunge and {k:"kickPrep"} 160 ms before saucer kickOut',
    node: true,
    async run(t) {
      // 1. Base-pivoted standup recoil curve
      t.expect(TARGET_RECOIL.deg >= 8 && TARGET_RECOIL.deg <= 10, 'standup recoil angle in 8-10 deg: ' + TARGET_RECOIL.deg);
      const r0 = targetRecoilRad(0), rPeak = targetRecoilRad(TARGET_RECOIL.snap), rOsc = targetRecoilRad(0.095), rEnd = targetRecoilRad(TARGET_RECOIL.dur + 0.01);
      t.equal(r0, 0, 'recoil starts at 0');
      t.expect(Math.abs(rPeak - TARGET_RECOIL.rad) < 1e-6, 'recoil peaks at exact TARGET_RECOIL.rad at 25 ms: ' + rPeak);
      t.expect(rOsc < 0 && Math.abs(rOsc) < TARGET_RECOIL.rad * 0.5, 'recoil exhibits damped spring rebound before settling: ' + rOsc);
      t.equal(rEnd, 0, 'recoil settles to 0 after 180 ms');

      // 2. autoLaunch() emits { k: 'autoPull', dur: 0.18, strength } 180 ms before autoPlunge()
      const G = createGame(T, { seed: 7 });
      newGame(G, { balls: 3, seed: 7 });
      G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = G.t + 30;
      const b0 = G.w.balls[0];
      b0.x = 242; b0.y = 40; b0.vx = 0; b0.vy = -1500;
      G.cues.length = 0;
      let autoPullAt = null, autoPullCue = null, plungeAt = null;
      for (let i = 0; i < 300; i++) {
        tick(G);
        for (const c of G.cues) {
          if (c.k === 'autoPull' && autoPullAt == null) { autoPullAt = G.t; autoPullCue = c; }
          if (c.k === 'sound' && c.name === 'plunger' && plungeAt == null) plungeAt = G.t;
        }
        G.cues.length = 0;
        if (autoPullAt != null && plungeAt != null) break;
      }
      t.expect(autoPullCue != null && plungeAt != null, 'autoPull and plunger fire both observed: ' + JSON.stringify({ autoPullAt, plungeAt }));
      const lead = plungeAt - autoPullAt;
      t.expect(Math.abs(lead - 0.18) < 0.02 && Math.abs(autoPullCue.dur - 0.18) < 0.01 && autoPullCue.strength > 0.7,
        'autoPull leads autoPlunge by ~180 ms with matching dur/strength: ' + JSON.stringify({ lead: +lead.toFixed(3), cue: autoPullCue }));

      // 3. holdThen() emits { k: 'kickPrep', ball, sw, x, y, dur } ~160 ms before kickOut() on both Vapors and Lock (and survives tilt)
      for (const holeName of ['vapors', 'lock']) {
        const H = createGame(T, { seed: 11 });
        newGame(H, { balls: 3, seed: 11 });
        H.ball.inLane = false; H.ball.launched = true; H.f.lockLit = false; H.f.locksLit = 0;
        const h = T.holes.find((q) => q.name === holeName), b = H.w.balls[0];
        b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0; b.held = { sw: h.sw, since: H.t };
        H.cues.length = 0;
        H.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
        let prepAt = null, prepCue = null, kickAt = null;
        for (let i = 0; i < 400; i++) {
          tick(H);
          for (const c of H.cues) {
            if (c.k === 'kickPrep' && prepAt == null) { prepAt = H.t; prepCue = c; }
            if (c.k === 'flash' && c.name === 'kick' && kickAt == null) kickAt = H.t;
          }
          H.cues.length = 0;
          if (prepAt != null && kickAt != null) break;
        }
        t.expect(prepCue != null && kickAt != null, holeName + ': kickPrep and kick flash both observed');
        const kpLead = kickAt - prepAt;
        t.expect(kpLead >= 0.14 && kpLead <= 0.18 && prepCue.sw === holeName && Math.abs(prepCue.x - h.x) < 1 && Math.abs(prepCue.y - h.y) < 1,
          holeName + ': kickPrep leads kick by 140-180 ms at exact hole coords: ' + JSON.stringify({ kpLead: +kpLead.toFixed(3), cue: prepCue }));
      }
      // Verify constants align with WF-4 spec
      t.expect(SLING_FLEX.bow >= 4 && SLING_FLEX.dur === 0.12, 'slingshot flex constants');
      t.expect(SPINNER_PENDULUM.gravity > 20 && SPINNER_PENDULUM.flutterDamp > 0, 'spinner pendulum constants');
      t.expect(PLUNGER_ANIM.autoDur === 0.18 && PLUNGER_ANIM.reboundDur === 0.12 && PLUNGER_ANIM.cancelDur === 0.09, 'plunger animation constants');
      t.expect(SAUCER_ANIM.drop === 5.5 && SAUCER_ANIM.popDur === 0.07, 'saucer drop-in and launch pop constants');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S5-07 (Browser)
  {
    name: 'W6-S5-07 3D: base-pivoted 9 deg standup recoil, corner-anchored slingshot rubber flex (0 end drift) + plastic tilt, pendulum-damped spinner vertical settle, plunger autoPull/rebound/cancel glide, saucer -5.5 mm Z drop-in + kickPrep rattle + launch pop, and 140 ms #callout entrance (all calm under reduced motion)',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);

      // 1. Base-pivoted 9 deg standup target recoil (bhFordyce recoils backward; bhSuperior stays 0; settles cleanly; 0 when reduced)
      const tg = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 700000); g.step(0);
        const rest = g.timingInfo().visual.targetRecoil;
        g.act('switch', 'bhFordyce', 'target'); g.step(1);
        g.act('clock', 700025); g.step(0);
        const peak = g.timingInfo().visual.targetRecoil;
        g.act('clock', 700095); g.step(0);
        const rebound = g.timingInfo().visual.targetRecoil;
        g.act('clock', 700220); g.step(0);
        const after = g.timingInfo().visual.targetRecoil;
        // Reduced motion -> 0 tilt
        g.applySettings({ motion: 'reduced' });
        g.act('clock', 701000); g.act('switch', 'bhFordyce', 'target'); g.step(1);
        g.act('clock', 701025); g.step(0);
        const red = g.timingInfo().visual.targetRecoil;
        g.applySettings({ motion: 'full' });
        return { rest, peak, rebound, after, red };
      });
      t.equal(tg.rest.bhFordyce, 0, 'target starts upright');
      t.expect(tg.peak.bhFordyce < -0.14 && tg.peak.bhFordyce > -0.18 && tg.peak.bhSuperior === 0,
        'bhFordyce recoils backward ~9 deg (-0.157 rad) while unhit bhSuperior stays 0: ' + JSON.stringify({ f: tg.peak.bhFordyce, s: tg.peak.bhSuperior }));
      t.expect(tg.rebound.bhFordyce > 0.01, 'target exhibits damped spring rebound before settling: ' + tg.rebound.bhFordyce);
      t.equal(tg.after.bhFordyce, 0, 'target settles back to upright 0');
      t.equal(tg.red.bhFordyce, 0, 'under reduced motion target stays rigid (0)');

      // 2. Corner-anchored slingshot rubber flex (midpoint bows >= 4.5 mm, endpoint drift === 0) + slingshot plastic tilt
      const sl = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 710000); g.step(0);
        const rest = g.timingInfo().visual;
        g.act('switch', 'slingL', 'sling', 100); g.step(1);
        g.act('clock', 710055); g.step(0);
        const peak = g.timingInfo().visual;
        g.act('clock', 710240); g.step(0);
        const after = g.timingInfo().visual;
        g.applySettings({ motion: 'reduced' });
        g.act('clock', 711000); g.act('switch', 'slingL', 'sling', 100); g.step(1);
        g.act('clock', 711055); g.step(0);
        const red = g.timingInfo().visual;
        g.applySettings({ motion: 'full' });
        return { rest: { f: rest.slingFlex, t: rest.slingTilt }, peak: { f: peak.slingFlex, t: peak.slingTilt }, after: { f: after.slingFlex, t: after.slingTilt }, red: { f: red.slingFlex, t: red.slingTilt } };
      });
      const flL = sl.peak.f.find((q) => q.side === 'L'), flR = sl.peak.f.find((q) => q.side === 'R');
      t.expect(flL.bow >= 4.5 && flL.endDrift === 0 && flR.bow === 0,
        'slingL rubber midpoint bows >= 4.5 mm with EXACT 0 endpoint drift while slingR stays 0: ' + JSON.stringify(sl.peak.f));
      t.expect(Math.abs(sl.peak.t[0]) > 0.02 && sl.peak.t[1] === 0,
        'slingL plastic tilts along kick normal while slingR stays 0: ' + JSON.stringify(sl.peak.t));
      t.expect(sl.after.f.every((q) => q.bow === 0) && sl.after.t.every((v) => v === 0),
        'slingshot rubber and plastic settle cleanly to 0: ' + JSON.stringify(sl.after));
      t.expect(sl.red.f.every((q) => q.bow === 0) && sl.red.t.every((v) => v === 0),
        'under reduced motion slingshot flex and tilt stay 0');

      // Capture screenshot of live standup recoil + slingshot flex
      await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 715000); g.step(0);
        g.act('switch', 'bhFordyce', 'target'); g.act('switch', 'slingL', 'sling', 100); g.step(1);
        g.act('clock', 715030); g.step(0);
      });
      await shot(t, 'w6-s5-07-target-sling-recoil');

      // 3. Pendulum-damped spinner settle: spins on hit, then settles cleanly vertical (0 mod 2pi, spinVel === 0)
      const sp = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 720000); g.step(0);
        g.act('switch', 'spinner', 'spinner', 36); g.step(1);
        g.act('clock', 720030); g.step(0);
        const fast = { a: g.timingInfo().visual.spinAngle, v: g.timingInfo().visual.spinVel };
        // Advance 3.5 s in 25 ms steps so pendulum gravity & flutter damping settle the plate
        let signChanges = 0, prevV = fast.v;
        for (let k = 1; k <= 140; k++) {
          g.act('clock', 720030 + k * 25); g.step(0);
          const v = g.timingInfo().visual.spinVel;
          if (prevV !== 0 && v !== 0 && Math.sign(v) !== Math.sign(prevV)) signChanges++;
          prevV = v;
        }
        const settled = { a: g.timingInfo().visual.spinAngle, v: g.timingInfo().visual.spinVel, signChanges };
        return { fast, settled };
      });
      t.expect(Math.abs(sp.fast.v) > 2, 'spinner spins briskly on hit: ' + JSON.stringify(sp.fast));
      t.expect(sp.settled.signChanges >= 1, 'spinner pendulum reverses at least once during damped settle: ' + JSON.stringify(sp.settled));
      t.equal([sp.settled.a, sp.settled.v], [0, 0], 'spinner settles cleanly vertical (angle=0, vel=0): ' + JSON.stringify(sp.settled));

      // 4. Plunger: autoPull pre-cue compresses spring ahead of autoPlunge, plungerHit rebounds, cancelPlunger glides back; rod never crosses y < 0
      const plRes = await t.page.evaluate(() => {
        const g = window.__game;
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.act('clock', 730000); g.step(0);
        // Trigger ball save -> autoLaunch schedules autoPull 0.72 s later, autoPlunge 0.90 s later
        const s0 = g.getState();
        g.setState({ ball: { inLane: false, launched: true, saveUntil: s0.t + 60 } });
        g.act('placeBall', 242, 40, 0, -1500);
        let autoPullPeak = 0, autoPullSqueeze = 1, autoPullMinRod = 999;
        for (let k = 0; k < 180; k++) {
          g.act('clock', 730000 + Math.round((k * 1000) / 120));
          g.step(1);
          const st = g.getState(), vi = g.timingInfo().visual, hw = g.hardwareInfo().plunger;
          if (st.physics.plunger.pull === 0 && st.physics.plunger.vel === 0 && vi.plungerVisPull > autoPullPeak) {
            autoPullPeak = vi.plungerVisPull;
            autoPullSqueeze = hw.squeeze;
            autoPullMinRod = Math.min(autoPullMinRod, hw.rod[0]);
          }
        }
        // Manual release rebound: pull via keyboard, release, step until plungerHit fires, then sample rebound at +25 ms
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.act('clock', 740000); g.step(0);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        for (let k = 0; k < 60; k++) { g.act('clock', 740000 + k * 8); g.step(1); }
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        let reboundPeak = 0, reboundMinRod = 999;
        for (let k = 0; k < 45; k++) {
          g.act('clock', 740500 + k * 8); g.step(1);
          const st = g.getState(), vi = g.timingInfo().visual, hw = g.hardwareInfo().plunger;
          if (st.physics.plunger.pull === 0 && !st.physics.plunger.holding && vi.plungerVisPull > reboundPeak) {
            reboundPeak = vi.plungerVisPull;
            reboundMinRod = Math.min(reboundMinRod, hw.rod[0]);
          }
        }
        // Cancel return glide: hold Space -> blur/cancelPlunger -> visual pull glides smoothly over 90 ms instead of snapping in 1 tick
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.act('clock', 750000); g.step(0);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        for (let k = 0; k < 50; k++) { g.act('clock', 750000 + k * 8); g.step(1); }
        const pulled = g.timingInfo().visual.plungerVisPull;
        // Cancel plunger via Esc -> pause calls plungerCancel, then resume/render with frozen clock steps
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        g.pause();
        g.act('clock', 750500); g.step(0);
        const cancelStart = g.timingInfo().visual.plungerVisPull;
        g.act('clock', 750535); g.step(0);
        const cancelMid = g.timingInfo().visual.plungerVisPull;
        g.act('clock', 750620); g.step(0);
        const cancelEnd = g.timingInfo().visual.plungerVisPull;
        return { autoPullPeak, autoPullSqueeze, autoPullMinRod, reboundPeak, reboundMinRod, pulled, cancelStart, cancelMid, cancelEnd };
      });
      t.expect(plRes.autoPullPeak > 15 && plRes.autoPullSqueeze < 0.8 && plRes.autoPullMinRod >= -0.01,
        'autoPull visibly draws plunger & compresses spring ahead of autoPlunge without crossing y<0: ' + JSON.stringify(plRes));
      t.expect(plRes.reboundPeak > 1 && plRes.reboundMinRod >= -0.01,
        'plungerHit triggers damped visual release rebound without crossing y<0: ' + JSON.stringify({ reboundPeak: plRes.reboundPeak, minRod: plRes.reboundMinRod }));
      t.expect(plRes.pulled > 10 && plRes.cancelMid > 1 && plRes.cancelMid < plRes.cancelStart && plRes.cancelEnd === 0,
        'cancelPlunger glides smoothly over 90 ms instead of 1-tick snap: ' + JSON.stringify({ pulled: plRes.pulled, start: plRes.cancelStart, mid: plRes.cancelMid, end: plRes.cancelEnd }));

      // 5. Saucer capture ease-in with -5.5 mm Z drop-in, kickPrep micro-rattle + rising under-cup glow, and 70 ms launch pop
      const scRes = await t.page.evaluate(([vapSw, lockSw]) => {
        const g = window.__game;
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.act('clock', 760000); g.step(0);
        g.setState({ ball: { inLane: false, saveUntil: 0 }, features: { lockLit: false, locksLit: 0 } });
        // Place ball in Arlington Lock saucer (0.6 s hold -> kickPrep at 0.44 s, kickOut at 0.60 s)
        const st = g.getState();
        st.physics.balls[0].x = 242.5; st.physics.balls[0].y = 740; st.physics.balls[0].vx = 0; st.physics.balls[0].vy = 0;
        st.physics.balls[0].held = { sw: lockSw, since: st.t };
        g.setState({ physics: st.physics });
        g.act('switch', 'lock', 'hole');
        g.act('clock', 760000); g.step(1);
        const atCapture = g.timingInfo().visual.balls[0];
        g.act('clock', 760100); g.step(0);
        const dropped = g.timingInfo().visual.balls[0];
        // Step through hold to catch kickPrep rattle + saucer under-cup glow, then launch pop on kickOut
        let rattleMax = 0, peakLockGlow = 0, peakPopZ = 0;
        for (let k = 1; k <= 120; k++) {
          g.act('clock', 760100 + Math.round((k * 1000) / 120));
          g.step(1);
          const vi = g.timingInfo().visual;
          const b = vi.balls[0];
          if (b && b.held) {
            rattleMax = Math.max(rattleMax, Math.hypot(b.x - 242.5, b.y - 740));
            peakLockGlow = Math.max(peakLockGlow, vi.holeGlow.lock || 0);
          } else if (b && !b.held) {
            peakPopZ = Math.max(peakPopZ, b.z);
          }
        }
        return { atCapture, dropped, rattleMax: +rattleMax.toFixed(3), peakLockGlow: +peakLockGlow.toFixed(3), peakPopZ: +peakPopZ.toFixed(2) };
      }, [T.sw.vapors, T.sw.lock]);
      t.expect(scRes.dropped.z <= BALL_R - SAUCER_ANIM.drop + 0.1 && scRes.dropped.z >= BALL_R - SAUCER_ANIM.drop - 0.1,
        'held saucer ball drops -5.5 mm to z = 8.0 mm inside recessed cup: ' + JSON.stringify({ capture: scRes.atCapture, dropped: scRes.dropped }));
      t.expect(scRes.rattleMax > 0.35 && scRes.peakLockGlow > 0.4,
        'kickPrep triggers micro-rattle (>0.35 mm) and rising saucer under-cup glow (>0.4): ' + JSON.stringify({ rattleMax: scRes.rattleMax, glow: scRes.peakLockGlow }));
      t.expect(scRes.peakPopZ > BALL_R + 2.0,
        'saucer kickOut delivers 70 ms launch pop hop above playfield (z > 15.5 mm): ' + scRes.peakPopZ);

      // Capture screenshot of saucer drop-in / kickPrep glow on Vapors
      await t.page.evaluate((vapSw) => {
        const g = window.__game;
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.setState({ ball: { inLane: false, saveUntil: 0 } });
        const st = g.getState();
        st.physics.balls[0].x = 138; st.physics.balls[0].y = 585; st.physics.balls[0].vx = 0; st.physics.balls[0].vy = 0;
        st.physics.balls[0].held = { sw: vapSw, since: st.t };
        g.setState({ physics: st.physics });
        g.act('switch', 'vapors', 'hole');
        g.act('clock', 770000); g.step(1);
        g.act('clock', 770120); g.step(0);
      }, T.sw.vapors);
      await shot(t, 'w6-s5-07-saucer-dropin');

      // 6. Interruptible 140 ms #callout entrance choreography (instant under reduced motion)
      const coAnim = await t.page.evaluate(() => {
        const g = window.__game;
        g.applySettings({ motion: 'full', callouts: true });
        g.act('clock', 780000);
        g.act('switch', 'bhSuperior', 'target'); g.step(1);
        const el = document.getElementById('callout');
        const fullCs = getComputedStyle(el);
        const full = { hidden: el.hidden, anim: fullCs.animationName, dur: fullCs.animationDuration };
        g.applySettings({ motion: 'reduced' });
        const redCs = getComputedStyle(el);
        const red = { anim: redCs.animationName };
        g.applySettings({ motion: 'full' });
        return { full, red };
      });
      t.equal([coAnim.full.hidden, coAnim.full.anim, coAnim.full.dur], [false, 'callout-in', '0.14s'],
        '#callout runs interruptible 140 ms callout-in choreography');
      t.equal(coAnim.red.anim, 'none', '#callout entrance disabled under reduced motion');

      await t.game('act', 'clock', null);
    },
  },
];
