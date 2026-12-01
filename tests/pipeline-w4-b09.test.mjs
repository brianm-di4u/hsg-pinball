// Pipeline wave 4, batch W4-B09: WF-3 environmental storytelling & scale (W3-S3-03 cabinet walnut wood-grain, gilded scallop-and-sculpin apron border + drain-trough scuffs, shooter-lane ball-roll groove & strike-plate floor trim).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { paintPlayfield, paintPullScale, SHOOTER_WEAR } from '../src/js/gfx/playfield.js';
import { MODE_ART } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec), L = buildLamps(T);

const shot = async (t, name, clip) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b09', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png'), ...(clip ? { clip } : {}) });
};

function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    const get = (o, k) => {
      if (k in o) return o[k];
      if (/^create.*Gradient$/.test(String(k))) return (...a) => ({ kind: String(k), a, stops: [], addColorStop(o2, c) { this.stops.push([o2, c]); } });
      if (k === 'measureText') return (q) => ({ width: q.length * 5 });
      return (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle }); };
    };
    return new Proxy(st, { get, set: (o, k, v) => { o[k] = v; return true; } });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, done() { delete globalThis.document; } };
}

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W3-S3-03
  {
    name: 'W3-S3-03 shooter lane paints walnut grain, a dark ball-roll groove with resting dimple, brass strike-plate floor trim, and preserves A-P-S pull scale (CD-WF1-04)',
    node: true,
    async run(t) {
      const f = fakeCanvas();
      try {
        const k = 2, X = (x) => x * k, Y = (y) => (T.height - y) * k;
        const cx = (T.plunger.x0 + T.plunger.x1) / 2, S = SHOOTER_WEAR;
        paintPlayfield(T, L, {}, k);

        // 1. Dark ball-roll groove centered along the shooter plunge track
        const groove = f.calls.find((c) => c.k === 'fillRect'
          && Math.abs(c.a[0] - X(cx - S.grooveW / 2)) < 0.5
          && Math.abs(c.a[2] - S.grooveW * k) < 0.5
          && Math.abs(c.a[3] - (S.grooveY1 - S.grooveY0) * k) < 0.5);
        t.expect(!!groove && groove.fill && groove.fill.kind === 'createLinearGradient', 'shooter lane draws centered ball-roll groove gradient');

        // 2. Resting-ball patina dimple at S.dimpleY
        const dimple = f.calls.find((c) => c.k === 'arc'
          && Math.abs(c.a[0] - X(cx)) < 0.5
          && Math.abs(c.a[1] - Y(S.dimpleY)) < 0.5
          && c.fill && c.fill.kind === 'createRadialGradient');
        t.expect(!!dimple, 'shooter lane paints resting-ball patina dimple above plunger tip');

        // 3. Brushed-brass plunger strike-plate floor trim + 2 mounting screws
        const P = S.plate;
        const plateFill = f.calls.find((c) => c.k === 'fillRect'
          && Math.abs(c.a[0] - X(P.x0)) < 0.5
          && Math.abs(c.a[2] - (P.x1 - P.x0) * k) < 0.5
          && Math.abs(c.a[3] - (P.y1 - P.y0) * k) < 0.5
          && c.fill && c.fill.kind === 'createLinearGradient');
        t.expect(!!plateFill, 'shooter lane paints brushed-brass plunger strike-plate floor trim');
        const screws = f.calls.filter((c) => c.k === 'arc' && c.fill === '#5c4214' && Math.abs(c.a[1] - Y((P.y0 + P.y1) / 2)) < 0.5);
        t.equal(screws.length, 2, 'strike plate has two recessed mounting screw heads');

        // 4. Calibrated A-P-S pull scale still draws truthful A-P-S order (CD-WF1-04)
        f.calls.length = 0;
        paintPullScale(T, 10);
        const letters = f.calls.filter((c) => c.k === 'fillText').map((c) => [c.a[0], c.a[2]]).sort((a, b) => a[1] - b[1]).map((q) => q[0]).join('');
        t.equal(letters, 'APS', 'pull scale keeps physically truthful A-P-S order');
      } finally { f.done(); }
    },
  },
  {
    name: 'W3-S3-03 cabinet binds tiling walnut wood-grain + brass-corner-wear map, apron adds gilded scallop-and-sculpin Deco arch border + drain-trough metallic scuffing while preserving cards & Rokkitt Bold',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 10);
      // Place ball mid-table so #b-launch hides on mobile and full apron + shooter lane are unobstructed
      await t.game('act', 'placeBall', 242, 420, 0, 0);
      await t.game('setState', { ball: { inLane: false, launched: true } });
      await t.game('step', 2);
      await t.waitFrames(4);

      const s = await t.state();
      t.equal(s.view, '3d', '3D view active');
      const hw = await t.game('hardwareInfo');

      // 1. M.wood tiling walnut wood-grain + brass corner wear
      t.expect(!!hw.cabinet && hw.cabinet.textured && hw.cabinet.tiling, 'cabinet M.wood carries a tiling procedural walnut texture: ' + JSON.stringify(hw.cabinet));
      t.equal(hw.cabinet.size, [256, 256], 'walnut canvas stays compact 256x256 (<= 400k px, CD-WF3-03)');
      t.expect(hw.cabinet.mean >= 24 && hw.cabinet.mean <= 65, `walnut base stays dark cabinet walnut (mean ${hw.cabinet.mean})`);
      t.expect(hw.cabinet.grainStd >= 4.0, `walnut canvas shows visible grain variation (std ${hw.cabinet.grainStd})`);
      t.expect(hw.cabinet.brassPx >= 60, `walnut canvas includes subtle antique-brass corner wear (${hw.cabinet.brassPx} px)`);

      // 2. Apron gilded scallop-and-sculpin Deco arch border + drain-trough metallic scuffing
      t.equal(hw.apron.scallopSculpin, true, 'apron draws gilded scallop-and-sculpin Deco arch border (town-content.md §13)');
      t.expect(hw.apron.borderGoldPx >= 1500, `apron top/bottom scallop-and-sculpin frieze gold pixels (${hw.apron.borderGoldPx}) >= 1500`);
      t.expect(hw.apron.drainScuffPx >= 120, `apron drain trough includes subtle metallic scuff streaks (${hw.apron.drainScuffPx} px)`);

      // 3. Existing Rokkitt Bold apron cards & mobile touch left card / right scrollwork remain intact
      t.expect(/^(700|bold)\s+.*Rokkitt/.test(hw.fonts.used.apron || ''), 'apron uses Rokkitt Bold (CD-WF0-03): ' + hw.fonts.used.apron);
      if (t.viewport === 'mobile') {
        t.equal(hw.apron.cards, [{ side: 'L', lines: ['THE VAPORS', 'STARTS MODES'] }], 'mobile keeps unobstructed left card');
        t.equal([hw.apron.leftCream, hw.apron.rightCream, hw.apron.rightScrollwork], [true, false, true], 'mobile right apron keeps dark scrollwork');
        t.expect(hw.apron.rightGoldPx >= 400 && hw.apron.rightGoldPx <= 12000, `mobile right scrollwork gold px (${hw.apron.rightGoldPx}) intact`);
      } else {
        t.equal(hw.apron.cards, [
          { side: 'L', lines: ['RAMP LIGHTS LOCK', '143°F = 2X BOIL'] },
          { side: 'R', lines: ['THE VAPORS', 'STARTS MODES'] },
        ], 'desktop keeps both concise rule cards');
        t.equal([hw.apron.leftCream, hw.apron.rightCream], [true, true], 'desktop paints both cream cards');
      }

      // 4. 3D brass plunger strike plate + collar remain intact
      t.expect(!!hw.plunger.plate && !!hw.plunger.collar, '3D brass plunger strike plate and collar present');

      // Capture full table + lower apron/shooter-lane close-up for visual inspection
      await shot(t, 'w3-s3-03-table');
      const glRect = await t.page.evaluate(() => { const r = document.getElementById('gl').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      await shot(t, 'w3-s3-03-apron-lane', { x: Math.max(0, glRect.x), y: Math.max(0, glRect.y + glRect.h * 0.62), width: glRect.w, height: glRect.h * 0.38 });
    },
  },
  // ------------------------------------------------------------------------------------------------------ W3-S3-05
  {
    name: 'W3-S3-05 PROMPTS.md marks v1.0 backglass retired, protects v1.1.0 backglass untouched (CD-WF2-01), notes Oaklawn flat-track grandstand polish, and view3d night-grades pf-derby',
    node: true,
    async run(t) {
      const prompts = fs.readFileSync(path.join(GAME, 'art-src', 'PROMPTS.md'), 'utf8');
      t.expect(/pilot-backglass\.png.*retired v1\.0/i.test(prompts), 'PROMPTS.md Pieces table marks pilot-backglass.png as retired v1.0');
      t.expect(/backglass\.webp.*v1\.1\.0.*CD-WF2-01/i.test(prompts), 'PROMPTS.md Revisions documents v1.1.0 backglass protected per CD-WF2-01');
      t.expect(/pf-derby\.webp/i.test(prompts) && /flat-land Oaklawn/i.test(prompts) && /grandstand/i.test(prompts), 'PROMPTS.md records Oaklawn flat-track grandstand guidance for future art-workstation polish');
      t.expect(/no Bathhouse Row domes/i.test(prompts), 'PROMPTS.md calls out removing Bathhouse Row domes/towers/steaming cliffs if pf-derby is repainted');

      // Runtime night-grade multiply tint for pf-derby is stronger (darker & cooler) than the default MODE_ART.night.all
      const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
      const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const derbyHex = MODE_ART.night && MODE_ART.night['pf-derby'];
      const allHex = MODE_ART.night && MODE_ART.night.all;
      t.expect(/^#[0-9a-f]{6}$/i.test(derbyHex || '') && /^#[0-9a-f]{6}$/i.test(allHex || ''), `MODE_ART.night defines hex tints: derby=${derbyHex}, all=${allHex}`);
      t.expect(lum(rgb(derbyHex)) < lum(rgb(allHex)), `pf-derby night tint (${derbyHex}) grades darker than default (${allHex})`);
      t.expect(rgb(derbyHex)[2] > rgb(derbyHex)[0], `pf-derby night tint (${derbyHex}) shifts cool midnight-violet (B > R)`);

      // Protected v1.1.0 backglass archive and art pack entry remain intact (CD-WF2-01)
      t.expect(fs.existsSync(path.join(GAME, 'art-src', 'packed', 'backglass.webp')), 'archived v1.1.0 backglass.webp exists');
      const artPack = fs.readFileSync(path.join(GAME, 'assets', 'art.js'), 'utf8');
      t.expect(/"backglass":"data:image\/webp;base64,/.test(artPack), 'assets/art.js ships intact backglass WebP data URL');
    },
  },
];
