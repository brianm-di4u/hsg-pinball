// Pipeline dec12 Wave 2, Batch W2-B12 (WF-1 vision_pillars):
// - W1-S3-10: Records tabs, 28-day chronological Daily calendar, and selected-day detail fit guarded 320-430 portrait
//             (100/115/130% text, 28/22 insets, Android edge guards), short landscape, and desktop without horizontal
//             panning; every played date and tab retains >=44x44 visible hit area, full labels, visible focus, intact
//             51-entry Scrapbook, surviving section/day/focus across rotation and storage updates, and Back focus return.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTS } from '../src/js/sim/facts.js';
import { shiftDay } from '../src/js/progress.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.W2_B12_SHOT_DIR || '';
const TODAY = '2026-12-20';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = (k) => `${MONTHS[+k.slice(5, 7) - 1]} ${+k.slice(8, 10)}`;
const fmt = (n) => Number(n).toLocaleString('en-US');

function make28Days(today = TODAY) {
  const days = {};
  const ordered = [];
  for (let i = 27; i >= 0; i--) {
    const k = shiftDay(today, -i);
    const plays = (i % 4) + 1;
    const best = 125000 + (27 - i) * 13579;
    days[k] = { plays, best };
    ordered.push({ key: k, plays, best, detail: `${niceDate(k)}: ${plays} ${plays === 1 ? 'game' : 'games'} · best ${fmt(best)}` });
  }
  return { daily: { v: 1, days, longest: 28 }, ordered };
}

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function setGuardedEnv(page, { width, height, textScale = 1.3, android = true, sat = 28, sab = 22 }) {
  await page.setViewportSize({ width, height });
  await page.evaluate(({ textScale: ts, android: and, sat: top, sab: bot }) => {
    const de = document.documentElement;
    de.classList.toggle('android', !!and);
    de.classList.toggle('large-type', ts > 1.05);
    de.style.setProperty('--text-scale', String(ts));
    de.style.setProperty('--sat', top + 'px');
    de.style.setProperty('--sab', bot + 'px');
    de.style.setProperty('--sal', '0px');
    de.style.setProperty('--sar', '0px');
  }, { textScale, android, sat, sab });
  await page.waitForTimeout(40);
}

// Measure element's effective visible box intersected with viewport AND every clipping ancestor.
async function effectiveVisibleBox(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    let left = Math.max(0, r.left), top = Math.max(0, r.top);
    let right = Math.min(window.innerWidth, r.right), bottom = Math.min(window.innerHeight, r.bottom);
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(hidden|auto|scroll|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
        const pr = p.getBoundingClientRect();
        left = Math.max(left, pr.left);
        top = Math.max(top, pr.top);
        right = Math.min(right, pr.right);
        bottom = Math.min(bottom, pr.bottom);
      }
    }
    const visW = Math.max(0, right - left);
    const visH = Math.max(0, bottom - top);
    const cx = left + visW / 2, cy = top + visH / 2;
    const hit = visW > 0 && visH > 0 ? document.elementFromPoint(cx, cy) : null;
    const hitSelf = !!(hit && (hit === el || el.contains(hit)));
    return {
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 },
      vis: { w: Math.round(visW * 10) / 10, h: Math.round(visH * 10) / 10 },
      hitSelf,
      hitTag: hit ? `${hit.tagName}#${hit.id}.${hit.className}` : 'none',
    };
  }, selector);
}

async function measureRecordsLayout(page) {
  return page.evaluate(() => {
    const sec = document.querySelector('.records-screen');
    const cols = document.querySelector('.records-screen .cols');
    const tabsWrap = document.querySelector('.rec-tabs');
    const tabs = [...document.querySelectorAll('.rec-tabs [role=tab]')];
    const cal = document.querySelector('.cal');
    const detail = document.querySelector('#r-cal-detail');
    const back = document.querySelector('#b-back');
    const secR = sec ? sec.getBoundingClientRect() : null;
    const colsR = cols ? cols.getBoundingClientRect() : null;
    const detR = detail ? detail.getBoundingClientRect() : null;
    const backR = back ? back.getBoundingClientRect() : null;
    const tabMetrics = tabs.map((b) => {
      const r = b.getBoundingClientRect();
      return {
        id: b.id,
        text: b.textContent.trim(),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        sw: b.scrollWidth,
        cw: b.clientWidth,
        clipped: b.scrollWidth > b.clientWidth + 1 || r.right > window.innerWidth + 1 || r.left < -1,
      };
    });
    const overX = [];
    for (const [label, node] of [['screen', sec], ['cols', cols], ['rec-tabs', tabsWrap], ['cal', cal], ['cal-detail', detail]]) {
      if (node && node.getClientRects().length && node.scrollWidth > node.clientWidth + 1) {
        overX.push({ label, sw: node.scrollWidth, cw: node.clientWidth });
      }
    }
    const h2 = document.querySelector('#r-h');
    const h2R = h2 ? h2.getBoundingClientRect() : null;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docOverX: document.documentElement.scrollWidth > window.innerWidth + 1,
      secFitsVp: !!(secR && secR.left >= -1 && secR.right <= window.innerWidth + 1 && secR.top >= -1 && secR.bottom <= window.innerHeight + 1),
      h2InVp: !!(h2R && h2R.top >= -1 && h2R.bottom <= window.innerHeight + 1 && h2R.left >= -1 && h2R.right <= window.innerWidth + 1),
      colsScrollLeft: cols ? cols.scrollLeft : 0,
      overX,
      tabMetrics,
      calCount: document.querySelectorAll('.cal li').length,
      calBtnCount: document.querySelectorAll('.cal .cal-btn').length,
      detailText: detail ? detail.textContent.trim() : '',
      detailInsideCols: !!(detR && colsR && detR.left >= colsR.left - 1 && detR.right <= colsR.right + 1 && detR.top >= colsR.top - 1 && detR.bottom <= colsR.bottom + 1),
      backSize: backR ? { w: Math.round(backR.width), h: Math.round(backR.height), inVp: backR.bottom <= window.innerHeight + 1 && backR.right <= window.innerWidth + 1 } : null,
    };
  });
}

export const tests = [
  {
    name: 'W1-S3-10 static CSS & screens.js guards: responsive wrapping .rec-tabs, auto-fill >=46px .cal, minmax(0,1fr) .cols, and stateful Records refresh',
    node: true,
    async run(t) {
      const css = fs.readFileSync(path.join(GAME, 'src/styles/main.css'), 'utf8');
      const scr = fs.readFileSync(path.join(GAME, 'src/js/ui/screens.js'), 'utf8');
      t.expect(/\.rec-tabs\s*\{[^}]*flex-wrap:\s*wrap/.test(css), 'main.css .rec-tabs uses flex-wrap: wrap so full tab labels never clip');
      t.expect(!/\.cal\s*\{[^}]*repeat\(7,\s*1fr\)/.test(css), 'main.css .cal no longer locks 7 rigid columns');
      t.expect(/\.cal\s*\{[^}]*repeat\(auto-fill,\s*minmax\(4[68]px,\s*1fr\)\)/.test(css), 'main.css .cal reflows into >=46px columns with repeat(auto-fill, ...)');
      t.expect(/\.records-screen\s+\.cols\s*\{[^}]*minmax\(0,\s*1fr\)/.test(css), 'main.css .records-screen .cols prevents grid min-content blowout');
      t.expect(/recState/.test(scr), 'screens.js retains Records state (tab, selected day, scroll, focus) across breakpoint and storage refreshes');
    },
  },
  {
    name: 'W1-S3-10 browser: guarded 320-430 portrait (100/115/130% text, 28/22 insets), short landscape & desktop keep full tabs, all 28 >=44px chronological days, uncut detail, visible focus, 51 Scrapbook entries, rotation & storage preservation, and Back focus return',
    url: 'index.html?tier=2d',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const { daily, ordered } = make28Days(TODAY);
      const firstDay = ordered[0], midDay = ordered[13], lastDay = ordered[27];

      await t.page.evaluate(({ daily: d }) => {
        localStorage.clear();
        localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
        localStorage.setItem('hsg-pinball:stats', JSON.stringify({
          v: 1, games: 28, score: 4200000, best: { easy: 310000, standard: 492000, expert: 280000 },
          modeWins: [3, 2, 1, 4, 2, 1], bestWins: 3, wizards: 0, mbs: [4, 2, 0], jackpots: 12,
          skillShots: 18, baths: 64, rows: 5, boils: 7, extraBalls: 3, matches: 2,
          earned: { first: '2026-12-01', daily3: '2026-12-05', daily7: '2026-12-10' },
          facts: ['bhSuperior', 'three'],
        }));
      }, { daily });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', TODAY);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale: 1.3 });

      // 1. Guarded 320x568 at 130% text, Android 32px edge guards, 28/22 insets: open Records via Title #b-records
      await setGuardedEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.page.focus('#b-records');
      await t.page.click('#b-records');
      await t.page.waitForSelector('.records-screen');
      await t.waitFrames(2);

      const m320 = await measureRecordsLayout(t.page);
      t.equal(m320.docOverX, false, '320x568 130% guarded: no document horizontal overflow');
      t.equal(m320.secFitsVp, true, '320x568 130% guarded: Records dialog fits viewport');
      t.equal(m320.h2InVp, true, '320x568 130% guarded: Records heading stays in viewport');
      t.equal(m320.overX, [], '320x568 130% guarded: zero horizontal overflow in Records components: ' + JSON.stringify(m320.overX));
      t.equal(m320.tabMetrics.map((x) => x.text), ['Overview', 'Goals', 'Scrapbook'], '320x568 130% guarded: all 3 full tab labels intact');
      t.expect(m320.tabMetrics.every((x) => !x.clipped && x.w >= 44 && x.h >= 44), '320x568 130% guarded: no clipped tab labels and all >=44x44: ' + JSON.stringify(m320.tabMetrics));
      t.equal([m320.calCount, m320.calBtnCount], [28, 28], 'all 28 played calendar dates present');
      t.expect(m320.backSize && m320.backSize.h >= 44 && m320.backSize.w >= 44 && m320.backSize.inVp, 'Back button >=44x44 and visible: ' + JSON.stringify(m320.backSize));
      await saveShot(t.page, '320-130-overview-initial');

      // 2. Verify ALL 28 chronological dates on 320x568 guarded 130% have >=44x44 effective visible hit area via vertical scroll alone
      const domDays = await t.page.evaluate(() => [...document.querySelectorAll('.cal .cal-btn')].map((b) => b.dataset.day));
      t.equal(domDays, ordered.map((x) => x.key), '28 calendar dates preserve strict chronological DOM order');
      const badDays = [];
      for (const entry of ordered) {
        const box = await effectiveVisibleBox(t.page, `.cal-btn[data-day="${entry.key}"]`);
        if (!box || box.vis.w < 44 || box.vis.h < 44 || !box.hitSelf) badDays.push({ day: entry.key, box });
      }
      t.equal(badDays, [], '320x568 130% guarded: all 28 played dates have >=44x44 unobstructed visible hit area: ' + JSON.stringify(badDays.slice(0, 3)));

      // 3. Touch/click earliest, middle, and latest dates and verify uncut detail & agreement
      for (const [tag, entry] of [['earliest', firstDay], ['middle', midDay], ['latest', lastDay]]) {
        await t.page.locator(`.cal-btn[data-day="${entry.key}"]`).scrollIntoViewIfNeeded();
        await t.page.click(`.cal-btn[data-day="${entry.key}"]`);
        await t.waitFrames(2);
        const pressed = await t.page.locator(`.cal-btn[data-day="${entry.key}"]`).getAttribute('aria-pressed');
        t.equal(pressed, 'true', `${tag} day (${entry.key}) sets aria-pressed=true`);
        const det = await measureRecordsLayout(t.page);
        t.equal(det.h2InVp, true, `${tag} day: Records heading stays pinned in viewport`);
        t.equal(det.detailText, entry.detail, `${tag} day detail matches exact date, plays & best`);
        t.equal(det.detailInsideCols, true, `${tag} day detail sits fully inside visible scrollport (horizontal + vertical)`);
        t.equal(det.overX, [], `${tag} day selection introduces zero horizontal overflow: ` + JSON.stringify(det.overX));
        await saveShot(t.page, `320-130-day-${tag}`);
      }

      // 4. Keyboard traversal through tabs and dates: visible focus + ArrowRight/ArrowLeft/Home/End on calendar + Enter select
      await t.page.focus('#rt-a');
      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'rt-b', 'ArrowRight reaches Goals tab');
      const mGoals = await measureRecordsLayout(t.page);
      t.equal(mGoals.overX, [], 'Goals tab has zero horizontal overflow at 320x568 130%: ' + JSON.stringify(mGoals.overX));
      await saveShot(t.page, '320-130-goals');

      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'rt-c', 'ArrowRight reaches Scrapbook tab');
      const scrapInfo = await t.page.evaluate(() => {
        const items = [...document.querySelectorAll('#r-scrapbook li')];
        return {
          total: items.length,
          seen: items.filter((li) => li.classList.contains('got')).length,
          unseen: items.filter((li) => li.classList.contains('todo')).length,
          sampleUnseen: (items.find((li) => li.classList.contains('todo')) || {}).textContent || '',
          text: (document.querySelector('#r-scrapbook') || {}).textContent || '',
        };
      });
      t.equal(scrapInfo.total, Object.keys(FACTS).length, 'Scrapbook preserves all 51 sourced entries');
      t.equal(scrapInfo.seen, 2, 'Scrapbook shows both seen facts');
      t.expect(scrapInfo.text.includes(FACTS.bhSuperior.text) && scrapInfo.text.includes(FACTS.three.text), 'Scrapbook retains exact seen fact wording');
      t.expect(/not yet discovered.*found /.test(scrapInfo.sampleUnseen), 'Scrapbook retains unseen clue wording: ' + scrapInfo.sampleUnseen);
      const mScrap = await measureRecordsLayout(t.page);
      t.equal(mScrap.overX, [], 'Scrapbook tab has zero horizontal overflow at 320x568 130%: ' + JSON.stringify(mScrap.overX));
      await saveShot(t.page, '320-130-scrapbook');

      // Rotate while on Scrapbook -> landscape -> portrait: Scrapbook tab MUST survive (CD-WF5-09)
      await setGuardedEnv(t.page, { width: 568, height: 320, textScale: 1.3, android: true, sat: 0, sab: 0 });
      await t.waitFrames(2);
      await setGuardedEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.waitFrames(2);
      t.equal(await t.page.locator('.records-screen').getAttribute('data-tab'), 'c', 'Scrapbook tab survives portrait -> landscape -> portrait rotation (CD-WF5-09)');
      t.equal(await t.page.locator('#rt-c').getAttribute('aria-selected'), 'true', 'Scrapbook tab stays aria-selected=true after rotation');

      // External storage event while on Scrapbook tab must NOT reset back to Overview (CD-WF6-32)
      await t.page.evaluate(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:daily' }));
      });
      await t.waitFrames(2);
      t.equal(await t.page.locator('.records-screen').getAttribute('data-tab'), 'c', 'Storage update does not reset Scrapbook back to Overview (CD-WF6-32)');

      // Return to Overview, keyboard-focus earliest day, select via Enter, verify visible dual-ring focus, then rotate landscape & back
      await t.page.click('#rt-a');
      await t.waitFrames(2);
      await t.page.focus(`.cal-btn[data-day="${lastDay.key}"]`);
      await t.page.keyboard.press('Home');
      const homeDay = await t.page.evaluate(() => document.activeElement && document.activeElement.dataset.day);
      t.equal(homeDay, firstDay.key, 'Keyboard Home jumps to earliest played date');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      const focusRing = await t.page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a);
        const r = a.getBoundingClientRect(), cr = document.querySelector('.records-screen .cols').getBoundingClientRect();
        return {
          day: a.dataset.day,
          pressed: a.getAttribute('aria-pressed'),
          fv: a.matches(':focus-visible'),
          outlineW: cs.outlineWidth,
          outlineC: cs.outlineColor,
          inScrollport: r.left >= cr.left - 1 && r.right <= cr.right + 1 && r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1,
        };
      });
      t.equal([focusRing.day, focusRing.pressed, focusRing.fv], [firstDay.key, 'true', true], 'Keyboard Enter selects earliest date with :focus-visible: ' + JSON.stringify(focusRing));
      t.equal(focusRing.outlineW, '3px', 'Focused calendar date renders 3px focus ring');
      t.equal(focusRing.inScrollport, true, 'Focused calendar date sits cleanly inside visible scrollport');
      await saveShot(t.page, '320-130-kb-earliest-focus');

      // Rotate 320x568 -> 568x320 landscape -> back to 320x568 portrait: earliest selection, detail & focus MUST survive!
      await setGuardedEnv(t.page, { width: 568, height: 320, textScale: 1.3, android: true, sat: 0, sab: 0 });
      await t.waitFrames(2);
      const rotLand = await t.page.evaluate(() => ({
        pressedDay: (document.querySelector('.cal-btn[aria-pressed="true"]') || {}).dataset?.day || '',
        activeDay: document.activeElement?.dataset?.day || '',
        detail: (document.querySelector('#r-cal-detail') || {}).textContent?.trim() || '',
      }));
      t.equal(rotLand.pressedDay, firstDay.key, 'landscape rotation keeps selected earliest day');
      t.equal(rotLand.activeDay, firstDay.key, 'landscape rotation keeps focus on selected earliest day');
      t.equal(rotLand.detail, firstDay.detail, 'landscape rotation keeps selected day detail');
      const m568 = await measureRecordsLayout(t.page);
      t.equal(m568.overX, [], '568x320 guarded short landscape has zero horizontal overflow: ' + JSON.stringify(m568.overX));
      await saveShot(t.page, '568x320-130-rotated');

      // Storage update while earliest day is selected: refreshes plays & best while preserving selection & focus (CD-WF6-32)
      const updatedBest = firstDay.best + 55000, updatedPlays = firstDay.plays + 1;
      await t.page.evaluate(({ key, plays, best }) => {
        const cur = JSON.parse(localStorage.getItem('hsg-pinball:daily'));
        cur.days[key] = { plays, best };
        localStorage.setItem('hsg-pinball:daily', JSON.stringify(cur));
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:daily' }));
      }, { key: firstDay.key, plays: updatedPlays, best: updatedBest });
      await t.waitFrames(2);
      const afterSto = await t.page.evaluate(() => ({
        pressedDay: (document.querySelector('.cal-btn[aria-pressed="true"]') || {}).dataset?.day || '',
        activeDay: document.activeElement?.dataset?.day || '',
        detail: (document.querySelector('#r-cal-detail') || {}).textContent?.trim() || '',
      }));
      t.equal(afterSto.pressedDay, firstDay.key, 'storage update preserves selected day');
      t.equal(afterSto.activeDay, firstDay.key, 'storage update preserves focus on selected day');
      t.equal(afterSto.detail, `${niceDate(firstDay.key)}: ${updatedPlays} games · best ${fmt(updatedBest)}`, 'storage update refreshes selected day plays and best score');

      // Rotate back to 320x568 portrait -> selection & focus still intact
      await setGuardedEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.waitFrames(2);
      const rotBack = await t.page.evaluate(() => ({
        tab: document.querySelector('.records-screen')?.getAttribute('data-tab'),
        pressedDay: document.querySelector('.cal-btn[aria-pressed="true"]')?.dataset?.day || '',
        activeDay: document.activeElement?.dataset?.day || '',
      }));
      t.equal(rotBack, { tab: 'a', pressedDay: firstDay.key, activeDay: firstDay.key }, 'rotating back to 320x568 portrait preserves tab, selected day & focus');

      // 5. Sweep remaining portrait widths (320 @ 100/115%, 360, 375, 390, 412, 430 @ 130%) + short landscapes (844x390, 863x256) + desktop (1280x800)
      const matrix = [
        { label: '320-100', width: 320, height: 568, textScale: 1.0, android: true, sat: 28, sab: 22, portrait: true },
        { label: '320-115', width: 320, height: 568, textScale: 1.15, android: true, sat: 28, sab: 22, portrait: true },
        { label: '360-130', width: 360, height: 640, textScale: 1.3, android: true, sat: 28, sab: 22, portrait: true },
        { label: '375-130', width: 375, height: 667, textScale: 1.3, android: true, sat: 28, sab: 22, portrait: true },
        { label: '390-130', width: 390, height: 844, textScale: 1.3, android: true, sat: 28, sab: 22, portrait: true },
        { label: '412-130', width: 412, height: 915, textScale: 1.3, android: true, sat: 28, sab: 22, portrait: true },
        { label: '430-130', width: 430, height: 932, textScale: 1.3, android: true, sat: 28, sab: 22, portrait: true },
        { label: '844x390-130', width: 844, height: 390, textScale: 1.3, android: true, sat: 0, sab: 0, portrait: false },
        { label: '863x256-130', width: 863, height: 256, textScale: 1.3, android: true, sat: 0, sab: 0, portrait: false },
        { label: 'desktop-1280', width: 1280, height: 800, textScale: 1.0, android: false, sat: 0, sab: 0, portrait: false },
      ];
      for (const cfg of matrix) {
        await setGuardedEnv(t.page, cfg);
        await t.waitFrames(2);
        const m = await measureRecordsLayout(t.page);
        t.equal(m.docOverX, false, `${cfg.label}: zero document horizontal overflow`);
        t.equal(m.overX, [], `${cfg.label}: zero component horizontal overflow: ` + JSON.stringify(m.overX));
        if (cfg.portrait) {
          t.expect(m.tabMetrics.length === 3 && m.tabMetrics.every((x) => !x.clipped && x.w >= 44 && x.h >= 44), `${cfg.label}: all 3 tabs fit >=44x44: ` + JSON.stringify(m.tabMetrics));
        }
        const firstBox = await effectiveVisibleBox(t.page, `.cal-btn[data-day="${firstDay.key}"]`);
        const lastBox = await effectiveVisibleBox(t.page, `.cal-btn[data-day="${lastDay.key}"]`);
        t.expect(firstBox && firstBox.vis.w >= 44 && firstBox.vis.h >= 44 && firstBox.hitSelf, `${cfg.label}: earliest date >=44x44 visible & hittable: ` + JSON.stringify(firstBox));
        t.expect(lastBox && lastBox.vis.w >= 44 && lastBox.vis.h >= 44 && lastBox.hitSelf, `${cfg.label}: latest date >=44x44 visible & hittable: ` + JSON.stringify(lastBox));
        if (cfg.label === '390-130' || cfg.label === '863x256-130' || cfg.label === 'desktop-1280') {
          await saveShot(t.page, `${cfg.label}-records`);
        }
      }

      // 6. Back button returns to Title and restores focus to #b-records
      await setGuardedEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.waitFrames(2);
      await t.page.click('#b-back');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'title', 'Back returns to Title');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-records', 'Back restores focus to original opener #b-records');
    },
  },
];
