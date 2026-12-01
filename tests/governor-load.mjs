// Shared by S6-07 (council-w1-a1), S6-08 (council-w3-c) and AC31 (m5): put the game under enough CPU load that its frames are slow, then wait for the
// quality governor. Not a test file itself (the harness runs only *.test.mjs).
// The governor steps down when the median frame is slower than GOV.slowMs (24 ms, src/js/gfx/view3d.js). A 4x CPU throttle is meant to
// get a phone-class device there, but a fast desktop with a real GPU still draws 60 fps at 4x, and the governor then rightly keeps its
// tier. So raise the throttle until the frames really are slow (or give up at 32x), and only then expect the step down.
import { GOV } from '../src/js/gfx/view3d.js';
const SLOW_FPS = 1000 / 24;
export async function loadUntilSlow(t) {
  for (const rate of [4, 8, 16, 32]) {
    await t.cpuThrottle(rate);
    const fc = await t.frameCost(1500);
    if (fc.fps < SLOW_FPS) return { rate, fps: fc.fps };
    t.log(`at ${rate}x throttle the frames are not slow (${fc.fps} fps), so the governor has nothing to act on yet`);
  }
  return null;
}
// W6-S6-03: the frame rate after the step down is measured at the load that forced it (fcLoad, at load.rate), not only at 4x (fc), where a desktop GPU
// drew 60 fps before the governor did anything. If Low is still slow there, the governor is given time to fall on to the flat 2D table (GOV.tooSlowMs).
// Ruling 92 (wave 6): one 3 s window taken the moment the tier read 'low' let a single noisy window decide. So the measure now waits for a state, the
// governor settled at Low (its frame window refilled: GOV.frames frames drawn since the step), and is then taken inside the wait loop as three
// consecutive 3 s windows at load.rate; fcLoad is their median (never the best). Window length, throttle and the floors the tests judge are unchanged.
const median3 = (w) => [...w].sort((a, b) => a.fps - b.fps)[1];
export async function governorUnderLoad(t) {
  const load = await loadUntilSlow(t);
  let s = await t.state();
  for (let i = 0; load && i < 60 && s.tier !== 'low' && s.tier !== null; i++) { await t.page.waitForTimeout(500); s = await t.state(); }   // it steps down every ~2 slow windows
  let fcLoad = null, windows = [], settled = false;
  if (load) {   // still at load.rate: what the step down bought
    const stepAt = s.frame;   // the step down is at or before this frame
    for (let i = 0; i < 60 && s.view !== '2d' && s.frame < stepAt + GOV.frames; i++) { await t.page.waitForTimeout(250); s = await t.state(); }   // settled: a full governor window at Low
    settled = s.view === '2d' || (s.tier === 'low' && s.frame >= stepAt + GOV.frames);   // post-wave-6 H2 (ruling 93): S6-07 fails unless the governor settled
    for (let i = 0; i < 40 && s.view !== '2d'; i++) {   // three windows, then (if Low is still under 45) the old wait for the 2D table
      if (windows.length < 3) windows.push(await t.frameCost(3000));
      else if (median3(windows).fps >= 45) break;
      else await t.page.waitForTimeout(500);
      s = await t.state();
    }
    fcLoad = windows.length === 3 ? median3(windows) : null;
    if (s.view === '2d') { windows = []; fcLoad = await t.frameCost(3000); }
  }
  await t.cpuThrottle(4);
  const fc = await t.frameCost(3000);   // what a player gets at 4x once the governor has acted
  // W6-S6-01 (round 4): the tier is read here, at the settled point and still under load. Read after the load was released (as before) it could
  // be a climb the released load rightly allows, not what the governor did under load: AC31 read 'medium' that way in the idle fast suite.
  s = await t.state();
  await t.cpuThrottle(1);
  return { load, s, after: await t.state(), fc, fcLoad, windows: windows.map((w) => w.fps), settled };
}
