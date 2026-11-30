// Post-wave-6 step (orchestrator, STANDARDS ruling 90): H3, the unlit insert plastics (owner decision OQ-WF6-R3-05). The Row's unlit inserts
// stand apart from the painting round them through the plastic art itself: unhit inserts stay unlit (CD-WF2-07), the Row painting is not
// darkened or blurred (CD-WF6-13), the name plates and the backglass are unchanged. W6-B04's page test (pipeline-w6-b04) reads the result.
import fs from 'node:fs';
import { INSERT_ART, paintInsert, paintPlayfield } from '../src/js/gfx/playfield.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';

const read = (...p) => fs.readFileSync(new URL('../' + p.join('/'), import.meta.url), 'utf8');
// a 2D context that records what is drawn (the page tests see the pixels)
function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    return new Proxy(st, {
      get: (o, k) => (k in o ? o[k] : /^create.*Gradient$/.test(String(k)) ? (...a) => { const g = { k, a, stops: [], addColorStop(at, c) { g.stops.push([at, c]); } }; calls.push({ k, a, g }); return g; } : (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle, lw: st.lineWidth }); }),
      set: (o, k, v) => { o[k] = v; return true; },
    });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, ctx: ctx(), done() { delete globalThis.document; } };
}

export const tests = [
  {
    name: 'H3 (OQ-WF6-R3-05) each Row house has its own plastic tint, a deep amber or a pale one against the painting round it, every other insert the 3D floor\'s 0.28 as before',
    node: true,
    async run(t) {
      const A = INSERT_ART;
      t.equal(A.base, 0.28, 'the 3D floor\'s tint before');
      t.equal(Object.keys(A.rowTint).sort(), [...BATHHOUSES].sort(), 'a tint for each of the eight houses');
      t.expect(Object.values(A.rowTint).every((f) => f >= 0.04 && f <= 0.6), 'each between a near-black amber and a pale one, no paler than 0.6 (so a house a mode wants still stands well over it): ' + JSON.stringify(A.rowTint));
      const fc = fakeCanvas();
      try {
        const T = compileTable(spec), L = buildLamps(), out = paintPlayfield(T, L, {}, 2);
        t.expect(L.every((l) => out.tints[l.name] === (l.group === 'row' ? A.rowTint[l.name.slice(2)] : A.base)), 'the floor paints the Row at its tints and every other insert at 0.28');
        t.equal(fc.calls.filter((c) => c.k === 'stroke' && c.stroke === A.bezel.color).length, L.length, 'a bezel round each insert');
        t.expect(L.every((l) => paintPlayfield(T, L, {}, 2, { rowTints: false }).tints[l.name] === A.base), 'without the Row\'s tints (the 3D table\'s Low) every insert is 0.28');
      } finally { fc.done(); }
    },
  },
  {
    name: 'H3 an insert\'s plastic is a jewel lens: a dark-brass bezel just outside its edge, a body of its tint falling off to a deeper edge, a soft glint inside it and the light rim',
    node: true,
    async run(t) {
      const fc = fakeCanvas();
      try {
        const l = buildLamps().find((q) => q.name === 'bhQuapaw'), k = 2;
        paintInsert(fc.ctx, l, 100, 100, k, 0.2);
        const strokes = fc.calls.filter((c) => c.k === 'stroke'), grads = fc.calls.filter((c) => c.k === 'createRadialGradient');
        t.expect(strokes.length === 2 && strokes[0].stroke === INSERT_ART.bezel.color && Math.abs(strokes[0].lw - 2 * INSERT_ART.bezel.mm * k) < 1e-9, 'the bezel first, ' + INSERT_ART.bezel.mm + ' mm outside the edge, its inner half under the body');
        t.expect(INSERT_ART.bezel.mm <= 1.2, 'a thin setting, clear of the band W6-B04\'s probe reads from 2.5 mm out');
        t.expect(strokes[1].stroke === INSERT_ART.rim.color, 'the light rim last');
        const lens = grads[0].g.stops.map(([, c]) => c.match(/\d+/g).map(Number));
        t.expect(grads.length === 2 && lens.length === 3 && lens[2][1] < lens[1][1] && lens[0][1] >= lens[1][1], 'the body falls off from its middle to a deeper edge: ' + JSON.stringify(lens));
        t.expect(fc.calls.some((c) => c.k === 'clip'), 'the glint is kept inside the body');
      } finally { fc.done(); }
      const v3 = read('src', 'js', 'gfx', 'view3d.js');
      t.expect(/v <= 0 && l\.group === 'row' && !ldr \? 0 :/.test(v3), 'view3d: with bloom an unhit Row insert (lamp 0) has no floor glow; Low keeps its LDR floor; any lit level keeps its gain');
      t.expect(/paintPlayfield\(T, lamps, packs\.art, Q\.pf, \{ rowTints: tierName !== 'low' \}\)/.test(v3), 'view3d: the Row\'s tints with bloom; Low keeps 0.28 under its glow');
    },
  },
];

// ------------------------------------------------------------------------------------------------- in the page
export const pageTests = [
  {
    name: 'H3 in 3D with bloom an unhit Row insert uploads no glow (Low keeps its LDR floor), and a lit one keeps its gain; the unlit inserts stay unlit (CD-WF2-07)',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('no 3D view here (' + s0.view + ')'); return; }
      for (const tier of ['high', 'low']) {
        await t.game('act', 'tier', tier); await t.page.waitForFunction(() => document.body.dataset.view !== '2d', null, { timeout: 30000 });
        await t.game('newGame', { balls: 3, seed: 4 }); await t.game('pause'); await t.game('step', 30);
        await t.game('setState', { features: { row: [1, 0, 0, 0, 0, 0, 0, 0] } });
        const d = await t.page.evaluate((ns) => { const g = window.__game; g.act('clock', 600400); g.step(0); return Object.fromEntries(ns.map((n) => [n, g.act('lampLevel', n)])); }, BATHHOUSES.map((h) => 'bh' + h));
        const lv = (await t.state()).lamps;
        const unlit = BATHHOUSES.filter((h) => !(lv['bh' + h] > 0)), lit = BATHHOUSES.filter((h) => lv['bh' + h] > 0);
        const want0 = (v) => (tier === 'low' ? Math.abs(v - 0.08) < 0.005 : v === 0);
        t.expect(unlit.length > 0 && unlit.every((h) => want0(d['bh' + h])), tier + ': the unhit houses upload ' + (tier === 'low' ? 'the LDR floor' : '0') + ': ' + unlit.map((h) => h + ' ' + (+d['bh' + h]).toFixed(3)).join(', '));
        t.expect(lit.length > 0 && lit.every((h) => d['bh' + h] > 0.5), tier + ': a lit house keeps its gain: ' + lit.map((h) => h + ' ' + (+d['bh' + h]).toFixed(2)).join(', '));
      }
      await t.game('act', 'clock', null);
      await t.game('act', 'tier', s0.tier);
    },
  },
];
tests.push(...pageTests);
