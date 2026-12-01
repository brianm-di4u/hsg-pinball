// Pipeline wave 2, batch W2-B20: emergent systems (W1-S4-01 Hot Springs synergy web & reachable 143 F Boil;
// W1-S4-03 contextual onboarding ladder; W1-S4-04 Valley of the Vapors recombination & Rounds 1-4 mechanical remixes).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, mystery, MODES, HEAT, isBoiling, WIZARD, ROUND_REMIX, roundRemix, modeLeft, ROW_WEIGHT } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, COACH_SPOT, CALM } from '../src/js/sim/lamps.js';
import { textWidth, DW } from '../src/js/ui/dmd.js';
import { STEPS, CONTEXT_TIPS, TIP_MAX_WORDS, KINDS, tipText, contextTipText, createCoach } from '../src/js/ui/coach.js';
import { simulate } from '../tools/balance.mjs';

const T = compileTable(spec);
const L = buildLamps();
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b20', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

function inPlay(seed = 31, opts = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, ...opts });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function hit(G, name, kind = 'hit') {
  const b = G.w.balls[0];
  G.w.events.push({ t: kind, sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text);

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-S4-01
  {
    name: 'W1-S4-01 reachable 143 F Boil: bumpers (+3 F), S-P-A rollovers (+2 F, +10 F at 5x), 3-way+ combos (+5 F), and Mystery heat all feed addSpringHeat() and trigger Boil in bot play',
    node: true,
    async run(t) {
      t.expect(HEAT.bumper >= 2 && HEAT.bumper <= 3, 'bumper heat gain is +2..+3 F/hit: ' + HEAT.bumper);
      t.equal([HEAT.spa, HEAT.combo, HEAT.mystery, HEAT.boilSecs], [2, 5, 10, 30], 'heat table matches contract');

      // 1. Bumpers reach 143 F in 15 hits (was 43 hits)
      let G = inPlay(101);
      for (let i = 0; i < 15; i++) hit(G, 'bumper' + (1 + (i % 3)), 'bumper');
      t.equal([G.f.springTemp, isBoiling(G), G.f.boils], [143, true, 1], '15 bumper hits reach 143 F and trigger Boil');
      t.expect(dmds(G).includes('THE SPRINGS BOIL'), 'THE SPRINGS BOIL announced');

      // 2. S-P-A rollovers add +2 F each; completing S-P-A at 5x pays 25,000 + +10 F and triggers Boil
      G = inPlay(102);
      hit(G, 'laneS');
      t.equal(G.f.springTemp, 102, 'S-P-A rollover adds +2 F');
      G.player.bonusX = 5; G.f.springTemp = 132; G.f.spa = [1, 1, 0]; G.cues.length = 0;
      const s0 = G.player.score;
      hit(G, 'laneA');   // +2 F -> 134, then 5x overflow +10 F -> 143 F Boil + 25,000
      t.equal([G.f.springTemp, isBoiling(G), G.f.boils], [143, true, 1], '5x S-P-A completion adds +10 F and triggers Boil');
      t.equal(G.player.score - s0, 1000 + 25000, '5x S-P-A completion pays 25,000 overflow');

      // 3. 3-way+ combos add +5 F (2-way combo does not) and can trigger Boil
      G = inPlay(103);
      hit(G, 'orbitTop'); run(G, 0.4);
      hit(G, 'reserve');   // 2-way combo
      t.equal(G.f.springTemp, 100, '2-way combo adds 0 F');
      run(G, 0.4);
      hit(G, 'orbitTop');  // 3-way combo -> +5 F
      t.equal(G.f.springTemp, 105, '3-way combo adds +5 F');
      G.f.springTemp = 140; run(G, 0.4);
      hit(G, 'reserve');   // 4-way combo -> +5 F -> 143 F Boil
      t.equal([G.f.springTemp, isBoiling(G)], [143, true], '4-way combo triggers 143 F Boil');

      // 4. Mystery 'heat' routes through addSpringHeat() and triggers Boil at 143 F
      G = inPlay(104);
      G.f.springTemp = 135;
      mystery(G, 'heat');
      t.equal([G.f.springTemp, isBoiling(G), G.f.boils], [143, true, 1], 'Mystery heat triggers Boil');

      // 5. Real bot play triggers Boil reliably across 30 Standard games (was 1/30)
      const std = simulate({ games: 30, skill: 0.8, seed: 1, rotate: true });
      const boils = std.cues['THE SPRINGS BOIL'] || 0;
      t.log('Standard 30-game boils:', boils, 'score median:', Math.round(std.scoreMedian));
      t.expect(boils >= 10, 'Boil triggers reliably in 30 Standard bot games: ' + boils);
    },
  },
  {
    name: 'W1-S4-01 active 143 F Boil doubles Bathhouse Row, combos, modes, and multiball jackpots, excludes end-of-ball bonus, and caps Wizard mode at 8x',
    node: true,
    async run(t) {
      const measure = (boiling, fn) => {
        const G = inPlay(201);
        if (boiling) { G.f.springTemp = 143; G.f.boilUntil = G.t + 30; }
        return fn(G);
      };

      // Bathhouse Row unhit (3k -> 6k) & repeat (500 -> 1k)
      const bh0 = measure(false, (G) => { const s = G.player.score; hit(G, 'bhSuperior', 'target'); const a = G.player.score - s; hit(G, 'bhSuperior', 'target'); return [a, G.player.score - s - a]; });
      const bh1 = measure(true, (G) => { const s = G.player.score; hit(G, 'bhSuperior', 'target'); const a = G.player.score - s; hit(G, 'bhSuperior', 'target'); return [a, G.player.score - s - a]; });
      t.equal([bh0, bh1], [[3000, 500], [6000, 1000]], 'Boil doubles Bathhouse Row unhit and repeat points');

      // Combos (cross-table orbit->reserve adds +10k with W1-S2-05: 30k -> 60k)
      const cb = (boil) => measure(boil, (G) => { hit(G, 'orbitTop'); run(G, 0.3); const s = G.player.score; hit(G, 'reserve'); return G.player.score - s - 5000; });
      t.equal([cb(false), cb(true)], [30000, 60000], 'Boil doubles combo points');

      // Modes (Soak bath: 15k -> 30k; Tower ramp step 1: 40k -> 80k)
      const soakStep = (boil) => measure(boil, (G) => { api.startMode(G, MODE.soak); run(G, 2.4); const s = G.player.score; hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]], 'target'); return G.player.score - s; });
      t.equal([soakStep(false), soakStep(true)], [3000 + 15000, 6000 + 30000], 'Boil doubles Bathhouse Soak step + target');

      // Arlington Multiball jackpot (Tower Level 2 -> 125k base -> 250k boiling)
      const arlJp = (boil) => measure(boil, (G) => { G.f.towerLevel = 2; api.startArlington(G); run(G, 0.2); holdAll(G); const s = G.player.score; hit(G, 'rampMade'); return G.player.score - s - (10000 + 5000 * 2); });
      t.equal([arlJp(false), arlJp(true)], [125000, 250000], 'Boil doubles Tower-scaled Arlington ramp jackpot');

      // Grand Soak bathhouse jackpot & Super Jackpot
      const soakJp = (boil) => measure(boil, (G) => {
        api.startGrandSoak(G); run(G, 2); holdAll(G);
        const s1 = G.player.score; hit(G, 'bhSuperior', 'target'); const jp = G.player.score - s1;
        G.mb.superLit = true; const s2 = G.player.score; sink(G, 'vapors'); const sup = G.player.score - s2 - 5000;
        return [jp, sup];
      });
      t.equal([soakJp(false), soakJp(true)], [[40000, 250000], [80000, 500000]], 'Boil doubles Grand Soak jackpot and Super Jackpot');

      // End-of-ball bonus is EXCLUDED from Boil
      const bonusOf = (boil) => measure(boil, (G) => {
        G.f.row = [1, 1, 1, 0, 0, 0, 0, 0]; G.f.towerLevel = 2; G.player.bonusX = 2;
        G.w.events.push({ t: 'drain', ball: G.w.balls[0].id, x: 240 }); tick(G);
        return G.bonus.total;
      });
      t.equal(bonusOf(true), bonusOf(false), 'end-of-ball bonus is excluded from 2x Boil: ' + bonusOf(true));

      // Wizard mode: Boil doubles 1x -> 2x and 4x -> 8x, but stays CAPPED at 8x (400,000/shot)
      const wizShot = (boil, age) => measure(boil, (G) => {
        api.startValley(G); G.mb.t0 = G.t - age; tick(G);
        const t0 = G.mb.total; hit(G, 'orbitTop');
        return G.mb.total - t0;
      });
      t.equal([wizShot(false, 1), wizShot(true, 1)], [WIZARD.shot, WIZARD.shot * 2], 'Boil doubles 1x Wizard shot to 2x');
      t.equal([wizShot(false, 25), wizShot(true, 25)], [WIZARD.shot * 4, WIZARD.shot * 8], 'Boil doubles 4x Wizard shot to 8x');
      t.equal([wizShot(false, 40), wizShot(true, 40)], [WIZARD.shot * 8, WIZARD.shot * 8], 'Wizard mode caps Boil at 8x (never 16x)');
    },
  },
  {
    name: 'W1-S4-01 mode+multiball stacking adds +50% to mode-step value, and duplicate Bathhouse Row while grandSoakLit upgrades Grand Soak jackpots 1.5x (preserved across Restart Multiball)',
    node: true,
    async run(t) {
      // 1. Mode + multiball stacking (+50% mode-step value): Bathhouse Soak under Grand Soak & Tower Climb under Arlington
      const G1 = inPlay(301);
      api.startMode(G1, MODE.soak); run(G1, 2.4);
      api.startGrandSoak(G1); run(G1, 2); holdAll(G1);
      const s0 = G1.player.score;
      hit(G1, 'bh' + BATHHOUSES[G1.mode.lit[0]], 'target');
      // 2-ball Grand Soak jackpot (40,000) + stacked Bathhouse Soak step (15,000 * 1.5 = 22,500)
      t.equal(G1.player.score - s0, 40000 + 22500, 'stacked Bathhouse Soak step pays +50% (22,500) on top of Grand Soak jackpot (40,000)');

      const G2 = inPlay(302);
      api.startMode(G2, MODE.tower); run(G2, 2.4);
      api.startArlington(G2); run(G2, 0.2); holdAll(G2);
      G2.mb.jackpotLit = false;
      const st0 = G2.player.score;
      hit(G2, 'rampMade');
      // Ramp base (10,000) + stacked Tower Climb step 1 (40,000 * 1.5 = 60,000)
      t.equal(G2.player.score - st0, 10000 + 60000, 'stacked Tower Climb step 1 pays +50% (60,000)');

      // Stacking + Boil compose cleanly (1.5x * 2x = 3x on mode step)
      const G3 = inPlay(303);
      G3.f.springTemp = 143; G3.f.boilUntil = G3.t + 30;
      api.startMode(G3, MODE.tower); run(G3, 2.4);
      api.startArlington(G3); run(G3, 0.2); holdAll(G3);
      G3.mb.jackpotLit = false;
      const sb0 = G3.player.score;
      hit(G3, 'rampMade');
      t.equal(G3.player.score - sb0, 10000 + 120000, 'stacked + boiling Tower Climb step 1 pays 40,000 * 1.5 * 2 = 120,000');

      // 2. Duplicate Bathhouse Row while grandSoakLit is true upgrades Grand Soak to 1.5x
      const R = inPlay(304);
      for (const b of BATHHOUSES) hit(R, 'bh' + b, 'target');
      t.equal([R.f.grandSoakLit, R.f.grandSoakMult], [true, 1], 'first Row lights Grand Soak at 1x');
      R.cues.length = 0;
      for (const b of BATHHOUSES) hit(R, 'bh' + b, 'target');
      t.equal([R.f.grandSoakLit, R.f.grandSoakMult], [true, 1.5], 'duplicate Row while grandSoakLit upgrades grandSoakMult to 1.5');
      t.expect(dmds(R).includes('ROW SUPERCHARGED'), 'ROW SUPERCHARGED announced on duplicate Row');
      sink(R, 'vapors'); run(R, 2); holdAll(R);
      t.equal([R.mb && R.mb.kind, R.mb && R.mb.mult, R.f.grandSoakMult], ['soak', 1.5, 1], 'Grand Soak starts with 1.5x and resets stored upgrade');
      const sj0 = R.player.score;
      hit(R, 'bhSuperior', 'target');
      t.equal(R.player.score - sj0, 20000 * 2 * 1.5, 'upgraded Grand Soak bathhouse jackpot pays 1.5x (60,000 with 2 balls)');
      R.mb.superLit = true;
      const sup0 = R.player.score;
      sink(R, 'vapors');
      t.equal(R.player.score - sup0, 5000 + 250000 * 1.5, 'upgraded Grand Soak Super Jackpot pays 1.5x (375,000)');

      // Restarting an upgraded Grand Soak preserves the 1.5x multiplier
      const extra = R.w.balls[R.w.balls.length - 1];
      R.ball.saveUntil = 0;
      R.w.events.push({ t: 'drain', ball: extra.id, x: 240 }); tick(R);
      t.equal(R.ball.mbRestart && R.ball.mbRestart.mult, 1.5, 'mbRestart carries 1.5x upgrade');
      sink(R, 'lock'); run(R, 2); holdAll(R);
      t.equal(R.mb && R.mb.mult, 1.5, 'restarted Grand Soak preserves 1.5x multiplier');
    },
  },
  {
    name: 'W1-S4-01 in the game: 2X BOIL shows in HUD while boiling, grandSoakMult persists across Continue (legacy saves default cleanly), and Help fits cleanly',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload(); await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 401 });
      await t.game('pause'); await t.game('step', 241);

      const ml = () => t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(!/2X BOIL/.test(await ml()), 'no 2X BOIL when cool: ' + await ml());
      await t.game('setState', { features: { springTemp: 143, boilUntil: 999 } });
      await t.game('step', 2);
      t.expect(/2X BOIL/.test(await ml()), 'HUD shows 2X BOIL while springs boil: ' + await ml());
      await t.waitFrames(2);
      await shot(t, 'w1-s4-01-boil-hud');
      await t.checkLayout();

      // grandSoakMult persists across Continue and legacy saves without it default to 1
      await t.game('setState', { features: { grandSoakLit: true, grandSoakMult: 1.5, boilUntil: 0 }, player: { ball: 1, score: 25000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const saved = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      t.equal(saved && saved.features.grandSoakMult, 1.5, 'resume stores grandSoakMult 1.5');
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue'); await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      t.equal((await t.state()).features.grandSoakMult, 1.5, 'Continue restores grandSoakMult 1.5');

      await t.page.evaluate((r) => { delete r.features.grandSoakMult; localStorage.setItem('hsg-pinball:resume', JSON.stringify(r)); }, saved);
      await t.reload(); await t.waitIdle(30000);
      await t.page.click('#b-continue'); await t.waitFrames(6); await t.game('pause'); await t.game('step', 4);
      t.equal((await t.state()).features.grandSoakMult, 1, 'legacy resume without grandSoakMult defaults to 1');

      await t.game('scene', 'help'); await t.waitFrames(2);
      await t.checkLayout();
      await t.page.evaluate(() => localStorage.clear());
    },
  },

  // ---------------------------------------------------------------------------------------------- W1-S4-03
  {
    name: 'W1-S4-03 contextual onboarding ladder teaches all 7 core verbs (<=12 words each across key/touch/pad), survives early Ball-1 drain onto Ball 2, spotlights arrowLock, and respects Skip',
    node: true,
    async run(t) {
      const words = (s) => s.trim().split(/\s+/).length;
      // Plunge tip now teaches the gold skill-shot mark across all 3 inputs
      for (const k of KINDS) {
        const p = tipText(0, k);
        t.expect(/gold mark/i.test(p) && words(p) <= TIP_MAX_WORDS && words(p) >= 4 && /[.]$/.test(p), `plunge/${k}: "${p}"`);
      }
      // All 5 contextual tips (lane, row, mode, nudge, lock) fit 4..12 words ending in '.' across all 3 inputs
      const ctxIds = Object.keys(CONTEXT_TIPS);
      t.equal(ctxIds.sort(), ['lane', 'lock', 'mode', 'nudge', 'row'], 'five contextual verbs wired');
      for (const id of ctxIds) for (const k of KINDS) {
        const x = contextTipText(id, k);
        t.expect(words(x) <= TIP_MAX_WORDS && words(x) >= 4 && /[.]$/.test(x), `context ${id}/${k}: "${x}" (${words(x)} words)`);
      }
      t.expect(/S·P·A/.test(contextTipText('lane', 'key')), 'lane tip teaches S-P-A lane-change');
      t.expect(/nudge/i.test(contextTipText('nudge', 'key')) && /two fingers/i.test(contextTipText('nudge', 'touch')) && /stick|Y/i.test(contextTipText('nudge', 'pad')), 'nudge tip adapts to key/touch/pad');
      t.expect(/Arlington/i.test(contextTipText('lock', 'key')), 'lock tip names center Arlington shot');

      // Early Ball-1 drain during flip -> opening sequence ends on Ball 2, but contextual ladder stays armed and fires every verb when triggered
      const mkHost = () => { const log = []; return { log, show: (text, id) => log.push(['show', id, text]), hide: () => log.push(['hide']), say: (text) => log.push(['say', text]), done: (s) => log.push(['done', s]) }; };
      let h = mkHost(), c = createCoach(h);
      c.start(0, 1);
      c.poll({ t: 1, lane: false, balls: 1, ball: 1 });
      t.equal(c.stepId, 'flip', 'Ball 1 launched -> flip');
      // Ball 1 drains early before bathhouse/Vapors -> Ball 2 serve
      c.poll({ t: 3, lane: true, balls: 1, ball: 2 });
      t.equal([c.active, c.armed], [false, true], 'Ball-2 serve hands off opening step while keeping contextual ladder armed');

      // On Ball 2: top rollover -> lane tip, survives kickback in lane, clears on flip
      c.poll({ t: 4, lane: false, balls: 1, ball: 2 });
      t.equal(c.trigger('lane', 4), true, 'top rollover triggers lane tip');
      t.equal([c.active, c.stepId], [true, 'lane'], 'lane tip active');
      c.poll({ t: 4.5, lane: true, balls: 1, ball: 2 });
      c.poll({ t: 10.5, lane: true, balls: 1, ball: 2 });
      c.poll({ t: 10.6, lane: false, balls: 1, ball: 2 });
      t.equal([c.active, c.stepId], [true, 'lane'], 'contextual tip survives ball save/kickback and pauses dwell in shooter lane');
      c.note('flip'); c.poll({ t: 11.4, lane: false, balls: 1, ball: 2 });
      t.equal(c.active, false, 'lane tip clears after flip');
      t.equal(c.trigger('lane', 12), false, 'lane tip never repeats once shown');

      // First bathhouse, Vapors mode, outlane nudge, and Arlington lock lit all fire contextually
      for (const [id, clearEv, tAt] of [['row', 'bathhouse', 13], ['mode', 'modeHit', 16], ['nudge', 'nudge', 19], ['lock', 'lock', 22]]) {
        t.equal(c.trigger(id, tAt), true, id + ' triggers contextually on Ball 2');
        t.equal([c.active, c.stepId], [true, id], id + ' active');
        c.note(clearEv); c.poll({ t: tAt + 0.9, lane: false, balls: 1, ball: 2 });
        t.equal(c.active, false, id + ' clears after ' + clearEv);
      }

      // Skip disables both opening AND contextual tips permanently
      h = mkHost(); c = createCoach(h);
      c.start(0, 1); c.skip();
      t.equal([c.active, c.armed, c.trigger('lock', 2)], [false, false, false], 'Skip permanently disables contextual triggers');

      // lampStates spotlights arrowLock during 'lock' contextual tip in open play (steady under reduced motion)
      const G = inPlay(410);
      G.lampShow = null; G.f.locksLit = 1;
      const times = Array.from({ length: 60 }, (_, i) => i / 60);
      const peak = (n, red = false) => Math.max(...times.map((tt) => lampStates(G, L, tt, red, 'lock')[n]));
      t.equal([peak('arrowLock'), peak('arrowLock', true), peak('arrowRamp'), peak('arrowOrbit')], [1, 1, COACH_SPOT.dimArrow, COACH_SPOT.dimArrow], 'lock tip spotlights arrowLock and dims unrelated arrows');
    },
  },
  {
    name: 'W1-S4-03 live page: contextual ladder survives early Ball-1 drain and fires lane, row, nudge, and lock tips on Ball 2',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => ['settings', 'stats', 'resume', 'scores', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload(); await t.waitIdle(30000);
      // a game starts with lock 1 lit (OQ-WF7-W2-01): this ladder lights it with a ramp on Ball 2 (pipeline-w2-b23 has the lit start). In one call, so no frame sees the lit start
      await t.page.evaluate(() => { const g = window.__game; g.newGame({ balls: 3, seed: 7 }); g.setState({ features: { lockLit: false } }); });
      await t.game('pause'); await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'plunge', null, { timeout: 6000 });
      let c = await t.game('coach');
      t.expect(/gold mark/i.test(c.text), 'plunge tip mentions gold skill-shot mark: ' + c.text);

      // Launch Ball 1 and drain immediately (no save) -> Ball 2 serves before goal/vapors ever ran
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'flip', null, { timeout: 6000 });
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 40, 0, -1600);
      await t.game('step', 400);
      await t.waitFrames(4);
      let s = await t.state();
      t.equal(s.player.ball, 2, 'Ball 2 served after early Ball-1 drain');
      c = await t.game('coach');
      t.equal([c.active, c.armed], [false, true], 'opening step closed cleanly on Ball 2 while contextual ladder stays armed');

      // Launch Ball 2 -> trigger S-P-A rollover -> lane tip fires immediately
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'laneP');
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'lane', null, { timeout: 6000 });
      c = await t.game('coach');
      t.expect(/S·P·A/.test(c.text) && c.shown, 'top rollover fires lane-change tip on Ball 2: ' + c.text);
      await shot(t, 'w1-s4-03-coach-lane');

      // Wait out lane tip -> hit outlane -> nudge tip fires
      await t.game('step', 600);
      await t.waitFrames(2);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'switch', 'outL');
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'nudge', null, { timeout: 6000 });
      c = await t.game('coach');
      t.expect(/nudge/i.test(c.text) && c.shown, 'outlane/kickback fires nudge tip: ' + c.text);
      await shot(t, 'w1-s4-03-coach-nudge');

      // Kickback puts the ball back in the shooter lane; let it clear the lane, then let nudge tip finish -> light Arlington lock -> lock tip fires
      await t.game('step', 160);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.waitFrames(2);
      await t.game('step', 620);
      await t.waitFrames(2);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'lock', null, { timeout: 6000 });
      c = await t.game('coach');
      t.expect(/Arlington/i.test(c.text) && c.shown, 'first lock lit fires Arlington center-shot tip: ' + c.text);
      await shot(t, 'w1-s4-03-coach-lock');
      await t.checkLayout();
    },
  },

  // ---------------------------------------------------------------------------------------------- W1-S4-04
  {
    name: 'W1-S4-04 Valley of the Vapors recombines Bathhouse Row, Lock, and Boil: Row targets feed valleyShot, Boil doubles Valley shot (capped at 8x), and completing a Row lights immediate 2x Super Collect',
    node: true,
    async run(t) {
      // 1. Bathhouse Row targets feed valleyShot and pre-set Row setup (6/8 lit) lets 2 bathhouses trigger immediate Row Super Collect even under 6 shots
      const G = inPlay(501);
      G.f.row = [1, 1, 1, 1, 1, 1, 0, 0];
      api.startValley(G); run(G, 0.2); holdAll(G);
      G.lampShow = null; G.cues.length = 0;

      // Lamps light unhit Bathhouse Row inserts during active Valley (steady under reduced motion)
      const sRed = lampStates(G, L, 0.1, true);
      t.equal([sRed.bhBuckstaff, sRed.bhLamar, sRed.bhSuperior], [CALM.next, CALM.next, 1], 'Valley lights unhit Row targets clearly under reduced motion');

      // Hit Buckstaff -> feeds valleyShot (1 shot, 50k)
      const sc0 = G.player.score;
      hit(G, 'bhBuckstaff', 'target');
      t.equal([G.mb.shots, G.mb.total, G.player.score - sc0, G.mb.superCollect], [1, WIZARD.shot, WIZARD.shot, false], 'Bathhouse Row target feeds valleyShot');

      // Turn on 143 F Boil -> Lamar doubles to 100k AND completes the Row -> lights immediate 2x Super Collect!
      G.f.springTemp = 143; G.f.boilUntil = G.t + 30;
      G.cues.length = 0;
      const sc1 = G.player.score;
      hit(G, 'bhLamar', 'target');
      t.equal(G.player.score - sc1, WIZARD.shot * 2, 'boiling Valley bathhouse shot pays 2x (100,000)');
      t.equal([G.mb.superCollect, G.mb.shots >= 6, G.mb.total], [true, true, WIZARD.shot * 3], 'completing Row lights immediate Super Collect with 150,000 pot');
      t.expect(dmds(G).includes('ROW SUPER COLLECT'), 'ROW SUPER COLLECT announced on DMD');

      // Super Collect elevates arrowVapors & wizard star immediately
      G.lampShow = null;
      const sSup = lampStates(G, L, 0.1, true);
      t.equal([sSup.arrowVapors, sSup.wizard, sSup.arrowRamp], [1, 1, CALM.next], 'Super Collect elevates arrowVapors & wizard star above other arrows');

      // Collect at The Vapors -> pays 2x pot (300,000) + 5,000 scoop entry
      const pot = G.mb.total, sc2 = G.player.score;
      G.cues.length = 0;
      sink(G, 'vapors');
      t.equal(G.player.score - sc2, 5000 + pot * 2, 'VALLEY SUPER COLLECT pays 2x pot (300,000)');
      t.expect(dmds(G).includes('VALLEY SUPER COLLECT'), 'VALLEY SUPER COLLECT announced');
      t.equal([G.mb.superCollect, G.mb.total, G.mb.shots], [false, 0, 0], 'Super Collect resets pot, shots, and flag cleanly');

      // Lock hole still feeds valleyShot and doubles while boiling
      const sc3 = G.player.score;
      sink(G, 'lock');
      t.equal([G.mb.shots, G.mb.total, G.player.score - sc3], [1, WIZARD.shot * 2, WIZARD.shot * 2], 'Lock hole feeds boiling valleyShot');
    },
  },
  {
    name: 'W1-S4-04 Rounds 1-4 apply distinct mechanical remixes (moving Raid targets, Boil-slowed timers/extension, reversing Soak, double-surge Derby, Hot Tower, 2x Boil Coaster drops, Tub Boil bonus) while Round 0 stays untouched',
    node: true,
    async run(t) {
      // Every round remix label fits 128 px DMD without scrolling
      for (const r of [1, 2, 3, 4]) {
        t.expect(ROUND_REMIX[r] && textWidth(ROUND_REMIX[r].label) <= DW - 2, `Round ${r + 1} label fits DMD: "${ROUND_REMIX[r].label}" (${textWidth(ROUND_REMIX[r].label)} px)`);
      }

      // 0. Round 0 stays untouched (no Raid shift, no Boil clock slow)
      let G = inPlay(600);
      t.equal(roundRemix(G), null, 'Round 0 has no remix');
      api.startMode(G, MODE.raid); run(G, 2.4);
      const r0Lit = [...G.mode.lit];
      run(G, 8);
      t.equal(G.mode.lit, r0Lit, 'Round 0 Raid targets stay stationary');

      // 1. Round 1 (player Round 2): Raid Phase 1 targets shift deterministically south every 7 s; Boil slows mode clock and mode hits extend Boil
      G = inPlay(601); G.f.round = 1;
      api.startMode(G, MODE.raid); run(G, 2.4);
      const r1Lit = [...G.mode.lit];
      run(G, 7.2);
      // W6-B04 (ruling 39): the interim Raid/Soak rule (W6-S3-02, OQ-WF6-R3-02) shifts each target to the next house south a flipper can aim at
      // (ROW_WEIGHT > 0), past Superior and Ozark; it was (idx + 1) % 8. Still an exact, deterministic shift that keeps the count
      const south = (idx) => { for (let k = 1; k <= 8; k++) if (ROW_WEIGHT[(idx + k) % 8] > 0) return (idx + k) % 8; return (idx + 1) % 8; };
      t.equal(G.mode.lit, r1Lit.map(south), 'Round 1 Raid targets shift 1 house south after 7 s preserving count');
      // Boil slows mode clock (~half speed) and hitting a mode target extends Boil by +2 s
      G.f.springTemp = 143; G.f.boilUntil = G.t + 10;
      const left0 = modeLeft(G);
      run(G, 4);
      const elapsed = left0 - modeLeft(G);
      t.expect(elapsed > 1.8 && elapsed < 2.3, 'Round 1+ boiling slows mode timer to half speed (~2 s lost in 4 s): ' + elapsed.toFixed(2));
      const boilBefore = G.f.boilUntil;
      hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]], 'target');
      t.expect(G.f.boilUntil > boilBefore + 1.9, 'Round 1+ mode hit while boiling extends Boil by +2 s');

      // 2. Round 2 (player Round 3): Bathhouse Soak reverses direction on each hit; Derby Day adds 2nd surge and Boil-boosted +24% shots
      G = inPlay(602); G.f.round = 2;
      api.startMode(G, MODE.soak); run(G, 2.4);
      t.equal(G.mode.data.dir, 1, 'Soak starts sweeping south (+1)');
      hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]], 'target');
      t.equal(G.mode.data.dir, -1, 'Round 2+ Soak reverses sweep direction (-1) on bath hit');
      hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]], 'target');
      t.equal(G.mode.data.dir, 1, 'next bath flips direction back (+1)');

      G = inPlay(603); G.f.round = 2;
      api.startMode(G, MODE.derby); run(G, 2.4);
      t.expect(Array.isArray(G.mode.data.surge2) && G.mode.data.surge2.length === 3, 'Round 2+ Derby arms second rival surges');
      G.f.springTemp = 143; G.f.boilUntil = G.t + 20;
      hit(G, 'rampMade');
      t.equal(G.mode.progress, 24, 'Round 2+ boiling Derby shot advances +24% (vs +18% base)');

      // 3. Round 3 (player Round 4): Tower Climb ramps heat springs +6 F; Coaster Hill boiling ramp drops count for 2 laps
      G = inPlay(604); G.f.round = 3;
      api.startMode(G, MODE.tower); run(G, 2.4);
      const t0 = G.f.springTemp;
      hit(G, 'rampMade');
      t.equal(G.f.springTemp - t0, 6, 'Round 3+ Hot Tower ramp heats springs +6 F');

      G = inPlay(605); G.f.round = 3;
      G.f.springTemp = 143; G.f.boilUntil = G.t + 20;
      api.startMode(G, MODE.coaster); run(G, 2.4);
      hit(G, 'rampMade');
      t.equal(G.mode.progress, 2, 'Round 3+ boiling Coaster ramp drop counts as 2 laps');

      // 4. Round 4 (player Round 5): Tub Race boiling leg pays +50% extra bonus & Raid shifts every 4.5 s
      G = inPlay(606); G.f.round = 4;
      G.f.springTemp = 143; G.f.boilUntil = G.t + 20;
      api.startMode(G, MODE.tub); run(G, 2.4);
      const ts0 = G.player.score;
      hit(G, 'orbitTop');
      // Base 30k * Round 4 (2x) * Boil (2x) * Tub Round-4 Boil bonus (1.5x) = 180,000 + 7,500 orbit
      t.equal(G.player.score - ts0, 7500 + 180000, 'Round 4 boiling Tub Race leg pays +50% extra remix bonus');
      api.endMode(G, false);
      api.startMode(G, MODE.raid); run(G, 2.4);
      const r4Lit = [...G.mode.lit];
      run(G, 4.7);
      t.equal(G.mode.lit, r4Lit.map(south), 'Round 4 Raid shifts every 4.5 s');

      // Round-up callout announces the remix label
      G = inPlay(607);
      api.startValley(G); G.cues.length = 0; api.endMultiball(G); run(G, 2);
      const r2 = G.cues.find((c) => c.k === 'dmd' && c.text === 'ROUND 2');
      t.equal(r2 && r2.sub, ROUND_REMIX[1].label, 'ROUND 2 callout names remix: ' + (r2 && r2.sub));
    },
  },
  {
    name: 'W1-S4-04 in the game: Valley Row Super Collect shows SUPER! on DMD/HUD and pays 2x pot at The Vapors',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 701 });
      await t.game('pause'); await t.game('step', 241);
      await t.game('setState', { features: { row: [1, 1, 1, 1, 1, 1, 1, 0], springTemp: 143, boilUntil: 999 } });
      await t.game('act', 'multiball', 'valley');
      await t.game('step', 2);
      await t.game('act', 'switch', 'bhLamar', 'target');
      await t.game('step', 2);
      await t.game('act', 'dmdClear');
      await t.game('step', 1);
      const s = await t.state();
      t.equal([s.mb && s.mb.superCollect, s.mb && s.mb.total], [true, WIZARD.shot * 2], 'boiling final Row hit lights Super Collect with 100,000 pot');
      t.expect(/SUPER!/.test(s.dmd.line), 'DMD status shows SUPER!: ' + s.dmd.line);
      const side = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(/Super Vapors!/.test(side), 'HUD side/pill shows Super Vapors!: ' + side);
      await t.waitFrames(2);
      await shot(t, 'w1-s4-04-valley-super');
      await t.checkLayout();
      const sBefore = s.player.score;
      await t.game('act', 'switch', 'vapors', 'hole');
      await t.game('step', 2);
      const sAfter = await t.state();
      t.equal(sAfter.player.score - sBefore, 5000 + WIZARD.shot * 4, 'Vapors collects 2x pot (200,000 + 5,000 scoop)');
    },
  },
];
