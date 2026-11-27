// Pipeline wave 3, batch W3-B12: WF-6 gameplay_systems (W6-P-N02 Wizard-ball mode bonus preservation).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, LADDER, MODES } from '../src/js/sim/rules.js';

const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

function inPlay(seed = 11, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function drainAll(G) {
  for (const b of [...G.w.balls]) {
    b.held = { sw: -1, drained: true, since: G.t };
    G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  }
  tick(G);
}
function drainOne(G) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  if (!b) return;
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
const modePart = (G) => G.bonus && G.bonus.parts.find((p) => p[0] === 'MODES')[1];

export const tests = [
  {
    name: 'W6-P-N02 draining out of Valley of the Vapors preserves all 4-6 won modes in endBall() bonus and clears the banked credit for Ball 2',
    node: true,
    async run(t) {
      // Case 1: exact finding repro — 4 won modes + 7 bathhouses + Tower 3 at 3x -> 312,000 (not 132,000)
      const G = inPlay(101);
      G.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      G.f.modesWon = [1, 1, 1, 1, 0, 0];
      G.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
      G.f.towerLevel = 3;
      G.player.bonusX = 3;
      api.startValley(G);
      G.ball.saveUntil = 0;
      G.timers = G.timers.filter((q) => !q.mb);
      const s0 = G.player.score;
      drainAll(G);
      t.equal(G.scene, 'bonus', 'entered bonus after Wizard drain');
      t.equal(modePart(G), 4 * LADDER.bonusWon, 'MODES bonus credits all 4 won modes (60,000)');
      t.equal(G.bonus.total, (7 * 2000 + 3 * 10000 + 4 * LADDER.bonusWon) * 3, 'total bonus is 312,000 (not 132,000)');
      t.equal(G.player.score - s0, 312000, 'score received full 312,000 bonus');
      t.equal([G.f.round, G.f.roundModeBonus], [1, 0], 'Round 2 advanced and roundModeBonus cleared');
      t.equal(G.f.modesWon, [0, 0, 0, 0, 0, 0], 'Round 2 modesWon starts clean');

      // Ball 2 draining with no new modes played must pay 0 mode bonus (no double-pay)
      run(G, 3);
      t.equal([G.scene, G.player.ball], ['game', 2], 'Ball 2 served');
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
      G.ball.saveUntil = 0;
      drainAll(G);
      t.equal(modePart(G), 0, 'Ball 2 does not re-pay Round 1 mode bonus');

      // Case 2: 6 won modes at 5x bonusX -> 450,000 mode bonus alone
      const H = inPlay(102);
      H.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      H.f.modesWon = [1, 1, 1, 1, 1, 1];
      H.player.bonusX = 5;
      api.startValley(H);
      H.ball.saveUntil = 0;
      H.timers = H.timers.filter((q) => !q.mb);
      const hs0 = H.player.score;
      drainAll(H);
      t.equal(modePart(H), 6 * LADDER.bonusWon, '6 won modes pay 90,000 base');
      t.equal(H.bonus.total, 6 * LADDER.bonusWon * 5, '6 won modes at 5x pay 450,000');
      t.equal(H.player.score - hs0, 450000, 'score credited full 450,000');

      // Case 3: 4 won + 1 played-but-lost mode -> 65,000 base
      const K = inPlay(103);
      K.f.modesPlayed = [1, 1, 1, 1, 1, 0];
      K.f.modesWon = [1, 1, 1, 1, 0, 0];
      K.player.bonusX = 2;
      api.startValley(K);
      K.ball.saveUntil = 0;
      K.timers = K.timers.filter((q) => !q.mb);
      drainAll(K);
      t.equal(modePart(K), 4 * LADDER.bonusWon + LADDER.bonusPlayed, '4 won + 1 played pay 65,000 base');
      t.equal(K.bonus.total, 130000, '2x bonus pays 130,000');
    },
  },
  {
    name: 'W6-P-N02 Wizard-ball mode bonus composes with same-ball Round 2 modes, clears on tilt, and counts paused modes once',
    node: true,
    async run(t) {
      // Case 1: survive Valley into Round 2 on same ball, win 1 Round 2 mode, then drain -> Round 1 + Round 2 paid once
      const G = inPlay(201);
      G.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      G.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startValley(G);
      run(G, 3); holdAll(G);
      G.ball.saveUntil = 0;
      G.mb.end = G.t + 0.1;
      run(G, 0.25);
      drainOne(G); drainOne(G);
      t.equal([G.mb, G.f.round, G.f.roundModeBonus], [null, 1, 60000], 'survived Valley into Round 2 with 60,000 banked');
      api.startMode(G, MODE.tower);
      api.endMode(G, true);
      drainAll(G);
      t.equal(modePart(G), 60000 + LADDER.bonusWon, 'same-ball Round 2 win adds on top of banked Round 1 bonus (75,000)');
      t.equal(G.f.roundModeBonus, 0, 'cleared after endBall');

      // Case 2: tilted drain out of Valley pays 0 and clears roundModeBonus so Ball 2 cannot inherit it
      const T1 = inPlay(202);
      T1.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      T1.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startValley(T1);
      T1.ball.saveUntil = 0;
      T1.timers = T1.timers.filter((q) => !q.mb);
      api.tilt(T1);
      drainAll(T1);
      t.equal([T1.bonus.total, T1.f.roundModeBonus], [0, 0], 'tilted Wizard drain pays 0 and clears banked credit');

      // Case 3: mode paused by startValley (progress > 0) is resumed and held on drain -> counted once (+5,000), not double-counted
      const P = inPlay(203);
      P.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      P.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startMode(P, MODE.tower);
      run(P, 2.4);
      P.mode.progress = 1;
      api.startValley(P);
      P.ball.saveUntil = 0;
      P.timers = P.timers.filter((q) => !q.mb);
      drainAll(P);
      t.equal(modePart(P), 4 * LADDER.bonusWon + LADDER.bonusPlayed, '4 won Round 1 modes + 1 paused-and-held mode counted once (65,000)');
      t.expect(P.f.held && P.f.held.i === MODE.tower, 'paused mode is still held for next ball');
    },
  },
];
