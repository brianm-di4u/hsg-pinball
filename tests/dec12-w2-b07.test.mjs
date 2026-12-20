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
  {
    name: 'W1-S4-03 node: fourth win stacked over Grand Soak 7/8 preserves 10s two-hole restart at Arlington or Vapors, keeps Valley banked until expiry, allows Raid+Super & Raid+restart combos, and never stacks/double-restarts',
    node: true,
    async run(t) {
      const setupStackedFourthWin = (seed, mbKind = 'soak') => {
        const G = inPlay(seed);
        G.f.modesWon = [1, 1, 1, 0, 0, 0];   // 3 prior wins (Soak, Derby, Raid)
        G.f.modesPlayed = [1, 1, 1, 0, 0, 0];
        api.startMode(G, 3);   // Tower Climb (index 3)
        runHeld(G, 2.4);
        hit(G, 'rampMade'); hit(G, 'rampMade');   // Tower 2/3
        t.equal([G.mode && G.mode.id, G.mode && G.mode.progress, G.f.wizardLit], ['tower', 2, false], 'Tower 2/3 with 3 prior wins');
        if (mbKind === 'soak') {
          api.startGrandSoak(G);
          runHeld(G, 2);
          G.mb.hit = [1, 1, 1, 1, 1, 1, 1, 0];   // 7/8 houses collected
        } else {
          api.startArlington(G);
          runHeld(G, 3);
        }
        G.ball.saveUntil = 0;   // after save expiry
        hit(G, 'rampMade');   // wins Tower -> 4th win lights wizardLit during multiball!
        t.equal([G.mode, G.f.wizardLit], [null, true], mbKind + ': 4th win lights wizardLit during multiball');
        G.cues.length = 0;
        while (G.w.balls.filter((b) => !(b.held && b.held.drained)).length > 1) drainOne(G);
        t.expect(G.mb === null && G.ball.mbRestart && G.ball.mbRestart.kind === mbKind, mbKind + ': dropping to 1 ball opens 10s restart offer');
        t.expect(dmds(G).some((c) => c.text === 'RESTART MULTIBALL' && c.sub === 'ARLINGTON OR VAPORS'), mbKind + ': advertises ARLINGTON OR VAPORS');
        t.equal(multiballRescueActive(G), true, mbKind + ': multiballRescueActive is true');
        const stNow = lampStates(G, L, 0.25, false, null);
        t.equal([stNow.arrowLock, stNow.arrowVapors], [1, 1], mbKind + ': both rescue arrows full bright on peak');
        runHeld(G, 0.8);   // past any 0.7s jackpot light show so full blink phase is exercised
        const stPeak = lampStates(G, L, 0.25, false, null);
        const stTrough = lampStates(G, L, 0.05, false, null);
        t.equal([stPeak.arrowLock, stPeak.arrowVapors, stTrough.arrowLock, stTrough.arrowVapors], [1, 1, 0.15, 0.15], mbKind + ': both rescue arrows stay synchronized fast and un-overwritten');
        return G;
      };

      // 1. Grand Soak 7/8 + 4th win AND Arlington + 4th win: both advertised saucers restart once inside 10s, keeping wizardLit banked
      for (const mbKind of ['soak', 'arlington']) {
        for (const hole of ['vapors', 'lock']) {
          const G = setupStackedFourthWin(401, mbKind);
          G.cues.length = 0;
          sink(G, hole);
          t.expect(G.mb && G.mb.kind === mbKind && G.mb.restarted === true, `${mbKind} via ${hole}: restarts named multiball once`);
          t.equal([G.ball.mbRestart, G.f.wizardLit], [null, true], `${mbKind} via ${hole}: clears offer and keeps 4th-win Valley banked`);
          if (mbKind === 'soak') t.equal(G.mb.hit.reduce((a, b) => a + b, 0), 7, `soak via ${hole}: retains 7/8 Bathhouse Row progress`);
          t.expect(dmds(G).some((c) => c.text === 'MULTIBALL RESTARTED'), `${mbKind} via ${hole}: emits MULTIBALL RESTARTED`);
          // Drop restarted multiball back to 1 ball -> NO extra restart, no stacked multiballs
          G.ball.saveUntil = 0;
          runHeld(G, 3);
          while (G.w.balls.filter((b) => !(b.held && b.held.drained)).length > 1) drainOne(G);
          t.equal([G.mb, G.ball.mbRestart, G.f.wizardLit], [null, null, true], `${mbKind} via ${hole}: no second restart; Valley still banked`);
          // Now ordinary single-ball Vapors launches Valley!
          sink(G, 'vapors');
          t.expect(G.mb && G.mb.kind === 'valley' && !G.f.wizardLit, `${mbKind} via ${hole}: Valley launches cleanly in ordinary single-ball play`);
        }

        // Waiting out the 10s offer expires rescue and permits Valley at Vapors
        const Gexp = setupStackedFourthWin(402, mbKind);
        runHeld(Gexp, MB_RESTART_SECS + 0.25);
        t.equal([Gexp.ball.mbRestart, multiballRescueActive(Gexp), Gexp.f.wizardLit], [null, false, true], `${mbKind} expired: rescue cleared, Valley stays lit`);
        const stExp = lampStates(Gexp, L, 0.25, false, null);
        t.equal(stExp.arrowVapors, 1, `${mbKind} expired: arrowVapors stays fast for lit Valley`);
        sink(Gexp, 'vapors');
        t.expect(Gexp.mb && Gexp.mb.kind === 'valley' && !Gexp.f.wizardLit, `${mbKind} expired: Vapors launches banked Valley`);
      }

      // 2. Simultaneous Raid Phase 2 + Grand Soak Super Jackpot collect on one Vapors shot stays intact (CD-WF1-09)
      {
        const G = inPlay(403);
        api.startMode(G, 2); runHeld(G, 2.4);   // Raid! 1967
        api.startGrandSoak(G); runHeld(G, 2);
        G.mb.hit = [1, 1, 1, 1, 1, 1, 1, 1];
        G.mb.superLit = true;
        G.mode.phase = 2; G.mode.lit = []; G.mode.data.value = 50000;
        const s0 = G.player.score;
        G.cues.length = 0;
        sink(G, 'vapors');
        t.equal([G.mb.superLit, G.mode, G.f.modesWon[2]], [false, null, 1], 'simultaneous Raid Phase 2 + Grand Soak Super Jackpot collects both');
        t.expect(G.player.score - s0 >= 305000, 'both Super Jackpot and Raid hurry-up paid: ' + (G.player.score - s0));
      }

      // 3. Raid Phase 2 + mbRestart (with and without wizardLit) combines Raid collect and multiball restart at Vapors; Arlington restarts without discarding Raid
      for (const withWiz of [false, true]) {
        const Gv = inPlay(404);
        if (withWiz) { Gv.f.modesWon = [1, 1, 0, 1, 1, 0]; Gv.f.wizardLit = true; }
        api.startMode(Gv, 2); runHeld(Gv, 2.4);
        Gv.mode.phase = 2; Gv.mode.lit = []; Gv.mode.data.value = 100000;
        api.startGrandSoak(Gv); runHeld(Gv, 2);
        Gv.ball.saveUntil = 0;
        drainOne(Gv);
        const stBoth = lampStates(Gv, L, 0.25, false, null);
        t.equal([stBoth.arrowLock, stBoth.arrowVapors], [1, 1], `Raid+restart (wiz=${withWiz}): both arrows lit`);
        Gv.cues.length = 0;
        sink(Gv, 'vapors');
        t.expect(Gv.mb && Gv.mb.kind === 'soak' && Gv.mb.restarted && Gv.f.modesWon[2] === 1, `Raid+restart (wiz=${withWiz}) via Vapors: collects Raid AND restarts Grand Soak`);
        if (withWiz) t.equal(Gv.f.wizardLit, true, 'Raid+restart (wiz=true) via Vapors: preserves banked Valley');
      }
    },
  },
  {
    name: 'W1-S5-05 node: Arlington jackpot ramp advances Tower on every 3rd ramp independently of jackpot, keeps jackpot priority & single-ball lock rules, suppresses false cap level/progress, and agrees with bonus & lamps',
    node: true,
    async run(t) {
      // 1. s5-tower-third-jackpot: Arlington jackpot ready, 8 lifetime ramps, Tower level 2 -> ramp 9 reaches level 3, jackpot pays once prominently; ramp 10 capped with no next-level promise
      {
        const G = inPlay(501);
        G.f.ramps = 8; G.f.towerLevel = 2; G.f.locks = 0; G.f.locksLit = 3;
        api.startArlington(G);
        runHeld(G, 3);
        G.mb.jackpotLit = true;
        const jpVal = G.mb.jackpot, s0 = G.player.score;
        G.cues.length = 0;
        hit(G, 'rampMade');
        const jpDmds = dmds(G).filter((c) => c.text === 'JACKPOT');
        t.equal([G.f.ramps, G.f.towerLevel, G.mb.jackpotLit, G.f.jackpots], [9, 3, false, 1], 'Arlington 9th jackpot ramp reaches Tower level 3 and pays jackpot once');
        t.equal(G.player.score - s0, (10000 + 5000 * 2) + jpVal, 'ramp base + single Arlington jackpot paid');
        t.equal(jpDmds.length, 1, 'JACKPOT DMD stays prominent');
        t.expect(sounds(G).some((c) => c.name === 'jackpot') && !sounds(G).some((c) => c.name === 'towerUp'), 'jackpot cue keeps audio priority over towerUp');
        // Ramp 10 with no eligible new lock: stays capped at 3 and promises no 4th level
        G.cues.length = 0;
        hit(G, 'rampMade');
        t.equal([G.f.ramps, G.f.towerLevel], [10, 3], '10th ramp stays capped at Tower 3');
        t.expect(!dmds(G).some((c) => /MORE FOR NEXT LEVEL|TOWER LEVEL/.test(c.text + ' ' + c.sub)), 'capped 10th ramp promises no 4th level: ' + JSON.stringify(dmds(G)));

        // Compare ordinary 9th ramp (single-ball, no jackpot): also reaches level 3 with TOWER LEVEL 3 cue
        const C = inPlay(501);
        C.f.ramps = 8; C.f.towerLevel = 2; C.f.locks = 0; C.f.locksLit = 3;
        C.cues.length = 0;
        hit(C, 'rampMade');
        t.equal([C.f.ramps, C.f.towerLevel], [9, 3], 'ordinary 9th ramp reaches Tower level 3');
        t.expect(dmds(C).some((c) => c.text === 'TOWER LEVEL 3') && sounds(C).some((c) => c.name === 'towerUp'), 'ordinary 9th ramp announces TOWER LEVEL 3 + towerUp');
      }

      // 2. pin-vp-tower-cap & tower-jackpot-third: ramp 3 & ramp 6 during Arlington jackpot, unlit control, capped table 3 more ramps (10, 11, 12), locks, lamps, and end-of-ball bonus agreement
      {
        const G = inPlay(502);
        G.f.ramps = 2; G.f.towerLevel = 0; G.f.locks = 0; G.f.locksLit = 0;
        api.startArlington(G);
        runHeld(G, 3);
        G.mb.jackpotLit = true;
        const locksBefore = G.f.locks + G.f.locksLit;
        const jp1 = G.mb.jackpot, sc1 = G.player.score;
        G.cues.length = 0;
        hit(G, 'rampMade');   // ramp 3 -> Tower 1 + jackpot
        t.equal([G.f.ramps, G.f.towerLevel, G.mb.jackpotLit, G.f.locks + G.f.locksLit], [3, 1, false, locksBefore], 'ramp 3 raises Tower to 1, pays jackpot once, lights no multiball lock');
        t.equal(G.player.score - sc1, 10000 + jp1, 'ramp 3 score = 10,000 + jackpot');
        runHeld(G, 0.8);   // let 0.7s jackpot light show finish before checking steady Tower lamps
        t.equal([lampStates(G, L, 0.25).tower0, lampStates(G, L, 0.25).tower1], [1, 0], 'tower0 lamp lit at level 1');

        // Advance to ramp 5 then hit ramp 6 with jackpot lit -> Tower 2
        hit(G, 'rampMade'); hit(G, 'rampMade');   // ramps 4, 5
        G.ball.lastMajor = { t: -10, side: '' }; G.ball.combo = 0;   // isolate ramp 6 score from combo chain
        G.mb.jackpotLit = true;
        const jp2 = G.mb.jackpot, sc2 = G.player.score;
        hit(G, 'rampMade');   // ramp 6 -> Tower 2 + jackpot
        t.equal([G.f.ramps, G.f.towerLevel, G.f.locks + G.f.locksLit], [6, 2, locksBefore], 'ramp 6 raises Tower to 2 with no extra multiball lock');
        t.equal(G.player.score - sc2, (10000 + 5000 * 1) + jp2, 'ramp 6 pays level-1 ramp base + jackpot');

        // Advance to ramp 9 with jackpot lit -> Tower 3
        hit(G, 'rampMade'); hit(G, 'rampMade');
        G.mb.jackpotLit = true;
        hit(G, 'rampMade');
        t.equal([G.f.ramps, G.f.towerLevel], [9, 3], 'ramp 9 reaches Tower 3');

        // Drain all balls -> end-of-ball bonus TOWER line must equal towerLevel * 10,000 = 30,000
        G.ball.saveUntil = 0;
        while (G.w.balls.filter((b) => !(b.held && b.held.drained)).length > 0) drainOne(G);
        const towerBonus = G.bonus && G.bonus.parts.find(([k]) => k === 'TOWER');
        t.equal(towerBonus, ['TOWER', 30000], 'end-of-ball TOWER bonus agrees with Tower level 3');

        // Control: Arlington active with jackpot UNLIT at ramp 2 -> ramp 3 raises Tower to 1, no extra lock, announces TOWER LEVEL 1
        const U = inPlay(503);
        U.f.ramps = 2; U.f.towerLevel = 0; U.f.locks = 0; U.f.locksLit = 0;
        api.startArlington(U);
        runHeld(U, 3);
        U.mb.jackpotLit = false;
        U.cues.length = 0;
        hit(U, 'rampMade');
        t.equal([U.f.ramps, U.f.towerLevel, U.f.locks + U.f.locksLit], [3, 1, 0], 'unlit Arlington ramp 3 raises Tower to 1 with no extra lock');
        t.expect(dmds(U).some((c) => c.text === 'TOWER LEVEL 1') && sounds(U).some((c) => c.name === 'towerUp'), 'unlit Arlington ramp 3 announces TOWER LEVEL 1');

        // Capped single-ball table (level 3, all locks full, no mode): 3 more ramps (10, 11, 12) stay 3/3 with ZERO false level-up or next-level promise
        const Cap = inPlay(504);
        Cap.f.ramps = 9; Cap.f.towerLevel = 3; Cap.f.locks = 0; Cap.f.locksLit = 3;
        for (const r of [10, 11, 12]) {
          Cap.cues.length = 0;
          hit(Cap, 'rampMade');
          t.equal([Cap.f.ramps, Cap.f.towerLevel, Cap.f.locks + Cap.f.locksLit], [r, 3, 3], `capped ramp ${r}: stays 3/3 with locks full`);
          t.expect(!dmds(Cap).some((c) => /MORE FOR NEXT LEVEL|TOWER LEVEL/.test(c.text + ' ' + c.sub)), `capped ramp ${r}: no next-level promise or false level-up: ${JSON.stringify(dmds(Cap))}`);
          t.expect(!sounds(Cap).some((c) => c.name === 'towerUp'), `capped ramp ${r}: no false towerUp sound`);
          const stCap = lampStates(Cap, L, 0.25);
          t.equal([stCap.tower0, stCap.tower1, stCap.tower2], [1, 1, 1], `capped ramp ${r}: all 3 Tower lamps remain steady lit`);
        }
      }
    },
  },
  {
    name: 'W1-S5-05 browser: Arlington jackpot ramp 3 raises HUD Mountain Tower to 1/3 while JACKPOT stays prominent, and capped 3/3 emits no false climb advice',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 505, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', {
        ball: { inLane: false, launched: true, saveUntil: 0 },
        features: { ramps: 2, towerLevel: 0, locks: 0, locksLit: 0 },
      });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 10);
      await t.game('act', 'dmdClear');
      await t.game('act', 'switch', 'rampMade', 'roll');
      await t.game('step', 2);
      await t.waitFrames(2);
      const st1 = await t.state();
      t.equal([st1.features.ramps, st1.features.towerLevel, st1.dmd && st1.dmd.text], [3, 1, 'JACKPOT'],
        'live Arlington jackpot ramp 3 raises towerLevel to 1 while JACKPOT stays on DMD');
      await t.shot('w1-s5-05-tower-jackpot', { wait: false });
      // Verify capped 3/3 single-ball HUD & no next-level promise on ramp 10..12
      await t.game('newGame', { balls: 3, seed: 506, difficulty: 'standard' });
      await t.game('pause');
      await t.game('setState', {
        ball: { inLane: false, launched: true, saveUntil: 0 },
        features: { ramps: 9, towerLevel: 3, locks: 0, locksLit: 3 },
      });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'dmdClear');
      for (let k = 0; k < 3; k++) {
        await t.game('act', 'switch', 'rampMade', 'roll');
        await t.game('step', 2);
        const sCap = await t.state();
        t.equal(sCap.features.towerLevel, 3, `live capped ramp ${10 + k}: towerLevel stays 3`);
        t.expect(!/MORE FOR NEXT LEVEL|TOWER LEVEL/.test((sCap.dmd.text || '') + ' ' + (sCap.dmd.sub || '')),
          `live capped ramp ${10 + k}: no false tower/next-level DMD: ${JSON.stringify(sCap.dmd)}`);
      }
      const hudText = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(/Mountain Tower 3\/3/.test(hudText), 'HUD displays Mountain Tower 3/3 at cap: ' + hudText);
    },
  },
];



