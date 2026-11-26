// Pipeline wave 2, batch W2-B07: core loop rules (W1-P-N01, W1-S2-01, W1-P-N02, W1-P-N04).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, mystery, WIZARD, LOCK_RAMPS } from '../src/js/sim/rules.js';
import { makeRng } from '../src/js/sim/rng.js';
import { buildLamps, lampStates, CALM } from '../src/js/sim/lamps.js';
import { addBall, step, createWorld } from '../src/js/sim/physics.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const T = compileTable(spec);
const L = buildLamps();

function inPlay(seed = 7, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
function run(G, secs) { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); }
function hit(G, name, extra = {}) {
  const b = G.w.balls[0];
  G.w.events.push({ t: extra.t || 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500, ...extra });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole);
  const b = G.w.balls.find((q) => !(q.held && q.held.drained)) || addBall(G.w, h.x, h.y);
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
  return b;
}
function drainOne(G) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  if (!b) return;
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-P-N01
  {
    name: 'W1-P-N01 Valley 62 s timeout enters single-ball cooldown: wizard scoring & ball save stop, uncollected pot is announced, modes/locks/Grand Soak stay gated until 2 balls drain into Round 2',
    node: true,
    async run(t) {
      const G = inPlay(101);
      api.startValley(G);
      run(G, 3);
      // hold all 3 balls safely in place so they don't drain prematurely
      for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
      t.equal(G.w.balls.length, 3, 'three balls live in Valley');
      // score 3 wizard shots so mb.total > 0 is uncollected at timeout
      for (let i = 0; i < 3; i++) hit(G, 'orbitTop', { t: 'roll' });
      const pot = G.mb.total;
      t.expect(pot >= 150000, 'uncollected wizard pot built: ' + pot);
      G.ball.saveUntil = G.t + 20;
      G.cues.length = 0;
      G.mb.end = G.t + 0.25;
      run(G, 0.5);

      // Post-timeout cooldown invariants while 3 balls remain live
      t.expect(G.mb && G.mb.kind === 'valley' && G.mb.cooldown === true, 'entered post-wizard cooldown instead of clearing G.mb with 3 balls live');
      t.equal(G.ball.saveUntil, 0, 'ball save turned off immediately at timeout');
      t.equal(G.mb.total, 0, 'wizard pot cleared after announcement');
      t.equal(G.f.round, 0, 'Round 2 waits for single-ball transition');
      const clearDmd = G.cues.find((c) => c.k === 'dmd' && c.text === 'THE VAPORS CLEAR');
      t.expect(clearDmd && /UNCOLLECTED/.test(clearDmd.sub) && clearDmd.sub.includes(pot.toLocaleString('en-US')), 'uncollected pot announced on DMD: ' + JSON.stringify(clearDmd));
      const lamps = lampStates(G, L, 0.1);
      t.equal(lamps.wizard, 0, 'wizard star off during cooldown');

      // Wizard scoring stopped; modes, Grand Soak, and locks remain blocked while >1 ball is live
      G.ball.lastMajor = { t: -10, side: '' }; G.ball.combo = 0;
      const sBefore = G.player.score;
      hit(G, 'orbitTop', { t: 'roll' });
      t.equal(G.player.score - sBefore, 7500, 'orbit pays plain 7,500, not wizard 50k+');
      G.f.grandSoakLit = true;
      G.f.ramps = 2;
      const litBefore = G.f.locksLit;   // lock 1 is lit from the game's start (OQ-WF7-W2-01)
      hit(G, 'rampMade', { t: 'roll' });
      t.equal(G.f.locksLit, litBefore, 'ramp does not light a lock during cooldown');
      G.f.lockLit = true;
      sink(G, 'lock');
      t.equal(G.f.locks, 0, 'lock saucer does not lock a ball during cooldown');
      G.f.lockLit = false;
      sink(G, 'vapors');
      t.equal(G.mode, null, 'The Vapors does not start a Round 2 mode with 3 balls live');
      t.equal(G.mb.kind, 'valley', 'The Vapors does not start Grand Soak during cooldown');

      // Drain ball 1 of 3 -> still 2 balls live, still in cooldown
      drainOne(G);
      t.equal(G.w.balls.length, 2, 'two balls left');
      t.expect(G.mb && G.mb.cooldown === true, 'still in cooldown with 2 balls live');
      sink(G, 'vapors');
      t.equal(G.mode, null, 'still no mode with 2 balls live');

      // Drain ball 2 of 3 -> 1 ball left, cleanly ends wizard and advances to Round 2
      G.cues.length = 0;
      drainOne(G);
      t.equal(G.w.balls.length, 1, 'one ball left');
      t.equal(G.mb, null, 'G.mb === null once ballsInPlay <= 1');
      t.equal([G.f.wizards, G.f.round], [1, 1], 'wizard counted and Round 2 started');
      t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'WIZARD MODE OVER'), 'WIZARD MODE OVER shown');
      t.expect(G.cues.some((c) => c.k === 'sound' && c.name === 'mbEnd'), 'mbEnd cue fired');

      // Now single-ball Round 2 mode starts cleanly
      G.f.grandSoakLit = false;
      sink(G, 'vapors');
      t.expect(G.mode !== null && G.w.balls.length === 1, 'Round 2 mode starts cleanly with 1 ball live');
    },
  },
  {
    name: 'W1-P-N01 invariant: G.mb === null implies ballsInPlay <= 1 before any mode or lock starts, even with stray extra balls',
    node: true,
    async run(t) {
      const G = inPlay(102);
      // Even if G.mb were somehow null with 2 balls on the playfield, single-ball gates refuse mode/lock/Grand Soak starts
      const b2 = addBall(G.w, 200, 500, 0, 0);
      b2.held = { sw: -2, since: G.t };
      G.f.grandSoakLit = true;
      G.f.lockLit = true;
      sink(G, 'lock');
      t.equal(G.f.locks, 0, 'lockHole refuses to lock when ballsInPlay > 1');
      sink(G, 'vapors');
      t.equal([G.mode, G.mb], [null, null], 'vapors refuses Grand Soak and mode when ballsInPlay > 1');
      t.equal(api.startMode(G, 0), false, 'startMode refuses when ballsInPlay > 1');
      // Once down to 1 ball, mode and lock work normally
      drainOne(G);
      t.equal(G.w.balls.length, 1, 'back to one ball');
      G.f.grandSoakLit = false;
      sink(G, 'vapors');
      t.expect(G.mode !== null, 'mode starts once ballsInPlay === 1');
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S2-01
  {
    name: 'W1-S2-01 ramp lock qualification (one ramp a lock since the W2-B22 retune, was 1/2/3), stackable locksLit (max 3 - locks), Mystery banking, lamp display, and Tower-scaled Arlington jackpot',
    node: true,
    async run(t) {
      // W2-B22 (ruling 30) retuned the ladder from W1-S2-01's 1/2/3 to 1/1/1: each ramp lights a lock (Arlington reach 10% -> 17% in balance --check)
      t.equal(LOCK_RAMPS, [1, 1, 1], 'one ramp per lock (W2-B22 retune of the 1/2/3 ladder)');
      const G = inPlay(201);
      // OQ-WF7-W2-01: a game starts with Lock 1 lit, so the ramps bank Locks 2 and 3
      t.equal([G.f.locksLit, G.f.lockLit, G.f.towerLevel], [1, true, 0], 'a game starts with Lock 1 lit');
      // Ramp 1 -> Lock 2 banked
      hit(G, 'rampMade', { t: 'roll' });
      t.equal([G.f.locksLit, G.f.lockRamps, G.f.towerLevel], [2, 0, 0], '1st ramp banks Lock 2');
      // Lamps reflect both banked locks
      const lamps = lampStates(G, L, 0, true);
      t.equal([lamps.lockLamp0, lamps.lockLamp1, lamps.lockLamp2], [CALM.next, CALM.next, 0], 'two banked locks show on lockLamp0 and lockLamp1');
      // Ramp 2 -> Lock 3 banked
      hit(G, 'rampMade', { t: 'roll' });
      t.equal([G.f.locksLit, G.f.lockRamps, G.f.towerLevel], [3, 0, 0], '2nd ramp banks Lock 3');
      // Ramp 3 -> no fourth lock, Tower Level 1
      hit(G, 'rampMade', { t: 'roll' });
      t.equal([G.f.locksLit, G.f.lockRamps, G.f.towerLevel], [3, 0, 1], '3rd ramp: locksLit capped at 3, and it raises Tower Level 1');
      // Excess ramps cap at 3 - locks, and build nothing toward a fourth
      hit(G, 'rampMade', { t: 'roll' }); hit(G, 'rampMade', { t: 'roll' }); hit(G, 'rampMade', { t: 'roll' });
      t.equal([G.f.locksLit, G.f.lockRamps, G.f.towerLevel], [3, 0, 2], 'locksLit capped at 3 - locks; the 6th ramp raises Tower Level 2');

      // Lock all 3 banked balls in succession without needing extra ramps between them
      sink(G, 'lock');
      t.equal([G.f.locks, G.f.locksLit], [1, 2], 'Ball 1 locked, 2 banked locks remain');
      run(G, 1.5);
      for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
      sink(G, 'lock');
      t.equal([G.f.locks, G.f.locksLit], [2, 1], 'Ball 2 locked, 1 banked lock remains');
      run(G, 1.5);
      for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
      sink(G, 'lock');
      t.expect(G.mb && G.mb.kind === 'arlington', 'Ball 3 starts Arlington Multiball');
      t.equal([G.f.locks, G.f.locksLit, G.mb.jackpot], [0, 0, 75000 + 25000 * 2], 'locks reset and base jackpot scales with Tower Level 2 (125,000)');

      // Mystery 'lock' banks cleanly on top of an already-lit lock up to 3 - locks
      const H = inPlay(202);   // Lock 1 lit from the start (OQ-WF7-W2-01)
      mystery(H, 'lock');
      t.equal(H.f.locksLit, 2, 'Mystery lock stacks onto existing lit lock');
      mystery(H, 'lock'); mystery(H, 'lock');
      t.equal(H.f.locksLit, 3, 'Mystery lock caps at 3 - locks');
    },
  },
  {
    name: 'W1-S2-01 Arlington lock saucer captures fast 2000 mm/s shots (maxSpeed 2400) and package.json sim runs balance --check',
    node: true,
    async run(t) {
      const hole = spec.holes.find((h) => h.name === 'lock');
      t.equal(hole.maxSpeed, 2400, 'Arlington lock saucer maxSpeed raised to 2400 mm/s');
      // Physically shoot a ball at 2000 mm/s directly into the lock saucer (above old 1600 cap, under 2400; must capture on first pass before hitting lockBack)
      const w = createWorld(T);
      const b = addBall(w, CX, 720, 0, 2000);
      let captured = false;
      for (let i = 0; i < 3; i++) {
        step(w);
        if (b.held && b.held.sw === T.sw.lock) { captured = true; break; }
      }
      t.expect(captured, 'a 2000 mm/s center shot is captured on direct entry by the Arlington lock saucer');
      const pkg = JSON.parse(fs.readFileSync(path.join(GAME, 'package.json'), 'utf8'));
      t.expect(/tools\/balance\.mjs\s+--check/.test(pkg.scripts.sim), 'package.json sim script wires balance.mjs --check: ' + pkg.scripts.sim);
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-P-N02
  {
    name: 'W1-P-N02 Mystery excludes ball save on Expert, excludes lock during multiball or maxed locks, excludes bonusx at 5x, excludes heat during Boil, and heat reaching 143F triggers Boil',
    node: true,
    async run(t) {
      // 1. Expert difficulty: never draws 'save' across 300 draws, and even forced 'save' never sets saveUntil
      const E = inPlay(301, 'expert');
      const expPicks = new Set();
      for (let i = 0; i < 300; i++) {
        E.f.locksLit = 0; E.f.springTemp = 100; E.f.boilUntil = 0; E.player.bonusX = 1; E.f.ebLit = false; E.player.eb = 0;
        expPicks.add(mystery(E));
      }
      t.expect(!expPicks.has('save'), 'Expert never draws ball save: ' + [...expPicks].join(','));
      t.equal(E.ball.saveUntil, 0, 'Expert saveUntil stays 0 across 300 Mystery draws');
      const s0 = E.player.score;
      mystery(E, 'save');
      t.equal(E.ball.saveUntil, 0, 'even forced save on Expert never grants a ball save');
      t.equal(E.player.score - s0, 25000, 'forced save on Expert falls back to 25,000 points (AC19)');

      // 2. Multiball & maxed locks: never draws 'lock'
      const M = inPlay(302);
      api.startArlington(M);
      const mbPicks = new Set();
      for (let i = 0; i < 300; i++) mbPicks.add(mystery(M));
      t.expect(!mbPicks.has('lock'), 'multiball never draws lock: ' + [...mbPicks].join(','));
      const ms0 = M.player.score;
      mystery(M, 'lock');
      t.equal(M.player.score - ms0, 25000, 'forced lock in multiball pays 25,000 instead of no-op');

      const ML = inPlay(303);
      ML.f.locks = 1; ML.f.locksLit = 2;
      const maxLockPicks = new Set();
      for (let i = 0; i < 300; i++) maxLockPicks.add(mystery(ML));
      t.expect(!maxLockPicks.has('lock'), 'maxed locks (locks + locksLit === 3) never draws lock');

      // 3. Heat reaching 143F via Mystery triggers 143F Boil; while boiling, 'heat' is excluded
      const H = inPlay(304);
      H.f.springTemp = 135; H.f.boilUntil = 0; H.f.boils = 0;
      mystery(H, 'heat');
      t.equal(H.f.springTemp, 143, 'heat raises springTemp to 143');
      t.expect(H.f.boilUntil > H.t && H.f.boils === 1, 'Mystery heat reaching 143F triggers Boil');
      t.expect(H.cues.some((c) => c.k === 'dmd' && c.text === 'THE SPRINGS BOIL'), 'THE SPRINGS BOIL announced');
      const boilPicks = new Set();
      for (let i = 0; i < 300; i++) boilPicks.add(mystery(H));
      t.expect(!boilPicks.has('heat'), 'active Boil excludes heat from Mystery pool');

      // 4. Bonus 5x: excludes 'bonusx' from draw; forced 'bonusx' pays 25,000 overflow
      const B = inPlay(305);
      B.player.bonusX = 5;
      const bxPicks = new Set();
      for (let i = 0; i < 300; i++) bxPicks.add(mystery(B));
      t.expect(!bxPicks.has('bonusx'), 'bonusX === 5 excludes bonusx from Mystery pool');
      const bs0 = B.player.score;
      mystery(B, 'bonusx');
      t.equal([B.player.bonusX, B.player.score - bs0], [5, 25000], 'forced bonusx at 5x pays 25,000 overflow');

      // 5. AC19 universal invariant: every random draw in Expert + multiball + 5x + Boil mutates game state
      const A = inPlay(306, 'expert');
      api.startGrandSoak(A);
      A.f.boilUntil = A.t + 30; A.f.springTemp = 143; A.player.bonusX = 5; A.player.eb = 2;
      for (let i = 0; i < 50; i++) {
        const before = JSON.stringify({ s: A.player.score, r: A.f.ramps, t: A.f.towerLevel, x: A.player.bonusX, b: A.f.boilUntil, sv: A.ball.saveUntil });
        mystery(A);
        const after = JSON.stringify({ s: A.player.score, r: A.f.ramps, t: A.f.towerLevel, x: A.player.bonusX, b: A.f.boilUntil, sv: A.ball.saveUntil });
        t.expect(before !== after, 'AC19 draw #' + i + ' applies an effect even in Expert+multiball+5x+Boil');
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-P-N04 & CD-WF6-02
  {
    name: 'W1-P-N04 mulberry32 state() continues the exact PRNG sequence across save/restore',
    node: true,
    async run(t) {
      const a = makeRng(424242);
      const first = Array.from({ length: 12 }, () => a.next());
      const savedState = a.state();
      t.expect(Number.isInteger(savedState) && savedState >= 0 && savedState <= 0xffffffff, 'state() returns uint32: ' + savedState);
      const b = makeRng(savedState);
      const contA = Array.from({ length: 20 }, () => a.next());
      const contB = Array.from({ length: 20 }, () => b.next());
      t.equal(contB, contA, 'restored PRNG matches bit-for-bit continuation');
      t.expect(contB[0] !== first[0] || contB[1] !== first[1], 'continuation differs from Ball 1 prefix');
    },
  },
  {
    name: 'W1-P-N04 single-use Continue consumes resume past serve cue (CD-WF6-02), restores PRNG continuation, saves next ball, and expires stale daily resumes',
    viewports: ['desktop'],
    async run(t) {
      const readRes = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.game('setToday', '2026-11-14');
      // Capture Ball 1's initial mystery sequence for this daily seed
      await t.game('startDaily');
      await t.game('pause');
      const b1Seq = await t.page.evaluate(() => [0, 1, 2, 3, 4].map(() => window.__game.act('award')));
      // Start fresh on the same daily date, advance RNG, then drain Ball 1 to save Ball 2 resume
      await t.game('startDaily');
      await t.game('pause');
      for (let i = 0; i < 7; i++) await t.game('act', 'award');
      await t.game('setState', { player: { score: 25000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const s2 = await t.state();
      t.equal([s2.scene, s2.player.ball], ['game', 2], 'Ball 2 served');
      const saved2 = await readRes();
      t.expect(saved2 && saved2.daily === '2026-11-14' && Number.isInteger(saved2.rng) && [0, 1, 2].includes(saved2.skillLane), 'Ball 2 resume stores daily, uint32 rng state, and skillLane: ' + JSON.stringify({ daily: saved2 && saved2.daily, rng: saved2 && saved2.rng, skillLane: saved2 && saved2.skillLane }));
      // Record expected uninterrupted Ball 2 mystery draws before reloading
      const expectedB2Seq = await t.page.evaluate(() => [0, 1, 2, 3, 4].map(() => window.__game.act('award')));

      // Reload on same date -> Continue is offered -> click Continue
      await t.reload();
      await t.game('setToday', '2026-11-14');
      t.expect(await t.page.$('#b-continue') != null, 'Continue offered on same daily date');
      await t.page.click('#b-continue');
      await t.waitFrames(6);
      await t.game('pause');
      await t.game('step', 10);
      // CD-WF6-02: resume must stay null even after routeCues() processes the resumed serve cue
      t.equal(await readRes(), null, 'resume stays cleared after Continue and serve cue processing (CD-WF6-02)');
      const resumedState = await t.state();
      t.equal([resumedState.player.ball, resumedState.ball.skillLane], [2, saved2.skillLane], 'resumed Ball 2 preserves exact ball & skillLane');
      const resumedB2Seq = await t.page.evaluate(() => [0, 1, 2, 3, 4].map(() => window.__game.act('award')));
      t.equal(resumedB2Seq, expectedB2Seq, 'resumed Ball 2 replays exact PRNG continuation');
      t.expect(resumedB2Seq.join() !== b1Seq.join(), 'resumed Ball 2 does not reset to Ball 1 RNG sequence');

      // Reload mid-Ball 2 -> Continue must NOT be offered again (no infinite save-scumming)
      await t.reload();
      await t.game('setToday', '2026-11-14');
      t.equal(await t.page.$('#b-continue'), null, 'no second Continue after reloading mid-Ball 2');

      // Start fresh, drain Ball 1 -> Ball 2 saved -> advance date to 2026-11-15 -> stale daily resume must expire
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { player: { score: 12000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      t.expect((await readRes()).daily === '2026-11-14', 'fresh daily Ball 2 saved for 2026-11-14');
      await t.reload();
      await t.game('setToday', '2026-11-15');
      t.equal(await t.page.$('#b-continue'), null, 'stale daily resume (2026-11-14 on 2026-11-15) is expired and not offered (CD-WF6-02)');
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
