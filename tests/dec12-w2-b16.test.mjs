// Dec 12 Wave 2, Batch W2-B16:
// - W1-P-N04: gate bot manual plunges on launchReady(G) and reset pending delay on lost eligibility or different ball;
//   leave auto-feeds (lock replacement, ball save, kickback, multiball) to rules.js.
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES, ROW_AIM, VAP } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, launchReady, STANDARD } from '../src/js/sim/rules.js';
import { createBot, AIM } from '../src/js/sim/bot.js';
import { createWorld, addBall, removeBall, step, autoPlunge, setPlunger, queueInput, SKILL_LANES, TICK } from '../src/js/sim/physics.js';
import { aimWindows } from '../tools/shot-map.mjs';
import * as BAL from '../tools/balance.mjs';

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
  {
    name: 'W1-S3-04 (s3-make-attribution, pin-s4-aim-attribution) bot onFlip carries ball ID, one physical switch credits at most one non-superseded same-ball attempt, unrelated balls credit zero, rebounds are distinguished, endpoint span matches windowVerdict, and per-house best-cradle table covers all 8 houses',
    node: true,
    async run(t) {
      // 1. Bot onFlip always attaches integer ball identity
      const flips = [];
      for (let seed = 11; seed < 16 && flips.length < 15; seed++) {
        const G = createGame(T, { seed });
        newGame(G, { balls: 3, seed });
        const bot = createBot(G, { skill: 0.95, seed: 88 + seed, onFlip: (f) => flips.push(f) });
        for (let i = 0; i < Math.round(240 / TICK) && G.scene !== 'over' && flips.length < 15; i++) {
          bot(); tick(G); G.cues.length = 0;
        }
      }
      t.expect(flips.length >= 5, `bot produced aimed flips (${flips.length})`);
      t.expect(flips.every((f) => Number.isInteger(f.ball) && f.ball > 0), 'every onFlip payload includes positive integer ball ID: ' + JSON.stringify(flips[0]));

      // 2. Controlled attribution: two successive attempts by ball 1 + unrelated hit by ball 2
      t.expect(typeof BAL.recordAttempt === 'function' && typeof BAL.attributeSwitchEvent === 'function', 'balance.mjs exports recordAttempt and attributeSwitchEvent');
      const aimed = [];
      BAL.recordAttempt(aimed, { side: 'L', shot: 'Quapaw', from: 'cradle', speed: 180, along: 0.245, ball: 1 }, 10.0);
      BAL.recordAttempt(aimed, { side: 'L', shot: 'Quapaw', from: 'cradle', speed: 190, along: 0.245, ball: 1 }, 10.4);
      // Unrelated ball 2 hits bhQuapaw -> must credit ZERO attempts
      const wrongBall = BAL.attributeSwitchEvent(aimed, 'bhQuapaw', 2, 10.6);
      t.equal(wrongBall, null, 'second ball hitting target credits zero attempts');
      t.equal(aimed.map((a) => a.hit), [false, false], 'both ball-1 attempts remain uncredited after ball-2 hit');
      // Unrelated switch by ball 1 (bhMaurice) -> credits zero Quapaw attempts and marks prior switch for rebound detection
      const wrongSw = BAL.attributeSwitchEvent(aimed, 'bhMaurice', 1, 10.7);
      t.equal(wrongSw, null, 'unrelated switch credits zero attempts');
      // Ball 1 now hits bhQuapaw -> credits ONLY the latest non-superseded attempt (index 1), marked rebound=true, never earlier superseded attempt (index 0)
      const credited = BAL.attributeSwitchEvent(aimed, 'bhQuapaw', 1, 10.8);
      t.expect(credited === aimed[1], 'ball 1 hit credits only the latest non-superseded attempt');
      t.equal(aimed.map((a) => a.hit), [false, true], 'one eligible physical switch credits at most one attempt (earlier superseded attempt stays false)');
      t.equal([aimed[1].direct, aimed[1].rebound], [false, true], 'prior bhMaurice contact marks the Quapaw make as rebound, not direct');

      // Direct single-shot attempt without prior switch contact is marked direct=true, rebound=false
      const directList = [];
      BAL.recordAttempt(directList, { side: 'R', shot: 'vapors', from: 'cradle', speed: 150, along: 0.55, ball: 3 }, 20.0);
      const hitDirect = BAL.attributeSwitchEvent(directList, 'vapors', 3, 20.25);
      t.expect(hitDirect === directList[0] && directList[0].direct && !directList[0].rebound, 'clean single-shot hit is attributed as direct');
      // Second hit on same switch cannot double-credit the same attempt
      t.equal(BAL.attributeSwitchEvent(directList, 'vapors', 3, 20.5), null, 'already-credited attempt is not credited twice');

      // 3. shotLine endpoint span matches windowVerdict (no +0.01 inflation) and distinguishes sample point count
      const A = aimWindows();
      const row = BAL.shotTable({ skill: 0.95, shots: { 'reserve cradle L': { tried: 10, made: 4, direct: 3, rebound: 1 } } }, A)[0];
      const expectedSpan = +(A.cradle.L.reserve[1] - A.cradle.L.reserve[0]).toFixed(2);
      const expectedPts = Math.round(expectedSpan / 0.01) + 1;
      t.equal([row.span, row.points], [expectedSpan, expectedPts], 'shotTable exposes endpoint span and sample point count separately');
      const line = BAL.shotLine(row);
      t.expect(line.includes(`span ${expectedSpan.toFixed(2)}, ${expectedPts} pts`), `shotLine prints endpoint span & point count: ${line}`);

      // 4. validateMakes binds every traced shot to the shooting ball
      const lw = A.cradle.L.lock;
      const tr = BAL.traceShot('L', +((lw[0] + lw[1]) / 2).toFixed(2), 'cradle');
      t.expect(tr.flipped && Number.isInteger(tr.ball) && tr.heard.some((h) => h.shot === 'lock' && h.ball === tr.ball), 'traceShot binds heard switch to shooting ball ID: ' + JSON.stringify(tr));

      // 5. Per-house best-cradle table covers all 8 houses and historical series is preserved beside attributed series
      t.expect(typeof BAL.houseCradleTable === 'function', 'balance.mjs exports houseCradleTable');
      const r = BAL.simulate({ games: 3, skill: 0.95, seed: 1, rotate: true });
      t.expect(r.historicalShots && typeof r.historicalShots === 'object', 'simulate() keeps historicalShots beside attributed shots');
      const houses = BAL.houseCradleTable(r, A);
      t.equal(houses.map((h) => h.house), BATHHOUSES, 'houseCradleTable lists all 8 Bathhouse Row houses in order');
      t.expect(houses.every((h) => 'span' in h && 'tried' in h && 'made' in h && 'direct' in h && 'rebound' in h && 'status' in h), 'every house row reports span, tried, made, direct, rebound, status');
    },
  },
  {
    name: 'W1-S3-04 (pin-reserve-left-only) Reserve left-cradle gate counts ONLY left-cradle attempts/makes, never right-cradle, rolling, or unrelated balls, with 25% floor unchanged',
    node: true,
    async run(t) {
      t.expect(typeof BAL.reserveCradle === 'function', 'balance.mjs exports reserveCradle');
      const baseRun = {
        shots: {
          'reserve cradle L': { tried: 20, made: 4, direct: 4, rebound: 0 }, // 20% (< 25% -> miss)
          'reserve cradle R': { tried: 10, made: 10, direct: 10, rebound: 0 }, // right cradle must NOT inflate left-cradle gate!
          'reserve roll L': { tried: 10, made: 10, direct: 10, rebound: 0 },   // roll must NOT inflate cradle gate!
          'reserve roll R': { tried: 10, made: 10, direct: 10, rebound: 0 },
        },
        aim: { 'reserve/cradle': { tried: 30, made: 14 } }, // pooled aim would falsely look like 47%!
      };
      t.equal(BAL.reserveCradle(baseRun), [4, 20], 'reserveCradle reads ONLY left cradle (4/20), ignoring right cradle (10/10) and rolls');
      const miss = BAL.verdict(baseRun, ['reserve']);
      t.expect(miss.length === 1 && /made 4 of 20 \(20%\), under 25%/.test(miss[0]), 'left-only 4/20 fails the unchanged 25% gate despite 10/10 right-cradle & roll makes: ' + miss);
      const passRun = { ...baseRun, shots: { ...baseRun.shots, 'reserve cradle L': { tried: 20, made: 5, direct: 5, rebound: 0 } } };
      t.equal(BAL.reserveCradle(passRun), [5, 20], '5/20 left cradle meets 25% threshold');
      t.equal(BAL.verdict(passRun, ['reserve']), [], '5/20 (25%) passes Reserve gate');
      t.equal(BAL.TARGETS.reserveCradleMin, 0.25, 'Reserve left-cradle threshold stays fixed at 25%');
    },
  },
  {
    name: 'W1-S3-01 all 8 Bathhouse Row houses reach widest endpoint span >= 0.03 with aimed single-ball live makes, KEEP and W2-B08 lock windows preserved, validateMakes 100%, and 8/8 Grand Soak Super gate intact',
    node: true,
    async run(t) {
      const A = aimWindows();
      const span = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0);

      // 1. Every one of the 8 Bathhouse Row houses clears the 0.03 endpoint span floor and matches ROW_AIM
      const widest = {};
      const bestFeed = {};
      for (const h of BATHHOUSES) {
        const cands = ['roll', 'cradle'].flatMap((m) => ['L', 'R'].map((s) => ({ m, s, w: A[m][s]['bh' + h], sp: span(A[m][s]['bh' + h]) }))).filter((c) => c.w);
        cands.sort((a, b) => b.sp - a.sp);
        widest[h] = cands[0] ? cands[0].sp : 0;
        bestFeed[h] = cands[0] || null;
        t.expect(widest[h] >= 0.03, `${h}: widest endpoint span ${widest[h].toFixed(2)} >= 0.03 (${cands.map((c) => `${c.m} ${c.s} ${JSON.stringify(c.w)}`).join(', ')})`);
      }
      t.equal(ROW_AIM, widest, 'ROW_AIM matches aimWindows() verbatim across all 8 houses');
      t.equal(BAL.windowVerdict(A), [], 'balance.mjs windowVerdict has ZERO misses (all 6 major floors + all 8 Bathhouse Row houses >= floor)');

      // 2. KEEP list and W2-B08 Arlington lock preservation
      const has = (w, p) => !!w && w[0] <= p && p <= w[1];
      t.expect(span(A.roll.R.vapors) >= 0.04 && has(A.roll.R.vapors, 0.57), `vapors roll R ${JSON.stringify(A.roll.R.vapors)} >= 0.04 over 0.57`);
      t.expect(span(A.cradle.R.vapors) >= 0.04 && has(A.cradle.R.vapors, 0.55), `vapors cradle R ${JSON.stringify(A.cradle.R.vapors)} >= 0.04 over 0.55`);
      t.expect(span(A.roll.R.orbit) >= 0.08 && has(A.roll.R.orbit, 0.87), `orbit roll R ${JSON.stringify(A.roll.R.orbit)} >= 0.08 over 0.87`);
      t.expect(span(A.cradle.R.orbit) >= 0.12 && has(A.cradle.R.orbit, 0.84), `orbit cradle R ${JSON.stringify(A.cradle.R.orbit)} >= 0.12 over 0.84`);
      t.expect(span(A.roll.R.lock) >= 0.06 && span(A.cradle.L.lock) >= 0.06, `W2-B08 lock windows preserved: roll R=${span(A.roll.R.lock)}, cradle L=${span(A.cradle.L.lock)}`);
      t.expect(span(A.roll.L.ramp) >= 0.06 && span(A.cradle.L.ramp) >= 0.04, `ramp windows preserved: roll L=${span(A.roll.L.ramp)}, cradle L=${span(A.cradle.L.ramp)}`);
      t.expect(span(A.roll.L.reserve) >= 0.06 && span(A.cradle.L.reserve) >= 0.06, `reserve windows preserved: roll L=${span(A.roll.L.reserve)}, cradle L=${span(A.cradle.L.reserve)}`);

      // 3. validateMakes 100% heard, W2-B08 clean lock direct entries, and aimed live-physics make for every house
      const makes = BAL.validateMakes(A);
      t.expect(makes.every((m) => m.heard === m.positions), 'validateMakes hears 100% of window positions');
      const lockRR = makes.find((m) => m.shot === 'lock' && m.mode === 'roll' && m.side === 'R');
      const lockCL = makes.find((m) => m.shot === 'lock' && m.mode === 'cradle' && m.side === 'L');
      t.equal([lockRR.also, lockCL.also], [[], []], 'W2-B08 lock roll R and cradle L remain clean direct entries (also === [])');
      for (const h of BATHHOUSES) {
        const bf = bestFeed[h];
        const mid = +((bf.w[0] + bf.w[1]) / 2).toFixed(2);
        const tr = BAL.traceShot(bf.s, mid, bf.m);
        t.expect(tr.flipped && tr.heard.some((x) => x.shot === h && x.ball === tr.ball && x.dt < BAL.MAKE_SECS),
          `${h}: aimed ${bf.m} ${bf.s} @ ${mid} achieves same-ball live make (${JSON.stringify(tr.heard)})`);
      }

      // 4. Guards intact (CD-WF1-07) and Vapors scoop moved cleanly behind Superior
      const wallNames = new Set(spec.walls.map((w) => w.name));
      t.expect(wallNames.has('outGuardL') && wallNames.has('outGuardR'), 'outGuardL and outGuardR remain intact');
      t.expect(VAP.y > 700, `Vapors scoop moved north of Bathhouse Row (y=${VAP.y})`);

      // 5. 8/8 Grand Soak Super Jackpot gate (CD-WF6-07): 7 distinct houses do NOT light Super, 8th (Superior) DOES
      const G = createGame(T, { seed: 55 });
      newGame(G, { balls: 3, seed: 55 });
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
      Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
      api.startGrandSoak(G);
      const hit = (name) => { G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 800, dir: 1, ball: G.w.balls[0].id, x: 250, y: 650 }); tick(G); };
      for (let i = 1; i < 8; i++) hit('bh' + BATHHOUSES[i]);
      t.equal(G.mb.superLit, false, '7 of 8 houses hit (Superior missing) does NOT light Grand Soak Super Jackpot');
      hit('bhSuperior');
      t.equal(G.mb.superLit, true, 'hitting 8th distinct house (Superior) lights Grand Soak Super Jackpot');
      const vHole = T.holes.find((h) => h.name === 'vapors');
      G.cues.length = 0;
      G.w.events.push({ t: 'hole', sw: vHole.sw, ball: G.w.balls[0].id, speed: 500 });
      tick(G);
      t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'SUPER JACKPOT'), 'Vapors collects SUPER JACKPOT once all 8 houses are made');
    },
  },
  {
    name: 'W1-S3-02 (s3-expert-exit-control, pin-vp-loss-profile, return-risk-distribution, pin-s4-orbit-recovery, s5-expert-feeds) orbitGuide exit keeps raw Expert side drains < 35% with 0 saves/kickbacks, Standard 0.8 ball time in 35-90 s, soft/full plunges clear, guards/orbit/spinner intact, and drainRoutes instrumented',
    node: true,
    async run(t) {
      // 1. Structural invariants: guards intact, 1 Standard kickback/side, orbit aperture x 14..58, spinner intact
      const wallNames = new Set(spec.walls.map((w) => w.name));
      t.expect(wallNames.has('outGuardL') && wallNames.has('outGuardR'), 'outGuardL and outGuardR remain intact');
      t.equal(STANDARD.kickbacks, 1, 'Standard retains exactly 1 kickback per side');
      const sp = spec.triggers.find((tr) => tr.name === 'spinner');
      t.equal([sp.a[0], sp.b[0]], [14, 58], 'orbit aperture and spinner span x 14..58');

      // 2. Full plunge (1.0), auto-plunge (0.82), and soft/minimum skill-shot held pull (lane A lower bound) all clear shooter lane cleanly (CD-WF0-06)
      for (const [label, runPull] of [
        ['soft-A', (w) => { setPlunger(w, true); queueInput(w, w.time + (SKILL_LANES[2][0] * w.plunger.maxPull) / w.plunger.pullRate, (q) => setPlunger(q, false)); }],
        ['auto-0.82', (w) => autoPlunge(w, 0.82)],
        ['full-1.0', (w) => autoPlunge(w, 1.0)],
      ]) {
        const w = createWorld(T), b = addBall(w, 498.5, 104);
        for (let i = 0; i < 60; i++) step(w);
        runPull(w);
        let cleared = false;
        for (let i = 0; i < Math.round(5 / TICK); i++) {
          step(w); w.events.length = 0;
          if (b.x < 470 && b.y > 200) { cleared = true; break; }
        }
        t.expect(cleared, `${label} plunge clears shooter lane cleanly`);
      }

      // 3. Drain-route instrumentation exports & per-route breakdown on Standard 0.8 (30g) and raw Expert 0.8 & 0.95 (30g quick check; full 100g gated by balance --check)
      t.expect(typeof BAL.classifyRoute === 'function' && typeof BAL.drainSide === 'function', 'balance.mjs exports classifyRoute and drainSide');
      t.equal([BAL.classifyRoute('orbitDown'), BAL.classifyRoute('slingL'), BAL.classifyRoute('shooterLane'), BAL.classifyRoute('outL')], ['orbit', 'sling', 'launch', null], 'classifyRoute categorizes path switches and ignores outlanes');
      const s8 = BAL.simulate({ games: 30, skill: 0.8, seed: 1, rotate: true });
      const e8 = BAL.simulate({ games: 30, skill: 0.8, seed: 1, difficulty: 'expert', rotate: true });
      const e95 = BAL.simulate({ games: 30, skill: 0.95, seed: 1, difficulty: 'expert', rotate: true });
      t.log(`Std 0.8 (30g): ball=${s8.ballAvg.toFixed(1)}s side=${(s8.sideShare * 100).toFixed(1)}% L:${s8.drains.outL} R:${s8.drains.outR} boil=${s8.boilsPerGame.toFixed(2)}`);
      t.log(`Exp 0.8 (30g): side=${(e8.sideShare * 100).toFixed(1)}% L:${e8.drains.outL} R:${e8.drains.outR} saves=${e8.saves} kb=${e8.kickbacks} routes=${Object.keys(e8.drainRoutes).join(',')}`);
      t.log(`Exp 0.95 (30g): side=${(e95.sideShare * 100).toFixed(1)}% L:${e95.drains.outL} R:${e95.drains.outR} saves=${e95.saves} kb=${e95.kickbacks}`);
      t.expect(s8.ballAvg >= 35 && s8.ballAvg <= 90, `Standard 0.8 ball time ${s8.ballAvg.toFixed(1)} s is inside 35-90 s`);
      t.expect(s8.sideShare < 0.35, `Standard 0.8 side share ${(s8.sideShare * 100).toFixed(1)}% < 35%`);
      t.equal([e8.saves, e8.kickbacks, e95.saves, e95.kickbacks], [0, 0, 0, 0], 'raw Expert runs have zero saves and zero kickbacks');
      t.expect(e8.sideShare < 0.35, `raw Expert 0.8 side share ${(e8.sideShare * 100).toFixed(1)}% < 35%`);
      t.expect(e95.sideShare < 0.35, `raw Expert 0.95 side share ${(e95.sideShare * 100).toFixed(1)}% < 35%`);
      for (const [lbl, r] of [['Exp 0.8', e8], ['Exp 0.95', e95]]) {
        const routeSum = Object.values(r.drainRoutes).reduce((a, v) => a + v.total, 0);
        t.expect(routeSum >= r.drainTotal && Object.keys(r.drainRoutes).length >= 2, `${lbl}: drainRoutes accounts for every drain (${routeSum} >= ${r.drainTotal})`);
        t.expect(Object.values(r.drainRoutes).every((v) => 'outL' in v && 'outR' in v && 'flipperReach' in v && 'firstIntAvg' in v), `${lbl}: every route row reports side split and first intervention window`);
      }
    },
  },
  {
    name: 'W1-S3-01 browser visual check: Vapors, Bathhouse Row, and Arlington render cleanly in 3D and flat 2D on desktop and mobile with zero console errors',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const shotDir = process.env.W2_B16_SHOTS_DIR || '';
      const saveShot = async (name) => {
        await t.shot(name);
        if (shotDir) {
          fs.mkdirSync(shotDir, { recursive: true });
          await t.page.screenshot({ path: `${shotDir}/${name}-${t.viewport}.png` });
        }
      };
      const initTier = (await t.state()).view;
      for (const tier of initTier === '3d' ? ['3d-high', '3d-med', '2d'] : ['2d']) {
        if (tier === '3d-high') {
          await t.game('act', 'tier', 'high');
          await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
        } else if (tier === '3d-med') {
          await t.game('act', 'tier', 'medium');
          await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
        } else {
          await t.game('act', 'tier', '2d');
          await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 30000 });
        }
        await t.game('newGame', { balls: 3, seed: 4 });
        await t.game('pause');
        await t.game('step', 30);
        await t.game('act', 'multiball', 'soak');
        await t.game('step', 45);
        await t.game('act', 'clock', 32000);
        await t.game('step', 0);
        const st = await t.state();
        t.expect(st.scene === 'game' && st.mb && st.mb.kind === 'soak', `${tier}: Grand Soak active for Bathhouse Row + Vapors visual framing`);
        await saveShot(`w1-s3-01-${tier}`);
        await t.game('act', 'clock', null);
      }
    },
  },
];
