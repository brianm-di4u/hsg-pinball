// Dec 12 Wave 2, Batch W2-B16:
// - W1-P-N04: gate bot manual plunges on launchReady(G) and reset pending delay on lost eligibility or different ball;
//   leave auto-feeds (lock replacement, ball save, kickback, multiball) to rules.js.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, launchReady } from '../src/js/sim/rules.js';
import { createBot } from '../src/js/sim/bot.js';
import { addBall, removeBall, TICK } from '../src/js/sim/physics.js';

const T = compileTable(spec);

function runAutoFeedTrace(kind, withBot) {
  const G = createGame(T, { seed: 1 });
  newGame(G, { balls: 3, seed: 1 });
  // Launch ball 1 cleanly out of the shooter lane so G.ball.inLane = false
  const b0 = G.w.balls[0];
  Object.assign(b0, { x: 250, y: 500, vx: 0, vy: 0, px: 250, py: 500, held: null });
  G.ball.inLane = false;
  G.ball.launched = true;
  G.ball.saveUntil = kind === 'save' ? G.t + 10 : 0;
  G.cues.length = 0;

  if (kind === 'lock') {
    const h = T.holes.find((q) => q.name === 'lock');
    Object.assign(b0, { x: h.x, y: h.y, vx: 0, vy: 0, held: { sw: h.sw, since: G.t } });
    G.w.events.push({ t: 'hole', sw: h.sw, ball: b0.id, speed: 300 });
    tick(G);
  } else if (kind === 'save') {
    Object.assign(b0, { x: 242, y: 20, vx: 0, vy: -800 });
    tick(G);
  } else if (kind === 'kickback') {
    G.w.events.push({ t: 'roll', sw: T.sw.outL, dir: 1, speed: 500, ball: b0.id, x: 30, y: 290 });
    tick(G);
  } else if (kind === 'multiball') {
    // Keep ball 1 held mid-table so multiball spawns replacement balls into shooter lane
    b0.held = { sw: -2, since: G.t };
    api.startArlington(G);
  }
  G.cues.length = 0;

  const bot = withBot ? createBot(G, { skill: 0.95, seed: 99 }) : null;
  const trace = [];
  let clearedAt = null;
  let clearedVy = null;
  let extraAutoPlunge = false;
  const startT = G.t;

  for (let i = 0; i < Math.round(2.6 / TICK); i++) {
    const prevVel = G.w.plunger.vel;
    if (bot) bot();
    const afterBotVel = G.w.plunger.vel;
    if (prevVel === 0 && afterBotVel > 0) extraAutoPlunge = true;
    tick(G);
    const cues = G.cues.splice(0);
    const laneBall = G.w.balls.find((b) => !b.held && b.x > 480);
    if (laneBall && clearedAt == null && laneBall.y > 120) {
      clearedAt = +(G.t - startT).toFixed(4);
      clearedVy = +laneBall.vy.toFixed(2);
    }
    if (trace.length < 360) {
      trace.push({
        t: +(G.t - startT).toFixed(4),
        ready: launchReady(G),
        pVel: +G.w.plunger.vel.toFixed(2),
        pPull: +G.w.plunger.pull.toFixed(2),
        cues: cues.filter((c) => c.k === 'autoPull' || (c.k === 'sound' && (c.name === 'plunger' || c.name === 'plungerHit'))).map((c) => c.k === 'autoPull' ? 'autoPull' : c.name),
        b: laneBall ? { id: laneBall.id, y: +laneBall.y.toFixed(2), vy: +laneBall.vy.toFixed(2) } : null,
      });
    }
    if (clearedAt != null && G.t - startT > clearedAt + 0.15) break;
  }
  return { clearedAt, clearedVy, extraAutoPlunge, trace };
}

export const tests = [
  {
    name: 'W1-P-N04 (pin-bot-feed-rights) bot never plunges automatic feeds (lock 1, ball save, kickback, multiball), matches no-input control trajectory, still launches normal serves, and resets stale delay on lost eligibility or ball swap',
    node: true,
    async run(t) {
      for (const kind of ['lock', 'save', 'kickback', 'multiball']) {
        const ctrl = runAutoFeedTrace(kind, false);
        const withBot = runAutoFeedTrace(kind, true);
        t.log(`${kind}: ctrl cleared=${ctrl.clearedAt}s vy=${ctrl.clearedVy} | bot cleared=${withBot.clearedAt}s vy=${withBot.clearedVy} extraPlunge=${withBot.extraAutoPlunge}`);
        t.equal(withBot.extraAutoPlunge, false, `${kind}: bot never initiates an extra autoPlunge on a table-fed ball`);
        t.expect(ctrl.clearedAt != null && withBot.clearedAt != null, `${kind}: replacement ball clears y > 120 under rules.js`);
        t.equal(withBot.clearedAt, ctrl.clearedAt, `${kind}: replacement ball clears y > 120 at exact same tick as no-input control`);
        t.equal(withBot.clearedVy, ctrl.clearedVy, `${kind}: outgoing y-velocity matches no-input control`);
        t.equal(withBot.trace, ctrl.trace, `${kind}: full plunger, cue, launchReady, and lane-ball trace matches no-input control`);
      }

      // Normal manual serve: bot still launches cleanly
      const S = createGame(T, { seed: 1 });
      newGame(S, { balls: 3, seed: 1 });
      t.equal(launchReady(S), true, 'normal serve starts launchReady');
      const sBot = createBot(S, { skill: 0.95, seed: 99 });
      let launchedAt = null;
      for (let i = 0; i < Math.round(2.5 / TICK); i++) {
        sBot(); tick(S); S.cues.length = 0;
        if (!S.ball.inLane) { launchedAt = +S.t.toFixed(3); break; }
      }
      t.expect(launchedAt != null && launchedAt >= 0.4 && launchedAt <= 2.2, `normal serve: bot launches ball (${launchedAt} s)`);

      // Lost eligibility resets pending delay (no stale plunge carries into a later serve)
      const E = createGame(T, { seed: 2 });
      newGame(E, { balls: 3, seed: 2 });
      const eBot = createBot(E, { skill: 0.95, seed: 99 });
      eBot(); tick(E); // schedules st.plungeAt in [0.4, 1.0]
      // Lose eligibility by adding a second ball (launchReady becomes false), advance past 1.2 s
      const extra = addBall(E.w, 250, 500, 0, 0);
      extra.held = { sw: -2, since: E.t };
      t.equal(launchReady(E), false, 'adding second ball drops launchReady');
      for (let i = 0; i < Math.round(1.2 / TICK); i++) { eBot(); tick(E); E.cues.length = 0; }
      t.equal(E.w.plunger.vel, 0, 'while ineligible, bot never plunges');
      // Restore eligibility on the served ball: bot must schedule a FRESH delay (>= 0.4 s), NOT fire immediately on stale plungeAt
      removeBall(E.w, extra);
      t.equal(launchReady(E), true, 'removing second ball restores launchReady');
      const tRestore = E.t;
      let firedAfterRestore = null;
      for (let i = 0; i < Math.round(1.5 / TICK); i++) {
        eBot();
        if (E.w.plunger.vel > 0 && firedAfterRestore == null) firedAfterRestore = +(E.t - tRestore).toFixed(3);
        tick(E); E.cues.length = 0;
      }
      t.expect(firedAfterRestore != null && firedAfterRestore >= 0.39, `lost eligibility reset pending delay (fired ${firedAfterRestore} s after restore, >= 0.4 s)`);

      // Swapping to a different ball resets pending delay
      const B = createGame(T, { seed: 3 });
      newGame(B, { balls: 3, seed: 3 });
      const bBot = createBot(B, { skill: 0.95, seed: 99 });
      for (let i = 0; i < Math.round(0.35 / TICK); i++) { bBot(); tick(B); B.cues.length = 0; }
      t.equal(B.w.plunger.vel, 0, 'before swap: not yet plunged');
      const oldBall = B.w.balls[0];
      removeBall(B.w, oldBall);
      const newBall = addBall(B.w, 498.5, 104, 0, 0);
      t.expect(newBall.id !== oldBall.id && launchReady(B), 'new ball has distinct ID and is launchReady');
      const tSwap = B.t;
      let firedAfterSwap = null;
      for (let i = 0; i < Math.round(1.5 / TICK); i++) {
        bBot();
        if (B.w.plunger.vel > 0 && firedAfterSwap == null) firedAfterSwap = +(B.t - tSwap).toFixed(3);
        tick(B); B.cues.length = 0;
      }
      t.expect(firedAfterSwap != null && firedAfterSwap >= 0.39, `different ball reset pending delay (fired ${firedAfterSwap} s after swap, >= 0.4 s)`);
    },
  },
];
