// Pipeline dec12 Wave 2, Batch W2-B05 (WF-3 tech_art_pipeline):
// - W3-S5-02 (merged W3-S1-03, W4-S1-09): Keep SHOOT AGAIN save legend clear of both tapered bat sweeps (2D & 3D projected) and check-layout guard
// - W3-P-N01: Single-pixel-basis EffectComposer + explicit tier bloom sizing + integer drawing buffer diagnostics
// - W3-S2-09 (merged W3-S3-10, W3-S5-10): Final-pixel star occlusion gate + non-forcing 2D/3D perf & per-pass draw diagnostics
// - W3-S5-01 (merged W3-S1-06, W3-S1-09, W3-S3-01): Live plaques overflow/strip path at minimum guarded fits + height/camera/font cache invalidation
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, CX, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale, LABEL_MIN_PX, NAME_TAG, TAG_BANDS, nameTagLayout, nameFlashAt } from '../src/js/sim/labels.js';
import { cameraFor, seenOnFloor } from '../src/js/gfx/camera.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const LAMPS = buildLamps();

const corners = (b) => {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => [b.x + a * b.hw * c - d * b.hh * s, b.y + a * b.hw * s + d * b.hh * c]);
};
const apart = (A, B) => [A, B].some((P) => P.some((p, i) => {
  const q = P[(i + 1) % P.length], n = [p[1] - q[1], q[0] - p[0]];
  const on = (S) => S.map((v) => v[0] * n[0] + v[1] * n[1]);
  const a = on(A), b = on(B);
  return Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a);
}));
const batPoly = (f, a) => {
  const c = Math.cos(a), sn = Math.sin(a), b = Math.PI / 2 - Math.asin((f.r0 - f.r1) / f.len), pts = [];
  for (let i = 0; i <= 26; i++) {
    const tip = i <= 8;
    const th = tip ? -b + (2 * b * i) / 8 : b + ((2 * Math.PI - 2 * b) * (i - 9)) / 17;
    const rr = tip ? f.r1 : f.r0, u = (tip ? f.len : 0) + rr * Math.cos(th), v = rr * Math.sin(th);
    pts.push([f.x + u * c - v * sn, f.y + u * sn + v * c]);
  }
  return pts;
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-S5-02
  {
    name: 'W3-S5-02 SHOOT AGAIN sits clear of both tapered bat sweeps (0°, +18°, +22° and full 54° stroke) in 2D and 3D camera projection, clear of the red star and 2X-5X multipliers, and tools/check-layout.mjs guards bat sweeps',
    node: true,
    async run(t) {
      const labels = allLabels(LAMPS);
      const sa = labels.find((l) => l.text === 'SHOOT AGAIN');
      const star = LAMPS.find((l) => l.name === 'shootAgain');
      t.expect(!!sa && !!star, 'SHOOT AGAIN label and shootAgain star exist');
      t.equal([star.x, star.y, star.shape, star.size], [CX, 178, 'star', 11], 'shootAgain red star unchanged at (CX, 178)');
      // Verify flipper geometry & 54 deg stroke unchanged
      t.equal(T.flippers.map((f) => [f.side, f.len, f.r0, f.r1, +((f.stroke * 180) / Math.PI).toFixed(2)]), [['L', 87, 13, 6.5, 54], ['R', 87, 13, 6.5, 54]], 'flipper taper, reach and 54 deg stroke preserved');

      const saPrinted = corners(labelBox(sa, 1));
      const saGrown = corners(labelBox(sa, labelScale(0.55, sa.size, sa.cap)));
      const deg = (d) => (d * Math.PI) / 180;
      let hits2d = 0, hits3d = 0;
      for (const f of T.flippers) {
        const angles = [f.rest, f.rest + f.dir * deg(32), f.rest + f.dir * deg(50), f.rest + f.dir * f.stroke];
        for (let k = 0; k <= 24; k++) angles.push(f.rest + f.dir * f.stroke * (k / 24));
        for (const a of angles) {
          const poly2d = batPoly(f, a);
          if (!apart(poly2d, saPrinted) || !apart(poly2d, saGrown)) hits2d++;
          for (const asp of [0.48, 0.56, 0.62, 0.72]) {
            const cam = cameraFor(asp, T.width, T.height);
            const poly3d = poly2d.map(([x, y]) => seenOnFloor([x, y, 12], cam));
            if (!apart(poly3d, saPrinted) || !apart(poly3d, saGrown)) hits3d++;
          }
        }
      }
      t.equal([hits2d, hits3d], [0, 0], `SHOOT AGAIN (y=${sa.y}) stays clear of both tapered bat sweeps in 2D and 3D camera projection`);
      // Above the red star and below grown 2X..5X labels
      const bg = labelBox(sa, labelScale(0.55, sa.size, sa.cap));
      t.expect(bg.y - bg.hh > star.y + star.size * 1.15, `grown SHOOT AGAIN bottom ${(bg.y - bg.hh).toFixed(1)} clears red star + rim ${(star.y + star.size * 1.15).toFixed(1)}`);
      for (const m of ['2X', '3X', '4X', '5X']) {
        const ml = labels.find((l) => l.text === m);
        const mb = labelBox(ml, labelScale(0.55, ml.size, ml.cap));
        t.expect(bg.y + bg.hh < mb.y - mb.hh, `grown SHOOT AGAIN top ${(bg.y + bg.hh).toFixed(1)} clears grown ${m} bottom ${(mb.y - mb.hh).toFixed(1)}`);
      }
      // tools/check-layout.mjs must explicitly guard bat sweeps
      const clSrc = fs.readFileSync(path.join(GAME, 'tools', 'check-layout.mjs'), 'utf8');
      t.expect(/flippers|bat/i.test(clSrc) && /stroke/.test(clSrc), 'tools/check-layout.mjs checks flipper bat sweeps');
      const r = spawnSync(process.execPath, ['tools/check-layout.mjs'], { cwd: GAME, encoding: 'utf8' });
      t.equal(r.status, 0, 'tools/check-layout.mjs exits 0: ' + (r.stdout || '').trim());
    },
  },
  {
    name: 'W3-S5-02 browser (2D & 3D, desktop & guarded 320x568 @ 130%): holding left, right, and both bats keeps SHOOT AGAIN and shootAgain star unobscured with >=44px controls and stable camera',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });
      const mobile = t.viewport === 'mobile';
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
        await t.game('applySettings', { textScale: 1.3 });
        await t.page.evaluate(() => {
          const s = document.documentElement.style;
          s.setProperty('--sat', '28px'); s.setProperty('--sab', '22px');
        });
        await t.waitFrames(6);
      }
      const sa = allLabels(LAMPS).find((l) => l.text === 'SHOOT AGAIN');
      const flipGeo = T.flippers.map((f) => ({ side: f.side, x: f.x, y: f.y, len: f.len, r1: f.r1 }));
      for (const tier of ['2d', '3d']) {
        if (tier === '2d') { await t.game('act', 'tier', '2d'); await t.waitFrames(2); }
        else { await t.game('act', 'tier', 'high'); await t.waitFrames(2); if ((await t.state()).view !== '3d') continue; }
        await t.game('newGame', { balls: 3, seed: 11, difficulty: 'standard' });
        await t.game('pause'); await t.game('step', 10);
        // Active launch save + extra ball banked check
        await t.game('setState', { ball: { saveUntil: 30 }, player: { extraBalls: 1 } });
        const rect0 = await t.page.evaluate(() => { const r = document.getElementById('table').getBoundingClientRect(); return [r.width, r.height]; });
        // Check rest, left held, right held, both held
        const poses = [[false, false], [true, false], [false, true], [true, true]];
        for (const [lHeld, rHeld] of poses) {
          const snap = await t.page.evaluate(({ L, R, saY, saSize, saCap, flipGeo }) => {
            const g = window.__game;
            g.act('flip', 'L', L); g.act('flip', 'R', R);
            g.step(20);
            const s = g.getState(), angles = g.drawnFlippers(1);
            const k = g.viewScale(242.5, saY);
            const sc = Math.min(saCap, Math.max(1, 9 / (saSize * k)));
            const hw = (11 * saSize * sc * 0.66 + saSize * sc * 0.9) / 2, hh = (saSize * sc * 1.5) / 2;
            const tl = g.viewScreen(242.5 - hw, saY + hh, 0), br = g.viewScreen(242.5 + hw, saY - hh, 0);
            const starC = g.viewScreen(242.5, 178, 0);
            const tips = flipGeo.map((f, i) => {
              const a = angles[i], tx = f.x + f.len * Math.cos(a), ty = f.y + f.len * Math.sin(a);
              return { side: f.side, deg: +(a * 180 / Math.PI).toFixed(1), tipY: +ty.toFixed(2), scr: g.viewScreen(tx, ty + f.r1, s.view === '3d' ? 12 : 0) };
            });
            const tr = document.getElementById('table').getBoundingClientRect();
            const btns = ['#b-menu', '#b-mute', '#b-launch'].map((sel) => {
              const el = document.querySelector(sel);
              if (!el || getComputedStyle(el).visibility === 'hidden') return null;
              const r = el.getBoundingClientRect();
              return { id: el.id, w: r.width, h: r.height };
            }).filter(Boolean);
            return { saRect: [tl[0], tl[1], br[0], br[1]], starY: starC[1], tips, tableRect: [tr.width, tr.height], btns };
          }, { L: lHeld, R: rHeld, saY: sa.y, saSize: sa.size, saCap: sa.cap, flipGeo });
          t.equal(snap.tableRect, rect0, `${tier} pose ${lHeld}/${rHeld}: stable camera/table rect`);
          for (const tip of snap.tips) {
            t.expect(snap.saRect[3] < tip.scr[1], `${tier} pose ${lHeld}/${rHeld} ${tip.side} (${tip.deg} deg): SHOOT AGAIN bottom ${snap.saRect[3].toFixed(1)}px clears bat top ${tip.scr[1].toFixed(1)}px`);
          }
          t.expect(snap.saRect[3] < snap.starY, `${tier} pose ${lHeld}/${rHeld}: SHOOT AGAIN sits above shootAgain star`);
          for (const b of snap.btns) t.expect(b.w >= 43.9 && b.h >= 43.9, `${tier}: ${b.id} >= 44x44 px (${b.w.toFixed(1)}x${b.h.toFixed(1)})`);
        }
        await t.page.evaluate(() => { window.__game.act('flip', 'L', false); window.__game.act('flip', 'R', false); });
      }
      if (mobile) {
        await t.game('applySettings', { textScale: 1 });
        await t.game('backGuard', { android: false });
        await t.page.evaluate(() => { document.documentElement.style.removeProperty('--sat'); document.documentElement.style.removeProperty('--sab'); });
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(4);
      }
    },
  },
];
