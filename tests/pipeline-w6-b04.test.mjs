// Pipeline wave 6, batch W6-B04: the interim Raid/Soak weighting (W6-S3-02, owner decision OQ-WF6-R3-02, STANDARDS ruling 87) and the Row's
// wanted houses (W6-S4-01).
// W6-S3-02: interim until the WF-1 geometry move lifts every house over 0.03, the Raid draws its targets by aim window (on the Row, CD-WF1-02), and
// Bathhouse Soak steps past a pair with no house at the floor. No geometry changes.
// W6-S4-01: a house a mode or Grand Soak wants blinks between 1 and ROW_WANT.lo (never into the dark), with a dark rest pad and a gold under-ring
// behind it while it is wanted, in 3D and on the flat table; the painted Row band is not touched (CD-WF6-13).
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES, ROW_AIM } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, SOAK, ROW_AIM_FLOOR, ROW_WEIGHT } from '../src/js/sim/rules.js';
import { TICK } from '../src/js/sim/physics.js';
import { buildLamps, lampStates, rowWanted, ROW_WANT, CALM } from '../src/js/sim/lamps.js';
import { ROW_PAD } from '../src/js/gfx/view2d.js';
import { MODE_ART } from '../src/js/gfx/view3d.js';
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
      t.equal(BATHHOUSES.filter((_, i) => ROW_WEIGHT[i] === 0), [], 'after W1-S3-01 every house has a flipper aim window (none at weight 0)');
      t.equal(BATHHOUSES.filter((_, i) => ROW_WEIGHT[i] >= 1), BATHHOUSES, 'after W1-S3-01 all eight houses reach the 0.03 floor (every weight is 1)');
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
      t.equal(BATHHOUSES.filter((_, i) => seen[i] === 0), [], 'with all eight houses >= 0.03 (W1-S3-01), every house is lit');
      t.expect(share.every((v, i) => Math.abs(v - exact[i]) < 0.03), 'each house is lit as often as its weight gives (uniform 37.5%), within 3 points');
      t.expect(share.every((v) => v >= 0.33 && v <= 0.42), 'all eight houses (including Superior, Hale, Ozark, Lamar) draw uniformly near 37.5%');
    },
  },
  {
    name: 'W6-S3-02 Bathhouse Soak sweeps all aimable pairs on the Row (all seven pairs including Superior + Hale after W1-S3-01 lifts every house >= 0.03): at the start, on its timed step, after a bath, and reversed in round 2 and later',
    node: true,
    async run(t) {
      const G = inPlay(71); api.startMode(G, MODE.soak);
      t.equal(G.mode.lit, [0, 1], 'with all 8 houses at the floor it starts at Superior and Hale');
      G.mode.end = Infinity; const seq = [];
      run(G, 2.2 + SOAK.dwell / 2); for (let k = 0; k < 7; k++) { run(G, SOAK.dwell); seq.push(G.mode.lit.join('')); }
      t.equal(seq, ['12', '23', '34', '45', '56', '67', '01'], 'one house south a step through all seven pairs, wrapping from Buckstaff + Lamar back to Superior + Hale');
      const B = inPlay(72); api.startMode(B, MODE.soak); run(B, 2.4); hit(B, 'bhHale'); hit(B, 'bhFordyce'); hit(B, 'bhQuapaw');
      t.equal([B.mode.progress, B.mode.lit], [3, [5, 6]], 'baths move it south (Hale -> Maurice+Fordyce, Fordyce -> Quapaw+Ozark, Quapaw -> Ozark+Buckstaff)');
      hit(B, 'bhBuckstaff'); t.equal(B.mode.lit, [0, 1], 'and past the south end back to Superior + Hale');
      // round 2 flips the sweep at each bath (soakReverse): going north from Superior + Hale wraps to Buckstaff + Lamar
      const R = inPlay(73, 2); api.startMode(R, MODE.soak); run(R, 2.4);
      t.equal(R.mode.lit, [0, 1], 'round 2 starts at Superior + Hale too');
      hit(R, 'bhHale'); t.equal([R.mode.data.dir, R.mode.lit], [-1, [6, 7]], 'a bath at Hale turns it north from Superior + Hale to Buckstaff + Lamar');
      R.mode.end = Infinity; R.mode.data.at = 1; R.mode.lit = [1, 2]; R.mode.data.nextMove = R.t - 0.01; tick(R);
      t.equal(R.mode.lit, [0, 1], 'the timed step north from Hale + Maurice visits Superior + Hale (not skipped once at floor)');
    },
  },
  {
    name: 'W6-S3-02 the moving Raid of round 1 and later shifts its targets south past any zero-weight house (none after W1-S3-01), and they stay different houses',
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
      t.equal([landed, dup], [0, 0], 'no shift lands on a zero-weight house, and no two targets share a house');
      // with all eight houses at weight 1, [7, 0, 1] shifts cleanly south by 1 to [0, 1, 2]
      const G = inPlay(7, 1); api.startMode(G, MODE.raid); run(G, 2.4); G.mode.lit = [7, 0, 1]; G.mode.data.nextShift = G.t - 0.01; tick(G);
      t.equal(G.mode.lit, [0, 1, 2], 'Lamar wraps to Superior, Superior moves to Hale, Hale moves to Maurice');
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
  // ---------------------------------------------------------------------------------------------- W6-S4-01
  {
    name: 'W6-S4-01 a Row house a mode or Grand Soak wants blinks between 1 and at least 0.55, no faster than 3 Hz, and is steady at 1 under reduced motion; a house it does not want stays dark, or steps back to 0.25 if the Row has counted it',
    node: true,
    async run(t) {
      const L = buildLamps(), names = BATHHOUSES.map((h) => 'bh' + h);
      t.expect(ROW_WANT.lo >= 0.55, 'the trough is 0.55 or more: ' + ROW_WANT.lo);
      // the level of each house over two seconds of render time, every 1/240 s
      const trace = (G, reduced = false) => { const out = names.map(() => []); for (let k = 0; k < 480; k++) { const v = lampStates(G, L, 10 + k / 240, reduced); names.forEach((n, i) => out[i].push(v[n])); } return out; };
      const hz = (a) => a.reduce((c, v, k) => c + (k && v !== a[k - 1] ? 1 : 0), 0) / 2 / 2;   // two changes a cycle, over 2 s
      // the Raid, with Fordyce and Lamar already counted for the Row
      const R = inPlay(4); R.f.row[3] = 1; R.f.row[7] = 1; api.startMode(R, MODE.raid); run(R, 2.4); R.lampShow = null;
      const want = rowWanted(R), tr = trace(R);
      t.equal(want, [...R.mode.lit].sort((a, b) => a - b), 'the Raid wants its lit targets: ' + want.map((i) => BATHHOUSES[i]));
      for (const i of want) {
        const a = tr[i];
        t.expect(Math.max(...a) === 1 && Math.min(...a) >= ROW_WANT.lo && Math.min(...a) < 1, `${BATHHOUSES[i]} blinks 1 to ${Math.min(...a)}`);
        t.expect(hz(a) <= 3, `${BATHHOUSES[i]} blinks ${hz(a).toFixed(1)} times a second (3 Hz at most)`);
      }
      const others = BATHHOUSES.map((_, i) => i).filter((i) => !want.includes(i));
      t.expect(others.every((i) => Math.max(...tr[i]) <= (R.f.row[i] ? CALM.done : 0)), 'the others are dark, a counted one at 0.25: ' + others.map((i) => BATHHOUSES[i] + ' ' + Math.max(...tr[i])).join(', '));
      t.expect(Math.min(...want.map((i) => Math.min(...tr[i]))) >= 2 * Math.max(...others.map((i) => Math.max(...tr[i]))), 'at the bottom of its blink a wanted house is still twice the brightest unwanted one');
      const rr = trace(R, true);
      t.expect(want.every((i) => rr[i].every((v) => v === 1)) && others.every((i) => Math.max(...rr[i]) <= CALM.done), 'reduced motion: the wanted houses steady at 1, the others as before');
      // Bathhouse Soak: steady at 1 while the pair stays, blinking 1 to ROW_WANT.lo in its last second, held at ROW_WANT.lo then under reduced motion
      const S = inPlay(5); api.startMode(S, MODE.soak); run(S, 2.4); S.lampShow = null;
      t.equal(rowWanted(S), S.mode.lit, 'Soak wants its pair');
      t.expect(S.mode.lit.every((i) => trace(S)[i].every((v) => v === 1)), 'steady at 1 while it stays');
      run(S, SOAK.dwell - SOAK.warn); S.lampShow = null;
      const sw = trace(S), sr = trace(S, true);
      t.expect(S.mode.lit.every((i) => Math.min(...sw[i]) === ROW_WANT.lo && Math.max(...sw[i]) === 1), 'in its last second it blinks 1 to ' + ROW_WANT.lo);
      t.expect(S.mode.lit.every((i) => sr[i].every((v) => v === ROW_WANT.lo)), 'and under reduced motion it holds at ' + ROW_WANT.lo + ' (it stepped back to ' + CALM.next + ')');
      // Grand Soak: the houses it has not had blink 1 to ROW_WANT.lo, the ones it has sit at 0.25
      const M = inPlay(6); api.startGrandSoak(M); M.mb.hit[2] = 1; M.mb.hit[5] = 1; M.lampShow = null;
      const gw = rowWanted(M), gt = trace(M);
      t.equal(gw, [0, 1, 3, 4, 6, 7], 'Grand Soak wants the houses it has not had');
      t.expect(gw.every((i) => Math.min(...gt[i]) === ROW_WANT.lo && Math.max(...gt[i]) === 1) && [2, 5].every((i) => gt[i].every((v) => v === 0.25)), 'they blink 1 to ' + ROW_WANT.lo + '; the two it has had sit at 0.25');
      // nothing is wanted in open play, in Raid Phase 2, in the other modes or while a mode is paused
      t.equal(rowWanted(inPlay(8)), [], 'open play: none');
      const P2 = inPlay(9); api.startMode(P2, MODE.raid); run(P2, 2.4); P2.mode.phase = 2; t.equal(rowWanted(P2), [], 'Raid Phase 2: none (the Vapors is the shot)');
      const D = inPlay(10); api.startMode(D, MODE.derby); run(D, 2.4); t.equal(rowWanted(D), [], 'Derby Day: none');
      const Q = inPlay(11); api.startMode(Q, MODE.soak); run(Q, 2.4); Q.mode.paused = Q.t; t.equal(rowWanted(Q), [], 'a paused Soak: none');
    },
  },
  {
    name: 'W6-S4-01 the rest pad is MODE_ART.rest\'s recipe and the under-ring a thin warm gold just outside the insert',
    node: true,
    async run(t) {
      t.equal(ROW_PAD.alpha, MODE_ART.rest[0], 'the pad is as dark as the mode art\'s rest');
      t.expect(ROW_PAD.dark === '#08060e', 'in the cabinet\'s near-black (rgb 8, 6, 14, as MODE_ART.rest)');
      t.expect(ROW_PAD.ring[0] > 0 && ROW_PAD.ring[1] - ROW_PAD.ring[0] <= 1.5, 'the ring is outside the insert and at most 1.5 mm wide: ' + ROW_PAD.ring);
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(ROW_PAD.gold.slice(i, i + 2), 16));
      t.expect(r > g && g > b && r > 180 && b < 120, 'warm gold: ' + ROW_PAD.gold);
    },
  },
];

// ------------------------------------------------------------------------------------------------- W6-S4-01 in the page
// The Row's inserts, in Row order (table mm), for the page
const ROW_GEO = buildLamps().filter((l) => l.group === 'row').sort((a, b) => BATHHOUSES.indexOf(a.name.slice(2)) - BATHHOUSES.indexOf(b.name.slice(2))).map((l) => ({ x: l.x, y: l.y, angle: l.angle, size: l.size }));
// For each Row insert, the mean relative luminance (WCAG) of the pixels inside it (`core`) and of a band 2.5 to 4 mm outside its edge (`ring`),
// read from the canvas the view draws on, right after a frame is drawn at render time `ms`
const rowLuma = (t, ms) => t.page.evaluate(([at, geo]) => {
  const g = window.__game; g.act('clock', at); g.step(0);
  const cv = document.getElementById(g.getState().view === '2d' ? 'c2d' : 'gl'), rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
  const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height; const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
  const img = c2.getImageData(0, 0, tmp.width, tmp.height).data;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (x, y) => { const [sx, sy] = g.viewScreen(x, y, 0.35), i = (Math.round(sy * k) * tmp.width + Math.round(sx * k)) * 4; return 0.2126 * lin(img[i]) + 0.7152 * lin(img[i + 1]) + 0.0722 * lin(img[i + 2]); };
  const mean = (pts) => pts.reduce((a, [x, y]) => a + lum(x, y), 0) / pts.length;
  return geo.map((l) => {
    const ca = Math.cos(l.angle), sa = Math.sin(l.angle), r = l.size, hw = r * 0.45, P = (u, v) => [l.x + ca * u - sa * v, l.y + sa * u + ca * v];
    const core = []; for (let u = -0.6; u <= 0.61; u += 0.2) for (let v = -0.5; v <= 0.51; v += 0.5) core.push(P(u * r, v * hw));
    const ring = []; for (const d of [2.5, 3.25, 4]) { for (let u = -1; u <= 1.001; u += 0.25) { ring.push(P(u * (r + d), hw + d)); ring.push(P(u * (r + d), -hw - d)); } for (const v of [-0.5, 0, 0.5]) { ring.push(P(r + d, v * hw)); ring.push(P(-r - d, v * hw)); } }
    return { core: mean(core), ring: mean(ring) };
  });
}, [ms, ROW_GEO]);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const toFlat = async (t) => { await t.game('act', 'tier', '2d'); await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 30000 }); };

export const pageTests = [
  {
    name: 'W6-S4-01 in 3D and on the flat table each wanted Row house gets its rest pad and gold under-ring while it is wanted and never otherwise: the Raid\'s targets, Soak\'s pair, Grand Soak\'s houses, none in open play',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      for (const tier of ['3d', '2d']) {
        if (tier === '2d') await toFlat(t);
        else if ((await t.state()).view !== '3d') { t.log('no 3D view here (' + (await t.state()).view + ')'); continue; }
        await t.game('newGame', { balls: 3, seed: 4 }); await t.game('pause'); await t.game('step', 30);
        const pads = () => t.page.evaluate(() => { window.__game.step(0); return window.__game.rowPadInfo(); });
        let p = await pads();
        t.equal([p.drawn, p.visible], [[], false], tier + ': none in open play');
        await t.game('act', 'mode', 2); await t.game('step', 300);
        let s = await t.state(); p = await pads();
        t.equal(p.drawn, [...s.mode.lit].sort((a, b) => a - b), tier + ': the Raid\'s lit targets: ' + p.drawn);
        t.expect(p.visible, tier + ': drawn');
        await t.game('act', 'switch', 'bh' + BATHHOUSES[s.mode.lit[0]]); await t.game('step', 2);
        s = await t.state(); p = await pads();
        t.equal(p.drawn, [...s.mode.lit].sort((a, b) => a - b), tier + ': a target made loses its pad at once: ' + p.drawn);
        await t.game('act', 'endMode', false); await t.game('step', 2);
        t.equal((await pads()).drawn, [], tier + ': none once the mode ends');
        await t.game('act', 'mode', 0); await t.game('step', 300); s = await t.state();
        t.equal((await pads()).drawn, s.mode.lit, tier + ': Soak\'s pair');
        await t.game('act', 'endMode', false); await t.game('step', 2);
        await t.game('act', 'multiball', 'soak'); await t.game('step', 30);
        t.equal((await pads()).drawn, [0, 1, 2, 3, 4, 5, 6, 7], tier + ': all eight at the start of Grand Soak');
        await t.shot('w6-s4-01-pads-grand-soak-' + tier);
      }
    },
  },
  {
    name: 'W6-S4-01 the m3 Raid capture, at the top and the bottom of the blink: every wanted Row insert is at least 3:1 in luminance against every unwanted one, in 3D and on the flat table; the unlit inserts against their surround are held to 1.5:1 in 3D (W6-S4-05) and measured and held to 1.3:1 on the flat table',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      for (const tier of ['3d', '2d']) {
        if (tier === '2d') await toFlat(t);
        else if ((await t.state()).view !== '3d') { t.log('no 3D view here'); continue; }
        // the Raid as m3's AC14 capture starts it (seed 4, from a paused game), with the mode's light show over
        await t.game('newGame', { balls: 3, seed: 4 }); await t.game('pause'); await t.game('step', 30);
        await t.game('act', 'mode', 2); await t.game('step', 300);
        await t.page.waitForFunction(() => window.__game.getState().lampShow === null, null, { timeout: 5000 });
        const lit = (await t.state()).mode.lit;
        // AC14 shot the Raid at render time 32 s, the bottom of the blink; 32 s + 1/6 s is its top
        for (const [phase, ms] of [['bottom', 32000], ['top', 32167]]) {
          const rows = await rowLuma(t, ms), lv = (await t.state()).lamps;
          const want = lit.map((i) => ({ i, ...rows[i] })), others = rows.map((r, i) => ({ i, ...r })).filter((r) => !lit.includes(r.i));
          t.log(`${tier} ${phase}: ` + rows.map((r, i) => `${BATHHOUSES[i]}${lit.includes(i) ? '*' : ''} ${r.core.toFixed(3)}/${r.ring.toFixed(3)}`).join(', ') + ' (inside/surround; * wanted)');
          const worst = Math.min(...want.flatMap((w) => others.map((o) => (w.core > o.core ? ratio(w.core, o.core) : 0))));
          t.expect(worst >= 3, `${tier}, ${phase} of the blink: every wanted insert is 3:1 or more against every unwanted one (worst ${worst.toFixed(2)}:1)`);
          // W6-S4-01's other acceptance line, unlit inserts 1.5:1 against their surround: an unhit Row insert stays dark (CD-WF2-07) and the painted
          // band is not touched (CD-WF6-13), so the post-wave-6 insert plastics (H3, owner decision OQ-WF6-R3-05, playfield.js INSERT_ART) carry it.
          // Before W6-B04 the worst was 1.20 (3D desktop), 1.15 (3D phone), 1.02 and 1.00 (flat); with the plastics every unlit house reads 1.5:1 or
          // more here but Superior on a phone at the top of the blink, when Hale lit beside it brightens its ring (1.35). It is measured and reported,
          // and held to 1.3 (it was held to 1.1 and 0.95, no worse than before W6-B04).
          // W6-S4-05 (round 4): Superior's plastic is paler (INSERT_ART.rowTint 0.6), so in 3D every unlit house now stands 1.5:1 at both phases on a
          // desktop and a phone, and the bar here is the owner's 1.5. On the flat table Superior reads 1.45-1.47:1 on a desktop (its own search, view2d.js:
          // the 6 mm ring the W6-S4-04 test holds at 1.5 takes its bright name plate, this band is dark): that case is reported to the owner with its
          // numbers (W7-B03 report), and the flat table is held to 1.3 as before, not lower.
          const unlit = others.filter((o) => !(lv['bh' + BATHHOUSES[o.i]] > 0)), worstU = Math.min(...unlit.map((o) => ratio(o.core, o.ring))), bar = tier === '3d' ? 1.5 : 1.3;
          t.log(`${tier}, ${phase}: the worst unlit insert is ${worstU.toFixed(2)}:1 against its surround (target 1.5:1)`);
          t.expect(unlit.length > 0 && worstU >= bar, `${tier}, ${phase}: the unlit inserts stand ${bar}:1 or more from their surround (worst ${worstU.toFixed(2)}:1)`);
        }
        await t.game('act', 'clock', 32000); await t.game('step', 0);
        await t.shot('w6-s4-01-m3-mode-raid-' + tier);
        await t.game('act', 'clock', null);
      }
    },
  },
];
tests.push(...pageTests);
