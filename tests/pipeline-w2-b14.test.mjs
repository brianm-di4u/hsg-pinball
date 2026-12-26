// Pipeline wave 2, batch W2-B14: Flat 2D fallback visual hierarchy parity (W2-S1-05).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALETTE_2D, FLOOR_DARK, FLOOR_TO } from '../src/js/gfx/view2d.js';
import { HIGHLIGHT } from '../src/js/gfx/view3d.js';
import { FEATURE_LABELS } from '../src/js/sim/labels.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b14', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };

function parseColor(c) {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!m) throw new Error('unparsed colour: ' + c);
  return [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
}
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export const tests = [
  {
    name: 'W2-S1-05 2D palette uses muted brass/slate strokes below chrome ball luminance and matches 3D floorDark',
    node: true,
    async run(t) {
      t.equal(PALETTE_2D.wall, '#627082', 'static wall stroke is muted slate #627082');
      t.equal(PALETTE_2D.rubber, '#7c6538', 'rubber stroke is muted brass #7c6538');
      t.equal(PALETTE_2D.rampRail, '#7c6538', 'ramp rail stroke is muted brass #7c6538');
      t.equal(PALETTE_2D.bumperOuter, '#2a9d8f', 'bumper outer ring uses thermal teal #2a9d8f');
      t.equal(PALETTE_2D.bumperInner, '#3fe0c5', 'bumper inner glow uses thermal teal #3fe0c5');
      t.equal(PALETTE_2D.bumperBrass, '#ffd877', 'bumper brass cap/rim uses #ffd877');
      for (const k of ['wall', 'rubber', 'sling', 'target', 'gate', 'rampRail', 'rampRailUpper', 'wireRail', 'post', 'plunger']) {
        const y = lum(parseColor(PALETTE_2D[k]));
        t.expect(y < 150, `${k} (${PALETTE_2D[k]}) luminance ${y.toFixed(1)} stays muted (< 150) below chrome ball`);
      }
      t.equal([FLOOR_DARK, FLOOR_TO], [HIGHLIGHT.floorDark, HIGHLIGHT.floorTo], '2D lower-field floorDark/floorTo match 3D HIGHLIGHT');
    },
  },
  {
    name: 'W2-S1-05 2D fallback skips vis:none, paints thermal teal/brass bumpers, calms wall/ramp strokes below ball luminance, applies lower-field floorDark under highlight, and composites paintLabels()',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tier: '2d', motion: 'reduced', tipsSeen: true, ballGlow: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'placeBall', 242, 300, 0, 0);
      await t.game('step', 0);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      await t.waitFrames(4);
      t.equal((await t.state()).view, '2d', '2D fallback active');
      await shot(t, 'w2-s1-05-highlight-on');

      const tsLab = FEATURE_LABELS.find((l) => l[0] === 'THERMAL SPRINGS');
      const readOn = await t.page.evaluate(([tsX, tsY]) => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dpr = c.width / r.width;
        const pxAt = (x, y) => {
          const p = g.viewScreen(x, y);
          const d = ctx.getImageData(Math.round(p[0] * dpr), Math.round(p[1] * dpr), 1, 1).data;
          return [d[0], d[1], d[2]];
        };
        const lumOf = ([R, G, B]) => 0.2126 * R + 0.7152 * G + 0.0722 * B;
        const patchLum = (x, y, half = 6) => {
          const a = g.viewScreen(x - half, y + half), b = g.viewScreen(x + half, y - half);
          const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dpr)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dpr));
          const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dpr)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dpr));
          const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
          let sum = 0, max = 0, brass = 0, n = d.length / 4;
          for (let i = 0; i < d.length; i += 4) {
            const yv = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            sum += yv; if (yv > max) max = yv;
            // SPA CITY inlaid brass #8e743b (142, 116, 59) since W2-S1-04 (b141447); Ruling 59 tight probe
            if (Math.abs(d[i] - 142) <= 8 && Math.abs(d[i + 1] - 116) <= 8 && Math.abs(d[i + 2] - 59) <= 8) brass++;
          }
          return { mean: sum / n, max, brass };
        };
        const boxColor = (xA, yA, xB, yB, rgb, tol) => {
          const a = g.viewScreen(xA, yB), b = g.viewScreen(xB, yA);
          const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dpr)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dpr));
          const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dpr)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dpr));
          const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
          let hits = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (Math.abs(d[i] - rgb[0]) <= tol && Math.abs(d[i + 1] - rgb[1]) <= tol && Math.abs(d[i + 2] - rgb[2]) <= tol) hits++;
          }
          return hits;
        };
        const scanCap = (xA, yA, xB, yB) => {
          const a = g.viewScreen(xA, yB), b = g.viewScreen(xB, yA);
          const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dpr)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dpr));
          const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dpr)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dpr));
          const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
          let dark = 0, bright = 0, brass = 0, pink = 0;
          for (let i = 0; i < d.length; i += 4) {
            const R = d[i], G = d[i + 1], B = d[i + 2];
            if (R < 30 && G < 30 && B < 42) dark++;
            if (0.2126 * R + 0.7152 * G + 0.0722 * B > 175) bright++;
            if (R > 200 && G > 165 && B < 155) brass++;
            if (R > 210 && G < 130 && B > 120) pink++;
          }
          return { dark, bright, brass, pink };
        };
        return {
          hl: g.highlight(),
          labelLayer: g.labelLayer(),
          labelCount: (g.labelInfo() || []).length,
          ballMax: patchLum(242, 300, 9).max,
          wallPx: pxAt(62, 720),
          rampPx: pxAt(441, 720),
          wirePx: pxAt(481, 600),
          rubberPx: pxAt(52, 270),
          pondPx: pxAt(242, 787),
          bumperSeat: scanCap(150 - 11, 878 - 11, 150 + 11, 878 + 11),
          bumperCap: scanCap(150 - 27, 878 - 27, 150 + 27, 878 + 27),
          bumperInner: pxAt(150 + 15, 878),
          bumperOuter: pxAt(150 + 21, 878),
          spaCityBrass: boxColor(198, 514, 315, 542, [142, 116, 59], 8),
          lockPx: boxColor(218, 600, 267, 620, [255, 126, 112], 25),
          thermalPx: boxColor(tsX - 10, tsY - 50, tsX + 10, tsY + 50, [255, 176, 138], 25),
          lower: [patchLum(175, 255, 7).mean, patchLum(310, 255, 7).mean, patchLum(242, 195, 7).mean],
          upper: patchLum(215, 920, 7).mean,
        };
      }, [tsLab[1], tsLab[2]]);

      const lumOf = ([R, G, B]) => 0.2126 * R + 0.7152 * G + 0.0722 * B;
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

      // 1. Labels composited (Ruling 59: SPA CITY inlaid brass #8e743b inside its box + LOCK and THERMAL SPRINGS)
      t.equal(readOn.labelLayer, true, '2D labelLayer() is true');
      t.expect(readOn.labelCount >= 32, 'all playfield labels are registered in 2D: ' + readOn.labelCount);
      t.expect(readOn.spaCityBrass >= 40, 'SPA CITY inlaid brass (#8e743b) lettering pixels rendered on 2D canvas: ' + readOn.spaCityBrass);
      t.expect(readOn.lockPx >= 8 && readOn.thermalPx >= 20, `LOCK (${readOn.lockPx}) and THERMAL SPRINGS (${readOn.thermalPx}) pixels rendered on 2D canvas`);

      // 2. Hidden arlingtonBlock (vis: 'none') skipped
      t.expect(dist(readOn.pondPx, [98, 112, 130]) > 15 && dist(readOn.pondPx, [184, 192, 204]) > 15,
        'arlingtonBlock vis:none wall is skipped over Display Spring pond: ' + JSON.stringify(readOn.pondPx));

      // 3. Thermal teal & brass bumpers (W3-S5-07 dark enamel center seat + bright emblem, outer brass rim #ffd877, zero hot pink #ff5aa0; Rulings 39/69)
      t.expect(readOn.bumperSeat.dark >= 10 && readOn.bumperSeat.bright >= 8,
        'bumper center carries dark enamel seat (#09070f) + bright emblem: ' + JSON.stringify(readOn.bumperSeat));
      t.expect(readOn.bumperCap.brass >= 15 && readOn.bumperCap.pink === 0,
        'bumper outer rim renders warm brass #ffd877 with zero hot pink: ' + JSON.stringify(readOn.bumperCap));
      t.expect(readOn.bumperInner[0] < 120 && readOn.bumperInner[1] > 170 && readOn.bumperInner[2] > 150,
        'bumper inner ring is thermal teal #3fe0c5: ' + JSON.stringify(readOn.bumperInner));
      t.expect(readOn.bumperOuter[0] < 110 && readOn.bumperOuter[1] > 125 && readOn.bumperOuter[2] > 115 && readOn.bumperOuter[1] < readOn.bumperInner[1],
        'bumper outer skirt shades toward deep thermal teal #2a9d8f (never hot pink): ' + JSON.stringify(readOn.bumperOuter));

      // 4. Calmed static wall/ramp/wire/rubber strokes stay well below chrome ball luminance
      const wallL = lumOf(readOn.wallPx), rampL = lumOf(readOn.rampPx), wireL = lumOf(readOn.wirePx), rubberL = lumOf(readOn.rubberPx);
      t.expect(readOn.ballMax > 195, 'chrome ball claims peak luminance: ' + readOn.ballMax.toFixed(1));
      t.expect(wallL < 140 && readOn.ballMax - wallL >= 60, `orbitWall muted slate (${JSON.stringify(readOn.wallPx)}, Y=${wallL.toFixed(1)}) sits well below ball (${readOn.ballMax.toFixed(1)})`);
      t.expect(rampL < 140 && readOn.rampPx[0] > readOn.rampPx[2] && readOn.ballMax - rampL >= 60, `rampBlockL muted brass (${JSON.stringify(readOn.rampPx)}, Y=${rampL.toFixed(1)}) sits well below ball`);
      t.expect(wireL < 145 && readOn.ballMax - wireL >= 55, `wireL muted slate (${JSON.stringify(readOn.wirePx)}, Y=${wireL.toFixed(1)}) sits well below ball`);
      t.expect(rubberL < 140 && readOn.ballMax - rubberL >= 60, `dividerL rubber muted brass (${JSON.stringify(readOn.rubberPx)}, Y=${rubberL.toFixed(1)}) sits well below ball`);

      // 5. Lower-field floorDark toggles cleanly with Ball highlight setting
      t.equal(readOn.hl.floorDark, FLOOR_DARK, 'highlightInfo reports active floorDark=0.40 when ballGlow is on');
      t.equal(readOn.hl.rims, 1, 'highlightInfo reports 1 active ball rim');

      await t.game('applySettings', { ballGlow: false });
      await t.waitFrames(4);
      await shot(t, 'w2-s1-05-highlight-off');

      const readOff = await t.page.evaluate(() => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dpr = c.width / r.width;
        const patchMean = (x, y, half = 7) => {
          const a = g.viewScreen(x - half, y + half), b = g.viewScreen(x + half, y - half);
          const x0 = Math.max(0, Math.round(Math.min(a[0], b[0]) * dpr)), y0 = Math.max(0, Math.round(Math.min(a[1], b[1]) * dpr));
          const x1 = Math.min(c.width - 1, Math.round(Math.max(a[0], b[0]) * dpr)), y1 = Math.min(c.height - 1, Math.round(Math.max(a[1], b[1]) * dpr));
          const d = ctx.getImageData(x0, y0, Math.max(1, x1 - x0 + 1), Math.max(1, y1 - y0 + 1)).data;
          let sum = 0, n = d.length / 4;
          for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          return sum / n;
        };
        return {
          hl: g.highlight(),
          lower: [patchMean(175, 255), patchMean(310, 255), patchMean(242, 195)],
          upper: patchMean(215, 920),
        };
      });

      t.equal(readOff.hl.floorDark, 0, 'highlightInfo reports floorDark=0 when ballGlow is off');
      t.equal(readOff.hl.rims, 0, 'highlightInfo reports 0 rims when ballGlow is off');
      const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
      const lowOn = avg(readOn.lower), lowOff = avg(readOff.lower);
      t.expect(lowOff > lowOn * 1.18 && lowOff - lowOn > 5, `lower-field floorDark darkens lower playfield under highlight (on=${lowOn.toFixed(1)}, off=${lowOff.toFixed(1)})`);
      t.expect(Math.abs(readOff.upper - readOn.upper) < 1.5, `upper playfield above FLOOR_TO is untouched by floorDark (on=${readOn.upper.toFixed(1)}, off=${readOff.upper.toFixed(1)})`);

      await t.game('applySettings', { ballGlow: true, tier: 'auto' });
    },
  },
];
