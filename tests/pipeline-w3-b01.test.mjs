// Pipeline wave 3, batch W3-B01: UX architecture (W5-S1-01, W5-P-N02, W5-S1-02, W5-S4-07, and Ruling 45).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dailySeed } from '../src/js/progress.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b01', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};

async function drainLastBall(t, { score = 50000, features = {}, player = {}, overDelay = null } = {}) {
  if (overDelay != null) await t.page.evaluate((d) => { window.__game.overDelay = d; }, overDelay);
  await t.game('pause');
  await t.game('step', 20);
  await t.game('setState', { player: { ball: 3, score, ...player }, features, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S1-01
  {
    name: 'W5-S1-01 Daily Table Play again restarts Daily Table, High Score entry and post-entry High scores show didLine and primary Play again alongside Title, and flipper/Enter skips overDelay after 0.65 s',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');

      // 1. Daily Table non-qualifying Game Over: #b-again says "Play daily again" and stays in Daily mode
      await t.game('applySettings', { balls: 5, difficulty: 'expert', tipsSeen: true });
      await t.game('startDaily');
      await drainLastBall(t, { score: 42000, features: { rowsDone: 1, towerLevel: 2 } });
      await t.page.waitForSelector('#b-again');
      t.equal((await t.page.textContent('#b-again')).trim(), 'Play daily again', 'Daily Game Over labels #b-again Play daily again');
      t.expect(/1 Bathhouse Row · tower level 2/.test(await t.page.textContent('#o-did')), 'Game Over shows didLine');
      await shot(t, 'w5-s1-01-daily-over');
      await t.checkLayout();
      await t.page.click('#b-again');
      await t.waitFrames(4);
      let s = await t.state();
      t.equal([s.demo, s.screen, s.difficulty, s.player.ballsPerGame, s.seed], [false, null, 'standard', 3, dailySeed('2026-11-14')], 'Play daily again launches a fresh Daily Table run (not 5-ball Expert)');

      // 2. Daily Table qualifying High Score -> Initials shows didLine -> High scores('over') shows didLine + primary Play daily again + Title
      await drainLastBall(t, { score: 9100000, player: { skillShots: 2 }, features: { modeWins: [1, 0, 0, 0, 0, 0], rowsDone: 1 } });
      await t.page.waitForSelector('#b-ok');
      t.equal((await t.state()).screen, 'entry', 'qualifying Daily score opens Initials entry');
      const entryDid = (await t.page.textContent('#o-did')).trim();
      t.expect(/1 mode won · 1 Bathhouse Row · 2 skill shots/.test(entryDid), 'Initials entry carries didLine: ' + entryDid);
      await shot(t, 'w5-s1-01-entry-did');
      await t.checkLayout();
      await t.page.click('#b-ok');
      await t.page.waitForSelector('#b-again');
      s = await t.state();
      t.equal(s.screen, 'scores', 'post-entry opens High scores');
      const scoresDid = (await t.page.textContent('#o-did')).trim();
      t.equal(scoresDid, entryDid, 'post-entry High scores preserves didLine');
      t.equal((await t.page.textContent('#b-again')).trim(), 'Play daily again', 'post-entry High scores offers Play daily again');
      t.equal((await t.page.textContent('#b-back')).trim(), 'Title', 'alongside Title button');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-again', 'Play again is the primary focused CTA on scores(over)');
      t.equal(await t.page.locator('[data-balls="3"]').getAttribute('aria-pressed'), 'true', 'aligned with 3-ball tab');
      t.equal(await t.page.locator('[data-diff="standard"]').getAttribute('aria-pressed'), 'true', 'aligned with Standard tab');
      await shot(t, 'w5-s1-01-scores-over');
      await t.checkLayout();
      await t.page.click('#b-again');
      await t.waitFrames(4);
      s = await t.state();
      t.equal([s.demo, s.screen, s.seed], [false, null, dailySeed('2026-11-14')], 'Play daily again from post-entry High scores immediately replays Daily Table');

      // 3. Normal (non-Daily) qualifying game: post-entry High scores labels button "Play again" and replays normal game
      await t.game('newGame', { balls: 3, seed: 9, difficulty: 'expert' });
      await drainLastBall(t, { score: 8800000, features: { towerLevel: 1 } });
      await t.page.waitForSelector('#b-ok');
      await t.page.click('#b-ok');
      await t.page.waitForSelector('#b-again');
      t.equal((await t.page.textContent('#b-again')).trim(), 'Play again', 'non-Daily post-entry button says Play again');
      t.equal(await t.page.locator('[data-diff="expert"]').getAttribute('aria-pressed'), 'true', 'opened on Expert tab');
      await t.page.click('#b-again');
      await t.waitFrames(4);
      s = await t.state();
      t.equal([s.demo, s.screen, s.difficulty], [false, null, 'expert'], 'Play again replays normal Expert game');

      // 4. Skippable overDelay: ignored before 0.65 s, skipped immediately by flipper or Enter after 0.65 s, stale DMD callouts cleared
      await t.game('newGame', { balls: 3, seed: 11, difficulty: 'standard' });
      await t.game('act', 'clock', 100000);
      await t.game('pause');
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('step', 2);
      await drainLastBall(t, { score: 12000, overDelay: 600000 });
      s = await t.state();
      t.equal([s.scene, await t.game('overPending'), s.screen], ['over', true, null], 'game over is waiting on overDelay');
      t.expect(s.dmd.text === 'GAME OVER' && !s.dmd.queue.some((q) => /FORDYCE/.test(q)), 'stale non-Game-Over DMD callouts cleared immediately: ' + JSON.stringify(s.dmd));
      // Before 0.65 s (at +400 ms): flipper and Enter do not skip
      await t.game('act', 'clock', 100400);
      await t.page.keyboard.press('KeyZ');
      await t.page.keyboard.press('Enter');
      await t.waitFrames(2);
      t.equal([await t.game('overPending'), (await t.state()).screen], [true, null], 'input before 0.65 s does not skip overDelay');
      // After 0.65 s (at +700 ms): flipper skips straight to Game Over
      await t.game('act', 'clock', 100700);
      await t.page.keyboard.press('KeyZ');
      await t.page.waitForSelector('#b-again');
      t.equal([await t.game('overPending'), (await t.state()).screen], [false, 'over'], 'flipper after 0.65 s skips overDelay straight to Game Over');

      // Also verify Enter skips overDelay after 0.65 s
      await t.game('newGame', { balls: 3, seed: 12, difficulty: 'standard' });
      await t.game('act', 'clock', 200000);
      await drainLastBall(t, { score: 15000, overDelay: 600000 });
      await t.game('act', 'clock', 200700);
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('#b-again');
      t.equal([await t.game('overPending'), (await t.state()).screen], [false, 'over'], 'Enter after 0.65 s skips overDelay straight to Game Over');

      await t.page.evaluate(() => { window.__game.overDelay = null; });
      await t.game('act', 'clock', null);
    },
  },
];
