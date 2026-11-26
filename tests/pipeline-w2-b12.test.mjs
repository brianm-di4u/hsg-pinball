// Pipeline wave 2, batch W2-B12: mechanics/tone unity & visual parity (W1-S5-02, W1-S5-01, W1-S1-11, W1-S5-03).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, WIZARD } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, CALM } from '../src/js/sim/lamps.js';
import { TICK } from '../src/js/sim/physics.js';

const T = compileTable(spec);
const L = buildLamps();
const run = (G, seconds) => { for (let i = 0; i < Math.round(seconds / TICK); i++) tick(G); };
const fresh = (seed = 5) => {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  run(G, 0.5);
  G.ball.inLane = false; G.ball.launched = true; G.ball.skillUntil = 0;
  G.w.balls[0].x = 240; G.w.balls[0].y = 420; G.w.balls[0].vx = 0; G.w.balls[0].vy = 0;
  return G;
};
const fireHole = (G, holeName, ball) => {
  const h = T.holes.find((q) => q.name === holeName);
  ball.x = h.x; ball.y = h.y; ball.vx = 0; ball.vy = 0; ball.held = { sw: h.sw };
  G.w.events.push({ t: 'hole', sw: h.sw, ball: ball.id, x: h.x, y: h.y });
  tick(G);
};
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd');
const sample = (G, name, reduced = false) => Array.from({ length: 40 }, (_, i) => lampStates(G, L, i * 0.05, reduced)[name]);
const peak = (G, name, reduced = false) => Math.max(...sample(G, name, reduced));
const least = (G, name, reduced = false) => Math.min(...sample(G, name, reduced));

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W1-S5-02
  {
    name: 'W1-S5-02 Valley of the Vapors: lockHole scores a wizard shot during ALL SHOTS LIT, kicks out, and still ignores wizard scoring during cooldown',
    node: true,
    async run(t) {
      const G = fresh(7);
      api.startValley(G);
      run(G, 3.2);   // multiball balls launched, wizard active
      t.expect(G.mb && G.mb.kind === 'valley' && !G.mb.cooldown, 'Valley active');
      const b0 = G.w.balls[0];
      G.cues.length = 0;
      const beforeScore = G.player.score;
      const beforeTotal = G.mb.total;
      const beforeShots = G.mb.shots;
      const mult = G.mb.mult;
      // Trigger lock hole during Valley ALL SHOTS LIT
      fireHole(G, 'lock', b0);
      t.equal(G.mb.shots, beforeShots + 1, 'lockHole increments wizard shot count');
      t.equal(G.mb.total - beforeTotal, WIZARD.shot * mult, 'lockHole adds WIZARD.shot * mult to wizard pot');
      t.equal(G.player.score - beforeScore, WIZARD.shot * mult, 'lockHole pays wizard score (not plain 2,500)');
      t.expect(dmds(G).some((d) => d.text === 'VALLEY OF THE VAPORS'), 'Valley DMD callout fires on lockHole');
      // Ball stays in play and kicks out after the 0.6 s saucer hold
      t.expect(G.w.balls.some((b) => b.id === b0.id), 'ball stays in play (not swallowed as a lock)');
      run(G, 0.8);
      const afterBall = G.w.balls.find((b) => b.id === b0.id);
      t.expect(afterBall && !afterBall.held, 'ball kicked out after 0.6 s hold');

      // Six shots (including lockHole) arm the Vapors finale collect; Vapors collects the full pot
      G.cues.length = 0;
      while (G.mb.shots < 6) fireHole(G, 'lock', G.w.balls[0]);
      t.equal(G.mb.shots, 6, '6 shots arm the finale collect');
      t.expect(dmds(G).some((d) => d.sub && d.sub.includes('VAPORS')), 'DMD cues VAPORS collect at 6 shots');
      const potBeforeCollect = G.mb.total;
      const scoreBeforeCollect = G.player.score;
      G.cues.length = 0;
      fireHole(G, 'vapors', G.w.balls[0]);
      t.equal(G.player.score - scoreBeforeCollect, potBeforeCollect + 5000, 'Vapors collects the full pot built via lockHole (+5,000 scoop entry)');
      t.expect(dmds(G).some((d) => d.text === 'VALLEY COLLECTED'), 'VALLEY COLLECTED callout fired');
      t.equal([G.mb.shots, G.mb.total], [0, 0], 'pot and shots reset after collect');

      // During post-wizard cooldown, lockHole must NOT pay wizard score
      G.mb.cooldown = true;
      const sCool = G.player.score;
      fireHole(G, 'lock', G.w.balls[0]);
      t.equal(G.player.score - sCool, 2500, 'during cooldown lockHole pays plain 2,500');
      t.equal(G.mb.shots, 0, 'during cooldown lockHole does not increment wizard shots');
    },
  },
  {
    name: 'W1-S5-02 Valley of the Vapors: once mb.shots >= 6, arrowVapors and wizard star visually elevate above the other 4 arrows in both full and reduced motion',
    node: true,
    async run(t) {
      const G = fresh(8);
      api.startValley(G);
      G.lampShow = null;
      const others = ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock'];

      // Below 6 shots: all 5 arrows flash at full peak (1.0); wizard star is steady 1
      G.mb.shots = 5;
      for (const n of [...others, 'arrowVapors']) t.equal(peak(G, n, false), 1, n + ' peaks at 1 before 6 shots');
      t.equal([least(G, 'wizard', false), peak(G, 'wizard', false)], [1, 1], 'wizard star steady 1 before 6 shots');

      // At 6+ shots: arrowVapors and wizard star flash fast to 1.0 while the other 4 arrows step down
      G.mb.shots = 6;
      t.equal(peak(G, 'arrowVapors', false), 1, 'arrowVapors peaks at 1 when armed');
      t.expect(least(G, 'arrowVapors', false) <= 0.4, 'arrowVapors flashes in full motion when armed: low ' + least(G, 'arrowVapors', false));
      t.equal(peak(G, 'wizard', false), 1, 'wizard star peaks at 1 when armed');
      t.expect(least(G, 'wizard', false) < 0.3, 'wizard star elevates to fast flash when armed');
      for (const n of others) {
        t.expect(peak(G, n, false) <= 0.7 && peak(G, n, false) >= 0.4, n + ' steps back below arrowVapors when armed: ' + peak(G, n, false));
      }

      // Under reduced motion: nothing varies with t, and arrowVapors + wizard still lead clearly
      t.equal([least(G, 'arrowVapors', true), peak(G, 'arrowVapors', true)], [1, 1], 'reduced: arrowVapors steady 1');
      t.equal([least(G, 'wizard', true), peak(G, 'wizard', true)], [1, 1], 'reduced: wizard star steady 1');
      for (const n of others) {
        t.equal([least(G, n, true), peak(G, n, true)], [CALM.next, CALM.next], 'reduced: ' + n + ' steps back to CALM.next (' + CALM.next + ')');
      }
    },
  },
];
