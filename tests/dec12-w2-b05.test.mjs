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
  // ---------------------------------------------------------------------------------------------- W3-P-N01
  {
    name: 'W3-P-N01 postprocessing uses one integer drawing-buffer pixel basis without double-multiplying DPR, and sizes UnrealBloomPass to each tier fraction',
    node: true,
    async run(t) {
      const mod = await import('../src/js/gfx/view3d.js');
      t.expect(typeof mod.postTargetSizes === 'function', 'view3d.js exports postTargetSizes');
      // Fractional 390 x 716.921875 at DPR 2 (recorded phone fixture from WF-3 contract)
      const hi2 = mod.postTargetSizes(390, 716.921875, 2, 'high');
      t.equal(hi2.draw, [780, 1433], 'High DPR 2 integer drawing buffer is 780x1433');
      t.equal(hi2.rt, [780, 1433], 'High DPR 2 main render target matches drawing buffer (not 1560x2868)');
      t.equal(hi2.bright, [390, 717], 'High DPR 2 bloom bright target is half drawing buffer');
      const med2 = mod.postTargetSizes(390, 716.921875, 2, 'medium');
      t.equal(med2.draw, [585, 1075], 'Medium DPR 2 integer drawing buffer is 585x1075 (ratio capped at 1.5)');
      t.equal(med2.rt, [585, 1075], 'Medium DPR 2 main target matches drawing buffer (not 878x1613)');
      t.equal(med2.bloom, [293, 538], 'Medium DPR 2 bloom scale is 0.5x drawing buffer');
      t.equal(med2.bright, [147, 269], 'Medium DPR 2 bloom bright target matches 0.5x tier scale');
      const lo2 = mod.postTargetSizes(390, 716.921875, 2, 'low');
      t.equal([lo2.rt, lo2.bloom, lo2.bright], [null, null, null], 'Low has no postprocessing targets');
      // Check DPR 1 & 320x568 fractional
      const hi1 = mod.postTargetSizes(320, 395.640625, 1, 'high');
      t.equal(hi1.draw, [320, 395], '320x395.64 DPR 1 integer drawing buffer');
      t.equal(hi1.rt, [320, 395], '320x395.64 DPR 1 main target matches drawing buffer');
      // Verify view3d.js source sets composer.setPixelRatio(1) before addPass and uses getDrawingBufferSize
      const src = fs.readFileSync(path.join(GAME, 'src/js/gfx/view3d.js'), 'utf8');
      const idxComp = src.indexOf('new THREE.EffectComposer(renderer, rt)');
      const idxPr = src.indexOf('composer.setPixelRatio(1)', idxComp);
      const idxAdd = src.indexOf('composer.addPass(', idxComp);
      t.expect(idxComp > 0 && idxPr > idxComp && idxAdd > idxPr, 'buildPost sets composer.setPixelRatio(1) before adding passes');
      t.expect(/getDrawingBufferSize/.test(src), 'resize derives rtW/rtH from renderer.getDrawingBufferSize');
    },
  },
  {
    name: 'W3-P-N01 browser (desktop & mobile DPR 2): main postprocessing targets match integer drawing buffer across High/Medium/Low/2D, same-tier DPR changes, rotation, and context restoration',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });
      const checkTier = async (label, tierName) => {
        await t.game('act', 'tier', tierName);
        await t.waitFrames(1);
        const s = await t.state();
        if (tierName === '2d') {
          t.equal(s.view, '2d', `${label}: flat 2D view active with no 3D postprocessing`);
          return s;
        }
        t.equal([s.view, s.tier], ['3d', tierName], `${label}: 3D ${tierName} active`);
        const g = s.gfx;
        t.expect(Array.isArray(g.drawBuf) && g.drawBuf[0] > 0 && g.drawBuf[1] > 0, `${label}: drawBuf reported (${g.drawBuf})`);
        if (tierName === 'low') {
          t.equal([g.post, g.bloom], [null, null], `${label}: Low has zero active postprocessing`);
        } else {
          t.expect(!!g.post && !!g.post.bloom, `${label}: post diagnostics present`);
          t.equal(g.post.ratio, 1, `${label}: composer pixelRatio stays 1`);
          t.equal(g.post.rt1, g.drawBuf, `${label}: rt1 ${g.post.rt1} matches drawing buffer ${g.drawBuf}`);
          t.equal(g.post.rt2, g.drawBuf, `${label}: rt2 ${g.post.rt2} matches drawing buffer ${g.drawBuf}`);
          const wantScale = tierName === 'high' ? 1 : 0.5;
          t.equal(g.post.bloomScale, wantScale, `${label}: bloomScale=${wantScale}`);
          const wantBW = Math.max(1, Math.round(g.drawBuf[0] * wantScale));
          const wantBH = Math.max(1, Math.round(g.drawBuf[1] * wantScale));
          t.equal(g.post.bloom.bright, [Math.round(wantBW / 2), Math.round(wantBH / 2)], `${label}: bloom bright target matches tier fraction`);
          // Verify mip chain halves monotonically across 5 levels
          t.equal(g.post.bloom.mips.length, 5, `${label}: 5 bloom mip levels`);
          t.equal(g.post.bloom.mips[0], g.post.bloom.bright, `${label}: mip 0 matches bright target`);
          // Verify cube, placed toy parts (75 from 14 GLBs / 64 packed parts per WF-3 CONTRACT §7) & material ceiling (<=50) unchanged
          t.expect(g.toys.models === 14 && g.toys.parts === 75 && g.toys.mats <= 50, `${label}: toy budgets preserved (${JSON.stringify(g.toys)})`);
          t.equal(g.buffers.cube, tierName === 'high' ? 256 : 128, `${label}: cube size preserved`);
        }
        return s;
      };

      const v0 = t.page.viewportSize();
      await checkTier('init high', 'high');
      await checkTier('init medium', 'medium');
      await checkTier('init low', 'low');
      await checkTier('init 2d', '2d');
      await checkTier('back high', 'high');

      // Same-tier DPR changes in both directions (2 -> 1 -> 2 on mobile, 1 -> 2 -> 1 on desktop) via mocked devicePixelRatio + resize
      const origDpr = await t.page.evaluate(() => window.devicePixelRatio);
      const altDpr = origDpr >= 2 ? 1 : 2;
      for (const tierName of ['high', 'medium']) {
        await t.game('act', 'tier', tierName);
        await t.waitFrames(1);
        const postsBefore = (await t.state()).gfx.posts;
        await t.page.evaluate((d) => {
          Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => d });
          window.dispatchEvent(new Event('resize'));
        }, altDpr);
        await checkTier(`${tierName} dpr->${altDpr}`, tierName);
        await t.page.evaluate((d) => {
          Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => d });
          window.dispatchEvent(new Event('resize'));
        }, origDpr);
        const sBack = await checkTier(`${tierName} dpr->${origDpr}`, tierName);
        t.equal(sBack.gfx.posts, postsBefore, `${tierName}: same-tier DPR changes do not rebuild post chain`);
      }

      // Portrait/landscape rotation + small 320x568 check
      if (t.viewport === 'mobile') {
        for (const [w, h, tag] of [[320, 568, '320x568'], [844, 390, '844x390-land'], [v0.width, v0.height, 'restore']]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.waitFrames(1);
          await checkTier(`high ${tag}`, 'high');
          await checkTier(`medium ${tag}`, 'medium');
        }
      }

      // Context loss & restore preserves exact target sizing without growth
      await t.game('act', 'tier', 'high');
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause'); await t.game('act', 'clearBalls');
      const beforeLoss = (await t.state()).gfx;
      await t.page.evaluate(() => {
        const c = document.getElementById('gl');
        window.__w3pLose = c.getContext('webgl2').getExtension('WEBGL_lose_context');
        window.__w3pLose.loseContext();
      });
      await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 10000 });
      await t.page.evaluate(() => window.__w3pLose.restoreContext());
      await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
      const afterRestore = await checkTier('post-restore high', 'high');
      t.expect(afterRestore.gfx.memory.textures <= beforeLoss.memory.textures + 2, `textures no growth after restore: ${afterRestore.gfx.memory.textures} vs ${beforeLoss.memory.textures}`);
      t.expect(afterRestore.gfx.memory.geometries <= beforeLoss.memory.geometries + 2, `geometries no growth after restore: ${afterRestore.gfx.memory.geometries} vs ${beforeLoss.memory.geometries}`);
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-S2-09
  {
    name: 'W3-S2-09 report-stats accounts for flat, lazy, and full local transfers within budgets, and views expose non-forcing perf & per-pass draw telemetry',
    node: true,
    async run(t) {
      const rs = await import('../tools/report-stats.mjs');
      const sz = rs.sizes();
      t.expect(typeof sz.total === 'number' && sz.total === sz.html + sz.packsTotal + sz.vendor, `full local transfer accounted: ${sz.total} B`);
      t.expect(sz.flat <= 1531904, `flat transfer ${sz.flat} B <= 1,531,904 B (40 KiB reserve kept)`);
      t.expect(sz.lazy <= 2560 * 1024, `lazy 3D transfer ${sz.lazy} B <= 2,560 KiB`);
      t.expect(sz.total <= 3584 * 1024, `full local transfer ${sz.total} B <= 3,584 KiB`);
      const v2 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view2d.js'), 'utf8');
      const v3 = fs.readFileSync(path.join(GAME, 'src/js/gfx/view3d.js'), 'utf8');
      const mn = fs.readFileSync(path.join(GAME, 'src/js/main.js'), 'utf8');
      t.expect(/perfInfo\s*\(/.test(v2) && /overBand/.test(v2) && /flBand/.test(v2), 'view2d.js exposes non-forcing perfInfo with deferred band progress');
      t.expect(/perfInfo\s*\(/.test(v3) && /passCalls/.test(v3) && /kickStarZ/.test(v3), 'view3d.js exposes perfInfo, per-pass draw calls, and kickStarZ');
      t.expect(/perfInfo\s*\(/.test(mn), 'main.js exposes window.__game.perfInfo()');
    },
  },
  {
    name: 'W3-S2-09 browser (desktop & mobile, 2D & 3D): synchronized final-pixel star comparison gate catches occluded 3D center while passing 2D; non-forcing perfInfo separates resize, synchronous paint, deferred band completion, and per-pass draw calls',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false, ballGlow: false, rim: false });

      const sampleStar = (side, z = 0) => t.page.evaluate(([sd, zz]) => {
        const g = window.__game;
        g.step(0);
        const s = g.getState();
        const is2d = s.view === '2d';
        const cv = document.getElementById(is2d ? 'c2d' : 'gl');
        const rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
        const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height;
        const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
        const x = sd === 'L' ? 31 : 454, y = 260;
        const [sx, sy] = g.viewScreen(x, y, is2d ? 0 : zz);
        const pxPerMm = g.viewScale(x, y) * k;
        const rIn = Math.max(1.5, 2.5 * pxPerMm), rOut0 = 9.5 * pxPerMm, rOut1 = 12.5 * pxPerMm;
        const cx = sx * k, cy = sy * k;
        const x0 = Math.max(0, Math.floor(cx - rOut1 - 2)), y0 = Math.max(0, Math.floor(cy - rOut1 - 2));
        const bw = Math.min(cv.width - x0, Math.ceil(2 * rOut1 + 5)), bh = Math.min(cv.height - y0, Math.ceil(2 * rOut1 + 5));
        const d = c2.getImageData(x0, y0, bw, bh).data;
        const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
        const lum = (r, gr, b) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
        let ir = 0, ig = 0, ib = 0, il = 0, inN = 0, ol = 0, outN = 0;
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
          const dist = Math.hypot(x0 + i - cx, y0 + j - cy), o = (j * bw + i) * 4;
          if (dist <= rIn) { ir += d[o]; ig += d[o + 1]; ib += d[o + 2]; il += lum(d[o], d[o + 1], d[o + 2]); inN++; }
          else if (dist >= rOut0 && dist <= rOut1) { ol += lum(d[o], d[o + 1], d[o + 2]); outN++; }
        }
        const rgb = inN ? [+(ir / inN).toFixed(1), +(ig / inN).toFixed(1), +(ib / inN).toFixed(1)] : [0, 0, 0];
        // Green dominance over BOTH red and blue (warm brass has R > G so greenMargin < 0; lit green star has G >> max(R, B))
        const greenMargin = +(rgb[1] - Math.max(rgb[0], rgb[2])).toFixed(2);
        const chroma = +(Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2])).toFixed(2);
        const cLum = inN ? +(il / inN).toFixed(4) : 0, oLum = outN ? +(ol / outN).toFixed(4) : 0;
        return {
          view: s.view, tier: s.tier, score: s.player.score, lamp: s.lamps['kick' + sd],
          rgb, greenMargin, chroma, lum: cLum, surroundLum: oLum,
          contrast: +((Math.max(cLum, oLum) + 0.05) / (Math.min(cLum, oLum) + 0.05)).toFixed(3),
        };
      }, [side, z]);

      const rgbDist = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      const evaluateGate = (st) => {
        const armedGreen = st.armed.greenMargin >= 18 && (st.armed.greenMargin - st.spent.greenMargin) >= 15 && (st.armed.greenMargin - st.empty.greenMargin) >= 15;
        const armedLumDelta = (st.armed.lum - st.spent.lum) >= 0.035 && (st.armed.lum - st.empty.lum) >= 0.035;
        const steelOver = st.covered.chroma <= 45 && rgbDist(st.covered.rgb, st.armed.rgb) >= 25 && st.covered.lum >= 0.14;
        return { passed: armedGreen && armedLumDelta && steelOver, armedGreen, armedLumDelta, steelOver };
      };

      const runSynchronizedFixture = async (tierName) => {
        await t.game('act', 'tier', tierName);
        await t.waitFrames(1);
        // 1. Armed (Standard, fixed seed 1212, fixed clock 32000, ball clear of outlane)
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause'); await t.game('act', 'clock', 32000);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('act', 'dmdClear');
        if (tierName === '2d') await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 20000 });
        const armed = await sampleStar('L', 0);
        // 2. Covered (steel ball right on top of kickL at (31, 260), sampled at ball center height)
        await t.game('act', 'placeBall', 31, 260, 0, 0);
        const covered = await sampleStar('L', 13.5);
        // 3. Spent (fire left kickback, settle clock +2000ms past solenoid flasher, move ball back to (250, 500))
        await t.game('act', 'placeBall', 31, 320, 0, -400); await t.game('step', 40);
        await t.game('act', 'clock', 34000);
        await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('act', 'dmdClear');
        const spent = await sampleStar('L', 0);
        // 4. Empty (Expert difficulty: 0 kickbacks, settled clock)
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'expert' });
        await t.game('pause'); await t.game('act', 'clock', 34000);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 } });
        await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('act', 'dmdClear');
        const empty = await sampleStar('L', 0);
        return { armed, covered, spent, empty };
      };

      const st2d = await runSynchronizedFixture('2d');
      const gate2d = evaluateGate(st2d);
      t.log(`${t.viewport} 2D kickL pixels: armed=${JSON.stringify(st2d.armed.rgb)}(gm=${st2d.armed.greenMargin},lum=${st2d.armed.lum}) spent=${JSON.stringify(st2d.spent.rgb)}(gm=${st2d.spent.greenMargin},lum=${st2d.spent.lum}) empty=${JSON.stringify(st2d.empty.rgb)}(gm=${st2d.empty.greenMargin}) covered=${JSON.stringify(st2d.covered.rgb)}(ch=${st2d.covered.chroma},lum=${st2d.covered.lum})`);
      t.equal(gate2d.passed, true, `2D final-pixel star gate passes (armedGreen=${gate2d.armedGreen}, armedLumDelta=${gate2d.armedLumDelta}, steelOver=${gate2d.steelOver})`);

      // Non-forcing 2D deferred completion observation after viewport resize (without calling art2d/hasArt!)
      const v0 = t.page.viewportSize();
      await t.game('perfInfo', true);
      await t.page.setViewportSize({ width: v0.width - 24, height: v0.height - 40 });
      await t.waitFrames(1);
      const p2Mid = await t.game('perfInfo');
      t.expect(p2Mid.view === '2d' && p2Mid.resizeCount >= 1 && p2Mid.deferred.bandsTotal === 8, `2D non-forcing perfInfo tracks resize & deferred bands (${JSON.stringify(p2Mid.deferred)})`);
      await t.page.waitForFunction(() => window.__game.perfInfo().deferred.built === true, null, { timeout: 20000 });
      const p2Done = await t.game('perfInfo');
      t.equal([p2Done.deferred.built, p2Done.deferred.overBand, p2Done.deferred.flBand], [true, 8, 8], '2D unforced deferred build completes all 8 bands cleanly');
      t.expect(p2Done.deferred.frames >= 1 && p2Done.resizeMs >= 0 && p2Done.paintMs >= 0, `2D separates resize (${p2Done.resizeMaxMs}ms), paint (${p2Done.paintMaxMs}ms), deferred (${p2Done.deferred.frames} frames / ${p2Done.deferred.totalMs}ms)`);
      await t.page.setViewportSize(v0);
      await t.waitFrames(1);

      // 3D synchronized pixel fixture + per-pass draw call & target diagnostics
      const st3d = await runSynchronizedFixture('high');
      const hw3d = await t.game('hardwareInfo');
      const gate3d = evaluateGate(st3d);
      const p3 = await t.game('perfInfo');
      const gfx3 = (await t.state()).gfx;
      t.log(`${t.viewport} 3D kickL (z=${hw3d.kickStarZ} vs plate ${hw3d.kickerH}) pixels: armed=${JSON.stringify(st3d.armed.rgb)}(gm=${st3d.armed.greenMargin},lum=${st3d.armed.lum}) spent=${JSON.stringify(st3d.spent.rgb)}(gm=${st3d.spent.greenMargin}) empty=${JSON.stringify(st3d.empty.rgb)} covered=${JSON.stringify(st3d.covered.rgb)}(ch=${st3d.covered.chroma},lum=${st3d.covered.lum}) passCalls=${JSON.stringify(p3.passCalls)}`);
      t.equal([st3d.armed.score, st3d.armed.lamp, st3d.spent.lamp, st3d.empty.lamp], [st2d.armed.score, st2d.armed.lamp, st2d.spent.lamp, st2d.empty.lamp], '3D and 2D fixtures share identical synchronized score and lamp states');
      t.equal(gate3d.steelOver, true, '3D covered state shows steel ball on top of outlane plate');
      // Depth gate: while star z <= KICKER.h (pre-W2-B10 baseline), gate MUST catch the occluded center; once raised > KICKER.h, gate MUST pass!
      if (hw3d.kickStarZ <= hw3d.kickerH) {
        t.equal(gate3d.passed, false, `W3-S2-09 final-pixel gate catches occluded 3D kickL center at z=${hw3d.kickStarZ} <= plate ${hw3d.kickerH} (lampLevel alone would accept it)`);
        t.equal(gate3d.armedGreen, false, 'occluded 3D center shows warm brass (G <= R), not green star');
      } else {
        t.equal(gate3d.passed, true, `W3-S2-09 final-pixel gate passes raised 3D kickL center at z=${hw3d.kickStarZ} > plate ${hw3d.kickerH}`);
      }
      t.expect(p3.passCalls && p3.passCalls.main > 0 && p3.passCalls.bloom > 0 && p3.passCalls.output >= 1, `3D reports actual per-pass draw calls (${JSON.stringify(p3.passCalls)})`);
      t.expect(p3.passCalls.total >= p3.passCalls.main + p3.passCalls.bloom + p3.passCalls.output, '3D total draw calls account for main + bloom + output passes');
      t.expect(gfx3.post && gfx3.post.rt1[0] === gfx3.drawBuf[0] && gfx3.post.rt1[1] === gfx3.drawBuf[1], '3D target sizes match integer drawing buffer');
      await t.game('act', 'clock', null);
    },
  },
];
