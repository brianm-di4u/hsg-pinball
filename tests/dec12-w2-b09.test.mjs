// Pipeline dec12 Wave 2, Batch W2-B09 (WF-1 mechanics_tone_unity):
// - W1-S5-02 (merged W2-S4-01, W2-S1-06): Spent Arlington lock cannot dequeue a stale coaching tip or spotlight arrowLock;
//   still-available lock, ramp relight, mode wild shot, and multiball restart remain independent.
// - W1-S5-03 (merged 21 material/glass/steel/ramp findings): Raised 2D ramp/wire cues, grounded chrome steel ball horizon + contact shadows,
//   stationary opposite-corner exterior glass catches (CD-WF2-10), and localized 2D/3D hardware impact spill within 40 KiB flat reserve & <=2 extra 3D draws.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW } from '../src/js/sim/lamps.js';
import { createCoach } from '../src/js/ui/coach.js';
import { GLASS_CORNERS, glassCornerLayers, makeNearRails, impactSpec } from '../src/js/gfx/view2d.js';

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
  // ---------------------------------------------------------------------------------------------- W1-S5-03 (Node)
  {
    name: 'W1-S5-03 exterior glass corners (CD-WF2-10), shared near-rail/impact helpers, cubeCam guard (CD-WF3-07), Ruling 48 P() arity, and 40 KiB flat reserve',
    node: true,
    async run(t) {
      // 1. CD-WF2-10: two short separated exterior corner catches + displaced shadow wholly outside swept playfield (arch r=254 around (264,830), shooter inner wall x=514)
      t.equal(GLASS_CORNERS.ul.segs.length, 2, 'upper-left corner has 2 separated catches');
      t.equal(GLASS_CORNERS.lr.segs.length, 2, 'lower-right corner has 2 separated catches');
      t.expect(GLASS_CORNERS.z > GLASS_CORNERS.shadowZ, 'glass plane sits above displaced shadow plane');
      for (const [a, b] of GLASS_CORNERS.ul.segs) {
        const [ox, oy] = GLASS_CORNERS.ul.off;
        for (const [x, y] of [a, b, [a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy]]) {
          const r = Math.hypot(x - 264, y - 830);
          t.expect(r > 260, `ul point (${x},${y}) r=${r.toFixed(1)} clears outer arch r=258`);
          t.expect(x >= 0 && x <= 100 && y >= 960 && y <= 1080, `ul point (${x},${y}) stays inside upper-left corner spandrel`);
        }
      }
      for (const [a, b] of GLASS_CORNERS.lr.segs) {
        const [ox, oy] = GLASS_CORNERS.lr.off;
        for (const [x, y] of [a, b, [a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy]]) {
          t.expect(x >= 516, `lr point (${x},${y}) clears shooter inner wall x=514`);
          t.expect(y >= 10 && y <= 150, `lr point (${x},${y}) stays bounded in lower-right exterior corner`);
        }
      }
      // Gap between separated catches (not a continuous bezel)
      const ulGap = Math.hypot(GLASS_CORNERS.ul.segs[1][0][0] - GLASS_CORNERS.ul.segs[0][1][0], GLASS_CORNERS.ul.segs[1][0][1] - GLASS_CORNERS.ul.segs[0][1][1]);
      const lrGap = Math.hypot(GLASS_CORNERS.lr.segs[1][0][0] - GLASS_CORNERS.lr.segs[0][1][0], GLASS_CORNERS.lr.segs[1][0][1] - GLASS_CORNERS.lr.segs[0][1][1]);
      t.expect(ulGap >= 10 && lrGap >= 10, `corner catches separated by visible gaps (ul=${ulGap.toFixed(1)}mm, lr=${lrGap.toFixed(1)}mm)`);

      // 2. Shared glassCornerLayers ordering
      const layers = glassCornerLayers();
      t.equal(layers.length, 3, 'glassCornerLayers produces shadow, base, highlight layers');
      t.expect(layers[0][0] < layers[1][0] && layers[1][0] < layers[2][0], 'z ordering: shadow < base < highlight');

      // 3. Shared makeNearRails & impactSpec
      const nr = makeNearRails(T, 3);
      for (const [label, x, y] of [['bumper1', 150, 878], ['bhFordyce', 194, 681], ['slingL', 118, 260]]) {
        const hits = nr(x, y);
        t.expect(hits.length > 0 && hits.length <= 3, `makeNearRails finds 1..3 adjacent rails near ${label} (${hits.length})`);
        t.expect(hits.every((m) => m.sg.group !== 'rail' && m.sg.vis !== 'none'), `${label} rails exclude outer wood rail and invisible walls`);
      }
      const th = { glow: '#3fe0c5' };
      t.equal(impactSpec({ k: 'flash', name: 'bumper1' }, th), [0.18, '#3fe0c5', 0], 'bumper flash spec');
      t.equal(impactSpec({ k: 'flash', name: 'bhFordyce' }, th), [0.25, '#ffd877', 0], 'target flash spec');
      t.equal(impactSpec({ k: 'flash', name: 'slingL' }, th), [0.2, '#ff7a5c', 0], 'slingL flash spec');
      t.equal(impactSpec({ k: 'kickback', side: 'L' }, th), [0.3, '#7dde7a', 2], 'kickback spec');
      t.equal(impactSpec({ k: 'climax', name: 'jackpot' }, th), [0.26, '#ffd877', 1], 'climax spec');
      t.equal(impactSpec({ k: 'flash', name: 'bumper1', still: true }, th), null, 'still bumper flash excluded from dynamic spill');
      t.equal(impactSpec({ k: 'flash', name: 'bumper1', heldLight: true }, th), null, 'heldLight flash excluded from dynamic spill');

      // 4. view3d.js CD-WF3-07 cubeCam guard & Ruling 48 4-arg P(...) in draw()
      const v3Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view3d.js'), 'utf8');
      t.expect(/gMesh\.visible\s*=\s*false[\s\S]{0,220}spMesh\.visible\s*=\s*false[\s\S]{0,220}cubeCam\.update/.test(v3Src), 'view3d hides gMesh and spMesh during cubeCam.update()');
      const drawStart = v3Src.indexOf('draw(G, interp, o = {})');
      const drawBody = v3Src.slice(drawStart);
      const pCalls = [...drawBody.matchAll(/\bP\(([^)]*)\)/g)];
      const badP = pCalls.filter((m) => m[1].split(',').length !== 4);
      t.equal(badP.length, 0, `view3d draw() keeps all P(...) calls at 4 args (Ruling 48), bad=${badP.length}`);

      // 5. Flat download 40 KiB reserve & assets/ strictly 3 files
      const idxB = fs.statSync(path.join(GAME, 'index.html')).size;
      const artB = fs.statSync(path.join(GAME, 'assets', 'art.js')).size;
      const flatTot = idxB + artB;
      const freeB = 1536 * 1024 - flatTot;
      t.expect(freeB >= 40 * 1024, `flat total ${flatTot} B keeps >= 40 KiB free (${(freeB / 1024).toFixed(2)} KiB free)`);
      const assets = fs.readdirSync(path.join(GAME, 'assets')).sort();
      t.equal(assets, ['art.js', 'art3d.js', 'manifest.json', 'models.js'], 'assets/ strictly 4 files (W3-S4-02 deferred art3d.js)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S5-03 (Browser)
  {
    name: 'W1-S5-03 browser (2D & 3D, full & reduced motion): flat steel horizon/core luminance separation, raised ramp/wire & glass cues, localized impact spill peak->settle, <=2 extra 3D draws & intact cube/toys/lights',
    async run(t) {
      await t.waitIdle(30000);
      // 1. Flat 2D verification (full & reduced motion)
      for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { tier: '2d', motion, highlight: false, sound: false, tipsSeen: true, callouts: false });
        await t.waitFrames(3);
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 4);
        await t.game('act', 'clearBalls');
        await t.game('act', 'placeBall', 246, 560, 0, 0, 1);
        await t.game('step', 2);
        await t.waitFrames(2);
        const rest2d = await t.page.evaluate(() => {
          const g = window.__game;
          const m = g.materialInfo();
          // Sample steel ball luminance profile from 2D canvas: upper-left bright catch vs lower-mid dark equatorial horizon
          const c = document.querySelector('#table canvas');
          const ctx = c.getContext('2d');
          const rect = c.getBoundingClientRect();
          const [sx, sy] = g.viewScreen(246, 560, 0);
          const scX = c.width / Math.max(1, rect.width), scY = c.height / Math.max(1, rect.height);
          const px = sx * scX, py = sy * scY;
          const bRad = Math.max(3, g.viewScale(246, 560) * 13.5 * scX);
          const lumAt = (x, y) => {
            const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
            return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
          };
          const core = lumAt(px, py);
          const belt = lumAt(px, py + bRad * 0.42);
          return { m, core: +core.toFixed(1), belt: +belt.toFixed(1), bRad: +bRad.toFixed(2) };
        });
        t.equal([rest2d.m.view, rest2d.m.rampTaper, rest2d.m.steelHorizon, rest2d.m.spillActive], ['2d', true, true, 0], `2D ${motion}: rest materialInfo clean`);
        t.expect(rest2d.m.wireTies > 0, `2D ${motion}: wire cross-ties active (${rest2d.m.wireTies})`);
        t.expect(rest2d.core > rest2d.belt + 35 && rest2d.core >= 140, `2D ${motion}: steel bright center (${rest2d.core}) cleanly brighter than dark equatorial horizon (${rest2d.belt})`);

        // Trigger bumper + target hit at deterministic render clock -> peak (+30 ms) -> settle (+450 ms)
        await t.game('act', 'clock', 5000);
        await t.game('act', 'switch', 'bumper1', 'hit');
        await t.game('act', 'switch', 'bhFordyce', 'hit');
        await t.game('step', 1);
        await t.game('act', 'clock', 5030);
        await t.game('step', 1);
        const peak2d = await t.game('materialInfo');
        t.expect(peak2d.spillActive > 0, `2D ${motion}: localized rail spill active at hit peak (${peak2d.spillActive})`);
        await t.game('act', 'clock', 5450);
        await t.game('step', 1);
        const settle2d = await t.game('materialInfo');
        t.equal(settle2d.spillActive, 0, `2D ${motion}: localized rail spill settles cleanly to 0`);
        await t.game('act', 'clock', null);
      }

      // 2. 3D verification (desktop High; mobile Medium & Low)
      const tiers3d = t.viewport === 'mobile' ? ['medium', 'low'] : ['high'];
      for (const tier of tiers3d) {
        await t.game('applySettings', { tier, motion: 'full', highlight: true, sound: false, tipsSeen: true, callouts: false });
        await t.waitFrames(3);
        if ((await t.state()).view !== '3d') continue;
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 6000);
        await t.game('step', 4);
        const rest3d = await t.page.evaluate(() => ({ m: window.__game.materialInfo(), i: window.__game.getState().gfx }));
        t.equal(rest3d.m.view, '3d', `3D ${tier}: active`);
        t.equal(rest3d.m.spillActive, 0, `3D ${tier}: zero spills at rest`);
        t.equal(rest3d.m.extraDraws, 1, `3D ${tier}: exactly 1 extra draw at rest (glassCornerMesh only)`);
        t.equal(rest3d.i.pointLights, tier === 'high' ? 6 : tier === 'medium' ? 2 : 0, `3D ${tier}: pointLights unchanged`);
        t.equal([rest3d.i.toys.models, rest3d.i.toys.parts], [14, 75], `3D ${tier}: toys models/parts unchanged`);
        t.expect(rest3d.i.toys.mats <= 50, `3D ${tier}: toys mats <= 50 (${rest3d.i.toys.mats})`);
        t.equal(rest3d.m.cubeSize, tier === 'high' ? 256 : 128, `3D ${tier}: CubeCamera size preserved`);

        // Impact peak (+30 ms) -> spill active (<=2 extra draws), then settles (+450 ms) back to 1 extra draw
        await t.game('act', 'switch', 'bumper1', 'hit');
        await t.game('act', 'switch', 'bhFordyce', 'hit');
        await t.game('step', 1);
        await t.game('act', 'clock', 6030);
        await t.game('step', 1);
        const peak3d = await t.game('materialInfo');
        t.expect(peak3d.spillActive > 0 && peak3d.extraDraws <= 2, `3D ${tier}: hit peak activates localized spill (${peak3d.spillActive}) within <=2 extra draws (${peak3d.extraDraws})`);
        await t.game('act', 'clock', 6450);
        await t.game('step', 1);
        const settle3d = await t.game('materialInfo');
        t.equal([settle3d.spillActive, settle3d.extraDraws], [0, 1], `3D ${tier}: localized spill settles to 0 and hides spillMesh (extraDraws=1)`);
        await t.game('act', 'clock', null);
      }
    },
  },
];
