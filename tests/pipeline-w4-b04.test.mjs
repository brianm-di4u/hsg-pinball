// Pipeline wave 4, batch W4-B04: WF-2 concept constraints (W2-S2-04 mobile apron gilded Deco scrollwork + unified Rokkitt Bold decals).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DISPLAY_FONT, SANS_FONT } from '../src/js/gfx/playfield.js';
import { DISPLAY } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b04', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-S2-04
  {
    name: 'W2-S2-04 playfield & 3D decals unify on bundled Rokkitt Bold + one geometric sans stack (CD-WF0-03)',
    node: true,
    async run(t) {
      t.expect(/Rokkitt/.test(DISPLAY_FONT) && /Rockwell/.test(DISPLAY_FONT) && /Georgia/.test(DISPLAY_FONT), 'DISPLAY_FONT starts with Rokkitt Bold stack: ' + DISPLAY_FONT);
      t.equal(DISPLAY, DISPLAY_FONT, 'view3d DISPLAY shares playfield DISPLAY_FONT');
      t.expect(/Avenir Next/.test(SANS_FONT) && /sans-serif/.test(SANS_FONT), 'SANS_FONT defines one geometric sans stack: ' + SANS_FONT);
      for (const rel of ['src/js/gfx/playfield.js', 'src/js/gfx/view3d.js']) {
        const src = fs.readFileSync(path.join(GAME, rel), 'utf8');
        t.expect(!/\bFutura\b|Arial Black|Brush Script|Segoe Script|Century Gothic|Trebuchet MS/.test(src), `${rel} has zero off-brand legacy font stacks`);
      }
    },
  },
  {
    name: 'W2-S2-04 3D view awaits document.fonts.ready and paints subtle gilded Art Deco scrollwork on the mobile right apron while preserving left touch card & desktop dual cards',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 10);
      // Launch ball into play so #b-launch hides on mobile and the full apron is clearly visible
      await t.game('act', 'placeBall', 242, 420, 0, 0);
      await t.game('setState', { ball: { inLane: false, launched: true } });
      await t.game('step', 2);
      await t.waitFrames(4);

      const s = await t.state();
      t.equal(s.view, '3d', '3D view active');
      const hw = await t.game('hardwareInfo');
      t.expect(hw.fonts.ready && hw.fonts.loaded, 'document.fonts.ready completed before decal painting: ' + JSON.stringify(hw.fonts));
      for (const k of ['bat', 'cap', 'sign', 'apron', 'name']) {
        t.expect(/^(700|bold)\s+.*Rokkitt/.test(hw.fonts.used[k] || ''), `decal ${k} uses Rokkitt Bold 700: ${hw.fonts.used[k]}`);
      }
      if (t.viewport === 'mobile') {
        t.equal(hw.apron.cards, [{ side: 'L', lines: ['THE VAPORS', 'STARTS MODES'] }], 'mobile apron keeps unobstructed left card (W6-S2-03)');
        t.equal([hw.apron.leftCream, hw.apron.rightCream], [true, false], 'mobile right apron stays dark enamelled (not a cream card)');
        t.equal(hw.apron.rightScrollwork, true, 'mobile apron draws subtle gilded Art Deco scrollwork on right wing');
        t.expect(hw.apron.rightGoldPx >= 400 && hw.apron.rightGoldPx <= 12000, `mobile right apron gilded scrollwork pixels (${hw.apron.rightGoldPx}) are present and subtle`);
      } else {
        t.equal(hw.apron.rightScrollwork, false, 'desktop apron uses both instruction cards instead of scrollwork');
        t.equal([hw.apron.leftCream, hw.apron.rightCream], [true, true], 'desktop apron paints both cream cards');
      }
      await shot(t, 'w2-s2-04-apron');
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S5-08
  {
    name: 'W2-S5-08 portrait mobile .title-art crop frames the Ozark mountain ridge (13.3%) and illuminated Arlington Hotel (17.4%-24.7%) with Central Ave leading up on 390x844 and 320x568',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.waitForFunction(() => /^url\(/.test(getComputedStyle(document.documentElement).getPropertyValue('--backglass').trim()), null, { timeout: 15000 });
      await t.game('scene', 'title');
      for (const [w, h] of [[390, 844], [320, 568]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(4);
        const m = await t.page.evaluate(() => {
          const el = document.querySelector('.screen.title .title-art');
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          // backglass.webp natural ratio is 768 / 1152 = 2 / 3 (cover scales height to width * 1.5)
          const posY = parseFloat(cs.backgroundPositionY);
          const imgH = r.width * 1.5;
          const topPx = (posY / 100) * (imgH - r.height);
          return { w: r.width, h: r.height, posY, topPct: (100 * topPx) / imgH, botPct: (100 * (topPx + r.height)) / imgH };
        });
        const at = `${w}x${h}: `;
        t.expect(m.w > 240 && m.h >= 80, at + `.title-art visible (${m.w.toFixed(0)}x${m.h.toFixed(0)})`);
        t.expect(m.topPct <= 14.5, at + `crop top (${m.topPct.toFixed(1)}%) includes Ozark ridge & sky edge (<= 14.5%, posY=${m.posY}%)`);
        t.expect(m.topPct <= 17.4 && m.botPct >= 25.5, at + `crop (${m.topPct.toFixed(1)}%..${m.botPct.toFixed(1)}%) frames full Arlington Hotel (17.4%..24.7%)`);
        t.expect(m.botPct >= 31.0, at + `crop bottom (${m.botPct.toFixed(1)}%) includes glowing Central Avenue leading up to Arlington (>= 31%)`);
        await shot(t, `w2-s5-08-title-${w}x${h}`);
      }
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
];
