// Pipeline wave 4, batch W4-B05: WF-2 agency_funnels (W2-S4-04 — Game Over next-run rotating mode hook, closest soft-funnel near-miss, and unplayed Daily Table bridge).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dailySeed } from '../src/js/progress.js';
import { MODES } from '../src/js/sim/rules.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modeTitle = (m) => m.name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

const shot = async (t, name) => {
  await t.waitForAnimations();
  const d = path.resolve(GAME, 'screenshots', 'w4-b05', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};

async function drainLastBall(t, { score = 42000, features = {}, player = {} } = {}) {
  await t.game('pause');
  await t.game('step', 20);
  await t.game('setState', { player: { ball: 3, score, ...player }, features, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
}

export const tests = [
  {
    name: 'W2-S4-04 Game Over teases the next rotating starting mode (CD-WF0-07), names the closest soft-funnel near-miss, and offers Play today\'s Daily table only while today is unplayed',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const DAY = '2026-11-14';
      await clearSave(t, DAY);
      await t.game('applySettings', { tipsSeen: true });
      await t.page.evaluate(() => { window.__game.ladder = true; });

      // 1. Game 1 starts on Bathhouse Soak (index 0); finishes 3/4 modes won (0.75) vs 4/8 bathhouses (0.50)
      await t.page.click('#b-play');
      await t.waitFrames(4);
      t.equal((await t.state()).features.nextMode, 0, 'Game 1 opens at Bathhouse Soak (index 0)');
      await drainLastBall(t, {
        score: 48000,
        features: { modesWon: [1, 1, 1, 0, 0, 0], modeWins: [1, 1, 1, 0, 0, 0], row: [1, 1, 1, 1, 0, 0, 0, 0] },
      });
      await t.page.waitForSelector('#b-again');

      t.equal(await t.page.locator('#o-next').isVisible(), true, '#o-next next-run line is visible on Game Over');
      const next1 = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.expect(next1.includes('Next run opens with Derby Day'), 'Game Over teases rotating next mode Derby Day: ' + next1);
      t.expect(next1.includes('3/4 modes (1 shy of Valley of the Vapors)'), 'Game Over picks closer 3/4 Wizard funnel over 4/8 Row: ' + next1);
      t.equal(await t.page.locator('#b-daily').isVisible(), true, 'unplayed Daily Table button is visible on Game Over');
      const dailyTxt = await t.page.locator('#b-daily').count() ? (await t.page.textContent('#b-daily')).trim() : '';
      t.equal(dailyTxt, "Play today's Daily table", 'Daily bridge uses exact button label');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-again', 'Play again remains the primary focused CTA');
      const btnHeights = await t.page.evaluate(() => [...document.querySelectorAll('#screens button')].map((b) => Math.round(b.getBoundingClientRect().height)));
      t.expect(btnHeights.every((h) => h >= 44), 'all Game Over buttons are >= 44 px tall: ' + JSON.stringify(btnHeights));
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Game Over with #o-next and #b-daily passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await t.checkLayout();
      await shot(t, 'w2-s4-04-over-unplayed-daily');

      // 2. Clicking Play again actually starts Derby Day (index 1); finish 6/8 bathhouses (0.75) vs 1/4 modes (0.25) -> teases Raid! 1967 + Grand Soak
      await t.page.click('#b-again');
      await t.waitFrames(4);
      t.equal((await t.state()).features.nextMode, 1, 'Play again opens with the teased Derby Day (index 1)');
      await drainLastBall(t, {
        score: 52000,
        features: { modesWon: [1, 0, 0, 0, 0, 0], modeWins: [1, 0, 0, 0, 0, 0], row: [1, 1, 1, 1, 1, 1, 0, 0] },
      });
      await t.page.waitForSelector('#b-again');
      const next2 = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.expect(next2.includes('Next run opens with Raid! 1967'), 'Game Over rotates next mode to Raid! 1967: ' + next2);
      t.expect(next2.includes('6/8 bathhouses (2 shy of Grand Soak)'), 'Game Over picks closer 6/8 bathhouses funnel: ' + next2);
      t.equal(await t.page.locator('#b-daily').isVisible(), true, 'Daily bridge still shows while today is unplayed');

      // 3. Clicking Play today's Daily table from Game Over launches today's seeded Daily run
      if (!(await t.page.locator('#b-daily').count())) return;
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      let s = await t.state();
      const dailyIdx = dailySeed(DAY) % MODES.length;
      t.equal([s.demo, s.screen, s.difficulty, s.player.ballsPerGame, s.seed, s.features.nextMode], [false, null, 'standard', 3, dailySeed(DAY), dailyIdx], 'clicking #b-daily launches today\'s Daily table with date-seeded starting mode');

      // 4. Finish today's Daily run -> #b-daily disappears, #b-again says Play daily again, #o-next names today's Daily starting mode + Arlington lock near-miss
      await drainLastBall(t, {
        score: 39000,
        features: { locks: 2, row: [1, 0, 0, 0, 0, 0, 0, 0] },
      });
      await t.page.waitForSelector('#b-again');
      const nextDaily = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.expect(nextDaily.includes("Today's daily opens with " + modeTitle(MODES[dailyIdx])), 'Daily Game Over teases today\'s Daily starting mode: ' + nextDaily);
      t.expect(nextDaily.includes('2/3 locks (1 shy of Arlington Multiball)'), 'Daily Game Over surfaces 2/3 Arlington lock near-miss: ' + nextDaily);
      t.equal(await t.page.locator('#b-daily').count(), 0, 'Daily Game Over hides duplicate Play today\'s Daily table button');
      t.equal((await t.page.textContent('#b-again')).trim(), 'Play daily again', 'Daily Game Over keeps Play daily again CTA');
      await t.checkLayout();
      await shot(t, 'w2-s4-04-over-daily-played');

      // 5. After today's Daily has been played, a normal Game Over hides #b-daily too
      await t.page.click('#b-title');
      await t.page.waitForSelector('#b-play');
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 21000, features: {} });
      await t.page.waitForSelector('#b-again');
      const nextPlain = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.equal(await t.page.locator('#b-daily').count(), 0, 'normal Game Over hides #b-daily once today\'s Daily has been played');
      t.expect(nextPlain === 'Next run opens with Tower Climb', 'zero funnel progress omits fake near-miss and cleanly names upcoming mode: ' + nextPlain);

      // 6. Verify remaining soft-funnel branches (wizardLit, grandSoakLit, Fifth Season spins) via scene('over')
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { features: { wizardLit: true } });
      await t.game('scene', 'over');
      t.expect((await t.page.textContent('#o-next')).includes('Valley of the Vapors was lit at the Vapors'), 'surfaces lit Wizard near-miss');

      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { features: { grandSoakLit: true } });
      await t.game('scene', 'over');
      t.expect((await t.page.textContent('#o-next')).includes('Grand Soak was lit at the Vapors'), 'surfaces lit Grand Soak near-miss');

      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { features: { fifth: 210 } });
      await t.game('scene', 'over');
      t.expect((await t.page.textContent('#o-next')).includes('210/300 spins toward Fifth Season'), 'surfaces Fifth Season near-miss');

      await t.page.evaluate(() => { window.__game.ladder = false; });
    },
  },
  {
    // W6-P-N01 (wave 6): a score that makes the Top 10 ends on Initials Entry -> High Scores; that card keeps the same forward hook
    name: 'W6-P-N01 a qualifying score keeps the forward-looking Game Over: the High Scores card after the initials names the next run\'s mode and the closest near-miss, offers Play today\'s Daily table while today is unplayed, shows the match foot, and Play again stays the focused primary',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const DAY = '2026-11-14';
      await clearSave(t, DAY);
      await t.game('applySettings', { tipsSeen: true });
      await t.page.evaluate(() => { window.__game.ladder = true; });

      // 1. A fresh profile's #10 is 250,000: 900,000 qualifies. Game 1 opens at Bathhouse Soak, so the next run opens with Derby Day
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, {
        score: 900000,
        features: { modesWon: [1, 1, 1, 0, 0, 0], modeWins: [1, 1, 1, 0, 0, 0], row: [1, 1, 1, 1, 0, 0, 0, 0] },
      });
      await t.page.waitForSelector('#b-ok');
      t.equal((await t.state()).screen, 'entry', 'a 900,000 game opens Initials Entry');
      await t.page.click('#b-ok');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'scores');
      t.equal(await t.page.locator('.scores tr.hl').count(), 1, 'the new row is highlighted on the High Scores card');
      t.equal(await t.page.locator('#o-next').count(), 1, '#o-next is on the High Scores card');
      const next1 = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.expect(next1.includes('Next run opens with Derby Day'), 'the High Scores card teases the rotating next mode Derby Day: ' + next1);
      t.expect(next1.includes('3/4 modes (1 shy of Valley of the Vapors)'), 'and the closest near-miss (3/4 modes over 4/8 bathhouses): ' + next1);
      t.equal(await t.page.locator('#b-daily').count() ? await t.page.locator('#b-daily').isVisible() : false, true, 'today\'s Daily is unplayed: the Daily button is on the High Scores card');
      t.equal(await t.page.locator('#b-daily').count() ? (await t.page.textContent('#b-daily')).trim() : '', "Play today's Daily table", 'with the game-over card\'s exact label');
      t.equal(await t.page.locator('#o-match').count(), 1, 'the match foot is under the table');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-again', 'Play again is still the focused primary');
      t.expect(await t.page.locator('#b-again').evaluate((n) => n.classList.contains('primary')), 'and is styled as the primary');
      const btnHeights = await t.page.evaluate(() => [...document.querySelectorAll('#screens .menu button')].map((b) => Math.round(b.getBoundingClientRect().height)));
      t.expect(btnHeights.every((h) => h >= 44), 'the card\'s buttons are >= 44 px tall: ' + JSON.stringify(btnHeights));
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'the High Scores card with the hook passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await t.checkLayout();
      await shot(t, 'w6-p-n01-scores-hook');

      // 2. Its Daily button deals today's Daily table
      if (!(await t.page.locator('#b-daily').count())) return;
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      const s = await t.state();
      t.equal([s.screen, s.seed, s.player.ballsPerGame], [null, dailySeed(DAY), 3], 'the Daily button on the High Scores card starts today\'s Daily table');

      // 3. A qualifying Daily game: no Daily button, Play daily again, the hook names today's Daily mode
      await drainLastBall(t, { score: 950000, features: { locks: 2 } });
      await t.page.waitForSelector('#b-ok');
      await t.page.click('#b-ok');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'scores');
      const nextDaily = await t.page.locator('#o-next').count() ? (await t.page.textContent('#o-next')).trim() : '';
      t.expect(nextDaily.includes("Today's daily opens with " + modeTitle(MODES[dailySeed(DAY) % MODES.length])), 'a Daily High Scores card names today\'s Daily mode: ' + nextDaily);
      t.expect(nextDaily.includes('2/3 locks (1 shy of Arlington Multiball)'), 'and its near-miss: ' + nextDaily);
      t.equal(await t.page.locator('#b-daily').count(), 0, 'no Daily button after the Daily');
      t.equal((await t.page.textContent('#b-again')).trim(), 'Play daily again', 'Play daily again');
      await t.checkLayout();
      await shot(t, 'w6-p-n01-scores-hook-daily');
      await t.page.evaluate(() => { window.__game.ladder = false; });
    },
  },
];
