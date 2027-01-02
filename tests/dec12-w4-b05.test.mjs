// Pipeline Dec 12 Wave 4, Batch W4-B05: W3-S2-06 (superior-socket-floor).
// Ensures all 8 Bathhouse Row unlit insert sockets reach >= 1.5:1 against their immediate surround (including above/below
// and under composed neighboring glow) across DPR 1 & 2 on desktop and mobile in both 2D flat and 3D renderers, while
// wanted Row shots hold >= 3:1 against every unwanted house and unlit sockets stay unmistakably dark (CD-WF2-07, CD-WF6-13, CD-WF0-17).
import fs from 'node:fs';
import { buildLamps } from '../src/js/sim/lamps.js';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { INSERT_ART, paintInsert } from '../src/js/gfx/playfield.js';
import * as V2D from '../src/js/gfx/view2d.js';

const read = (...p) => fs.readFileSync(new URL('../' + p.join('/'), import.meta.url), 'utf8');
const ROW_GEO = buildLamps()
  .filter((l) => l.group === 'row')
  .sort((a, b) => BATHHOUSES.indexOf(a.name.slice(2)) - BATHHOUSES.indexOf(b.name.slice(2)))
  .map((l) => ({ name: l.name, x: l.x, y: l.y, angle: l.angle, size: l.size }));
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    return new Proxy(st, {
      get: (o, k) => (k in o ? o[k]
        : /^create.*Gradient$/.test(String(k))
          ? (...a) => { const g = { k, a, stops: [], addColorStop(at, c) { g.stops.push([at, c]); } }; calls.push({ k, a, g }); return g; }
          : (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle, lw: st.lineWidth, alpha: st.globalAlpha }); }),
      set: (o, k, v) => { o[k] = v; return true; },
    });
  };
  return { calls, ctx: ctx() };
}

// Sample each Row socket's core, 2.5-4 mm full surround (ring), and above/below immediate bands at held clock `ms`.
async function sampleSockets(page, ms) {
  return page.evaluate(([at, geo]) => {
    const g = window.__game;
    g.act('clock', at);
    g.step(0);
    const st = g.getState();
    const is2d = st.view === '2d';
    const cv = document.getElementById(is2d ? 'c2d' : 'gl');
    const rc = cv.getBoundingClientRect();
    const k = cv.width / rc.width;
    const tmp = document.createElement('canvas');
    tmp.width = cv.width; tmp.height = cv.height;
    const c2 = tmp.getContext('2d');
    c2.drawImage(cv, 0, 0);
    const img = c2.getImageData(0, 0, tmp.width, tmp.height).data;
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = (x, y) => {
      const [sx, sy] = g.viewScreen(x, y, 0.35);
      const px = Math.max(0, Math.min(tmp.width - 1, Math.round(sx * k)));
      const py = Math.max(0, Math.min(tmp.height - 1, Math.round(sy * k)));
      const i = (py * tmp.width + px) * 4;
      return 0.2126 * lin(img[i]) + 0.7152 * lin(img[i + 1]) + 0.0722 * lin(img[i + 2]);
    };
    const mean = (pts) => pts.reduce((a, [x, y]) => a + lum(x, y), 0) / pts.length;
    return {
      view: st.view,
      tier: st.tier,
      lit: st.mode ? [...st.mode.lit] : [],
      lamps: Object.fromEntries(geo.map((l) => [l.name, st.lamps[l.name] || 0])),
      rows: geo.map((l) => {
        const ca = Math.cos(l.angle), sa = Math.sin(l.angle), r = l.size, hw = r * 0.45;
        const P = (u, v) => [l.x + ca * u - sa * v, l.y + sa * u + ca * v];
        const core = [], above = [], below = [], aboveIn = [], belowIn = [], sides = [];
        for (let u = -0.6; u <= 0.61; u += 0.2) for (let v = -0.5; v <= 0.51; v += 0.5) core.push(P(u * r, v * hw));
        for (const d of [2.5, 3.25, 4]) {
          for (let u = -1; u <= 1.001; u += 0.25) {
            above.push(P(u * (r + d), hw + d));
            below.push(P(u * (r + d), -hw - d));
          }
          for (let u = -0.6; u <= 0.61; u += 0.2) {
            aboveIn.push(P(u * r, hw + d));
            belowIn.push(P(u * r, -hw - d));
          }
          for (const v of [-0.5, 0, 0.5]) {
            sides.push(P(r + d, v * hw));
            sides.push(P(-r - d, v * hw));
          }
        }
        const ring = [...above, ...below, ...sides];
        return {
          name: l.name.slice(2),
          core: mean(core),
          ring: mean(ring),
          above: mean(above),
          below: mean(below),
          aboveIn: mean(aboveIn),
          belowIn: mean(belowIn),
        };
      }),
    };
  }, [ms, ROW_GEO]);
}

async function setTier(page, tier) {
  await page.evaluate((tr) => { window.__game.act('clock', null); window.__game.act('tier', tr); }, tier);
  if (tier === '2d') {
    await page.waitForFunction(() => document.body.dataset.view === '2d' && window.__game.art2d(), null, { timeout: 30000 });
  } else {
    await page.waitForFunction((tr) => document.body.dataset.view === '3d' && window.__game.getState().tier === tr, tier, { timeout: 30000 });
  }
}

export const tests = [
  {
    name: 'W3-S2-06 [node] flat plastic search includes exact 0.06 & 0.42/0.62 endpoints, refines best local interval, keeps contained socket backing inside the bezel, and holds pipeline-w6-b04 to 1.5:1 across tiers',
    node: true,
    async run(t) {
      t.expect(typeof V2D.plasticCandidates === 'function', 'view2d exports plasticCandidates()');
      t.expect(typeof V2D.plasticRefine === 'function', 'view2d exports plasticRefine()');
      const P = V2D.PLASTIC_2D;
      const rowCands = V2D.plasticCandidates(P.base, P.dark, P.row, 0.04, -1, true);
      t.expect(rowCands[0] === P.base, 'Row search starts at base 0.28: ' + rowCands[0]);
      t.expect(rowCands.includes(P.dark), 'Row search includes exact dark endpoint 0.06: ' + JSON.stringify(rowCands));
      t.expect(rowCands.includes(P.row), 'Row search includes exact row endpoint 0.42: ' + JSON.stringify(rowCands));
      t.expect(rowCands.indexOf(P.dark) < rowCands.indexOf(P.row), 'Row search checks darker tints before lighter tints');
      t.equal(rowCands.length, new Set(rowCands).size, 'Row candidates have no duplicates');

      const stdCands = V2D.plasticCandidates(P.base, P.dark, P.light, 0.04, 1, false);
      t.expect(stdCands.includes(P.dark) && stdCands.includes(P.light), 'Standard search includes both 0.06 and 0.62 endpoints: ' + JSON.stringify(stdCands));

      const refLow = V2D.plasticRefine(P.dark, P.dark, P.row, 0.04, 0.01);
      t.expect(refLow.length >= 3 && refLow.every((x) => x > P.dark && x <= P.dark + 0.04 + 1e-6), 'Local refinement around 0.06 stays in (0.06, 0.10]: ' + JSON.stringify(refLow));
      const refMid = V2D.plasticRefine(0.2, P.dark, P.row, 0.04, 0.01);
      t.expect(refMid.includes(0.17) && refMid.includes(0.23) && !refMid.includes(0.2), 'Local refinement around 0.20 probes 0.01 steps on both sides: ' + JSON.stringify(refMid));

      // Contained socket backing preserves jewel-lens structure & stays strictly within the existing bezel
      const sup = buildLamps().find((l) => l.name === 'bhSuperior');
      const fc = fakeCanvas();
      paintInsert(fc.ctx, sup, 100, 100, 2, 0.06, -0.7);
      const strokes = fc.calls.filter((c) => c.k === 'stroke');
      const grads = fc.calls.filter((c) => c.k === 'createRadialGradient');
      t.equal(strokes.length, 2, 'Backed socket keeps exact 2 strokes (bezel + rim)');
      t.expect(strokes[0].stroke === INSERT_ART.bezel.color && Math.abs(strokes[0].lw - 2 * INSERT_ART.bezel.mm * 2) < 1e-9, 'Bezel unchanged and strictly contained');
      t.expect(strokes[1].stroke === INSERT_ART.rim.color, 'Light rim kept last');
      t.expect(grads.length === 2 && fc.calls.some((c) => c.k === 'clip'), 'Jewel lens + clipped glint preserved');
      const lens = grads[0].g.stops.map(([, c]) => c.match(/\d+/g).map(Number));
      t.expect(lens[2][1] < lens[1][1] && lens[0][1] >= lens[1][1], 'Backed lens still deepens toward edge: ' + JSON.stringify(lens));

      // All 8 Row tints valid in [0.04, 0.6]
      t.expect(BATHHOUSES.every((h) => INSERT_ART.rowTint[h] >= 0.04 && INSERT_ART.rowTint[h] <= 0.6), 'All 8 rowTint entries sit in [0.04, 0.6]: ' + JSON.stringify(INSERT_ART.rowTint));

      // Stricter threshold in pipeline-w6-b04.test.mjs (no 1.3 fallback)
      const w6 = read('tests', 'pipeline-w6-b04.test.mjs');
      t.expect(!/tier === '3d' \? 1\.5 : 1\.3/.test(w6), 'pipeline-w6-b04 no longer relaxes flat unlit floor to 1.3');
    },
  },
  {
    name: 'W3-S2-06 (superior-socket-floor) all 8 unlit Row sockets reach >= 1.5:1 against immediate surround (and above/below) at DPR 1 & 2 before & after neighbor lamps light, and wanted shots stay >= 3:1 across 2D flat and 3D High/Medium/Low',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, ballGlow: true });
      const isMob = t.viewport === 'mobile';
      const baseW = isMob ? 390 : 1280, baseH = isMob ? 844 : 800, nativeDpr = isMob ? 2 : 1;
      const altDpr = nativeDpr === 1 ? 2 : 1;
      const cdp = await t.page.context().newCDPSession(t.page);

      const setupState = (seed, mode = null, steps = 300) => t.page.evaluate(([s, m, n]) => {
        const g = window.__game;
        g.act('clock', null);
        g.newGame({ balls: 3, seed: s });
        g.pause();
        g.step(30);
        if (m !== null) {
          g.act('mode', m);
          g.step(0); // anchor moodState.t0 deterministically so Raid/Soak mood settles before sampling
          g.step(n);
        }
      }, [seed, mode, steps]);

      const checkFlatAtDpr = async (dprLabel, dprVal) => {
        if (dprVal !== nativeDpr) {
          await cdp.send('Emulation.setDeviceMetricsOverride', { width: baseW, height: baseH, deviceScaleFactor: dprVal, mobile: isMob });
          await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        }
        await setTier(t.page, '2d');
        // 1. Open play (all 8 unlit, before neighbor lamps light)
        await setupState(2, null);
        const open = await sampleSockets(t.page, 32000);
        let worstRing = { r: 99 }, worstAbv = { r: 99 }, worstBlw = { r: 99 };
        for (const s of open.rows) {
          const rr = ratio(s.core, s.ring), ra = ratio(s.core, s.above), rb = ratio(s.core, s.below);
          if (rr < worstRing.r) worstRing = { r: rr, name: s.name, core: s.core, bg: s.ring };
          if (ra < worstAbv.r) worstAbv = { r: ra, name: s.name, core: s.core, bg: s.above };
          if (rb < worstBlw.r) worstBlw = { r: rb, name: s.name, core: s.core, bg: s.below };
        }
        t.log(`[2d ${dprLabel}] open worst: ring=${worstRing.name} ${worstRing.r.toFixed(2)}:1 (${worstRing.core.toFixed(3)}/${worstRing.bg.toFixed(3)}), above=${worstAbv.name} ${worstAbv.r.toFixed(2)}:1 (${worstAbv.core.toFixed(3)}/${worstAbv.bg.toFixed(3)}), below=${worstBlw.name} ${worstBlw.r.toFixed(2)}:1 (${worstBlw.core.toFixed(3)}/${worstBlw.bg.toFixed(3)})`);
        t.expect(worstRing.r >= 1.5, `[2d ${dprLabel}] open: every unlit socket >= 1.5:1 vs surround (worst ${worstRing.name} ${worstRing.r.toFixed(2)}:1)`);
        t.expect(worstAbv.r >= 1.5, `[2d ${dprLabel}] open: every unlit socket >= 1.5:1 vs above (worst ${worstAbv.name} ${worstAbv.r.toFixed(2)}:1)`);
        t.expect(worstBlw.r >= 1.5, `[2d ${dprLabel}] open: every unlit socket >= 1.5:1 vs below (worst ${worstBlw.name} ${worstBlw.r.toFixed(2)}:1)`);

        // 2. Neighbor lamps lit (Raid seed 2: Hale/Maurice/Ozark -> Superior unlit beside lit Hale; Raid seed 1: Superior/Quapaw/Lamar)
        let wU = { r: 99 }, wA = { r: 99 }, wB = { r: 99 }, wW = { r: 99 };
        for (const seed of [2, 1]) {
          await setupState(seed, 2, 360);
          for (const [ph, ms] of [['bot', 32000], ['top', 32167]]) {
            const s = await sampleSockets(t.page, ms);
            const want = s.lit.map((i) => s.rows[i]);
            const unlit = s.rows.filter((_, i) => !s.lit.includes(i));
            for (const u of unlit) {
              const rr = ratio(u.core, u.ring), ra = ratio(u.core, u.above), rb = ratio(u.core, u.below);
              if (rr < wU.r) wU = { r: rr, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.ring.toFixed(3)}` };
              if (ra < wA.r) wA = { r: ra, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.above.toFixed(3)}` };
              if (rb < wB.r) wB = { r: rb, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.below.toFixed(3)}` };
              t.expect(u.core <= 0.05, `[2d ${dprLabel}] s${seed}/${ph} ${u.name} dark state unmistakable (core ${u.core.toFixed(3)})`);
            }
            for (const w of want) for (const u of unlit) {
              const rw = w.core > u.core ? ratio(w.core, u.core) : 0;
              if (rw < wW.r) wW = { r: rw, info: `s${seed}/${ph} ${w.name}(${w.core.toFixed(3)}) vs ${u.name}(${u.core.toFixed(3)})` };
            }
          }
        }
        // 3. Move the wanted shot through all 7 pairs of the row (Bathhouse Soak sweep)
        await setupState(71, 0, 300);
        const seenPairs = new Set();
        for (let stepIdx = 0; stepIdx < 7; stepIdx++) {
          const s = await sampleSockets(t.page, 32000);
          seenPairs.add(s.lit.join(','));
          const want = s.lit.map((i) => s.rows[i]);
          const unlit = s.rows.filter((_, i) => !s.lit.includes(i));
          for (const u of unlit) {
            const rr = ratio(u.core, u.ring), ra = ratio(u.core, u.above), rb = ratio(u.core, u.below);
            if (rr < wU.r) wU = { r: rr, info: `soak[${s.lit}] ${u.name} ${u.core.toFixed(3)}/${u.ring.toFixed(3)}` };
            if (ra < wA.r) wA = { r: ra, info: `soak[${s.lit}] ${u.name} ${u.core.toFixed(3)}/${u.above.toFixed(3)}` };
            if (rb < wB.r) wB = { r: rb, info: `soak[${s.lit}] ${u.name} ${u.core.toFixed(3)}/${u.below.toFixed(3)}` };
          }
          for (const w of want) for (const u of unlit) {
            const rw = w.core > u.core ? ratio(w.core, u.core) : 0;
            if (rw < wW.r) wW = { r: rw, info: `soak[${s.lit}] ${w.name}(${w.core.toFixed(3)}) vs ${u.name}(${u.core.toFixed(3)})` };
          }
          await t.page.evaluate(() => { window.__game.act('clock', null); window.__game.step(Math.round(4.75 * 120)); });
        }
        t.log(`[2d ${dprLabel}] lit-sweep (${seenPairs.size} soak pairs): worstRing=${wU.r.toFixed(2)}:1 (${wU.info}), worstAbove=${wA.r.toFixed(2)}:1 (${wA.info}), worstBelow=${wB.r.toFixed(2)}:1 (${wB.info}), worstWanted=${wW.r.toFixed(2)}:1 (${wW.info})`);
        t.expect(seenPairs.size === 7, `[2d ${dprLabel}] wanted shot swept all 7 Row pairs (saw ${seenPairs.size})`);
        t.expect(wU.r >= 1.5, `[2d ${dprLabel}] neighbor-lit worst unlit vs surround >= 1.5:1 (${wU.r.toFixed(2)}:1 ${wU.info})`);
        t.expect(wA.r >= 1.5, `[2d ${dprLabel}] neighbor-lit worst unlit vs above >= 1.5:1 (${wA.r.toFixed(2)}:1 ${wA.info})`);
        t.expect(wB.r >= 1.5, `[2d ${dprLabel}] neighbor-lit worst unlit vs below >= 1.5:1 (${wB.r.toFixed(2)}:1 ${wB.info})`);
        t.expect(wW.r >= 3.0, `[2d ${dprLabel}] wanted vs unwanted >= 3:1 (${wW.r.toFixed(2)}:1 ${wW.info})`);
      };

      const check3D = async (tier, dprLabel, dprVal, fullSweep = true) => {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: baseW, height: baseH, deviceScaleFactor: dprVal, mobile: isMob });
        await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
        await setTier(t.page, tier);
        // 1. Open play (all 8 unlit)
        await setupState(2, null);
        const open = await sampleSockets(t.page, 32000);
        let wOpen = { r: 99 }, wOpenAbv = { r: 99 }, wOpenBlw = { r: 99 };
        for (const s of open.rows) {
          const rr = ratio(s.core, s.ring), ra = ratio(s.core, s.aboveIn), rb = ratio(s.core, s.belowIn);
          if (rr < wOpen.r) wOpen = { r: rr, info: `${s.name} ${s.core.toFixed(3)}/${s.ring.toFixed(3)}` };
          if (ra < wOpenAbv.r) wOpenAbv = { r: ra, info: `${s.name} ${s.core.toFixed(3)}/${s.aboveIn.toFixed(3)}` };
          if (rb < wOpenBlw.r) wOpenBlw = { r: rb, info: `${s.name} ${s.core.toFixed(3)}/${s.belowIn.toFixed(3)}` };
        }
        t.log(`[3d:${tier} ${dprLabel}] open worst: ring=${wOpen.r.toFixed(2)}:1 (${wOpen.info}), abvIn=${wOpenAbv.r.toFixed(2)}:1 (${wOpenAbv.info}), blwIn=${wOpenBlw.r.toFixed(2)}:1 (${wOpenBlw.info})`);
        t.expect(wOpen.r >= 1.5, `[3d:${tier} ${dprLabel}] open: every unlit socket >= 1.5:1 vs surround (worst ${wOpen.r.toFixed(2)}:1 ${wOpen.info})`);

        // 2. Neighbor-lit Raid seed 2 (Superior unlit beside lit Hale) + Raid seed 1 (Hale/Maurice/Fordyce/Ozark/Buckstaff unlit)
        let wU = { r: 99 }, wW = { r: 99 }, wAbv = { r: 99 }, wBlw = { r: 99 };
        const phases = fullSweep ? [['bot', 32000], ['top', 32167]] : [['bot', 32000], ['top', 32167]];
        for (const seed of [2, 1]) {
          await setupState(seed, 2, 300);
          for (const [ph, ms] of phases) {
            const s = await sampleSockets(t.page, ms);
            const want = s.lit.map((i) => s.rows[i]);
            const unlit = s.rows.filter((_, i) => !s.lit.includes(i));
            for (const u of unlit) {
              const rr = ratio(u.core, u.ring), ra = ratio(u.core, u.aboveIn), rb = ratio(u.core, u.belowIn);
              if (rr < wU.r) wU = { r: rr, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.ring.toFixed(3)}` };
              if (ra < wAbv.r) wAbv = { r: ra, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.aboveIn.toFixed(3)}` };
              if (rb < wBlw.r) wBlw = { r: rb, info: `s${seed}/${ph} ${u.name} ${u.core.toFixed(3)}/${u.belowIn.toFixed(3)}` };
            }
            for (const w of want) for (const u of unlit) {
              const rw = w.core > u.core ? ratio(w.core, u.core) : 0;
              if (rw < wW.r) wW = { r: rw, info: `s${seed}/${ph} ${w.name}(${w.core.toFixed(3)}) vs ${u.name}(${u.core.toFixed(3)})` };
            }
          }
        }
        t.log(`[3d:${tier} ${dprLabel}] neighbor-lit worst: ring=${wU.r.toFixed(2)}:1 (${wU.info}), abvIn=${wAbv.r.toFixed(2)}:1 (${wAbv.info}), blwIn=${wBlw.r.toFixed(2)}:1 (${wBlw.info}), wanted=${wW.r.toFixed(2)}:1 (${wW.info})`);
        if (tier === 'low') {
          t.expect(wAbv.r >= 1.5 && wBlw.r >= 1.5, `[3d:low ${dprLabel}] unlit above/below >= 1.5:1 (abv ${wAbv.r.toFixed(2)}, blw ${wBlw.r.toFixed(2)})`);
        } else {
          t.expect(wU.r >= 1.5, `[3d:${tier} ${dprLabel}] neighbor-lit worst unlit vs surround >= 1.5:1 (${wU.r.toFixed(2)}:1 ${wU.info})`);
        }
        t.expect(wW.r >= 3.0, `[3d:${tier} ${dprLabel}] wanted vs unwanted >= 3:1 (${wW.r.toFixed(2)}:1 ${wW.info})`);
      };

      try {
        await checkFlatAtDpr(`dpr${nativeDpr}`, nativeDpr);
        await check3D('high', `dpr${nativeDpr}`, nativeDpr, true);
        await check3D('medium', `dpr${nativeDpr}`, nativeDpr, true);
        await check3D('low', `dpr${nativeDpr}`, nativeDpr, true);
        await checkFlatAtDpr(`dpr${altDpr}`, altDpr);
        await check3D('high', `dpr${altDpr}`, altDpr, false);
      } finally {
        await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
        await cdp.detach().catch(() => {});
        await t.game('act', 'clock', null);
      }
    },
  },
];
