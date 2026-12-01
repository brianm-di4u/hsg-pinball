// Pipeline wave 7, batch W7-B03 (R4-B, round 4): release evidence and tech. W6-S6-01: the quality governor's step up cannot be fooled by the
// vsync (a frame median pinned at 16.7 ms), it climbs back to a tier it fell from only when the frames show room for it, and a tier it gave up
// stays given up on later visits until the player picks Automatic again. W6-S6-03: the flat table's plastic build reads nothing back from a canvas on
// the GPU, so Chrome's Canvas2D readback warning cannot come back.
import { createGovernor, GOV, TIER_ORDER } from '../src/js/gfx/view3d.js';

// frames of a repeating pattern of intervals (ms) for `secs`, each with the view's own work `work` ms (or a function of the frame's index):
// the first action and the time it came, or null
const feed = (g, tier, pattern, secs, work, canUp) => {
  let t = 0;
  for (let i = 0; t < secs; i++) {
    const ms = pattern[i % pattern.length]; t += ms / 1000;
    const a = g.push(ms / 1000, tier, canUp, typeof work === 'function' ? work(i) : work);
    if (a) return { a, t: +t.toFixed(2) };
  }
  return null;
};
// 60 Hz intervals are 16.7 or 33.3 ms: 45 fps is one frame in three missing the vsync (mean 22.2 ms, median 16.7 ms); 55.6 fps one in twelve
const AT45 = [16.7, 16.7, 33.3], AT55 = [...Array(11).fill(16.7), 33.3];
const mean = (p) => p.reduce((a, b) => a + b, 0) / p.length;
const median = (p) => [...p].sort((a, b) => a - b)[p.length >> 1];

export const tests = [
  {
    name: 'W6-S6-01 the governor does not step up on vsync-rounded frames: 45 fps on a 60 Hz screen (16.7/33.3 ms intervals, median 16.7 ms) is not steady',
    node: true,
    async run(t) {
      t.expect(median(AT45) === 16.7 && Math.abs(1000 / mean(AT45) - 45) < 0.1, 'the feed is 45 fps with a 16.7 ms median: ' + (1000 / mean(AT45)).toFixed(1));
      // a start below the device's top (the climb S6-08 allows): 45 fps never climbs, a steady 60 does
      const a = createGovernor(); a.allowUpTo('medium');
      t.equal(feed(a, 'low', AT45, 60, 5), null, 'a minute at 45 fps does not step low up');
      t.equal(feed(a, 'low', [16.7], 15, 5).a, 'up', 'a steady 60 fps does, after its ten seconds');
      // after a fall: 45 fps at low never climbs back, whatever the work
      const b = createGovernor();
      t.equal(feed(b, 'medium', [50], 6, 30).a, 'down', 'medium at 20 fps steps down');
      t.equal(feed(b, 'low', AT45, 60, (i) => (i < 60 ? 10 : 1)), null, 'and 45 fps at low does not climb back, even with the load lifted');
      t.equal(GOV.fastMs, 18, 'steady is a mean of 18 ms or better (a steady 55 fps)');
    },
  },
  {
    name: 'W6-S6-01 a tier the governor fell from is climbed back to only when the frames show room for its measured cost; falling from it again gives it up',
    node: true,
    async run(t) {
      const g = createGovernor();
      t.equal(feed(g, 'medium', [50], 6, 30).a, 'down', 'medium at 20 fps (50 ms frames) steps down');
      t.equal(g.info().cost.medium, 0.05, 'and the cost it was left at is kept: 50 ms');
      // the AC31 case: low at the same load draws 55.6 fps (its median 16.7 ms, its mean 18 ms); medium would still cost 50 ms
      t.equal(feed(g, 'low', AT55, 60, 10), null, 'a minute at 55.6 fps under the same load (the work per frame unchanged) does not climb back');
      t.equal(g.info().ref.low, 10, 'the work of the first full window after the fall is the reference: 10 ms');
      t.equal(feed(g, 'low', [16.7], 60, 6), null, 'nor does a lighter load that would still put medium over 18 ms (50 x 6/10 = 30 ms)');
      const up = feed(g, 'low', [16.7], 30, 2);
      t.expect(up && up.a === 'up', 'once the load lifts (50 x 2/10 = 10 ms) it climbs back: ' + JSON.stringify(up));
      t.equal(feed(g, 'medium', [16.7], 1, 2), null, 'medium draws');
      const again = feed(g, 'medium', [50], 6, 30);
      t.expect(again && again.a === 'down' && g.givenUp() === 'medium', 'falling from it again right after the climb gives medium up: ' + JSON.stringify(again) + ' ' + g.givenUp());
      t.equal(g.info().limit, 'low', 'it may climb no higher than low now');
      t.equal(feed(g, 'low', [16.7], 60, 1), null, 'and does not, however light the load');
      // a feed with no work times has no evidence of room: no climb back to a tier it fell from
      const n = createGovernor();
      feed(n, 'medium', [50], 6);
      t.equal(feed(n, 'low', [16.7], 60), null, 'no work times, no climb back');
      t.equal(n.givenUp(), null, 'a first fall gives nothing up');
      t.expect(TIER_ORDER.join() === 'low,medium,high', 'tiers in order');
    },
  },
  {
    name: 'W6-S6-01 a tier the governor gave up is saved: the next visit starts below it and does not climb to it, until the player picks Automatic again',
    initScript: () => { try { if (!localStorage.getItem('hsg-pinball:settings')) localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tipsSeen: true, tier: 'auto' })); } catch { /* none */ } },   // once: the reloads keep what was saved
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('no 3D view here: ' + s0.view); return; }
      const top = s0.tier, below = TIER_ORDER[TIER_ORDER.indexOf(top) - 1];
      const settings = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:settings')));
      const run = (list) => t.game('governor', list);
      const frames = (ms, work, n) => Array.from({ length: n }, (_, i) => [ms, typeof work === 'function' ? work(i) : work]);
      // the governor's own frames, as draw feeds them (the page's frames do not reach it under test): slow (a step down takes 61), then the load
      // lifting, then slow again
      let r = await run(frames(50, 30, 70));
      t.equal([r.acts, r.tier], [['down'], below], `slow frames step ${top} down to ${below}`);
      t.equal((await settings()).tierLearned, below, 'the landing tier is saved, as before');
      r = await run(frames(16.7, (i) => (i < 60 ? 10 : 2), 800));
      t.equal([r.acts, r.tier], [['up'], top], 'steady frames with room climb back');
      r = await run(frames(50, 30, 70));
      t.equal([r.acts, r.tier, r.limit], [['down'], below, below], `falling from ${top} again gives it up`);
      let saved = await settings();
      t.equal([saved.tierLearned, saved.tierCap], [below, below], 'and the give-up is saved beside the landing tier');
      // the next visit
      await t.reload(); await t.waitIdle(30000);
      t.equal((await t.state()).tier, below, 'the next visit starts where it landed');
      r = await run(frames(16.7, 1, 900));
      t.equal([r.acts, r.tier, r.limit], [[], below, null], `and fifteen steady seconds with all the room there is do not climb to the tier given up (${top})`);
      // the player picks Automatic again: the learning starts over
      await t.game('act', 'tier', top); await t.game('act', 'tier', 'auto');
      saved = await settings();
      t.equal([saved.tierLearned, saved.tierCap], ['', ''], 'choosing Automatic again clears both');
      await t.reload(); await t.waitIdle(30000);
      t.equal((await t.state()).tier, top, 'and Automatic starts at the device\'s top again');
    },
  },
  {
    // W6-S6-03 (round 4): every round-4 probe logged Chrome's warning from the flat table's plastic build, which read bands back from the shown
    // canvas and the floor's (both on the GPU). The probes record warnings without failing on them, so this is where it cannot come back.
    name: 'W6-S6-03 no Canvas2D readback warning: at boot, while the flat table builds its plastics, after it repaints at new sizes, and back in 3D, the console never says getImageData readbacks want willReadFrequently',
    async run(t) {
      const said = [];
      t.page.on('console', (m) => { if (/willReadFrequently|readback operations/i.test(m.text())) said.push(m.type() + ': ' + m.text().slice(0, 200)); });
      await t.reload();   // the boot, with the console heard from its start
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 3 });
      await t.game('act', 'tier', '2d'); await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 30000 });
      await t.waitFrames(120);   // the build runs in the frames after a repaint
      const vp = t.page.viewportSize();
      for (const dw of [-24, 0]) { await t.page.setViewportSize({ width: vp.width + dw, height: vp.height }); await t.waitFrames(120); }
      t.expect(await t.game('art2d'), 'the flat table\'s plastics and lit ranges are built');
      await t.game('act', 'tier', 'auto'); await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
      await t.waitFrames(30);
      t.equal(said, [], 'no readback warning');
    },
  },
];
