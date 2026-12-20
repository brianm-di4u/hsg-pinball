// Pipeline wave 4, batch W4-B02: WF-1 core_loop_rules
// (W1-S2-05 Ramp->Vapors/Lock combo cash-ins & cross-table side bonus; W1-S4-06 Fifth Season overflow & modeEvent lock hook; W1-S1-04 verified already_done in ebbf92e).
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MAJOR, COMBO_MAX, COMBO_CROSS_BONUS, HEAT, MODES, EB_CAP, FIFTH_BONUS } from '../src/js/sim/rules.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const L = buildLamps();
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
      t.expect(/50,000 Fifth Season bonus/.test(text), 'Help Scoring copy documents 50,000 Fifth Season bonus past EB_CAP');
      if (t.viewport === 'mobile') await t.page.click('#ht-b');
      await t.waitFrames(2);
      await t.checkLayout();
    },
  },

  // ---------------------------------------------------------------------------------------------- W1-S4-06
  {
    name: 'W1-S4-06 Fifth Season converts each 300 spins past EB_CAP into 50,000 FIFTH SEASON BONUS (2x during Boil, fifth0..2 lamps progress, never lights 3rd EB) and 5x S-P-A pays 25,000 + +10 F',
    node: true,
    async run(t) {
      t.equal(FIFTH_BONUS, 50000, 'FIFTH_BONUS constant is 50,000');

      // 1. Fifth Season past EB_CAP: 40 spins per full-speed spinner hit (2800 / 70 = 40)
      const G = inPlay(201);
      G.player.eb = EB_CAP;
      G.f.ebsLit = 0;
      G.f.fifth = 0;
      G.lampShow = null;
      // 3 hits = 120 spins -> fifth0 lights (100+), no bonus yet, no EB lit
      for (let i = 0; i < 3; i++) hit(G, 'spinner', { speed: 2800 });
      t.equal([G.f.fifth, G.f.ebLit], [120, false], 'past EB_CAP fifth meter advances to 120 without lighting EB');
      const ls = lampStates(G, L, 0.1);
      t.equal([ls.fifth0, ls.fifth1, ls.fifth2], [1, 0, 0], 'fifth0 lights at 120 spins past EB_CAP');

      // 5 more hits = +200 -> 320 spins -> triggers FIFTH SEASON BONUS (50,000), carries 20 remainder, never lights EB
      G.cues.length = 0;
      const s0 = G.player.score;
      for (let i = 0; i < 5; i++) hit(G, 'spinner', { speed: 2800 });
      t.equal(G.f.fifth, 20, 'remainder 20 spins preserved after 320 - 300');
      t.equal(G.f.ebLit, false, 'never lights a 3rd extra ball past EB_CAP');
      t.equal(G.player.score - s0, 200 * 100 + FIFTH_BONUS, 'pays spinner score + 50,000 FIFTH SEASON BONUS');
      t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'FIFTH SEASON BONUS' && c.sub === '50,000'), 'DMD announces FIFTH SEASON BONUS 50,000');

      // 2. Active 143 F Boil doubles FIFTH SEASON BONUS to 100,000 on the next 300-spin cycle
      G.f.springTemp = 143; G.f.boilUntil = G.t + 30;
      G.cues.length = 0;
      const sBoil = G.player.score;
      for (let i = 0; i < 7; i++) hit(G, 'spinner', { speed: 2800 });   // 20 + 280 = 300
      t.equal(G.f.fifth, 0, 'second 300-spin cycle wraps cleanly to 0');
      t.equal(G.player.score - sBoil, 280 * 100 + FIFTH_BONUS * 2, 'Boil doubles FIFTH SEASON BONUS to 100,000');
      t.expect(G.cues.some((c) => c.k === 'dmd' && c.text === 'FIFTH SEASON BONUS' && c.sub === '100,000'), 'DMD announces 100,000 during Boil');

      // 3. S-P-A completion at 5x awards 25,000 + +10 F spring heat (part already landed in 2f3b90a)
      const S = inPlay(202);
      S.player.bonusX = 5; S.f.spa = [1, 1, 0]; S.f.springTemp = 110; S.cues.length = 0;
      const sSpa = S.player.score;
      hit(S, 'laneA', { t: 'roll' });
      t.equal(S.player.score - sSpa, 1000 + 25000, '5x S-P-A completion pays 25,000 overflow (+1,000 rollover)');
      t.equal(S.f.springTemp, 110 + HEAT.spa + HEAT.spaOverflow, '5x S-P-A completion adds +2 F rollover + +10 F overflow');
    },
  },
  {
    name: 'W1-S4-06 lockHole() dispatches kind === "lock" into modeEvent() with a high-skill center-shot bonus in every mode (Derby double advance, Raid instant lead + Phase 2 boost, Soak/Tower/Tub/Coaster)',
    node: true,
    async run(t) {
      // 1. Derby Day: double race advance (+36% vs normal +18%) and 45,000 score
      const D = inPlay(301); D.f.locksLit = 0;
      api.startMode(D, MODE.derby); run(D, 2.4); D.cues.length = 0;
      const sD = D.player.score;
      sink(D, 'lock');
      t.equal([D.mode.progress, D.mode.data.horses[0]], [36, 36], 'Derby lock shot grants double race advance (+36%)');
      t.equal(D.player.score - sD, 45000 + 2500, 'Derby lock shot pays 45,000 mode bonus (+2,500 saucer)');
      t.expect(D.cues.some((c) => c.k === 'dmd' && c.text === 'DERBY SURGE'), 'DMD announces DERBY SURGE');

      // 2. Raid! 1967 Phase 1: instant lead removes a lit target and advances progress; 3rd lead enters Phase 2 with >= 12 s clock; Phase 2 lock boosts hurry-up value & clock (<= 58 s)
      const R = inPlay(302); R.f.locksLit = 0;
      api.startMode(R, MODE.raid); run(R, 2.4); R.cues.length = 0;
      const lit0 = R.mode.lit.length;
      const sR = R.player.score;
      sink(R, 'lock');
      t.equal([R.mode.progress, R.mode.lit.length], [1, lit0 - 1], 'Raid Phase 1 lock spots an instant lead');
      t.equal(R.player.score - sR, 30000 + 2500, 'Raid Phase 1 lock pays 30,000 (+2,500 saucer)');
      t.expect(R.cues.some((c) => c.k === 'dmd' && c.text === 'ARLINGTON LEAD'), 'DMD announces ARLINGTON LEAD');
      // W1-S4-02 (CD-WF1-11): a second consecutive Arlington hit cannot advance Raid until a native lit target recharges the assist
      sink(R, 'lock');
      t.equal([R.mode.progress, R.mode.phase], [1, 1], '2nd consecutive lock does not advance Raid Phase 1');
      hit(R, 'bh' + BATHHOUSES[R.mode.lit[0]]);
      t.equal([R.mode.progress, R.mode.data.lockAssist], [2, true], 'native lit Row hit advances Raid to 2 and recharges assist');
      sink(R, 'lock');
      t.equal(R.mode.phase, 2, 'recharged lock takes 3rd Raid lead into Phase 2 Hurry Up');
      const val0 = R.mode.data.value, end0 = R.mode.end, sR2 = R.player.score;
      R.cues.length = 0;
      sink(R, 'lock');
      t.equal(R.player.score - sR2, 25000 + 2500, 'Raid Phase 2 lock pays direct 25,000 bonus (+2,500 saucer)');
      t.expect(Math.abs(R.mode.data.value - val0) < 100 && Math.abs(R.mode.end - end0) < 0.02, 'Raid Phase 2 lock keeps hurry-up value and clock intact while saucer-held');
      t.expect(R.cues.some((c) => c.k === 'dmd' && c.text === 'ARLINGTON BONUS'), 'DMD announces ARLINGTON BONUS');

      // 3. Bathhouse Soak: Arlington Soak spots 1 bath (+25,000)
      const S = inPlay(303); S.f.locksLit = 0;
      api.startMode(S, MODE.soak); run(S, 2.4); S.cues.length = 0;
      const sS = S.player.score;
      sink(S, 'lock');
      t.equal([S.mode.progress, S.f.bathsTotal], [1, 1], 'Soak lock spots a bath');
      t.equal(S.player.score - sS, 25000 + 2500, 'Soak lock pays 25,000 (+2,500 saucer)');
      t.expect(S.cues.some((c) => c.k === 'dmd' && c.text === 'ARLINGTON SOAK'), 'DMD announces ARLINGTON SOAK');

      // 4. Tower Climb: lock advances a tower level (+50,000 * level)
      const Tw = inPlay(304); Tw.f.locksLit = 0;
      api.startMode(Tw, MODE.tower); run(Tw, 2.4); Tw.cues.length = 0;
      const sTw = Tw.player.score;
      sink(Tw, 'lock');
      t.equal(Tw.mode.progress, 1, 'Tower Climb lock advances progress');
      t.equal(Tw.player.score - sTw, 50000 + 2500, 'Tower Climb lock pays 50,000 (+2,500 saucer)');

      // 5. Tub Race: lock acts as a wild leg regardless of wanted side (+40,000, no WRONG SIDE)
      const Tb = inPlay(305); Tb.f.locksLit = 0;
      api.startMode(Tb, MODE.tub); run(Tb, 2.4);
      Tb.mode.data.want = 'L'; Tb.cues.length = 0;
      const sTb = Tb.player.score;
      sink(Tb, 'lock');
      t.equal(Tb.mode.progress, 1, 'Tub Race lock scores a wild leg even when want === L');
      t.equal(Tb.player.score - sTb, 40000 + 2500, 'Tub Race lock pays 40,000 (+2,500 saucer)');
      t.expect(!Tb.cues.some((c) => c.k === 'sound' && c.name === 'wrongSide'), 'Tub Race lock never fires wrongSide');

      // 6. Coaster Hill: lock scores an express lap (+50,000)
      const C = inPlay(306); C.f.locksLit = 0;
      api.startMode(C, MODE.coaster); run(C, 2.4); C.cues.length = 0;
      const sC = C.player.score;
      sink(C, 'lock');
      t.equal(C.mode.progress, 1, 'Coaster Hill lock scores an express lap');
      t.equal(C.player.score - sC, 50000 + 2500, 'Coaster Hill lock pays 50,000 (+2,500 saucer)');
      t.expect(C.cues.some((c) => c.k === 'dmd' && c.text === 'COASTER EXPRESS 1'), 'DMD announces COASTER EXPRESS 1');
    },
  },
];
