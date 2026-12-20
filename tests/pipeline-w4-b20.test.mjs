// Pipeline wave 4, batch W4-B20: WF-6 gameplay_systems
// (W6-P-N03: stale Daily resume / past-day recordGame streak-backfill guard & Arlington Lock 1/2 replacement ball save;
//  W6-S3-06 verified already_done by 2f3b90a, 15b643a, 622178a and tested in pipeline-w2-b20 & pipeline-w4-b02).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, DIFFICULTY } from '../src/js/sim/rules.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const L = buildLamps();

function inPlay(difficulty = 'standard', seed = 71) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, difficulty, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function sinkLock(G) {
  const h = T.holes.find((q) => q.name === 'lock'), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
  return b;
}
function drainAll(G) {
  for (const b of [...G.w.balls]) {
    b.held = null;
    G.w.events.push({ t: 'drain', ball: b.id, x: 242 });
  }
  tick(G);
}

export const tests = [
  {
    name: 'W6-P-N03 Arlington Lock 1 and Lock 2 replacement balls get Math.min(8, saveSecs) ball save on Standard & Easy, survive immediate drain, never set inLane, and stay 0 s on Expert (CD-WF1-05)',
    node: true,
    async run(t) {
      // 1. Standard (saveSecs = 10 -> 8 s replacement save) on Lock 1 and Lock 2
      const S = inPlay('standard', 701);
      S.f.locks = 0; S.f.locksLit = 2;
      const tLock1 = S.t;
      sinkLock(S);
      t.equal(S.f.locks, 1, 'Lock 1 recorded');
      t.equal(S.ball.inLane, false, 'Lock 1 replacement auto-launch does not set inLane (W5-S3-01 / W6-S5-02)');
      t.expect(Math.abs((S.ball.saveUntil - tLock1) - Math.min(8, DIFFICULTY.standard.saveSecs)) < 0.05,
        'Standard Lock 1 grants 8 s ball save: got ' + (S.ball.saveUntil - tLock1).toFixed(3));
      t.expect(lampStates(S, L, 0.1).shootAgain > 0, 'shootAgain lamp illuminates during Lock 1 replacement ball save');

      // Advance past autoLaunch (1.2 s) and saveOn cue (1.4 s), then drain immediately -> must BALL SAVED
      run(S, 1.8);
      t.expect(S.cues.some((c) => c.k === 'sound' && c.name === 'saveOn'), 'saveOn cue fires after Lock 1 autoLaunch');
      t.equal(S.w.balls.length, 1, 'Lock 1 replacement ball is live');
      S.cues.length = 0;
      drainAll(S);
      t.equal([S.scene, S.player.ball], ['game', 1], 'immediate drain after Lock 1 is saved (still Ball 1)');
      t.expect(S.cues.some((c) => c.k === 'dmd' && c.text === 'BALL SAVED'), 'BALL SAVED fires for Lock 1 replacement drain');

      // Lock 2 after prior save expires: catch the saved replacement ball, let save expire, then sink Lock 2
      run(S, 1.2);
      t.equal(S.w.balls.length, 1, 'saved replacement ball spawned');
      Object.assign(S.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: S.t } });
      run(S, 9);
      t.expect(S.t >= S.ball.saveUntil, 'prior save has expired before Lock 2');
      S.cues.length = 0;
      const tLock2 = S.t;
      sinkLock(S);
      t.equal(S.f.locks, 2, 'Lock 2 recorded');
      t.equal(S.ball.inLane, false, 'Lock 2 replacement auto-launch does not set inLane');
      t.expect(Math.abs((S.ball.saveUntil - tLock2) - 8) < 0.05,
        'Standard Lock 2 grants 8 s ball save: got ' + (S.ball.saveUntil - tLock2).toFixed(3));
      run(S, 1.8);
      S.cues.length = 0;
      drainAll(S);
      t.equal([S.scene, S.player.ball], ['game', 1], 'immediate drain after Lock 2 is saved');
      t.expect(S.cues.some((c) => c.k === 'dmd' && c.text === 'BALL SAVED'), 'BALL SAVED fires for Lock 2 replacement drain');

      // 2. Easy (saveSecs = 20 -> capped at 8 s; never shortens an already-longer active save)
      const E = inPlay('easy', 702);
      E.f.locks = 0; E.f.locksLit = 2;
      const tEasy1 = E.t;
      sinkLock(E);
      t.expect(Math.abs((E.ball.saveUntil - tEasy1) - 8) < 0.05,
        'Easy Lock 1 caps replacement save at 8 s: got ' + (E.ball.saveUntil - tEasy1).toFixed(3));
      run(E, 1.4);
      Object.assign(E.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: E.t } });
      E.ball.saveUntil = E.t + 16;
      const keepUntil = E.ball.saveUntil;
      sinkLock(E);
      t.expect(E.ball.saveUntil >= keepUntil - 0.02, 'Lock 2 never shortens an existing longer save on Easy');

      // 3. Expert (saveSecs = 0 -> strictly 0 s save per CD-WF1-05)
      const X = inPlay('expert', 703);
      X.f.locks = 0; X.f.locksLit = 2;
      sinkLock(X);
      t.equal(X.f.locks, 1, 'Expert Lock 1 recorded');
      t.equal(X.ball.saveUntil, 0, 'Expert Lock 1 grants strictly 0 s ball save (CD-WF1-05)');
      run(X, 1.8);
      t.expect(!X.cues.some((c) => c.k === 'sound' && c.name === 'saveOn'), 'Expert Lock 1 emits no saveOn cue');
      X.cues.length = 0;
      drainAll(X);
      t.equal(X.scene, 'bonus', 'Expert Lock 1 immediate drain ends the ball without BALL SAVED');
      t.expect(!X.cues.some((c) => c.k === 'dmd' && c.text === 'BALL SAVED'), 'Expert never triggers BALL SAVED');
    },
  },
  {
    // Changed in wave 6 (W6-B02, W6-P-N02) and deep-1212 W2-B01 (f8f7bd2, W1-P-N03, CD-WF1-17): a Daily game dealt on one day and finished after midnight
    // counts on the day it was dealt, never writes an unplayed day, and unlocks streak goals (e.g. streak3) from the connected played span it completes
    // without re-awarding on a subsequent day. Part A (stale resume) is unchanged.
    name: 'W6-P-N03 a stale Daily resume is never offered; a Daily finished after midnight counts on the day it was dealt (W6-P-N02), never on a day nobody played, and unlocks streak3 from the connected span (W1-P-N03); same-day Daily still records and prunes against todayKey()',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());

      // Seed a daily history with a missed gap on 2026-11-12 (played Nov 11 & Nov 13 -> streak = 1 on Nov 13)
      const seedGap = () => t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:daily', JSON.stringify({
          v: 1, longest: 1,
          days: { '2026-11-11': { best: 100000, plays: 1 }, '2026-11-13': { best: 120000, plays: 1 } },
        }));
      });

      // Part A: stale resume from missed day 2026-11-12 is rejected on 2026-11-13
      await seedGap();
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:resume', JSON.stringify({
          v: 1, practice: false, difficulty: 'standard', daily: '2026-11-12', rng: 12345, skillLane: 1,
          player: { score: 45000, ball: 2, ballsPerGame: 3, extraBalls: 0, bonusX: 1, tilted: false, warnings: 0, bob: 0, match: null, skillShots: 0, eb: 0 },
          features: { spa: [0, 0, 0], springTemp: 100, boilUntil: 0, row: [0, 0, 0, 0, 0, 0, 0, 0], rowsDone: 0, grandSoakLit: false, grandSoakMult: 1, ramps: 0, towerLevel: 0, locksLit: 1, lockRamps: 0, locks: 0, fifth: 0, spins: 0, ebsLit: 0, mysteryLit: false, modesPlayed: [0, 0, 0, 0, 0, 0], modesWon: [0, 0, 0, 0, 0, 0], nextMode: 0, wizardLit: false, ebLitByModes: false, bathsTotal: 0, orbits: 0, round: 0, boils: 0, reserves: 0, bathHits: 0, jackpots: 0, wizards: 0, mbs: [0, 0, 0], modeWins: [0, 0, 0, 0, 0, 0], held: null, modeCarry: [0, 0, 0, 0, 0, 0], roundModeBonus: 0 },
        }));
      });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', '2026-11-13');
      t.equal(await t.page.$('#b-continue'), null, 'stale 2026-11-12 daily resume is not offered on 2026-11-13');

      // Part B: a Daily game dealt on 2026-11-12 and finished on 2026-11-13 counts on 2026-11-12, the day it was dealt (W6-P-N02)
      await t.game('setToday', '2026-11-12');
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { player: { ball: 3, ballsPerGame: 3, score: 150000, extraBalls: 0 }, ball: { saveUntil: 0 } });
      await t.game('setToday', '2026-11-13');
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 6 && (await t.state()).scene !== 'over'; i++) await t.game('step', 120);
      t.equal((await t.state()).scene, 'over', 'stale daily game reached Game Over');

      const afterStale = await t.page.evaluate(() => ({
        daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
        stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
        prog: window.__game.progress(),
      }));
      const d12 = afterStale.daily.days['2026-11-12'];
      t.expect(!!d12 && d12.plays === 1 && d12.best >= 150000, 'the game is recorded once on 2026-11-12, the day it was dealt: ' + JSON.stringify(d12));
      t.equal(afterStale.daily.days['2026-11-13'], { best: 120000, plays: 1 }, 'the 2026-11-13 record is untouched (nothing is written for the clock day)');
      t.equal(Object.keys(afterStale.daily.days).sort(), ['2026-11-11', '2026-11-12', '2026-11-13'], 'no day nobody played is written');
      t.equal(afterStale.prog.streak, 3, 'the streak reads the three days really played (Nov 11, 12, 13)');
      t.equal(afterStale.daily.longest, 3, 'longest streak 3');
      t.equal(afterStale.stats.earned.streak3, '2026-11-13', 'W1-P-N03: completing the Nov 11-12-13 connected span unlocks Three Days Running on finish day');
      t.equal(afterStale.stats.earned.daily, '2026-11-13', 'the finished Daily earns Daily Soak');
      t.expect(afterStale.stats.games >= 1 && afterStale.stats.score >= 150000, 'lifetime games and score are still recorded');

      // Part C: same-day Daily finish on 2026-11-14 records cleanly, increments streak to 4, preserves first-earned streak3 date, and prunes old entries against todayKey()
      await t.page.evaluate(() => {
        const d = JSON.parse(localStorage.getItem('hsg-pinball:daily'));
        d.days['2026-10-01'] = { best: 50000, plays: 1 };   // > 35 days before 2026-11-14
        localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
      });
      await t.game('setToday', '2026-11-14');
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { player: { ball: 3, ballsPerGame: 3, score: 90000, extraBalls: 0 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 6 && (await t.state()).scene !== 'over'; i++) await t.game('step', 120);
      t.equal((await t.state()).scene, 'over', 'same-day daily game reached Game Over');

      const afterToday = await t.page.evaluate(() => ({
        daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
        stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
        prog: window.__game.progress(),
      }));
      t.equal(afterToday.daily.days['2026-11-14'].plays, 1, 'same-day 2026-11-14 recorded');
      t.expect(afterToday.daily.days['2026-11-14'].best >= 90000, 'same-day best recorded');
      t.equal(afterToday.daily.days['2026-10-01'], undefined, 'entry older than DAYS_KEPT pruned against todayKey()');
      t.equal(afterToday.prog.streak, 4, 'streak increments honestly across the days really played, Nov 11 -> Nov 14 (4)');
      t.equal(afterToday.stats.earned.streak3, '2026-11-13', 'Three Days Running keeps the day it was first earned and is not re-awarded');
      t.equal(afterToday.stats.earned.daily, '2026-11-13', 'Daily Soak keeps the day it was first earned');

      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
