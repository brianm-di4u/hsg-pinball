// Pipeline wave 6, batch W6-B04: the interim Raid/Soak weighting (W6-S3-02, owner decision OQ-WF6-R3-02, STANDARDS ruling 87).
// Interim until the WF-1 geometry move lifts every house over 0.03: the Raid draws its targets by aim window (on the Row, CD-WF1-02), and
// Bathhouse Soak steps past a pair with no house at the floor. No geometry changes.
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES, ROW_AIM } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, SOAK, ROW_AIM_FLOOR, ROW_WEIGHT } from '../src/js/sim/rules.js';
import { TICK } from '../src/js/sim/physics.js';
import { aimWindows } from '../tools/shot-map.mjs';
import { HOUSE_FLOOR } from '../tools/balance.mjs';

const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const read = (...p) => fs.readFileSync(new URL('../' + p.join('/'), import.meta.url), 'utf8');
const run = (G, s) => { for (let i = 0; i < Math.round(s / TICK); i++) tick(G); };
// a seeded game in play with its one ball held still mid-table, so nothing drains while switches are made by hand
function inPlay(seed, round = 0) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  G.f.round = round;
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const hit = (G, name) => { G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 800, dir: 1, ball: G.w.balls[0].id, x: 250, y: 650 }); tick(G); };
const INTERIM = /interim until the WF-1 geometry move lifts every house over 0\.03/i;

export const tests = [
  {
    name: 'W6-S3-02 (OQ-WF6-R3-02, interim) ROW_AIM is each house\'s widest aim window on this table as tools/shot-map.mjs --aim measures it, and ROW_WEIGHT is that over the 0.03 house floor, capped at 1',
    node: true,
    async run(t) {
      const A = aimWindows(), width = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0);
      const widest = Object.fromEntries(BATHHOUSES.map((h) => [h, Math.max(0, ...['roll', 'cradle'].flatMap((mode) => ['L', 'R'].map((s) => width(A[mode][s]['bh' + h]))))]));
      t.log('widest aim windows: ' + JSON.stringify(widest));
      t.equal(ROW_AIM, widest, 'ROW_AIM is what shot-map measures (a table change that moves a window fails here until it is measured again)');
      t.equal(ROW_AIM_FLOOR, HOUSE_FLOOR, 'the floor is the WF-1 house floor tools/balance.mjs holds the table to');
      t.equal(ROW_WEIGHT.map((w) => +w.toFixed(3)), BATHHOUSES.map((h) => +Math.min(1, widest[h] / HOUSE_FLOOR).toFixed(3)), 'each weight is its window over the floor, capped at 1: ' + ROW_WEIGHT.map((w, i) => BATHHOUSES[i] + ' ' + w.toFixed(2)).join(', '));
      t.equal(BATHHOUSES.filter((_, i) => ROW_WEIGHT[i] === 0), ['Superior', 'Ozark'], 'on today\'s table no flipper can aim at Superior or Ozark');
      t.equal(BATHHOUSES.filter((_, i) => ROW_WEIGHT[i] >= 1), ['Maurice', 'Fordyce', 'Quapaw', 'Buckstaff'], 'four houses reach the floor');
    },
  },
  {
    name: 'W6-S3-02 the Raid draws its three lit targets on the Row by aim window: three different houses, never one no flipper can aim at, each as often as its weight gives (3,000 seeded starts against the exact odds)',
    node: true,
    async run(t) {
      const N = 3000, seen = new Array(8).fill(0);
      let bad = 0;
      for (let s = 1; s <= N; s++) {
        const G = inPlay(s); api.startMode(G, MODE.raid);
        const lit = G.mode.lit;
        if (lit.length !== 3 || new Set(lit).size !== 3 || lit.some((i) => !(i >= 0 && i < 8))) bad++;
        for (const i of lit) seen[i]++;
      }
      t.equal(bad, 0, 'every Raid lights three different Row houses (CD-WF1-02: the Raid stays on the Row)');
      // the exact chance each house is among three drawn one by one, each with the chance of its weight among those left
      const exact = new Array(8).fill(0);
      const walk = (left, p, k) => { if (!k) return; const sum = left.reduce((a, i) => a + ROW_WEIGHT[i], 0); for (const i of left) { if (!ROW_WEIGHT[i]) continue; const q = p * ROW_WEIGHT[i] / sum; exact[i] += q; walk(left.filter((j) => j !== i), q, k - 1); } };
      walk([...Array(8).keys()], 1, 3);
      const share = seen.map((n) => n / N);
      t.log('drawn in: ' + BATHHOUSES.map((h, i) => `${h} ${(share[i] * 100).toFixed(1)}% (exact ${(exact[i] * 100).toFixed(1)}%)`).join(', ') + '; a uniform draw is 37.5% each');
      t.equal(BATHHOUSES.filter((_, i) => seen[i] === 0), ['Superior', 'Ozark'], 'a house no flipper can aim at is never lit');
      t.expect(share.every((v, i) => Math.abs(v - exact[i]) < 0.03), 'each house is lit as often as its weight gives, within 3 points');
      t.expect(share[1] < share[7] && share[7] < Math.min(share[2], share[3], share[4], share[6]), 'Hale (0.01) less than Lamar (0.02), Lamar less than every house at the floor');
    },
  },
  {
    name: 'W6-S3-02 Bathhouse Soak steps past a pair with no house at the aim floor (Superior and Hale): at the start, on its timed step, after a bath, and reversed in round 2 and later',
    node: true,
    async run(t) {
      const G = inPlay(71); api.startMode(G, MODE.soak);
      t.equal(G.mode.lit, [1, 2], 'it starts at Hale and Maurice');
      G.mode.end = Infinity; const seq = [];
      run(G, 2.2 + SOAK.dwell / 2); for (let k = 0; k < 7; k++) { run(G, SOAK.dwell); seq.push(G.mode.lit.join('')); }
      t.equal(seq, ['23', '34', '45', '56', '67', '12', '23'], 'one house south a step, and from Buckstaff + Lamar back to Hale + Maurice');
      const B = inPlay(72); api.startMode(B, MODE.soak); run(B, 2.4); hit(B, 'bhMaurice'); hit(B, 'bhFordyce'); hit(B, 'bhQuapaw');
      t.equal([B.mode.progress, B.mode.lit], [3, [5, 6]], 'baths move it on as before (Quapaw to Ozark + Buckstaff, which Buckstaff makes aimable)');
      hit(B, 'bhBuckstaff'); t.equal(B.mode.lit, [1, 2], 'and past the north end to Hale + Maurice');
      // round 2 flips the sweep at each bath (soakReverse): going north, it steps past Superior + Hale to the south end
      const R = inPlay(73, 2); api.startMode(R, MODE.soak); run(R, 2.4);
      t.equal(R.mode.lit, [1, 2], 'round 2 starts at Hale + Maurice too');
      hit(R, 'bhMaurice'); t.equal([R.mode.data.dir, R.mode.lit], [-1, [6, 7]], 'a bath at Maurice turns it north, past Superior + Hale to Buckstaff + Lamar');
      R.mode.end = Infinity; R.mode.data.at = 1; R.mode.lit = [1, 2]; R.mode.data.nextMove = R.t - 0.01; tick(R);
      t.equal(R.mode.lit, [6, 7], 'the timed step north from Hale + Maurice also skips Superior + Hale');
    },
  },
  {
    name: 'W6-S3-02 the moving Raid of round 1 and later shifts its targets south past the houses no flipper can aim at, and they stay different houses',
    node: true,
    async run(t) {
      let landed = 0, dup = 0, shifts = 0;
      for (let s = 1; s <= 40; s++) {
        const G = inPlay(100 + s, 1); api.startMode(G, MODE.raid); G.mode.end = Infinity;
        let last = G.mode.lit.join();
        for (let k = 0; k < 12 * 120 * 8 && shifts < 4000; k++) {
          tick(G);
          const now = G.mode.lit.join();
          if (now !== last) { shifts++; last = now; if (G.mode.lit.some((i) => ROW_WEIGHT[i] === 0)) landed++; if (new Set(G.mode.lit).size !== G.mode.lit.length) dup++; }
        }
      }
      t.log(`${shifts} shifts`);
      t.expect(shifts > 100, 'the targets shifted');
      t.equal([landed, dup], [0, 0], 'no shift lands on Superior or Ozark, and no two targets share a house');
      // and from a lit set a saved game might bring back (Ozark lit beside Quapaw), the shift still gives different houses
      const G = inPlay(7, 1); api.startMode(G, MODE.raid); run(G, 2.4); G.mode.lit = [4, 5, 7]; G.mode.data.nextShift = G.t - 0.01; tick(G);
      t.equal(G.mode.lit, [6, 7, 1], 'Quapaw to Buckstaff, Ozark on past Buckstaff to Lamar, Lamar round to Hale');
    },
  },
  {
    name: 'W6-S3-02 the rule is marked interim in the code and in the docs that describe it, with the condition that removes it, and changes no geometry',
    node: true,
    async run(t) {
      for (const f of [['src', 'js', 'sim', 'rules.js'], ['src', 'js', 'sim', 'table-spa-city.js'], ['PRD.md'], ['MECHANICS.md'], ['TEST-CAMPAIGN.md']]) {
        const s = read(...f);
        t.expect(INTERIM.test(s) && /OQ-WF6-R3-02/.test(s), f.join('/') + ' says "interim until the WF-1 geometry move lifts every house over 0.03" and names OQ-WF6-R3-02');
      }
      t.expect(/MODES\.map\(\(m\) => `<li><b>\$\{esc\(m\.name\)\}<\/b>: \$\{esc\(m\.goal/.test(read('src', 'js', 'ui', 'screens.js')), 'Help lists each mode by its goal only (it does not say how the Raid picks its targets), so it has nothing to mark');
      t.equal(MODES.find((m) => m.id === 'raid').goal, 'HIT 3 LIT TARGETS, THEN THE VAPORS', 'the Raid\'s goal is unchanged');
    },
  },
];
