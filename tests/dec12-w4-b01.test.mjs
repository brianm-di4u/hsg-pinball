// Pipeline dec12 Wave 4, Batch W4-B01: WF-1 core_loop_rules
// W1-S2-04 (merged W1-S4-04): modeBonusOf counts the union of modesPlayed and held index
// so a held replay of an already-played mode never pays as a seventh distinct mode.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, LADDER, MODES, NEAR_MISS, BONUS_STEP, nextModeIndex } from '../src/js/sim/rules.js';

const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const modePart = (G) => {
  const row = G.bonus && G.bonus.parts.find((p) => p[0] === 'MODES');
  return row ? row[1] : null;
};
const subs = (G, text) => G.cues.filter((c) => c.k === 'dmd' && c.text === text).map((c) => c.sub);

function inPlay(seed = 101, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}

function holdFree(G) {
  for (const b of G.w.balls) {
    if (b.held) continue;
    Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
  }
}

function runHeld(G, secs) {
  for (let i = 0; i < Math.round(secs * 120); i++) {
    holdFree(G);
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

function drainAll(G) {
  G.ball.saveUntil = 0;
  for (const b of [...G.w.balls]) {
    b.held = { sw: -1, drained: true, since: G.t };
    G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  }
  tick(G);
}

function nextBallUp(G) {
  while (G.scene === 'bonus') tick(G);
  for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
}

export const tests = [
  {
    name: 'W1-S2-04 (held-replay-union) Node: six played + carried Tower retry pays 30,000 at 1x and 150,000 at 5x, fresh partial hold pays 5,000 once, held count returns, and tilt pays 0',
    node: true,
    async run(t) {
      // 1. Six played, zero won, Tower next with one carried ramp -> start retry, drain at 1x -> MODES 30,000 (not 35,000), reopen held count
      const G = inPlay(101);
      G.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      G.f.modesWon = [0, 0, 0, 0, 0, 0];
      G.f.nextMode = MODE.tower;
      G.f.modeCarry[MODE.tower] = 1;
      G.player.bonusX = 1;
      sink(G, 'vapors');
      t.equal([G.mode && G.mode.id, G.mode && G.mode.progress, G.f.modeCarry[MODE.tower]], ['tower', 1, 0], 'retry Tower consumes carried ramp (1/3)');
      t.equal(subs(G, 'TOWER CLIMB'), ['CARRIED 1 OF 3'], 'DMD announces CARRIED 1 OF 3');
      runHeld(G, 2.4);
      const s0 = G.player.score;
      drainAll(G);
      t.equal(G.scene, 'bonus', 'entered bonus after draining carried retry');
      t.equal(G.f.held && [G.f.held.i, G.f.held.progress], [MODE.tower, 1], 'retry Tower held at 1/3');
      t.equal(G.f.modesPlayed, [1, 1, 1, 1, 1, 1], 'modesPlayed stays 6 distinct indices');
      t.equal(G.f.modesWon, [0, 0, 0, 0, 0, 0], 'modesWon stays all 0');
      t.equal(modePart(G), 6 * LADDER.bonusPlayed, 'MODES subtotal is 30,000 for 6 played (not 35,000)');
      t.equal([G.bonus.x, G.bonus.total, G.player.score - s0], [1, 30000, 30000], '1x bonus total and score delta equal 30,000');
      t.equal(nextModeIndex(G.f), MODE.tower, 'held retry remains nextModeIndex');

      // Reopen held mode on Ball 2
      nextBallUp(G);
      sink(G, 'vapors');
      t.equal([G.mode && G.mode.id, G.mode && G.mode.progress, G.f.held], ['tower', 1, null], 'reopening held retry restores 1/3 and clears held');
      t.equal(subs(G, 'TOWER CLIMB'), ['BACK AT 1 OF 3'], 'DMD announces BACK AT 1 OF 3');
      t.expect(Math.abs(G.mode.end - G.mode.t0 - MODES[MODE.tower].dur) < 0.01, 'reopened held retry gets a full clock');

      // 2. Repeat at 5x multiplier -> 30,000 subtotal x 5 = 150,000 applied once
      const M5 = inPlay(102);
      M5.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      M5.f.modesWon = [0, 0, 0, 0, 0, 0];
      M5.f.nextMode = MODE.tower;
      M5.f.modeCarry[MODE.tower] = 1;
      M5.player.bonusX = 5;
      sink(M5, 'vapors');
      runHeld(M5, 2.4);
      const s5 = M5.player.score;
      drainAll(M5);
      t.equal(modePart(M5), 30000, '5x retry MODES subtotal stays 30,000');
      t.equal([M5.bonus.x, M5.bonus.total, M5.player.score - s5], [5, 150000, 150000], '5x multiplier applies once (150,000, not 175,000)');
      t.equal(M5.f.held && [M5.f.held.i, M5.f.held.progress], [MODE.tower, 1], '5x retry still holds 1/3');
      nextBallUp(M5);
      sink(M5, 'vapors');
      t.equal([M5.mode && M5.mode.id, M5.mode && M5.mode.progress, M5.f.held], ['tower', 1, null], '5x retry reopens held count cleanly');

      // 3. Repeat on tilt (both tilting during active retry and tilting on a subsequent ball while held is already set)
      const T1 = inPlay(103);
      T1.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      T1.f.modesWon = [0, 0, 0, 0, 0, 0];
      T1.f.nextMode = MODE.tower;
      T1.f.modeCarry[MODE.tower] = 1;
      T1.player.bonusX = 5;
      sink(T1, 'vapors');
      runHeld(T1, 2.4);
      api.tilt(T1);
      const st1 = T1.player.score;
      drainAll(T1);
      t.equal([T1.bonus.tilted, T1.bonus.total, T1.player.score - st1, modePart(T1)], [true, 0, 0, 30000], 'tilt during retry forfeits bonus (0) and keeps 30,000 union subtotal');
      t.equal([T1.f.held, T1.f.modesPlayed[MODE.tower], T1.f.modeCarry[MODE.tower]], [null, 1, 0], 'tilt does not hold or save carry while preserving prior modesPlayed');

      const T2 = inPlay(104);
      T2.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      T2.f.modesWon = [0, 0, 0, 0, 0, 0];
      T2.f.nextMode = MODE.tower;
      T2.f.modeCarry[MODE.tower] = 1;
      sink(T2, 'vapors');
      runHeld(T2, 2.4);
      drainAll(T2);
      nextBallUp(T2);
      T2.player.bonusX = 5;
      api.tilt(T2);
      const st2 = T2.player.score;
      drainAll(T2);
      t.equal([T2.bonus.tilted, T2.bonus.total, T2.player.score - st2, modePart(T2)], [true, 0, 0, 30000], 'tilt with held retry already stored pays 0 and keeps 30,000 union subtotal');

      // 4. Fresh partial mode (first-time hold) contributes 5,000 once at 1x and 5x, and returns on next start
      const F = inPlay(105);
      F.player.bonusX = 1;
      api.startMode(F, MODE.tower);
      runHeld(F, 2.4);
      hit(F, 'rampMade');
      const sf0 = F.player.score;
      drainAll(F);
      t.equal([F.f.held && F.f.held.i, F.f.held && F.f.held.progress, F.f.modesPlayed[MODE.tower]], [MODE.tower, 1, 0], 'first-time partial Tower is held, not marked played');
      t.equal([modePart(F), F.bonus.total, F.player.score - sf0], [5000, 5000, 5000], 'first-time held mode contributes 5,000 once');
      nextBallUp(F);
      sink(F, 'vapors');
      t.equal([F.mode && F.mode.id, F.mode && F.mode.progress, F.f.held], ['tower', 1, null], 'fresh held mode returns at 1/3');

      // Mixed: 1 won + 1 played-lost + 1 fresh held at 5x -> (15,000 + 5,000 + 5,000) * 5 = 125,000
      const MX = inPlay(106);
      MX.f.modesPlayed = [1, 1, 0, 0, 0, 0];
      MX.f.modesWon = [1, 0, 0, 0, 0, 0];
      MX.player.bonusX = 5;
      api.startMode(MX, MODE.tower);
      runHeld(MX, 2.4);
      hit(MX, 'rampMade');
      const smx = MX.player.score;
      drainAll(MX);
      t.equal([modePart(MX), MX.bonus.total, MX.player.score - smx], [25000, 125000, 125000], '1 won + 1 played + 1 fresh held = 25,000 base / 125,000 at 5x');

      // 5. Union property holds across every mode index 0..5 (both already-played and unplayed-held)
      for (let i = 0; i < 6; i++) {
        const A = inPlay(110 + i);
        A.f.modesPlayed = [1, 1, 1, 1, 1, 1];
        A.f.modesWon = [0, 0, 0, 0, 0, 0];
        A.f.held = { i, progress: 1, phase: 1, horses: null, want: '', spins: 0 };
        drainAll(A);
        t.equal(modePart(A), 30000, `index ${i} held when already in modesPlayed pays 30,000 (union of 6)`);

        const B = inPlay(120 + i);
        B.f.modesPlayed = [1, 1, 1, 1, 1, 1];
        B.f.modesPlayed[i] = 0;
        B.f.modesWon = [0, 0, 0, 0, 0, 0];
        B.f.held = { i, progress: 1, phase: 1, horses: null, want: '', spins: 0 };
        drainAll(B);
        t.equal(modePart(B), 30000, `index ${i} held when absent from 5 played pays 30,000 (union of 5 + 1)`);
      }
    },
  },
  {
    name: 'W1-S2-04 / W1-S4-04 (pin-s4-held-retry) Node: first Tower hold (5,000) vs six-loss retry hold (30,000), win changes one played to 15,000 (40,000), timeout keeps 30,000, tilt pays 0, and Valley banking uses the same union',
    node: true,
    async run(t) {
      // 1. First Tower attempt drained at 2/3, bonusX = 1 -> MODES 5,000
      const F = inPlay(201);
      F.player.bonusX = 1;
      api.startMode(F, MODE.tower);
      runHeld(F, 2.4);
      hit(F, 'rampMade'); runHeld(F, 3.1);
      hit(F, 'rampMade');
      t.equal([F.mode.id, F.mode.progress, F.f.towerLevel], ['tower', 2, 0], 'first Tower at 2/3 with towerLevel 0');
      const sf0 = F.player.score;
      drainAll(F);
      t.equal(F.bonus.parts, [['BATHHOUSES', 0], ['TOWER', 0], ['MODES', 5000], ['SPINS', 0]], 'first hold bonus.parts pays MODES 5,000');
      t.equal([F.bonus.total, F.player.score - sf0], [5000, 5000], 'first hold score delta matches displayed schedule (5,000)');
      t.equal([F.f.modesPlayed, F.f.modesWon, F.f.held && [F.f.held.i, F.f.held.progress]], [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [MODE.tower, 2]], 'first hold arrays and held count intact');

      // 2. Retry Tower after six losses drained at 2/3, bonusX = 1 -> MODES 30,000, then Continue & WIN retry -> MODES 40,000
      const W = inPlay(202);
      W.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      W.f.modesWon = [0, 0, 0, 0, 0, 0];
      W.f.nextMode = MODE.tower;
      W.player.bonusX = 1;
      sink(W, 'vapors');
      runHeld(W, 2.4);
      hit(W, 'rampMade'); runHeld(W, 3.1);
      hit(W, 'rampMade');
      t.equal([W.mode.id, W.mode.progress, W.f.towerLevel], ['tower', 2, 0], 'retry Tower at 2/3 before Ball 1 drain');
      const sw0 = W.player.score;
      drainAll(W);
      t.equal(W.bonus.parts, [['BATHHOUSES', 0], ['TOWER', 0], ['MODES', 30000], ['SPINS', 0]], 'retry hold bonus.parts pays MODES 30,000 (not 35,000)');
      t.equal([W.bonus.total, W.player.score - sw0], [30000, 30000], 'retry hold score delta is 30,000');
      t.equal([W.f.modesPlayed, W.f.modesWon, W.f.held && [W.f.held.i, W.f.held.progress]], [[1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0], [MODE.tower, 2]], 'retry hold keeps 6 played, 0 won, Tower held at 2/3');

      // Ball 2: reopen held retry at 2/3 and win on 3rd ramp -> 1 won (15,000) + 5 played (25,000) = 40,000
      nextBallUp(W);
      sink(W, 'vapors');
      t.equal([W.mode && W.mode.id, W.mode && W.mode.progress, W.f.held], ['tower', 2, null], 'Ball 2 reopens held retry at 2/3');
      runHeld(W, 2.4);
      hit(W, 'rampMade');
      t.equal([W.mode, W.f.modesPlayed, W.f.modesWon, W.f.held, W.f.modeCarry[MODE.tower]], [null, [1, 1, 1, 1, 1, 1], [0, 0, 0, 1, 0, 0], null, 0], 'winning retry marks Tower won and clears carry/held');
      const sw1 = W.player.score;
      drainAll(W);
      const expectedTower = W.f.towerLevel * 10000;
      t.equal(W.bonus.parts, [['BATHHOUSES', 0], ['TOWER', expectedTower], ['MODES', 40000], ['SPINS', 0]], 'winning retry changes one played award (5,000) to won (15,000) -> MODES 40,000');
      t.equal([W.bonus.total, W.player.score - sw1], [expectedTower + 40000, expectedTower + 40000], 'won retry total and score delta match bonus.parts');

      // 3. Retry Tower drained at 2/3 -> Ball 2 reopen -> TIME OUT retry -> MODES stays 30,000
      const L = inPlay(203);
      L.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      L.f.modesWon = [0, 0, 0, 0, 0, 0];
      L.f.nextMode = MODE.tower;
      L.player.bonusX = 1;
      sink(L, 'vapors');
      runHeld(L, 2.4);
      hit(L, 'rampMade'); runHeld(L, 3.1);
      hit(L, 'rampMade');
      drainAll(L);
      t.equal(modePart(L), 30000, 'timeout branch Ball 1 retry hold MODES is 30,000');
      nextBallUp(L);
      sink(L, 'vapors');
      runHeld(L, 2.4);
      L.mode.end = L.t + 0.05;
      const beforeTimeout = L.player.score;
      runHeld(L, 0.25);
      t.equal([L.mode, L.f.modesPlayed, L.f.modesWon, L.f.held, L.f.modeCarry[MODE.tower]], [null, [1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0], null, 1], 'timing out retry at 2/3 leaves 6 played / 0 won and carries 1/3');
      t.equal(L.player.score - beforeTimeout, NEAR_MISS.tower.bonus, 'near-miss consolation bonus paid on 2/3 timeout');
      const sl1 = L.player.score;
      drainAll(L);
      t.equal(L.bonus.parts, [['BATHHOUSES', 0], ['TOWER', 0], ['MODES', 30000], ['SPINS', 0]], 'timed-out retry Ball 2 MODES subtotal stays 30,000');
      t.equal([L.bonus.total, L.player.score - sl1], [30000, 30000], 'timed-out retry score delta is 30,000');

      // 4. Retry Tower -> Ball 2 reopen -> TILT -> pays 0
      const TL = inPlay(204);
      TL.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      TL.f.modesWon = [0, 0, 0, 0, 0, 0];
      TL.f.nextMode = MODE.tower;
      sink(TL, 'vapors');
      runHeld(TL, 2.4);
      hit(TL, 'rampMade'); runHeld(TL, 3.1);
      hit(TL, 'rampMade');
      drainAll(TL);
      nextBallUp(TL);
      sink(TL, 'vapors');
      runHeld(TL, 2.4);
      api.tilt(TL);
      const stl = TL.player.score;
      drainAll(TL);
      t.equal([TL.bonus.tilted, TL.bonus.total, TL.player.score - stl, modePart(TL)], [true, 0, 0, 30000], 'tilting on reopened retry pays 0');

      // 5. Completed-round banking (Valley of the Vapors endMultiball) uses the same union subtotal
      // 5a. Held RETRY present at Valley end: 6 played, 4 won, Tower (idx 3, already played & not won) held -> banks 4*15k + 2*5k = 70,000 (not 75,000)
      const V1 = inPlay(205);
      V1.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      V1.f.modesWon = [1, 1, 1, 0, 1, 0];
      V1.f.held = { i: MODE.tower, progress: 2, phase: 1, horses: null, want: '', spins: 0 };
      V1.player.bonusX = 2;
      api.startValley(V1);
      V1.ball.saveUntil = 0;
      V1.timers = V1.timers.filter((q) => !q.mb);
      const sv1 = V1.player.score;
      drainAll(V1);
      t.equal(modePart(V1), 4 * LADDER.bonusWon + 2 * LADDER.bonusPlayed, 'Valley round bank counts held retry once (70,000, not 75,000)');
      t.equal([V1.bonus.total, V1.player.score - sv1, V1.f.roundModeBonus, V1.f.held], [140000, 140000, 0, null], '2x Valley drain pays 140,000 and clears bank/held');

      // 5b. First-time HELD mode present at Valley end: 4 won + 1 unplayed held -> banks 4*15k + 1*5k = 65,000
      const V2 = inPlay(206);
      V2.f.modesPlayed = [1, 1, 1, 0, 1, 0];
      V2.f.modesWon = [1, 1, 1, 0, 1, 0];
      V2.f.held = { i: MODE.tower, progress: 2, phase: 1, horses: null, want: '', spins: 0 };
      api.startValley(V2);
      V2.ball.saveUntil = 0;
      V2.timers = V2.timers.filter((q) => !q.mb);
      const sv2 = V2.player.score;
      drainAll(V2);
      t.equal([modePart(V2), V2.bonus.total, V2.player.score - sv2], [65000, 65000, 65000], 'Valley round bank preserves first-time held credit (65,000)');

      // 5c. Tilted Valley drain with held retry -> pays 0 and clears roundModeBonus
      const V3 = inPlay(207);
      V3.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      V3.f.modesWon = [1, 1, 1, 0, 1, 0];
      V3.f.held = { i: MODE.tower, progress: 2, phase: 1, horses: null, want: '', spins: 0 };
      api.startValley(V3);
      V3.ball.saveUntil = 0;
      V3.timers = V3.timers.filter((q) => !q.mb);
      api.tilt(V3);
      const sv3 = V3.player.score;
      drainAll(V3);
      t.equal([V3.bonus.tilted, V3.bonus.total, V3.player.score - sv3, V3.f.roundModeBonus], [true, 0, 0, 0], 'tilted Valley drain with held retry pays 0 and clears bank');
    },
  },
  {
    name: 'W1-S2-04 / W1-S4-04 live page: displayed Help bonus schedule matches live held-retry (30,000), first-time hold (5,000), and won-retry (40,000) subtotals',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true });

      // 1. Verify displayed Help bonus schedule matches LADDER (15,000 won / 5,000 played)
      await t.game('scene', 'help');
      await t.page.waitForSelector('#help-scoring', { state: 'attached' });
      const helpText = await t.page.textContent('#help-scoring');
      t.expect(/15,000 a mode won \(5,000 if only played\)/.test(helpText), 'Help displays 15,000 won / 5,000 played bonus schedule: ' + helpText);
      await t.game('scene', null);

      const waitScene = async (want, maxSteps = 480) => {
        for (let k = 0; k < maxSteps; k++) {
          const s = await t.state();
          if (s.scene === want) return s;
          await t.game('step', 10);
        }
        return t.state();
      };

      const drainNow = async () => {
        const s0 = await t.state();
        const balls = s0.physics.balls.map((b) => ({ ...b, x: 242, y: 40, px: 242, py: 40, vx: 0, vy: -1500, held: null }));
        await t.game('setState', { ball: { saveUntil: 0 }, physics: { ...s0.physics, balls } });
        return waitScene('bonus');
      };

      // 2. Six played, zero won, Tower carried 1/3 -> start retry via Vapors, drain -> MODES 30,000
      await t.game('newGame', { balls: 3, seed: 41 });
      await t.game('pause');
      await t.game('step', 241);
      await t.game('setState', {
        features: { modesPlayed: [1, 1, 1, 1, 1, 1], modesWon: [0, 0, 0, 0, 0, 0], nextMode: MODE.tower, modeCarry: [0, 0, 0, 1, 0, 0], row: [0, 0, 0, 0, 0, 0, 0, 0], rowsDone: 0, towerLevel: 0, spins: 0, held: null },
        player: { bonusX: 1 },
        ball: { inLane: false, launched: true, saveUntil: 0 },
      });
      await t.game('act', 'switch', 'vapors', 'hole');
      await t.game('step', 2);
      let s = await t.state();
      t.equal([s.mode && s.mode.id, s.mode && s.mode.progress], ['tower', 1], 'live retry Tower starts with carried 1/3');
      const scoreBeforeRetryDrain = s.player.score;
      s = await drainNow();
      t.equal(s.scene, 'bonus', 'live retry entered bonus');
      const retryModes = s.bonus && s.bonus.parts.find((p) => p[0] === 'MODES')[1];
      t.equal([retryModes, s.bonus.total, s.player.score - scoreBeforeRetryDrain], [30000, 30000, 30000], 'live retry hold MODES subtotal and score delta are 30,000');
      t.equal(s.features.held && [s.features.held.i, s.features.held.progress], [MODE.tower, 1], 'live retry preserved held Tower at 1/3');
      // Advance to the MODES beat on the DMD and verify no layout issues
      await t.game('step', Math.round((2 * BONUS_STEP + 0.1) * 120));
      await t.waitFrames(2);
      const liveTxt = await t.page.textContent('#live');
      t.expect(/Bonus 30,000/.test(liveTxt), 'accessible live announcement reports Bonus 30,000: ' + liveTxt);

      // Continue to Ball 2, reopen held retry, win it -> next drain MODES 40,000
      s = await waitScene('game');
      t.equal(s.player.ball, 2, 'advanced to Ball 2');
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'switch', 'vapors', 'hole');
      await t.game('step', 2);
      s = await t.state();
      t.equal([s.mode && s.mode.id, s.mode && s.mode.progress, s.features.held], ['tower', 1, null], 'Ball 2 reopened held retry at 1/3');
      // Unhold ball from saucer and park after mode intro so ramp switches register cleanly
      const parked = s.physics.balls.map((b) => ({ ...b, x: 250, y: 500, px: 250, py: 500, vx: 0, vy: 0, held: { sw: -2, since: s.t } }));
      await t.game('setState', { physics: { ...s.physics, balls: parked } });
      await t.game('step', 290);
      await t.game('act', 'switch', 'rampMade', 'roll');
      await t.game('step', 2);
      await t.game('act', 'switch', 'rampMade', 'roll');
      await t.game('step', 2);
      s = await t.state();
      t.equal([s.mode, s.features.modesWon[MODE.tower]], [null, 1], 'live Ball 2 won retry Tower');
      s = await drainNow();
      const wonModes = s.bonus && s.bonus.parts.find((p) => p[0] === 'MODES')[1];
      t.equal(wonModes, 40000, 'live won retry pays MODES 40,000 (1 won + 5 played)');

      // 3. Fresh first-time Tower hold at 2/3 -> MODES 5,000
      await t.game('newGame', { balls: 3, seed: 42 });
      await t.game('pause');
      await t.game('step', 241);
      await t.game('setState', {
        features: { modesPlayed: [0, 0, 0, 0, 0, 0], modesWon: [0, 0, 0, 0, 0, 0], row: [0, 0, 0, 0, 0, 0, 0, 0], rowsDone: 0, towerLevel: 0, spins: 0, held: null },
        player: { bonusX: 1 },
        ball: { inLane: false, launched: true, saveUntil: 0 },
      });
      await t.game('act', 'mode', MODE.tower);
      const parkedFresh = (await t.state()).physics.balls.map((b) => ({ ...b, x: 250, y: 500, px: 250, py: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } }));
      await t.game('setState', { physics: { ...(await t.state()).physics, balls: parkedFresh } });
      await t.game('step', 290);
      await t.game('act', 'switch', 'rampMade', 'roll');
      await t.game('step', 2);
      await t.game('act', 'switch', 'rampMade', 'roll');
      await t.game('step', 2);
      s = await t.state();
      t.equal([s.mode && s.mode.id, s.mode && s.mode.progress], ['tower', 2], 'fresh Tower at 2/3');
      const scoreBeforeFresh = s.player.score;
      s = await drainNow();
      const freshModes = s.bonus && s.bonus.parts.find((p) => p[0] === 'MODES')[1];
      t.equal([freshModes, s.bonus.total, s.player.score - scoreBeforeFresh], [5000, 5000, 5000], 'live fresh partial Tower hold pays MODES 5,000 once');
    },
  },
];
