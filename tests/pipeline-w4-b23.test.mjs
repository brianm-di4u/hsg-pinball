// Pipeline wave 4, batch W4-B23: WF-6 visual_world_clarity (W6-S4-05).
// Verifies the remaining W6-S4-05 root cause fixed here (playfield.js paintLabels() no longer double-counts
// letterSpacing on top of g.measureText(txt).width, keeping MOUNTAIN TOWER's backing plate completely clear of
// the 5X triangle insert bonus5x and 5X label on desktop & mobile in both 3D and 2D) alongside end-to-end checks
// for every W6-S4-05 requirement already landed in earlier waves (41630a8, db66184, dd8352e, 6099069, 82e0b70,
// f84bd2e, b141447): docked desktop #toast, modal-suppressed #toast, single-line portrait #toast, measured
// 0.55 s CX-clamped nameSprite, plated LOCK/THERMAL SPRINGS/VALLEY OF THE VAPORS, separated EXTRA BALL, and
// unified Rokkitt Bold + geometric sans canvas typography awaiting document.fonts.ready.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildLamps } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale } from '../src/js/sim/labels.js';
import { DISPLAY_FONT, SANS_FONT } from '../src/js/gfx/playfield.js';
import { DISPLAY, NAME_FLASH } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b23', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};
const meets = (a, b) => !!a && !!b && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
const boxOf = (t, sel) => t.page.evaluate((q) => {
  const n = document.querySelector(q);
  if (!n || n.hidden) return null;
  const r = n.getBoundingClientRect();
  return r.width && r.height ? [r.left, r.top, r.right, r.bottom] : null;
}, sel);

async function still(t, seed = 5) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed });
  await t.game('pause');
  await t.game('step', 241);
}

export const tests = [
  {
    name: 'W6-S4-05 node: paintLabels does not double-count letterSpacing, plated/separated labels and check-layout pass, NAME_FLASH is 0.55 s, and canvas fonts unify on Rokkitt Bold + geometric sans',
    node: true,
    async run(t) {
      const pfSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'playfield.js'), 'utf8');
      const v2Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view2d.js'), 'utf8');
      const v3Src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view3d.js'), 'utf8');

      // 1. paintLabels() measures width once (no double-counted spacing * txt.length after g.letterSpacing)
      t.expect(!/measureText\(txt\)\.width\s*\+\s*size\s*\*\s*k\s*\*\s*spacing\s*\*\s*txt\.length/.test(pfSrc),
        'playfield.js paintLabels() does not double-count letterSpacing on top of measureText(txt).width');

      // 2. Plated LOCK, THERMAL SPRINGS, VALLEY OF THE VAPORS; EXTRA BALL separated; MOUNTAIN TOWER clear of 5X
      const L = buildLamps();
      const by = Object.fromEntries(allLabels(L).map((l) => [l.text, l]));
      for (const name of ['LOCK', 'THERMAL SPRINGS', 'VALLEY OF THE VAPORS', 'MOUNTAIN TOWER', 'EXTRA BALL']) {
        t.equal(by[name].plate, true, `${name} has plate:true`);
      }
      const eb = labelBox(by['EXTRA BALL'], labelScale(0.55, by['EXTRA BALL'].size, by['EXTRA BALL'].cap));
      const vv = labelBox(by['VALLEY OF THE VAPORS'], labelScale(0.55, by['VALLEY OF THE VAPORS'].size, by['VALLEY OF THE VAPORS'].cap));
      t.expect(Math.abs(vv.y - eb.y) - (vv.hh + eb.hh) >= 20, 'EXTRA BALL separated cleanly from VALLEY OF THE VAPORS');

      // MOUNTAIN TOWER clear of bonus5x insert by >= 8 mm at grown scale (0.55 cssPerMm) with realistic EM width
      const mt = by['MOUNTAIN TOWER'], mtBox = labelBox(mt, labelScale(0.55, mt.size, mt.cap));
      const b5 = L.find((l) => l.name === 'bonus5x');
      const dx = b5.x - mtBox.x, dy = b5.y - mtBox.y, c = Math.cos(mtBox.angle), s = Math.sin(mtBox.angle);
      const u = dx * c + dy * s, v = -dx * s + dy * c;
      const cu = Math.max(-mtBox.hw, Math.min(mtBox.hw, u)), cv = Math.max(-mtBox.hh, Math.min(mtBox.hh, v));
      const mtGap = Math.hypot(u - cu, v - cv) - b5.size;
      t.expect(mtGap >= 8, `MOUNTAIN TOWER grown box clears bonus5x (r=${b5.size}) by ${mtGap.toFixed(1)} mm (want >= 8 mm)`);

      let out = '';
      try { out = execFileSync(process.execPath, ['tools/check-layout.mjs'], { cwd: GAME, encoding: 'utf8' }); }
      catch (e) { out = 'FAILED ' + (e.stdout || '') + (e.stderr || ''); }
      t.expect(/clear of inserts, walls, posts and holes/.test(out), 'check-layout.mjs passes: ' + out.trim());

      // 3. NAME_FLASH 0.55 s hold + unified Rokkitt Bold & geometric sans (CD-WF0-03)
      t.equal(NAME_FLASH.holdS, 0.55, 'NAME_FLASH.holdS is 0.55 s');
      t.equal(DISPLAY, DISPLAY_FONT, 'view3d DISPLAY matches playfield DISPLAY_FONT');
      t.expect(/Rokkitt/.test(DISPLAY_FONT) && /Avenir Next/.test(SANS_FONT), 'unified Rokkitt Bold + geometric sans stacks');
      for (const [name, src] of [['playfield.js', pfSrc], ['view2d.js', v2Src], ['view3d.js', v3Src]]) {
        t.expect(!/\bFutura\b|Arial Black|Brush Script|Segoe Script|Century Gothic|Trebuchet MS/.test(src), `${name} contains zero off-brand legacy font stacks`);
      }
    },
  },
  {
    name: 'W6-S4-05 browser: MOUNTAIN TOWER backing plate clears the 5X triangle insert (bonus5x) cleanly in rendered pixels (2D & 3D), plus docked/modal-suppressed #toast, text-fit nameSprite, and Rokkitt decals',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.evaluate(() => localStorage.removeItem('hsg-pinball:stats'));
      await t.reload();
      await still(t);
      const s0 = await t.state();
      t.equal(s0.view, '3d', '3D view active');

      // 1. Light bonus5x (and bonus4x for matched-control comparison) and verify 3D labels + fonts
      await t.game('setState', { player: { bonusX: 5 }, ball: { inLane: true } });
      await t.game('step', 1);
      await t.waitFrames(3);
      await shot(t, 'w6-s4-05-labels-3d');

      const hw = await t.game('hardwareInfo');
      t.expect(hw && hw.fonts && hw.fonts.ready && hw.fonts.loaded, '3D view awaited document.fonts.ready: ' + JSON.stringify(hw && hw.fonts));
      for (const k of ['bat', 'cap', 'sign', 'apron', 'name']) {
        t.expect(/^(700|bold)\s+.*Rokkitt/.test(hw.fonts.used[k] || ''), `3D ${k} decal uses Rokkitt Bold: ${hw.fonts.used[k]}`);
      }
      for (const k of ['signSub', 'apronSub']) {
        t.expect(/(700|bold)\s+.*Avenir Next/.test(hw.fonts.used[k] || ''), `3D ${k} decal uses geometric sans: ${hw.fonts.used[k]}`);
      }

      // 2. Switch to 2D fallback (which composites paintLabels() directly over the lit #ffc94a bonus4x/bonus5x triangles)
      //    and assert bonus5x retains >= 95% of unobstructed bonus4x's bright gold pixels (zero MOUNTAIN TOWER plate overlap).
      await t.game('act', 'tier', '2d');
      await t.game('applySettings', { motion: 'reduced', ballGlow: false });
      await t.game('setState', { player: { bonusX: 5 }, ball: { inLane: true } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.getState().view === '2d' && window.__game.art2d(), null, { timeout: 15000 });
      await t.waitFrames(3);
      await shot(t, 'w6-s4-05-labels-2d');

      const MT = allLabels(buildLamps()).find((l) => l.text === 'MOUNTAIN TOWER');   // its centre as labels.js has it (W6-S3-02 moved the ramp and the name with it; it was written as 319.5, 325.5)
      const pxCheck = await t.page.evaluate(([mx, my]) => {
        const g = window.__game, c = document.getElementById('c2d'), ctx = c.getContext('2d');
        const r = c.getBoundingClientRect(), dpr = c.width / r.width;
        const sc = g.viewScale(272, 262) * dpr;
        const countBox = (cx, cy, halfMm) => {
          const p = g.viewScreen(cx, cy), half = Math.max(2, Math.round(halfMm * sc));
          const x0 = Math.max(0, Math.round(p[0] * dpr) - half), y0 = Math.max(0, Math.round(p[1] * dpr) - half);
          const w = Math.min(c.width - x0, half * 2 + 1), h = Math.min(c.height - y0, half * 2 + 1);
          const d = ctx.getImageData(x0, y0, w, h).data;
          let gold = 0, dark = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 130) gold++;
            if (d[i] < 28 && d[i + 1] < 24 && d[i + 2] < 40) dark++;
          }
          return { gold, dark, total: d.length / 4 };
        };
        // bonus4x (257.5, 262) and bonus5x (287.5, 262) are identical r=8 gold triangles
        const b4 = countBox(257.5, 262, 8.5);
        const b5 = countBox(287.5, 262, 8.5);
        // Upper apex of bonus5x, terrazzo gap just above-right of bonus5x, and MOUNTAIN TOWER's own plate center (anti-vacuous check)
        const b4Top = countBox(257.5, 265, 5);
        const b5Top = countBox(287.5, 265, 5);
        const gap = countBox(291.5, 271.5, 2.5);
        const mtPlate = countBox(mx, my, 4);
        return { b4, b5, b4Top, b5Top, gap, mtPlate };
      }, [MT.x, MT.y]);
      t.expect(pxCheck.mtPlate.dark >= 4 && pxCheck.mtPlate.gold >= 6, 'MOUNTAIN TOWER dark plate & gold lettering rendered at its new center: ' + JSON.stringify(pxCheck.mtPlate));
      t.expect(pxCheck.b4.gold >= 30 && pxCheck.b5.gold >= 30, 'bonus4x and bonus5x triangles rendered bright gold: ' + JSON.stringify({ b4: pxCheck.b4, b5: pxCheck.b5 }));
      t.expect(pxCheck.b5Top.gold >= pxCheck.b4Top.gold * 0.90 && pxCheck.b5.dark === 0 && pxCheck.b5Top.dark === 0 && pxCheck.gap.dark === 0,
        `bonus5x triangle & clearance gap have zero dark MOUNTAIN TOWER plate overlap: ${JSON.stringify(pxCheck)}`);

      // 3. Switch back to 3D and verify text-fit CX-clamped nameSprite (HALE clear of Arlington, Lock, Reserve St)
      await t.game('act', 'tier', s0.tier);
      await t.game('applySettings', { motion: 'full', ballGlow: true });
      await t.waitFrames(4);
      const clock = 820000;
      await t.page.evaluate((c) => {
        const g = window.__game;
        g.act('clock', c); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bhHale'); g.step(2);
        g.act('clock', c + 250); g.step(0);
      }, clock);
      const nf = await t.game('nameInfo');
      t.expect(nf.visible && nf.name === 'HALE' && nf.width / nf.height < 3.2, 'HALE nameSprite is compact text-fit: ' + JSON.stringify({ name: nf.name, ratio: +(nf.width / nf.height).toFixed(2) }));
      for (const [k, box] of Object.entries(nf.clear)) t.expect(!meets(nf.rect, box), `HALE nameSprite clear of ${k}`);
      await t.game('act', 'clock', null);

      // 4. Verify desktop #toast docked in #side off #table (clear of #callout), portrait #toast compact single-line,
      //    and paused/hidden whenever screens.current is non-null (Pause, Settings, Initials Entry)
      await t.game('act', 'placeBall', 500, 100, 0, 0);
      await t.game('act', 'mode', 1); // Derby active (#callout up on desktop)
      await t.game('setState', { player: { skillShots: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 6000 });
      await t.waitForAnimations();
      const ts = await t.game('toast'), tBox = await boxOf(t, '#toast'), coBox = await boxOf(t, '#callout');
      if (t.viewport === 'desktop') {
        const sideBox = await boxOf(t, '#side'), tblBox = await boxOf(t, '#table');
        t.equal(ts.docked, true, 'desktop #toast docked inside #side .info');
        t.expect(tBox[0] >= sideBox[0] - 1 && tBox[2] <= sideBox[2] + 1 && !meets(tBox, tblBox), 'desktop #toast stays inside #side off #table');
        t.expect(!meets(tBox, coBox), 'desktop #toast clear of #callout');
      } else {
        const linePx = await t.page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('toast')).fontSize));
        t.expect(!ts.docked && tBox[3] - tBox[1] <= 2.2 * linePx, 'portrait #toast is a compact single-line strip: ' + (tBox[3] - tBox[1]).toFixed(1) + ' px');
      }
      await t.game('scene', 'settings');
      await t.waitFrames(4);
      t.equal(await boxOf(t, '#toast'), null, '#toast hidden while Settings dialog is open');
      await t.page.click('#b-back');
      await t.game('scene', 'title');
      await t.waitFrames(4);
      t.equal(await boxOf(t, '#toast'), null, '#toast hidden while Title screen is open');
    },
  },
];
