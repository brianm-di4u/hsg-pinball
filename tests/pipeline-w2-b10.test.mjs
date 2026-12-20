// Pipeline wave 2, batch W2-B10: opposition & pacing (W1-S4-07 recovery windows and near-miss drama on multiball drop,
// timed mode near-misses with ramp/orbit grace, and partial progress carryover when a lost mode cycles back around).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, nextModeIndex, MB_RESTART_SECS, GRACE_SECS, NEAR_MISS, isNearMiss, carryFor } from '../src/js/sim/rules.js';
import { LAYER, addBall } from '../src/js/sim/physics.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b10', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const L = buildLamps();
const TIMES = Array.from({ length: 240 }, (_, i) => i / 120);
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));

function inPlay(seed = 21, opts = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, ...opts });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function hit(G, name) {
  const b = G.w.balls[0];
  G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}
function drainOne(G) {
  G.ball.saveUntil = 0;
  const b = G.w.balls[G.w.balls.length - 1];
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text);
const subs = (G, text) => G.cues.filter((c) => c.k === 'dmd' && c.text === text).map((c) => c.sub);
const sounds = (G, name) => G.cues.filter((c) => c.k === 'sound' && (!name || c.name === name));

export const tests = [
  // ---------------------------------------------------------------------------------------------- Restart Multiball hurry-up
  {
    name: 'W1-S4-07 dropping Arlington or Grand Soak to 1 ball opens a once-per-multiball 10 s RESTART MULTIBALL hurry-up at Arlington or The Vapors',
    node: true,
    async run(t) {
      t.equal(MB_RESTART_SECS, 10, '10 s restart hurry-up window');

      // 1. Arlington Multiball -> drop to 1 ball -> restart at Arlington -> drop again -> no second restart
      let G = inPlay(101);
      api.startArlington(G);
      run(G, 3); holdAll(G);
      t.equal(G.w.balls.length, 3, 'Arlington starts with 3 balls');
      G.mb.jackpot = 125000;
      const mbs0 = G.f.mbs[0];
      G.cues.length = 0;
      drainOne(G);
      t.expect(G.mb && G.mb.kind === 'arlington' && !G.ball.mbRestart, 'still in multiball at 2 balls');
      drainOne(G);
      t.equal(G.mb, null, 'active multiball ends at 1 ball');
      t.expect(G.ball.mbRestart && G.ball.mbRestart.kind === 'arlington', 'restart hurry-up opens for Arlington');
      t.expect(Math.abs(G.ball.mbRestart.until - (G.t + MB_RESTART_SECS)) < 0.05, '10 s window');
      t.expect(dmds(G).includes('RESTART MULTIBALL'), 'DMD says RESTART MULTIBALL: ' + dmds(G));
      t.equal(subs(G, 'RESTART MULTIBALL'), ['ARLINGTON OR VAPORS'], 'sub tells the player both shots');
      t.expect(sounds(G, 'hurry').length === 1, 'hurry cue fires');
      // Lamps light both Arlington and The Vapors
      G.lampShow = null;
      t.equal([peak(G, 'arrowLock'), peak(G, 'arrowVapors')], [1, 1], 'both arrowLock and arrowVapors flash during restart hurry-up');
      t.equal([least(G, 'arrowLock', true), least(G, 'arrowVapors', true)], [1, 1], 'steady at 1 under reduced motion');
      // Shoot Arlington within 10 s -> restarts multiball with jackpot preserved
      run(G, 4); G.cues.length = 0;
      sink(G, 'lock');
      run(G, 3); holdAll(G);
      t.expect(G.mb && G.mb.kind === 'arlington' && G.mb.restarted === true, 'Arlington Multiball restarted');
      t.equal([G.mb.jackpot, G.f.mbs[0], G.ball.mbRestart, G.w.balls.length], [125000, mbs0, null, 3], 'jackpot & balls restored without double-counting career starts');
      t.expect(dmds(G).includes('MULTIBALL RESTARTED'), 'DMD announces MULTIBALL RESTARTED');
      // Drop to 1 ball a SECOND time -> once-per-multiball enforced (no second restart!)
      G.cues.length = 0;
      drainOne(G); drainOne(G);
      t.equal([G.mb, G.ball.mbRestart], [null, null], 'no second restart on the same multiball');
      t.expect(dmds(G).includes('MULTIBALL OVER') && sounds(G, 'mbEnd').length === 1, 'ends cleanly with MULTIBALL OVER + mbEnd');

      // 2. Grand Soak -> drop to 1 ball -> restart at The Vapors with hit houses preserved
      G = inPlay(102);
      api.startGrandSoak(G);
      run(G, 2); holdAll(G);
      hit(G, 'bhSuperior'); hit(G, 'bhHale');
      t.equal([G.mb.hit[0], G.mb.hit[1]], [1, 1], 'two bathhouse jackpots hit');
      G.cues.length = 0;
      drainOne(G);
      t.expect(G.ball.mbRestart && G.ball.mbRestart.kind === 'soak', 'Grand Soak restart hurry-up opens');
      run(G, 3); G.cues.length = 0;
      sink(G, 'vapors');
      run(G, 2.5); holdAll(G);
      t.expect(G.mb && G.mb.kind === 'soak' && G.mb.restarted === true, 'Grand Soak restarted via The Vapors');
      t.equal([G.mb.hit[0], G.mb.hit[1], G.w.balls.length], [1, 1, 2], 'Grand Soak house progress and 2 balls restored');

      // 3. Letting the 10 s window expire counts down 5..1 and ends with MULTIBALL OVER + mbEnd
      G = inPlay(103);
      api.startGrandSoak(G); run(G, 2); holdAll(G);
      G.cues.length = 0;
      drainOne(G);
      run(G, 4.5);
      t.equal(sounds(G, 'countTick').length, 0, 'no countdown ticks before the last 5 s');
      run(G, 6);
      t.equal(G.ball.mbRestart, null, 'expired after 10 s');
      t.equal(sounds(G, 'countTick').map((c) => c.n).join(), '5,4,3,2,1', 'counts down 5 to 1 in the last 5 seconds');
      t.expect(dmds(G).includes('MULTIBALL OVER') && sounds(G, 'mbEnd').length === 1, 'expires cleanly with MULTIBALL OVER + mbEnd');

      // 4. Expert gets 0 ball save on restart (CD-WF1-05); tilt & Valley never offer restart; last-ball drain clears restart
      G = inPlay(104, { difficulty: 'expert' });
      api.startGrandSoak(G); run(G, 2); holdAll(G);
      drainOne(G);
      sink(G, 'lock');
      t.equal(G.ball.saveUntil, 0, 'Expert receives zero ball save on multiball restart (CD-WF1-05)');

      G = inPlay(105);
      api.startValley(G); run(G, 3); holdAll(G);
      drainOne(G); drainOne(G);
      t.equal([G.mb, G.ball.mbRestart], [null, null], 'Valley Wizard Mode never opens a Restart Multiball hurry-up');

      G = inPlay(106);
      api.startGrandSoak(G); run(G, 2); holdAll(G);
      drainOne(G);
      t.expect(!!G.ball.mbRestart, 'restart hurry-up active');
      api.tilt(G);
      t.equal(G.ball.mbRestart, null, 'tilt clears restart hurry-up');

      // 5. Stacking: Raid Phase 2 + mbRestart on single Vapors shot collects both; Wizard takes priority over mbRestart
      G = inPlay(107);
      api.startMode(G, MODE.raid); run(G, 2.4);
      for (const i of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[i]);
      t.equal(G.mode.phase, 2, 'Raid in Phase 2');
      api.startGrandSoak(G); run(G, 2); holdAll(G);
      drainOne(G);
      G.cues.length = 0;
      sink(G, 'vapors');
      t.expect(dmds(G).includes('RAID COMPLETE') && dmds(G).includes('MULTIBALL RESTARTED'), 'single Vapors shot collects Raid Phase 2 AND restarts multiball: ' + dmds(G));
    },
  },

  // ---------------------------------------------------------------------------------------------- Named near-miss bonus + ramp/orbit grace
  {
    name: 'W1-S4-07 timing out one shot shy awards a named near-miss bonus (without counting as a win) and grants a brief grace window while a ball is on the ramp or orbit',
    node: true,
    async run(t) {
      t.expect(GRACE_SECS > 0 && GRACE_SECS <= 3, 'brief grace window: ' + GRACE_SECS + ' s');

      // 1. Named near-miss bonus on all 5 non-Derby modes + Derby timeout at 90%
      const cases = [
        ['soak', (G) => { for (let k = 0; k < 4; k++) hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]); }],
        ['raid', (G) => { for (const i of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[i]); }],
        ['tower', (G) => { hit(G, 'rampMade'); hit(G, 'rampMade'); }],
        ['tub', (G) => { for (const sw of ['orbitTop', 'rampMade', 'orbitTop', 'rampMade']) hit(G, sw); }],
        ['coaster', (G) => { for (let k = 0; k < 3; k++) hit(G, 'orbitTop'); }],
        ['derby', (G) => { for (let k = 0; k < 5; k++) hit(G, 'rampMade'); G.mode.data.horses[1] = G.mode.data.horses[2] = G.mode.data.horses[3] = 10; }],
      ];
      for (const [id, setup] of cases) {
        const G = inPlay(200 + MODE[id]);
        api.startMode(G, MODE[id]); run(G, 2.4);
        setup(G);
        t.expect(isNearMiss(G.mode), id + ' is one shot shy');
        const s0 = G.player.score;
        G.cues.length = 0;
        G.mode.end = G.t + 0.05;
        run(G, 0.2);
        const nm = NEAR_MISS[id];
        t.equal(G.mode, null, id + ' ended');
        t.equal(G.player.score - s0, nm.bonus, id + ' paid named near-miss bonus ' + nm.bonus);
        t.expect(dmds(G).includes(nm.title), id + ' DMD shows ' + nm.title + ' (got ' + dmds(G) + ')');
        t.equal(G.f.modesWon[MODE[id]], 0, id + ' near-miss is NOT a win (CD-WF1-03)');
        t.equal(G.f.modesPlayed[MODE[id]], 1, id + ' marked played');
      }

      // 2. Round 2 scales near-miss bonus via worth(), and 0-progress timeout still gives flat OVER with 0 bonus
      let G = inPlay(210); G.f.round = 2;
      api.startMode(G, MODE.tower); run(G, 2.4);
      for (let k = 0; k < G.mode.need - 1; k++) hit(G, 'rampMade');
      const s2 = G.player.score; G.mode.end = G.t + 0.05; run(G, 0.2);
      t.equal(G.player.score - s2, Math.round(NEAR_MISS.tower.bonus * 1.5), 'Round 2 scales near-miss bonus by 1.5x');

      G = inPlay(211);
      api.startMode(G, MODE.tower); run(G, 2.4);
      const s0 = G.player.score; G.cues.length = 0; G.mode.end = G.t + 0.05; run(G, 0.2);
      t.equal(G.player.score - s0, 0, '0-progress timeout pays no near-miss bonus');
      t.expect(dmds(G).includes('TOWER CLIMB OVER'), '0-progress timeout keeps flat OVER callout');

      // 3. Grace window while ball is on the RAMP saves a Tower Climb win
      G = inPlay(212);
      api.startMode(G, MODE.tower); run(G, 2.4);
      hit(G, 'rampMade'); hit(G, 'rampMade');
      const bR = G.w.balls[0];
      Object.assign(bR, { x: 459.5, y: 740, vx: 0, vy: 600, layer: LAYER.RAMP, held: null });
      G.mode.end = G.t + 0.05;
      run(G, 0.3);
      t.expect(G.mode && G.mode.id === 'tower', 'mode stays alive past m.end while ball is on LAYER.RAMP');
      hit(G, 'rampMade');
      t.equal([G.mode, G.f.modesWon[MODE.tower]], [null, 1], 'completing rampMade during ramp grace wins Tower Climb');

      // 4. Grace window while ball is climbing the ORBIT saves a Coaster Hill win
      G = inPlay(213);
      api.startMode(G, MODE.coaster); run(G, 2.4);
      hit(G, 'orbitTop'); hit(G, 'orbitTop'); hit(G, 'orbitTop');
      const bO = G.w.balls[0];
      Object.assign(bO, { x: 36, y: 720, vx: 0, vy: 700, layer: LAYER.FIELD, held: null });
      G.mode.end = G.t + 0.05;
      run(G, 0.12);
      t.expect(G.mode && G.mode.id === 'coaster', 'mode stays alive past m.end while ball climbs Central Ave orbit');
      hit(G, 'orbitTop');
      t.equal([G.mode, G.f.modesWon[MODE.coaster]], [null, 1], 'completing orbitTop during orbit grace wins Coaster Hill');

      // 5. Grace window caps at GRACE_SECS and still pays near-miss bonus if shot fails
      // (W6-S3-04: single-ball LAYER.RAMP now pauses the mode clock, so add a second live field ball so the clock runs to m.end while bC rides the ramp)
      G = inPlay(214);
      api.startMode(G, MODE.tower); run(G, 2.4);
      hit(G, 'rampMade'); hit(G, 'rampMade');
      const bC = G.w.balls[0];
      const bF = addBall(G.w, 250, 500, 0, 0);
      bF.held = { sw: -2, since: G.t };
      G.mode.end = G.t + 0.05;
      // Keep ball artificially on ramp longer than GRACE_SECS
      for (let i = 0; i < Math.round((GRACE_SECS + 0.4) * 120); i++) {
        Object.assign(bC, { x: 459.5, y: 740, vx: 0, vy: 0, layer: LAYER.RAMP, held: null });
        tick(G);
      }
      t.equal(G.mode, null, 'grace window expires after GRACE_SECS without hanging');
      t.expect(dmds(G).includes(NEAR_MISS.tower.title) && G.f.modesWon[MODE.tower] === 0, 'pays near-miss bonus when grace expires without completing');
    },
  },

  // ---------------------------------------------------------------------------------------------- Lost-mode partial progress carryover
  {
    name: 'W1-S4-07 a lost mode retains partial progress when it cycles back around; winning, tilting, or starting a new round clears it',
    node: true,
    async run(t) {
      // 1. Lose Bathhouse Soak at 3/5 -> play remaining 5 modes -> Soak cycles back at 2/5
      let G = inPlay(301);
      api.startMode(G, MODE.soak); run(G, 2.4);
      for (let k = 0; k < 3; k++) hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]);
      const expectedCarry = carryFor(G.mode);
      t.equal(expectedCarry, 2, '3 of 5 carries 2');
      G.mode.end = G.t + 0.05; run(G, 0.2);
      t.equal([G.f.modesPlayed[MODE.soak], G.f.modesWon[MODE.soak], G.f.modeCarry[MODE.soak]], [1, 0, 2], 'lost Soak stores modeCarry=2');
      // Play the other 5 modes (losing them with 0 progress) so the ladder cycles back to Soak
      for (let k = 1; k < 6; k++) { api.startMode(G, k); api.endMode(G, false); }
      t.equal(nextModeIndex(G.f), MODE.soak, 'ladder cycles back to lost Soak');
      G.cues.length = 0;
      sink(G, 'vapors');
      t.equal([G.mode && G.mode.id, G.mode && G.mode.progress, G.f.modeCarry[MODE.soak]], ['soak', 2, 0], 'Soak restarts at 2 of 5 and consumes carry');
      t.equal(subs(G, 'BATHHOUSE SOAK'), ['CARRIED 2 OF 5'], 'DMD announces CARRIED 2 OF 5');

      // 2. Lose Raid in Phase 2 (3/3 targets hit, missed Vapors) -> cycles back at 2/3 with 1 lit target left
      G = inPlay(302);
      api.startMode(G, MODE.raid); run(G, 2.4);
      for (const i of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[i]);
      t.equal(G.mode.phase, 2, 'Raid reached Phase 2');
      G.mode.end = G.t + 0.05; run(G, 0.2);
      t.equal(G.f.modeCarry[MODE.raid], 2, 'lost Raid Phase 2 carries 2 of 3 targets');
      G.cues.length = 0;
      api.startMode(G, MODE.raid);
      t.equal([G.mode.progress, G.mode.lit.length, G.mode.phase], [2, 1, 1], 'Raid returns with 2/3 found and 1 lit target remaining');
      t.equal(subs(G, 'RAID! 1967'), ['CARRIED 2 OF 3'], 'DMD announces CARRIED 2 OF 3');

      // 3. Lose Derby at 72% -> cycles back at 36% head start
      G = inPlay(303);
      api.startMode(G, MODE.derby); run(G, 2.4);
      for (let k = 0; k < 4; k++) hit(G, 'rampMade');
      t.equal(G.mode.progress, 72, 'Derby at 72%');
      G.mode.data.horses[1] = 100; tick(G);
      t.equal([G.mode, G.f.modeCarry[MODE.derby]], [null, 36], 'beaten Derby carries 36%');
      G.cues.length = 0;
      api.startMode(G, MODE.derby);
      t.equal([G.mode.progress, G.mode.data.horses[0]], [36, 36], 'Derby restarts at 36%');
      t.equal(subs(G, 'DERBY DAY'), ['CARRIED 36%'], 'DMD announces CARRIED 36%');

      // 4. Tilt saves no carryover; winning clears carryover; Wizard new round clears all carryover
      G = inPlay(304);
      api.startMode(G, MODE.tower); run(G, 2.4);
      hit(G, 'rampMade'); hit(G, 'rampMade');
      api.tilt(G);
      t.equal(G.f.modeCarry[MODE.tower], 0, 'tilt records no carryover');

      G = inPlay(305);
      G.f.modeCarry[MODE.tower] = 1;
      api.startMode(G, MODE.tower); run(G, 2.4);
      hit(G, 'rampMade'); hit(G, 'rampMade');
      t.equal([G.f.modesWon[MODE.tower], G.f.modeCarry[MODE.tower]], [1, 0], 'winning clears carryover');

      G = inPlay(306);
      G.f.modeCarry = [2, 36, 2, 1, 2, 2];
      api.startValley(G); api.endMultiball(G);
      t.equal(G.f.modeCarry, [0, 0, 0, 0, 0, 0], 'new round after Wizard clears all carryover');
    },
  },

  // ---------------------------------------------------------------------------------------------- Browser integration + HUD + Continue + Help
  {
    name: 'W1-S4-07 in the game: RESTART MULTIBALL telemetry on DMD/side line/lamps, carried progress persists across Continue, and Help fits cleanly',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 401 });
      await t.game('pause'); await t.game('step', 241);

      // Start Arlington Multiball and drain down to 1 ball -> verify DMD line, side line, lamps, and restart via Arlington
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 360);
      await t.game('setState', { ball: { saveUntil: 0 } });
      let s = await t.state();
      t.expect(s.ballsInPlay >= 2, 'multiball running with ' + s.ballsInPlay + ' balls');
      // Drain all but one ball
      await t.page.evaluate(() => {
        const st = window.__game.getState();
        const extra = st.physics.balls.slice(1);
        for (const b of extra) window.__game.act('placeBall', 242, 10, 0, -1500);
      });
      // Drain extra balls cleanly via physics placement
      while ((await t.state()).ballsInPlay > 1) {
        const bs = (await t.state()).physics.balls;
        bs[bs.length - 1].x = 242; bs[bs.length - 1].y = 10; bs[bs.length - 1].vx = 0; bs[bs.length - 1].vy = -1500;
        bs[0].x = 250; bs[0].y = 500; bs[0].vx = 0; bs[0].vy = 0; bs[0].held = { sw: -2, since: 0 };
        await t.game('setState', { physics: { ...(await t.state()).physics, balls: bs }, ball: { saveUntil: 0 } });
        await t.game('step', 4);
      }
      await t.game('act', 'dmdClear');
      await t.game('step', 1);
      s = await t.state();
      t.expect(s.mb === null && s.ball.mbRestart && s.ball.mbRestart.kind === 'arlington', 'restart hurry-up active in live game');
      t.expect(/^RESTART ARL\/VAP \d+s$/.test(s.dmd.line), 'DMD line shows live two-hole restart clock: ' + s.dmd.line);
      const side = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(/Restart MB · \d+s/.test(side), 'side/pill line shows Restart MB clock: ' + side);
      await t.waitFrames(2);
      await shot(t, 'w1-s4-07-restart-mb');
      await t.checkLayout();

      // Shoot Arlington lock to restart multiball
      await t.game('act', 'switch', 'lock', 'hole');
      await t.game('step', 2);
      s = await t.state();
      t.expect(s.mb && s.mb.kind === 'arlington' && s.mb.restarted === true && s.ball.mbRestart === null, 'Arlington restarted in browser');

      // Continue preserves modeCarry, and a legacy save without modeCarry loads cleanly
      await t.game('newGame', { balls: 3, seed: 402 });
      await t.game('pause'); await t.game('step', 241);
      await t.game('setState', { features: { modeCarry: [2, 0, 1, 0, 0, 0] }, player: { ball: 1, score: 15000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const saved = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      t.equal(saved && saved.features.modeCarry, [2, 0, 1, 0, 0, 0], 'resume save stores modeCarry');
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue');
      await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      t.equal((await t.state()).features.modeCarry, [2, 0, 1, 0, 0, 0], 'Continue restores modeCarry');

      // Legacy resume without modeCarry loads cleanly as zeros
      await t.page.evaluate((r) => { delete r.features.modeCarry; localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)); }, saved);
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue');
      await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      t.equal((await t.state()).features.modeCarry, [0, 0, 0, 0, 0, 0], 'legacy resume without modeCarry defaults cleanly');

      // Help screen fits cleanly with updated wording
      await t.game('scene', 'help');
      await t.waitFrames(2);
      await t.checkLayout();
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
