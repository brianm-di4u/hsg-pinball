// Pipeline wave 3, batch W3-B03: Input accessibility (W5-S3-12, W5-P-N01, W5-S1-17, W5-S5-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
];
