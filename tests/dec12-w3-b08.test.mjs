// Pipeline dec12 Wave 3, Batch W3-B08 (WF-5 input_accessibility):
// - W5-P-N01 (merged W6-S2-03): Preserve Records session across portrait <-> landscape rotations and real two-tab
//   storage refreshes: selected/focused day & uncut detail, logical active section (Overview/Goals/Scrapbook),
//   section-anchored reading position, visible focus & sticky-detail clearance, >=44x44 guarded 320px/130% hit areas,
//   and Back opener focus restoration.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACTS } from '../src/js/sim/facts.js';
import { shiftDay } from '../src/js/progress.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.W3_B08_SHOT_DIR || '';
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

function makeStats(extra = {}) {
  return {
    v: 1, seed: 2, games: 28, score: 4200000,
    best: { easy: 310000, standard: 492000, expert: 280000 },
    modeWins: [3, 2, 1, 4, 2, 1], bestWins: 3, wizards: 0, mbs: [4, 2, 0],
    jackpots: 12, skillShots: 18, baths: 64, rows: 5, boils: 7, extraBalls: 3, matches: 2,
    earned: { checkin: '2026-12-01', streak3: '2026-12-05', streak7: '2026-12-10' },
    facts: ['bhSuperior', 'three'],
    ...extra,
  };
}

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function setEnv(page, { width, height, textScale = 1, android = false, sat = 0, sab = 0 }) {
  await page.setViewportSize({ width, height });
  await page.evaluate(({ ts, and, top, bot }) => {
    const de = document.documentElement;
    de.classList.toggle('android', !!and);
    de.classList.toggle('large-type', ts > 1.05);
    de.style.setProperty('--text-scale', String(ts));
    de.style.setProperty('--sat', top + 'px');
    de.style.setProperty('--sab', bot + 'px');
    de.style.setProperty('--sal', '0px');
    de.style.setProperty('--sar', '0px');
  }, { ts: textScale, and: android, top: sat, bot: sab });
}

// Measure element visibility WITHOUT mutating scroll, intersecting viewport, clipping ancestors, AND sticky #r-cal-detail.
async function liveVisibleBox(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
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
    const detail = document.querySelector('#r-cal-detail');
    let stickyOverlap = 0;
    if (detail && detail !== el && !detail.contains(el) && detail.getClientRects().length) {
      const dr = detail.getBoundingClientRect();
      if (dr.bottom > top && dr.top < bottom && dr.right > left && dr.left < right) {
        stickyOverlap = Math.round((Math.min(bottom, dr.bottom) - Math.max(top, dr.top)) * 10) / 10;
        top = Math.max(top, dr.bottom);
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
      stickyOverlap,
      hitSelf,
      hitTag: hit ? `${hit.tagName}#${hit.id}.${hit.className}` : 'none',
    };
  }, selector);
}

async function readRecordsState(page) {
  return page.evaluate(() => {
    const sec = document.querySelector('.records-screen');
    const cols = document.querySelector('.records-screen .cols');
    const act = document.activeElement;
    const pressed = document.querySelector('.cal-btn[aria-pressed="true"]');
    const detail = document.querySelector('#r-cal-detail');
    const rpc = document.querySelector('#rp-c');
    const colsR = cols ? cols.getBoundingClientRect() : null;
    const rpcR = rpc ? rpc.getBoundingClientRect() : null;
    const detR = detail ? detail.getBoundingClientRect() : null;
    const facts = [...document.querySelectorAll('#r-scrapbook li')];
    let topVisibleFactIdx = -1;
    if (colsR) {
      for (let i = 0; i < facts.length; i++) {
        const fr = facts[i].getBoundingClientRect();
        if (fr.height > 0 && fr.bottom > colsR.top + 4 && fr.top < colsR.bottom - 4) {
          topVisibleFactIdx = i;
          break;
        }
      }
    }
    const overX = [];
    for (const [label, node] of [
      ['screen', sec], ['cols', cols], ['rec-tabs', document.querySelector('.rec-tabs')],
      ['cal', document.querySelector('.cal')], ['cal-detail', detail],
    ]) {
      if (node && node.getClientRects().length && node.scrollWidth > node.clientWidth + 1) {
        overX.push({ label, sw: node.scrollWidth, cw: node.clientWidth });
      }
    }
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      tab: sec ? sec.getAttribute('data-tab') : null,
      selectedTab: (document.querySelector('.rec-tabs [aria-selected="true"]') || {}).id || null,
      pressedDay: pressed ? pressed.dataset.day : null,
      detailText: detail ? detail.textContent.trim() : '',
      detailInsideCols: !!(detR && colsR && detR.left >= colsR.left - 1 && detR.right <= colsR.right + 1 && detR.top >= colsR.top - 1 && detR.bottom <= colsR.bottom + 1),
      activeId: act ? act.id || '' : '',
      activeClass: act ? act.className || '' : '',
      activeDay: act && act.dataset ? act.dataset.day || '' : '',
      activeVisible: !!(act && act.getClientRects().length),
      activeFV: !!(act && act.matches && act.matches(':focus-visible')),
      scrollTop: cols ? Math.round(cols.scrollTop) : 0,
      scrapbookInCols: !!(rpcR && colsR && rpcR.height > 0 && rpcR.bottom > colsR.top + 12 && rpcR.top < colsR.bottom - 12),
      topVisibleFactIdx,
      scrapbookTitle: (document.querySelector('#rp-c h3') || {}).textContent?.trim() || '',
      gamesText: [...document.querySelectorAll('#rp-a .keys tr')].find((tr) => tr.querySelector('th')?.textContent === 'Games finished')?.querySelector('td')?.textContent?.trim() || '',
      docOverX: document.documentElement.scrollWidth > window.innerWidth + 1,
      overX,
    };
  });
}

async function seedAndBoot(t, { daily, stats, textScale = 1 }) {
  await t.waitIdle(30000);
  await t.page.evaluate(({ d, s }) => {
    localStorage.clear();
    localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
    localStorage.setItem('hsg-pinball:stats', JSON.stringify(s));
  }, { d: daily, s: stats });
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', TODAY);
  await t.game('applySettings', { tipsSeen: true, motion: 'reduced', textScale });
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- Static & Unit Guards
  {
    name: 'W5-P-N01 static guards: Records section anchors, focusable panels, opener preservation, sticky-detail clearance, and reconciled finish refresh',
    node: true,
    async run(t) {
      const scr = fs.readFileSync(path.join(GAME, 'src/js/ui/screens.js'), 'utf8');
      const main = fs.readFileSync(path.join(GAME, 'src/js/main.js'), 'utf8');
      const css = fs.readFileSync(path.join(GAME, 'src/styles/main.css'), 'utf8');
      t.expect(/id="rp-c"[^>]*tabindex="-1"/.test(scr), 'screens.js marks #rp-c (and sibling section panels) programmatically focusable with tabindex="-1"');
      t.expect(/scrollPaddingTop/.test(scr), 'screens.js dynamically syncs .cols scrollPaddingTop to sticky #r-cal-detail height');
      t.expect(/\.rp:focus-visible/.test(css), 'main.css styles .rp:focus-visible with the unified dual-ring focus indicator');
      t.expect(/S\.records\('title',\s*'b-records'\)/.test(scr), 'Title #b-records passes explicit opener ID so touch taps also restore focus to #b-records');
      t.expect(/reconciled\s*=\s*.*reconcileFinishes\(\)/.test(main), 'main.js storage listener refreshes Records when reconcileFinishes() commits a cross-tab finish');
    },
  },

  // ---------------------------------------------------------------------------------------------- Check 1: records-rotation-keeps-day-and-focus
  {
    name: 'W5-P-N01 Check 1 (records-rotation-keeps-day-and-focus): 390x844 <-> 844x390 keeps selected earlier date, detail, Scrapbook reading pane & section focus, and Back restores #b-records',
    url: 'index.html?tier=2d',
    viewports: ['mobile'],
    async run(t) {
      const { daily, ordered } = make28Days(TODAY);
      const earlyDay = ordered[2]; // 3rd earliest day
      await seedAndBoot(t, { daily, stats: makeStats(), textScale: 1 });
      await setEnv(t.page, { width: 390, height: 844, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.waitFrames(2);

      // Open Records from Title using keyboard access
      await t.page.focus('#b-records');
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('.records-screen');
      await t.waitFrames(2);

      // Scroll to an earlier played date via keyboard Home + ArrowRight x2 and activate with Enter
      await t.page.focus(`.cal-btn[data-day="${ordered[27].key}"]`);
      await t.page.keyboard.press('Home');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);

      const s1Before = await readRecordsState(t.page);
      t.equal([s1Before.tab, s1Before.pressedDay, s1Before.activeDay], ['a', earlyDay.key, earlyDay.key], '390x844 before rotate: earlier day selected and focused');
      t.equal(s1Before.detailText, earlyDay.detail, '390x844 before rotate: complete matching detail');
      const boxBefore = await liveVisibleBox(t.page, `.cal-btn[data-day="${earlyDay.key}"]`);
      t.expect(boxBefore && boxBefore.vis.w >= 44 && boxBefore.vis.h >= 44 && boxBefore.stickyOverlap === 0 && boxBefore.hitSelf, '390x844 before rotate: active calendar button unobstructed below sticky detail: ' + JSON.stringify(boxBefore));
      await saveShot(t.page, 'check1-day-390x844-before');

      // Rotate to 844x390 landscape
      await setEnv(t.page, { width: 844, height: 390, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const s1Land = await readRecordsState(t.page);
      t.equal([s1Land.pressedDay, s1Land.activeDay, s1Land.detailText], [earlyDay.key, earlyDay.key, earlyDay.detail], '844x390 landscape: selected day, detail and focus survive');
      const boxLand = await liveVisibleBox(t.page, `.cal-btn[data-day="${earlyDay.key}"]`);
      t.expect(boxLand && boxLand.vis.w >= 44 && boxLand.vis.h >= 44 && boxLand.stickyOverlap === 0 && boxLand.hitSelf, '844x390 landscape: focused calendar button stays unobstructed below sticky detail: ' + JSON.stringify(boxLand));
      await saveShot(t.page, 'check1-day-844x390-landscape');

      // Rotate back to 390x844 portrait
      await setEnv(t.page, { width: 390, height: 844, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      const s1Return = await readRecordsState(t.page);
      t.equal([s1Return.tab, s1Return.pressedDay, s1Return.activeDay, s1Return.detailText], ['a', earlyDay.key, earlyDay.key, earlyDay.detail], '390x844 return: Overview tab, selected day, detail and focus survive');
      await saveShot(t.page, 'check1-day-390x844-return');

      // Repeat after visiting Scrapbook, focusing its reading pane (.cols), and scrolling down into Scrapbook (Fact #15)
      await t.page.focus('#rt-a');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'rt-c', 'ArrowRight reaches Scrapbook tab #rt-c');
      await t.page.keyboard.press('Tab');
      t.equal(await t.page.evaluate(() => document.activeElement?.classList.contains('cols')), true, 'Tab from #rt-c focuses Scrapbook reading pane (.cols)');
      await t.page.evaluate(() => {
        const cols = document.querySelector('.records-screen .cols');
        const fact15 = document.querySelectorAll('#r-scrapbook li')[14];
        const top = fact15.getBoundingClientRect().top - cols.getBoundingClientRect().top + cols.scrollTop;
        cols.scrollTop = Math.max(0, Math.round(top));
      });
      await t.waitFrames(2);
      const scBefore = await readRecordsState(t.page);
      t.equal(scBefore.tab, 'c', 'Scrapbook tab active before rotation');
      t.expect(scBefore.topVisibleFactIdx >= 12 && scBefore.topVisibleFactIdx <= 16, 'Scrapbook scrolled to Fact #15 before rotation: idx=' + scBefore.topVisibleFactIdx);
      await saveShot(t.page, 'check1-scrapbook-390x844-before');

      // Rotate to 844x390 landscape: Scrapbook section & Fact #15 MUST stay visible in viewport and focus MUST stay in reading pane
      await setEnv(t.page, { width: 844, height: 390, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const scLand = await readRecordsState(t.page);
      t.equal(scLand.scrapbookInCols, true, '844x390 landscape: Scrapbook section (#rp-c) stays scrolled into view (not stranded off-screen below Goals)');
      t.expect(scLand.topVisibleFactIdx >= 12 && scLand.topVisibleFactIdx <= 16, '844x390 landscape: Scrapbook reading position stays anchored near Fact #15: idx=' + scLand.topVisibleFactIdx);
      t.expect(scLand.activeClass.includes('cols') || scLand.activeId === 'rp-c', '844x390 landscape: focus stays in Records reading pane / Scrapbook section: ' + JSON.stringify([scLand.activeId, scLand.activeClass]));
      t.equal(scLand.pressedDay, earlyDay.key, '844x390 landscape: prior Overview selected day remains preserved in background');
      await saveShot(t.page, 'check1-scrapbook-844x390-landscape');

      // Rotate back to 390x844 portrait: Scrapbook tab, reading position and focus MUST return
      await setEnv(t.page, { width: 390, height: 844, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      const scReturn = await readRecordsState(t.page);
      t.equal([scReturn.tab, scReturn.selectedTab], ['c', 'rt-c'], '390x844 return: Scrapbook tab stays selected');
      t.expect(scReturn.topVisibleFactIdx >= 12 && scReturn.topVisibleFactIdx <= 16, '390x844 return: Scrapbook reading position stays anchored near Fact #15: idx=' + scReturn.topVisibleFactIdx);
      t.expect(scReturn.activeClass.includes('cols') || scReturn.activeId === 'rp-c', '390x844 return: focus returns to reading pane: ' + JSON.stringify([scReturn.activeId, scReturn.activeClass]));
      await saveShot(t.page, 'check1-scrapbook-390x844-return');

      // Separate Scrapbook visit with focus on #rt-c tab -> rotate landscape (#rp-c focused & visible) -> return (#rt-c focused)
      await t.page.focus('#rt-c');
      await setEnv(t.page, { width: 844, height: 390, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const tabLand = await readRecordsState(t.page);
      t.equal([tabLand.activeId, tabLand.scrapbookInCols], ['rp-c', true], '844x390 landscape from #rt-c: focuses Scrapbook section #rp-c and scrolls it into view');
      const rpFocus = await t.page.evaluate(() => {
        const a = document.activeElement, cs = getComputedStyle(a);
        return { id: a?.id, fv: !!a?.matches(':focus-visible'), ow: cs.outlineWidth, oo: cs.outlineOffset };
      });
      t.equal([rpFocus.id, rpFocus.fv, rpFocus.ow, rpFocus.oo], ['rp-c', true, '3px', '-3px'], '844x390 landscape #rp-c renders unclipped inset 3px dual-ring focus indicator: ' + JSON.stringify(rpFocus));
      await setEnv(t.page, { width: 390, height: 844, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      const tabReturn = await readRecordsState(t.page);
      t.equal([tabReturn.tab, tabReturn.activeId], ['c', 'rt-c'], '390x844 return from #rp-c: restores Scrapbook tab #rt-c focus');

      // Unfocused/touch Scrapbook reading -> rotate landscape & back must NEVER yank focus back to Overview .cal-btn or #b-back
      await t.page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await setEnv(t.page, { width: 844, height: 390, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const blurLand = await readRecordsState(t.page);
      t.equal([blurLand.activeId, blurLand.scrapbookInCols], ['rp-c', true], 'unfocused Scrapbook rotation to landscape keeps Scrapbook #rp-c focused and in view (never jumps to Overview calendar)');
      await setEnv(t.page, { width: 390, height: 844, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      const blurReturn = await readRecordsState(t.page);
      t.equal(blurReturn.tab, 'c', 'unfocused Scrapbook return stays on Scrapbook');
      t.expect(blurReturn.activeId !== 'b-back', 'unfocused Scrapbook return does not drop focus onto Back: ' + blurReturn.activeId);

      // Press Back via keyboard -> returns to Title and restores focus to #b-records
      await t.page.focus('#b-back');
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('#b-records');
      t.equal((await t.state()).screen, 'title', 'Back returns to Title');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'b-records', 'Back restores focus to Records opener #b-records on Title');

      // Touch-style click on #b-records while activeElement is still #b-play -> rotate -> Back still restores #b-records
      await t.page.focus('#b-play');
      await t.page.evaluate(() => document.getElementById('b-records').click());
      await t.page.waitForSelector('.records-screen');
      await setEnv(t.page, { width: 844, height: 390, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.page.click('#b-back');
      await t.page.waitForSelector('#b-records');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'b-records', 'Touch-style click without prior focus still restores #b-records on Back');
    },
  },

  // ---------------------------------------------------------------------------------------------- Check 2: readable_guarded_records
  {
    name: 'W5-P-N01 Check 2 (readable_guarded_records): 320px guarded 130% type with 28 dates keeps readable tabs/dates, >=44x44 live hit areas clear of sticky detail, rotation survival, and Back opener restore',
    url: 'index.html?tier=2d',
    viewports: ['mobile'],
    async run(t) {
      const { daily, ordered } = make28Days(TODAY);
      const earliest = ordered[0], latest = ordered[27];
      await seedAndBoot(t, { daily, stats: makeStats(), textScale: 1.3 });
      await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.waitFrames(2);

      await t.page.focus('#b-records');
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('.records-screen');
      await t.waitFrames(2);

      // Select earliest via keyboard Home -> Enter, then verify LIVE box without scroll-center cheat!
      await t.page.focus(`.cal-btn[data-day="${latest.key}"]`);
      await t.page.keyboard.press('Home');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      const eState = await readRecordsState(t.page);
      const eBox = await liveVisibleBox(t.page, `.cal-btn[data-day="${earliest.key}"]`);
      t.equal([eState.pressedDay, eState.activeDay, eState.detailText, eState.detailInsideCols], [earliest.key, earliest.key, earliest.detail, true], '320px 130% guarded earliest day selected with uncut visible detail');
      t.equal([eState.docOverX, eState.overX], [false, []], '320px 130% guarded earliest: zero horizontal overflow');
      t.expect(eBox && eBox.vis.w >= 44 && eBox.vis.h >= 44 && eBox.stickyOverlap === 0 && eBox.hitSelf, '320px 130% guarded earliest day live box >=44x44 clear of sticky detail: ' + JSON.stringify(eBox));
      await saveShot(t.page, 'check2-320x568-130-earliest');

      // Rotate to 568x320 guarded short landscape and verify earliest day STILL clears sticky detail >=44x44
      await setEnv(t.page, { width: 568, height: 320, textScale: 1.3, android: true, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const eLand = await readRecordsState(t.page);
      const eLandBox = await liveVisibleBox(t.page, `.cal-btn[data-day="${earliest.key}"]`);
      t.equal([eLand.pressedDay, eLand.activeDay, eLand.detailText, eLand.docOverX, eLand.overX], [earliest.key, earliest.key, earliest.detail, false, []], '568x320 130% guarded: earliest day & detail survive rotation cleanly');
      t.expect(eLandBox && eLandBox.vis.w >= 44 && eLandBox.vis.h >= 44 && eLandBox.stickyOverlap === 0 && eLandBox.hitSelf, '568x320 130% guarded: earliest day >=44x44 unobstructed below sticky detail: ' + JSON.stringify(eLandBox));
      await saveShot(t.page, 'check2-568x320-130-earliest');

      // Also check ultra-short 863x256 @ 130%
      await setEnv(t.page, { width: 863, height: 256, textScale: 1.3, android: true, sat: 0, sab: 0 });
      await t.waitFrames(2);
      await t.page.keyboard.press('End');
      await t.page.keyboard.press('Home');
      await t.waitFrames(2);
      const e256Box = await liveVisibleBox(t.page, `.cal-btn[data-day="${earliest.key}"]`);
      t.expect(e256Box && e256Box.vis.w >= 44 && e256Box.vis.h >= 44 && e256Box.stickyOverlap === 0 && e256Box.hitSelf, '863x256 130% guarded: Home onto earliest day >=44x44 clear of sticky detail: ' + JSON.stringify(e256Box));
      await saveShot(t.page, 'check2-863x256-130-earliest');

      // Rotate back to 320x568 guarded portrait, select latest day via End -> Enter, rotate & return
      await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      await t.page.keyboard.press('End');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      const lState = await readRecordsState(t.page);
      const lBox = await liveVisibleBox(t.page, `.cal-btn[data-day="${latest.key}"]`);
      t.equal([lState.pressedDay, lState.activeDay, lState.detailText, lState.detailInsideCols], [latest.key, latest.key, latest.detail, true], '320px 130% guarded latest day selected with uncut visible detail');
      t.expect(lBox && lBox.vis.w >= 44 && lBox.vis.h >= 44 && lBox.stickyOverlap === 0 && lBox.hitSelf, '320px 130% guarded latest day live box >=44x44 clear of sticky detail: ' + JSON.stringify(lBox));
      await saveShot(t.page, 'check2-320x568-130-latest');

      // Keyboard ArrowUp sweep back up to earliest day verifying no row slides under sticky #r-cal-detail
      for (let k = 0; k < 8; k++) {
        await t.page.keyboard.press('ArrowUp');
        await t.waitFrames(1);
        const activeDay = await t.page.evaluate(() => document.activeElement?.dataset?.day || '');
        const b = await liveVisibleBox(t.page, `.cal-btn[data-day="${activeDay}"]`);
        t.expect(b && b.vis.w >= 44 && b.vis.h >= 44 && b.stickyOverlap === 0 && b.hitSelf, `320px 130% ArrowUp step ${k + 1} (${activeDay}) clears sticky detail: ` + JSON.stringify(b));
      }
      // Return focus to latest day via End -> Enter so desktop rotation verifies latest selected & focused
      await t.page.keyboard.press('End');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);

      // Desktop 1280x800 check
      await setEnv(t.page, { width: 1280, height: 800, textScale: 1, android: false, sat: 0, sab: 0 });
      await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
      await t.waitFrames(2);
      const dState = await readRecordsState(t.page);
      t.equal([dState.pressedDay, dState.activeDay, dState.detailText, dState.docOverX, dState.overX], [latest.key, latest.key, latest.detail, false, []], '1280x800 desktop preserves selected day, focus, detail and zero overflow');
      await saveShot(t.page, 'check2-desktop-1280x800');

      // Return to 320x568 and press Back -> restores #b-records
      await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.page.waitForSelector('.rec-tabs');
      await t.waitFrames(2);
      await t.page.click('#b-back');
      await t.page.waitForSelector('#b-records');
      t.equal(await t.page.evaluate(() => document.activeElement?.id), 'b-records', 'Back restores opener #b-records on Title');
    },
  },

  // ---------------------------------------------------------------------------------------------- Check 3: pin-records-refresh-selected-day (REAL TWO-TAB storage events)
  {
    name: 'W5-P-N01 Check 3 (pin-records-refresh-selected-day): real two-tab Daily & stats storage updates at 320px/130% preserve focused/selected early day, Scrapbook section, focus, scroll, and updated values across rotation & Back',
    url: 'index.html?tier=2d',
    viewports: ['mobile'],
    async run(t) {
      const { daily, ordered } = make28Days(TODAY);
      const earlyDay = ordered[1]; // 2nd earliest day
      await seedAndBoot(t, { daily, stats: makeStats(), textScale: 1.3 });
      await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
      await t.waitFrames(2);

      // Open Records from Title
      await t.page.focus('#b-records');
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('.records-screen');
      await t.waitFrames(2);

      // Open a REAL second same-origin tab in the same browser context
      const tab2 = await t.page.context().newPage();
      try {
        await tab2.goto(t.page.url(), { waitUntil: 'domcontentloaded' });
        await tab2.waitForFunction(() => !!window.__game, null, { timeout: 20000 });

        // Bring Tab 1 forward, focus early played day WITHOUT pressing Enter yet (focus-only preview!)
        await t.page.bringToFront();
        await t.page.focus(`.cal-btn[data-day="${ordered[27].key}"]`);
        await t.page.keyboard.press('Home');
        await t.page.keyboard.press('ArrowRight');
        await t.waitFrames(2);
        const f0 = await readRecordsState(t.page);
        t.equal([f0.activeDay, f0.pressedDay, f0.detailText], [earlyDay.key, null, earlyDay.detail], 'Tab 1 before Tab 2 write: early day focused (unpressed) showing initial detail');
        const scrollBeforeFocusOnly = f0.scrollTop;

        // Switch to Tab 2 (putting Tab 1 in the background!) and update Daily + stats in localStorage -> real cross-tab storage events
        await tab2.bringToFront();
        const plays1 = earlyDay.plays + 2, best1 = earlyDay.best + 77000;
        const wantDetail1 = `${niceDate(earlyDay.key)}: ${plays1} games · best ${fmt(best1)}`;
        await tab2.evaluate(({ key, plays, best }) => {
          const d = JSON.parse(localStorage.getItem('hsg-pinball:daily'));
          d.days[key] = { plays, best };
          localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
          const s = JSON.parse(localStorage.getItem('hsg-pinball:stats'));
          s.games += 2;
          s.score += 150000;
          localStorage.setItem('hsg-pinball:stats', JSON.stringify(s));
        }, { key: earlyDay.key, plays: plays1, best: best1 });

        // Wait for Tab 1 (still in background!) to process the real cross-tab storage updates
        await t.page.waitForFunction((want) => (document.querySelector('#r-cal-detail')?.textContent || '').trim() === want, wantDetail1, { timeout: 6000 });
        const f1 = await readRecordsState(t.page);
        t.equal([f1.activeDay, f1.detailText, f1.gamesText], [earlyDay.key, wantDetail1, '30'], 'Background Tab 1 storage update keeps focused day, refreshes date/plays/best detail immediately, and updates Lifetime games');
        t.expect(Math.abs(f1.scrollTop - scrollBeforeFocusOnly) <= 60, `Focus-only storage refresh preserves reading scroll position (${scrollBeforeFocusOnly} -> ${f1.scrollTop})`);

        // Bring Tab 1 back, activate (press Enter) on earlyDay so aria-pressed="true", then update again from Tab 2
        await t.page.bringToFront();
        await t.page.keyboard.press('Enter');
        await t.waitFrames(2);
        t.equal((await readRecordsState(t.page)).pressedDay, earlyDay.key, 'early day now pressed (aria-pressed="true")');
        const scrollBeforePressed = (await readRecordsState(t.page)).scrollTop;

        await tab2.bringToFront();
        const plays2 = plays1 + 1, best2 = best1 + 88000;
        const wantDetail2 = `${niceDate(earlyDay.key)}: ${plays2} games · best ${fmt(best2)}`;
        await tab2.evaluate(({ key, plays, best }) => {
          const d = JSON.parse(localStorage.getItem('hsg-pinball:daily'));
          d.days[key] = { plays, best };
          localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
          const s = JSON.parse(localStorage.getItem('hsg-pinball:stats'));
          s.games += 1;
          s.score += 90000;
          localStorage.setItem('hsg-pinball:stats', JSON.stringify(s));
        }, { key: earlyDay.key, plays: plays2, best: best2 });

        await t.page.waitForFunction((want) => (document.querySelector('#r-cal-detail')?.textContent || '').trim() === want, wantDetail2, { timeout: 6000 });
        await t.page.bringToFront();
        await t.waitFrames(2);
        const f2 = await readRecordsState(t.page);
        t.equal([f2.tab, f2.pressedDay, f2.activeDay, f2.detailText, f2.gamesText], ['a', earlyDay.key, earlyDay.key, wantDetail2, '31'], 'Pressed early day + stats refreshed accurately via real two-tab storage events');
        t.expect(Math.abs(f2.scrollTop - scrollBeforePressed) <= 60, `Pressed storage refresh preserves scroll (${scrollBeforePressed} -> ${f2.scrollTop})`);
        const f2Box = await liveVisibleBox(t.page, `.cal-btn[data-day="${earlyDay.key}"]`);
        t.expect(f2Box && f2Box.vis.w >= 44 && f2Box.vis.h >= 44 && f2Box.stickyOverlap === 0 && f2Box.hitSelf, 'Refreshed selected day clears sticky detail >=44x44: ' + JSON.stringify(f2Box));
        await saveShot(t.page, 'check3-day-updated-320x568');

        // Rotate 320x568 -> 568x320 -> 320x568: updated day, plays, best, focus, pressed state survive
        await setEnv(t.page, { width: 568, height: 320, textScale: 1.3, android: true, sat: 0, sab: 0 });
        await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
        await t.waitFrames(2);
        const f2Land = await readRecordsState(t.page);
        t.equal([f2Land.pressedDay, f2Land.activeDay, f2Land.detailText], [earlyDay.key, earlyDay.key, wantDetail2], '568x320 landscape keeps refreshed day, plays, best, and focus');
        await saveShot(t.page, 'check3-day-updated-568x320');

        await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
        await t.page.waitForSelector('.rec-tabs');
        await t.waitFrames(2);
        const f2Ret = await readRecordsState(t.page);
        t.equal([f2Ret.tab, f2Ret.pressedDay, f2Ret.activeDay, f2Ret.detailText], ['a', earlyDay.key, earlyDay.key, wantDetail2], '320x568 return keeps refreshed day, plays, best, and focus');

        // Staged cross-tab finish (hsg-pinball:fin:<runId>) reconciled by Tab 1 refreshes selected day & stats while keeping selection/focus
        const playsFin = plays2 + 1, bestFin = best2 + 25000;
        const wantDetailFin = `${niceDate(earlyDay.key)}: ${playsFin} games · best ${fmt(bestFin)}`;
        await tab2.bringToFront();
        await tab2.evaluate(({ key, score, today }) => {
          const runId = '0123456789abcdef0123456789abcdef';
          const entry = {
            runId, seq: 1, t: Date.now(), today, dealt: key, score, diff: 'standard', matched: false,
            tally: { games: 0, matches: 0, score, skillShots: 0, baths: 0, rows: 0, boils: 0, jackpots: 0, wizards: 0, extraBalls: 0, mbs: [0, 0, 0], modeWins: [0, 0, 0, 0, 0, 0] },
            bestWins: 0, earnedNow: [],
          };
          localStorage.setItem('hsg-pinball:fin:' + runId, JSON.stringify(entry));
        }, { key: earlyDay.key, score: bestFin, today: TODAY });
        await t.page.waitForFunction((want) => (document.querySelector('#r-cal-detail')?.textContent || '').trim() === want, wantDetailFin, { timeout: 6000 });
        await t.page.bringToFront();
        await t.waitFrames(2);
        const fFin = await readRecordsState(t.page);
        t.equal([fFin.tab, fFin.pressedDay, fFin.activeDay, fFin.detailText, fFin.gamesText], ['a', earlyDay.key, earlyDay.key, wantDetailFin, '32'], 'Cross-tab staged finish (fin:<runId>) reconciled in Tab 1 refreshes selected day, games, and focus');

        // Repeat from Scrapbook: switch to Scrapbook, focus reading pane (.cols), scroll to Fact #15
        await t.page.click('#rt-c');
        await t.page.focus('.records-screen .cols');
        await t.page.evaluate(() => {
          const cols = document.querySelector('.records-screen .cols');
          const fact15 = document.querySelectorAll('#r-scrapbook li')[14];
          const top = fact15.getBoundingClientRect().top - cols.getBoundingClientRect().top + cols.scrollTop;
          cols.scrollTop = Math.max(0, Math.round(top));
        });
        await t.waitFrames(2);
        const sb0 = await readRecordsState(t.page);
        t.equal(sb0.tab, 'c', 'Scrapbook active before Tab 2 update');
        t.expect(sb0.topVisibleFactIdx >= 12 && sb0.topVisibleFactIdx <= 16, 'Scrapbook scrolled near Fact #15 before Tab 2 update: idx=' + sb0.topVisibleFactIdx);

        // Tab 2 updates Daily AND discovers a new Scrapbook fact ('tower') + raises stats
        await tab2.bringToFront();
        const plays3 = playsFin + 1, best3 = bestFin + 111000;
        const wantDetail3 = `${niceDate(earlyDay.key)}: ${plays3} games · best ${fmt(best3)}`;
        await tab2.evaluate(({ key, plays, best }) => {
          const d = JSON.parse(localStorage.getItem('hsg-pinball:daily'));
          d.days[key] = { plays, best };
          localStorage.setItem('hsg-pinball:daily', JSON.stringify(d));
          const s = JSON.parse(localStorage.getItem('hsg-pinball:stats'));
          s.games += 1;
          s.facts = [...new Set([...(s.facts || []), 'tower'])];
          localStorage.setItem('hsg-pinball:stats', JSON.stringify(s));
        }, { key: earlyDay.key, plays: plays3, best: best3 });

        await t.page.waitForFunction(() => (document.querySelector('#rp-c h3')?.textContent || '').includes('(3 of 51)'), null, { timeout: 6000 });
        await t.page.bringToFront();
        await t.waitFrames(2);
        const sb1 = await readRecordsState(t.page);
        t.equal([sb1.tab, sb1.selectedTab], ['c', 'rt-c'], 'Tab 2 storage update keeps Scrapbook active (CD-WF6-32)');
        t.expect(sb1.activeClass.includes('cols') || sb1.activeId === 'rp-c', 'Tab 2 storage update keeps focus in Scrapbook reading pane: ' + JSON.stringify([sb1.activeId, sb1.activeClass]));
        t.expect(sb1.topVisibleFactIdx >= 12 && sb1.topVisibleFactIdx <= 16, 'Tab 2 storage update preserves Scrapbook reading position near Fact #15: idx=' + sb1.topVisibleFactIdx);
        t.expect(sb1.scrapbookTitle.includes('3 of 51'), 'Scrapbook header reflects newly discovered fact: ' + sb1.scrapbookTitle);
        t.equal(sb1.detailText, wantDetail3, 'Background Overview detail also updated to latest plays and best');
        await saveShot(t.page, 'check3-scrapbook-updated-320x568');

        // Rotate Scrapbook 320x568 -> 568x320 -> 320x568
        await setEnv(t.page, { width: 568, height: 320, textScale: 1.3, android: true, sat: 0, sab: 0 });
        await t.page.waitForFunction(() => !document.querySelector('.rec-tabs'));
        await t.waitFrames(2);
        const sbLand = await readRecordsState(t.page);
        t.equal(sbLand.scrapbookInCols, true, '568x320 landscape keeps Scrapbook visible after Tab 2 refresh');
        t.expect(sbLand.topVisibleFactIdx >= 12 && sbLand.topVisibleFactIdx <= 16, '568x320 landscape keeps Scrapbook anchored near Fact #15: idx=' + sbLand.topVisibleFactIdx);
        t.equal([sbLand.pressedDay, sbLand.detailText], [earlyDay.key, wantDetail3], '568x320 landscape keeps updated selected day and detail');
        await saveShot(t.page, 'check3-scrapbook-updated-568x320');

        await setEnv(t.page, { width: 320, height: 568, textScale: 1.3, android: true, sat: 28, sab: 22 });
        await t.page.waitForSelector('.rec-tabs');
        await t.waitFrames(2);
        const sbRet = await readRecordsState(t.page);
        t.equal([sbRet.tab, sbRet.selectedTab], ['c', 'rt-c'], '320x568 return keeps Scrapbook active');
        t.expect(sbRet.topVisibleFactIdx >= 12 && sbRet.topVisibleFactIdx <= 16, '320x568 return keeps Scrapbook reading position near Fact #15: idx=' + sbRet.topVisibleFactIdx);
        t.expect((await t.page.textContent('#r-scrapbook')).includes(FACTS.tower.text), 'Scrapbook displays newly synced town fact');

        // Choose Back -> restores opener #b-records on Title
        await t.page.click('#b-back');
        await t.page.waitForSelector('#b-records');
        t.equal((await t.state()).screen, 'title', 'Back returns to Title');
        t.equal(await t.page.evaluate(() => document.activeElement?.id), 'b-records', 'Back restores focus to opener #b-records');
      } finally {
        await tab2.close();
      }
    },
  },
];
