// Pipeline wave 3, batch W3-B01: UX architecture (W5-S1-01, W5-P-N02, W5-S1-02, W5-S4-07, and Ruling 45).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dailySeed } from '../src/js/progress.js';
import { FACTS } from '../src/js/sim/facts.js';
import { loadStats, saveStats } from '../src/js/save.js';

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
  // ---------------------------------------------------------------------------------------------- W5-S4-07
  {
    name: 'W5-S4-07 save.js sanitizes discovered Scrapbook facts cleanly and preserves legacy saves without facts',
    node: true,
    async run(t) {
      const mem = {};
      globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
      try {
        t.equal(loadStats().facts, [], 'fresh profile starts with empty facts array');
        mem['hsg-pinball:stats'] = JSON.stringify({ v: 1, games: 4, score: 120000, earned: { checkin: '2026-11-10' } });
        let st = loadStats();
        t.equal([st.games, st.facts], [4, []], 'legacy v1 stats without facts loads cleanly with empty facts');
        mem['hsg-pinball:stats'] = JSON.stringify({ v: 1, games: 2, facts: ['bhSuperior', 'bhSuperior', 'bogusKey', 42, 'temp'] });
        st = loadStats();
        t.equal(st.facts, ['bhSuperior', 'temp'], 'unknown, non-string, and duplicate fact keys are stripped');
        st.facts.push('tower');
        saveStats(st);
        t.equal(loadStats().facts, ['bhSuperior', 'temp', 'tower'], 'discovered facts round-trip cleanly');
      } finally {
        delete globalThis.localStorage;
      }
    },
  },
  {
    name: 'W5-S4-07 portrait mobile Records provides Overview / Goals / Scrapbook tabs mirroring Help ergonomics, persists discovered 51-fact Scrapbook entries across ranked play, and keeps desktop whole with zero hidden 0-px buttons',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');

      // 1. Discover a sourced fact during ranked play (hitting Superior emits FACTS.bhSuperior.text)
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'bhSuperior', 'target');
      await t.game('step', 4);
      let prog = await t.game('progress');
      t.expect(prog.stats.facts.includes('bhSuperior'), 'ranked bathhouse hit records bhSuperior fact: ' + JSON.stringify(prog.stats.facts));

      // Practice game must NOT record Scrapbook facts
      await t.game('newGame', { balls: 3, seed: 5, practice: true });
      await t.game('pause');
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('step', 4);
      prog = await t.game('progress');
      t.expect(!prog.stats.facts.includes('bhFordyce'), 'practice game does not record Scrapbook facts');

      // Reload to verify persistence, then open Records
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-records');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'records', 'Records opened');
      const totalFacts = Object.keys(FACTS).length;
      t.equal(totalFacts, 51, '51 sourced facts in FACTS');

      const shown = (sel) => t.page.locator(sel).first().isVisible();
      const smallBtns = await t.page.evaluate(() => [...document.querySelectorAll('#screens button')].filter((b) => b.getBoundingClientRect().height < 44).length);
      t.equal(smallBtns, 0, 'every button in Records DOM is >= 44 px tall (no hidden 0-px desktop tab buttons)');

      if (t.viewport === 'desktop') {
        t.equal(await t.page.locator('.rec-tabs').count(), 0, 'desktop Records shows all sections without mobile tabs');
        t.expect(await shown('#rp-a') && await shown('#rp-b') && await shown('#rp-c'), 'desktop shows Overview, Goals, and Scrapbook together');
        t.expect((await t.page.textContent('#rp-c')).includes(`Hot Springs Scrapbook (1 of ${totalFacts})`), 'desktop Scrapbook header shows 1 of 51');
        t.expect((await t.page.textContent('#r-scrapbook')).includes(FACTS.bhSuperior.text), 'discovered bhSuperior fact text is revealed');
        await shot(t, 'w5-s4-07-records-desktop');
        await t.checkLayout({ allowScrollY: true });
      } else {
        t.expect(await shown('.rec-tabs'), 'portrait mobile renders .rec-tabs tablist');
        t.equal(await t.page.locator('.rec-tabs [role=tab]').allTextContents(), ['Overview', 'Goals', 'Scrapbook'], 'three Records tabs');
        t.equal(await t.page.locator('#rt-a').getAttribute('aria-selected'), 'true', 'Overview selected first');
        t.expect(await shown('#rp-a') && !(await shown('#rp-b')) && !(await shown('#rp-c')), 'Overview panel visible alone initially');
        await shot(t, 'w5-s4-07-records-overview');
        await t.checkLayout({ allowScrollY: true });

        // Click Goals tab -> Goals visible immediately at top without scrolling past stats
        await t.page.click('#rt-b');
        t.equal(await t.page.locator('#rt-b').getAttribute('aria-selected'), 'true', 'Goals tab selected');
        t.expect(await shown('#rp-b') && !(await shown('#rp-a')) && !(await shown('#rp-c')), 'Goals panel visible alone');
        const goalsTop = await t.page.evaluate(() => { const c = document.querySelector('.cols').getBoundingClientRect(), g = document.querySelector('#rp-b h3').getBoundingClientRect(); return g.top - c.top; });
        t.expect(goalsTop < 80, 'Goals heading sits right at the top of the scroll body: ' + Math.round(goalsTop) + ' px');
        await shot(t, 'w5-s4-07-records-goals');
        await t.checkLayout({ allowScrollY: true });

        // Keyboard ArrowRight from Goals tab moves to Scrapbook tab
        await t.page.focus('#rt-b');
        await t.page.keyboard.press('ArrowRight');
        t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'rt-c', 'ArrowRight moves to Scrapbook tab');
        t.expect(await shown('#rp-c') && !(await shown('#rp-a')) && !(await shown('#rp-b')), 'Scrapbook panel visible alone');
        t.expect((await t.page.textContent('#rp-c')).includes(`Hot Springs Scrapbook (1 of ${totalFacts})`), 'mobile Scrapbook shows 1 of 51');
        t.expect((await t.page.textContent('#r-scrapbook')).includes(FACTS.bhSuperior.text), 'discovered bhSuperior fact text is revealed');
        t.equal(await t.page.locator('#r-scrapbook li').count(), totalFacts, 'all 51 Scrapbook slots rendered');
        await shot(t, 'w5-s4-07-records-scrapbook');
        await t.checkLayout({ allowScrollY: true });
      }
      await t.page.click('#b-back');
      t.equal((await t.state()).screen, 'title', 'Back returns to Title');
    },
  },
  // ---------------------------------------------------------------------------------------------- Ruling 45
  {
    name: 'Ruling 45 (W2-B23 / W1-S4-03) coach on early Ball-1 drain with default lock 1 lit from the start: Ball 2 serves cleanly, delivers the pending Arlington lock tip once on Ball 2, and still fires remaining contextual tips',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');
      // Fresh newcomer game with default OQ-WF7-W2-01 lit start (lock 1 lit from Ball 1 serve — NOT cleared!)
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 6000 });
      let s = await t.state();
      t.equal(s.features.lockLit, true, 'lock 1 is lit from the start');

      // Launch Ball 1 -> flip tip, then drain Ball 1 immediately (no ball save) before goal/vapors run
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'flip', null, { timeout: 6000 });
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 40, 0, -1600);
      await t.game('step', 400);
      await t.waitFrames(4);

      s = await t.state();
      t.equal(s.player.ball, 2, 'Ball 2 served after early Ball-1 drain with lock 1 still lit');
      let c = await t.game('coach');
      t.equal([c.active, c.armed, c.seen, c.shownIds.includes('lock')], [false, true, true, false], 'opening hand-off complete on Ball 2 serve while contextual ladder stays armed and lock tip waits for launch');

      // Launch Ball 2 -> pending Arlington lock tip fires immediately once Ball 2 leaves the lane
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 90);
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'lock', null, { timeout: 6000 });
      c = await t.game('coach');
      t.expect(/Arlington/.test(c.text) && c.shown, 'Ball 2 launch delivers the pending Arlington lock tip: ' + c.text);

      // Let lock tip finish (> 5 s), verify it never repeats even though lock 1 is still lit, and verify another contextual tip (lane) still fires
      await t.game('act', 'clearBalls');
      await t.game('step', 660);
      await t.page.waitForFunction(() => !window.__game.coach().active, null, { timeout: 6000 });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('step', 4);
      c = await t.game('coach');
      t.equal([c.active, c.shownIds.filter((q) => q === 'lock').length], [false, 1], 'lock tip shown strictly once and does not repeat');

      await t.game('act', 'switch', 'laneP');
      await t.game('step', 2);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'lane', null, { timeout: 6000 });
      c = await t.game('coach');
      t.expect(/S·P·A/.test(c.text) && c.shown, 'subsequent contextual lane tip still fires cleanly on Ball 2: ' + c.text);
    },
  },
];
