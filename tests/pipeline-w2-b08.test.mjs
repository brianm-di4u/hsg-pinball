// Pipeline wave 2, batch W2-B08: core loop rules (W1-S2-02 a mode and a multiball at once; W1-S2-03 the shots' geometry).
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, modeLeft, WIZARD } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, MYSTERY_PULSE, CALM } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const L = buildLamps();
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

// a game in play with its one ball held still mid-table, so nothing drains while the rules are driven by hand
function inPlay(seed = 11) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const hold = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function hit(G, name) {
  const b = G.w.balls[0];
  G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text);
// a mode, past its opening, with a multiball started under it
function stacked(mode, mb, seed) {
  const G = inPlay(seed);
  api.startMode(G, MODE[mode]); run(G, 2.4);
  api[mb](G); run(G, 0.2); hold(G);
  G.cues.length = 0; G.lampShow = null;
  return G;
}
const TIMES = Array.from({ length: 480 }, (_, i) => i / 120);
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-S2-02
  {
    name: 'W1-S2-02 under Grand Soak a bathhouse is a jackpot and still counts for Bathhouse Soak and the Raid\'s lit targets',
    node: true,
    async run(t) {
      let G = stacked('soak', 'startGrandSoak', 21);
      t.equal([G.mode && G.mode.id, G.mb && G.mb.kind], ['soak', 'soak'], 'Bathhouse Soak with Grand Soak under it');
      let i = G.mode.lit[0], j0 = G.f.jackpots;
      hit(G, 'bh' + BATHHOUSES[i]);
      t.equal([G.mode.progress, G.f.jackpots - j0, G.mb.hit[i]], [1, 1, 1], 'the house is a jackpot and the mode\'s bath 1');
      t.expect(dmds(G).includes('BATH 1 OF ' + G.mode.need), 'the display says the bath: ' + dmds(G));
      G = stacked('raid', 'startGrandSoak', 22);
      const lit = [...G.mode.lit];
      for (const k of lit) hit(G, 'bh' + BATHHOUSES[k]);
      t.equal([G.mode.phase, G.mode.progress], [2, lit.length], 'the Raid\'s lit targets are found under Grand Soak and the hurry-up starts');
    },
  },
  {
    name: 'W1-S2-02 one shot to the Vapors collects both the Grand Soak super jackpot and the Raid\'s hurry-up',
    node: true,
    async run(t) {
      const G = stacked('raid', 'startGrandSoak', 23);
      for (const k of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[k]);
      G.mb.superLit = true; G.cues.length = 0;
      const s0 = G.player.score, wins = G.f.modeWins[MODE.raid];
      sink(G, 'vapors');
      const said = dmds(G);
      t.expect(said.includes('SUPER JACKPOT') && said.includes('RAID COMPLETE'), 'both are paid: ' + said);
      t.equal([G.mode, G.mb.superLit, G.f.modeWins[MODE.raid] - wins], [null, false, 1], 'the Raid is won and the super jackpot is spent');
      t.expect(G.player.score - s0 >= 250000 + 50000, 'and scored: ' + (G.player.score - s0));
    },
  },
  {
    name: 'W1-S2-02 the Valley of the Vapors pauses a running mode instead of forfeiting it; its clock stands still and it runs on afterwards',
    node: true,
    async run(t) {
      const G = inPlay(24);
      api.startMode(G, MODE.tower); run(G, 2.4 + 10); hold(G);
      const left = modeLeft(G), played = [...G.f.modesPlayed];
      t.expect(left > 25 && left < 35, 'Tower Climb running, ' + left.toFixed(1) + ' s left');
      api.startValley(G); hold(G); G.timers = G.timers.filter((q) => !q.mb);   // its two new balls are not launched: the test holds the one it has
      t.equal([G.mode && G.mode.id, G.mode && G.mode.paused != null, G.f.modesPlayed], ['tower', true, played], 'the mode is paused, not ended or counted');
      run(G, 20); hold(G);
      t.expect(Math.abs(modeLeft(G) - left) < 1e-9, 'its clock stood still for 20 s: ' + modeLeft(G).toFixed(2));
      const before = G.mode.progress;
      hit(G, 'rampMade');
      t.equal(G.mode.progress, before, 'a ramp in the Valley is the wizard\'s, not the paused mode\'s');
      api.endMultiball(G); tick(G);
      t.equal([G.mode && G.mode.id, G.mode && G.mode.paused], ['tower', undefined], 'after the Valley the mode runs on');
      t.expect(Math.abs(modeLeft(G) - left) < 0.05, 'with the time it had: ' + modeLeft(G).toFixed(2));
      hit(G, 'rampMade');
      t.equal(G.mode.progress, before + 1, 'and counts its shots again');
      run(G, left + 1);
      t.expect(!G.mode && G.f.modesPlayed[MODE.tower] === 1, 'it ends on its own clock');
      t.equal(WIZARD.secs, 62, 'the wizard is as long as before');
    },
  },
  {
    name: 'W1-S2-02 the inserts of a mode and a multiball at once: each one\'s shots are lit, nothing is overwritten, and in a mode the Vapors\' Mystery breathes',
    node: true,
    async run(t) {
      // Tower Climb wants the ramp; Arlington with its jackpot to light wants the orbit and Reserve Street
      let G = stacked('tower', 'startArlington', 31); G.mb.jackpotLit = false;
      t.equal([peak(G, 'arrowRamp'), peak(G, 'arrowOrbit'), peak(G, 'arrowReserve')], [1, 1, 1], 'the ramp for the mode, orbit and Reserve for the jackpot');
      t.expect(least(G, 'arrowRamp') <= 0.35 + 1e-9, 'the ramp still blinks: it is a shot to make now (' + least(G, 'arrowRamp') + ')');
      // Bathhouse Soak under Grand Soak: a house the mode wants stays lit even once its jackpot is taken
      G = stacked('soak', 'startGrandSoak', 32);
      const i = G.mode.lit[0]; G.mb.hit[i] = 1;
      t.equal(peak(G, 'bh' + BATHHOUSES[i]), 1, 'the mode\'s house is lit at full');
      const other = BATHHOUSES.findIndex((_, k) => k !== i); G.mb.hit[other] = 1;
      t.equal(peak(G, 'bh' + BATHHOUSES[other]), 0.25, 'a house only the multiball has taken steps back as before');
      // a mode alone: the Vapors gives a Mystery award, and its arrow breathes slowly under the mode's shots
      G = inPlay(33); api.startMode(G, MODE.coaster); run(G, 2.4); G.lampShow = null;
      const P = MYSTERY_PULSE;
      t.expect(Math.abs(peak(G, 'arrowVapors') - P.hi) < 1e-6 && Math.abs(least(G, 'arrowVapors') - P.lo) < 1e-6, 'Mystery breathes from ' + least(G, 'arrowVapors').toFixed(2) + ' to ' + peak(G, 'arrowVapors').toFixed(2));
      t.equal([peak(G, 'arrowOrbit'), P.hi < 1, P.hz <= 1], [1, true, true], 'under the mode\'s own shot, and slow');
      t.equal([least(G, 'arrowVapors', true), peak(G, 'arrowVapors', true)], [P.calm, P.calm], 'steady under reduced motion');
      G.f.ebLit = true;
      t.equal(peak(G, 'arrowVapors'), 1, 'an extra ball lit at the Vapors flashes in a mode');
      // the wizard pausing a mode: the mode's insert waits, its shots are the wizard's
      G = inPlay(34); api.startMode(G, MODE.coaster); run(G, 2.4); api.startValley(G); G.mb.cooldown = true; G.lampShow = null;
      t.equal([peak(G, 'mode' + MODE.coaster), peak(G, 'arrowOrbit') < 1], [CALM.next, true], 'after the Valley, while its balls drain, the paused mode\'s insert waits and its shot is not lit');
    },
  },
  {
    name: 'W1-S2-02 in the game: with a mode and a multiball at once the display takes turns naming both, and the side line names both',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      await t.game('newGame', { seed: 41 }); await t.game('pause'); await t.game('step', 241);
      await t.game('act', 'mode', MODE.tower); await t.game('step', 300);
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 2);
      const line = async (ms) => { await t.game('act', 'clock', ms); await t.game('step', 0); return (await t.state()).dmd.line; };
      const a = await line(1000), b = await line(3000);
      t.expect(/^TOWER \d+s · 0\/3$/.test(a), 'first the mode: ' + a);
      t.equal(b, 'ARLINGTON MULTIBALL', 'then the multiball');
      await t.waitFrames(3);
      const side = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(/Tower/.test(side) && /Arlington/.test(side), 'the side line names both: ' + side);
      await t.game('act', 'clock', null);
    },
  },
];
