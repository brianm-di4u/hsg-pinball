// Dec 12 Wave 2, Batch W2-B08:
// - W1-S4-02 (merged W1-S2-08, W1-S3-06, CD-WF1-11): bound Arlington mode assist to one at a time,
//   recharge on qualifying native advance, preserve across held drain and Continue, align lockCounts /
//   arrowLock / wantedShots / Help, and keep physical locks, rescue, Raid Phase 2, and Valley independent.
// - W1-S1-09 (merged W2-S5-08): restore both Arlington approach windows (lock roll >= 0.06, lock cradle >= 0.06)
//   without breaking strict shot floors, KEEP list, containment, or balance gates; regenerate bot AIM.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES, ROW_AIM } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, lockCounts, heldFrom } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW } from '../src/js/sim/lamps.js';
import { wantedShots, createBot, AIM } from '../src/js/sim/bot.js';
import { createWorld, addBall, step as simStep, TICK } from '../src/js/sim/physics.js';
import { aimWindows } from '../tools/shot-map.mjs';
import { validateMakes, windowVerdict } from '../tools/balance.mjs';

const T = compileTable(spec);
const L = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const TIMES = Array.from({ length: 120 }, (_, i) => i / 60);
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const run = (G, s) => { for (let i = 0; i < Math.round(s / TICK); i++) tick(G); };

function inPlay(seed = 51) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  G.f.locksLit = 0;
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
function hit(G, name, speed = 1200) {
  const b = G.w.balls[0];
  G.w.events.push({ t: 'hit', sw: T.sw[name], speed, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}
function nativeShot(G, id) {
  if (id === 'soak' || id === 'raid') hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]);
  else if (id === 'derby' || id === 'tower') hit(G, 'rampMade');
  else if (id === 'tub') hit(G, G.mode.data.want === 'L' ? 'orbitTop' : 'rampMade');
  else if (id === 'coaster') hit(G, 'orbitTop');
}

const CAP_DIR = process.env.HSG_WORKSPACE
  ? path.join(process.env.HSG_WORKSPACE, '_game_pipeline', 'runs', 'hsg-pinball-deep-1212', 'wf-7', 'W2-B08')
  : null;

export const tests = [
  {
    name: 'W1-S4-02 bounded Arlington assist across all 6 modes: first assist works, repeated center hits cannot finish any mode, non-qualifying hits never recharge, native shot restores assist, and lockCounts/arrowLock/wantedShots stay synchronized',
    node: true,
    async run(t) {
      for (const [idx, M] of MODES.entries()) {
        const G = inPlay(400 + idx);
        api.startMode(G, idx);
        run(G, 2.4);
        G.lampShow = null;
        G.cues.length = 0;

        // Fresh mode: assist available, arrowLock lit (steady 1 in reduced), wantedShots includes 'lock'
        t.equal(lockCounts(G.mode), true, `${M.id}: fresh mode has Arlington assist ready`);
        t.equal([peak(G, 'arrowLock'), least(G, 'arrowLock', true)], [1, 1], `${M.id}: arrowLock lit before assist (full + reduced)`);
        t.expect(wantedShots(G).includes('lock'), `${M.id}: wantedShots includes lock while assist ready: ${JSON.stringify(wantedShots(G))}`);

        // 1st Arlington hit advances mode and spends assist
        const p0 = G.mode.progress, s0 = G.player.score;
        sink(G, 'lock');
        const p1 = G.mode.progress;
        const delta1 = G.player.score - s0;
        t.expect(p1 > p0, `${M.id}: 1st Arlington assist advances progress (${p0} -> ${p1})`);
        if (M.id === 'derby') t.equal(p1, 36, 'derby: 1st Arlington assist keeps double advance (+36%)');
        t.expect(delta1 > 2500, `${M.id}: 1st Arlington assist pays mode points (${delta1})`);
        t.equal(G.mode.data.lockAssist, false, `${M.id}: 1st assist spends lockAssist`);
        t.equal(lockCounts(G.mode), false, `${M.id}: lockCounts turns false when spent`);
        t.equal([peak(G, 'arrowLock'), peak(G, 'arrowLock', true)], [IDLE_ARROW, IDLE_ARROW], `${M.id}: arrowLock returns to IDLE_ARROW once spent`);
        t.expect(!wantedShots(G).includes('lock'), `${M.id}: wantedShots drops lock once spent: ${JSON.stringify(wantedShots(G))}`);

        // Repeated center-only hits cannot advance or win any mode
        for (let k = 0; k < 5; k++) {
          G.cues.length = 0;
          const sb = G.player.score;
          sink(G, 'lock');
          t.expect(G.mode && G.mode.id === M.id, `${M.id}: center-only hit #${k + 2} cannot finish mode`);
          t.equal(G.mode.progress, p1, `${M.id}: center-only hit #${k + 2} adds 0 progress`);
          t.equal(G.mode.phase, 1, `${M.id}: center-only hit #${k + 2} stays in phase 1`);
          t.equal(G.player.score - sb, 2500, `${M.id}: spent center hit pays only 2,500 base saucer`);
          t.expect(!G.cues.some((c) => c.k === 'sound' && c.name === 'modeHit'), `${M.id}: spent center hit plays no modeHit`);
        }

        // Non-qualifying shots do NOT restore assist
        if (M.id === 'soak' || M.id === 'raid') {
          const unlit = BATHHOUSES.findIndex((_, bIdx) => !G.mode.lit.includes(bIdx));
          hit(G, 'bh' + BATHHOUSES[unlit]);
          t.equal(lockCounts(G.mode), false, `${M.id}: unlit Row house does not recharge assist`);
        } else if (M.id === 'tub') {
          G.mode.data.want = 'L';
          hit(G, 'rampMade'); // wrong side (R while wanting L)
          t.equal(lockCounts(G.mode), false, 'tub: wrong-side shot does not recharge assist');
        } else if (M.id === 'coaster') {
          hit(G, 'spinner', 700); // ~10 spins (< 25)
          t.equal(lockCounts(G.mode), false, 'coaster: partial spins (< 25) do not recharge assist');
        }

        // Qualifying native advance restores assist, lamp, and wantedShots
        nativeShot(G, M.id);
        t.expect(G.mode && G.mode.progress > p1, `${M.id}: native shot advances progress (${p1} -> ${G.mode.progress})`);
        t.equal(G.mode.data.lockAssist, true, `${M.id}: native advance restores lockAssist`);
        t.equal(lockCounts(G.mode), true, `${M.id}: lockCounts restored after native advance`);
        t.equal(peak(G, 'arrowLock'), 1, `${M.id}: arrowLock relights after native advance`);
        t.expect(wantedShots(G).includes('lock'), `${M.id}: wantedShots includes lock again after recharge`);

        // Recharged Arlington assist advances once more and spends again
        const p2 = G.mode.progress;
        sink(G, 'lock');
        if (G.mode) {
          t.expect(G.mode.progress > p2, `${M.id}: recharged Arlington assist advances (${p2} -> ${G.mode.progress})`);
          t.equal(G.mode.data.lockAssist, false, `${M.id}: recharged assist spends again`);
        }
      }

      // Raid Phase 2: lock pays ARLINGTON BONUS (25,000 + 2,500) without completing Phase 2; Vapors still required
      const R = inPlay(450);
      api.startMode(R, MODE.raid); run(R, 2.4);
      sink(R, 'lock'); // 1/3
      hit(R, 'bh' + BATHHOUSES[R.mode.lit[0]]); // 2/3, recharges
      sink(R, 'lock'); // 3/3 -> phase 2
      t.equal([R.mode.phase, lockCounts(R.mode)], [2, false], 'Raid Phase 2 entered; lockCounts is false');
      t.equal(wantedShots(R), ['vapors'], 'Raid Phase 2 wants only Vapors');
      const sr = R.player.score;
      sink(R, 'lock');
      t.equal([R.mode.phase, R.player.score - sr], [2, 25000 + 2500], 'Raid Phase 2 lock pays 25,000 bonus + 2,500 saucer without completing mode');
      sink(R, 'vapors');
      t.equal([R.mode, R.f.modesWon[MODE.raid]], [null, 1], 'Vapors completes Raid Phase 2');
    },
  },
  {
    name: 'W1-S4-02 independent physical locks (1 ramp per lock, lock 1 lit at start, 3 locks start Arlington), multiball rescue, and Valley remain untouched by spent assist; held-mode drain and Continue preserve spent flag',
    node: true,
    async run(t) {
      // 1. Fresh game starts with lock 1 lit; 1 ramp lights lock 2; 3 physical locks start Arlington even with spent assist
      const G = createGame(T, { seed: 461 });
      newGame(G, { balls: 3, seed: 461 });
      t.equal(G.f.locksLit, 1, 'fresh game starts with Lock 1 lit (OQ-WF7-W2-01)');
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
      Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
      hit(G, 'rampMade');
      t.equal(G.f.locksLit, 2, '1 ramp lights Lock 2 (one ramp per lock)');
      api.startMode(G, MODE.tower); run(G, 2.4);
      // Hit 1: spends Tower assist (0->1) AND physically locks Ball 1
      sink(G, 'lock');
      t.equal([G.mode.progress, G.mode.data.lockAssist, G.f.locks, G.f.locksLit], [1, false, 1, 1], '1st lock hit spends Tower assist AND banks physical Lock 1');
      // Replace the locked ball (as the 1.2 s lock release timer does) and hit lock again while assist is spent: no Tower advance, STILL banks Lock 2!
      G.timers = G.timers.filter((q) => !q.kick);
      G.w.balls.length = 0;
      api.serve(G);
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
      Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
      sink(G, 'lock');
      t.equal([G.mode.progress, G.mode.data.lockAssist, G.f.locks, G.f.locksLit], [1, false, 2, 0], '2nd lock hit with spent assist skips Tower advance AND still banks physical Lock 2');
      // 3rd physical lock starts Arlington Multiball even while Tower assist is spent
      G.timers = G.timers.filter((q) => !q.kick);
      G.w.balls.length = 0;
      api.serve(G);
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
      Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
      G.f.locksLit = 1; // simulate Lock 3 lit without extra ramp so Tower stays at 1 & assist stays spent
      sink(G, 'lock');
      t.equal([G.mb && G.mb.kind, G.mode.progress], ['arlington', 1], '3rd physical lock starts Arlington Multiball even while Tower assist is spent');

      // 2. Multiball rescue at Arlington works with spent mode assist
      const M = inPlay(462);
      api.startMode(M, MODE.tower); run(M, 2.4);
      sink(M, 'lock');
      t.equal(M.mode.data.lockAssist, false, 'Tower assist spent before rescue');
      M.ball.mbRestart = { kind: 'soak', until: M.t + 10, hit: new Array(8).fill(0), superLit: false, mult: 1, tickSec: null };
      sink(M, 'lock');
      t.equal(M.mb && M.mb.kind, 'soak', 'Arlington restarts multiball independently of spent mode assist');

      // 3. Valley of the Vapors scores Arlington center shot independently
      const V = inPlay(463);
      api.startMode(V, MODE.tower); run(V, 2.4);
      sink(V, 'lock');
      api.startValley(V); V.timers = V.timers.filter((q) => !q.mb);
      const v0 = V.mb.shots;
      sink(V, 'lock');
      t.equal([V.mb.shots, V.mode.paused != null, V.mode.data.lockAssist], [v0 + 1, true, false], 'Valley scores Arlington lock shot while paused Tower keeps spent assist');

      // 4. Held-mode drain preserves spent lockAssist across balls and heldFrom() stays v1-compatible
      const H = inPlay(464);
      api.startMode(H, MODE.tower); run(H, 2.4);
      sink(H, 'lock');
      t.equal([H.mode.progress, H.mode.data.lockAssist], [1, false], 'Tower at 1/3 with spent assist');
      // Drain ball cleanly -> holdMode()
      const b0 = H.w.balls[0];
      b0.held = null; b0.x = 242; b0.y = 20; b0.vy = -800;
      for (let i = 0; i < 600 && H.scene !== 'game'; i++) tick(H);
      for (let i = 0; i < 600 && H.player.ball < 2; i++) tick(H);
      t.expect(H.f.held && H.f.held.i === MODE.tower && H.f.held.lockAssist === false, 'held Tower preserves lockAssist: false after drain: ' + JSON.stringify(H.f.held));
      t.equal(heldFrom({ i: MODE.tower, progress: 1, phase: 1, lockAssist: false }).lockAssist, false, 'heldFrom preserves lockAssist: false');
      t.equal(heldFrom({ i: MODE.tower, progress: 1, phase: 1 }).lockAssist, undefined, 'legacy v1 held save without lockAssist preserves v1 object shape and defaults to ready on resume');
      // Resume held Tower on Ball 2
      Object.assign(H.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
      Object.assign(H.ball, { inLane: false, launched: true, saveUntil: 0 });
      api.startMode(H, MODE.tower); run(H, 2.4);
      t.equal([H.mode.progress, H.mode.data.lockAssist, lockCounts(H.mode)], [1, false, false], 'held Tower returns at 1/3 with assist still spent');
      t.equal(peak(H, 'arrowLock'), IDLE_ARROW, 'held Tower with spent assist keeps arrowLock at idle');
      sink(H, 'lock');
      t.equal(H.mode.progress, 1, 'consecutive Arlington hit after held return still cannot advance Tower');
      hit(H, 'rampMade');
      t.equal([H.mode.progress, H.mode.data.lockAssist, lockCounts(H.mode)], [2, true, true], 'native ramp on held Tower advances to 2/3 and restores assist');
    },
  },
  {
    name: 'W1-S4-02 paired bot policy trial: lock-only mode policy cannot win Tower or Tub while ordinary policy uses native shots plus bounded assist',
    node: true,
    async run(t) {
      const runModePolicy = (modeIdx, policy, seeds) => {
        let wins = 0, progressSum = 0, lockFlips = 0, nativeFlips = 0;
        for (const seed of seeds) {
          const G = createGame(T, { seed });
          newGame(G, { balls: 3, seed, firstMode: modeIdx });
          G.f.locksLit = 0;
          Object.assign(G.w.balls[0], { x: 74, y: 300, vx: 0, vy: -250 });
          Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 999 });
          api.startMode(G, modeIdx);
          G.mode.t0 = G.t; G.mode.end = G.t + 40;
          const wantsFor = policy === 'lock-only'
            ? (g) => (g.mode && g.t >= g.mode.t0 ? ['lock'] : wantedShots(g))
            : policy === 'center-first'
              ? (g) => (g.mode && g.t >= g.mode.t0 && lockCounts(g.mode) ? ['lock', ...wantedShots(g).filter((s) => s !== 'lock')] : wantedShots(g))
              : null;
          const bot = createBot(G, {
            skill: 0.95,
            seed: 900 + seed,
            wantsFor,
            onFlip: (f) => { if (f.shot === 'lock') lockFlips++; else nativeFlips++; },
          });
          let ticks = 0;
          while (G.mode && ticks < Math.round(45 / TICK)) {
            G.ball.saveUntil = G.t + 20;
            bot();
            tick(G);
            G.cues.length = 0;
            ticks++;
          }
          if (G.f.modesWon[modeIdx]) wins++;
          progressSum += G.f.modesWon[modeIdx] ? 100 : (G.mode ? G.mode.progress : 0);
        }
        return { wins, avgProg: +(progressSum / seeds.length).toFixed(1), lockFlips, nativeFlips };
      };
      const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
      for (const id of ['tower', 'tub']) {
        const idx = MODE[id];
        const lockOnly = runModePolicy(idx, 'lock-only', seeds);
        const ordinary = runModePolicy(idx, 'ordinary', seeds);
        const centerFirst = runModePolicy(idx, 'center-first', seeds);
        t.log(`${id} (8 seeds, skill 0.95): lock-only=${JSON.stringify(lockOnly)} | ordinary=${JSON.stringify(ordinary)} | center-first=${JSON.stringify(centerFirst)}`);
        t.equal(lockOnly.wins, 0, `${id}: pure lock-only strategy wins 0 of ${seeds.length} attempts (bounded assist stops lock-only completion)`);
        t.expect(lockOnly.lockFlips > 0, `${id}: lock-only policy actively aimed at lock (${lockOnly.lockFlips} flips)`);
        t.expect(ordinary.nativeFlips > 0, `${id}: ordinary policy aims native shots (${ordinary.nativeFlips} flips)`);
      }
    },
  },
  {
    name: 'W1-S4-02 live browser: arrowLock tracks assist availability (lit -> spent -> recharged), held spent assist survives Continue across reload, and Help states the one-assist rule clearly',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 11 });
      await t.game('pause');
      await t.game('setState', { features: { locksLit: 0 }, ball: { inLane: false, saveUntil: 1e9 } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'mode', MODE.tower);
      await t.game('step', 300);

      const level = () => t.page.evaluate(() => {
        const g = window.__game;
        let m = 0;
        for (const ms of [600100, 600300, 600500, 600700]) { g.act('clock', ms); g.step(0); m = Math.max(m, g.act('lampLevel', 'arrowLock')); }
        return m;
      });
      const before = await level();
      t.expect(before > 0.8, `arrowLock lit before assist (${before.toFixed(2)})`);
      if (CAP_DIR) { fs.mkdirSync(CAP_DIR, { recursive: true }); await t.page.screenshot({ path: path.join(CAP_DIR, `w1-s4-02-assist-ready-${t.viewport}.png`) }); }

      // Spend assist at Arlington lock -> arrowLock drops to idle
      await t.game('act', 'switch', 'lock');
      await t.game('step', 2);
      const afterSpend = await level();
      const sSpent = await t.state();
      t.equal([sSpent.mode.progress, sSpent.mode.data.lockAssist], [1, false], 'Tower progressed to 1/3 and spent lockAssist');
      t.expect(afterSpend < before * 0.5, `arrowLock drops when assist spent (${afterSpend.toFixed(2)} vs ${before.toFixed(2)})`);
      if (CAP_DIR) await t.page.screenshot({ path: path.join(CAP_DIR, `w1-s4-02-assist-spent-${t.viewport}.png`) });

      // Second Arlington hit advances nothing
      await t.game('act', 'switch', 'lock');
      await t.game('step', 2);
      t.equal((await t.state()).mode.progress, 1, 'second consecutive lock hit leaves Tower at 1/3');

      // Native ramp hit advances to 2/3 and relights arrowLock
      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 2);
      await t.game('setState', { features: { locksLit: 0 } });
      await t.game('step', 1);
      const afterRecharge = await level();
      const sRech = await t.state();
      t.equal([sRech.mode.progress, sRech.mode.data.lockAssist], [2, true], 'native ramp recharges lockAssist');
      t.expect(afterRecharge > afterSpend * 2, `arrowLock relights after native recharge (${afterRecharge.toFixed(2)} vs ${afterSpend.toFixed(2)})`);

      // Drain with spent assist to verify Continue persistence across reload (desktop once)
      if (t.viewport === 'desktop') {
        await t.game('act', 'clock', null);
        await t.game('act', 'switch', 'lock'); // finishes Tower? Wait: 2->3 wins Tower! Start Tub instead for held drain
        await t.game('act', 'mode', MODE.tub);
        await t.game('step', 300);
        await t.game('act', 'switch', 'lock'); // Tub 1/5, lockAssist=false
        await t.game('step', 2);
        t.equal((await t.state()).mode.data.lockAssist, false, 'Tub assist spent before drain');
        await t.game('setState', { ball: { saveUntil: 0 } });
        await t.game('act', 'placeBall', 242, 40, 0, -1500);
        await t.game('step', 500);
        const rec = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
        t.expect(rec && rec.features && rec.features.held && rec.features.held.lockAssist === false, 'resume checkpoint persists held.lockAssist: false');
        await t.reload();
        await t.waitIdle(30000);
        await t.page.click('#b-continue');
        await t.waitFrames(3);
        await t.game('pause');
        await t.game('setState', { features: { locksLit: 0 }, ball: { inLane: false, saveUntil: 1e9 } });
        await t.game('act', 'mode', MODE.tub);
        await t.game('step', 300);
        const sCont = await t.state();
        t.equal([sCont.mode.progress, sCont.mode.data.lockAssist], [1, false], 'Continue preserves held Tub progress=1 and spent lockAssist=false');
      }

      // Check Help wording and layout on both desktop and mobile
      await t.game('act', 'clock', null);
      await t.game('scene', 'title');
      await t.waitIdle(10000);
      await t.page.click('#b-help');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') { await t.page.click('#ht-b'); await t.waitFrames(2); }
      const helpText = await t.page.textContent('#screens');
      t.expect(helpText.includes('One assist is ready at a time while its arrow is lit; a shot of the mode\'s own recharges it.'), 'Help states the bounded Arlington assist & native recharge rule');
      await t.checkLayout();
      await t.page.evaluate(() => localStorage.clear());
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S1-09 (merged W2-S5-08)
  {
    name: 'W1-S1-09 (W2-S5-08) Arlington lock roll and cradle windows both reach >= 0.06 with clean direct entries, all strict floors and KEEP list preserved, AIM regenerated, and no drop-rest trap in widened flare',
    node: true,
    async run(t) {
      const A = aimWindows();
      const width = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0);

      // Both Arlington approach windows reach >= 0.06 widest AND preserve per-side minimums
      const lockRollL = width(A.roll.L.lock), lockRollR = width(A.roll.R.lock);
      const lockCradleL = width(A.cradle.L.lock), lockCradleR = width(A.cradle.R.lock);
      const lockDropL = width(A.drop.L.lock), lockDropR = width(A.drop.R.lock);
      t.log(`lock windows: roll L=${JSON.stringify(A.roll.L.lock)} (${lockRollL}) R=${JSON.stringify(A.roll.R.lock)} (${lockRollR}); cradle L=${JSON.stringify(A.cradle.L.lock)} (${lockCradleL}) R=${JSON.stringify(A.cradle.R.lock)} (${lockCradleR}); drop L=${lockDropL} R=${lockDropR}`);
      t.expect(Math.max(lockRollL, lockRollR) >= 0.06, `lock roll widest >= 0.06 (got L=${lockRollL}, R=${lockRollR})`);
      t.expect(Math.max(lockCradleL, lockCradleR) >= 0.06, `lock cradle widest >= 0.06 (got L=${lockCradleL}, R=${lockCradleR})`);
      t.expect(lockRollL >= 0.02 && lockRollR >= 0.02, 'both flippers retain >= 0.02 lock roll');
      t.expect(lockCradleL >= 0.03 && lockCradleR >= 0.03, 'both flippers retain >= 0.03 lock cradle');
      t.expect(lockDropL >= 0.04 && lockDropR >= 0.04, 'both flippers retain >= 0.04 lock drop');

      // windowVerdict no longer flags lock roll or lock cradle as missed
      const misses = windowVerdict(A);
      t.expect(!misses.some((m) => /\block (roll|cradle)\b/.test(m)), 'windowVerdict no longer misses lock roll or lock cradle: ' + misses.join('; '));

      // All other strict floors + KEEP preserved
      t.expect(width(A.roll.L.ramp) >= 0.06 && width(A.cradle.L.ramp) >= 0.04, `ramp floors preserved (roll=${width(A.roll.L.ramp)}, cradle=${width(A.cradle.L.ramp)})`);
      t.expect(width(A.roll.L.reserve) >= 0.06 && width(A.cradle.L.reserve) >= 0.06, `reserve floors preserved (roll=${width(A.roll.L.reserve)}, cradle=${width(A.cradle.L.reserve)})`);
      t.expect(width(A.roll.R.vapors) >= 0.04 && width(A.cradle.R.vapors) >= 0.04, 'Vapors KEEP windows preserved');
      t.expect(width(A.roll.R.orbit) >= 0.10 && width(A.cradle.R.orbit) >= 0.14, 'Orbit KEEP windows preserved');

      // ROW_AIM matches shot-map, and all previously-floor houses remain >= 0.03 while Ozark improves to >= 0.02
      const widestBh = Object.fromEntries(BATHHOUSES.map((h) => [h, Math.max(0, ...['roll', 'cradle'].flatMap((m) => ['L', 'R'].map((s) => width(A[m][s]['bh' + h]))))]));
      t.equal(ROW_AIM, widestBh, 'ROW_AIM matches shot-map widest bathhouse windows');
      for (const h of ['Maurice', 'Fordyce', 'Quapaw', 'Buckstaff']) t.expect(widestBh[h] >= 0.03, `${h} remains >= 0.03 (got ${widestBh[h]})`);
      t.expect(widestBh.Ozark >= 0.02, `Ozark gained aim window >= 0.02 (got ${widestBh.Ozark})`);

      // Bot AIM matches exact window midpoints
      for (const mode of ['roll', 'cradle']) for (const side of ['L', 'R']) {
        t.equal(AIM[mode][side].lock, +((A[mode][side].lock[0] + A[mode][side].lock[1]) / 2).toFixed(3), `AIM.${mode}.${side}.lock matches shot-map midpoint`);
      }

      // Named saucer confirmation (validateMakes): every lock & reserve window position makes its real rules switch,
      // and lock roll R (0.06) + lock cradle R (0.03) are clean direct entries with zero prior bathhouse contact
      const makes = validateMakes(A);
      const lockMakes = makes.filter((m) => m.shot === 'lock');
      const resMakes = makes.filter((m) => m.shot === 'reserve');
      t.expect(lockMakes.length === 4 && lockMakes.every((m) => m.heard === m.positions), 'all 4 lock windows confirm 100% real saucer makes: ' + JSON.stringify(lockMakes.map((m) => `${m.mode} ${m.side} ${m.heard}/${m.positions}`)));
      t.expect(resMakes.length >= 2 && resMakes.every((m) => m.heard === m.positions), 'all reserve windows confirm 100% real trigger makes');
      const rollR = lockMakes.find((m) => m.mode === 'roll' && m.side === 'R');
      const cradleR = lockMakes.find((m) => m.mode === 'cradle' && m.side === 'R');
      t.equal(rollR.also, [], 'lock roll R [0.27, 0.33] (0.06 wide) is 100% direct saucer entry with zero prior target rebound');
      t.equal(cradleR.also, [], 'lock cradle R [0.31, 0.34] is 100% direct saucer entry with zero prior target rebound');

      // Widened flare drop-rest containment: no ball rests >= 3 s anywhere in x=196..300, y=700..750
      let worst = 0, dropped = 0;
      for (let x = 196; x <= 300; x += 3.2) for (let y = 700; y <= 750; y += 6.3) for (const vx of [0, 40, -40]) {
        const w = createWorld(T);
        if (T.segs.some((s) => { const ux = s.bx - s.ax, uy = s.by - s.ay, L2 = ux * ux + uy * uy, u = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / L2)); return Math.hypot(x - s.ax - ux * u, y - s.ay - uy * u) < s.r + 14; }) || T.circles.some((c) => Math.hypot(x - c.x, y - c.y) < c.r + 14)) continue;
        const b = addBall(w, x, y, vx, 0);
        for (let k = 0; k < 120 * 4 && !b.held && b.y > 660; k++) { simStep(w); worst = Math.max(worst, b.still); }
        dropped++;
      }
      t.expect(dropped > 150 && worst < 3, `drop-rest containment clear: ${dropped} balls dropped, worst rest ${worst.toFixed(2)} s (< 3 s)`);
    },
  },
  {
    name: 'W1-S1-09 (W2-S5-08) live browser: widened Arlington mouth keeps gold entry posts, clear lock lane, hotel and right bank alignment on desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 241);
      const count = (lo, hi) => t.game('solidPoints', lo, hi);
      for (const n of ['lockPostL', 'lockPostR']) {
        const c = T.circles.find((q) => q.name === n);
        const pts = await count([c.x - 5, c.y - 5, 16], [c.x + 5, c.y + 5, 24]);
        t.expect(pts > 20, `${n} gold post present at (${c.x}, ${c.y}): ${pts} solid points`);
      }
      t.equal(await count([228, 706, -1], [257, 723, 26]), 0, 'lock lane interior stays unobstructed');
      if (CAP_DIR) {
        fs.mkdirSync(CAP_DIR, { recursive: true });
        if (t.viewport === 'desktop') await t.page.screenshot({ path: path.join(CAP_DIR, 'w1-s1-09-play-desktop.png') });
      }
      await t.game('act', 'camera', { x: 252, y: 710, dist: 270, pitch: 0.55, yaw: 0 });
      await t.waitFrames(3);
      if (CAP_DIR) await t.page.screenshot({ path: path.join(CAP_DIR, `w1-s1-09-lock-entry-${t.viewport}.png`) });
      await t.game('act', 'camera', null);
      await t.checkLayout();
    },
  },
];
