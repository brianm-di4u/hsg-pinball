// Pipeline wave 3, batch W3-B09: VFX readability, restraint, curves, bursts & tracking (W4-S3-04, W4-S3-01 already_done, W4-S3-02, W4-S3-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, VAP, CX } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick } from '../src/js/sim/rules.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { snapOut, snapFade } from '../src/js/gfx/view2d.js';
import { SPARK_MAX, HIGHLIGHT, HALO_SCALE } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b09', t.viewport);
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
  // ---------------------------------------------------------------------------------------------- W4-S3-04
  {
    name: 'W4-S3-04 view3d.js shares one singleton softTexture() and draw()/nameFlash() use allocation-free reverse loops (zero fx.filter or array-copy reverse)',
    node: true,
    async run(t) {
      const src = read('src', 'js', 'gfx', 'view3d.js');
      const softCalls = src.match(/softTexture\(/g) || [];
      t.equal(softCalls.length, 2, 'softTexture() is defined once and called once as a singleton (got ' + softCalls.length + ')');
      const drawAt = src.indexOf('    draw(G, alpha, lampOn, interp, o) {');
      const drawBody = src.slice(drawAt, src.indexOf('\n  return view;\n', drawAt));
      t.expect(drawAt > 0 && drawBody.length > 5000, 'located view3d draw() body');
      t.equal(drawBody.match(/\.filter\s*\(|\[\.\.\.fx\]|Object\.entries\s*\(/g), null, 'draw() contains zero .filter(), [...fx], or Object.entries() allocations');
      const nfAt = src.indexOf('function nameFlash(');
      const nfBody = src.slice(nfAt, src.indexOf('\n  }\n', nfAt) + 4);
      t.equal(nfBody.match(/\[\.\.\.fx\]|\.reverse\s*\(/g), null, 'nameFlash() uses allocation-free reverse scan (no [...fx].reverse())');
    },
  },
  {
    name: 'W4-S3-04 dirty-checked lampInst/halo/rim GPU uploads skip redundant uploads on steady frames and upload immediately on lamp or tier change',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('applySettings', { motion: 'reduced', litRim: true });
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);
      const steady = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 600000); g.step(0);
        const u0 = g.vfxInfo().uploads;
        for (let k = 1; k <= 8; k++) { g.act('clock', 600000 + k * 50); g.step(0); }
        const u1 = g.vfxInfo().uploads;
        return { u0, u1 };
      });
      t.expect(steady.u0.lamps > 0 && steady.u0.halos > 0 && steady.u0.rims > 0, 'initial frame uploaded lamps/halos/rims: ' + JSON.stringify(steady.u0));
      t.equal(steady.u1, steady.u0, '8 consecutive steady frames trigger ZERO redundant lamp, halo, or rim GPU uploads: ' + JSON.stringify(steady));

      // Changing a lamp state (bathhouse row hit) uploads only the changed mesh(es), and switching High -> Low uploads new LDR gains immediately
      await t.game('setState', { features: { row: [1, 0, 0, 0, 0, 0, 0, 0] } });
      await t.page.evaluate(() => { window.__game.act('clock', 600500); window.__game.step(0); });
      const uRow = (await t.game('vfxInfo')).uploads;
      t.expect(uRow.lamps > steady.u1.lamps && uRow.lamps < steady.u1.lamps + 5, 'changing one row lamp uploads only its shape mesh (' + (uRow.lamps - steady.u1.lamps) + ' mesh(es))');
      t.expect(uRow.halos > steady.u1.halos, 'halos uploaded for changed lamp');
      t.expect(uRow.rims > steady.u1.rims, 'rims uploaded for changed lamp');

      // Steady again after the change -> zero uploads
      const uRowHold = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600600); g.step(0); g.act('clock', 600700); g.step(0); return g.vfxInfo().uploads; });
      t.equal(uRowHold, uRow, 'steady frames after lamp change trigger zero uploads');

      // Switching to Low tier recalculates LDR gains (0.08..0.95) and uploads cleanly
      await t.game('act', 'tier', 'low');
      await t.waitFrames(4);
      const uLow = (await t.game('vfxInfo')).uploads;
      t.expect(uLow.lamps > uRowHold.lamps, 'switching High -> Low uploads LDR lamp gains');
      const lowLvl = await t.game('act', 'lampLevel', 'bhSuperior');
      t.expect(Math.abs(lowLvl - 0.95) < 0.02, 'Low tier lit lamp uploads at LDR 0.95: ' + lowLvl);
      await t.game('act', 'clock', null);
      await t.game('applySettings', { motion: 'full', litRim: false });
      await t.game('act', 'tier', s0.tier);
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S3-02
  {
    name: 'W4-S3-02 snapOut/snapFade follow G07-P04 non-linear snap-out + decelerating settle and saucer/scoop kicks emit exact hole coordinates',
    node: true,
    async run(t) {
      t.equal([snapOut(0), snapOut(1)], [0, 1], 'snapOut spans [0, 1]');
      t.expect(snapOut(0.16) >= 0.89 && snapOut(0.16) <= 0.91, 'snapOut hits ~90% peak in the first 16% (~29-32 ms): ' + snapOut(0.16).toFixed(3));
      t.expect(snapOut(0.5) > snapOut(0.16) && snapOut(0.5) < 1, 'snapOut decelerates through hang-settle: ' + snapOut(0.5).toFixed(3));
      t.expect(snapOut(0.9) - snapOut(0.5) < 0.05, 'tail settles gently rather than expanding linearly');
      t.equal([snapFade(0), snapFade(1)], [1, 0], 'snapFade peaks on Frame 1 (1.0) and settles to 0');
      t.expect(snapFade(0.5) < 0.3 && snapFade(0.5) > 0.1, 'snapFade uses non-linear power decay (not linear 0.5): ' + snapFade(0.5).toFixed(3));
      t.equal(SPARK_MAX, 48, 'pooled burst spark cap is 48');

      // Verify rules.js saucer/scoop kick emits exact hole coordinates (not defaulting to CX, 600)
      for (const holeName of ['vapors', 'lock']) {
        const G = createGame(T, { seed: 7 });
        newGame(G, { balls: 3, seed: 7 });
        G.ball.inLane = false; G.ball.launched = true; G.f.lockLit = false; G.f.locksLit = 0;
        const h = T.holes.find((q) => q.name === holeName), b = G.w.balls[0];
        b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0; b.held = { sw: h.sw, since: G.t };
        G.cues.length = 0;
        G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
        let kickCue = null;
        for (let i = 0; i < 360 && !kickCue; i++) {
          tick(G);
          kickCue = G.cues.find((c) => c.k === 'flash' && c.name === 'kick');
          G.cues.length = 0;
        }
        t.expect(!!kickCue, holeName + ': saucer kick flash cue fired');
        t.expect(Math.abs(kickCue.x - h.x) < 1 && Math.abs(kickCue.y - h.y) < 1 && kickCue.hole === holeName,
          holeName + ': kick cue carries exact hole coords (' + kickCue.x + ',' + kickCue.y + ', ' + kickCue.hole + ') instead of (CX,600)');
      }
    },
  },
  {
    name: 'W4-S3-02 3D snap-out bumper rings, exact flashAt (targets/saucer/kickback), pooled <=48 sparks (off when reduced), immediate 6-10 steam puffs with alpha fade, and 2D hit VFX parity',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);

      // 1. Bumper hit: snap-out ring reaches >= 90% expansion by 30 ms (zero 90 ms freeze), force-respawns 6-10 steam particles immediately, and spawns Tier 2 sparks
      const bump = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 610000); g.step(0);
        const before = g.vfxInfo();
        g.act('switch', 'bumper2', 'bumper', 260);
        g.step(1);
        const at0 = g.vfxInfo();
        g.act('clock', 610030); g.step(0);
        const at30 = g.vfxInfo();
        g.act('clock', 610130); g.step(0);
        const at130 = g.vfxInfo();
        g.act('clock', 610250); g.step(0);
        const at250 = g.vfxInfo();
        return { before, at0, at30, at130, at250 };
      });
      const r0 = bump.at0.bumperRings[1], r30 = bump.at30.bumperRings[1], r130 = bump.at130.bumperRings[1], r250 = bump.at250.bumperRings[1];
      t.expect(r30.scale - r0.scale > 0.9 && r130.scale - r30.scale < 0.25,
        'bumper ring snaps out rapidly by 30 ms (zero 90 ms freeze) then settles: ' + JSON.stringify([r0, r30, r130]));
      t.expect(r0.opacity > 0.7 && r130.opacity < r0.opacity * 0.25 && r250.opacity === 0,
        'bumper ring opacity decays non-linearly to 0: ' + JSON.stringify([r0.opacity, r130.opacity, r250.opacity]));
      const puffed = bump.at0.steamPuffs - bump.before.steamPuffs;
      t.expect(puffed >= 6 && puffed <= 10, 'single bumper hit immediately force-respawns 6-10 steam particles (got ' + puffed + ')');
      t.expect(bump.at0.steamFresh[1] >= 6, 'bumper 2 has >= 6 fresh steam particles on site: ' + JSON.stringify(bump.at0.steamFresh));
      t.expect(bump.at0.steamFadeRange[0] < 0.25 && bump.at0.steamFadeRange[1] > 0.9,
        'steam particles carry per-particle alpha fade-in/out: ' + JSON.stringify(bump.at0.steamFadeRange));
      t.expect(bump.at0.sparks.active >= 6 && bump.at0.sparks.visible, 'Tier 2 bumper hit spawns visible pooled sparks: ' + JSON.stringify(bump.at0.sparks));

      // 2. Exact flashAt() on target midpoint, Vapors scoop kick, and outlane kickback (never CX, 600)
      const bhSeg = T.segs.find((s) => s.name === 'bhFordyce');
      const bhMid = [(bhSeg.ax + bhSeg.bx) / 2, (bhSeg.ay + bhSeg.by) / 2];
      const bhFlash = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 620000); g.step(0);
        g.act('switch', 'bhFordyce', 'target'); g.step(1);
        return g.hardwareInfo().flash.lights[0];
      });
      t.expect(bhFlash && Math.abs(bhFlash[0] - bhMid[0]) < 3 && Math.abs(bhFlash[1] - bhMid[1]) < 3,
        'bhFordyce flasher lands on exact target midpoint ' + bhMid.map(Math.round) + ', got ' + JSON.stringify(bhFlash));

      const vapFlash = await t.page.evaluate(([vapSw, vx, vy]) => {
        const g = window.__game;
        g.act('clock', 625000);
        g.setState({ ball: { inLane: false, saveUntil: 0 } });
        const st = g.getState();
        st.physics.balls[0].x = vx; st.physics.balls[0].y = vy; st.physics.balls[0].vx = 0; st.physics.balls[0].vy = 0;
        st.physics.balls[0].held = { sw: vapSw, since: st.t };
        g.setState({ physics: st.physics });
        g.act('switch', 'vapors', 'hole');
        // Step until kick flasher fires on Vapors
        for (let k = 0; k < 320; k++) {
          g.step(1);
          const fl = g.hardwareInfo().flash.lights;
          if (fl.length && Math.abs(fl[0][0] - vx) < 4 && Math.abs(fl[0][1] - vy) < 4) return fl[0];
        }
        return g.hardwareInfo().flash.lights[0] || null;
      }, [T.sw.vapors, VAP.x, VAP.y]);
      t.expect(vapFlash && Math.abs(vapFlash[0] - VAP.x) < 4 && Math.abs(vapFlash[1] - VAP.y) < 4,
        `Vapors scoop kick flashes at exact Vapors coords (${VAP.x}, ${VAP.y}), not (CX, 600): ` + JSON.stringify(vapFlash));

      // 3. Burst emitter scales across Tier 3 payoffs (boil/jackpot/skill), stays <= 48 under spam, and turns off under reducedMotion
      const burstCheck = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 630000);
        g.setState({ ball: { inLane: false, saveUntil: 0 }, features: { springTemp: 142, boilUntil: 0 } });
        for (let k = 0; k < 12; k++) { g.act('switch', 'bumper' + ((k % 3) + 1), 'bumper', 200); g.act('switch', 'slingL', 'sling', 100); g.step(1); }
        const peak = g.vfxInfo().sparks;
        g.applySettings({ motion: 'reduced' });
        g.act('clock', 630050); g.step(0);
        const red = g.vfxInfo().sparks;
        g.applySettings({ motion: 'full' });
        return { peak, red };
      });
      t.expect(burstCheck.peak.active > 16 && burstCheck.peak.active <= SPARK_MAX && burstCheck.peak.visible,
        'pooled sparks cap strictly <= 48 under rapid hits + Boil payoff: ' + JSON.stringify(burstCheck.peak));
      t.equal([burstCheck.red.active, burstCheck.red.visible], [0, false], 'sparks are completely off under reducedMotion');

      // 4. 2D fallback mirrors crisp snap-out rings/flashes from opts.effects (and disables expanding rings when reduced)
      await t.game('act', 'tier', '2d');
      await t.waitFrames(4);
      const v2 = await t.page.evaluate(() => {
        const g = window.__game, c = document.getElementById('c2d'), ctx = c.getContext('2d');
        const patch = () => {
          const r = c.getBoundingClientRect(), k = c.width / r.width, p = g.viewScreen(150, 878);
          const x = Math.max(0, Math.round(p[0] * k) - 30), y = Math.max(0, Math.round(p[1] * k) - 30);
          return Array.from(ctx.getImageData(x, y, 60, 60).data);
        };
        g.act('clock', 640000); g.step(0);
        const quiet = patch(), qInfo = g.vfxInfo();
        g.act('switch', 'bumper1', 'bumper', 150); g.step(1);
        g.act('clock', 640025); g.step(0);
        const hit = patch(), hInfo = g.vfxInfo();
        let diff = 0; for (let i = 0; i < quiet.length; i += 4) if (Math.abs(hit[i] - quiet[i]) + Math.abs(hit[i + 1] - quiet[i + 1]) + Math.abs(hit[i + 2] - quiet[i + 2]) > 24) diff++;
        g.applySettings({ motion: 'reduced' });
        g.act('clock', 640035); g.step(0);
        const redInfo = g.vfxInfo();
        g.applySettings({ motion: 'full' });
        return { qInfo, hInfo, redInfo, diff };
      });
      t.equal(v2.qInfo.active, 0, '2D quiet state has 0 active VFX');
      t.expect(v2.hInfo.active >= 1 && v2.hInfo.rings >= 1 && v2.diff >= 25,
        '2D fallback renders crisp snap-out hit ring/flash on bumper1: ' + JSON.stringify({ info: v2.hInfo, diffPx: v2.diff }));
      t.equal(v2.redInfo.rings, 0, '2D fallback suppresses expanding rings under reducedMotion');

      // Capture 2D hit VFX screenshot for visual inspection
      await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 645000); g.step(0);
        g.act('switch', 'bumper1', 'bumper', 200); g.act('switch', 'bumper2', 'bumper', 200); g.step(1);
        g.act('clock', 645025); g.step(0);
      });
      await shot(t, 'w3-b09-2d-hit-vfx');

      await t.game('act', 'clock', null);
      await t.game('act', 'tier', s0.tier);
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S3-03
  {
    name: 'W4-S3-03 ring-buffer constants, dense halo tightening (1.55x), and CD-WF4-03 5-shape colorblind lamp taxonomy + red shootAgain star preserved',
    node: true,
    async run(t) {
      t.equal(HIGHLIGHT.trailGhosts, 6, 'ball trail uses a 6-sample position ring buffer');
      t.equal([HIGHLIGHT.rimSingle, HIGHLIGHT.rimThreat, HIGHLIGHT.rimUpper], ['#fff1d0', '#ffd080', '#cfe4ff'],
        'ball highlight defines single, lowest-Y threat (#ffd080), and upper (#cfe4ff) rim tints');
      t.equal([HALO_SCALE.base, HALO_SCALE.dense], [2.05, 1.55], 'dense Vapors/mode-arc halos tightened from 2.05x to 1.55x');

      // CD-WF4-03: preserve 5-shape colorblind insert taxonomy and red center shootAgain star
      const lamps = buildLamps();
      const shapes = [...new Set(lamps.map((l) => l.shape))].sort();
      t.equal(shapes, ['arrow', 'circle', 'rect', 'star', 'triangle'], 'lamps.js preserves exact 5-shape colorblind taxonomy');
      const sa = lamps.find((l) => l.name === 'shootAgain');
      t.expect(!!sa && sa.shape === 'star' && sa.color === '#ff4a3d' && sa.x === CX && sa.y === 178,
        'shootAgain remains a red center star at (CX, 178): ' + JSON.stringify(sa));
      t.equal(lamps.filter((l) => l.group === 'modes' && l.shape === 'circle').length, 6, '6 circular mode lamps preserved');
      t.equal(lamps.filter((l) => l.group === 'temp' && l.shape === 'rect').length, 5, '5 rectangular temp lamps preserved');
      t.equal(lamps.filter((l) => l.group === 'kick' && l.shape === 'star').length, 2, '2 star kickback lamps preserved');
    },
  },
  {
    name: 'W4-S3-03 6-sample world-position trail ring buffer (no wall-clipping velocity extrapolation, clears on saucer capture), multiball lowest-Y #ffd080 vs #cfe4ff rim tint (3D & 2D), and 1.55x dense halos',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('applySettings', { motion: 'full', ballGlow: true });
      await t.game('act', 'tier', 'high');
      await t.waitFrames(4);

      // 1. Dense halo scale verification (Vapors + mode arc + clusters tightened to 1.55x vs 2.05x base)
      const halos = (await t.game('vfxInfo')).haloScales;
      for (const name of ['mode0', 'mode1', 'mode2', 'mode3', 'mode4', 'mode5', 'arrowVapors', 'extraBall', 'grandSoak', 'wizard']) {
        t.equal(halos[name], 1.55, name + ' halo scale tightened to 1.55x');
      }
      t.equal(halos.arrowRamp, 2.05, 'non-dense shot arrow keeps 2.05x halo scale');

      // 2. 3D 6-sample position ring buffer:
      //    (a) Fresh teleport with high velocity -> 0 ghosts (proves no velocity extrapolation!)
      //    (b) Rolling 7 ticks upward (+Y) -> 6 ghosts strictly behind the ball (all ghost.y < ball.y)
      //    (c) Abrupt velocity reversal (simulating a wall bounce: vy = -1600) -> existing ghosts remain on pre-bounce path (ghost.y < ball.y, NEVER projected ahead at y > ball.y!)
      //    (d) Saucer capture (held set) -> immediately clears trail to 0 ghosts
      const tr3d = await t.page.evaluate((vapSw) => {
        const g = window.__game;
        g.act('clock', 650000);
        g.setState({ ball: { inLane: false, saveUntil: 0 } });
        g.act('placeBall', 254, 420, 0, 1800); g.step(0);
        const onSpawn = g.highlight();
        for (let k = 0; k < 7; k++) g.step(1);
        const afterRoll = g.highlight();
        const bRoll = g.getState().physics.balls[0];
        // Simulate an instantaneous bounce off a horizontal wall above the ball (flip vy -> -1800, same ball id & position)
        const st = g.getState();
        st.physics.balls[0].vy = -1800;
        g.setState({ physics: st.physics });
        g.step(0);
        const afterBounce = g.highlight();
        // Saucer capture clears trail immediately
        const st2 = g.getState();
        st2.physics.balls[0].held = { sw: vapSw, since: st2.t };
        g.setState({ physics: st2.physics });
        g.step(0);
        const onCapture = g.highlight();
        return { onSpawn, afterRoll, bRollY: bRoll.y, afterBounce, onCapture };
      }, T.sw.vapors);

      t.equal(tr3d.onSpawn.ghosts, 0, '3D freshly teleported fast ball has 0 ghosts (no velocity extrapolation)');
      t.equal(tr3d.afterRoll.ghosts, 6, '3D rolling ball builds 6 position-history trail ghosts');
      const rollPts = tr3d.afterRoll.trailPts[0] || [];
      t.equal(rollPts.length, 6, '3D reports 6 trail world coordinates');
      t.expect(rollPts.every((pt) => pt[1] < tr3d.bRollY), '3D trail ghosts lie strictly along prior upward path (all y < ball.y): ' + JSON.stringify(rollPts));
      const bouncePts = tr3d.afterBounce.trailPts[0] || [];
      t.equal(bouncePts.length, 6, '3D keeps 6 historical trail points on bounce frame');
      t.expect(bouncePts.every((pt) => pt[1] < tr3d.bRollY),
        '3D after bounce velocity flip (vy=-1800), trail stays behind pre-bounce path instead of clipping through wall at y > ball.y: ' + JSON.stringify(bouncePts));
      t.equal(tr3d.onCapture.ghosts, 0, '3D saucer capture immediately clears trail ring buffer to 0 ghosts');

      // 3. 3D Multiball rim priority tint: single=#fff1d0, 2+ balls => lowest-Y=#ffd080, upper=#cfe4ff (and dynamically swaps when Y order swaps!)
      const mb3d = await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 660000);
        g.act('clearBalls');
        g.setState({ ball: { inLane: false, saveUntil: 0 } });
        g.act('placeBall', 254, 420, 0, 0); g.step(0);
        const single = g.highlight().rimColors;
        const st = g.getState();
        const b0 = st.physics.balls[0];
        b0.x = 200; b0.y = 260; b0.vx = 120; b0.vy = 1600; b0.held = null;
        st.physics.balls.push({ ...b0, id: b0.id + 1, x: 310, y: 620, vx: -150, vy: 1500, held: null });
        g.setState({ physics: st.physics });
        for (let k = 0; k < 7; k++) g.step(1);
        const pairA = g.highlight();
        // Swap which ball is lower Y: b0 moves high (640), b1 moves low (240)
        const st2 = g.getState();
        st2.physics.balls[0].y = 640; st2.physics.balls[1].y = 240;
        g.setState({ physics: st2.physics });
        g.step(0);
        const pairB = g.highlight();
        return { single, pairA, pairB };
      });
      t.equal(mb3d.single, ['#fff1d0'], '3D single ball uses warm #fff1d0 rim');
      t.equal(mb3d.pairA.rimColors, ['#ffd080', '#cfe4ff'], '3D multiball tints lowest-Y ball #ffd080 and upper ball #cfe4ff');
      t.equal(mb3d.pairB.rimColors, ['#cfe4ff', '#ffd080'], '3D multiball threat rim #ffd080 dynamically follows new lowest-Y ball');

      // Capture 3D screenshots: (a) multiball trails & threat rim, (b) bumper hit sparks + steam burst + Vapors/mode-arc halos
      await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 665000);
        const st = g.getState();
        st.physics.balls[0].x = 200; st.physics.balls[0].y = 270; st.physics.balls[0].vx = 350; st.physics.balls[0].vy = 1800;
        st.physics.balls[1].x = 320; st.physics.balls[1].y = 580; st.physics.balls[1].vx = -300; st.physics.balls[1].vy = 1700;
        g.setState({ physics: st.physics });
        for (let k = 0; k < 8; k++) g.step(1);
      });
      await shot(t, 'w3-b09-3d-multiball-trails');

      await t.page.evaluate(() => {
        const g = window.__game;
        g.act('clock', 670000); g.step(0);
        g.act('switch', 'bumper1', 'bumper', 280);
        g.act('switch', 'bumper2', 'bumper', 280);
        g.step(1);
        g.act('clock', 670028); g.step(0);
      });
      await shot(t, 'w3-b09-3d-bumper-burst');

      // 4. 2D fallback parity: 6-sample position ring buffer + bounce non-clipping + multiball #ffd080/#cfe4ff rim tint
      await t.game('act', 'tier', '2d');
      await t.waitFrames(4);
      const tr2d = await t.page.evaluate((vapSw) => {
        const g = window.__game;
        g.act('clock', 675000);
        g.act('clearBalls');
        g.act('placeBall', 254, 420, 0, 1800); g.step(0);
        const onSpawn = g.highlight();
        for (let k = 0; k < 7; k++) g.step(1);
        const afterRoll = g.highlight();
        const bRollY = g.getState().physics.balls[0].y;
        const st = g.getState();
        st.physics.balls[0].vy = -1800;
        g.setState({ physics: st.physics });
        g.step(0);
        const afterBounce = g.highlight();
        const st2 = g.getState();
        st2.physics.balls[0].y = 260; st2.physics.balls[0].vy = 0; st2.physics.balls[0].held = null;
        st2.physics.balls.push({ ...st2.physics.balls[0], id: st2.physics.balls[0].id + 1, x: 310, y: 620, held: null });
        g.setState({ physics: st2.physics });
        g.step(0);
        const pairA = g.highlight().rimColors;
        const st3 = g.getState();
        st3.physics.balls[0].held = { sw: vapSw, since: st3.t };
        st3.physics.balls.length = 1;
        g.setState({ physics: st3.physics });
        g.step(0);
        const onCapture = g.highlight();
        return { onSpawn, afterRoll, bRollY, afterBounce, pairA, onCapture };
      }, T.sw.vapors);

      t.equal(tr2d.onSpawn.ghosts, 0, '2D freshly teleported fast ball has 0 ghosts');
      t.equal(tr2d.afterRoll.ghosts, 6, '2D rolling ball builds 6 position-history trail ghosts');
      t.expect((tr2d.afterBounce.trailPts[0] || []).every((pt) => pt[1] < tr2d.bRollY),
        '2D bounce velocity flip preserves pre-bounce trail without wall clipping');
      t.equal(tr2d.pairA, ['#ffd080', '#cfe4ff'], '2D multiball tints lowest-Y ball #ffd080 and upper ball #cfe4ff');
      t.equal(tr2d.onCapture.ghosts, 0, '2D saucer capture clears trail');

      await t.game('act', 'clock', null);
      await t.game('applySettings', { ballGlow: s0.settings.ballGlow });
      await t.game('act', 'tier', s0.tier);
    },
  },
];
