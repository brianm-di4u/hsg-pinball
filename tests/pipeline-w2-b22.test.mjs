// Pipeline wave 2, follow-up batch W2-B22-hotfix (required follow-ups of the wave-2 verifiers).
// council-w2-d S3-01 (ruling 29, broken by cade672): a multiball that ends, by endMultiball or by the restart offer, launches none of
// the balls it still had queued, so W1-P-N01's single-ball rule (G.mb null means at most one ball live) holds without loosening it.
// council-w2-c S3-03 (ruling 29, broken by 4d684f9): between modes the bot wants the Vapors first, and the ramp first only once a ramp
// toward the next lock has been made and one more lights it.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, LOCK_RAMPS } from '../src/js/sim/rules.js';
import { wantedShots, AIM } from '../src/js/sim/bot.js';
import { addBall, removeBall } from '../src/js/sim/physics.js';

const T = compileTable(spec);
const SHOOTER = { x: 498.5, y: 104 };

// one ball in play, held still mid-table, so every other ball on the table is one the rules fed
function inPlay(seed = 7) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const live = (G) => G.w.balls.filter((b) => !(b.held && b.held.drained)).length;
const fedSince = (G, id) => G.w.balls.filter((b) => b.id > id).length;   // balls the table has added since ball `id`
const queued = (G) => G.timers.filter((q) => q.mb).length;
function drainOne(G, b) {
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole);
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}

export const tests = [
  {
    name: 'W2-B22 (S3-01) a multiball ended through endMultiball launches none of its queued balls: Arlington, Grand Soak and the Valley, and a mode starts after it',
    node: true,
    async run(t) {
      for (const [kind, start] of [['arlington', api.startArlington], ['soak', api.startGrandSoak], ['valley', api.startValley]]) {
        const G = inPlay(301);
        start(G);
        t.equal([G.mb && G.mb.kind, queued(G) > 0], [kind, true], kind + ': started, with balls queued to feed');
        const last = Math.max(...G.w.balls.map((b) => b.id));
        api.endMultiball(G);
        t.equal(queued(G), 0, kind + ': ending it drops the feed still queued');
        run(G, 3);
        t.equal([G.mb, fedSince(G, last), live(G)], [null, 0, 1], kind + ': no ball is fed after it ended, so one ball is live');
        t.expect(api.startMode(G, 1) !== false && G.mode && G.mode.i === 1, kind + ': the single-ball rule lets the next mode start');
      }
    },
  },
  {
    name: 'W2-B22 (S3-01) the restart offer drops the queued feed too, and a restarted multiball still feeds its own balls',
    node: true,
    async run(t) {
      const G = inPlay(302);
      api.startArlington(G);
      const second = addBall(G.w, 200, 500, 0, 0); second.held = { sw: -2, since: G.t };   // a second ball in play, held still
      G.ball.saveUntil = 0;   // past the multiball's ball save, so the drain counts
      const last = Math.max(...G.w.balls.map((b) => b.id));
      drainOne(G, second);
      t.expect(G.mb === null && G.ball.mbRestart && G.ball.mbRestart.kind === 'arlington', 'down to one ball: the Arlington ends with the RESTART MULTIBALL offer');
      t.equal(queued(G), 0, 'the offer drops the feed still queued');
      run(G, 3);
      t.equal([fedSince(G, last), live(G)], [0, 1], 'no ball is fed during the offer, so one ball is live');
      const before = Math.max(...G.w.balls.map((b) => b.id));
      sink(G, 'lock');
      t.expect(G.mb && G.mb.kind === 'arlington' && G.mb.restarted, 'shot at the Arlington inside the window, the multiball restarts');
      run(G, 3);
      t.expect(fedSince(G, before) >= 2, 'and feeds its own two balls (a ball its brief save returns adds one): ' + fedSince(G, before));
    },
  },
  {
    name: 'W2-B22 (S3-01) a feed that waits for a busy shooter lane keeps its multiball tag, so an ended multiball drops it as well',
    node: true,
    async run(t) {
      const G = inPlay(303);
      const lane = addBall(G.w, SHOOTER.x, SHOOTER.y, 0, 0);   // a ball resting in the shooter lane, the plunger held so nothing plunges it
      G.w.plunger.holding = true;
      api.startArlington(G);
      run(G, 1);   // the first feed (at 0.5 s) found the lane busy and waits
      t.expect(queued(G) >= 2, 'the waiting feed and the second one are queued with the multiball: ' + queued(G));
      const last = Math.max(...G.w.balls.map((b) => b.id));
      api.endMultiball(G);
      t.equal(queued(G), 0, 'ending the multiball drops both');
      removeBall(G.w, lane); G.w.plunger.holding = false;   // the lane is clear again
      run(G, 3);
      t.equal([fedSince(G, last), live(G)], [0, 1], 'no ball is fed once the lane clears, so one ball is live');
    },
  },
  {
    name: 'W2-B22 (S3-03) between modes the bot wants the Vapors first; the ramp first only once a ramp toward the next lock is made and one more lights it',
    node: true,
    async run(t) {
      // a game starts with lock 1 lit (OQ-WF7-W2-01), and then the bot wants the lock (council-w2-c S3-03); the ladder below is read with no lock lit
      const fresh = () => { const G = createGame(T, { seed: 1 }); newGame(G, { seed: 1 }); G.f.locksLit = 0; return G; };
      t.equal(wantedShots(fresh())[0], 'vapors', 'no lock lit, no ramp toward one: the Vapors (it starts the next mode) comes first');
      const was = [...LOCK_RAMPS];
      try {
        LOCK_RAMPS.splice(0, 3, 2, 2, 3);   // a ladder where a lock takes more than one ramp
        const G = fresh();
        t.equal(wantedShots(G)[0], 'vapors', 'no ramp toward the lock made yet: the Vapors first');
        G.f.lockRamps = 1;
        t.equal(wantedShots(G), ['ramp', 'vapors'], 'one ramp made and one more lights the lock: the ramp first');
        G.f.locks = 2; G.f.lockRamps = 1;
        t.equal(wantedShots(G)[0], 'vapors', 'the third lock takes 3: one made, two to go, the Vapors first');
        G.f.lockRamps = 2;
        t.equal(wantedShots(G)[0], 'ramp', 'two made, one to go: the ramp first');
        G.f.locks = 3; G.f.lockRamps = 2;
        t.equal(wantedShots(G)[0], 'vapors', 'nothing left to light: the Vapors first');
      } finally { LOCK_RAMPS.splice(0, 3, ...was); }
      // which of the two comes first is not a balance lever: no flipper can make both shots, so the bot aims the same either way
      for (const kind of ['roll', 'cradle']) for (const side of ['L', 'R']) t.expect(!(AIM[kind][side].ramp != null && AIM[kind][side].vapors != null), kind + ' ' + side + ': not both the ramp and the Vapors');
    },
  },
];
