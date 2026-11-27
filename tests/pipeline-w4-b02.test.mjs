// Pipeline wave 4, batch W4-B02: WF-1 core_loop_rules
// (W1-S2-05 Ramp->Vapors/Lock combo cash-ins & cross-table side bonus; W1-S4-06 Fifth Season overflow & modeEvent lock hook; W1-S1-04 verified already_done in ebbf92e).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MAJOR, COMBO_MAX, COMBO_CROSS_BONUS, HEAT, MODES } from '../src/js/sim/rules.js';

const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

function inPlay(seed = 41) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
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
const combos = (G) => G.cues.filter((c) => c.k === 'dmd' && /WAY COMBO/.test(c.text)).map((c) => [c.text, +c.sub.replace(/,/g, '')]);

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-S2-05
  {
    name: 'W1-S2-05 Ramp->Vapors and Ramp/Orbit->Lock cash active 3 s combos with cross-table bonus (side !== last.side) while same-side pays base',
    node: true,
    async run(t) {
      t.equal(MAJOR, { rampMade: 'R', orbitTop: 'L', reserve: 'R', vapors: 'L', lock: 'C' }, 'MAJOR maps all 5 combo shots with sides');
      t.equal(COMBO_CROSS_BONUS, 10000, 'cross-table bonus constant is 10,000');

      // 1. Same-side Ramp (R) -> Reserve (R): 20,000 base 2-WAY COMBO (no cross-table bonus)
      const S = inPlay(101);
      hit(S, 'rampMade', { t: 'roll' }); run(S, 0.4); S.cues.length = 0;
      const sSame = S.player.score;
      hit(S, 'reserve', { t: 'roll' });
      t.equal(S.player.score - sSame, 5000 + 20000, 'same-side Ramp -> Reserve pays base 20,000 combo (+5,000 Reserve)');
      t.equal(combos(S), [['2-WAY COMBO', 20000]], 'same-side combo calls 2-WAY COMBO for 20,000');

      // 2. Natural Ramp (R) -> Vapors (L) within 3 s: cashes CROSS 2-WAY COMBO (30,000) and closes the saucer chain
      const V = inPlay(102);
      api.startMode(V, MODE.coaster); run(V, 2.4); V.cues.length = 0;
      hit(V, 'rampMade', { t: 'roll' }); run(V, 2.1); V.cues.length = 0;
      const sVap = V.player.score;
      sink(V, 'vapors');
      t.equal(V.player.score - sVap, 5000 + 20000 + COMBO_CROSS_BONUS, 'Ramp -> Vapors within 3 s pays 30,000 cross-table combo (+5,000 scoop)');
      t.equal(combos(V), [['CROSS 2-WAY COMBO', 30000]], 'Ramp -> Vapors announces CROSS 2-WAY COMBO 30,000');
      t.expect(V.cues.some((c) => c.k === 'sound' && c.name === 'combo' && c.n === 1), 'combo sound fires at step 1');
      // Immediate saucer follow-up with no lane shot does not fire a phantom saucer-to-saucer combo
      V.cues.length = 0;
      sink(V, 'lock');
      t.equal(combos(V), [], 'saucer cash-in closes the combo window (no saucer-to-saucer phantom combo)');

      // 3. Orbit (L) -> Ramp (R) -> Vapors (L): 3-way cross-table combo heats springs +5 F and lights Mystery (collected on the same Vapors entry mid-mode)
      const T3 = inPlay(103);
      api.startMode(T3, MODE.coaster); run(T3, 2.4); T3.cues.length = 0;
      hit(T3, 'orbitTop', { t: 'roll' }); run(T3, 0.5);
      hit(T3, 'rampMade', { t: 'roll' }); run(T3, 0.5);
      t.equal([T3.f.springTemp, T3.f.mysteryLit], [100, false], 'after 2-way Orbit -> Ramp, temp 100 and mysteryLit false');
      T3.cues.length = 0;
      sink(T3, 'vapors');
      t.equal(combos(T3), [['CROSS 3-WAY COMBO', 50000]], 'Orbit -> Ramp -> Vapors cashes CROSS 3-WAY COMBO (50,000)');
      t.equal(T3.f.springTemp, 100 + HEAT.combo, '3-way Vapors cash-in warms Thermal Springs by +' + HEAT.combo + ' F');
      t.expect(T3.cues.some((c) => c.k === 'sound' && c.name === 'reels'), '3-way Vapors cash-in lights and immediately pays Mystery mid-mode');

      // 4. Orbit (L) -> Lock (C) within 3 s cashes CROSS 2-WAY COMBO (30,000)
      const L = inPlay(104);
      L.f.locksLit = 0;
      hit(L, 'orbitTop', { t: 'roll' }); run(L, 0.8); L.cues.length = 0;
      const sLock = L.player.score;
      sink(L, 'lock');
      t.equal(L.player.score - sLock, 2500 + 20000 + COMBO_CROSS_BONUS, 'Orbit -> Lock cashes 30,000 cross-table combo (+2,500 saucer)');
      t.equal(combos(L), [['CROSS 2-WAY COMBO', 30000]], 'Orbit -> Lock announces CROSS 2-WAY COMBO 30,000');

      // 5. Expired (> 3 s) Ramp -> Vapors pays no combo
      const E = inPlay(105);
      api.startMode(E, MODE.coaster); run(E, 2.4);
      hit(E, 'rampMade', { t: 'roll' }); run(E, 3.2); E.cues.length = 0;
      const sExp = E.player.score;
      sink(E, 'vapors');
      t.equal(E.player.score - sExp, 5000, 'after 3 s window expires, Vapors pays plain 5,000');
      t.equal(combos(E), [], 'no combo callout after 3 s');
      t.equal(COMBO_MAX, 5, 'COMBO_MAX remains 5');
    },
  },
  {
    name: 'W1-S2-05 Help scoring copy names Vapors, Arlington Lock, and switching-sides cross-table bonus and fits desktop & mobile cleanly',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('scene', 'help');
      await t.page.waitForSelector('#help-scoring', { state: 'attached' });
      const text = await t.page.textContent('#help-scoring');
      t.expect(/Vapors/.test(text) && /Arlington Lock/.test(text), 'Help combo copy names Vapors and Arlington Lock cash-ins: ' + text);
      t.expect(/switching sides/i.test(text) && /10,000/.test(text), 'Help combo copy names +10,000 switching-sides bonus');
      t.expect(/3 seconds/.test(text) && /100,000/.test(text) && /2× during Boil/.test(text), 'Help keeps 3 s window, 100,000 cap, and 2x Boil copy');
      if (t.viewport === 'mobile') await t.page.click('#ht-b');
      await t.waitFrames(2);
      await t.checkLayout();
    },
  },
];
