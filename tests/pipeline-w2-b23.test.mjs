// Pipeline wave 2, hotfix batch W2-B23 (owner decisions OQ-WF7-W2-01 and 02, rulings 38 to 41).
// OQ-WF7-W2-01 (ruling 30's Arlington reach, W1-S2-01): lock 1 is lit when a game starts and again when an Arlington multiball ends, on top
// of the one-ramp-a-lock ladder; nothing else lights it, and it never stacks onto a lock already lit or banked.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, LOCK_RAMPS } from '../src/js/sim/rules.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';

const T = compileTable(spec), LAMPS = buildLamps();

// one ball in play, held still mid-table
function inPlay(seed = 7, o = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, ...o });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const lockState = (G) => [G.f.locks, G.f.locksLit, G.f.lockRamps];
const lockLamps = (G) => [0, 1, 2].map((i) => lampStates(G, LAMPS, G.t, false)['lockLamp' + i] > 0);
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole);
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}

export const tests = [
  {
    name: 'OQ-WF7-W2-01 a game starts with lock 1 lit, its lamp too, on every difficulty and in practice; the attract table has none, and the ramps still light the next locks one a ramp',
    node: true,
    async run(t) {
      t.equal(LOCK_RAMPS, [1, 1, 1], 'the ladder under it is W2-B22\'s one ramp a lock');
      const A = createGame(T, { seed: 3 });
      t.equal(lockState(A), [0, 0, 0], 'the attract table (no game) has no lock lit');
      for (const o of [{ difficulty: 'easy' }, { difficulty: 'standard' }, { difficulty: 'expert' }, { practice: true }, { firstMode: 4 }]) {
        const G = inPlay(11, o), say = JSON.stringify(o) + ': ';
        t.equal(lockState(G), [0, 1, 0], say + 'lock 1 lit at the start, none banked, no ramp toward the next');
        t.equal(lockLamps(G), [true, false, false], say + 'the first lock lamp shows it, the other two are dark');
        sink(G, 'lock');
        t.equal([G.f.locks, G.f.locksLit, G.mb], [1, 0, null], say + 'shot at the Arlington, it locks ball 1');
      }
      // a second game on the same table starts the same way, whatever the first left
      const G = inPlay(12);
      G.f.locks = 2; G.f.locksLit = 1;
      newGame(G, { seed: 13 });
      t.equal(lockState(G), [0, 1, 0], 'the next game starts with lock 1 lit again, not with the last game\'s locks');
    },
  },
  {
    name: 'OQ-WF7-W2-01 after each Arlington multiball lock 1 is lit again: ended by the drain to one ball (the restart offer), by endMultiball, after a restart; never stacked, and Grand Soak and the Valley light none',
    node: true,
    async run(t) {
      // three locks start it: the locks go to 0 and none is lit while it runs
      const G = inPlay(21);
      G.f.locks = 2; G.f.locksLit = 1;
      sink(G, 'lock');
      t.equal([G.mb && G.mb.kind, G.f.locks, G.f.locksLit], ['arlington', 0, 0], 'the third lock starts the Arlington, locks reset');
      t.equal(lockLamps(G), [false, false, false], 'no lock lamp is lit while the multiball runs');
      run(G, 4); G.ball.saveUntil = 0;   // its balls fed, past its ball save: drain them one by one
      for (let k = 0; k < 6 && G.mb; k++) { const b = G.w.balls.find((q) => !(q.held && q.held.drained)); b.held = { sw: -1, drained: true, since: G.t }; G.w.events.push({ t: 'drain', ball: b.id, x: 240 }); tick(G); }
      t.expect(G.mb === null && G.ball.mbRestart && G.ball.mbRestart.kind === 'arlington', 'down to one ball, it ends with the restart offer');
      t.equal(lockState(G), [0, 1, 0], 'and lock 1 is lit again');
      t.equal(lockLamps(G), [true, false, false], 'its lamp with it');
      // shot inside the window, the restart comes first; when the restarted one ends, still one lock lit
      sink(G, 'lock');
      t.expect(G.mb && G.mb.kind === 'arlington' && G.mb.restarted, 'the Arlington shot inside the window restarts the multiball, it does not lock');
      api.endMultiball(G);
      t.equal(lockState(G), [0, 1, 0], 'the restarted Arlington ends: lock 1 lit, not two');
      // ended any other way (endMultiball: a tilt, the last ball)
      const H = inPlay(22);
      H.f.locksLit = 0;
      api.startArlington(H); api.endMultiball(H);
      t.equal(lockState(H), [0, 1, 0], 'an Arlington ended by endMultiball lights lock 1');
      // the other multiballs light none
      for (const [kind, start] of [['soak', api.startGrandSoak], ['valley', api.startValley]]) {
        const K = inPlay(23);
        K.f.locksLit = 0;
        start(K); t.equal(K.mb && K.mb.kind, kind, kind + ' runs');
        api.endMultiball(K);
        t.equal(lockState(K), [0, 0, 0], kind + ': ending it lights no lock');
      }
      // and one already lit or banked is left as it is
      const M = inPlay(24);
      M.f.locks = 1; M.f.locksLit = 0;
      api.startArlington(M); api.endMultiball(M);
      t.equal(lockState(M), [1, 0, 0], 'with a ball already locked, nothing is added');
    },
  },
];
