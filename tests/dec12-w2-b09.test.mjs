// Pipeline dec12 Wave 2, Batch W2-B09 (WF-1 mechanics_tone_unity):
// - W1-S5-02 (merged W2-S4-01, W2-S1-06): Spent Arlington lock cannot dequeue a stale coaching tip or spotlight arrowLock;
//   still-available lock, ramp relight, mode wild shot, and multiball restart remain independent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW } from '../src/js/sim/lamps.js';
import { createCoach } from '../src/js/ui/coach.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN_OUT = path.resolve(GAME, '..', '..', '_game_pipeline', 'runs', 'hsg-pinball-deep-1212', 'wf-7', 'W2-B09');
const T = compileTable(spec);
const LAMPS = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

const saveShot = async (t, name) => {
  if (!fs.existsSync(path.dirname(RUN_OUT))) return;
  fs.mkdirSync(RUN_OUT, { recursive: true });
  await t.page.screenshot({ path: path.join(RUN_OUT, `${name}-${t.viewport}.png`) });
};

function makeHost() {
  const shown = [], hidden = [], said = [], done = [];
  return {
    shown, hidden, said, done,
    show(text, id) { shown.push({ id, text }); },
    hide() { hidden.push(true); },
    say(text) { said.push(text); },
    done(skipped) { done.push(skipped); },
  };
}

function inPlay(seed = 19) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-S5-02 (Node)
  {
    name: 'W1-S5-02 coach revalidates lock eligibility at both dequeues, dismisses spent/superseded active lock tips, preserves ramp relight and 2nd lit lock',
    node: true,
    async run(t) {
      // 1. Spend the only lit lock while 'goal' tip is active -> queued 'lock' is dropped without marking shownIds, never fires when queue drains, and relight still fires later.
      const h1 = makeHost();
      const c1 = createCoach(h1);
      c1.start(0, 1);
      c1.trigger('lock', 0, true, true);
      t.expect(c1.pending.includes('lock'), 'lock initially queued behind opening tips');
      // Advance plunge -> flip -> goal
      c1.poll({ t: 0.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c1.note('flip');
      c1.poll({ t: 1.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      t.equal(c1.stepId, 'goal', 'on goal opening tip');
      // Spend the only lit lock during 'goal'
      c1.note('lock');
      c1.poll({ t: 2.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.expect(!c1.pending.includes('lock'), 'spent lock purged from pending queue');
      t.expect(!c1.shownIds.has('lock'), 'spent unshown lock NOT burned in shownIds so later relight can cue');
      // Drain goal -> vapors -> finish opening tips while lockReady stays false
      c1.poll({ t: 9.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal(c1.stepId, 'vapors', 'advances to vapors');
      c1.poll({ t: 16.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal(c1.active, false, 'opening sequence finishes cleanly');
      c1.poll({ t: 16.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal([c1.active, c1.stepId], [false, null], 'spent lock never dequeues after opening tips finish');
      t.expect(!h1.shown.some((s) => s.id === 'lock'), 'lock tip was never displayed while spent');
      // Now relight a lock via ramp -> lockReady becomes true -> lock tip legitimately fires
      t.equal(c1.trigger('lock', 17.0, false, true), true, 'relit lock triggers accurately');
      t.equal([c1.active, c1.stepId], [true, 'lock'], 'relit lock displays its tip');

      // 2. Second dequeue path (transitioning from one active contextual tip directly into pending): spent lock must not dequeue there either.
      const h2 = makeHost();
      const c2 = createCoach(h2);
      c2.start(0, 1);
      c2.poll({ t: 0.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c2.note('flip');
      c2.poll({ t: 1.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c2.poll({ t: 8.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c2.poll({ t: 15.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal(c2.active, false, 'c2 past opening tips');
      c2.trigger('nudge', 16.0, false, false);
      t.equal(c2.stepId, 'nudge', 'nudge contextual tip active');
      c2.trigger('lock', 16.2, false, true);
      t.expect(c2.pending.includes('lock'), 'lock queued behind active nudge');
      // Spend lock right as nudge expires -> 2nd dequeue site must NOT pop spent lock
      c2.poll({ t: 21.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal([c2.active, c2.stepId], [false, null], '2nd dequeue site skips spent lock');
      t.expect(!h2.shown.some((s) => s.id === 'lock'), 'lock never shown on 2nd dequeue path');

      // 3. Active 'lock' tip dismisses immediately when spent (lockReady=false) or superseded by a mode (inMode=true).
      const h3 = makeHost();
      const c3 = createCoach(h3);
      c3.start(0, 1);
      c3.poll({ t: 0.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c3.note('flip');
      c3.poll({ t: 1.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c3.poll({ t: 8.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c3.poll({ t: 15.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      c3.trigger('lock', 16.0, false, true);
      t.equal([c3.active, c3.stepId], [true, 'lock'], 'active lock tip shown');
      c3.poll({ t: 16.1, lane: false, balls: 1, ball: 1, inMode: false, lockReady: false });
      t.equal([c3.active, c3.stepId], [false, null], 'active lock tip immediately dismissed on spend (before 0.7 s dwell)');

      // 4. Outstanding 2nd lit lock keeps lock tip valid even after collecting lock 1.
      const h4 = makeHost();
      const c4 = createCoach(h4);
      c4.start(0, 1);
      c4.trigger('lock', 0, true, true);
      c4.poll({ t: 0.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c4.note('flip');
      c4.poll({ t: 1.5, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c4.note('lock'); // 1 of 2 locks collected, 1 still lit
      c4.poll({ t: 2.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c4.poll({ t: 9.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c4.poll({ t: 16.0, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      c4.poll({ t: 16.2, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true });
      t.equal([c4.active, c4.stepId], [true, 'lock'], 'still-available 2nd lock dequeues and cues accurately');
    },
  },
  {
    name: 'W1-S5-02 lamps.js suppresses lock coach spotlight when locksLit===0 while preserving real locks, mode assists and multiball restart (full & reduced motion)',
    node: true,
    async run(t) {
      for (const reduced of [false, true]) {
        const G = inPlay(23);
        G.f.locksLit = 0;
        // Spent lock with stale coachStep === 'lock': arrowLock must remain at IDLE_ARROW, not spotlighted
        const spent = lampStates(G, LAMPS, 0.25, reduced, 'lock');
        t.equal(spent.arrowLock, IDLE_ARROW, `reduced=${reduced}: spent lock with coachStep='lock' keeps arrowLock at IDLE_ARROW (${spent.arrowLock})`);
        // And vapors ready arrow is NOT falsely dimmed by a bogus lock spotlight
        t.expect(spent.arrowVapors > IDLE_ARROW, `reduced=${reduced}: open-play arrowVapors stays active (${spent.arrowVapors})`);

        // Real lit lock with coachStep === 'lock': spotlight raises arrowLock cleanly
        G.f.locksLit = 1;
        const lit = lampStates(G, LAMPS, 0.25, reduced, 'lock');
        t.equal(lit.arrowLock, 1, `reduced=${reduced}: lit lock with coachStep='lock' spotlights arrowLock`);

        // Independent mode wild shot with locksLit === 0: arrowLock stays lit by lockCounts(m)
        G.f.locksLit = 0;
        api.startMode(G, MODE.soak);
        const modeSt = lampStates(G, LAMPS, 0.2, reduced, 'lock');
        t.equal(modeSt.arrowLock, 1, `reduced=${reduced}: mode wild shot lights arrowLock independently when locksLit===0`);

        // Independent multiball restart with locksLit === 0: both arrowLock and arrowVapors stay lit
        const G2 = inPlay(24);
        G2.f.locksLit = 0;
        G2.ball.mbRestart = { kind: 'arlington', until: G2.t + 10, used: false };
        const resSt = lampStates(G2, LAMPS, 0.25, reduced, 'lock');
        t.equal([resSt.arrowLock, resSt.arrowVapors], [1, 1], `reduced=${reduced}: multiball restart lights both arrowLock & arrowVapors independently`);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S5-02 (Browser)
  {
    name: 'W1-S5-02 live browser (full & reduced motion): taking only lit lock behind goal tip never dequeues stale lock tip or boosts arrowLock; ramp relight & restart stay valid',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(15000);
      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { tipsSeen: false, motion, callouts: false });
        await t.game('newGame', { balls: 3, seed: 1212, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 5);
        // Plunge into play and advance plunge -> flip -> goal using a real flip input
        await t.game('act', 'plunge', 0.78);
        await t.game('step', 100);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 30);
        await t.game('resume');
        await t.page.keyboard.down('KeyZ');
        await t.waitFrames(2);
        await t.page.keyboard.up('KeyZ');
        await t.game('pause');
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 110);
        const atGoal = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          locksLit: window.__game.getState().features.locksLit,
        }));
        t.equal(atGoal.coach.stepId, 'goal', `${motion}: reached goal opening tip`);
        t.equal(atGoal.locksLit, 1, `${motion}: Lock 1 starts lit`);

        // Spend the only lit lock by sinking the ball into Arlington lock while 'goal' is active
        await t.game('act', 'placeBall', 242.5, 748, 0, 120);
        await t.game('act', 'switch', 'lock', 'hole');
        await t.game('step', 10);
        // Move replacement ball to mid-playfield and step in short intervals (re-placing so ball stays in play) to drain goal + vapors opening tips
        for (let k = 0; k < 20; k++) {
          await t.game('act', 'placeBall', 250, 500, 0, 0);
          await t.game('step', 96);
        }
        await t.waitFrames(2);
        const afterSpend = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          locksLit: window.__game.getState().features.locksLit,
          locks: window.__game.getState().features.locks,
          arrowLock: window.__game.getState().lamps.arrowLock,
        }));
        t.log(`${motion} after spend+drain:`, JSON.stringify(afterSpend));
        t.equal(afterSpend.locksLit, 0, `${motion}: zero locks lit after taking lock 1`);
        t.equal(afterSpend.locks, 1, `${motion}: 1 physical lock banked`);
        t.expect(afterSpend.coach.stepId !== 'lock', `${motion}: spent lock never dequeued as active tip`);
        t.expect(!afterSpend.coach.pending.includes('lock'), `${motion}: spent lock purged from pending queue`);
        t.expect(!afterSpend.coach.shownIds.includes('lock'), `${motion}: unshown spent lock not burned in shownIds`);
        t.equal(afterSpend.arrowLock, IDLE_ARROW, `${motion}: arrowLock sits at IDLE_ARROW (${afterSpend.arrowLock})`);
        if (motion === 'full') await saveShot(t, 'w1-s5-02-spent-drain-2d');

        // Now relight Lock 2 via Mountain Tower ramp -> coach 'lock' tip fires accurately and arrowLock lights
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('act', 'switch', 'rampMade', 'roll');
        await t.game('step', 6);
        await t.waitFrames(2);
        const afterRelight = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          locksLit: window.__game.getState().features.locksLit,
          arrowLock: window.__game.getState().lamps.arrowLock,
        }));
        t.log(`${motion} after ramp relight:`, JSON.stringify(afterRelight));
        t.equal(afterRelight.locksLit, 1, `${motion}: ramp relights Lock 2`);
        t.equal([afterRelight.coach.active, afterRelight.coach.stepId], [true, 'lock'], `${motion}: relit lock triggers accurate lock tip`);
        t.expect(afterRelight.arrowLock > IDLE_ARROW, `${motion}: arrowLock lit for relit lock (${afterRelight.arrowLock})`);
        if (motion === 'full') await saveShot(t, 'w1-s5-02-relight-2d');

        // Spending that active relit lock immediately dismisses the active 'lock' tip and returns arrowLock to IDLE_ARROW
        await t.game('act', 'placeBall', 242.5, 748, 0, 120);
        await t.game('act', 'switch', 'lock', 'hole');
        await t.game('step', 6);
        await t.waitFrames(2);
        const afterActiveSpend = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          locksLit: window.__game.getState().features.locksLit,
          arrowLock: window.__game.getState().lamps.arrowLock,
        }));
        t.equal(afterActiveSpend.locksLit, 0, `${motion}: active lock spend reduces locksLit to 0`);
        t.expect(afterActiveSpend.coach.stepId !== 'lock', `${motion}: active lock tip immediately dismissed on collection`);
        t.equal(afterActiveSpend.arrowLock, IDLE_ARROW, `${motion}: arrowLock returns to IDLE_ARROW immediately`);
      }
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
    },
  },
];
