// Pipeline wave 3, batch W3-B03: Input accessibility (W5-S3-12, W5-P-N01, W5-S1-17, W5-S5-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DMD, DMD_COLORS, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b03', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

async function openEntry(t, score = 9999990) {
  await t.game('newGame', { balls: 3, seed: 7 });
  await t.game('pause');
  await t.game('step', 30);
  await t.game('setState', { player: { ball: 3, score }, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
  await t.page.waitForFunction(() => window.__game.getState().screen === 'entry', null, { timeout: 8000 });
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S3-12
  {
    name: 'W5-S3-12 modal Tab/Shift+Tab focus trap wraps inside #screens, #coach goes inert, Help/Settings/Scores resolve visible autofocus, .cols panes are keyboard-focusable regions, trigger/#table focus restores, and Initials Entry patches in place without wantsKeys Space/Enter hijacking',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);

      // 1. Title modal: #stage and #coach are both inert; Tab and Shift+Tab wrap strictly inside #screens (never escaping to BODY)
      const inertOpen = await t.page.evaluate(() => ({
        stage: document.getElementById('stage').inert,
        coach: document.getElementById('coach').inert,
        active: document.activeElement && document.activeElement.id,
      }));
      t.equal(inertOpen, { stage: true, coach: true, active: 'b-play' }, 'Title marks #stage and #coach inert and focuses #b-play');

      const tabIds = [];
      for (let i = 0; i < 16; i++) {
        await t.page.keyboard.press('Tab');
        tabIds.push(await t.page.evaluate(() => {
          const a = document.activeElement;
          return (document.querySelector('#screens').contains(a) ? 'in:' : 'out:') + (a.id || a.dataset.tdiff || a.tagName);
        }));
      }
      t.expect(tabIds.every((x) => x.startsWith('in:')), 'Tab never escapes Title to BODY: ' + tabIds.join(' '));
      t.expect(tabIds.includes('in:b-play') && tabIds.includes('in:b-credits'), 'Tab wraps back around through Title controls: ' + tabIds.join(' '));

      // Shift+Tab from first focusable wraps cleanly to last focusable inside #screens
      await t.page.evaluate(() => {
        const list = [...document.querySelectorAll('#screens button, #screens select, #screens input, #screens [tabindex="0"]')].filter((n) => !n.disabled && n.getClientRects().length);
        list[0].focus();
      });
      await t.page.keyboard.press('Shift+Tab');
      const wrappedBack = await t.page.evaluate(() => {
        const list = [...document.querySelectorAll('#screens button, #screens select, #screens input, #screens [tabindex="0"]')].filter((n) => !n.disabled && n.getClientRects().length);
        return document.activeElement === list[list.length - 1];
      });
      t.equal(wrappedBack, true, 'Shift+Tab from first focusable wraps to last focusable inside #screens');

      // 2. Desktop/mobile Help: visible [autofocus] (#b-back) is focused (NOT display:none #ht-a or BODY); .cols has tabindex=0 & role=region; Back restores #b-help
      await t.page.focus('#b-help');
      await t.page.click('#b-help');
      await t.page.waitForSelector('#h-h');
      const helpInfo = await t.page.evaluate(() => {
        const cols = document.querySelector('#screens .cols');
        return {
          active: document.activeElement && document.activeElement.id,
          colsTab: cols && cols.getAttribute('tabindex'),
          colsRole: cols && cols.getAttribute('role'),
        };
      });
      t.equal(helpInfo, { active: 'b-back', colsTab: '0', colsRole: 'region' }, 'Help focuses visible #b-back and marks .cols tabindex=0 role=region');
      await t.page.click('#b-back');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-help', 'closing Help restores trigger focus to #b-help');

      // 3. Records: .cols has tabindex=0 & role=region, visible #b-back focused, Back restores #b-records
      await t.page.focus('#b-records');
      await t.page.click('#b-records');
      await t.page.waitForSelector('#r-h');
      const recInfo = await t.page.evaluate(() => {
        const cols = document.querySelector('#screens .cols');
        return { active: document.activeElement && document.activeElement.id, colsTab: cols && cols.getAttribute('tabindex'), colsRole: cols && cols.getAttribute('role') };
      });
      t.equal(recInfo, { active: 'b-back', colsTab: '0', colsRole: 'region' }, 'Records focuses visible #b-back and marks .cols tabindex=0 role=region');
      await t.page.click('#b-back');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-records', 'closing Records restores trigger focus to #b-records');

      // 4. Settings: focuses #s-h at top (NOT jumping past 17 controls to #s-full/#s-tips), Tab lands on #s-sound, Shift+Tab wraps to #b-back, Done restores #b-settings
      await t.page.focus('#b-settings');
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-h');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 's-h', 'Settings opens focused at top heading #s-h (not #s-full/#s-tips)');
      await t.page.keyboard.press('Tab');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 's-sound', 'Tab from Settings heading moves directly to first control #s-sound');
      await t.page.keyboard.press('Shift+Tab');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-back', 'Shift+Tab from #s-sound wraps to #b-back');
      await t.page.click('#b-back');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-settings', 'closing Settings restores trigger focus to #b-settings');

      // 5. High scores: focuses visible [autofocus] #b-back (not segmented tab button), Back restores #b-scores
      await t.page.focus('#b-scores');
      await t.page.click('#b-scores');
      await t.page.waitForSelector('#hs-h');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-back', 'High scores focuses visible [autofocus] #b-back');
      await t.page.click('#b-back');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-scores', 'closing High scores restores trigger focus to #b-scores');

      // 6. Pause -> Settings -> Back restores #b-settings on Pause; Resume clears #coach.inert and focuses #table
      await t.page.click('#b-play');
      await t.waitFrames(4);
      t.equal(await t.page.evaluate(() => ({ stage: document.getElementById('stage').inert, coach: document.getElementById('coach').inert })), { stage: false, coach: false }, 'starting game clears inert on #stage and #coach');
      await t.game('scene', 'pause');
      await t.page.waitForSelector('#b-resume');
      t.equal(await t.page.evaluate(() => document.getElementById('coach').inert), true, 'Pause marks #coach inert');
      await t.page.focus('#b-settings');
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-h');
      await t.page.click('#b-back');
      await t.page.waitForSelector('#b-resume');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-settings', 'returning from Pause Settings restores focus to #b-settings');
      await t.page.click('#b-resume');
      await t.waitFrames(2);
      t.equal(await t.page.evaluate(() => ({ active: document.activeElement && document.activeElement.id, coachInert: document.getElementById('coach').inert })), { active: 'table', coachInert: false }, 'app.resume() focuses #table and clears #coach.inert');

      // 7. Initials Entry: in-place DOM patching (CD-WF5-06) + wantsKeys bypass when focused on a button inside #screens
      await openEntry(t);
      await t.page.evaluate(() => {
        window.__entrySec = document.querySelector('#screens .screen');
        window.__entrySpans = [...document.querySelectorAll('.initials .ini span')];
      });
      await t.page.click('[data-up="1"]');
      let entryCheck = await t.page.evaluate(() => ({
        sameSec: document.querySelector('#screens .screen') === window.__entrySec,
        sameSpans: [...document.querySelectorAll('.initials .ini span')].every((s, i) => s === window.__entrySpans[i]),
        letters: [...document.querySelectorAll('.initials .ini span')].map((s) => s.textContent).join(''),
        activeAttr: document.activeElement && document.activeElement.getAttribute('data-up'),
        onIdx: [...document.querySelectorAll('.initials .ini')].findIndex((d) => d.classList.contains('on')),
      }));
      t.equal(entryCheck, { sameSec: true, sameSpans: true, letters: 'ABA', activeAttr: '1', onIdx: 1 }, 'clicking Letter 2 ▲ patches in place and keeps focus on Letter 2 ▲');

      // Pressing Space and Enter while focused on Letter 2 ▲ activates that button (increments letter, does NOT submit dialog)
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('Enter');
      entryCheck = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        letters: [...document.querySelectorAll('.initials .ini span')].map((s) => s.textContent).join(''),
        activeAttr: document.activeElement && document.activeElement.getAttribute('data-up'),
      }));
      t.equal(entryCheck, { screen: 'entry', letters: 'ADA', activeAttr: '1' }, 'Space and Enter on focused ▲ increment Letter 2 without submitting via wantsKeys');
      await shot(t, 'w5-s3-12-entry-focus');

      // Pressing Enter on #b-ok submits cleanly
      await t.page.focus('#b-ok');
      await t.page.keyboard.press('Enter');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'scores', null, { timeout: 6000 });
      t.equal((await t.state()).scores[0].initials, 'ADA', 'submitting OK saves ADA');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-P-N01
  {
    name: 'W5-P-N01 Initials Entry maps ArrowUp/ArrowDown and D-pad Up/Down to letter cycling (never plunger submission), ArrowLeft/ArrowRight and D-pad Left/Right to slot navigation, Shift/LB/RB to cabinet cycling, Backspace/Gamepad B to step back, and explicit Enter/Space/A (not on ▲/▼) to submit',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await clearSave(t);
      const readEntry = () => t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        letters: [...document.querySelectorAll('.initials .ini span')].map((s) => s.textContent).join(''),
        pos: [...document.querySelectorAll('.initials .ini')].findIndex((d) => d.classList.contains('on')),
        hint: (document.getElementById('e-hint') || {}).textContent || '',
      }));
      const padPress = async (i) => {
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = true; }, i);
        await t.waitFrames(3);
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = false; }, i);
        await t.waitFrames(3);
      };

      // 1. Keyboard directional & cabinet-style cycling decoupled from raw plunge
      await openEntry(t, 9999990);
      let e = await readEntry();
      if (t.viewport === 'mobile') t.equal(e.hint, 'Tap ▲ and ▼ to pick each letter · tap OK to save', 'touch hint matches WF-5 contract');
      else t.expect(/↑ ↓ and ← →/.test(e.hint) && /Enter confirms/.test(e.hint), 'keyboard hint documents arrows and Enter: ' + e.hint);

      // ArrowDown cycles backward (A -> _ -> Z), NEVER advances cursor or submits!
      await t.page.keyboard.press('ArrowDown');
      await t.page.keyboard.press('ArrowDown');
      t.equal(await readEntry(), { screen: 'entry', letters: 'ZAA', pos: 0, hint: e.hint }, 'ArrowDown cycles letter backward without advancing or submitting');
      await t.page.keyboard.press('ArrowUp');
      await t.page.keyboard.press('ArrowUp');
      await t.page.keyboard.press('ArrowUp');
      t.equal(await readEntry(), { screen: 'entry', letters: 'BAA', pos: 0, hint: e.hint }, 'ArrowUp cycles letter forward (Z -> _ -> A -> B)');

      // ArrowRight / ArrowLeft move slots 0..2; ShiftRight / ShiftLeft cycle letters
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ShiftRight');
      await t.page.keyboard.press('ShiftRight');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');   // clamped at slot 2
      await t.page.keyboard.press('ShiftLeft');
      await t.page.keyboard.press('ShiftLeft');
      t.equal(await readEntry(), { screen: 'entry', letters: 'BCZ', pos: 2, hint: e.hint }, 'ArrowRight moves slots and Shift cycles letters');
      await t.page.keyboard.press('ArrowLeft');
      t.equal((await readEntry()).pos, 1, 'ArrowLeft steps slot back from 2 to 1');
      await t.page.keyboard.press('Backspace');
      t.equal(await readEntry(), { screen: 'entry', letters: 'ACZ', pos: 0, hint: e.hint }, 'Backspace steps backward one slot');

      // Focus on ▼ button -> Enter cycles letter instead of submitting
      await t.page.focus('[data-down="0"]');
      await t.page.keyboard.press('Enter');
      t.equal((await readEntry()).screen, 'entry', 'Enter on focused ▼ does not submit');
      t.equal((await readEntry()).letters, '_CZ', 'Enter on focused ▼ decrements letter 1');

      // 2. Gamepad: D-pad Up/Down cycle letters (never plunge-submit), Left/Right move slots, LB/RB cycle, B steps back, A clicks focused ▲/▼ or submits
      await t.page.focus('#b-ok');
      await padPress(12);   // D-pad Up: _ -> A
      await padPress(12);   // D-pad Up: A -> B
      t.equal((await readEntry()).letters, 'BCZ', 'D-pad Up cycles letter forward');
      await padPress(13);   // D-pad Down: B -> A (NOT plunge submit!)
      t.equal((await readEntry()).screen, 'entry', 'D-pad Down stays on entry screen (never submits)');
      t.equal((await readEntry()).letters, 'ACZ', 'D-pad Down cycles letter backward');
      await padPress(15);   // D-pad Right -> slot 1
      t.equal((await readEntry()).pos, 1, 'D-pad Right moves to slot 1');
      await padPress(5);    // RB -> C -> D
      t.equal((await readEntry()).letters, 'ADZ', 'Gamepad RB cycles letter forward');
      await padPress(15);   // D-pad Right -> slot 2
      await padPress(4);    // LB -> Z -> Y
      t.equal((await readEntry()).letters, 'ADY', 'Gamepad LB cycles letter backward');
      await padPress(1);    // Gamepad B -> back to slot 1
      t.equal((await readEntry()).pos, 1, 'Gamepad B steps backward one slot');
      await padPress(14);   // D-pad Left -> slot 0
      t.equal((await readEntry()).pos, 0, 'D-pad Left moves to slot 0');

      // Gamepad A while focused on ▲ cycles letter without submitting
      await t.page.focus('[data-up="0"]');
      await padPress(0);    // A -> clicks focused ▲ (A -> B)
      t.equal((await readEntry()).screen, 'entry', 'Gamepad A on focused ▲ does not submit');
      t.equal((await readEntry()).letters, 'BDY', 'Gamepad A on focused ▲ increments slot 0');
      await shot(t, 'w5-p-n01-entry-pad');

      // Gamepad A while focused on OK submits cleanly
      await t.page.focus('#b-ok');
      await padPress(0);
      await t.page.waitForFunction(() => window.__game.getState().screen === 'scores', null, { timeout: 6000 });
      t.equal((await t.state()).scores[0].initials, 'BDY', 'Gamepad A on OK saves BDY');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S1-17
  {
    name: 'W5-S1-17 M shortcut mutes on Title and all non-entry dialogs (except Settings select/key-capture and Initials typing) and Title/Pause expose a 1-tap >=44px Mute button synced with #b-mute',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      // 1. Title 1-tap #b-modal-mute button: visible, >= 44x44, synced with #b-mute and audio.muted
      const btn = t.page.locator('#b-modal-mute');
      t.equal(await btn.isVisible(), true, 'Title shows 1-tap #b-modal-mute button');
      const box = await btn.boundingBox();
      t.expect(box.width >= 44 && box.height >= 44, 'Title mute button is >= 44x44 px: ' + Math.round(box.width) + 'x' + Math.round(box.height));
      t.equal(await btn.getAttribute('aria-pressed'), 'false', 'starts unmuted');
      const titleContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(titleContrast.fails.length, 0, 'Title with #b-modal-mute passes WCAG contrast: ' + JSON.stringify(titleContrast.fails.slice(0, 3)));
      await t.checkLayout();
      await shot(t, 'w5-s1-17-title-mute');

      await btn.click();
      let s = await t.state();
      t.equal([s.audio.muted, await btn.getAttribute('aria-pressed'), await t.page.locator('#b-mute').getAttribute('aria-pressed')], [true, 'true', 'true'], '1 tap on Title mutes and syncs #b-mute');
      await btn.click();
      s = await t.state();
      t.equal([s.audio.muted, await btn.getAttribute('aria-pressed'), await t.page.locator('#b-mute').getAttribute('aria-pressed')], [false, 'false', 'false'], '2nd tap unmutes');

      // 2. Keyboard M shortcut works across Title, Help, High Scores, Records, Credits, Settings (on heading), Pause, and Game Over
      const checkM = async (label) => {
        const before = (await t.state()).audio.muted;
        await t.page.keyboard.press('KeyM');
        const mid = (await t.state()).audio.muted;
        t.equal(mid, !before, label + ': M toggles mute on');
        await t.page.keyboard.press('KeyM');
        t.equal((await t.state()).audio.muted, before, label + ': M toggles mute back');
      };
      await checkM('Title');
      for (const sc of ['help', 'scores', 'records', 'credits', 'settings', 'pause', 'over']) {
        await t.game('scene', sc);
        await t.waitFrames(2);
        await checkM(sc);
      }

      // 3. Pause also exposes 1-tap #b-modal-mute (>= 44x44, synced with #b-mute)
      await t.game('newGame', { seed: 5 });
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      const pBox = await t.page.locator('#b-modal-mute').boundingBox();
      t.expect(pBox && pBox.width >= 44 && pBox.height >= 44, 'Pause mute button is >= 44x44 px');
      await t.page.click('#b-modal-mute');
      t.equal((await t.state()).audio.muted, true, 'Pause mute button mutes in 1 tap');
      await shot(t, 'w5-s1-17-pause-muted');
      await t.checkLayout();
      await t.page.click('#b-modal-mute');
      t.equal((await t.state()).audio.muted, false, 'Pause mute button unmutes');

      // 4. Settings: M on <select id="s-sound"> does NOT mute (S5-09), and M during active key-capture does NOT mute
      await t.game('scene', 'settings');
      await t.page.focus('#s-sound');
      await t.page.keyboard.press('KeyM');
      t.equal((await t.state()).audio.muted, false, 'M on Settings <select> does not mute');
      if (t.viewport === 'desktop') {
        await t.page.click('.keybtn[data-act="flipL"]');
        await t.page.keyboard.press('KeyM');
        t.equal((await t.state()).audio.muted, false, 'M during Settings key-capture does not mute');
        await t.page.keyboard.press('Escape');
      }

      // 5. Initials Entry: M types 'M' and never mutes
      await openEntry(t, 9999990);
      await t.page.keyboard.press('KeyM');
      t.equal((await t.state()).audio.muted, false, 'M on Initials Entry does not mute');
      t.equal(await t.page.evaluate(() => [...document.querySelectorAll('.initials .ini span')].map((n) => n.textContent).join('')), 'MAA', 'M types M into Initials Entry');
      await t.page.click('#b-ok');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S5-03
  {
    name: 'W5-S5-03 DMD level-2 amber exceeds WCAG AA (>= 5.8:1 on #0c0704) and Derby rival tags / MYSTERY render at level >= 2',
    node: true,
    async run(t) {
      const hexToLum = (hex) => {
        const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
      };
      const ratio = (a, b) => { const l1 = hexToLum(a), l2 = hexToLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
      const cr = ratio(DMD_COLORS[2], '#0c0704');
      t.expect(cr >= 5.8, `DMD level-2 amber (${DMD_COLORS[2]}) contrast on #0c0704 is ${cr.toFixed(2)}:1 (must be >= 5.8:1)`);

      // Derby rival names (rows 1..3, x 0..16) must render at level 2 (never level 1)
      const d = new DMD();
      d.push({ text: 'DERBY DAY', sub: '', ms: 2000, prio: 2, anim: { kind: 'derby', horses: [20, 35, 50, 65] } });
      d.frame(0, () => {}, true);
      for (let i = 1; i < 4; i++) {
        const y0 = 1 + i * 8, lvls = new Set();
        for (let y = y0; y < y0 + 7; y++) for (let x = 0; x < 17; x++) if (d.buf[y * DW + x] > 0) lvls.add(d.buf[y * DW + x]);
        t.equal([...lvls], [2], `Derby rival ${i} label renders at level 2 (not dim level 1)`);
      }

      // Mystery reels 'MYSTERY' subtitle (y 23..29, x 60..102) must render at level 2 (never level 1)
      const m = new DMD();
      m.push({ text: 'THE VAPORS', sub: 'BONUS X UP', ms: 2000, prio: 2, anim: { kind: 'reels', reels: ['STAR', 'STAR', 'STAR'] } });
      m.frame(0, () => {}, true);
      const mysLvls = new Set();
      for (let y = 23; y < 30; y++) for (let x = 60; x < 102; x++) if (m.buf[y * DW + x] > 0) mysLvls.add(m.buf[y * DW + x]);
      t.equal([...mysLvls], [2], 'MYSTERY label renders at level 2 (not dim level 1)');
    },
  },
  {
    name: 'W5-S5-03 #modegrid displays distinct non-color-only state markers across desktop and enlarged portrait pips, litRim uses steady NormalBlending without 3 Hz strobing, and high-contrast / forced-colors media rules are present',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', litRim: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 0, 0, 0, 0], nextMode: 2 }, ball: { inLane: false, saveUntil: 0 } });
      await t.game('step', 1);

      // 1. Non-color-only state markers on #modegrid (won, played, next) + dynamic accessible status + enlarged portrait pips
      let grid = await t.page.evaluate(() => [...document.querySelectorAll('#modegrid li')].map((li) => {
        const b = li.getBoundingClientRect(), before = getComputedStyle(li, '::before').content;
        return { cls: li.className, w: Math.round(b.width), h: Math.round(b.height), before, label: li.getAttribute('aria-label'), cur: li.getAttribute('aria-current'), over: li.scrollWidth > li.clientWidth + 1 };
      }));
      t.equal(grid.map((g) => g.cls), ['won', 'played', 'next', '', '', ''], 'won, played, next, unplayed classes set');
      t.equal(grid.map((g) => g.label), ['Soak: won', 'Derby: played', 'Raid: next', 'Tower: unplayed', 'Tubs: unplayed', 'Coaster: unplayed'], 'accessible per-item labels synced');
      t.expect(/✓/.test(grid[0].before), 'won carries check glyph: ' + grid[0].before);
      t.expect(/○/.test(grid[1].before), 'played carries hollow dot glyph: ' + grid[1].before);
      t.expect(/▸/.test(grid[2].before), 'next carries solid triangle glyph: ' + grid[2].before);
      t.expect(grid.every((g) => !g.over), 'no mode chip overflows its box: ' + JSON.stringify(grid));
      if (t.viewport === 'mobile') {
        t.expect(grid.every((g) => g.w >= 17 && g.h >= 17), 'portrait mode pips enlarged to >= 17px: ' + JSON.stringify(grid.map((g) => [g.w, g.h])));
      }
      await shot(t, 'w5-s5-03-modegrid-open');

      // Active mode state marker + aria-current="true" (step past the 0.7 s mode-start light show so arrowRamp blinks at 3 Hz)
      await t.game('act', 'mode', 3);   // Tower Climb active (blinking arrowRamp in full motion!)
      await t.game('step', 100);
      grid = await t.page.evaluate(() => [...document.querySelectorAll('#modegrid li')].map((li) => ({
        cls: li.className, before: getComputedStyle(li, '::before').content, label: li.getAttribute('aria-label'), cur: li.getAttribute('aria-current'),
      })));
      t.equal([grid[3].cls, grid[3].label, grid[3].cur], ['on', 'Tower: active', 'true'], 'active mode marked on with aria-current="true"');
      t.expect(/◉|●/.test(grid[3].before), 'active mode carries non-color-only badge glyph: ' + grid[3].before);
      await shot(t, 'w5-s5-03-modegrid-active');
      await t.checkLayout();

      // 2. litRim in 3D uses NormalBlending and stays steady (zero 3 Hz strobe) while blinking target arrowRamp cycles
      t.equal((await t.state()).view, '3d', '3D view active');
      t.equal(await t.game('rimInfo'), { blending: 'normal' }, '3D litRim uses NormalBlending (not AdditiveBlending)');
      const rimSamples = [], lampSamples = [];
      for (const ms of [0, 80, 160, 240, 320, 400]) {
        await t.game('act', 'clock', ms);
        await t.game('step', 0);
        rimSamples.push(await t.game('rimLevel', 'arrowRamp'));
        lampSamples.push(await t.game('act', 'lampLevel', 'arrowRamp'));
      }
      await t.game('act', 'clock', null);
      t.expect(rimSamples.every((v) => v > 0.9), 'litRim stays steady on blinking active arrowRamp across all timestamps: ' + JSON.stringify(rimSamples));
      t.expect(Math.max(...lampSamples) > Math.min(...lampSamples) * 1.5, 'while the underlying arrowRamp lamp still blinks in full motion: ' + JSON.stringify(lampSamples.map((v) => +v.toFixed(2))));
      t.equal(await t.game('rimLevel', 'bonus5x'), 0, 'unlit bonus5x has zero rim');

      // 3. CSS includes @media (prefers-contrast: more) and @media (forced-colors: active) rules strengthening borders & focus outlines
      const mediaFound = await t.page.evaluate(() => {
        const texts = [];
        for (const sheet of document.styleSheets) {
          try { for (const r of sheet.cssRules) if (r.conditionText) texts.push(r.conditionText); } catch { /* ignore */ }
        }
        return {
          moreContrast: texts.some((c) => /prefers-contrast:\s*more/.test(c)),
          forcedColors: texts.some((c) => /forced-colors:\s*active/.test(c)),
        };
      });
      t.equal(mediaFound, { moreContrast: true, forcedColors: true }, 'stylesheet defines both prefers-contrast:more and forced-colors:active media rules');
      await t.game('applySettings', { litRim: false });
    },
  },
];
