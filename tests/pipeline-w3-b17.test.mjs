// Pipeline wave 3, batch W3-B17: WF-5 ui_ecosystem (W5-S2-01 semantic tokens/states + W5-S2-02 display/canvas typography, Art Deco SVG icon kit, 5-shape Help insert legend, portrait mode-pip HUD).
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

  // ---------------------------------------------------------------------------------------------- W5-S2-02
  {
    name: 'W5-S2-02 Rokkitt Bold 700 lock, unified logo lockup, tabular-nums, canvas/3D font alignment + fonts.ready, 2px Art Deco SVG icon kit, 5-shape Help insert legend, and portrait mode-pip HUD',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', textScale: 1 });

      // 1. Static source guards: zero 800/900 on var(--display), zero Futura/Brush Script/standalone Georgia in playfield.js & view3d.js
      const mainCss = fs.readFileSync(path.join(GAME, 'src', 'styles', 'main.css'), 'utf8');
      const playfieldSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'playfield.js'), 'utf8');
      const view3dSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view3d.js'), 'utf8');
      const fauxDisplay = [...mainCss.matchAll(/[^}\n]*\b(800|900)\b[^}\n]*var\(--display\)/g)].map((m) => m[0].trim());
      t.equal(fauxDisplay, [], 'zero 800/900 faux-bold weights on var(--display) in main.css (CD-WF0-03)');
      for (const [label, src] of [['playfield.js', playfieldSrc], ['view3d.js', view3dSrc]]) {
        t.expect(!/\bFutura\b|Brush Script|Century Gothic|Segoe Script|Trebuchet MS/.test(src), `${label} contains no off-brand Futura/Brush Script/Trebuchet font stacks`);
        t.expect(!/'bold\s+\d+px\s+Georgia/.test(src), `${label} contains no standalone Georgia canvas font strings`);
      }

      // 2. Live CSS: unified logo lockup (#boot, .glass-title, .screen.title), Rokkitt Bold 700, tabular-nums, #b-menu 2px SVG icon
      const typo = await t.page.evaluate(() => {
        const pick = (sel) => {
          const n = document.querySelector(sel);
          if (!n) return null;
          const cs = getComputedStyle(n);
          return { family: cs.fontFamily, weight: cs.fontWeight, color: cs.color, shadow: cs.textShadow, num: cs.fontVariantNumeric };
        };
        const menuBtn = document.getElementById('b-menu');
        const menuSvg = menuBtn.querySelector('svg.ico-menu');
        const menuStrokes = menuSvg ? [...menuSvg.querySelectorAll('[stroke-width]')].map((p) => p.getAttribute('stroke-width')) : [];
        return {
          bootS: pick('#boot .t-small'),
          bootB: pick('#boot .t-big'),
          glassS: pick('.glass-title .t-small'),
          glassB: pick('.glass-title .t-big'),
          titleS: pick('.screen.title .t-small'),
          titleB: pick('.screen.title .t-big'),
          modeLine: pick('#modeline'),
          callout: pick('#callout'),
          calloutB: pick('#callout b'),
          h2: pick('.screen h2'),
          menuText: menuBtn.textContent.trim(),
          menuHasSvg: !!menuSvg,
          menuStrokes,
        };
      });
      for (const [label, s] of [['boot .t-small', typo.bootS], ['boot .t-big', typo.bootB], ['glass .t-small', typo.glassS], ['glass .t-big', typo.glassB], ['title .t-small', typo.titleS], ['title .t-big', typo.titleB], ['callout b', typo.calloutB]]) {
        t.equal(s.weight, '700', `${label} locked to font-weight 700`);
        t.expect(/Rokkitt/i.test(s.family), `${label} uses Rokkitt display face: ${s.family}`);
      }
      t.equal(typo.bootS.color, typo.titleS.color, '#boot and .screen.title .t-small share logo color token');
      t.equal(typo.bootS.shadow, typo.titleS.shadow, '#boot and .screen.title .t-small share logo shadow token');
      t.equal(typo.bootB.color, typo.titleB.color, '#boot and .screen.title .t-big share logo color token');
      t.equal(typo.bootB.shadow, typo.titleB.shadow, '#boot and .screen.title .t-big share logo shadow token');
      t.equal(typo.glassB.color, typo.titleB.color, '.glass-title and .screen.title .t-big share logo color token');
      t.equal(typo.glassB.shadow, typo.titleB.shadow, '.glass-title and .screen.title .t-big share logo shadow token');
      t.expect(/tabular-nums/.test(typo.modeLine.num), '#modeline uses tabular-nums: ' + typo.modeLine.num);
      t.expect(/tabular-nums/.test(typo.callout.num), '#callout uses tabular-nums: ' + typo.callout.num);
      t.equal(typo.menuHasSvg, true, '#b-menu uses inline Art Deco <svg class="ico-menu">');
      t.expect(!typo.menuText.includes('☰'), '#b-menu has no raw Unicode hamburger ☰: ' + typo.menuText);
      t.expect(typo.menuStrokes.length > 0 && typo.menuStrokes.every((w) => w === '2'), '#b-menu icon uses 2px stroke: ' + JSON.stringify(typo.menuStrokes));

      // 3. 3D view awaited document.fonts.ready and painted bat, cap, sign, apron, name in Rokkitt Bold + unified geometric sans
      const s0 = await t.state();
      t.equal(s0.view, '3d', '3D view is active under GPU test harness');
      const hw = await t.game('hardwareInfo');
      t.expect(hw && hw.fonts && hw.fonts.ready && hw.fonts.loaded, '3D view awaited document.fonts.ready before texture painting: ' + JSON.stringify(hw && hw.fonts));
      for (const key of ['bat', 'cap', 'sign', 'apron', 'name']) {
        t.expect(/^(700|bold)\s+.*Rokkitt/.test(hw.fonts.used[key] || ''), `3D ${key} decal uses Rokkitt Bold: ${hw.fonts.used[key]}`);
      }
      for (const key of ['signSub', 'apronSub']) {
        t.expect(/(700|bold)\s+.*Avenir Next/.test(hw.fonts.used[key] || ''), `3D ${key} decal uses unified geometric sans: ${hw.fonts.used[key]}`);
      }

      // 4. Help: .screen h3 in Rokkitt Bold 700, .keys td tabular-nums, 5-shape playfield insert legend (CD-WF4-03), zero raw ☰
      await t.game('scene', 'help');
      await t.page.waitForSelector('#help-legend', { state: 'attached' });
      if (t.viewport === 'mobile') await t.page.click('#ht-b');
      const helpCheck = await t.page.evaluate(() => {
        const h3 = document.querySelector('#hp-b h3'), td = document.querySelector('.keys td');
        const leg = document.getElementById('help-legend');
        const items = [...leg.querySelectorAll('li')].map((li) => {
          const svg = li.querySelector('svg.ico-ins');
          const strokes = svg ? [...svg.querySelectorAll('[stroke-width]')].map((p) => p.getAttribute('stroke-width')) : [];
          return { shape: li.dataset.shape, text: li.textContent.trim(), hasSvg: !!svg, strokes };
        });
        return {
          h3Family: getComputedStyle(h3).fontFamily,
          h3Weight: getComputedStyle(h3).fontWeight,
          tdNum: getComputedStyle(td).fontVariantNumeric,
          legendVisible: leg.getBoundingClientRect().height > 20,
          items,
          helpHasHamburger: document.getElementById('screens').textContent.includes('☰'),
        };
      });
      t.expect(/Rokkitt/i.test(helpCheck.h3Family) && helpCheck.h3Weight === '700', '.screen h3 uses Rokkitt Bold 700: ' + JSON.stringify([helpCheck.h3Family, helpCheck.h3Weight]));
      t.expect(/tabular-nums/.test(helpCheck.tdNum), '.keys td uses tabular-nums: ' + helpCheck.tdNum);
      t.equal(helpCheck.legendVisible, true, '#help-legend is visible in Help');
      t.equal(helpCheck.items.map((x) => x.shape), ['arrow', 'circle', 'star', 'rect', 'triangle'], 'Help insert legend lists all 5 playfield insert shapes (CD-WF4-03)');
      t.expect(helpCheck.items.every((x) => x.hasSvg && x.strokes.every((w) => w === '2')), 'every insert legend shape uses a 2px-stroke inline SVG icon');
      t.equal(helpCheck.helpHasHamburger, false, 'Help touch controls text contains no raw ☰');
      const helpContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(helpContrast.fails.length, 0, 'Help with 5-shape insert legend passes WCAG contrast: ' + JSON.stringify(helpContrast.fails.slice(0, 3)));
      await t.page.locator('#help-legend').scrollIntoViewIfNeeded();
      await shot(t, 'w5-s2-02-help-legend');

      // 5. Records: .goals & .scrapbook use 2px SVG pip icons (no ::before ○/●), .cal li tabular-nums
      await t.game('scene', 'records');
      await t.page.waitForSelector('.cal li');
      const calNum = await t.page.locator('.cal li').first().evaluate((li) => getComputedStyle(li).fontVariantNumeric);
      t.expect(/tabular-nums/.test(calNum), '.cal li uses tabular-nums: ' + calNum);
      if (t.viewport === 'mobile') await t.page.click('#rt-b');
      const recIcons = await t.page.evaluate(() => {
        const gLi = document.querySelector('.goals li');
        const sLi = document.querySelector('.scrapbook li');
        const gSvg = gLi.querySelector('svg.ico-pip'), sSvg = sLi.querySelector('svg.ico-pip');
        return {
          gHasSvg: !!gSvg,
          sHasSvg: !!sSvg,
          gBefore: getComputedStyle(gLi, '::before').content,
          sBefore: getComputedStyle(sLi, '::before').content,
          gStroke: gSvg ? gSvg.querySelector('[stroke-width]')?.getAttribute('stroke-width') : null,
        };
      });
      t.equal([recIcons.gHasSvg, recIcons.sHasSvg, recIcons.gBefore, recIcons.sBefore, recIcons.gStroke], [true, true, 'none', 'none', '2'], 'Records goals & scrapbook use 2px SVG pip icons instead of ::before ○/●');
      const recContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(recContrast.fails.length, 0, 'Records with SVG pip icons passes WCAG contrast: ' + JSON.stringify(recContrast.fails.slice(0, 3)));
      await shot(t, 'w5-s2-02-records-icons');

      // 6. Initials Entry: [data-up]/[data-down] use 2px SVG chevron icons (no raw ▲/▼ inside buttons), Match stamp uses 2px SVG star icons (no raw ★)
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 30);
      await t.game('setState', { player: { ball: 3, score: 9999900 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 450);
      await t.page.waitForFunction(() => window.__game.getState().screen === 'entry', null, { timeout: 10000 });
      const entryCheck = await t.page.evaluate(() => {
        const up = document.querySelector('[data-up="0"]'), dn = document.querySelector('[data-down="0"]');
        const stamp = document.getElementById('o-stamp');
        return {
          upSvg: !!up.querySelector('svg.ico-up'),
          dnSvg: !!dn.querySelector('svg.ico-down'),
          upStroke: up.querySelector('[stroke-width]')?.getAttribute('stroke-width'),
          dnStroke: dn.querySelector('[stroke-width]')?.getAttribute('stroke-width'),
          upText: up.textContent.trim(),
          dnText: dn.textContent.trim(),
          stampStars: stamp ? stamp.querySelectorAll('svg.ico-star').length : 0,
          stampText: stamp ? stamp.textContent : '',
          iniWeight: getComputedStyle(document.querySelector('.ini span')).fontWeight,
          bigScoreWeight: getComputedStyle(document.querySelector('.big-score')).fontWeight,
        };
      });
      t.equal([entryCheck.upSvg, entryCheck.dnSvg, entryCheck.upStroke, entryCheck.dnStroke], [true, true, '2', '2'], 'Initials [data-up]/[data-down] use 2px SVG icons');
      t.equal([entryCheck.upText, entryCheck.dnText], ['', ''], 'Initials buttons contain no raw ▲/▼ text');
      t.equal(entryCheck.stampStars, 2, 'Match stamp uses 2 inline SVG star icons');
      t.expect(!entryCheck.stampText.includes('★'), 'Match stamp contains no raw ★ Unicode star');
      t.equal([entryCheck.iniWeight, entryCheck.bigScoreWeight], ['700', '700'], '.ini span and .big-score locked to weight 700');
      await t.page.click('[data-up="0"]');
      t.equal(await t.page.locator('.ini span').first().textContent(), 'B', 'clicking SVG [data-up] button advances initial A -> B');
      await shot(t, 'w5-s2-02-initials-match');
      await t.page.click('#b-ok');

      // 7. Portrait mobile mode pips paired with active/next mode label and 2-win Extra Ball notch
      if (t.viewport === 'mobile') {
        await t.game('newGame', { balls: 3, seed: 9 });
        await t.game('pause');
        await t.game('step', 40);
        const hud = await t.page.evaluate(() => {
          const ml = document.getElementById('modeline');
          const mg = document.getElementById('modegrid');
          const after = getComputedStyle(mg, '::after');
          const mlR = ml.getBoundingClientRect(), mgR = mg.getBoundingClientRect();
          const pips = [...mg.querySelectorAll('li')].map((li) => ({ w: Math.round(li.getBoundingClientRect().width), h: Math.round(li.getBoundingClientRect().height) }));
          return {
            line: ml.textContent.trim(),
            ebProp: mg.style.getPropertyValue('--eb').trim(),
            afterBorder: after.borderTopWidth,
            mlBottom: mlR.bottom,
            mgTop: mgR.top,
            pips,
          };
        });
        t.expect(/Next\s+Soak/i.test(hud.line), 'portrait #modeline pairs mode pips with next mode label: ' + hud.line);
        t.expect(hud.ebProp !== '' && parseFloat(hud.afterBorder) > 0, 'portrait #modegrid displays 2-win Extra Ball notch: ' + JSON.stringify(hud));
        t.equal(hud.pips.length, 6, 'portrait #modegrid shows 6 mode pips');
        await t.game('setState', { features: { modeWins: [1, 1, 0, 0, 0, 0], ebLitByModes: true } });
        await t.game('step', 2);
        const ebDone = await t.page.locator('#modegrid').evaluate((mg) => mg.classList.contains('eb-done'));
        t.equal(ebDone, true, '2-win Extra Ball notch fills (.eb-done) when 2 modes are won');
        await shot(t, 'w5-s2-02-mobile-hud');
      }
    },
  },
];
