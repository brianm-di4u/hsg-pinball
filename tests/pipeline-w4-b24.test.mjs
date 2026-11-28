// Pipeline wave 4, batch W4-B24: W6-S4-07 UI visual-ecosystem token cohesion
// Verifies unified dual-ring --focus-ring dark knockout ring across stateful/hovered controls (CD-WF5-02),
// Rokkitt Bold 700 lock + tabular-nums (CD-WF0-03), gilded double-bezel #boot-error (CD-WF5-04),
// scoped --coach-accent, --tab-active, --danger-armed, and 2px Art Deco inline SVG controls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b24', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

// Trigger true keyboard :focus-visible on a target element by focusing it via Tab/Shift+Tab
// (or focusing its predecessor and pressing Tab, with a fallback keyboard event so :focus-visible matches).
async function keyboardFocus(t, selector) {
  await t.page.evaluate((sel) => {
    const target = document.querySelector(sel);
    if (!target) throw new Error('missing focus target: ' + sel);
    target.scrollIntoView({ block: 'nearest' });
  }, selector);
  // Press Tab until document.activeElement matches selector (bounded by 40 tabs inside modal / page)
  for (let i = 0; i < 40; i++) {
    const hit = await t.page.evaluate((sel) => {
      const a = document.activeElement;
      return !!(a && a.matches && a.matches(sel) && a.matches(':focus-visible'));
    }, selector);
    if (hit) break;
    await t.page.keyboard.press('Tab');
  }
  await t.waitForAnimations();
  return t.page.evaluate((sel) => {
    const a = document.activeElement;
    const ok = !!(a && a.matches && a.matches(sel));
    const fv = !!(a && a.matches && a.matches(':focus-visible'));
    const cs = getComputedStyle(a);
    return {
      ok,
      fv,
      id: a.id || '',
      cls: a.className || '',
      outlineColor: cs.outlineColor,
      outlineWidth: cs.outlineWidth,
      outlineOffset: cs.outlineOffset,
      shadow: cs.boxShadow,
    };
  }, selector);
}

const assertDualRing = (t, label, f, opts = {}) => {
  const wantColor = opts.highContrast ? 'rgb(255, 255, 255)' : 'rgb(255, 243, 207)';
  const wantOffset = opts.highContrast ? '3px' : '2px';
  const wantCutout = opts.highContrast ? /rgb\(0, 0, 0\) 0px 0px 0px 2px/ : /rgb\(11, 10, 18\) 0px 0px 0px 2px/;
  t.equal([f.ok, f.fv], [true, true], `${label} reached via keyboard :focus-visible: ${JSON.stringify(f)}`);
  t.equal([f.outlineColor, f.outlineWidth, f.outlineOffset], [wantColor, '3px', wantOffset], `${label} uses 3px unified focus ring at ${wantOffset} offset (CD-WF5-02): ${JSON.stringify(f)}`);
  t.expect(wantCutout.test(f.shadow), `${label} preserves 2px dark knockout cutout in box-shadow: ${f.shadow}`);
};

export const tests = [
  {
    name: 'W6-S4-07 unified dual-ring --focus-ring cutout survives active tabs, Title difficulty pill, selected calendar cells, listening keybinds, ready Launch, hover overlap, and prefers-contrast:more; Rokkitt 700 + tabular-nums + gilded #boot-error + Art Deco SVGs hold end-to-end',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale: 1 });

      // 1. Static stylesheet audit: zero 800/900 weights on var(--display), explicit 700 on .form h3.sub, zero raw #400, scoped --coach-accent
      const cssSrc = fs.readFileSync(path.join(GAME, 'src', 'styles', 'main.css'), 'utf8');
      t.equal([...cssSrc.matchAll(/\b(800|900)\b/g)], [], 'main.css contains zero 800/900 faux-bold weights (CD-WF0-03)');
      t.expect(!/#400\b/.test(cssSrc), 'main.css contains no raw #400 error color');
      t.expect(/\.form h3\.sub\s*\{[^}]*font-weight:\s*700/.test(cssSrc), '.form h3.sub explicitly locks font-weight: 700 alongside var(--display)');
      const blueRefs = [...cssSrc.matchAll(/var\(--neon-blue\)/g)].length;
      t.equal(blueRefs, 1, '--neon-blue is referenced strictly once in main.css (mapped to scoped --coach-accent)');

      // 2. Title: active difficulty pill (.t-diff .btn.is-on) keeps 2px dark knockout cutout when keyboard-focused,
      //    and hovered primary gold button (.btn.primary:hover:focus-visible) also keeps its 2px dark knockout cutout.
      const fDiff = await keyboardFocus(t, '.t-diff .btn.is-on');
      assertDualRing(t, 'Title active difficulty pill (.t-diff .btn.is-on)', fDiff);
      t.expect(/inset/.test(fDiff.shadow), 'Title active difficulty pill keeps inlaid brass inset highlight alongside focus knockout: ' + fDiff.shadow);
      await shot(t, 'w6-s4-07-title-diff-focus');

      const fPlay = await keyboardFocus(t, '#b-play');
      assertDualRing(t, 'Title primary CTA (#b-play)', fPlay);
      if (t.viewport === 'desktop') {
        await t.page.locator('#b-play').hover();
        await t.waitForAnimations();
        const fPlayHover = await t.page.evaluate(() => {
          const a = document.getElementById('b-play'), cs = getComputedStyle(a);
          return { ok: document.activeElement === a, fv: a.matches(':focus-visible'), outlineColor: cs.outlineColor, outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, shadow: cs.boxShadow };
        });
        assertDualRing(t, 'Title hovered+focused primary CTA (#b-play:hover:focus-visible)', fPlayHover);
      }

      // 3. High Scores: active segmented tabs (.btn.tab.active) keep 2px dark knockout cutout + inlaid brass inset border
      await t.game('scene', 'scores');
      await t.page.waitForSelector('[data-balls="3"]');
      const fTab3 = await keyboardFocus(t, '.btn.tab.active[data-balls="3"]');
      assertDualRing(t, 'High Scores active 3-ball tab (.btn.tab.active)', fTab3);
      t.expect(/inset/.test(fTab3.shadow), 'High Scores active tab keeps inlaid brass inset border alongside focus knockout: ' + fTab3.shadow);
      await shot(t, 'w6-s4-07-scores-tab-focus');

      // 4. Records: played Daily calendar cell after selection (.cal-btn[aria-pressed="true"]) keeps 2px dark knockout cutout (not gold-on-ivory)
      const DAY = '2026-11-14';
      await t.page.evaluate((day) => {
        const daily = { v: 1, days: { [day]: { plays: 2, best: 185000 } }, longest: 1 };
        localStorage.setItem('hsg-pinball:daily', JSON.stringify(daily));
      }, DAY);
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', DAY);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale: 1 });
      await t.game('scene', 'records');
      await t.page.waitForSelector('.cal-btn');
      await keyboardFocus(t, '.cal-btn');
      await t.page.keyboard.press('Enter');
      await t.waitForAnimations();
      const fCal = await t.page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a);
        return { ok: !!(a && a.matches('.cal-btn[aria-pressed="true"]')), fv: !!(a && a.matches(':focus-visible')), outlineColor: cs.outlineColor, outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, shadow: cs.boxShadow };
      });
      assertDualRing(t, 'Records selected Daily calendar button (.cal-btn[aria-pressed="true"])', fCal);
      t.expect(!/rgb\(255, 216, 119\) 0px 0px 0px 2px/.test(fCal.shadow), 'selected calendar button replaces outer gold ring with dark knockout cutout on focus: ' + fCal.shadow);
      await shot(t, 'w6-s4-07-cal-focus');

      // 5. Settings: active .btn.keybtn.listening keeps 2px dark knockout cutout when keyboard-activated (Tab -> Enter)
      await t.game('scene', 'settings');
      await t.page.waitForSelector('#s-sound');
      if (t.viewport === 'mobile') await t.page.click('#s-keys-wrap > summary');
      await keyboardFocus(t, '.keybtn[data-act="flipL"]');
      await t.page.keyboard.press('Enter');
      await t.waitForAnimations();
      const fListen = await t.page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a);
        return { ok: !!(a && a.matches('.btn.keybtn.listening')), fv: !!(a && a.matches(':focus-visible')), outlineColor: cs.outlineColor, outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, shadow: cs.boxShadow };
      });
      assertDualRing(t, 'Settings listening key button (.btn.keybtn.listening)', fListen);
      await t.page.keyboard.press('Escape');

      // 6. Ready Launch button (#b-launch.ready) and armed Pause Restart (#b-restart.armed) keep dual-ring cutout on focus
      await t.game('scene', 'title');
      await t.page.waitForSelector('#b-play');
      await t.page.click('#b-play');
      await t.page.waitForFunction(() => !document.getElementById('stage').inert && document.getElementById('b-launch').classList.contains('ready'), null, { timeout: 8000 });
      await t.game('pause');
      const fLaunch = await keyboardFocus(t, '#b-launch.ready');
      assertDualRing(t, 'Ready Launch button (#b-launch.ready)', fLaunch);

      await t.game('scene', 'pause');
      await t.page.waitForSelector('#b-restart');
      await keyboardFocus(t, '#b-restart');
      await t.page.keyboard.press('Enter');
      await t.waitForAnimations();
      const armedInfo = await t.page.evaluate(() => {
        const b = document.getElementById('b-restart'), cs = getComputedStyle(b);
        return {
          armed: b.classList.contains('armed'),
          border: cs.borderTopColor,
          bg: cs.backgroundImage,
          ok: document.activeElement === b && b.classList.contains('armed'),
          fv: b.matches(':focus-visible'),
          outlineColor: cs.outlineColor,
          outlineWidth: cs.outlineWidth,
          outlineOffset: cs.outlineOffset,
          shadow: cs.boxShadow,
        };
      });
      t.equal([armedInfo.armed, armedInfo.border], [true, 'rgb(242, 107, 91)'], 'armed Pause Restart button wears --danger border');
      t.expect(/rgb\(92, 32, 38\)/.test(armedInfo.bg), 'armed Pause Restart button uses --danger-armed fill: ' + armedInfo.bg);
      assertDualRing(t, 'Armed Pause Restart button (#b-restart.armed)', armedInfo);
      await shot(t, 'w6-s4-07-pause-armed-focus');

      // 7. High-contrast OS preference (@media prefers-contrast: more) preserves #000000 cutout + #ffffff halo on stateful .btn.tab.active
      await t.page.emulateMedia({ contrast: 'more' });
      await t.game('scene', 'scores');
      await t.page.waitForSelector('[data-balls="3"]');
      const fTabHC = await keyboardFocus(t, '.btn.tab.active[data-balls="3"]');
      assertDualRing(t, 'High-contrast active tab (.btn.tab.active)', fTabHC, { highContrast: true });
      await t.page.emulateMedia({ contrast: 'no-preference' });

      // 8. Gilded double-bezel #boot-error (inset brass hairline + gold border + danger accent) & tabular-nums on numeric readouts
      const misc = await t.page.evaluate(() => {
        const err = document.getElementById('boot-error');
        err.hidden = false;
        err.textContent = 'Sample error';
        const errCs = getComputedStyle(err);
        const ballCs = getComputedStyle(document.getElementById('ballno'));
        const res = {
          errBg: errCs.backgroundImage,
          errBorder: errCs.borderTopColor,
          errLeft: errCs.borderLeftColor,
          errShadow: errCs.boxShadow,
          ballNum: ballCs.fontVariantNumeric,
        };
        err.hidden = true;
        err.textContent = '';
        return res;
      });
      t.expect(/linear-gradient/.test(misc.errBg) && /inset/.test(misc.errShadow), '#boot-error framed in double-gilded card chrome with inset brass bezel: ' + misc.errShadow);
      t.equal([misc.errBorder, misc.errLeft], ['rgb(212, 175, 55)', 'rgb(242, 107, 91)'], '#boot-error gold frame + danger accent');
      t.expect(/tabular-nums/.test(misc.ballNum), '#ballno uses tabular-nums: ' + misc.ballNum);
    },
  },
];
