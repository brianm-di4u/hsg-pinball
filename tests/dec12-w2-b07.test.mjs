// Pipeline dec12 Wave 2, Batch W2-B07:
// - W1-P-N05: Vapors Mystery eligibility (save extension + Tower/lock progress) & stale forced fallback sound/label sync
// - W1-S2-09: Continue rebases remaining Boil window once and cools legacy hot saves to 120 F
// - W1-S4-03 (merged W1-S3-08): Multiball restart promised at Arlington or Vapors preserved over lit Valley (already_done in 1dbccde; verified here)
// - W1-S5-05 (merged W1-S1-05, W1-S2-05): Arlington jackpot ramp still advances capped Tower level independently; cap suppresses false level/progress cues
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, mystery, HEAT, MB_RESTART_SECS, multiballRescueActive } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW } from '../src/js/sim/lamps.js';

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

function holdAll(G) {
  for (const b of G.w.balls) {
    if (b.held && b.held.drained) continue;
    Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
  }
}

function runHeld(G, secs) {
  for (let i = 0; i < Math.round(secs * 120); i++) {
    holdAll(G);
    tick(G);
  }
}

function hit(G, name, extra = {}) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  G.w.events.push({ t: extra.t || 'roll', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500, ...extra });
  tick(G);
}

function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole);
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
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

const dmds = (G) => G.cues.filter((c) => c.k === 'dmd');
const sounds = (G) => G.cues.filter((c) => c.k === 'sound');

const MYSTERY_SOUND_FOR = {
  '10,000 POINTS': 'payPts',
  '25,000 POINTS': 'payPts',
  'LOCK IS LIT': 'lit',
  'SPRINGS +10°F': 'payHeat',
  'TOWER +1 RAMP': 'towerUp',
  'BALL SAVE 15 SEC': 'saveOn',
  'BONUS +1X': 'multUp',
  'EXTRA BALL LIT': 'lit',
};

function setupSeededSoakMystery(seed) {
  const G = inPlay(seed, 'easy');
  api.startGrandSoak(G);
  runHeld(G, 3);   // 20s Easy multiball save -> 17s remaining (> 15s)
  G.f.towerLevel = 3;
  G.f.ramps = 9;
  G.f.locks = 0;
  G.f.locksLit = 3;
  G.f.mysteryLit = true;
  return G;
}

function takeVaporsMystery(G) {
  const before = {
    score: G.player.score,
    saveUntil: G.ball.saveUntil,
    ramps: G.f.ramps,
    towerLevel: G.f.towerLevel,
    locksTotal: G.f.locks + G.f.locksLit,
    springTemp: G.f.springTemp,
    boilUntil: G.f.boilUntil,
    bonusX: G.player.bonusX,
    ebsLit: G.f.ebsLit,
  };
  G.cues.length = 0;
  sink(G, 'vapors');
  runHeld(G, 1.4);   // let the 1.15s payoff sound fire
  const after = {
    score: G.player.score,
    saveUntil: G.ball.saveUntil,
    ramps: G.f.ramps,
    towerLevel: G.f.towerLevel,
    locksTotal: G.f.locks + G.f.locksLit,
    springTemp: G.f.springTemp,
    boilUntil: G.f.boilUntil,
    bonusX: G.player.bonusX,
    ebsLit: G.f.ebsLit,
  };
  const reelDmd = dmds(G).find((c) => c.anim && c.anim.kind === 'reels') || null;
  const snds = sounds(G).map((c) => c.name);
  return { before, after, reelDmd, snds };
}

export const tests = [
  {
    name: 'W1-P-N05 node: Vapors Mystery excludes non-extending save and useless capped Tower ramp on Easy seeds 5 & 8, aligns forced fallback label/sound, keeps positive controls, and stays deterministic',
    node: true,
    async run(t) {
      // 1. Exact reported Easy seeds 5 & 8: two-ball Grand Soak, tower 3/9 ramps, locks full, >15s save left, take Vapors after 3s
      for (const seed of [5, 8]) {
        const G1 = setupSeededSoakMystery(seed);
        t.expect(G1.ball.saveUntil - G1.t > 15, `seed ${seed}: >15s save remaining before Vapors (${(G1.ball.saveUntil - G1.t).toFixed(2)}s)`);
        const r1 = takeVaporsMystery(G1);
        t.equal(G1.f.mysteryLit, false, `seed ${seed}: Mystery consumed`);
        t.expect(r1.reelDmd != null, `seed ${seed}: reels DMD emitted`);
        t.expect(r1.reelDmd.sub !== 'BALL SAVE 15 SEC', `seed ${seed}: never announces non-extending ball save: ${r1.reelDmd.sub}`);
        t.expect(r1.reelDmd.sub !== 'TOWER +1 RAMP', `seed ${seed}: never announces useless capped Tower ramp: ${r1.reelDmd.sub}`);
        const extraScore = r1.after.score - r1.before.score - 5000;
        const effectiveBenefit = extraScore > 0
          || r1.after.saveUntil > r1.before.saveUntil
          || r1.after.towerLevel > r1.before.towerLevel
          || r1.after.locksTotal > r1.before.locksTotal
          || r1.after.springTemp > r1.before.springTemp
          || r1.after.boilUntil > r1.before.boilUntil
          || r1.after.bonusX > r1.before.bonusX
          || r1.after.ebsLit > r1.before.ebsLit;
        t.expect(effectiveBenefit, `seed ${seed}: consumed Mystery grants effective benefit beyond 5,000 scoop credit (${r1.reelDmd.sub}, extraScore=${extraScore})`);
        const wantSound = MYSTERY_SOUND_FOR[r1.reelDmd.sub];
        t.expect(wantSound && r1.snds.includes(wantSound), `seed ${seed}: payoff sound ${wantSound} matches reel label ${r1.reelDmd.sub}: ${r1.snds.join(',')}`);
        t.expect(!r1.snds.includes('saveOn') && !r1.snds.includes('towerUp'), `seed ${seed}: no stale saveOn/towerUp sound`);

        // Determinism: identical input history repeats bit-for-bit
        const G2 = setupSeededSoakMystery(seed);
        const r2 = takeVaporsMystery(G2);
        t.equal(r2, r1, `seed ${seed}: matching input history repeats deterministically`);
      }

      // 2. Broad pool check: with >15s save left and capped Tower + locks full/multiball, neither 'save' nor 'tower' is ever drawn
      const P = setupSeededSoakMystery(77);
      const picks = new Set();
      for (let i = 0; i < 300; i++) {
        P.ball.saveUntil = P.t + 18;
        P.f.towerLevel = 3; P.f.ramps = 9; P.f.locks = 0; P.f.locksLit = 3;
        picks.add(mystery(P));
      }
      t.expect(!picks.has('save') && !picks.has('tower'), '300 draws exclude non-extending save and useless capped tower: ' + [...picks].join(','));

      // 3. Stale forced outcomes fall back to 25,000 POINTS and play payPts (matching the applied reward, not stale sound)
      for (const [label, setup, forced, forbiddenSound] of [
        ['forced save with >15s left', () => { const G = inPlay(11, 'easy'); G.ball.saveUntil = G.t + 18; return G; }, 'save', 'saveOn'],
        ['forced save on Expert', () => inPlay(12, 'expert'), 'save', 'saveOn'],
        ['forced tower at cap in multiball', () => setupSeededSoakMystery(13), 'tower', 'towerUp'],
        ['forced tower at cap with locks full single-ball', () => { const G = inPlay(14); G.f.towerLevel = 3; G.f.ramps = 9; G.f.locks = 1; G.f.locksLit = 2; return G; }, 'tower', 'towerUp'],
        ['forced lock when locks full', () => { const G = inPlay(15); G.f.locks = 1; G.f.locksLit = 2; return G; }, 'lock', 'lit'],
        ['forced heat during Boil', () => { const G = inPlay(16); G.f.springTemp = 143; G.f.boilUntil = G.t + 20; return G; }, 'heat', 'payHeat'],
        ['forced bonusx at 5x', () => { const G = inPlay(17); G.player.bonusX = 5; return G; }, 'bonusx', 'multUp'],
        ['forced eb at cap', () => { const G = inPlay(18); G.player.eb = 2; return G; }, 'eb', 'lit'],
      ]) {
        const G = setup();
        const s0 = G.player.score, sv0 = G.ball.saveUntil, r0 = G.f.ramps, t0 = G.f.towerLevel;
        G.cues.length = 0;
        const applied = mystery(G, forced);
        runHeld(G, 1.4);
        const rd = dmds(G).find((c) => c.anim && c.anim.kind === 'reels');
        const sn = sounds(G).map((c) => c.name);
        t.equal(applied, 'pts25', `${label}: returns applied fallback pts25`);
        t.equal(G.player.score - s0, 25000, `${label}: pays 25,000 fallback`);
        t.equal([G.ball.saveUntil, G.f.ramps, G.f.towerLevel], [sv0, r0, t0], `${label}: does not mutate stale save/ramp/tower counters`);
        t.equal(rd && rd.sub, '25,000 POINTS', `${label}: reel label matches 25,000 POINTS`);
        t.expect(sn.includes('payPts') && !sn.includes(forbiddenSound), `${label}: payoff sound is payPts (not ${forbiddenSound}): ${sn.join(',')}`);
      }

      // 4. Positive controls: below-cap Tower, capped Tower with eligible single-ball lock, shorter save (<15s), and Expert control
      // 4a. Below-cap Tower (level 2, 7 ramps -> partial useful progress to 8 ramps; 8 ramps -> level 3)
      {
        const G = inPlay(21, 'easy');
        G.f.towerLevel = 2; G.f.ramps = 7; G.f.locks = 0; G.f.locksLit = 3;
        const pool = new Set();
        for (let i = 0; i < 200; i++) { G.f.towerLevel = 2; G.f.ramps = 7; pool.add(mystery(G)); }
        t.expect(pool.has('tower'), 'below-cap Tower keeps tower eligible even with locks full');
        G.f.towerLevel = 2; G.f.ramps = 8; G.cues.length = 0;
        const id = mystery(G, 'tower'); runHeld(G, 1.4);
        t.equal([id, G.f.ramps, G.f.towerLevel], ['tower', 9, 3], 'below-cap Tower advances ramps and reaches level 3');
        t.expect(sounds(G).some((c) => c.name === 'towerUp'), 'below-cap Tower plays towerUp');
      }
      // 4b. Capped Tower (level 3) with eligible single-ball lock (locks + locksLit < 3)
      {
        const G = inPlay(22, 'easy');
        G.f.towerLevel = 3; G.f.ramps = 9; G.f.locks = 0; G.f.locksLit = 1;
        const pool = new Set();
        for (let i = 0; i < 200; i++) { G.f.towerLevel = 3; G.f.ramps = 9; G.f.locks = 0; G.f.locksLit = 1; pool.add(mystery(G)); }
        t.expect(pool.has('tower'), 'capped Tower with eligible single-ball lock keeps tower eligible');
        G.f.towerLevel = 3; G.f.ramps = 9; G.f.locks = 0; G.f.locksLit = 1; G.cues.length = 0;
        const id = mystery(G, 'tower'); runHeld(G, 1.4);
        const rd = dmds(G).find((c) => c.anim && c.anim.kind === 'reels');
        t.equal([id, G.f.towerLevel, G.f.locksLit], ['tower', 3, 2], 'capped Tower with eligible lock advances legal lock');
        t.expect(rd && rd.sub === 'LOCK IS LIT' && sounds(G).some((c) => c.name === 'lit'), 'capped Tower lighting a lock matches LOCK IS LIT + lit sound');
      }
      // 4c. Shorter save (<15s left on Easy) extends saveUntil cleanly
      {
        const G = inPlay(23, 'easy');
        G.ball.saveUntil = G.t + 10;
        const pool = new Set();
        for (let i = 0; i < 200; i++) { G.ball.saveUntil = G.t + 10; pool.add(mystery(G)); }
        t.expect(pool.has('save'), 'shorter save (<15s left) keeps save eligible');
        G.ball.saveUntil = G.t + 10; G.cues.length = 0;
        const id = mystery(G, 'save'); runHeld(G, 1.4);
        t.expect(id === 'save' && G.ball.saveUntil >= G.t + 13.5, 'shorter save extends saveUntil to t + 15s');
        t.expect(sounds(G).some((c) => c.name === 'saveOn'), 'eligible save plays saveOn');
      }
      // 4d. Expert control receives no save
      {
        const E = inPlay(24, 'expert');
        const pool = new Set();
        for (let i = 0; i < 200; i++) { E.ball.saveUntil = 0; pool.add(mystery(E)); }
        t.expect(!pool.has('save') && E.ball.saveUntil === 0, 'Expert control never draws or receives ball save');
      }
    },
  },
  {
    name: 'W1-P-N05 browser: Vapors Mystery on Easy seeds 5 & 8 shows real applied award on DMD reels with matching audio and no useless save/tower draw',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      for (const seed of [5, 8]) {
        await t.game('newGame', { balls: 3, seed, difficulty: 'easy' });
        await t.game('pause');
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('act', 'multiball', 'soak');
        await t.game('step', 360);
        await t.game('setState', {
          features: { towerLevel: 3, ramps: 9, locks: 0, locksLit: 3, mysteryLit: true },
        });
        await t.game('act', 'dmdClear');
        const before = await t.state();
        t.expect(before.ball.saveUntil - before.t > 15, `seed ${seed}: >15s save left in browser`);
        await t.game('act', 'switch', 'vapors', 'hole');
        await t.game('step', 4);
        await t.waitFrames(2);
        const cur = await t.state();
        t.expect(cur.features.mysteryLit === false, `seed ${seed}: Mystery consumed on live page`);
        t.expect(cur.dmd && cur.dmd.text === 'THE VAPORS', `seed ${seed}: DMD shows THE VAPORS reels: ${JSON.stringify(cur.dmd)}`);
        const sub = cur.dmd ? cur.dmd.sub : '';
        t.expect(sub !== 'BALL SAVE 15 SEC' && sub !== 'TOWER +1 RAMP', `seed ${seed}: DMD shows real award instead of useless save/tower: ${sub}`);
        t.expect(cur.player.score - before.player.score > 5000 || cur.features.springTemp > before.features.springTemp || cur.player.bonusX > before.player.bonusX || cur.features.ebsLit > before.features.ebsLit,
          `seed ${seed}: live Mystery grants real benefit beyond 5,000 scoop credit (${sub})`);
        await t.shot('w1-p-n05-seed' + seed, { wait: false });
      }
    },
  },
  {
    name: 'W1-S2-09 browser: Continue rebases remaining Boil window once to match uninterrupted twin, cools legacy hot save to 120F, and leaves no reusable resume',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });

      const readRes = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      const waitSave = () => t.page.waitForFunction(() => !window.__game.boundaryPending, null, { timeout: 6000 });

      // 1. Start Standard Ball 1, trigger one real Boil (143F, boils=1, 20s left at drain), drain to serve Ball 2
      await t.game('newGame', { balls: 3, seed: 31, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', {
        player: { score: 15000 },
        features: { springTemp: 141, boilUntil: 0, boils: 0, row: [0, 0, 0, 0, 0, 0, 0, 0] },
        ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 },
      });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'bumper1', 'bumper');
      await t.game('step', 1);
      const afterBoil = await t.state();
      t.equal([afterBoil.features.springTemp, afterBoil.features.boils], [143, 1], 'Ball 1 enters Boil #1 at 143F');
      // Advance 10s so ~20s of Boil remain before draining Ball 1 (minus 2.6s bonus -> ~17.4s left at Ball 2 serve)
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      for (let k = 0; k < 10; k++) {
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 120);
      }
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 120; i++) {
        await t.game('step', 4);
        const st = await t.state();
        if (st.scene === 'game' && st.player.ball === 2) break;
      }
      await waitSave();

      const serveUninterrupted = await t.state();
      t.equal([serveUninterrupted.scene, serveUninterrupted.player.ball, serveUninterrupted.features.springTemp, serveUninterrupted.features.boils],
        ['game', 2, 143, 1], 'Ball 2 served at 143F with boils=1');
      const twinRemAtServe = serveUninterrupted.features.boilUntil - serveUninterrupted.t;
      t.expect(twinRemAtServe > 12 && twinRemAtServe < 20, `Ball 2 serve has ~17s Boil remaining: ${twinRemAtServe.toFixed(2)}s`);

      const saved = await readRes();
      t.expect(saved && saved.v === 1 && typeof saved.boilLeft === 'number' && Math.abs(saved.boilLeft - twinRemAtServe) < 0.1,
        'v1 Ball 2 checkpoint stores relative boilLeft matching serve boundary: ' + JSON.stringify({ boilLeft: saved && saved.boilLeft, twinRemAtServe }));

      // Helper to exercise the same pre-expiry and post-expiry switch sequence from Ball 2 serve
      const runBall2Ledger = async (remExpected) => {
        const s0 = await t.state();
        const rem0 = s0.features.boilUntil - s0.t;
        // Put ball in play cleanly without skill-shot bonus, advance 2.0s before expiry
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        for (let k = 0; k < 2; k++) { await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('step', 120); }
        const pre0 = await t.state();
        await t.game('act', 'switch', 'bhSuperior', 'hit');
        await t.game('step', 1);
        const preHouse = await t.state();
        const hotHouseDelta = preHouse.player.score - pre0.player.score;
        await t.game('act', 'switch', 'laneS', 'roll');
        await t.game('step', 1);
        const preLane = await t.state();
        // Step past original remaining window expiry
        const ticksToExpire = Math.ceil((remExpected - 1.5) * 120);
        for (let left = ticksToExpire; left > 0;) {
          const chunk = Math.min(120, left);
          await t.game('act', 'placeBall', 250, 500, 0, 0);
          await t.game('step', chunk);
          left -= chunk;
        }
        const postCool = await t.state();
        const coolScore0 = postCool.player.score;
        await t.game('act', 'switch', 'bhHale', 'hit');
        await t.game('step', 1);
        const postHouse = await t.state();
        const coldHouseDelta = postHouse.player.score - coolScore0;
        await t.game('act', 'switch', 'laneP', 'roll');
        await t.game('step', 1);
        const postLane = await t.state();
        return {
          rem0,
          hotHouseDelta,
          preBoils: preLane.features.boils,
          preTemp: preLane.features.springTemp,
          coolTemp: postCool.features.springTemp,
          coolUntil: postCool.features.boilUntil,
          coolBoils: postCool.features.boils,
          coldHouseDelta,
          postLaneTemp: postLane.features.springTemp,
          postLaneBoils: postLane.features.boils,
        };
      };

      // 2. Run uninterrupted twin ledger
      const twin = await runBall2Ledger(twinRemAtServe);
      t.equal([twin.hotHouseDelta, twin.preBoils, twin.coolTemp, twin.coolUntil, twin.coldHouseDelta, twin.postLaneTemp, twin.postLaneBoils],
        [6000, 1, 120, 0, 3000, 122, 1], 'uninterrupted twin: 6000 hot house, boils=1, cools to 120, 3000 cold house, lane warms to 122');

      // 3. Reload from the saved Ball 2 checkpoint and Continue -> must match uninterrupted twin identically!
      await t.page.evaluate((r) => localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)), saved);
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-continue');
      await t.waitFrames(4);
      await t.game('pause');
      await t.game('step', 1);
      await waitSave();
      t.equal(await readRes(), null, 'single-use Continue consumes checkpoint and leaves no reusable resume');

      const cont = await runBall2Ledger(twinRemAtServe);
      t.expect(Math.abs(cont.rem0 - twin.rem0) < 0.35, `Continued remaining Boil window matches uninterrupted twin (${cont.rem0.toFixed(2)}s vs ${twin.rem0.toFixed(2)}s)`);
      t.equal([cont.hotHouseDelta, cont.preBoils, cont.coolTemp, cont.coolUntil, cont.coldHouseDelta, cont.postLaneTemp, cont.postLaneBoils],
        [6000, 1, 120, 0, 3000, 122, 1], 'Continued game matches uninterrupted twin ledger identically');
      t.equal(await readRes(), null, 'still no reusable resume written during resumed Ball 2');

      // 4. Daily table variant: active Boil on Daily Ball 2 Continue preserves remaining window and single-use consumption
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', {
        player: { score: 20000 },
        features: { springTemp: 141, boilUntil: 0, boils: 0, row: [0, 0, 0, 0, 0, 0, 0, 0] },
        ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 },
      });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'bumper1', 'bumper');
      await t.game('step', 1);
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 120; i++) {
        await t.game('step', 4);
        const st = await t.state();
        if (st.scene === 'game' && st.player.ball === 2) break;
      }
      await waitSave();
      const dailySaved = await readRes();
      t.expect(dailySaved && !!dailySaved.daily && dailySaved.boilLeft > 20 && dailySaved.boilLeft <= HEAT.boilSecs,
        'Daily Ball 2 checkpoint stores relative boilLeft: ' + JSON.stringify({ daily: dailySaved && dailySaved.daily, boilLeft: dailySaved && dailySaved.boilLeft }));
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-continue');
      await t.waitFrames(4);
      await t.game('pause');
      await t.game('step', 1);
      await waitSave();
      const dCont = await t.state();
      t.equal([await readRes(), !!dCont.daily, dCont.features.springTemp, dCont.features.boils], [null, true, 143, 1],
        'Daily Continue consumes checkpoint once and keeps 143F with boils=1');
      t.expect(dCont.features.boilUntil - dCont.t > 20, 'Daily Continue rebases remaining Boil duration');

      // 5. Legacy hot save control (no boilLeft field, features.springTemp === 143, features.boilUntil > 0, boils === 1):
      //    must normalize to cooled 120F and never mint a fresh Boil on the next heated switch!
      const legacy = JSON.parse(JSON.stringify(saved));
      delete legacy.boilLeft;
      legacy.features.springTemp = 143;
      legacy.features.boilUntil = 48.5;
      legacy.features.boils = 1;
      await t.page.evaluate((r) => localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)), legacy);
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-continue');
      await t.waitFrames(4);
      await t.game('pause');
      await t.game('step', 1);
      await waitSave();
      t.equal(await readRes(), null, 'legacy hot Continue is single-use');

      const leg0 = await t.state();
      t.equal([leg0.features.springTemp, leg0.features.boilUntil, leg0.features.boils], [120, 0, 1],
        'legacy hot save normalizes to cooled 120F with boilUntil=0 and boils=1');
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      const legScore0 = (await t.state()).player.score;
      await t.game('act', 'switch', 'bhSuperior', 'hit');
      await t.game('step', 1);
      const legHouse = await t.state();
      await t.game('act', 'switch', 'laneS', 'roll');
      await t.game('step', 1);
      const legLane = await t.state();
      t.equal([legHouse.player.score - legScore0, legLane.features.boils, legLane.features.boilUntil, legLane.features.springTemp],
        [3000, 1, 0, 122], 'legacy hot save pays unboiled 3,000, mints no fresh Boil, and warms 120->122F');
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];


