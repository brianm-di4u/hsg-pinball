// Pipeline wave 2, batch W2-B11: W1-P-N05 / OQ-WF1-01 — partition High Scores and TO BEAT by difficulty (Easy / Standard / Expert) alongside 3/5 balls.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScores, addScore, qualifies } from '../src/js/save.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w2-b11', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

export const tests = [
  {
    name: 'W1-P-N05 save.js partitions Top-10 High Scores by difficulty (Easy/Standard/Expert) and ball count (3/5) with full legacy compatibility and zero data loss',
    node: true,
    async run(t) {
      const mem = {};
      globalThis.localStorage = {
        getItem: (k) => (k in mem ? mem[k] : null),
        setItem: (k, v) => { mem[k] = String(v); },
        removeItem: (k) => { delete mem[k]; },
      };
      try {
        // 1. Fresh profile: each difficulty has its own 10-row seeded table tagged with that difficulty
        for (const balls of [3, 5]) {
          for (const diff of ['easy', 'standard', 'expert']) {
            const rows = loadScores(balls, diff);
            t.equal(rows.length, 10, `${balls}-ball ${diff} defaults to 10 rows`);
            t.expect(rows.every((r) => r.difficulty === diff), `${balls}-ball ${diff} rows are tagged ${diff}`);
          }
        }

        // 2. Pack Easy and Standard with 10 huge scores each -> Expert is completely uncontaminated
        for (let i = 0; i < 10; i++) addScore('EZ' + i, 5000000 + i * 100000, 'easy', 3);
        for (let i = 0; i < 10; i++) addScore('ST' + i, 4000000 + i * 100000, 'standard', 3);
        const ez = loadScores(3, 'easy');
        const st = loadScores(3, 'standard');
        const ex = loadScores(3, 'expert');
        t.equal(ez.length, 10, 'Easy holds 10 rows');
        t.equal(st.length, 10, 'Standard holds 10 rows');
        t.equal(ex.length, 10, 'Expert holds its own 10 default rows');
        t.expect(ez.every((r) => r.initials.startsWith('EZ')), 'Easy table contains only Easy rows');
        t.expect(st.every((r) => r.initials.startsWith('ST')), 'Standard table contains only Standard rows');
        t.expect(ex.every((r) => !r.initials.startsWith('EZ') && !r.initials.startsWith('ST')), 'Expert table is uncontaminated by Easy/Standard');

        // 3. A 300,000 Expert score qualifies on Expert even though Easy & Standard floors are 4M-5M
        t.equal(qualifies(300000, ez), false, '300k does not qualify on packed Easy table');
        t.equal(qualifies(300000, st), false, '300k does not qualify on packed Standard table');
        t.equal(qualifies(300000, ex), true, '300k qualifies on Expert table');
        const rank = addScore('EXP', 300000, 'expert', 3);
        t.equal(rank, 9, '300k lands at rank index 9 on Expert');
        t.equal(loadScores(3, 'expert')[9].initials, 'EXP', 'EXP saved at #10 on Expert');
        // All 10 Easy and 10 Standard rows remain intact alongside the 10 Expert rows (30 total in v1 storage)
        const raw = JSON.parse(mem['hsg-pinball:scores']);
        t.equal(raw.v, 1, 'storage format stays v: 1');
        t.equal(raw.table.length, 30, 'all 30 rows (10 Easy + 10 Standard + 10 Expert) preserved in scores');
        t.equal(loadScores(3, 'easy')[0].initials, 'EZ9', 'Easy top score untouched');
        t.equal(loadScores(3, 'standard')[0].initials, 'ST9', 'Standard top score untouched');

        // 4. 5-ball partition stays completely separate from 3-ball for every difficulty
        addScore('FVE', 9900000, 'easy', 5);
        t.expect(!loadScores(3, 'easy').some((r) => r.initials === 'FVE'), '5-ball Easy score does not leak into 3-ball Easy');
        t.equal(loadScores(5, 'easy')[0].initials, 'FVE', '5-ball Easy has FVE at #1');
        t.expect(!loadScores(5, 'standard').some((r) => r.initials === 'FVE'), '5-ball Easy does not leak into 5-ball Standard');

        // 5. Legacy mixed save: rows without difficulty (or bogus difficulty) become Standard; existing Easy/Expert rows keep their difficulty; zero loss
        mem['hsg-pinball:scores'] = JSON.stringify({
          v: 1,
          table: [
            { initials: 'LEG', score: 3100000, date: '2026-10-01' },
            { initials: 'BOG', score: 1200000, date: '2026-10-02', difficulty: 'mythic' },
            { initials: 'EZY', score: 4500000, date: '2026-11-01', difficulty: 'easy' },
            { initials: 'XPT', score: 620000, date: '2026-11-01', difficulty: 'expert' },
          ],
        });
        t.equal(loadScores(3, 'standard').map((r) => r.initials), ['LEG', 'BOG'], 'missing and invalid difficulty rows map to Standard');
        t.equal(loadScores(3, 'easy').map((r) => r.initials), ['EZY'], 'legacy Easy row stays on Easy');
        t.equal(loadScores(3, 'expert').map((r) => r.initials), ['XPT'], 'legacy Expert row stays on Expert');

        // Adding a new Standard score preserves legacy Easy and Expert rows verbatim
        addScore('NEW', 2000000, 'standard', 3);
        t.equal(loadScores(3, 'standard').map((r) => r.initials), ['LEG', 'NEW', 'BOG'], 'new Standard score inserted in order');
        t.equal(loadScores(3, 'easy').map((r) => r.initials), ['EZY'], 'legacy Easy row not lost when saving Standard');
        t.equal(loadScores(3, 'expert').map((r) => r.initials), ['XPT'], 'legacy Expert row not lost when saving Standard');
      } finally {
        delete globalThis.localStorage;
      }
    },
  },
  {
    name: 'W1-P-N05 High scores screen has Easy/Standard/Expert tabs alongside 3/5-ball, patches in place keeping focus, isolates Easy from Standard/Expert, and partitions TO BEAT by difficulty',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      // 1. Finish a 3-ball Easy game with 9,100,000 -> saves to Easy only, opens on Easy tab
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'easy' });
      await t.game('setState', { player: { ball: 3, score: 9100000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForSelector('#b-ok');
      await t.page.click('#b-ok');
      await t.page.waitForSelector('[data-diff]');

      t.equal(await t.page.locator('[data-balls="3"]').getAttribute('aria-pressed'), 'true', '3-ball tab active');
      t.equal(await t.page.locator('[data-diff="easy"]').getAttribute('aria-pressed'), 'true', 'Easy tab active after Easy game');
      const rowText = () => t.page.locator('.scores tbody tr').evaluateAll((rs) => rs.map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
      let rows = await rowText();
      t.expect(/9,100,000/.test(rows[0]), 'Easy #1 is 9,100,000: ' + rows[0]);
      t.equal(await t.page.locator('.scores tr.hl').count(), 1, 'new Easy score is highlighted');
      await shot(t, 'w1-p-n05-scores-easy');
      await t.checkLayout();

      // 2. Switching tabs patches in place (same .screen node, focus stays on clicked button — CD-WF5-06)
      await t.page.evaluate(() => { window.__hsSec = document.querySelector('.screen'); });
      await t.page.click('[data-diff="standard"]');
      const inPlace = await t.page.evaluate(() => ({
        sameNode: document.querySelector('.screen') === window.__hsSec,
        focusedDiff: document.activeElement && document.activeElement.dataset.diff,
      }));
      t.equal(inPlace.sameNode, true, 'tab toggle patches High scores in place without rebuilding .screen');
      t.equal(inPlace.focusedDiff, 'standard', 'focus stays on the Standard tab button');
      t.equal(await t.page.locator('[data-diff="standard"]').getAttribute('aria-pressed'), 'true', 'Standard tab active');
      rows = await rowText();
      t.expect(!rows.some((r) => /9,100,000/.test(r)), 'Standard table is NOT contaminated by Easy 9,100,000');
      t.equal(await t.page.locator('.scores tr.hl').count(), 0, 'highlight cleared on Standard tab');

      // Switching back to Easy restores the highlight
      await t.page.click('[data-diff="easy"]');
      t.equal(await t.page.locator('.scores tr.hl').count(), 1, 'returning to Easy restores the highlight');

      // 3. Finish a 3-ball Expert game with 300,000 -> qualifies on Expert, opens on Expert tab, does not touch Easy or Standard
      await t.page.click('#b-back');
      await t.game('newGame', { balls: 3, seed: 5, difficulty: 'expert' });
      await t.game('setState', { player: { ball: 3, score: 300000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForSelector('#b-ok');
      await t.page.click('#b-ok');
      await t.page.waitForSelector('[data-diff]');
      t.equal(await t.page.locator('[data-diff="expert"]').getAttribute('aria-pressed'), 'true', 'Expert tab active after Expert game');
      rows = await rowText();
      t.expect(rows.some((r) => /300,000/.test(r)) && !rows.some((r) => /9,100,000/.test(r)), 'Expert table shows 300,000 and not Easy 9,100,000');
      await shot(t, 'w1-p-n05-scores-expert');
      await t.checkLayout();
      await t.page.click('#b-back');

      // 4. TO BEAT on the DMD follows the active game's difficulty partition
      const beatAt = async (difficulty, score) => {
        await t.game('newGame', { balls: 3, seed: 5, difficulty });
        await t.game('pause');
        await t.game('setState', { ball: { inLane: false, launched: true }, player: { score } });
        await t.game('act', 'clock', 4000);
        const line = (await t.state()).dmd.line;
        await t.game('act', 'clock', null);
        return line;
      };
      // At 3,000,000: Standard & Expert are NEW BEST (top is 2,500,000), while Easy still has TO BEAT 9,100,000!
      t.equal(await beatAt('easy', 3000000), 'TO BEAT 9,100,000', 'Easy TO BEAT sees the 9,100,000 Easy top score');
      t.equal(await beatAt('standard', 3000000), 'NEW BEST', 'Standard TO BEAT is NEW BEST at 3,000,000 (uncontaminated by Easy)');
      t.equal(await beatAt('expert', 260000), 'TO BEAT 300,000', 'Expert TO BEAT sees the 300,000 Expert score');
      t.equal(await beatAt('standard', 260000), 'TO BEAT 350,000', 'Standard TO BEAT ignores the 300,000 Expert score and targets Standard 350,000');

      // 5. Daily table always beats against 3-ball Standard even when Settings are 5-ball Expert
      await t.game('applySettings', { balls: 5, difficulty: 'expert' });
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true }, player: { score: 260000 } });
      await t.game('act', 'clock', 4000);
      t.equal((await t.state()).dmd.line, 'TO BEAT 350,000', 'Daily table TO BEAT uses 3-ball Standard');
      await t.game('act', 'clock', null);

      // 6. Clean up storage
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
