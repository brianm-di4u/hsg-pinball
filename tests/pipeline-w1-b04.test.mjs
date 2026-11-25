// Pipeline wave 1, batch W1-B04 (W6-P-N01): a ball that ends, or a tilt, takes its waiting launches, call-outs and sounds with it. Before, a
// multiball's feeds (+0.5 s, +1.6 s) came into the bonus count or the next ball: bonus paid up to three times, balls skipped, Ball 2 a multiball.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, flipper, nudge, launchReady, api, DIFFICULTIES } from '../src/js/sim/rules.js';
import { addBall } from '../src/js/sim/physics.js';
import { createBot } from '../src/js/sim/bot.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const START = { arlington: 'startArlington', soak: 'startGrandSoak', valley: 'startValley' };
const KINDS = Object.keys(START);
// a game with its first ball launched and held still in the middle of the table, where nothing happens to it
function inPlay(seed = 5, difficulty = 'standard') {
  const G = createGame(T, { seed }); newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.f.row = [1, 1, 1, 1, 1, 1, 1, 0]; G.f.towerLevel = 2; G.player.bonusX = 3;   // something to pay a bonus for
  G.cues.length = 0; G.log = [];
  return G;
}
// one tick, with its cues kept in G.log
function step1(G) { tick(G); G.log.push(...G.cues.map((c) => ({ ...c, ball: G.player.ball }))); G.cues.length = 0; }
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) step1(G); };
const drainAll = (G) => { for (const b of G.w.balls) { b.held = { sw: -1, drained: true, since: G.t }; G.w.events.push({ t: 'drain', ball: b.id, x: 240 }); } };
const cuesOf = (G, k) => G.log.filter((c) => c.k === k);
const said = (G, text) => G.log.filter((c) => c.k === 'dmd' && c.text === text).length;
const BONUS = 7 * 2000 + 2 * 10000;   // of the game inPlay() makes
// a saucer with the first ball in it, as if it had just been shot there
function saucer(G, name) {
  const h = T.holes.find((q) => q.name === name), b = G.w.balls[0];
  Object.assign(b, { x: h.x, y: h.y, vx: 0, vy: 0, held: { sw: h.sw, since: G.t } });
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 100 });
  return b;
}
// nudge until the table tilts (Standard: two warnings, then the tilt)
function tiltIt(G) { for (let i = 0; i < 40 && !G.player.tilted; i++) nudge(G, i % 2 ? 'left' : 'right'); }
// from the bonus count of ball 1: the rest of the game, each ball left alone in the lane for 6 s (the player is slow) and then drained
function playOut(t, G, what) {
  for (const want of [2, 3]) {
    for (let i = 0; i < 4 * 120 && G.scene !== 'game'; i++) step1(G);
    t.equal([G.scene, G.player.ball], ['game', want], `${what}: ball ${want} is served`);
    if (G.scene !== 'game') return;
    let most = 0, ready = true;
    for (let i = 0; i < 6 * 120; i++) { step1(G); most = Math.max(most, G.w.balls.length); ready = ready && launchReady(G); }
    t.expect(most === 1 && ready && !G.ball.fed, `${what}: ball ${want} is one ball that waits 6 s for its player (most on the table ${most}, ready ${ready}, fed ${G.ball.fed})`);
    G.ball.saveUntil = 0; drainAll(G); step1(G);
  }
  run(G, 4);
  t.equal([G.scene, G.player.ball, G.w.balls.length, G.timers.length], ['over', 3, 0, 0], `${what}: then the game is over, with no ball and nothing waiting`);
  t.equal(cuesOf(G, 'bonus').map((c) => c.ball), [1, 2, 3], `${what}: one bonus count a ball`);
  t.equal([cuesOf(G, 'serve').length, said(G, 'GAME OVER')], [2, 1], `${what}: two more serves and one GAME OVER`);
}

export const tests = [
  {
    name: 'W6-P-N01 Expert, the only ball drains as a multiball starts: one bonus, then balls 2 and 3 each alone, with and without skipping the count',
    node: true,
    async run(t) {
      for (const kind of KINDS) for (const at of [0, 0.4]) for (const skip of [false, true]) {
        const what = `${kind}, drained at ${at} s${skip ? ', count skipped' : ''}`;
        const G = inPlay(11, 'expert');
        api[START[kind]](G); run(G, at);
        const s0 = G.player.score;
        drainAll(G); step1(G);
        t.equal(G.scene, 'bonus', `${what}: the ball is over`);
        t.equal(G.timers.filter((q) => !q.bonus).length, 0, `${what}: nothing of the ball is left waiting`);
        if (skip) {
          run(G, 0.85); flipper(G, 'L', true); flipper(G, 'L', false);
          t.equal([G.scene, G.player.ball], ['game', 2], `${what}: the flip goes to ball 2`);
        } else {
          let most = 0;
          for (let i = 0; i < 2.5 * 120; i++) { step1(G); most = Math.max(most, G.w.balls.length); }
          t.equal([most, G.scene, G.player.ball], [0, 'bonus', 1], `${what}: no ball comes onto the table in the bonus count`);
        }
        t.equal(G.player.score - s0, 3 * BONUS, `${what}: the bonus is paid once`);
        playOut(t, G, what);
      }
    },
  },
  {
    name: 'W6-P-N01 Standard, a tilt as a multiball starts (from the saucers, before and after the first feed): no ball is fed after it, and ball 2 is alone',
    node: true,
    async run(t) {
      const shoot = {
        arlington: (G) => { G.f.lockLit = true; G.f.locks = 2; saucer(G, 'lock'); },
        soak: (G) => { G.f.grandSoakLit = true; saucer(G, 'vapors'); },
        valley: (G) => { G.f.wizardLit = true; saucer(G, 'vapors'); },
      };
      for (const kind of KINDS) for (const at of [0.2, 0.6, 1.3]) {
        const what = `${kind}, tilted at ${at} s`;
        const G = inPlay(21);
        shoot[kind](G); run(G, at);
        t.equal(G.mb && G.mb.kind, kind, `${what}: the multiball has started`);
        t.equal(G.w.balls.length, at < 0.5 ? 1 : 2, `${what}: balls on the table`);
        tiltIt(G);
        t.expect(G.player.tilted, `${what}: tilted`);
        t.expect(G.timers.every((q) => q.kick), `${what}: only saucers have something waiting`);
        const last = G.w.nextBallId;
        for (let i = 0; i < 60 * 120 && G.scene === 'game'; i++) step1(G);
        t.equal([G.scene, G.w.nextBallId], ['bonus', last], `${what}: every ball drains by itself and no new one came`);
        t.equal(cuesOf(G, 'bonus').map((c) => c.tilted), [true], `${what}: one NO BONUS`);
        playOut(t, G, what);
      }
    },
  },
  {
    name: 'W6-P-N01 a ball the table fed, still waiting for its launch when the table tilts, is plunged and drains; the next served ball is the player\'s',
    node: true,
    async run(t) {
      const cases = {   // how the fed ball got there
        'ball save': (G) => { G.ball.saveUntil = G.t + 60; drainAll(G); },
        kickback: (G) => { const b = G.w.balls[0]; b.held = null; G.w.events.push({ t: 'hit', sw: T.sw.outL, ball: b.id, x: b.x, y: b.y, speed: 900, dir: 1 }); },
        'locked ball': (G) => { G.f.lockLit = true; saucer(G, 'lock'); },
      };
      for (const [what, make] of Object.entries(cases)) {
        const G = inPlay(31);
        make(G); run(G, 0.2);
        t.expect(G.ball.fed && G.w.balls.length === 1 && G.w.balls[0].x > 480, `${what}: the fed ball is in the lane`);
        tiltIt(G);
        t.equal(G.timers.length, 0, `${what}: its launch is called off`);
        run(G, 1.5);
        t.expect(!G.w.balls.some((b) => b.x > 480 && b.y < 150), `${what}: but the tilted table plunges it within 1.5 s`);
        for (let i = 0; i < 30 * 120 && G.scene === 'game'; i++) step1(G);
        t.equal(G.scene, 'bonus', `${what}: and it drains`);
        playOut(t, G, what);
      }
      // and with no tilt a fed ball is launched, and plunged again after 4 s if it falls back, as W5-S3-01 left it
      const G = inPlay(32);
      api.autoLaunch(G, 0.9); run(G, 2);
      t.expect(!G.w.balls.some((b) => b.x > 480 && b.y < 150), 'a fed ball still leaves the lane');
      G.w.balls.length = 1;
      const b = addBall(G.w, 498.5, 104);
      run(G, 3); t.expect(b.y < 150, 'one that fell back waits');
      run(G, 4); t.expect(!(b.x > 480 && b.y < 150), 'and is plunged again');
    },
  },
  {
    name: 'W6-P-N01 two last balls drained in one tick end the ball once; a ball that drains in the bonus count or after the game only leaves the table',
    node: true,
    async run(t) {
      for (const kind of KINDS) {
        const G = inPlay(41);
        api[START[kind]](G); G.ball.saveUntil = 0; G.timers.length = 0;
        const s0 = G.player.score, b = addBall(G.w, 200, 400);
        b.held = { sw: -2, since: 0 };
        drainAll(G); step1(G);
        t.equal([G.scene, G.w.balls.length, cuesOf(G, 'bonus').length, G.player.score - s0], ['bonus', 0, 1, 3 * BONUS], `${kind}: both gone, one bonus`);
        t.equal(cuesOf(G, 'sound').filter((c) => c.name === 'drain').length, 1, `${kind}: one drain is heard`);
        playOut(t, G, `${kind}, two at once`);
      }
      for (const scene of ['bonus', 'over', 'attract']) {
        const G = inPlay(42);
        if (scene === 'bonus') { drainAll(G); step1(G); } else G.scene = scene;
        G.w.balls.length = 0; G.log.length = 0;
        const s0 = G.player.score, timers = G.timers.length;
        addBall(G.w, 240, 400); drainAll(G); step1(G);
        t.equal([G.scene, G.w.balls.length, G.player.score, G.timers.length, G.log.length], [scene, 0, s0, timers, 0], `${scene}: the ball is gone and nothing else happens`);
      }
    },
  },
  {
    name: 'W6-P-N01 autoLaunch does nothing in the bonus count, after the game, on the title or on a tilted table',
    node: true,
    async run(t) {
      const asks = { bonus: (G) => { drainAll(G); step1(G); }, over: (G) => { G.scene = 'over'; }, attract: (G) => { G.scene = 'attract'; }, tilted: (G) => { api.tilt(G); } };
      for (const [name, make] of Object.entries(asks)) {
        const G = inPlay(51); make(G);
        const n = G.w.balls.length, timers = G.timers.length;
        t.equal([api.autoLaunch(G, 0.4), G.w.balls.length, G.timers.length, G.ball.fed], [null, n, timers, false], name);
      }
      const G = inPlay(52);
      t.expect(api.autoLaunch(G, 0.4) && G.ball.fed && G.w.balls.length === 2, 'in play it feeds a ball');
    },
  },
  {
    name: 'W6-P-N01 a saucer still throws its ball back on time after a tilt, and call-outs of the ball do not outlive it',
    node: true,
    async run(t) {
      const G = inPlay(61);
      G.mb = { kind: 'arlington', jackpot: 75000, jackpotLit: false, t0: 0 };   // in a multiball the Vapors gives a Mystery: the ball is held 1.8 s
      const b = saucer(G, 'vapors'); run(G, 1.6);
      t.expect(b.held, 'held by the Vapors');
      tiltIt(G); run(G, 0.35);   // its own kick is due 0.2 s on; the tilt's release would come at 0.6 s
      t.expect(!b.held, 'thrown back when it was due');
      // LOCK IS LIT waits 2.1 s after the third ramp
      const ramp = (H) => { H.f.ramps = 2; H.w.events.push({ t: 'roll', sw: T.sw.rampMade, ball: H.w.balls[0].id, x: 250, y: 500, speed: 900, dir: 1 }); step1(H); };
      const A = inPlay(62); ramp(A); run(A, 2.5);
      t.equal(said(A, 'LOCK IS LIT'), 1, 'in play LOCK IS LIT is said');
      const B = inPlay(62); ramp(B); drainAll(B); run(B, 2.4);
      t.equal([B.scene, said(B, 'LOCK IS LIT')], ['bonus', 0], 'not in the bonus count of a ball that drained first');
      const C = inPlay(62); ramp(C); drainAll(C); step1(C); run(C, 0.9); flipper(C, 'L', true); run(C, 3);
      t.equal([C.scene, C.player.ball, said(C, 'LOCK IS LIT'), C.f.lockLit], ['game', 2, 0, true], 'nor on the ball after it; the lock itself is still lit');
      const D = inPlay(62); ramp(D); tiltIt(D); run(D, 3);
      t.equal(said(D, 'LOCK IS LIT'), 0, 'nor on a tilted table');
      // anything put off during the count is dropped with it
      for (const skip of [false, true]) {
        const F = inPlay(64);
        let fired = false;
        drainAll(F); step1(F); F.timers.push({ at: F.t + 3, fn: () => { fired = true; } });
        run(F, 1); if (skip) flipper(F, 'L', true); run(F, 5);
        t.equal([F.scene, F.player.ball, fired, F.timers.length], ['game', 2, false, 0], 'nothing put off during the count reaches the next ball' + (skip ? ', skipped' : ''));
      }
      // the count itself is untouched, and a wizard that ends with the ball still names the round in it
      const E = inPlay(63);
      api.startValley(E); E.ball.saveUntil = 0; E.timers.length = 0;
      drainAll(E); run(E, 2.5);
      t.equal([said(E, 'WIZARD MODE OVER'), said(E, 'ROUND 2'), E.scene], [1, 1, 'bonus'], 'the round is named during the count');
      t.equal(cuesOf(E, 'sound').filter((c) => c.name === 'bonusTick' || c.name === 'bonusX').map((c) => [c.name, c.n]), [['bonusTick', 0], ['bonusTick', 1], ['bonusTick', 2], ['bonusTick', 3], ['bonusX', 3]], 'the count is sounded as before');
    },
  },
  {
    name: 'W6-P-N01 whole games with a tilt in every multiball: one bonus a serve, every serve alone, three balls, and the same seed gives the same game',
    node: true,
    async run(t) {
      const play = (seed, difficulty) => {
        const G = createGame(compileTable(spec), { seed }); newGame(G, { balls: 3, seed, difficulty });   // its own table: a bumper's 60 ms rest is kept on the table, on the last game's clock
        const bot = createBot(G, { skill: 0.8, seed: 99 + seed });
        const r = { bonuses: 0, serves: [], alone: true, fedTilted: false, log: [] };
        let starts = 0, tiltAt = 0, newest = null;   // newest: the newest ball when the table tilted
        for (let n = 0; n < 120 * 60 * 30 && G.scene !== 'over'; n++) {
          bot();
          if (G.scene === 'game' && !G.player.tilted) {
            // the first ball to land in a saucer starts a multiball, and the table tilts up to 1.75 s into it
            if (!G.mb && G.w.balls.some((b) => b.held && !b.held.drained)) { api[START[KINDS[(seed + starts++) % 3]]](G); tiltAt = G.t + (seed % 8) * 0.25; }
            if (G.mb && G.t >= tiltAt) api.tilt(G);
          }
          if (!G.player.tilted) newest = null; else newest ??= G.w.nextBallId;
          tick(G);
          if (G.player.tilted && newest != null && G.w.nextBallId !== newest) r.fedTilted = true;
          for (const c of G.cues) {
            if (c.k === 'bonus') r.bonuses++;
            if (c.k === 'serve') { r.serves.push(G.player.ball); r.alone = r.alone && G.w.balls.length === 1; }
            r.log.push(c.k + (c.text || c.name || '') + G.w.tick);
          }
          G.cues.length = 0;
        }
        return { ...r, starts, scene: G.scene, score: G.player.score, left: G.w.balls.length, eb: G.player.eb, log: r.log.join() };
      };
      let starts = 0;
      for (const difficulty of DIFFICULTIES) for (let seed = 1; seed <= 16; seed++) {
        const r = play(seed, difficulty), what = `${difficulty} seed ${seed}`;
        starts += r.starts;
        t.equal([r.scene, r.bonuses, r.alone, r.fedTilted, r.left], ['over', r.serves.length, true, false, 0], `${what}: one bonus a serve, each serve alone, none fed to a tilted table`);
        if (!r.eb) t.equal(r.serves, [1, 2, 3], `${what}: the balls`);
        if (seed <= 4) t.expect(JSON.stringify(play(seed, difficulty)) === JSON.stringify(r), `${what}: played again it is the same game`);
      }
      t.expect(starts >= 20, 'the games did start multiballs: ' + starts);
    },
  },
  {
    name: 'W6-P-N01 in the page: tilt as Grand Soak starts, and ball 2 comes up alone, waiting for Launch',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('newGame', { seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'multiball', 'soak');
      for (let i = 0; i < 12; i++) await t.game('act', 'nudge', i % 2 ? 'left' : 'right');
      let s = await t.state();
      t.expect(s.player.tilted && s.mb && s.physics.balls.length === 1, 'tilted with the feed still to come');
      let most = 0;
      for (let i = 0; i < 720 && s.scene === 'game'; i++) { await t.game('step', 5); s = await t.state(); most = Math.max(most, s.physics.balls.length); }
      t.equal([s.scene, most], ['bonus', 1], 'the tilted ball drains, and the feed never comes');
      await t.stepUntil((q) => q.scene === 'game', { max: 400, chunk: 5, label: 'ball 2' });
      await t.game('step', 600);
      s = await t.state();
      t.equal([s.scene, s.player.ball, s.physics.balls.length, s.ball.inLane, s.ball.launched], ['game', 2, 1, true, false], 'ball 2 is alone in the lane 5 s later');
      const dir = path.resolve(GAME, 'screenshots', 'w1-b04', t.viewport);
      fs.mkdirSync(dir, { recursive: true });
      await t.page.screenshot({ path: path.join(dir, 'w6-p-n01-ball-2.png') });
      if (t.viewport === 'mobile') t.expect(await t.page.evaluate(() => { const e = document.querySelector('#b-launch'); return !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility === 'visible'; }), 'and Launch is up');
    },
  },
];
