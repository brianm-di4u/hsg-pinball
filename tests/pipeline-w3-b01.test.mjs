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
  // ---------------------------------------------------------------------------------------------- W5-P-N02
  {
    name: 'W5-P-N02 Title Continue shows saved-run metadata (Ball, Score, Daily/Difficulty), Pause Quit warns honestly for Ball 1 vs saved Ball 2 vs single-use resumed Ball 2, and Daily resume remains single-use (CD-WF5-05/CD-WF6-02)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');

      // 1. Ball 1 Pause -> Quit warns that the entire Ball 1 run will be lost (and still includes "again")
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'expert' });
      await t.game('pause');
      await t.game('setState', { player: { score: 85000 } });
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      await t.page.click('#b-quit');
      let quitTxt = (await t.page.textContent('#b-quit')).trim();
      t.expect(/again/i.test(quitTxt) && /Ball 1/i.test(quitTxt), 'Ball 1 Quit warns entire Ball 1 run is lost: ' + quitTxt);
      await shot(t, 'w5-p-n02-pause-quit-ball1');
      await t.checkLayout();
      await t.page.click('#b-resume');

      // 2. Drain Ball 1 -> Ball 2 ball-boundary resume saved -> Pause Quit warns current-ball progress will be lost
      await t.game('setState', { player: { ball: 1, score: 142500 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      t.equal((await t.state()).player.ball, 2, 'Ball 2 served and saved');
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      await t.page.click('#b-quit');
      quitTxt = (await t.page.textContent('#b-quit')).trim();
      t.expect(/again/i.test(quitTxt) && /current ball/i.test(quitTxt), 'Ball 2 with resume warns current ball is lost: ' + quitTxt);
      // Confirm Quit -> Title shows Continue with Ball 2, score and Expert difficulty metadata
      await t.page.click('#b-quit');
      await t.page.waitForSelector('#b-continue');
      let contTxt = (await t.page.textContent('#b-continue')).trim();
      t.expect(/Continue game · Ball 2 · 142,500 · Expert/.test(contTxt), 'Title Continue shows Ball, Score, Difficulty: ' + contTxt);
      await shot(t, 'w5-p-n02-continue-expert');
      await t.checkLayout();

      // 3. Daily Table Ball 2 resume -> Title Continue shows Daily tag -> clicking Continue consumes token (CD-WF6-02) -> Pause Quit warns entire game will be lost
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { player: { ball: 1, score: 64000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', '2026-11-14');
      await t.page.waitForSelector('#b-continue');
      contTxt = (await t.page.textContent('#b-continue')).trim();
      t.expect(/Continue game · Ball 2 · 64,000 · Daily/.test(contTxt), 'Title Continue shows Daily tag: ' + contTxt);
      await shot(t, 'w5-p-n02-continue-daily');
      await t.page.click('#b-continue');
      await t.waitFrames(6);
      await t.game('pause');
      await t.game('step', 4);
      t.equal(await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume'))), null, 'single-use Daily resume consumed on Continue');
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      await t.page.click('#b-quit');
      quitTxt = (await t.page.textContent('#b-quit')).trim();
      t.expect(/again/i.test(quitTxt) && /loses this game/i.test(quitTxt), 'after single-use Continue is consumed, Quit warns loses this game: ' + quitTxt);
      await t.page.click('#b-quit');
      await t.waitFrames(3);
      t.equal(await t.page.$('#b-continue'), null, 'quitting after consumed Continue writes no mid-ball snapshot (no Daily save-scumming)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S1-02
  {
    name: 'W5-S1-02 Title guards Play and Daily behind confirmOn when Continue exists, displays 5-ball/Practice status chip linking to Settings, renders DAILY/PRACTICE pills beside #ballno and in Pause, and appends Applies to the next game on Pause Settings',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');

      // 1. Without a saved Continue, Play starts immediately on first click (zero friction)
      await t.page.click('#b-play');
      await t.waitFrames(4);
      t.equal((await t.state()).demo, false, 'without Continue, Play starts on first click');

      // 2. Create a Ball-2 saved resume -> return to Title -> first click on #b-play and #b-daily asks to confirm without wiping resume
      await t.game('pause');
      await t.game('setState', { player: { ball: 1, score: 51000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', '2026-11-14');
      await t.page.waitForSelector('#b-continue');
      const savedBefore = await t.page.evaluate(() => localStorage.getItem('hsg-pinball:resume'));
      await t.page.click('#b-play');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'title', 'first click on Play with Continue leaves Title open');
      t.expect(/replaces saved game/i.test(await t.page.textContent('#b-play')), 'Play asks to confirm replacing saved game');
      t.equal(await t.page.evaluate(() => localStorage.getItem('hsg-pinball:resume')), savedBefore, 'first click on Play preserves hsg-pinball:resume');

      await t.page.click('#b-daily');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'title', 'first click on Daily with Continue leaves Title open');
      t.expect(/replaces saved game/i.test(await t.page.textContent('#b-daily')), 'Daily asks to confirm replacing saved game');
      t.equal(await t.page.evaluate(() => localStorage.getItem('hsg-pinball:resume')), savedBefore, 'first click on Daily preserves hsg-pinball:resume');

      // Second click on Daily confirms and starts Daily Table -> HUD and Pause show DAILY pill
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      let s = await t.state();
      t.equal([s.demo, s.screen, s.seed], [false, null, dailySeed('2026-11-14')], 'second click on Daily launches Daily Table');
      t.equal(await t.page.locator('#runbadge').isVisible(), true, 'DAILY pill visible beside #ballno');
      t.equal((await t.page.textContent('#runbadge')).trim(), 'DAILY', 'HUD badge reads DAILY');
      await shot(t, 'w5-s1-02-hud-daily');
      await t.checkLayout();
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      t.expect(/DAILY/.test(await t.page.textContent('#p-meta')), 'Pause shows DAILY pill: ' + await t.page.textContent('#p-meta'));
      await shot(t, 'w5-s1-02-pause-daily');

      // 3. Settings opened from Pause appends "Applies to the next game." to #s-balls and #s-practice (omitted from Title)
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-balls-hint');
      t.equal((await t.page.textContent('#s-balls-hint')).trim(), 'Applies to the next game.', 'Pause Settings adds Applies to the next game on Balls');
      t.equal((await t.page.textContent('#s-practice-hint')).trim(), 'Applies to the next game.', 'Pause Settings adds Applies to the next game on Practice');
      await t.checkLayout({ allowScrollY: true });
      await t.page.click('#b-back');
      await t.game('scene', 'title');
      await t.page.click('#b-settings');
      await t.waitFrames(2);
      t.equal(await t.page.locator('#s-balls-hint').count(), 0, 'Title Settings omits Applies to the next game on Balls');
      t.equal(await t.page.locator('#s-practice-hint').count(), 0, 'Title Settings omits Applies to the next game on Practice');

      // 4. Enable 5-ball + Practice -> Title shows compact clickable status chip linking to Settings (CD-WF5-01); in-play HUD & Pause show PRACTICE pill
      await t.page.selectOption('#s-balls', '5');
      await t.page.selectOption('#s-practice', '1');
      await t.page.click('#b-back');
      await t.page.waitForSelector('#b-rules-chip');
      const chipTxt = (await t.page.textContent('#b-rules-chip')).trim();
      t.expect(/5-BALL/.test(chipTxt) && /PRACTICE · UNRANKED/.test(chipTxt), 'Title shows active 5-BALL and PRACTICE · UNRANKED chip: ' + chipTxt);
      const chipBox = await t.page.locator('#b-rules-chip').boundingBox();
      t.expect(chipBox.height >= 43.9, 'status chip is >= 44 px tall: ' + chipBox.height);
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Title with status chip passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await shot(t, 'w5-s1-02-title-rules-chip');
      await t.page.click('#b-rules-chip');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'settings', 'clicking Title rules chip opens Settings');
      await t.page.click('#b-back');
      await t.page.click('#b-play');
      await t.waitFrames(4);
      t.equal((await t.page.textContent('#runbadge')).trim(), 'PRACTICE', 'HUD badge reads PRACTICE in Practice mode');
      await t.game('scene', 'pause');
      await t.waitFrames(2);
      t.expect(/PRACTICE · UNRANKED/.test(await t.page.textContent('#p-meta')), 'Pause shows PRACTICE · UNRANKED pill');
      await t.checkLayout();
      await t.game('applySettings', { balls: 3, practice: false });
    },
  },
];
