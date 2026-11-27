// Pipeline wave 3, batch W3-B12: WF-6 gameplay_systems
// (W6-P-N02 Wizard-ball mode bonus preservation; W6-S3-02 earned f.mysteryLit gate & stackable f.ebsLit).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, mystery, LADDER, MODES, EB_CAP } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, MYSTERY_PULSE, IDLE_ARROW } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const L = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

function inPlay(seed = 11, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function hit(G, name, extra = {}) {
  const b = G.w.balls[0];
  G.w.events.push({ t: extra.t || 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500, ...extra });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
  return b;
}
function drainAll(G) {
  for (const b of [...G.w.balls]) {
    b.held = { sw: -1, drained: true, since: G.t };
    G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  }
  tick(G);
}
function drainOne(G) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  if (!b) return;
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
const modePart = (G) => G.bonus && G.bonus.parts.find((p) => p[0] === 'MODES')[1];
const TIMES = Array.from({ length: 240 }, (_, i) => i / 60);
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-P-N02
  {
    name: 'W6-P-N02 draining out of Valley of the Vapors preserves all 4-6 won modes in endBall() bonus and clears the banked credit for Ball 2',
    node: true,
    async run(t) {
      // Case 1: exact finding repro — 4 won modes + 7 bathhouses + Tower 3 at 3x -> 312,000 (not 132,000)
      const G = inPlay(101);
      G.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      G.f.modesWon = [1, 1, 1, 1, 0, 0];
      G.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
      G.f.towerLevel = 3;
      G.player.bonusX = 3;
      api.startValley(G);
      G.ball.saveUntil = 0;
      G.timers = G.timers.filter((q) => !q.mb);
      const s0 = G.player.score;
      drainAll(G);
      t.equal(G.scene, 'bonus', 'entered bonus after Wizard drain');
      t.equal(modePart(G), 4 * LADDER.bonusWon, 'MODES bonus credits all 4 won modes (60,000)');
      t.equal(G.bonus.total, (7 * 2000 + 3 * 10000 + 4 * LADDER.bonusWon) * 3, 'total bonus is 312,000 (not 132,000)');
      t.equal(G.player.score - s0, 312000, 'score received full 312,000 bonus');
      t.equal([G.f.round, G.f.roundModeBonus], [1, 0], 'Round 2 advanced and roundModeBonus cleared');
      t.equal(G.f.modesWon, [0, 0, 0, 0, 0, 0], 'Round 2 modesWon starts clean');

      // Ball 2 draining with no new modes played must pay 0 mode bonus (no double-pay)
      run(G, 3);
      t.equal([G.scene, G.player.ball], ['game', 2], 'Ball 2 served');
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
      G.ball.saveUntil = 0;
      drainAll(G);
      t.equal(modePart(G), 0, 'Ball 2 does not re-pay Round 1 mode bonus');

      // Case 2: 6 won modes at 5x bonusX -> 450,000 mode bonus alone
      const H = inPlay(102);
      H.f.modesPlayed = [1, 1, 1, 1, 1, 1];
      H.f.modesWon = [1, 1, 1, 1, 1, 1];
      H.player.bonusX = 5;
      api.startValley(H);
      H.ball.saveUntil = 0;
      H.timers = H.timers.filter((q) => !q.mb);
      const hs0 = H.player.score;
      drainAll(H);
      t.equal(modePart(H), 6 * LADDER.bonusWon, '6 won modes pay 90,000 base');
      t.equal(H.bonus.total, 6 * LADDER.bonusWon * 5, '6 won modes at 5x pay 450,000');
      t.equal(H.player.score - hs0, 450000, 'score credited full 450,000');

      // Case 3: 4 won + 1 played-but-lost mode -> 65,000 base
      const K = inPlay(103);
      K.f.modesPlayed = [1, 1, 1, 1, 1, 0];
      K.f.modesWon = [1, 1, 1, 1, 0, 0];
      K.player.bonusX = 2;
      api.startValley(K);
      K.ball.saveUntil = 0;
      K.timers = K.timers.filter((q) => !q.mb);
      drainAll(K);
      t.equal(modePart(K), 4 * LADDER.bonusWon + LADDER.bonusPlayed, '4 won + 1 played pay 65,000 base');
      t.equal(K.bonus.total, 130000, '2x bonus pays 130,000');
    },
  },
  {
    name: 'W6-P-N02 Wizard-ball mode bonus composes with same-ball Round 2 modes, clears on tilt, and counts paused modes once',
    node: true,
    async run(t) {
      // Case 1: survive Valley into Round 2 on same ball, win 1 Round 2 mode, then drain -> Round 1 + Round 2 paid once
      const G = inPlay(201);
      G.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      G.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startValley(G);
      run(G, 3); holdAll(G);
      G.ball.saveUntil = 0;
      G.mb.end = G.t + 0.1;
      run(G, 0.25);
      drainOne(G); drainOne(G);
      t.equal([G.mb, G.f.round, G.f.roundModeBonus], [null, 1, 60000], 'survived Valley into Round 2 with 60,000 banked');
      api.startMode(G, MODE.tower);
      api.endMode(G, true);
      drainAll(G);
      t.equal(modePart(G), 60000 + LADDER.bonusWon, 'same-ball Round 2 win adds on top of banked Round 1 bonus (75,000)');
      t.equal(G.f.roundModeBonus, 0, 'cleared after endBall');

      // Case 2: tilted drain out of Valley pays 0 and clears roundModeBonus so Ball 2 cannot inherit it
      const T1 = inPlay(202);
      T1.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      T1.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startValley(T1);
      T1.ball.saveUntil = 0;
      T1.timers = T1.timers.filter((q) => !q.mb);
      api.tilt(T1);
      drainAll(T1);
      t.equal([T1.bonus.total, T1.f.roundModeBonus], [0, 0], 'tilted Wizard drain pays 0 and clears banked credit');

      // Case 3: mode paused by startValley (progress > 0) is resumed and held on drain -> counted once (+5,000), not double-counted
      const P = inPlay(203);
      P.f.modesPlayed = [1, 1, 1, 1, 0, 0];
      P.f.modesWon = [1, 1, 1, 1, 0, 0];
      api.startMode(P, MODE.tower);
      run(P, 2.4);
      P.mode.progress = 1;
      api.startValley(P);
      P.ball.saveUntil = 0;
      P.timers = P.timers.filter((q) => !q.mb);
      drainAll(P);
      t.equal(modePart(P), 4 * LADDER.bonusWon + LADDER.bonusPlayed, '4 won Round 1 modes + 1 paused-and-held mode counted once (65,000)');
      t.expect(P.f.held && P.f.held.i === MODE.tower, 'paused mode is still held for next ball');
    },
  },

  // ---------------------------------------------------------------------------------------------- W6-S3-02
  {
    name: 'W6-S3-02 mid-mode and multiball Mystery requires earned f.mysteryLit (Reserve St, 3-way+ combo, or S-P-A) and cannot be farmed',
    node: true,
    async run(t) {
      // 1. Mid-mode with mysteryLit === false: The Vapors pays 5,000 and kicks quickly without firing Mystery reels
      const G = inPlay(301);
      t.equal(G.f.mysteryLit, false, 'fresh game starts with mysteryLit false');
      api.startMode(G, MODE.coaster); run(G, 2.4); G.lampShow = null; G.cues.length = 0;
      t.equal([least(G, 'arrowVapors'), peak(G, 'arrowVapors')], [IDLE_ARROW, IDLE_ARROW], 'unlit Mystery leaves arrowVapors at IDLE_ARROW during mode');
      const s0 = G.player.score;
      sink(G, 'vapors');
      t.equal(G.player.score - s0, 5000, 'unlit Vapors during mode pays only 5,000 scoop score');
      t.expect(!G.cues.some((c) => c.k === 'sound' && c.name === 'reels'), 'unlit Vapors does not fire Mystery reels');
      run(G, 0.8);
      t.expect(!G.w.balls[0].held, 'unlit Vapors kicks briskly (~0.7 s)');
      holdAll(G);

      // 2. Reserve St earns mysteryLit -> arrowVapors breathes -> Vapors consumes it and fires Mystery once -> repeat entry does not farm
      hit(G, 'reserve', { t: 'roll' });
      t.equal(G.f.mysteryLit, true, 'Reserve St lights f.mysteryLit');
      t.expect(Math.abs(peak(G, 'arrowVapors') - MYSTERY_PULSE.hi) < 1e-6, 'earned Mystery breathes on arrowVapors');
      G.cues.length = 0;
      sink(G, 'vapors');
      t.equal(G.f.mysteryLit, false, 'collecting Mystery consumes f.mysteryLit');
      t.expect(G.cues.some((c) => c.k === 'sound' && c.name === 'reels'), 'earned Mystery fires reels');
      // Immediate second entry cannot farm Mystery
      G.cues.length = 0;
      sink(G, 'vapors');
      t.expect(!G.cues.some((c) => c.k === 'sound' && c.name === 'reels'), 'second immediate Vapors entry cannot farm Mystery');

      // 3. 3-way+ combo lights mysteryLit (2-way combo does not)
      const C = inPlay(302);
      hit(C, 'orbitTop', { t: 'roll' }); run(C, 0.4);
      hit(C, 'rampMade', { t: 'roll' });   // 2-way combo
      t.equal(C.f.mysteryLit, false, '2-way combo does not light mysteryLit');
      run(C, 0.4);
      hit(C, 'orbitTop', { t: 'roll' });   // 3-way combo
      t.equal(C.f.mysteryLit, true, '3-way combo lights mysteryLit');

      // 4. S-P-A completion lights mysteryLit; multiball respects the gate and breathes arrowVapors when lit
      const M = inPlay(303);
      api.startArlington(M); run(M, 0.2); holdAll(M); M.lampShow = null; M.cues.length = 0;
      t.equal(peak(M, 'arrowVapors'), IDLE_ARROW, 'unlit Mystery stays idle during Arlington Multiball');
      sink(M, 'vapors');
      t.expect(!M.cues.some((c) => c.k === 'sound' && c.name === 'reels'), 'unlit Vapors during multiball does not fire Mystery');
      M.f.spa = [1, 1, 0];
      hit(M, 'laneA', { t: 'roll' });
      t.equal(M.f.mysteryLit, true, 'S-P-A completion lights mysteryLit');
      t.expect(Math.abs(peak(M, 'arrowVapors') - MYSTERY_PULSE.hi) < 1e-6, 'lit Mystery breathes during Arlington Multiball');
      M.cues.length = 0;
      sink(M, 'vapors');
      t.equal(M.f.mysteryLit, false, 'multiball Vapors consumes mysteryLit');
      t.expect(M.cues.some((c) => c.k === 'sound' && c.name === 'reels'), 'multiball Vapors fires earned Mystery');
    },
  },
  {
    name: 'W6-S3-02 stackable f.ebsLit prevents 2-win Extra Ball loss, caps at EB_CAP - player.eb, and preserves ebLit compatibility',
    node: true,
    async run(t) {
      // 1. Fifth Season lights EB #1, then winning 2 modes stacks EB #2 instead of overwriting a boolean
      const G = inPlay(401);
      t.equal([G.f.ebsLit, G.f.ebLit], [0, false], 'starts with 0 extra balls lit');
      for (let i = 0; i < 8; i++) hit(G, 'spinner', { speed: 2800 });
      t.equal([G.f.ebsLit, G.f.ebLit], [1, true], 'Fifth Season lights EB #1');
      for (const m of [0, 1]) { api.startMode(G, m); api.endMode(G, true); }
      t.equal([G.f.ebsLit, G.f.ebLit], [2, true], '2nd mode win stacks EB #2 onto existing lit EB');

      // Collect both stacked Extra Balls at The Vapors in sequence
      G.cues.length = 0;
      sink(G, 'vapors');
      t.equal([G.player.extraBalls, G.player.eb, G.f.ebsLit, G.f.ebLit], [1, 1, 1, true], '1st Vapors shot collects EB #1 and leaves EB #2 lit');
      t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'EXTRA BALL' && c.sub === 'ANOTHER LIT'), 'DMD announces another EB still lit');
      sink(G, 'vapors');
      t.equal([G.player.extraBalls, G.player.eb, G.f.ebsLit, G.f.ebLit], [2, 2, 0, false], '2nd Vapors shot collects EB #2');

      // 2. Cap enforcement: player.eb + ebsLit never exceeds EB_CAP (2)
      const C = inPlay(402);
      C.player.eb = 1; C.f.ebsLit = 1;
      for (const m of [0, 1]) { api.startMode(C, m); api.endMode(C, true); }
      t.equal(C.f.ebsLit, 1, '2-win EB cannot exceed EB_CAP - player.eb');
      const picks = new Set();
      for (let i = 0; i < 200; i++) picks.add(mystery(C));
      t.expect(!picks.has('eb'), 'Mystery excludes eb when player.eb + ebsLit >= EB_CAP');
      const sc0 = C.player.score;
      mystery(C, 'eb');
      t.equal([C.f.ebsLit, C.player.score - sc0], [1, 25000], 'forced Mystery eb at cap falls back to 25,000 points (AC19)');

      // 3. Mystery 'eb' stacks onto an existing lit EB when under cap (eb === 0, ebsLit === 1 -> 2)
      const M = inPlay(403);
      M.f.ebsLit = 1;
      mystery(M, 'eb');
      t.equal(M.f.ebsLit, 2, 'Mystery eb stacks to 2 when eb === 0');

      // 4. Backward-compatible ebLit getter/setter
      const B = inPlay(404);
      B.f.ebLit = true;
      t.equal([B.f.ebsLit, B.f.ebLit], [1, true], 'ebLit = true sets ebsLit = 1');
      B.f.ebsLit = 2; B.f.ebLit = true;
      t.equal(B.f.ebsLit, 2, 'ebLit = true preserves higher stacked ebsLit');
      B.f.ebLit = false;
      t.equal([B.f.ebsLit, B.f.ebLit], [0, false], 'ebLit = false clears ebsLit to 0');
      t.equal(EB_CAP, 2, 'EB_CAP unchanged');
    },
  },
  {
    name: 'W6-S3-02 live page: Continue resume restores stacked ebsLit (clamped by EB_CAP - eb), handles legacy ebLit saves, and updated Help fits cleanly',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload(); await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 501 });
      await t.game('pause'); await t.game('step', 241);

      // Save Ball 2 with ebsLit: 2 and mysteryLit: true
      await t.game('setState', { features: { ebsLit: 2, mysteryLit: true }, player: { ball: 1, score: 25000, eb: 0 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const saved = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      t.equal([saved && saved.features.ebsLit, saved && saved.features.mysteryLit], [2, true], 'resume stores ebsLit 2 and mysteryLit true');

      // Continue restores ebsLit: 2 and mysteryLit: true
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue'); await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      let s = await t.state();
      t.equal([s.features.ebsLit, s.features.ebLit, s.features.mysteryLit], [2, true, true], 'Continue restores stacked ebsLit and mysteryLit');

      // Tampered/over-cap ebsLit in storage is clamped to EB_CAP - eb
      await t.page.evaluate((r) => { r.player.eb = 1; r.features.ebsLit = 5; localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)); }, saved);
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue'); await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      s = await t.state();
      t.equal(s.features.ebsLit, 1, 'tampered ebsLit clamped to EB_CAP - player.eb (1)');

      // Legacy resume with boolean ebLit: true and no ebsLit/mysteryLit restores cleanly
      await t.page.evaluate((r) => { r.player.eb = 0; delete r.features.ebsLit; delete r.features.mysteryLit; r.features.ebLit = true; localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)); }, saved);
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue'); await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      s = await t.state();
      t.equal([s.features.ebsLit, s.features.ebLit, s.features.mysteryLit], [1, true, false], 'legacy ebLit: true restores to ebsLit: 1 and mysteryLit: false');

      await t.game('scene', 'help'); await t.waitFrames(2);
      await t.checkLayout();
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
