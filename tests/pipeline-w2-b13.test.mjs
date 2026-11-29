// Pipeline wave 2, batch W2-B13: visual hierarchy. W2-P-N01: the Low tier keeps its metals, a glow for big hits and lamps that do not clip;
// W2-S1-01: an idle shot arrow steps back; W2-S1-02: the mode paintings lie in the floor's light, framed, and settle after their reveal;
// W2-S4-05: the goal toast keeps off the table, the callout, the tips and the dialogs, and the bathhouse name fits its words and its place.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW, CALM } from '../src/js/sim/lamps.js';
import { NAME_FLASH } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAG = process.env.B13_TAG || 'after';
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b13', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '-' + TAG + '.png') }); };

const T = compileTable(spec);
const L = buildLamps();
const ARROWS = ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowVapors', 'arrowLock'];
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
// a game in play with its one ball held still mid-table, so nothing drains while the rules are driven by hand
function inPlay(seed = 11) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0; G.lampShow = null;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const TIMES = Array.from({ length: 480 }, (_, i) => i / 120);
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));

// boxes [x0, y0, x1, y1] in CSS px: do they overlap (by more than a pixel)?
const meets = (a, b) => !!a && !!b && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
const boxOf = (t, sel) => t.page.evaluate((q) => { const n = document.querySelector(q); if (!n || n.hidden) return null; const r = n.getBoundingClientRect(); return r.width && r.height ? [r.left, r.top, r.right, r.bottom] : null; }, sel);
// a fresh profile (no goal earned yet), in a game held still
async function freshGame(t) {
  await t.page.evaluate(() => localStorage.removeItem('hsg-pinball:stats')); await t.reload();
  await still(t);
}

// a game in the page held still, its ball waiting in the shooter lane (a loose one would drain), the opening over
async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
}
// run the game and the picture together: `n` frames of `ms` each on the render clock, `ticks` of the game a frame
const play = (t, from, n, ms = 100, ticks = 12) => t.page.evaluate(([a, b, c, d]) => { const g = window.__game; for (let i = 1; i <= b; i++) { g.act('clock', a + i * c); g.step(d); } return a + b * c; }, [from, n, ms, ticks]);

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-P-N01
  {
    name: 'W2-P-N01 on Low every metal is a brushed finish (no black rails without the room reflection), and back to chrome on High',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'tier', 'low'); await t.waitFrames(4);
      let m = (await t.state()).gfx.metal;
      t.expect(m.count >= 10, "the table's metals are found, the toys' among them: " + m.count);
      t.expect(m.most <= 0.35, 'on Low none is more metal than 0.35: ' + m.most);
      await t.game('act', 'tier', 'high'); await t.waitFrames(4);
      m = (await t.state()).gfx.metal;
      t.equal(m.most, 1, 'on High the chrome is chrome again');
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  {
    name: 'W2-P-N01 without bloom (Low) no insert is drawn over 1, a lit arrow is 0.95 and far over an idle one, and a hit flares the glow; with bloom a lit arrow is HDR as before',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const ARROWS = ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowVapors', 'arrowLock'];
      const levels = () => t.page.evaluate((ns) => { const g = window.__game; g.act('clock', 600400); g.step(0); return Object.fromEntries(ns.map((n) => [n, g.act('lampLevel', n)])); }, ARROWS);
      const all = () => t.page.evaluate(() => { const g = window.__game; return Math.max(...Object.keys(g.getState().lamps).map((n) => g.act('lampLevel', n))); });
      await t.game('setState', { features: { lockLit: true } });
      await t.game('act', 'tier', 'low'); await t.waitFrames(4);
      let d = await levels();
      t.expect(Math.abs(d.arrowLock - 0.95) < 0.01, 'the lit lock arrow is 0.95, under the 8-bit ceiling: ' + d.arrowLock);
      t.expect(d.arrowLock >= 2 * d.arrowOrbit, 'and at least twice an idle arrow (' + d.arrowOrbit.toFixed(3) + ')');
      t.expect((await all()) <= 1 + 1e-6, 'no insert on Low is drawn over 1 (it would clip): ' + (await all()));
      const flash = () => t.page.evaluate(() => { const g = window.__game; g.act('switch', 'slingL'); g.step(1); return g.getState().gfx; });
      const hit = await flash();
      t.expect(hit.glow > 0.3 && hit.pointLights === 0, 'a sling hit on Low flares the glow, with no light: ' + JSON.stringify({ glow: hit.glow, lights: hit.pointLights }));
      await t.game('act', 'tier', 'high'); await t.waitFrames(4);
      d = await levels();
      t.expect(d.arrowLock > 2, 'with bloom the lit arrow is HDR as before: ' + d.arrowLock);
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S1-01
  {
    name: 'W2-S1-01 an idle shot arrow sits at 0.12 in both motions (it was 0.35 in full motion), and a lit one still reaches 1',
    node: true,
    async run(t) {
      t.equal(IDLE_ARROW, 0.12, 'the floor is 0.12, the level reduced motion already used');
      let G = inPlay(); G.lampShow = null; G.f.lockLit = false;   // a game starts with lock 1 lit (OQ-WF7-W2-01): with none lit, the lock is an idle shot
      const idle = ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock'];
      for (const reduced of [false, true]) t.equal(idle.map((n) => least(G, n, reduced)), [0.12, 0.12, 0.12, 0.12], (reduced ? 'reduced' : 'full') + ' motion, open play: the idle shots at the floor');
      t.expect(idle.every((n) => peak(G, n) === 0.12), 'and no idle shot rises over it in full motion (the open-play ramp no longer stands at 0.25)');
      t.equal(peak(G, 'arrowVapors'), 1, 'the Vapors, which serves the next mode, blinks to 1 as before');
      G = inPlay(); G.f.lockLit = true;
      t.equal([peak(G, 'arrowLock'), least(G, 'arrowLock')], [1, 0.2], 'a lit lock blinks 1 to 0.2: over the idle floor at both ends');
      G = inPlay(); G.f.lockLit = false; api.startMode(G, MODE.derby); run(G, 2.4); G.lampShow = null;
      t.equal(['arrowRamp', 'arrowOrbit', 'arrowReserve'].map((n) => peak(G, n)), [1, 1, 1], 'Derby: its three shots reach 1');
      t.equal([least(G, 'arrowLock'), peak(G, 'arrowLock')], [0.2, 1], 'the Arlington, which counts double in Derby (W6-S2-05), blinks 1 to 0.2 as a lit lock does');
      t.equal(least(G, 'arrowVapors'), 0.12, 'and the shot it does not want rests at the floor');
    },
  },
  {
    name: 'W2-S1-01 in 3D an idle arrow is drawn under 0.5 (clear of the bloom), a lit one at 3, and a lit Row insert at 1.9 (1.6 before)',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'tier', s0.tier === 'low' ? 'medium' : s0.tier); await t.waitFrames(4);
      await t.game('setState', { features: { lockLit: true, row: [1, 0, 0, 0, 0, 0, 0, 0] } });
      const d = await t.page.evaluate((ns) => { const g = window.__game; g.act('clock', 600400); g.step(0); return Object.fromEntries(ns.map((n) => [n, g.act('lampLevel', n)])); }, [...ARROWS, 'bh' + BATHHOUSES[0], 'bh' + BATHHOUSES[1]]);
      t.expect(d.arrowOrbit < 0.5 && d.arrowReserve < 0.5, 'idle arrows drawn under 0.5: ' + d.arrowOrbit.toFixed(3) + ', ' + d.arrowReserve.toFixed(3));
      t.expect(d.arrowLock > 2.9, 'the lit lock arrow at 3: ' + d.arrowLock.toFixed(3));
      const row = d['bh' + BATHHOUSES[0]];
      t.expect(row > 1.85 && row < 1.95, 'a lit Row insert at 1.9: ' + row.toFixed(3));
      t.expect(d['bh' + BATHHOUSES[1]] < 0.11, 'an unhit one dark (CD-WF2-07): ' + d['bh' + BATHHOUSES[1]].toFixed(3));
      await t.game('act', 'tier', 'low'); await t.waitFrames(4);
      const low = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600400); g.step(0); return [g.act('lampLevel', 'arrowOrbit'), g.act('lampLevel', 'arrowLock')]; });
      t.expect(low[1] >= 4 * low[0], 'on Low the lit arrow is over four times an idle one: ' + low.map((v) => v.toFixed(3)).join(' against '));
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S1-02
  {
    name: 'W2-S1-02 a mode painting opens at 0.48, settles to 0.30 (0.22 in a multiball), lies in the light of the mood inside its gilded ring, and is steady from the start under reduced motion',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const info = () => t.game('modeInfo');
      await t.game('act', 'mode', MODE.derby);
      let at = await play(t, 600000, 15);   // 1.5 s: faded in, in its opening
      let m = await info();
      t.expect(m.art.derby > 0.99 && m.opacity.derby >= 0.45 && m.opacity.derby <= 0.5, 'Derby opens at 0.45 to 0.50: ' + JSON.stringify({ a: m.art.derby, opacity: m.opacity.derby }));
      t.expect(m.ring > 0.8, 'inside its ring: ' + m.ring);
      at = await play(t, at, 30);   // 4.5 s in
      m = await info();
      t.expect(m.opacity.derby >= 0.28 && m.opacity.derby <= 0.32, 'then settles to 0.28 to 0.32: ' + m.opacity.derby);
      t.expect(m.tint < 0.9 && m.tint > 0.75, 'and takes the dimming of the Derby mood (0.75 of the light, half of that): ' + m.tint);
      t.expect(Object.entries(m.opacity).every(([k, v]) => k === 'derby' || v === 0), 'no other painting shows');
      await t.game('act', 'endMode', false); at = await play(t, at, 15);
      m = await info();
      t.expect(Object.values(m.art).every((a) => a < 0.02) && m.ring === 0, 'the painting and its ring leave with the mode: ' + JSON.stringify(m.art) + ' ring ' + m.ring);
      t.equal(m.tint, 1, 'and open play has the full light');
      await t.game('act', 'multiball', 'valley'); at = await play(t, at, 15);
      m = await info();
      t.expect(m.opacity.valley >= 0.45 && m.opacity.valley <= 0.5, 'the Valley opens at 0.45 to 0.50 as well: ' + m.opacity.valley);
      at = await play(t, at, 30);
      m = await info();
      t.expect(Math.abs(m.opacity.valley - 0.22) < 0.02, 'and settles to 0.22 in a multiball: ' + m.opacity.valley);
      await t.game('act', 'clock', null);
      // reduced motion: no reveal, the steady strength at once
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      await t.game('applySettings', { motion: 'reduced' });
      await t.game('act', 'mode', MODE.tower); at = await play(t, 700000, 2);
      m = await info();
      t.expect(m.art.tower === 1 && Math.abs(m.opacity.tower - 0.3) < 0.005, 'under reduced motion the Tower Climb painting is at 0.30 at once: ' + JSON.stringify({ a: m.art.tower, opacity: m.opacity.tower }));
      await t.game('act', 'clock', null);
      await t.game('applySettings', { motion: 'full' });
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S4-05
  {
    name: 'W2-S4-05 a goal reached in a rally is saved at once and its toast waits for the ball to be over; a dialog holds it, and it shows whole after',
    async run(t) {
      await freshGame(t);
      await t.game('act', 'placeBall', 250, 500, 0, 0);   // a ball loose in play
      await t.game('setState', { player: { skillShots: 1 } }); await t.game('step', 1); await t.waitFrames(4);
      let s = await t.game('toast');
      t.expect(!s.shown && s.waiting.includes('skill'), 'mid-rally the toast waits: ' + JSON.stringify(s));
      t.equal(Object.keys((await t.game('progress')).stats.earned), ['skill'], 'the goal is saved the moment it is reached');
      t.expect(!(await t.state()).audio.played.includes('achieve'), 'and its cue waits with it');
      await t.game('act', 'placeBall', 500, 100, 0, 0); await t.waitFrames(4);   // the ball back in the shooter lane: the ball is over
      s = await t.game('toast');
      t.expect(s.shown && s.goal === 'skill' && !s.waiting.length, 'with the ball over the toast shows: ' + JSON.stringify(s));
      t.expect((await t.state()).audio.played.includes('achieve'), 'with its cue');
      await t.game('scene', 'pause'); await t.waitFrames(4);
      s = await t.game('toast');
      t.expect(!s.shown && s.waiting[0] === 'skill', 'a dialog over it holds it: ' + JSON.stringify(s));
      await t.page.click('#b-settings'); await t.waitFrames(4);
      t.expect(!(await t.game('toast')).shown, 'Settings too');
      await t.page.click('#b-back'); await t.page.click('#b-resume'); await t.waitFrames(4);
      s = await t.game('toast');
      t.expect(s.shown && s.goal === 'skill', 'closed, it shows again, whole: ' + JSON.stringify(s));
    },
  },
  {
    name: 'W2-S4-05 the toast keeps off the table, the display, the score and the buttons: in the side column on a desktop and a phone in landscape, one line under the display in portrait',
    async run(t) {
      await freshGame(t);
      await t.game('act', 'mode', MODE.derby); await t.game('step', 1);   // a mode running: the callout banner is up on the table
      await t.game('setState', { player: { skillShots: 1 } }); await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown);
      await t.waitForAnimations();
      const check = async (where) => {
        const s = await t.game('toast'), toast = await boxOf(t, '#toast');
        const keep = { table: await boxOf(t, '#table'), display: await boxOf(t, '.dmd-frame'), score: await boxOf(t, '#score'), buttons: await boxOf(t, '.buttons'), callout: await boxOf(t, '#callout'), tip: await boxOf(t, '#coach') };
        const portrait = t.page.viewportSize().width < t.page.viewportSize().height;
        if (portrait) {
          delete keep.table; delete keep.buttons;   // in portrait the header sits over the top of the table, as the display does
          const line = await t.page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('toast')).fontSize));
          t.expect(!s.docked && toast[3] - toast[1] <= 2.2 * line, where + ': one line, ' + (toast[3] - toast[1]).toFixed(0) + ' px tall');
          t.expect(toast[0] >= 0 && toast[2] <= t.page.viewportSize().width, where + ': inside the window');
        } else {
          const side = await boxOf(t, '#side');
          t.expect(s.docked && toast[0] >= side[0] - 1 && toast[2] <= side[2] + 1 && toast[1] >= side[1] - 1 && toast[3] <= side[3] + 1, where + ': in the side column: ' + JSON.stringify({ toast, side }));
        }
        for (const [k, b] of Object.entries(keep)) t.expect(!meets(toast, b), where + ': clear of the ' + k + ': ' + JSON.stringify({ toast, [k]: b }));
      };
      await check(t.viewport);
      await shot(t, 'toast-mode');
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 844, height: 390 }); await t.waitFrames(6); await t.waitForAnimations();
        await check('phone landscape');
        await shot(t, 'toast-landscape');
        await t.page.setViewportSize({ width: 390, height: 844 }); await t.waitFrames(6);
        t.expect(!(await t.game('toast')).docked, 'and back in portrait it is the header line again');
      }
    },
  },
  {
    name: 'W2-S4-05 during the first-game tips a goal toast still shows, beside the tip and never over it',
    async run(t) {
      await t.page.evaluate(() => ['settings', 'stats'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k))); await t.reload(); await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 }); await t.game('pause'); await t.game('step', 40);
      await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      await t.game('setState', { player: { skillShots: 1 } }); await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 6000 });
      await t.waitForAnimations();
      const toast = await boxOf(t, '#toast'), tip = await boxOf(t, '#coach');
      t.expect(!!tip && !meets(toast, tip), 'the toast and the tip do not overlap: ' + JSON.stringify({ toast, tip }));
      await shot(t, 'toast-tip');
    },
  },
  {
    name: 'W2-S4-05 a bathhouse name is as wide as its word, held 0.55 s, and keeps off the Arlington, its lock and Reserve Street for every house',
    async run(t) {
      t.equal(NAME_FLASH.holdS, 0.55, 'held 0.55 s (0.9 before)');
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const N = NAME_FLASH, at = (ms) => t.page.evaluate((m) => { const g = window.__game; g.act('clock', m); g.step(0); return g.nameInfo(); }, ms);
      let clock = 800000;
      for (const b of BATHHOUSES) {
        await t.page.evaluate(([h, c]) => { const g = window.__game; g.act('clock', c); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bh' + h); g.step(2); }, [b, clock]);
        const n = await at(clock + 1000 * (N.inS + N.holdS - 0.03));
        t.expect(n.visible && n.name === b.toUpperCase() && n.opacity > 0.99, b + ': its name at full to the end of its hold: ' + JSON.stringify({ name: n.name, opacity: n.opacity }));
        for (const [k, box] of Object.entries(n.clear)) t.expect(!meets(n.rect, box), b + ': clear of the ' + k + ': ' + JSON.stringify({ name: n.rect.map(Math.round), [k]: box && box.map(Math.round) }));
        t.expect(n.width / n.height < 0.9 * b.length + 1.2, b + ': as wide as its name, ' + (n.width / n.height).toFixed(2) + ' to 1 (4 to 1 for every name before)');
        if (b === 'Hale') t.expect(n.width / n.height < 3.2, 'a short name is a short plaque: ' + (n.width / n.height).toFixed(2));
        const gone = await at(clock + 1000 * (N.inS + N.holdS + N.outS + 0.02));
        t.expect(!gone.visible, b + ': gone after its fade');
        clock += 5000;
      }
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W2-B13 pictures: the table on High and Low, a mode painting, the Valley, a bathhouse name and a goal toast (for the owner; nothing asserted but that each was taken)',
    slow: true,
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      for (const tier of ['high', 'low']) {
        await t.game('act', 'tier', tier); await t.waitFrames(4);
        await t.game('setState', { features: { lockLit: true } });
        await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600000); g.step(0); });
        await shot(t, 'open-' + tier);
      }
      await t.game('act', 'tier', s0.tier); await t.waitFrames(4);
      await t.game('setState', { features: { lockLit: false } });
      await t.game('act', 'mode', 1);
      await play(t, 600000, 6, 100, 12); await shot(t, 'derby-intro');
      await play(t, 600600, 30, 100, 12); await shot(t, 'derby');
      await t.game('act', 'endMode', false); await play(t, 603600, 15, 100, 12);
      await t.game('act', 'multiball', 'valley');
      await play(t, 605100, 40, 100, 12); await shot(t, 'valley');
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      for (const house of ['bhHale', 'bhOzark', 'bhBuckstaff']) {
        await t.page.evaluate((h) => { const g = window.__game; g.act('clock', 700000); g.act('placeBall', 300, 400, 0, 0); g.act('switch', h); g.step(2); g.act('clock', 700200); g.step(0); }, house);
        await shot(t, 'name-' + house.slice(2).toLowerCase());
        await t.page.evaluate(() => { const g = window.__game; g.act('clock', 705000); g.step(0); });
      }
      await t.game('act', 'clock', null);
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      await t.game('act', 'mode', 1); await t.game('step', 1);
      await t.game('setState', { player: { skillShots: 1 } }); await t.game('step', 1);
      await t.waitFrames(30);
      await shot(t, 'toast');
      await t.game('scene', 'pause'); await t.waitFrames(4);
      await shot(t, 'toast-pause');
      t.expect(true, 'pictures taken');
    },
  },
];
