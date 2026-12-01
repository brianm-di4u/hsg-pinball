// Pipeline wave 2, batch W2-B08: core loop rules (W1-S2-02 a mode and a multiball at once; W1-S2-03 the shots' geometry).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, modeLeft, WIZARD } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, MYSTERY_PULSE, CALM, IDLE_ARROW } from '../src/js/sim/lamps.js';
import { AIM } from '../src/js/sim/bot.js';
import { createWorld, addBall, step as simStep } from '../src/js/sim/physics.js';
import { aimWindows } from '../tools/shot-map.mjs';
import { WINDOW_FLOORS as FLOORS, HOUSE_FLOOR, trackedLine } from '../tools/balance.mjs';

const T = compileTable(spec);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b08', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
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
let aimCache = null;
const aim = () => (aimCache ||= aimWindows());   // tools/shot-map.mjs --aim, measured on this table (a few seconds)
const width = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0);
// W6-S6-04 (3): the WF-1 section 5 / 7.2 shot-window floors (wf-6 CONTRACT section 4), asserted as minimums, never pinned (CD-WF6-10). A miss stays red
// until the geometry widens the lane or the owner puts it on the keep list. FLOORS ([shot, feed, flippers (the widest of them counts), floor, why]) and
// HOUSE_FLOOR (0.03 for each bathhouse, on at least one roll or cradle feed of either flipper) live in tools/balance.mjs (WINDOW_FLOORS), which --check
// and --targets measure too. W5-B04 (ruling 79): a floor on the owner's list (tools/balance.mjs OWNER_TRACKED: the lock window and the Superior, Hale,
// Ozark and Lamar windows, OQ-WF6-R2-05) is measured and reported with its decision id here, not failed; every other floor stays strict.
// the keep list: lanes WF-1 section 5 keeps as they are ("strictly preserving wide Central Ave orbit [0.78, 0.90], Vapors [0.55, 0.59]"), with the windows it recorded
const KEEP = { orbit: [['cradle', 'R', [0.78, 0.9]], ['roll', 'R', [0.83, 0.91]]], vapors: [['roll', 'R', [0.55, 0.59]], ['cradle', 'R', [0.53, 0.57]]] };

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
      const other = BATHHOUSES.findIndex((_, k) => !G.mode.lit.includes(k)); G.mb.hit[other] = 1;   // a house the mode does not want (two are lit since W1-S2-06)
      t.equal(peak(G, 'bh' + BATHHOUSES[other]), 0.25, 'a house only the multiball has taken steps back as before');
      // a mode alone: when Mystery is unlit arrowVapors rests at IDLE_ARROW (W6-S3-02); once earned (mysteryLit), it breathes slowly under the mode's shots
      G = inPlay(33); api.startMode(G, MODE.coaster); run(G, 2.4); G.lampShow = null;
      t.equal([least(G, 'arrowVapors'), peak(G, 'arrowVapors')], [IDLE_ARROW, IDLE_ARROW], 'unlit Mystery keeps arrowVapors at idle');
      G.f.mysteryLit = true;
      const P = MYSTERY_PULSE;
      t.expect(Math.abs(peak(G, 'arrowVapors') - P.hi) < 1e-6 && Math.abs(least(G, 'arrowVapors') - P.lo) < 1e-6, 'lit Mystery breathes from ' + least(G, 'arrowVapors').toFixed(2) + ' to ' + peak(G, 'arrowVapors').toFixed(2));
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
      t.equal(b, 'RAMP JP LIT', 'then the multiball, with what it pays now (it was its name, ARLINGTON MULTIBALL, before W1-S3-01)');
      await t.waitFrames(3);
      const side = await t.page.evaluate(() => document.querySelector('#modeline').textContent);
      t.expect(/Tower/.test(side) && /Arlington/.test(side), 'the side line names both: ' + side);
      await t.game('act', 'clock', null);
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S2-03
  {
    name: 'W1-S2-03 the Arlington lock is a shot to aim at: from the cradle 0.03 wide on each flipper (it was 0.02), and now from the roll and a drop too; the orbit and Vapors keep the windows WF-1 keeps (no narrower, over the same bat position)',
    node: true,
    async run(t) {
      const A = aim();
      for (const side of ['L', 'R']) {
        t.expect(width(A.cradle[side].lock) >= 0.03, side + ' cradle: lock ' + JSON.stringify(A.cradle[side].lock));
        t.expect(width(A.roll[side].lock) >= 0.02, side + ' roll: lock ' + JSON.stringify(A.roll[side].lock));
        t.expect(width(A.drop[side].lock) >= 0.04, side + ' drop: lock ' + JSON.stringify(A.drop[side].lock));
      }
      // what the finding says must not move. W6-S6-04 (CD-WF6-10): the equality pins became the keep list's minimums (KEEP): each window is at least
      // as wide as WF-1 recorded it and still covers its middle. The ramp's pin ([0.65, 0.7], 0.05 wide, under the 0.06 floor) is the floor test below.
      for (const [shot, feeds] of Object.entries(KEEP)) for (const [mode, side, was] of feeds) {
        const w = A[mode][side][shot], mid = (was[0] + was[1]) / 2;
        t.expect(width(w) >= width(was) && w[0] <= mid && w[1] >= mid, `${shot} ${mode} ${side}: ${JSON.stringify(w)}, kept at ${JSON.stringify(was)} (at least ${width(was)} wide, over ${mid.toFixed(3)})`);
      }
    },
  },
  {
    name: 'W6-S6-04 the WF-1 shot-window floors are minimums: every major lane 0.06 wide on its intended feed (the ramp 0.04 on the left cradle), every bathhouse 0.03 on a feed the bot aims from; the orbit and Vapors are on the keep list; the owner-tracked floors (lock, Superior, Hale, Ozark, Lamar; OQ-WF6-R2-05) are reported, not failed',
    node: true,
    async run(t) {
      const A = aim();
      // an owner-tracked floor is still measured: its miss is logged with its decision id (and npm run balance:targets fails on it), not failed here
      const hold = (line, ok, msg) => { const o = trackedLine({ window: line }); if (o) t.log(`${ok ? 'meets its floor' : 'owner-tracked (' + o.decision + ')'}: ${msg}`); else t.expect(ok, msg); };
      for (const [shot, mode, sides, min, why] of FLOORS) {
        const best = Math.max(...[...sides].map((s) => width(A[mode][s][shot])));
        hold(shot + ' ' + mode, best >= min, `${shot} ${mode} ${sides}: widest ${best} (${[...sides].map((s) => s + ' ' + JSON.stringify(A[mode][s][shot] || null)).join(', ')}), floor ${min} (${why})`);
      }
      for (const house of BATHHOUSES) {
        const feeds = ['roll', 'cradle'].flatMap((mode) => ['L', 'R'].map((s) => [mode + ' ' + s, A[mode][s]['bh' + house]])).filter(([, w]) => w);
        const best = Math.max(0, ...feeds.map(([, w]) => width(w)));
        hold('bh' + house, best >= HOUSE_FLOOR, `${house}: widest ${best} (${feeds.map(([k, w]) => k + ' ' + JSON.stringify(w)).join(', ') || 'no window'}), floor ${HOUSE_FLOOR}`);
      }
      // a lane under the floor on purpose is on the keep list, and nothing else is
      t.equal(Object.keys(KEEP).sort(), ['orbit', 'vapors'], 'the keep list is WF-1 section 5\'s: the orbit and the Vapors');
      t.equal([...new Set(FLOORS.map(([s]) => s))].sort(), ['lock', 'ramp', 'reserve'], 'every other major lane has a floor');
    },
  },
  {
    name: 'W1-S2-03 the bot aims with this table: every number in AIM is the middle of the window the shot map measures for that shot',
    node: true,
    async run(t) {
      const A = aim(), want = {};
      for (const mode of ['roll', 'cradle']) for (const side of ['L', 'R']) {
        const o = {}, bh = {};
        for (const [k, [a, b]] of Object.entries(A[mode][side])) { const v = +((a + b) / 2).toFixed(3); if (k.startsWith('bh')) bh[k.slice(2)] = v; else o[k] = v; }
        (want[mode] ||= {})[side] = { ...o, bh };
      }
      const sorted = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
      t.equal(sorted(AIM), sorted(want), 'AIM is the shot map');
      t.equal([AIM.cradle.L.lock, AIM.cradle.R.lock, AIM.roll.L.lock, AIM.roll.R.lock].every((v) => v > 0), true, 'and it aims the lock from both flippers, rolling and cradled');
    },
  },
  {
    name: 'W1-S2-03 no ball rests in or behind the flared mouth of the lock: dropped all over it, still or drifting, each is off it in under 3 s',
    node: true,
    async run(t) {
      let worst = 0, n = 0;
      for (let x = 196; x <= 289; x += 3.1) for (let y = 700; y <= 750; y += 6.3) for (const vx of [0, 40, -40]) {
        const w = createWorld(T);
        if (T.segs.some((s) => { const ux = s.bx - s.ax, uy = s.by - s.ay, L2 = ux * ux + uy * uy, u = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / L2)); return Math.hypot(x - s.ax - ux * u, y - s.ay - uy * u) < s.r + 14; }) || T.circles.some((c) => Math.hypot(x - c.x, y - c.y) < c.r + 14)) continue;
        const b = addBall(w, x, y, vx, 0); let rest = 0;
        for (let k = 0; k < 120 * 4 && !b.held && b.y > 660; k++) { simStep(w); rest = Math.max(rest, b.still); }
        n++; worst = Math.max(worst, rest);
        t.expect(rest < 3, `at ${x.toFixed(1)}, ${y.toFixed(1)} (${vx}) a ball lay still ${rest.toFixed(2)} s`);
      }
      t.expect(n > 150, 'balls dropped: ' + n + ', longest still ' + worst.toFixed(2) + ' s');
    },
  },
  {
    name: 'W1-S2-03 in the game: the gold posts stand at the flared mouth of the lock and nothing stands in its lane',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      const count = (lo, hi) => t.game('solidPoints', lo, hi);
      for (const n of ['lockPostL', 'lockPostR']) { const c = T.circles.find((q) => q.name === n); t.expect(await count([c.x - 5, c.y - 5, 16], [c.x + 5, c.y + 5, 24]) > 20, n + ' has its gold post at ' + c.x + ', ' + c.y); }
      t.equal(await count([228, 706, -1], [257, 723, 26]), 0, 'nothing in the lock lane');
      await shot(t, 'w1-s2-03-play');
      await t.game('act', 'camera', { x: 242, y: 715, dist: 260, pitch: 0.6, yaw: 0 }); await t.waitFrames(3); await shot(t, 'w1-s2-03-close-lock');
    },
  },
];
