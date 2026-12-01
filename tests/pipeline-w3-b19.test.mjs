// Pipeline wave 3, batch W3-B19: WF-6 agency_discovery (W6-S2-02 mid-game Records tally merge; W6-S2-03 apron instruction cards).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b19', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S2-02
  {
    name: 'W6-S2-02 opening Records mid-game merges live gameTally(G) into displayed score, rank, best and lifetime counts without mutating saved stats or double-counting at Game Over',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');
      await t.game('applySettings', { tipsSeen: true });

      // 1. Start a fresh ranked game and earn mid-game points, goals, and counts without finishing
      await t.game('newGame', { balls: 3, seed: 7, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.game('setState', {
        player: { score: 260000, skillShots: 2, eb: 1 },
        features: { bathHits: 8, rowsDone: 1, boils: 1, jackpots: 3, mbs: [1, 1, 0], modeWins: [1, 0, 0, 0, 0, 0] },
      });
      await t.game('step', 2);

      // Verify progress() merges live ranked tally non-destructively (localStorage saved score is still 0, earned goals saved)
      const midProg = await t.game('progress');
      t.equal(midProg.stats.score, 260000, 'mid-game progress() merges live score');
      t.equal(midProg.rank.name, 'Towel Runner', 'mid-game rank reflects merged score (>= 250,000)');
      t.equal(midProg.stats.best.standard, 260000, 'mid-game best reflects live Standard score');
      t.equal([midProg.stats.skillShots, midProg.stats.baths, midProg.stats.rows, midProg.stats.boils, midProg.stats.jackpots, midProg.stats.extraBalls], [2, 8, 1, 1, 3, 1], 'mid-game progress() merges all live lifetime counts');
      t.equal([midProg.stats.mbs, midProg.stats.modeWins[0]], [[1, 1, 0], 1], 'mid-game progress() merges multiballs and mode wins');
      const savedMid = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats')));
      t.equal(savedMid.score, 0, 'mid-game merge does not mutate saved lifetime score in localStorage');
      t.expect(!!savedMid.earned.row && !!savedMid.earned.boil && !!savedMid.earned.skill, 'earned mid-game goals are persisted');

      // Open Records mid-game: earned Goals sit beside matching live score, rank, best, and lifetime counts (not 0s)
      await t.game('scene', 'records');
      await t.waitFrames(2);
      t.equal((await t.page.textContent('#r-rank')).trim(), 'Towel Runner', 'mid-game Records shows Towel Runner rank');
      const ovText = await t.page.textContent('#rp-a');
      t.expect(/260,000 points in all/.test(ovText), 'mid-game Records shows live merged points: ' + ovText.slice(0, 120));
      t.expect(/Standard\s*260,000/.test(ovText), 'mid-game Records shows live Standard best');
      t.expect(/Modes won\s*1/.test(ovText) && /Arlington Multiballs\s*1/.test(ovText) && /Bathhouse Rows completed\s*1/.test(ovText) && /Springs boiled\s*1/.test(ovText) && /Skill shots\s*2/.test(ovText), 'mid-game Records shows live lifetime counts alongside earned goals');
      await shot(t, 'w6-s2-02-records-midgame');
      await t.checkLayout({ allowScrollY: true });

      // 2. Finish the game -> recordGame() commits once (no double-counting!)
      await t.game('setState', { player: { ball: 3, score: 260000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => { const s = window.__game.getState(); return s.screen === 'over' || s.screen === 'entry'; }, null, { timeout: 8000 });
      const finalScore = (await t.state()).player.score;
      const overProg = await t.game('progress');
      t.expect(finalScore >= 260000 && overProg.stats.score === finalScore, 'finished game commits score once with end-of-ball bonus and no double-count: ' + overProg.stats.score + ' === ' + finalScore);
      t.equal([overProg.stats.games, overProg.stats.rows, overProg.stats.boils, overProg.stats.skillShots], [1, 1, 1, 2], 'finished game commits counts once without double-counting');

      // 3. Practice game mid-game must NOT merge into Records/progress()
      await t.game('newGame', { balls: 3, seed: 8, practice: true });
      await t.game('pause');
      await t.game('step', 30);
      await t.game('setState', { player: { score: 900000, skillShots: 5 }, features: { rowsDone: 2, boils: 3 } });
      await t.game('step', 2);
      const pracProg = await t.game('progress');
      t.equal([pracProg.stats.score, pracProg.stats.rows, pracProg.stats.boils, pracProg.stats.skillShots], [finalScore, 1, 1, 2], 'practice game tally is never merged into Records');

      // 4. Returning to Title after a mid-game ranked run clears live merge (Title rank reflects saved stats only)
      await t.game('newGame', { balls: 3, seed: 9, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', { player: { score: 800000 } });
      await t.game('step', 1);
      t.equal((await t.game('progress')).rank.name, 'Bath Attendant', 'during active ranked game, merged > 1,000,000 shows Bath Attendant');
      await t.game('scene', 'title');
      await t.waitFrames(2);
      t.equal((await t.game('progress')).stats.score, finalScore, 'returning to Title drops abandoned live tally');
      t.expect(/Rank: Towel Runner/.test(await t.page.textContent('#t-rank')), 'Title #t-rank shows saved Towel Runner (not abandoned Bath Attendant)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S2-03
  {
    name: 'W6-S2-03 touch apron retains THE VAPORS / STARTS MODES on the unobstructed left card while desktop upgrades the left card to RAMP LIGHTS LOCK / 143°F = 2X BOIL alongside THE VAPORS on the right',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 10);

      const s = await t.state();
      t.equal(s.view, '3d', '3D view active under GPU harness');
      const hw = await t.game('hardwareInfo');
      t.expect(!!hw && !!hw.apron, 'hardwareInfo() exposes apron card diagnostics');

      if (t.viewport === 'desktop') {
        t.equal(hw.apron.cards, [
          { side: 'L', lines: ['RAMP LIGHTS LOCK', '143°F = 2X BOIL'] },
          { side: 'R', lines: ['THE VAPORS', 'STARTS MODES'] },
        ], 'desktop apron upgrades left card to live lock/boil rules and keeps THE VAPORS / STARTS MODES on right');
        t.equal([hw.apron.leftCream, hw.apron.rightCream], [true, true], 'desktop apron paints both left and right instruction cards');
      } else {
        t.equal(hw.apron.cards, [
          { side: 'L', lines: ['THE VAPORS', 'STARTS MODES'] },
        ], 'touch apron retains THE VAPORS / STARTS MODES on the unobstructed left card (clear of right #b-launch)');
        t.equal([hw.apron.leftCream, hw.apron.rightCream], [true, false], 'touch apron paints left card only and leaves right apron clear under #b-launch');
      }

      // Full play camera shot for visual inspection
      await t.waitFrames(3);
      await shot(t, 'w6-s2-03-apron-play');
    },
  },
];
