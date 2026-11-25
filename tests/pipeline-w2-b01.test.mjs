// Pipeline wave 2, batch W2-B01. W2-P-N05: a light show in play is a short, dim sweep under the live inserts: it lights no award that is not
// earned and no shot that is not wanted, and what is wanted is steady at full while it runs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, SHOW_SECS } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, showStates, SHOW } from '../src/js/sim/lamps.js';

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
      const hit = (G, sw, type = 'hit') => { G.w.events.push({ t: type, sw: G.T.sw[sw], speed: 1000, dir: 1, ball: (G.w.balls[0] || {}).id, x: 242 }); };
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
];
