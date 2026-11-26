// Pipeline wave 2, batch W2-B01. W2-P-N05: a light show in play is a short, dim sweep under the live inserts: it lights no award that is not
// earned and no shot that is not wanted, and what is wanted is steady at full while it runs.
// W2-S2-10: each bathhouse's windows go with its own insert, the last two houses breathe, the Arlington has a lantern a lock, a ramp that lights
// the lock sends a light to it, and the heat, the Fifth Season and the plunger's pull are labelled where they are.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, mystery, MODES, SHOW_SECS } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, showStates, SHOW, chaseStates, chasePath, CHASE, ROW_HINT, CALM } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale } from '../src/js/sim/labels.js';
import { SKILL_LANES } from '../src/js/sim/physics.js';
import { paintPlayfield, paintPullScale, PULL_SCALE } from '../src/js/gfx/playfield.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec), L = buildLamps();
const SHOWS = ['attract', 'multiball', 'wizard', 'jackpot', 'skill', 'eb', 'mode', 'row', 'spa', 'boil'];
const ARROWS = L.filter((l) => l.shape === 'arrow').map((l) => l.name);
const game = (seed = 3) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); for (let i = 0; i < 60; i++) tick(G); G.ball.inLane = false; G.lampShow = null; return G; };
// every state with something to aim at, made with the rules' own calls; `want`: what the player is to shoot there, worked out from the rules and not from the lamps
const houses = (G) => G.mode.lit.map((i) => 'bh' + BATHHOUSES[i]);
const MODE_SHOTS = { soak: houses, raid: houses, derby: () => ['arrowRamp', 'arrowOrbit', 'arrowReserve'], tower: () => ['arrowRamp'], tub: () => ['arrowRamp', 'arrowOrbit', 'arrowReserve'], coaster: () => ['arrowOrbit'] };
function situations() {
  const S = [], add = (name, want, fn = () => {}) => { const G = game(); fn(G); G.lampShow = null; S.push({ name, G, want: want(G) }); };
  add('open play', () => ['arrowVapors']);
  add('the lock lit', () => ['arrowLock', 'arrowVapors'], (G) => { G.f.lockLit = true; G.f.locks = 1; });
  add('a skill shot offered', () => ['laneP', 'arrowVapors'], (G) => { G.ball.inLane = true; G.ball.skillLane = 1; });
  add('awards lit', () => ['extraBall', 'wizard', 'grandSoak', 'arrowVapors'], (G) => { G.f.ebLit = G.f.wizardLit = G.f.grandSoakLit = true; });
  MODES.forEach((m, i) => add('mode ' + m.id, (G) => [...MODE_SHOTS[m.id](G), 'mode' + i], (G) => api.startMode(G, i)));
  add('raid, the hurry-up', () => ['arrowVapors'], (G) => { api.startMode(G, MODES.findIndex((m) => m.id === 'raid')); G.mode.phase = 2; });
  add('Arlington, jackpot lit', () => ['arrowRamp'], (G) => { api.startArlington(G); G.mb.jackpotLit = true; });
  add('Arlington, jackpot to light', () => ['arrowOrbit', 'arrowReserve'], (G) => { api.startArlington(G); G.mb.jackpotLit = false; });
  add('Grand Soak', (G) => BATHHOUSES.filter((_, i) => !G.mb.hit[i]).map((b) => 'bh' + b), (G) => { api.startGrandSoak(G); G.mb.hit[2] = 1; });
  add('Grand Soak, super lit', () => ['arrowVapors'], (G) => { api.startGrandSoak(G); G.mb.superLit = true; });
  add('Valley of the Vapors', () => ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowVapors', 'wizard'], (G) => api.startValley(G));
  return S;
}
const TIMES = Array.from({ length: 480 }, (_, i) => i / 120);   // 4 s, 120 moments a second
const sample = (G, pick) => { const out = {}; for (const tt of TIMES) { const s = lampStates(G, L, tt); for (const k in s) out[k] = k in out ? pick(out[k], s[k]) : s[k]; } return out; };
const peaks = (G) => sample(G, Math.max), floors = (G) => sample(G, Math.min);
const withShow = (G, name) => { G.lampShow = { name, until: G.t + 3 }; return G; };
const EPS = 1e-9;
const hit = (G, sw, type = 'hit') => { G.w.events.push({ t: type, sw: G.T.sw[sw], speed: 1000, dir: 1, ball: (G.w.balls[0] || {}).id, x: 242 }); };
const ramp = (G, n = 1) => { for (let i = 0; i < n; i++) { hit(G, 'rampMade'); tick(G); tick(G); } };
// a stand-in for the page's canvas in a node test: it keeps every call, with the colours in force
function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    const get = (o, k) => {
      if (k in o) return o[k];
      if (/^create.*Gradient$/.test(String(k))) return () => ({ addColorStop() {} });
      if (k === 'measureText') return (q) => ({ width: q.length * 5 });
      return (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle }); };
    };
    return new Proxy(st, { get, set: (o, k, v) => { o[k] = v; return true; } });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, done() { delete globalThis.document; } };
}

// a game in the page held still, its ball waiting in the shooter lane (a loose one would drain), the opening over
async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
}
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b01', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
// how bright the 3D view draws each insert at a moment of the render clock
const drawn = (t, names, ms) => t.page.evaluate(([ns, at]) => { const g = window.__game; g.act('clock', at); g.step(0); return Object.fromEntries(ns.map((n) => [n, g.act('lampLevel', n)])); }, [names, ms]);

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-P-N05
  {
    name: 'W2-P-N05 no show, in any state of the table, lights an award, a shot or a mode past what the rules light',
    node: true,
    async run(t) {
      const bad = [];
      for (const { name, G } of situations()) {
        const plain = peaks(G);
        for (const sh of SHOWS) {
          const p = peaks(withShow(G, sh));
          for (const l of L) {
            const most = SHOW.groups.includes(l.group) ? Math.max(plain[l.name], 0.45) : plain[l.name];
            if (p[l.name] > most + EPS) bad.push(name + ' / ' + sh + ': ' + l.name + ' ' + p[l.name].toFixed(2) + ', at most ' + most.toFixed(2));
          }
        }
      }
      t.equal(bad.slice(0, 8), [], bad.length + ' inserts lit that nothing earned');
      // the ones the finding names are never swept, and no arrow, star or multiplier is
      for (const n of ['extraBall', 'wizard', 'grandSoak', 'bonus2x', 'bonus5x', 'mode0', 'shootAgain', 'lockLamp0', ...ARROWS]) t.expect(!SHOW.groups.includes(L.find((l) => l.name === n).group), n + ' may not be swept');
      t.expect(L.filter((l) => SHOW.groups.includes(l.group)).every((l) => ['circle', 'rect'].includes(l.shape)), 'only progress circles and target rectangles are');
    },
  },
  {
    name: 'W2-P-N05 while a show runs, what the player is to shoot is at full at every moment, and nothing is dimmer than its usual least',
    node: true,
    async run(t) {
      for (const { name, G, want } of situations()) {
        const least = floors(G);
        for (const sh of SHOWS) {
          withShow(G, sh);
          const f = floors(G);
          t.equal(want.filter((n) => f[n] !== 1), [], name + ' / ' + sh + ': wanted, and not at full throughout');
          t.equal(L.filter((l) => f[l.name] < least[l.name] - EPS).map((l) => l.name), [], name + ' / ' + sh + ': dimmer than without');
        }
        t.expect(want.some((n) => least[n] < 1), name + ': something wanted blinks when no show runs (so the check above can fail)');
      }
    },
  },
  {
    name: 'W2-P-N05 a show still sweeps: every pattern moves ambient inserts in open play, up to 0.45; the Row and the lanes stand out of it while they are the target',
    node: true,
    async run(t) {
      for (const sh of SHOWS) {
        const G = withShow(game(), sh), p = peaks(G);
        const lit = L.filter((l) => SHOW.groups.includes(l.group) && p[l.name] > 0.3);
        t.expect(lit.length >= 15, sh + ': inserts swept: ' + lit.length);
        t.expect(Math.max(...lit.map((l) => p[l.name])) <= 0.45 + EPS, sh + ': at 0.45 or less');
        t.expect(floors(G).temp4 < p.temp4, sh + ': and they move');
      }
      for (const { name, G } of situations()) {
        const plain = peaks(G), p = peaks(withShow(G, 'mode'));
        if (/soak/i.test(name) || name === 'mode raid') for (const l of L) if (l.group === 'row') t.equal(p[l.name], plain[l.name], name + ': no house is lit that is not wanted: ' + l.name);
        if (/skill/.test(name)) t.equal([p.laneS, p.laneA], [0, 0], name + ': the other lanes stay dark');
      }
      // the title and the card after a game keep the whole show
      const G = game(); G.scene = 'attract';
      const full = lampStates(G, L, 1.3);
      t.equal(full, showStates({ lampShow: { name: 'attract' } }, L, 1.3), 'the title sweeps every insert, as before');
      G.scene = 'over'; withShow(G, 'attract'); t.equal(lampStates(G, L, 1.3), full, 'and so does the end of a game');
    },
  },
  {
    name: 'W2-P-N05 every show the rules start in play is over 0.7 s later',
    node: true,
    async run(t) {
      const starts = {
        mode: (G) => api.startMode(G, 1),
        'multiball (Arlington)': (G) => api.startArlington(G),
        'multiball (Grand Soak)': (G) => api.startGrandSoak(G),
        wizard: (G) => api.startValley(G),
        row: (G) => { G.f.row = [1, 1, 1, 1, 1, 1, 1, 0]; hit(G, 'bhLamar'); },
        boil: (G) => { G.f.springTemp = 143; hit(G, 'bumper1', 'bumper'); },
        spa: (G) => { G.f.spa = [1, 1, 0]; hit(G, 'laneA'); },
        skill: (G) => { G.ball.skillLane = 1; G.ball.skillUntil = G.t + 5; hit(G, 'laneP'); },
        jackpot: (G) => { api.startArlington(G); G.mb.jackpotLit = true; G.lampShow = null; hit(G, 'rampMade'); },
      };
      for (const [name, go] of Object.entries(starts)) {
        const G = game(); go(G);
        let on = null, n = 0;
        for (let i = 0; i < 400; i++) { tick(G); if (G.lampShow) { on ||= G.lampShow.name; n++; } else if (on) break; }
        t.expect(on && name.startsWith(on), name + ': its show started: ' + on);
        t.expect(n > 60 && n <= 0.7 * 120 + 2, name + ': ran ' + (n / 120).toFixed(2) + ' s');
      }
      t.equal(SHOW_SECS, 0.7, 'the limit');
      // the same when the ball ends under it: the bonus count does not keep it up
      const G = game(); api.startMode(G, 1); for (let i = 0; i < 12; i++) tick(G);
      for (const b of [...G.w.balls]) Object.assign(b, { x: 242, y: 20, px: 242, py: 20, vx: 0, vy: -500 });
      let n = 12, over = null; for (; n < 200 && G.lampShow; n++) { tick(G); if (G.scene === 'bonus') over ??= n; }
      t.expect(over && over < 80 && n <= 0.7 * 120 + 2, 'the ball ends ' + over + ' ticks in; the show is gone at ' + n);
    },
  },
  {
    name: 'W2-P-N05 in the game: Arlington Multiball and a mode start with their shots bright and the awards dark, in 3D as drawn and in 2D',
    async run(t) {
      const AWARDS = ['wizard', 'extraBall', 'grandSoak', 'bonus2x', 'bonus3x', 'bonus4x', 'bonus5x', 'mode3', 'mode4'];
      const SHOTS = ['arrowRamp', 'arrowOrbit', 'arrowReserve'], MOMENTS = [100, 190, 280, 370, 460, 550];
      await still(t);
      t.equal((await t.state()).view, '3d', 'the view');
      const rest = await drawn(t, AWARDS, 600000);   // nothing earned: how an unlit insert is drawn
      const dark = (d, what) => { for (const n of AWARDS) t.expect(d[n] <= rest[n] + 1e-6, what + ': ' + n + ' is drawn unlit: ' + d[n] + ', ' + rest[n] + ' at rest'); };
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 1);
      const s = await t.state();
      t.equal(s.lampShow, 'multiball', 'the show is on');
      const want = s.mb && s.mb.jackpotLit ? ['arrowRamp'] : ['arrowOrbit', 'arrowReserve'];
      for (const ms of MOMENTS) { const d = await drawn(t, [...AWARDS, ...SHOTS], 600000 + ms); dark(d, 'Arlington'); t.expect(want.every((n) => d[n] > 2), 'Arlington at ' + ms + ' ms: ' + want + ' drawn at full: ' + JSON.stringify(d)); }
      await shot(t, 'w2-p-n05-arlington');
      await still(t, 6);
      await t.game('act', 'mode', 1); await t.game('step', 1);
      t.equal((await t.state()).lampShow, 'mode', 'the show of a mode is on');
      for (const ms of MOMENTS) { const d = await drawn(t, [...AWARDS, ...SHOTS], 610000 + ms); dark(d, 'Derby'); t.expect(SHOTS.every((n) => d[n] > 2), 'Derby at ' + ms + ' ms: its three shots drawn at full'); }
      await shot(t, 'w2-p-n05-derby');
      await t.game('step', 90);
      t.equal((await t.state()).lampShow, null, 'over within three quarters of a second');
      await still(t, 6);
      await t.game('act', 'tier', '2d'); await t.waitFrames(4);
      await t.game('act', 'mode', 1); await t.game('step', 1);
      t.equal((await t.state()).view, '2d', 'the 2D table');
      await shot(t, 'w2-p-n05-2d');
      await t.game('act', 'clock', null);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S2-10
  {
    name: 'W2-S2-10 the Row: an unhit house is dark until two or one are left in open play; then it breathes at 0.12, 1.5 Hz or slower, and holds steady under reduced motion',
    node: true,
    async run(t) {
      const row = (left) => { const G = game(); G.f.row = G.f.row.map((_, i) => (i < 8 - left ? 1 : 0)); return G; };
      const name = (i) => 'bh' + BATHHOUSES[i], last = name(7);
      for (let left = 1; left <= 8; left++) {
        const G = row(left), p = peaks(G), f = floors(G);
        t.equal([p[name(0)], f[name(0)]], left < 8 ? [1, 1] : [0, 0], left + ' left: the first house');
        if (left > 2) { t.equal([p[last], lampStates(G, L, 0, true)[last]], [0, 0], left + ' left: an unhit house is dark, in both motions'); continue; }
        for (let i = 8 - left; i < 8; i++) t.expect(p[name(i)] <= 0.12 + EPS && p[name(i)] > 0.11 && f[name(i)] < 0.01, left + ' left: it breathes between 0 and 0.12: ' + f[name(i)].toFixed(3) + ' to ' + p[name(i)].toFixed(3));
        let ups = 0, was = null; for (const tt of TIMES) { const on = lampStates(G, L, tt)[last] > 0.06; if (was === false && on) ups++; was = on; }
        t.expect(ups >= 3 && ups <= 6, left + ' left: ' + ups + ' times in 4 s');
        t.equal(lampStates(G, L, 1, true)[last], 0.12, left + ' left: steady under reduced motion');
      }
      for (const [what, go] of [['a mode', (G) => api.startMode(G, 3)], ['Arlington', (G) => api.startArlington(G)]]) {
        const G = row(2); go(G); G.lampShow = null; t.equal([peaks(G)[name(6)], peaks(G)[last]], [0, 0], what + ': not open play, so dark');
      }
      // W1-S4-04 (2173a10) makes the unhit Row houses Valley shots (each feeds the pot, the last one lights the Super Collect), and a lit insert
      // marks a shot that counts, as in Grand Soak: so in the Valley they are lit like its other shots, not the open-play hint (W2-B22 follow-up)
      const V = row(2); api.startValley(V); V.lampShow = null;
      t.equal([peaks(V)[name(6)], peaks(V)[last], floors(V)[last], peaks(V)[name(0)]], [1, 1, 0.2, 1], 'Valley: the unhit houses blink as its shots, a hit house stays lit');
      t.equal([lampStates(V, L, 0, true)[last], lampStates(V, L, 1.3, true)[last]], [CALM.next, CALM.next], 'Valley: steady under reduced motion');
      V.mb.cooldown = true;
      t.equal([peaks(V)[name(6)], peaks(V)[last]], [0, 0], 'Valley cooldown: no longer shots, so dark');
      t.equal([ROW_HINT.houses, ROW_HINT.level], [2, 0.12], 'the contract');
    },
  },
  {
    name: 'W2-S2-10 a ramp that lights a lock runs a light from the tower to the lock arrow, once, in 0.7 s; nothing else does, and not under reduced motion',
    node: true,
    async run(t) {
      // stackable locks, one ramp each since W2-B22 (ruling 30; W1-S2-01's ladder was 1/2/3), and lock 1 lit from the game's start (OQ-WF7-W2-01):
      // ramps 1 and 2 light locks 2 and 3, later ramps none
      let G = game();
      t.equal([G.f.locksLit, chaseStates(G)], [1, null], 'a game starts with lock 1 lit, and no chase');
      hit(G, 'rampMade'); tick(G);
      t.equal([G.f.locksLit, G.f.lockLit], [2, true], 'first ramp lights lock 2');
      const best = Array(CHASE.dots).fill(0), when = [], dark = 0.1;   // at 0.1 s of the render clock a slow blink is in its dark half
      let n = 0, tower = 0, lock = 0;
      for (let c; (c = chaseStates(G)) && n < 200; n++) {
        G.lampShow = null;
        c.forEach((v, i) => { if (v > best[i]) { best[i] = v; when[i] = n; } });
        const s = lampStates(G, L, dark), q = lampStates({ ...G, lockChase: null }, L, dark);
        t.equal(L.filter((l) => s[l.name] < q[l.name]).map((l) => l.name), [], 'dimmer for it');
        t.equal(L.filter((l) => s[l.name] !== q[l.name] && l.name !== 'tower2' && l.name !== 'arrowLock').map((l) => l.name), [], 'touched, beside its two ends');
        if (s.tower2 > 0.9) tower ||= n + 1;
        if (s.arrowLock > 0.9) lock ||= n + 1;
        tick(G);
      }
      t.expect(n >= 80 && n <= 86, 'it lasts 0.7 s: ' + (n / 120).toFixed(2));
      t.expect(best.every((v) => v > 0.9) && when.every((v, i) => !i || v > when[i - 1]), 'each dot lights in turn: ' + when);
      t.expect(tower > 0 && lock > tower + 30, 'from the tower insert (' + tower + ') to the lock arrow (' + lock + ')');
      hit(G, 'rampMade'); tick(G);
      t.expect(G.f.locksLit === 3 && chaseStates(G) !== null, 'second ramp lights lock 3, with its own chase');
      for (let i = 0; i < 120; i++) tick(G);   // let the chase expire
      t.equal(G.f.locksLit, 3, 'lock 1 and two ramps bank all three locks');
      ramp(G, 3);
      t.expect(chaseStates(G) === null && G.f.locksLit === 3, 'three more ramps with all three locks already banked: none');
      const path = chasePath(L), at = (q) => { const l = L.find((w) => w.name === q); return [l.x, l.y]; };
      t.equal([path.length, path[0], path[path.length - 1]], [CHASE.dots, at('tower2'), at('arrowLock')], 'the way lies between the two');
      G = game(); mystery(G, 'lock');
      t.expect(G.f.lockLit && chaseStates(G) === null, 'the Mystery award lights it without a ramp: none');
      G = game(); api.startArlington(G); ramp(G, 3); t.equal(chaseStates(G), null, 'in a multiball a ramp lights no lock: none');
      G = game(); ramp(G, 1); t.expect(chaseStates(G) && chaseStates(G, true) === null, 'reduced motion: none');
      newGame(G, { balls: 3, seed: 3 }); t.equal(chaseStates(G), null, 'a new game starts without it');
    },
  },
  {
    name: 'W2-S2-10 the labels: FIFTH SEASON beside its three inserts inside the lane, 143°F BOIL above the top heat insert, at every size they are drawn',
    node: true,
    async run(t) {
      const labels = allLabels(L), find = (q) => labels.find((l) => l.text === q), lamp = (q) => L.find((l) => l.name === q);
      for (const css of [10, 0.72, 0.55]) {
        const five = find('FIFTH SEASON'), b = labelBox(five, labelScale(css, five.size, five.cap));   // printed along the lane: hh is its width across it
        t.expect(b.x - b.hh > 14 && b.x + b.hh < lamp('fifth1').x - lamp('fifth1').size, css + ': between the rail and the inserts');
        t.expect(Math.abs(b.y - lamp('fifth1').y) < 2 && b.y + b.hw < 690, css + ': centred on them, clear of the spinner');
        const boil = find('143°F BOIL'), c = labelBox(boil, labelScale(css, boil.size, boil.cap));
        t.expect(Math.abs(c.x - lamp('temp4').x) < 6 && c.y - c.hh > lamp('temp4').y + 14 && c.y < lamp('temp4').y + 32, css + ': a cap over the thermometer');
      }
    },
  },
  {
    name: 'W2-S2-10 the paint: a brass tube and bulb round the five heat inserts, and A, P and S at the pulls that reach their lanes, A nearest the resting tip',
    node: true,
    async run(t) {
      const f = fakeCanvas();
      try {
        paintPlayfield(T, L, {}, 2);
        const bulb = f.calls.findIndex((c) => c.k === 'arc' && c.fill === '#a9432c');
        const brass = f.calls.slice(0, bulb + 1).filter((c) => c.stroke === '#d4af37' && ['arc', 'moveTo', 'lineTo'].includes(c.k)), temps = L.filter((l) => l.group === 'temp');
        t.expect(brass.length >= 5, 'brass is drawn');
        const X = (x) => x * 2, Y = (y) => (T.height - y) * 2, xs = brass.filter((c) => c.k !== 'arc').map((c) => c.a[0]), ys = brass.map((c) => c.a[1]);
        for (const l of temps) t.expect(Math.min(...xs) < X(l.x - l.size) && Math.max(...xs) > X(l.x + l.size) && Math.min(...ys) < Y(l.y + 3) && Math.max(...ys) > Y(l.y - 3), l.name + ' is inside the tube');
        t.expect(bulb >= 0 && f.calls[bulb].a[1] > Y(temps[0].y - 6), 'a red bulb at its foot');
        f.calls.length = 0;
        const k = 10, cv = paintPullScale(T, k), p = T.plunger;
        t.equal([cv.width, cv.height], [Math.round((PULL_SCALE.x1 - PULL_SCALE.x0) * k), p.maxPull * k], 'as tall as the whole pull');
        const letters = f.calls.filter((c) => c.k === 'fillText').map((c) => [c.a[0], c.a[2] / k / p.maxPull]).sort((a, b) => a[1] - b[1]);
        t.equal(letters.map((q) => q[0]).join(''), 'APS', 'from the resting tip: A, P, S (the order on Launch)');
        for (const [ch, at] of letters) { const [lo, hi] = SKILL_LANES['SPA'.indexOf(ch)]; t.expect(Math.abs(at - (lo + hi) / 2) < 0.005, ch + ' at the middle of its band: ' + at.toFixed(3)); }
        const ends = f.calls.filter((c) => c.k === 'moveTo' || c.k === 'lineTo').map((c) => +(c.a[1] / k / p.maxPull).toFixed(3));
        t.equal([...new Set(ends)].sort(), [...new Set(SKILL_LANES.flat())].sort(), 'brackets from the first pull to the last of each band');
      } finally { f.done(); }
    },
  },
  {
    name: 'W2-S2-10 in the game: each of the eight houses lights its own windows with its insert, and pulses while it is the target',
    async run(t) {
      await still(t);
      const houses = (ms) => t.page.evaluate((at) => { const g = window.__game; g.act('clock', at); g.step(0); const s = g.landmarkInfo(); return Object.fromEntries(Object.keys(s.houses).map((k) => [k, [...s.houses[k], 4 * s.roofs[k]]])); }, ms);   // its windows, and last the glow over its roof (times 4: 0.8 lit)
      await t.game('setState', { features: { row: [1, 0, 1, 0, 0, 1, 0, 0] } });
      let h = await houses(600000);
      t.equal(Object.keys(h).sort(), BATHHOUSES.map((b) => 'bh' + b).sort(), 'the houses');
      BATHHOUSES.forEach((b, i) => { const v = h['bh' + b], on = [0, 2, 5].includes(i); t.expect(v.length > 1 && (on ? Math.min(...v) > 1.9 : Math.max(...v) < 0.25), b + (on ? ' is lit: ' : ' stands by: ') + v.map((q) => q.toFixed(2))); });
      await shot(t, 'w2-s2-10-row');
      await t.game('act', 'mode', 0); await t.game('step', 100); await t.game('setState', { features: { row: [0, 0, 0, 0, 0, 0, 0, 0] } });
      t.equal((await t.state()).lampShow, null, 'the show of the mode is over');
      const levels = {};
      for (let i = 0; i < 12; i++) { h = await houses(601000 + i * 83); for (const k in h) (levels[k] ||= []).push(h[k]); }
      const top = (a) => Math.max(...a.map((v) => Math.min(...v))), low = (a) => Math.min(...a.map((v) => Math.max(...v)));
      // W1-S2-06: Soak lights two neighbouring houses, steady while they stay (they blink only in their last second); it was one house, pulsing
      const wanted = (await t.state()).mode.lit.map((i) => 'bh' + BATHHOUSES[i]);
      const pulsing = Object.keys(levels).filter((k) => top(levels[k]) > 1.9);   // every window and the roof together
      t.equal(pulsing.sort(), [...wanted].sort(), 'Bathhouse Soak: the two houses wanted are lit: ' + pulsing);
      t.expect(wanted.every((k) => low(levels[k]) > 1.9), 'and steady while the pair stays');
      for (const k of Object.keys(levels)) if (!pulsing.includes(k)) t.expect(Math.max(...levels[k].flat()) < 0.25, k + ' stands by');
      await t.game('applySettings', { motion: 'reduced' });
      const a = await houses(602000), b = await houses(602500), c = await houses(602790);
      t.equal([a, b], [b, c], 'reduced motion: every window holds still');
      t.expect(Math.min(...a[pulsing[0]]) > 1.9, 'and the wanted one is lit');
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W2-S2-10 in the game: the Arlington lights a roof lantern a lock and a wash that steps with them, and both pulse in Arlington Multiball (steady under reduced motion)',
    async run(t) {
      await still(t);
      const settle = async () => { await t.page.evaluate(() => { window.__w2 = { last: -1, n: 0 }; }); await t.page.waitForFunction(() => { const w = window.__game.landmarkInfo().wash, q = window.__w2; q.n = Math.abs(w - q.last) < 1e-4 ? q.n + 1 : 0; q.last = w; return q.n > 8; }, null, { timeout: 15000 }); };
      const wash = [];
      for (const locks of [0, 1, 2]) {
        await t.game('setState', { features: { locks, lockLit: false } }); await settle();
        const s = await t.game('landmarkInfo'); wash.push(s.wash);
        t.equal(s.lanterns.map((v) => v > 1), [locks > 0, locks > 1, false], locks + ' locked: lanterns lit');
        await shot(t, 'w2-s2-10-locks-' + locks);
      }
      t.expect(wash[0] < 0.01 && wash[1] > 0.15 && wash[2] > wash[1] + 0.1, 'the wash steps up: ' + wash.map((v) => v.toFixed(2)));
      await t.game('setState', { features: { locks: 0 } });
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 120);
      await t.page.waitForFunction(() => window.__game.landmarkInfo().wash > 0.65, null, { timeout: 15000 });   // eased up to it: the beat of the pulse takes it from 0.44 to 1.0 of its strength
      const at = (ms) => t.page.evaluate((q) => { const g = window.__game; g.act('clock', q); g.step(0); return g.landmarkInfo(); }, ms);
      await at(700000); await t.waitFrames(60);
      const seen = []; for (let i = 0; i < 14; i++) seen.push(await at(701000 + i * 60));
      const top = seen.map((s) => s.wash), lan = seen.map((s) => s.lanterns[2]);
      t.expect(Math.max(...top) > wash[2] + 0.1 && Math.max(...top) - Math.min(...top) > 0.2, 'the wash pulses: ' + Math.min(...top).toFixed(2) + ' to ' + Math.max(...top).toFixed(2));
      t.expect(Math.min(...lan) > 0.7 && Math.max(...lan) - Math.min(...lan) > 0.5, 'and all three lanterns: ' + Math.min(...lan).toFixed(2) + ' to ' + Math.max(...lan).toFixed(2));
      await shot(t, 'w2-s2-10-arlington');
      await t.game('applySettings', { motion: 'reduced' });
      const calm = []; for (const ms of [710000, 711000, 711210, 711430]) { const s = await at(ms); calm.push([+s.wash.toFixed(6), s.lanterns]); }
      t.equal(calm[1], calm[2], 'reduced motion: steady'); t.equal(calm[2], calm[3], 'reduced motion: still steady');
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W2-S2-10 in the game: the chase is drawn while it runs, in 3D and in 2D, and the letters of the pull stand level with the tip wherever the camera is',
    async run(t) {
      await still(t);
      const ramps = async () => { for (let i = 0; i < 3; i++) { await t.game('act', 'switch', 'rampMade'); await t.game('step', 1); } };
      t.equal((await t.game('landmarkInfo')).chase, null, 'no chase at rest');
      await ramps(); await t.game('step', 40);
      const c = (await t.game('landmarkInfo')).chase;
      t.expect(c && Math.max(...c) > 0.9 && Math.min(...c) === 0, 'part of the way is lit: ' + (c || []).map((v) => v.toFixed(2)));
      await shot(t, 'w2-s2-10-chase');
      await t.game('step', 60); t.equal((await t.game('landmarkInfo')).chase, null, 'and dark again');
      // the middle of each band, drawn on the floor, is level on screen with the tip drawn back that far
      const off = () => t.page.evaluate((lanes) => { const g = window.__game, top = g.landmarkInfo().pullScale + 25; return lanes.map(([lo, hi]) => { const f = (lo + hi) / 2; return Math.abs(g.viewScreen(498, top - f * 50, 0)[1] - g.viewScreen(498, 90 - f * 50, 14)[1]); }); }, SKILL_LANES);
      for (const [width, height] of t.viewport === 'desktop' ? [[1280, 800], [1920, 1080]] : [[390, 844], [844, 390], [320, 568]]) {
        await t.page.setViewportSize({ width, height }); await t.waitFrames(6);
        const px = await off(); t.expect(Math.max(...px) < 1, width + 'x' + height + ': px between each letter and the tip: ' + px.map((v) => v.toFixed(2)));
      }
      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height }); await t.waitFrames(6);
      await t.game('newGame', { seed: 7 }); await t.game('pause'); await t.game('step', 60); await t.waitFrames(6); await shot(t, 'w2-s2-10-lane');
      await still(t, 8); await t.game('act', 'tier', '2d'); await t.waitFrames(4);
      t.equal((await t.state()).view, '2d', 'the 2D table');
      const gold = () => t.page.evaluate(([mx, my]) => { const g = window.__game, [x, y] = g.viewScreen(mx, my), q = document.querySelector('#c2d'), k = q.width / q.getBoundingClientRect().width, d = q.getContext('2d').getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data; return d[0] + d[1] - d[2]; }, chasePath(L)[4]);
      await ramps();
      const before = await gold(); await t.game('step', 45); const lit = await gold();
      t.expect(lit > before + 60, '2D: the middle of the way turns gold: ' + before + ' to ' + lit);
    },
  },
];
