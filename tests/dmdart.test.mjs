// DMD mode-intro paintings render (kept as a small regression capture).
export const tests = [
  {
    name: 'DMD shows the mode silhouette at a mode start',
    viewports: ['desktop'],
    async run(t) {
      await t.game('newGame', { balls: 3, seed: 4 });
      await t.game('pause'); await t.game('step', 30);
      // W3-S5-04: the display runs on the test's clock (act('clock')), not the runner's: held where it is, the mode started, then 700 ms
      // of it a frame each 50 ms (the 700 ms wait this replaces), drawn by step(0), which does not move the game
      const t0 = await t.page.evaluate(() => { const g = window.__game, c = g.timingInfo().clock * 1000; g.act('clock', c); return c; });
      await t.game('act', 'mode', 1); await t.game('step', 2);
      await t.page.evaluate((t0) => { const g = window.__game; for (let ms = 50; ms <= 700; ms += 50) { g.act('clock', t0 + ms); g.step(0); } }, t0);
      const s = await t.state(); t.expect(/DERBY/.test(s.dmd.text || ''), 'derby intro on the DMD');
      await t.shot('dmd-derby-intro', { wait: false });
      await t.game('act', 'clock', null);
    },
  },
];
