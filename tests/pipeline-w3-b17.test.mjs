// Pipeline wave 3, batch W3-B17: WF-5 ui_ecosystem (W5-S2-01 semantic tokens, unified focus ring, tab/control states, gilded #boot-error, em-scaled skill marks).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b17', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S2-01
  {
    name: 'W5-S2-01 semantic tokens, unified dual-ring :focus-visible, inlaid brass .tab.active distinct from .btn.primary, .keybtn.listening, gilded #boot-error, dead .won deleted, em-scaled >=10px .skill i, and :active/:disabled states',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', textScale: 1 });

      // 1. Semantic tokens on :root, dead standalone .won deleted, unified focus & :disabled rules in stylesheet
      const css = await t.page.evaluate(() => {
        const rs = getComputedStyle(document.documentElement);
        const tokens = {
          focusRing: rs.getPropertyValue('--focus-ring').trim(),
          ctaPrimary: rs.getPropertyValue('--cta-primary').trim(),
          tabActive: rs.getPropertyValue('--tab-active').trim(),
          modeOn: rs.getPropertyValue('--mode-on').trim(),
          danger: rs.getPropertyValue('--danger').trim(),
          dangerArmed: rs.getPropertyValue('--danger-armed').trim(),
          coachAccent: rs.getPropertyValue('--coach-accent').trim(),
        };
        const rules = [];
        for (const sheet of document.styleSheets) {
          try {
            for (const r of sheet.cssRules) rules.push({ sel: r.selectorText || '', txt: r.cssText });
          } catch { /* ignore */ }
        }
        return {
          tokens,
          hasDeadWon: rules.some((r) => r.sel.trim() === '.won'),
          hasSelectDisabled: rules.some((r) => /select:disabled/.test(r.sel)),
          hasRangeDisabled: rules.some((r) => /input\[type="?range"?\]:disabled/.test(r.sel)),
          hasUnifiedFocus: rules.some((r) => /\.btn:focus-visible/.test(r.sel) && /select:focus-visible/.test(r.sel) && /input:focus-visible/.test(r.sel) && /\.cols:focus-visible/.test(r.sel)),
        };
      });
      t.expect(css.tokens.focusRing === '#fff3cf' && /linear-gradient/.test(css.tokens.ctaPrimary) && /linear-gradient/.test(css.tokens.tabActive), 'semantic CTA/tab/focus tokens defined: ' + JSON.stringify(css.tokens));
      t.equal([css.tokens.modeOn, css.tokens.danger, css.tokens.dangerArmed, css.tokens.coachAccent], ['#c48cff', '#f26b5b', '#5c2026', '#4fc3ff'], 'semantic mode/danger/coach tokens defined');
      t.equal(css.hasDeadWon, false, 'dead standalone .won rule deleted');
      t.equal([css.hasSelectDisabled, css.hasRangeDisabled, css.hasUnifiedFocus], [true, true, true], 'unified focus-visible and :disabled rules present');

      // 2. Unified live keyboard :focus-visible dual-ring across .btn, select, input[type=range], and .cols
      const focusStyle = async () => {
        await t.waitForAnimations();
        return t.page.evaluate(() => {
          const a = document.activeElement, cs = getComputedStyle(a);
          return { tag: a.tagName, id: a.id, outlineColor: cs.outlineColor, outlineWidth: cs.outlineWidth, outlineOffset: cs.outlineOffset, shadow: cs.boxShadow };
        });
      };
      await t.game('scene', 'settings');
      await t.page.waitForSelector('#s-sound');
      await t.page.keyboard.press('Tab');   // -> #s-sound (select)
      const fSelect = await focusStyle();
      await t.page.keyboard.press('Tab');   // #s-music
      await t.page.keyboard.press('Tab');   // #s-ambience
      await t.page.keyboard.press('Tab');   // #s-vol (range input)
      const fRange = await focusStyle();
      await t.page.keyboard.press('Shift+Tab');
      await t.page.keyboard.press('Shift+Tab');
      await t.page.keyboard.press('Shift+Tab');
      await t.page.keyboard.press('Shift+Tab'); // wraps -> #b-back (.btn.primary)
      const fBtn = await focusStyle();
      for (const [label, f] of [['select', fSelect], ['range', fRange], ['btn', fBtn]]) {
        t.equal(f.outlineColor, 'rgb(255, 243, 207)', `${label} :focus-visible uses warm ivory #fff3cf (CD-WF5-02): ` + JSON.stringify(f));
        t.equal([f.outlineWidth, f.outlineOffset], ['3px', '2px'], `${label} :focus-visible uses 3px outline at 2px offset`);
        t.expect(/rgb\(11, 10, 18\) 0px 0px 0px 2px/.test(f.shadow), `${label} :focus-visible includes 2px var(--bg) dark knockout ring: ` + f.shadow);
      }

      // 3. .keybtn.listening state on Settings key rebinding (added on click, cleared on Escape)
      if (t.viewport === 'mobile') await t.page.click('#s-keys-wrap > summary');
      await t.page.click('.keybtn[data-act="flipL"]');
      const listenOn = await t.page.evaluate(() => {
        const b = document.querySelector('.keybtn[data-act="flipL"]'), cs = getComputedStyle(b);
        return { cls: b.classList.contains('listening'), text: b.textContent.trim(), border: cs.borderTopColor, bg: cs.backgroundImage };
      });
      t.equal([listenOn.cls, listenOn.text], [true, 'Press a key'], '.keybtn adds .listening while capturing key');
      t.equal(listenOn.border, 'rgb(255, 216, 119)', '.keybtn.listening wears gold-2 border');
      const setContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(setContrast.fails.length, 0, 'Settings with .keybtn.listening passes WCAG contrast: ' + JSON.stringify(setContrast.fails.slice(0, 3)));
      await shot(t, 'w5-s2-01-settings-listening');
      await t.page.keyboard.press('Escape');
      const listenOff = await t.page.locator('.keybtn[data-act="flipL"]').evaluate((b) => b.classList.contains('listening'));
      t.equal(listenOff, false, 'Escape clears .listening from .keybtn');

      // 4. High Scores tabs use inlaid brass .tab.active (NOT .primary), distinct from #b-back .btn.primary
      await t.game('scene', 'scores');
      await t.page.waitForSelector('[data-balls="3"]');
      const scoresTabs = await t.page.evaluate(() => {
        const b3 = document.querySelector('[data-balls="3"]'), b5 = document.querySelector('[data-balls="5"]');
        const ds = document.querySelector('[data-diff="standard"]'), bk = document.getElementById('b-back');
        return {
          b3: { tab: b3.classList.contains('tab'), active: b3.classList.contains('active'), primary: b3.classList.contains('primary'), bg: getComputedStyle(b3).backgroundImage, color: getComputedStyle(b3).color },
          b5: { tab: b5.classList.contains('tab'), active: b5.classList.contains('active'), primary: b5.classList.contains('primary') },
          ds: { tab: ds.classList.contains('tab'), active: ds.classList.contains('active'), primary: ds.classList.contains('primary') },
          bk: { primary: bk.classList.contains('primary'), bg: getComputedStyle(bk).backgroundImage, color: getComputedStyle(bk).color },
        };
      });
      t.equal([scoresTabs.b3.tab, scoresTabs.b3.active, scoresTabs.b3.primary], [true, true, false], 'active 3-ball tab uses .tab.active without .primary');
      t.equal([scoresTabs.b5.tab, scoresTabs.b5.active, scoresTabs.b5.primary], [true, false, false], 'inactive 5-ball tab uses .tab without .active/.primary');
      t.equal([scoresTabs.ds.tab, scoresTabs.ds.active, scoresTabs.ds.primary], [true, true, false], 'active difficulty tab uses .tab.active without .primary');
      t.expect(scoresTabs.b3.bg !== scoresTabs.bk.bg && scoresTabs.b3.color !== scoresTabs.bk.color, 'active tab inlaid brass visually distinct from .btn.primary CTA');
      await t.page.click('[data-balls="5"]');
      t.equal(await t.page.evaluate(() => [document.querySelector('[data-balls="3"]').classList.contains('active'), document.querySelector('[data-balls="5"]').classList.contains('active'), document.querySelector('[data-balls="5"]').classList.contains('primary')]), [false, true, false], 'switching High Scores tab toggles .active without .primary');
      const scoresContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(scoresContrast.fails.length, 0, 'High Scores inlaid brass tabs pass WCAG contrast: ' + JSON.stringify(scoresContrast.fails.slice(0, 3)));
      await shot(t, 'w5-s2-01-scores-tabs');

      // 5. Help (and mobile Records) tabs use .tab.active without .primary, and .cols gets unified :focus-visible
      await t.game('scene', 'help');
      await t.page.waitForSelector('#ht-a', { state: 'attached' });
      const helpTabs = await t.page.evaluate(() => {
        const a = document.getElementById('ht-a'), b = document.getElementById('ht-b');
        return { a: [a.classList.contains('tab'), a.classList.contains('active'), a.classList.contains('primary')], b: [b.classList.contains('tab'), b.classList.contains('active'), b.classList.contains('primary')] };
      });
      t.equal(helpTabs, { a: [true, true, false], b: [true, false, false] }, 'Help tabs use .tab.active without .primary');
      if (t.viewport === 'mobile') {
        await t.page.click('#ht-b');
        t.equal(await t.page.evaluate(() => [document.getElementById('ht-a').classList.contains('active'), document.getElementById('ht-b').classList.contains('active'), document.getElementById('ht-b').classList.contains('primary')]), [false, true, false], 'Help tab switch toggles .active');
        await t.game('scene', 'records');
        await t.page.waitForSelector('#rt-a');
        t.equal(await t.page.evaluate(() => [document.getElementById('rt-a').classList.contains('tab'), document.getElementById('rt-a').classList.contains('active'), document.getElementById('rt-a').classList.contains('primary')]), [true, true, false], 'portrait Records tabs use .tab.active without .primary');
        await t.page.click('#rt-b');
        t.equal(await t.page.evaluate(() => [document.getElementById('rt-a').classList.contains('active'), document.getElementById('rt-b').classList.contains('active')]), [false, true], 'Records tab switch toggles .active');
      }

      // 6. #boot-error styled in gilded cabinet card motif (NOT raw #400) and hidden cleanly via [hidden]
      const errCheck = await t.page.evaluate(() => {
        const el = document.getElementById('boot-error');
        const hiddenBefore = getComputedStyle(el).display;
        el.hidden = false;
        el.textContent = 'Test render error. ';
        const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn'; btn.textContent = 'Reload';
        el.appendChild(btn);
        const cs = getComputedStyle(el);
        return {
          hiddenBefore,
          display: cs.display,
          bgColor: cs.backgroundColor,
          bgImage: cs.backgroundImage,
          borderTop: cs.borderTopColor,
          borderLeft: cs.borderLeftColor,
          shadow: cs.boxShadow,
        };
      });
      t.equal(errCheck.hiddenBefore, 'none', '#boot-error[hidden] stays display:none');
      t.expect(errCheck.bgColor !== 'rgb(68, 0, 0)' && /linear-gradient/.test(errCheck.bgImage), '#boot-error uses gilded cabinet gradient instead of raw #400: ' + errCheck.bgColor + ' / ' + errCheck.bgImage);
      t.equal([errCheck.borderTop, errCheck.borderLeft], ['rgb(212, 175, 55)', 'rgb(242, 107, 91)'], '#boot-error wears gilded gold border + danger left accent');
      const errContrast = await t.contrastReport({ selector: '#boot-error' });
      t.equal(errContrast.fails.length, 0, '#boot-error passes WCAG contrast: ' + JSON.stringify(errContrast.fails.slice(0, 3)));
      await shot(t, 'w5-s2-01-boot-error');
      await t.page.evaluate(() => { const el = document.getElementById('boot-error'); el.hidden = true; el.textContent = ''; });

      // 7. em-scaled .skill i >= 10px at 100% and grows at 130%, preserving truthful A-P-S order (CD-WF1-04) and zero .lbl overlap
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      const readSkill = () => t.page.evaluate(() => {
        const lbl = document.querySelector('#b-launch .lbl').getBoundingClientRect();
        const sk = document.querySelector('#skill').getBoundingClientRect();
        const marks = [...document.querySelectorAll('#skill i')].map((i) => ({ text: i.textContent, px: parseFloat(getComputedStyle(i).fontSize), l: i.getBoundingClientRect().left }));
        return { lblB: lbl.bottom, skT: sk.top, marks };
      });
      const sk100 = await readSkill();
      t.expect(sk100.marks.every((m) => m.px >= 10), 'at 100% text scale .skill i is >= 10px: ' + JSON.stringify(sk100.marks));
      t.expect(sk100.marks[2].l < sk100.marks[1].l && sk100.marks[1].l < sk100.marks[0].l, 'A-P-S physical order preserved (CD-WF1-04)');
      t.expect(sk100.lblB <= sk100.skT + 1, 'Launch label clears .skill marks at 100%: ' + sk100.lblB.toFixed(1) + ' <= ' + sk100.skT.toFixed(1));
      await t.game('applySettings', { textScale: 1.3 });
      await t.waitFrames(3);
      const sk130 = await readSkill();
      t.expect(sk130.marks.every((m, idx) => m.px > sk100.marks[idx].px + 1), 'at 130% text scale .skill i grows in em units: ' + sk100.marks[0].px.toFixed(2) + ' -> ' + sk130.marks[0].px.toFixed(2));
      t.expect(sk130.lblB <= sk130.skT + 1.5, 'Launch label stays clear of .skill marks at 130%: ' + sk130.lblB.toFixed(1) + ' <= ' + sk130.skT.toFixed(1));
      await shot(t, 'w5-s2-01-launch-130');
      await t.game('applySettings', { textScale: 1 });
    },
  },
];
