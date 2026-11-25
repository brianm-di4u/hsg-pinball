// Pipeline wave 1, batch W1-B05. W6-S5-01: what W1-B01 and W1-B03 left of reduced motion is the 3D table's: the steam and the lit windows
// stand still, and with the inserts (W1-B01) the whole table is one still picture, in both views.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'w1-b05');
const shot = async (t, name) => { fs.mkdirSync(path.join(SHOTS, t.viewport), { recursive: true }); await t.page.screenshot({ path: path.join(SHOTS, t.viewport, name + '.png') }); };
const system = (t, v) => t.page.emulateMedia({ reducedMotion: v });
const count = (list) => new Set(list).size;
const steam = async (t) => { const g = await t.game('glowInfo'); return { at: g.at, uploads: g.uploads, ...(await t.state()).gfx.steam }; };

// a game held still: one ball served, nothing moving but what the render clock moves; the clock starts past every effect of the game so far
const START = 500000;
async function stillGame(t, tier) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full' });
  await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 240);
  await t.game('act', 'tier', tier); await t.waitFrames(4);
  await t.game('act', 'clock', START);
  await t.waitFrames(2);
}
// what the table's own canvas shows at each moment, drawn and read in one go, so no frame of the page's comes between. The first drawing settles and is not kept.
const pictures = (t, sel, times) => t.page.evaluate(([q, ts]) => {
  const g = window.__game, out = [];
  for (const ms of [ts[0], ...ts]) { g.act('clock', ms); g.step(0); out.push(document.querySelector(q).toDataURL()); }
  return out.slice(1);
}, [sel, times]);
// the steam and the windows as they stand at each moment
const readings = (t, times) => t.page.evaluate((ts) => ts.map((ms) => { const g = window.__game; g.act('clock', ms); g.step(0); const s = g.glowInfo(); return { ...s, at: s.at.join() }; }), times);
const moments = (from) => [0, 70, 160, 290, 450, 700, 1100, 1900, 2600].map((ms) => from + ms);
const WINDOWS = ['row', 'tower', 'arlington'];

export const tests = [
  {
    name: 'W6-S5-01 the 3D table: steam and lit windows move in full motion; with Motion: Reduced or the system setting the whole table is one still picture',
    async run(t) {
      await stillGame(t, 'medium');
      await t.game('setState', { features: { springTemp: 143, boilUntil: 1e9, locks: 1, lockLit: true, towerLevel: 2 } });
      t.equal((await t.state()).view, '3d', 'the view');
      t.expect(count(await pictures(t, '#gl', moments(START + 10000))) >= 8, 'full motion: the picture changes from moment to moment');
      await t.game('applySettings', { motion: 'reduced' });
      t.equal(count(await pictures(t, '#gl', moments(START + 20000))), 1, 'Motion: Reduced: distinct pictures over 2.6 s');
      await t.game('act', 'lamps', 'multiball', 600);
      t.equal(count(await pictures(t, '#gl', moments(START + 30000))), 1, 'with a light show asked for');
      await t.game('act', 'mode', 3);
      t.equal(count(await pictures(t, '#gl', moments(START + 40000))), 1, 'in a mode');
      await t.game('applySettings', { motion: 'auto' }); await system(t, 'reduce');
      t.equal(count(await pictures(t, '#gl', moments(START + 50000))), 1, 'the system setting: the same');
      await shot(t, 'w6-s5-01-veil');
      await system(t, 'no-preference');
      t.expect(count(await pictures(t, '#gl', moments(START + 60000))) >= 8, 'and full motion again');
    },
  },
  {
    name: 'W6-S5-01 the 2D table: lamps move in full motion, and under reduced motion it is one still picture',
    async run(t) {
      await stillGame(t, '2d');
      t.equal((await t.state()).view, '2d', 'the view');
      await t.game('act', 'mode', 0); await t.game('act', 'lamps', 'multiball', 600);
      await t.waitFrames(4);
      t.expect(count(await pictures(t, '#c2d', moments(START + 10000))) > 1, 'full motion: the light show moves');
      await t.game('applySettings', { motion: 'reduced' });
      t.equal(count(await pictures(t, '#c2d', moments(START + 20000))), 1, 'Motion: Reduced: distinct pictures over 2.6 s');
    },
  },
  {
    name: 'W6-S5-01 under reduced motion the steam is laid out once and never sent to the GPU again; the windows hold their middle level; both start moving again',
    async run(t) {
      for (const tier of ['high', 'low']) {
        await stillGame(t, tier);
        await t.game('setState', { features: { springTemp: 120, boilUntil: 0, locks: 1, towerLevel: 1 } });
        const full = await readings(t, moments(START + 10000));
        t.expect(count(full.map((r) => r.at)) === full.length && full.every((r, i) => !i || r.uploads > full[i - 1].uploads), tier + ': full motion: the steam drifts and is sent every frame');
        for (const k of WINDOWS) {
          t.expect(full[0].windows[k].length > 0, tier + ': there are lit windows: ' + k);
          t.expect(count(full.map((r) => r.windows[k].join())) > 3, tier + ': full motion: they shimmer: ' + k);
        }
        await t.game('applySettings', { motion: 'reduced' });
        const calm = await readings(t, moments(START + 20000));
        t.equal([count(calm.map((r) => r.at)), count(calm.map((r) => r.uploads))], [1, 1], tier + ': reduced: places the steam took, and times it was sent');
        for (const k of WINDOWS) t.equal(count(calm.map((r) => r.windows[k].join())), 1, tier + ': reduced: levels the windows took: ' + k);
        // steady means at the middle of the shimmer, not at whatever it happened to be
        t.expect(calm[0].windows.row.every((v) => [1.5, 0.85, 0.9].some((b) => Math.abs(v - b * 0.88) < 1e-6)), tier + ': at their middle level: ' + calm[0].windows.row.join(' '));
        // and nothing the game does moves it: a bumper's puff, real frames going by, the springs warming
        await t.page.evaluate((ms) => { const g = window.__game; g.act('clock', ms); for (let i = 1; i < 4; i++) g.act('switch', 'bumper' + i); g.step(2); g.step(0); }, START + 30000);
        await t.waitFrames(12);
        let s = await steam(t);
        t.equal([s.at.join() === calm[0].at, s.uploads], [true, calm[0].uploads], tier + ': still after bumper hits and a dozen frames');
        const shown = s.shown;
        await t.game('setState', { features: { springTemp: 143, boilUntil: 1e9 } });
        await t.game('step', 0);
        s = await steam(t);
        t.expect(s.shown > shown && s.opacity > 0.1, tier + ': a boil still shows as more and thicker steam: ' + s.shown + ' after ' + shown);
        t.equal([s.at.join() === calm[0].at, s.uploads], [true, calm[0].uploads], tier + ': in the same places');
        await t.game('applySettings', { motion: 'full' });
        const again = await readings(t, moments(START + 40000));
        t.expect(count(again.map((r) => r.at)) === again.length && count(again.map((r) => r.windows.row.join())) > 3, tier + ': full motion again: both move');
        await t.game('applySettings', { motion: 'reduced' });
        const back = await readings(t, moments(START + 50000));
        t.expect(back.every((r) => r.at === calm[0].at) && count(back.map((r) => r.uploads)) === 1, tier + ': reduced again: the same veil');
      }
    },
  },
  {
    name: 'W6-S5-01 a page opened under the system setting has its veil from the first picture, spread over every spring',
    reducedMotion: true,
    async run(t) {
      await t.waitIdle(30000);
      await t.waitFrames(4);
      const s = await t.state();
      t.expect(s.reduced && s.resting && s.view === '3d', 'the title, its demo at rest, in 3D: ' + [s.reduced, s.resting, s.view].join());
      const first = await steam(t), springs = new Map();
      for (let i = 0; i < first.shown; i++) { const k = i % 5; springs.set(k, (springs.get(k) || []).concat([first.at.slice(i * 3, i * 3 + 3)])); }
      t.expect(first.uploads >= 1, 'the steam has been laid out and sent');
      const middle = [...springs.values()].map((c) => [0, 2].map((k) => c.reduce((n, p) => n + p[k], 0) / c.length));
      const apart = middle.flatMap((p, i) => middle.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
      t.expect(middle.length === 5 && Math.min(...apart) > 25, 'at five springs, apart (mm): ' + apart.map(Math.round).join(' '));
      for (const c of springs.values()) {
        const y = c.map((p) => p[1]);
        t.expect(Math.max(...y) - Math.min(...y) >= 20, 'each spring has steam lower and higher: ' + y.join(' '));
      }
      await t.game('newGame', { seed: 5 }); await t.waitFrames(20);
      const then = await steam(t);
      t.equal([then.at.join() === first.at.join(), then.uploads], [true, first.uploads], 'and in a game it is the same veil, not sent again');
    },
  },
];
