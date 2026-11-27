// Pipeline wave 3, follow-up batch W3-B23-hotfix (ruling 54, both wave-3 verifiers).
// (1) CD-WF3-03 / ruling 52: once the fonts are ready the flat table repaints its lettering into the canvas it already has (82e0b70 made a new one).

// The flat table's lettering canvases are the canvases ensureLabels (view2d.js) asks paintLabels for; `document.fonts.ready` is held back until the test
// lets it go, and every fillText is counted per canvas, so a repaint is seen as more text painted into a canvas that was there before.
const holdFonts = () => {
  if (!localStorage.getItem('hsg-pinball:settings')) localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' }));
  const make = document.createElement.bind(document), made = (window.__made = []);
  document.createElement = (n, ...a) => { const e = make(n, ...a); if (/^canvas$/i.test(n)) made.push({ el: e, flat: /ensureLabels/.test(new Error().stack || '') }); return e; };
  let go; const ready = new Promise((r) => { go = r; });
  window.__fontsGo = () => go(document.fonts);
  Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => ready });
  const fill = CanvasRenderingContext2D.prototype.fillText, painted = (window.__painted = new Map());
  CanvasRenderingContext2D.prototype.fillText = function (...a) { painted.set(this.canvas, (painted.get(this.canvas) || 0) + 1); return fill.apply(this, a); };
};
const flatLettering = (t) => t.page.evaluate(() => window.__made.filter((m) => m.flat).map((m) => ({ w: m.el.width, h: m.el.height, painted: window.__painted.get(m.el) || 0 })));

export const tests = [
  {
    name: 'W5-S2-02 / CD-WF3-03 (ruling 52) when the fonts are ready the flat table paints its lettering again, in Rokkitt, into the one lettering canvas it has: never a second one',
    initScript: holdFonts,
    async run(t) {
      await t.waitIdle(30000);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      t.equal((await t.state()).view, '2d', 'the flat table');
      await t.page.waitForFunction(() => window.__made.some((m) => m.flat && (window.__painted.get(m.el) || 0) > 0), null, { timeout: 15000 });
      const before = await flatLettering(t);
      t.equal(before.length, 1, 'the flat table has one lettering canvas before the fonts are ready: ' + JSON.stringify(before));
      await t.page.evaluate(() => window.__fontsGo());
      await t.game('newGame', { balls: 3, seed: 5 });
      const again = await t.page.waitForFunction((n) => { const m = window.__made.find((q) => q.flat); return (window.__painted.get(m.el) || 0) > n; }, before[0].painted, { timeout: 15000 }).then(() => true, () => false);
      await t.waitFrames(10);
      const after = await flatLettering(t);
      t.expect(again, 'its lettering is painted again once the fonts are ready (W5-S2-02), into the canvas it had: ' + JSON.stringify(after));
      t.equal(after.length, 1, 'and no other lettering canvas is made for it (CD-WF3-03): ' + JSON.stringify(after));
      const labels = (await t.game('labelInfo')).length;
      t.expect(labels > 20 && after[0].painted - before[0].painted >= labels, `the whole lettering, not a part of it: ${before[0].painted} then ${after[0].painted} texts painted, ${labels} labels`);
    },
  },
];
