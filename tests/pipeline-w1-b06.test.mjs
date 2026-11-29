// Pipeline wave 1, batch W1-B06-hotfix (the follow-up of the two verifier reports). W1-RF-01: a pop bumper's 60 ms rest belongs to the world of
// its game. It was kept on the table, which every game of a visit shares, as a time on the clock of the game that hit it: that bumper gave no
// hits in a later game, and in the first game after the title demo, until the new clock passed that time.
// W5-S3-01: a ball the table fed that falls back in the shooter lane is plunged again after 1.5 s (it was 4 s), so nobody waits for it with the
// press refused and Launch hidden.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, plunger, launchReady, gameState, setGameState, api } from '../src/js/sim/rules.js';
import { createWorld, addBall, autoPlunge, step, snapshot, restore, K, BALL_R } from '../src/js/sim/physics.js';
import { createBot } from '../src/js/sim/bot.js';

const BUMPERS = compileTable(spec).circles.filter((c) => c.kind === K.BUMPER);
// a whole game (or `secs` of one) by the bot on this table: all that happened in it
function play(T, seed, { secs = 60 * 60, skill = 0.8, ...o } = {}) {
  const G = createGame(T, { seed }); newGame(G, { balls: 3, seed, ...o });
  const bot = createBot(G, { skill, seed: 99 + seed }), r = { hits: 0, log: [] };
  for (let n = 0; n < secs * 120 && G.scene !== 'over'; n++) {
    bot(); tick(G);
    for (const c of G.cues) { if (c.k === 'sound' && c.name === 'bumper') r.hits++; r.log.push(c.k + (c.name || c.text || c.n || '') + G.w.tick); }
    G.cues.length = 0;
  }
  return { ...r, scene: G.scene, score: G.player.score, t: G.t, log: r.log.join() };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// a ball alone on the table, against the side of a bumper and going in
function against(w, c) { w.balls.length = 0; return addBall(w, c.x, c.y + c.r + BALL_R + 1, 0, -600); }
// n ticks; the bumpers that counted a hit
function bumps(w, n) { const out = []; for (let i = 0; i < n; i++) { step(w); for (const e of w.events.splice(0)) if (e.t === 'bumper') out.push(e.sw); } return out; }
const copy = (o) => JSON.parse(JSON.stringify(o));

const inLane = (b) => !b.held && b.x > 480 && b.y < 150;
// a game with its first ball launched and held still in the middle of the table, where nothing happens to it
function launched(seed) {
  const G = createGame(compileTable(spec), { seed }); newGame(G, { balls: 3, seed });
  autoPlunge(G.w, 0.9); for (let i = 0; i < 120; i++) tick(G);
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); G.ball.saveUntil = 0; G.cues.length = 0;
  return G;
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-RF-01: the bumpers
  {
    name: 'W1-RF-01 the same seed is the same game on a fresh table, again on that table, after another game on it and after the demo on it',
    node: true,
    async run(t) {
      let hits = 0;
      for (const seed of [1, 5, 7, 11, 13, 21, 31, 40]) {
        const want = play(compileTable(spec), seed);
        hits += want.hits;
        t.equal(want.scene, 'over', `seed ${seed}: a whole game`);
        const say = (g) => `${g.hits} bumper hits and ${g.score}, want ${want.hits} and ${want.score}`;
        const A = compileTable(spec); play(A, seed); const again = play(A, seed);
        t.expect(same(again, want), `seed ${seed}, played twice on one table: ${say(again)}`);
        const B = compileTable(spec); play(B, 1000 + seed); const after = play(B, seed);
        t.expect(same(after, want), `seed ${seed}, after another game: ${say(after)}`);
        const D = compileTable(spec); play(D, 3, { secs: 60, skill: 0.9, practice: true }); const demo = play(D, seed);
        t.expect(same(demo, want), `seed ${seed}, after a minute of the title demo: ${say(demo)}`);
      }
      t.expect(hits >= 20, 'the games hit bumpers: ' + hits);
    },
  },
  {
    name: 'W1-RF-01 each bumper counts a hit at the start of a game, whatever was hit late in a longer game before it on the table',
    node: true,
    async run(t) {
      const T = compileTable(spec);
      t.equal(BUMPERS.length, 3, 'bumpers');
      const old = createGame(T, { seed: 1 }); newGame(old, { seed: 1 }); old.w.tick = 70 * 120; old.w.time = 70;
      for (const c of BUMPERS) { against(old.w, c); t.equal(bumps(old.w, 3), [c.sw], `the earlier game, 70 s in, hits ${c.name}`); }
      const G = createGame(T, { seed: 1 }); newGame(G, { seed: 1 });
      for (const c of BUMPERS) { against(G.w, c); t.equal(bumps(G.w, 3), [c.sw], `and so does the next one, ${c.name}`); }
    },
  },
  {
    name: 'W1-RF-01 a game writes nothing to the table',
    node: true,
    async run(t) {
      const T = compileTable(spec);
      const freeze = (o) => { if (o && typeof o === 'object' && !ArrayBuffer.isView(o) && !Object.isFrozen(o)) { Object.freeze(o); for (const v of o instanceof Map ? o.values() : Object.values(o)) freeze(v); } };
      freeze(T);   // a write to it throws now
      // W6-B04 (ruling 39): seed 1, was seed 5. The interim Raid/Soak rule (W6-S3-02, OQ-WF6-R3-02) changes what the seeded games light, and seed 5's
      // game now ends in 148 s without a bumper hit, so it could not show a bumper's rest on a frozen table; the assertion is unchanged
      const got = play(T, 1), want = play(compileTable(spec), 1);
      t.expect(got.hits > 0 && same(got, want), `a whole game on a frozen table: ${got.hits} bumper hits`);
    },
  },
  {
    name: 'W1-RF-01 a bumper rests 60 ms after a hit and no longer; a restored state brings its own rests and leaves none of the time before',
    node: true,
    async run(t) {
      const T = compileTable(spec), c = BUMPERS[1];
      const w = createWorld(T);
      against(w, c); t.equal(bumps(w, 2), [c.sw], 'a hit counts');
      const rested = copy(snapshot(w)), at = w.tick;
      against(w, c); t.equal(bumps(w, 2), [], 'one in the rest does not');
      w.balls.length = 0; while (w.tick < at + 8) step(w);
      against(w, c); t.equal(bumps(w, 2), [c.sw], 'one after the rest does');
      // the clock goes back: 70 s in, all three have just been hit, and a state of the start is restored
      const early = copy(snapshot(createWorld(T)));
      w.tick = 70 * 120; w.time = 70;
      for (const b of BUMPERS) { against(w, b); t.equal(bumps(w, 2), [b.sw], `${b.name} at 70 s`); }
      restore(w, early);
      t.equal(w.time, 0, 'the clock is back at the start');
      for (const b of BUMPERS) { against(w, b); t.equal(bumps(w, 2), [b.sw], `${b.name} counts at once after it`); }
      // a state taken in the rest is in the rest again, for as long, in this world, in a new one and on another table
      for (const [name, v] of [['this world', w], ['a new world', createWorld(T)], ['another table', createWorld(compileTable(spec))]]) {
        restore(v, copy(rested));
        against(v, c); t.equal(bumps(v, 2), [], `${name}: still resting`);
        v.balls.length = 0; while (v.tick < at + 8) step(v);
        against(v, c); t.equal(bumps(v, 2), [c.sw], `${name}: and then not`);
      }
      // a state with no rests in it (made by hand) has none
      const bare = copy(rested); delete bare.cool;
      restore(w, bare); against(w, c); t.equal(bumps(w, 2), [c.sw], 'a state with no rests in it');
    },
  },
  {
    name: 'W1-RF-01 a game 70 s in, set back to a state of its start, has live bumpers',
    node: true,
    async run(t) {
      const G = createGame(compileTable(spec), { seed: 5 }); newGame(G, { balls: 3, seed: 5 });
      const start = copy(gameState(G));
      G.w.tick = 70 * 120; G.w.time = 70;
      for (const c of BUMPERS) { against(G.w, c); t.equal(bumps(G.w, 3), [c.sw], `${c.name} at 70 s`); }
      setGameState(G, { physics: start.physics });
      for (const c of BUMPERS) { against(G.w, c); t.equal(bumps(G.w, 3), [c.sw], `${c.name} at the start again`); }
    },
  },
  {
    name: 'W1-RF-01 in the page: a hit on each bumper pays the same in the first game, in the next one after a long game, and after the title demo',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // one ball into the side of each bumper in turn, `secs` into a new game or the title demo: the score after each
      const pay = (o) => t.page.evaluate(({ spots, demo, secs }) => {
        const g = window.__game;
        if (demo) g.act('demo', true); else g.newGame({ seed: 5 });
        g.pause();
        g.step(Math.round(secs * 120));
        const s0 = g.getState().player.score, out = [];
        for (const [x, y] of spots) {
          g.setState({ scene: 'game', player: { tilted: false }, ball: { inLane: false, launched: true, saveUntil: 0 } });
          g.act('clearBalls'); g.act('placeBall', x, y, 0, -600); g.step(4);
          out.push(g.getState().player.score - s0);
        }
        const s = g.getState();
        return { out, t: s.t, demo: s.demo };
      }, { spots: BUMPERS.map((c) => [c.x, c.y + c.r + BALL_R + 1]), ...o });
      await t.waitIdle(30000);
      const demo0 = await pay({ demo: true, secs: 150 });   // the page has just started: the demo is first
      t.expect(demo0.demo && demo0.t >= 150 && demo0.out[2] > 0, 'the title demo has run and hit them: ' + JSON.stringify(demo0));
      const first = await pay({ secs: 1 });
      t.expect(first.out[0] > 0 && first.out[1] > first.out[0] && first.out[2] > first.out[1], 'the first game after the demo: each bumper pays: ' + JSON.stringify(first));
      const long = await pay({ secs: 70 });
      t.equal(long.out, first.out, 'a game hits them at 70 s');
      t.equal((await pay({ secs: 1 })).out, first.out, 'the game after that one pays the same');
      await t.reload(); await t.waitIdle(30000);
      t.equal((await pay({ secs: 1 })).out, first.out, 'and so does the first game after a load');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S3-01: the lane
  {
    name: 'W5-S3-01 a fed ball that meets another on its way out and falls back waits under 2 s at rest, with Launch never ready and every press refused',
    node: true,
    async run(t) {
      let fell = 0;
      for (const delay of [0.4, 0.9]) for (const k of [6, 18, 30, 42, 54]) {   // k: how many ticks after its launch the other ball comes down the lane
        const G = launched(4), what = `feed delay ${delay}, met ${k} ticks on`;
        api.autoLaunch(G, delay);
        for (let i = 0; i < delay * 120 + k; i++) tick(G);
        addBall(G.w, 498.5, 700, 0, -600);
        let rest = 0, most = 0, ready = 0, held = 0;
        for (let i = 0; i < 8 * 120; i++) {
          tick(G);
          rest = G.w.balls.some((b) => inLane(b) && b.still > 0) ? rest + 1 / 120 : 0;
          most = Math.max(most, rest);
          if (launchReady(G)) ready++;
          plunger(G, true); if (G.w.plunger.holding) held++; plunger(G, false);
        }
        if (most > 0.3) fell++;
        t.expect(most < 2, `${what}: the longest rest in the lane is ${most.toFixed(2)} s`);
        t.equal([ready, held], [0, 0], `${what}: ticks Launch was ready, presses the plunger took`);
        t.expect(!G.w.balls.some(inLane), `${what}: the lane is clear in the end`);
      }
      t.expect(fell >= 8, 'a ball did fall back and rest in the lane: ' + fell);
    },
  },
  {
    name: 'W5-S3-01 every feed is launched by its own launch, the longest wait (a locked ball replaced) too, and not before it',
    node: true,
    async run(t) {
      const feeds = { multiball: 0.4, usual: 0.7, 'save and kickback': 0.9, lock: 1.2 };
      for (const [name, delay] of Object.entries(feeds)) {
        const G = launched(7), t0 = G.t;
        api.autoLaunch(G, delay);
        let fired = [], hits = 0;
        for (let i = 0; i < 2.6 * 120; i++) {
          tick(G);
          for (const c of G.cues) { if (c.k === 'sound' && c.name === 'plunger') fired.push(+(c.t - t0).toFixed(3)); if (c.k === 'sound' && c.name === 'plungerHit') hits++; }
          G.cues.length = 0;
        }
        t.expect(fired.length === 1 && Math.abs(fired[0] - delay) < 0.02 && hits === 1, `${name}: one launch, its own, at ${delay} s: ${fired.join()} (${hits} strokes of the plunger)`);
        t.expect(!G.w.balls.some(inLane), `${name}: and the lane is clear`);
      }
      const G = launched(7); G.f.lockLit = true;   // the same through the lock itself
      const b = G.w.balls[0]; b.held = null; G.w.events.push({ t: 'hole', sw: G.T.sw.lock, ball: b.id, speed: 100 });
      tick(G); const t0 = G.t;
      let at = 0;
      for (let i = 0; i < 3 * 120 && !at; i++) { tick(G); if (G.w.balls.length && !G.w.balls.some(inLane)) at = G.t - t0; }
      t.expect(at > 1.15 && at < 1.5, `a locked ball's replacement leaves the lane at ${at.toFixed(2)} s`);
    },
  },
];
