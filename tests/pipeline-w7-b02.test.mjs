// Pipeline wave 7, batch W7-B02 (R4-A): the live name tags and the hit flash off the Central Avenue orbit lane, the feature labels and the balls
// (W6-S4-01, absorbing W6-S4-08 and W6-S1-04), and the Valley's two rule bugs: a Valley that drains to one ball says what it forfeits (W6-P-N02),
// and a tilted Valley earns no wizard credit (W6-P-N03, CD-WF6-26). Locked specifics: wf-6/CONTRACT.md sections 3.8 and 5 (R4-A), CD-WF6-06, CD-WF6-26.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';
import { gameTally, addTally, emptyTally, goalById } from '../src/js/progress.js';

const T = compileTable(spec);

// ---------------------------------------------------------------------------------------------- the Valley's rules
function inPlay(seed = 7, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function hit(G, name, extra = {}) {
  const b = G.w.balls[0];
  G.w.events.push({ t: extra.t || 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500, ...extra });
  tick(G);
}
function drainOne(G) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  if (!b) return;
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
// a Valley in play with three balls held still, the four mode wins that lit it on the ladder, and `shots` shots made into its pot
function valley(seed, shots, difficulty = 'standard') {
  const G = inPlay(seed, difficulty);
  G.f.modesPlayed = [1, 1, 1, 1, 0, 0]; G.f.modesWon = [1, 1, 1, 1, 0, 0]; G.f.nextMode = 4;
  api.startValley(G);
  run(G, 3);
  for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
  for (let i = 0; i < shots; i++) hit(G, 'orbitTop', { t: 'roll' });
  G.ball.saveUntil = 0;
  return G;
}
const round2 = (G) => goalById('round2').test(addTally(emptyTally(), gameTally(G)), gameTally(G), { difficulty: G.difficulty });

export const tests = [
  {
    name: 'W6-P-N03 (CD-WF6-26) tilting out of the Valley earns no wizard credit and no Round Two goal, but still resets the mode ladder and advances the round; a Valley played out still counts',
    node: true,
    async run(t) {
      for (const [how, end] of [['drains to one ball', (G) => { drainOne(G); drainOne(G); }], ['drains its last ball', (G) => { drainOne(G); drainOne(G); drainOne(G); }]]) {
        const G = valley(41, 2);
        api.tilt(G);
        t.expect(G.player.tilted === true && G.mb && G.mb.kind === 'valley', `${how}: tilted in the Valley`);
        end(G);
        t.equal(G.mb, null, `${how}: the Valley is over`);
        t.equal(G.f.wizards, 0, `${how}: wizards unchanged (0)`);
        t.equal(round2(G), false, `${how}: the Round Two goal is not earned`);
        t.equal([G.f.modesPlayed, G.f.modesWon, G.f.nextMode, G.f.round], [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], 0, 1], `${how}: the ladder is reset and the round goes up (no soft-lock)`);
      }
      const G = valley(42, 2);
      drainOne(G); drainOne(G);
      t.equal([G.f.wizards, round2(G), G.f.round], [1, true, 1], 'untilted: the wizard is counted and Round Two is earned');
    },
  },
];
