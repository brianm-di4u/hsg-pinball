// Pipeline dec12 Wave 2, Batch W2-B04:
// - W2-S4-03 (merged W5-S4-06, W6-S2-02, W6-S5-05, W6-S4-07): Title Play & Daily actions expose resolved rule terms visibly & accessibly before commit
// - W2-P-N02 (merged W4-S3-05): Multiball rescue lamps resolved after ordinary priorities with steady matching arrow cues and retained two-hole countdown
import { todayKey, dailySeed } from '../src/js/progress.js';

export const tests = [
  {
    name: 'W2-S4-03 Title Play and Daily buttons expose resolved rule terms visibly and accessibly before commit across desktop, 320px @ 130% guarded portrait, Practice, Continue replace confirm, and served runs',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      const mobile = t.viewport === 'mobile';
      const readTitle = () => t.page.evaluate(() => {
        const q = (s) => document.querySelector(s);
        const play = q('#b-play'), daily = q('#b-daily'), cont = q('#b-continue');
        const diff = q('#t-diff'), cap = q('#t-diff-cap'), live = q('#t-diff-live');
        const card = q('.screen.title');
        const rb = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
        const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
        const acc = (el) => {
          if (!el) return '';
          const al = el.getAttribute('aria-label');
          if (al) return al.trim();
          return txt(el);
        };
        const overBtns = [...card.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 2).map((b) => b.id || b.dataset.tdiff);
        const smallBtns = [...card.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9; }).map((b) => b.id || b.dataset.tdiff);
        const extraRuleInputs = [...card.querySelectorAll('input, select, [role="switch"], [data-balls], [data-practice]')].length;
        return {
          playText: txt(play), playAcc: acc(play), playMeta: txt(q('#t-play-meta')),
          dailyText: txt(daily), dailyAcc: acc(daily), dailyMeta: txt(q('#t-daily-meta')),
          contText: txt(cont), contPrimary: !!(cont && cont.classList.contains('primary')),
          playPrimary: !!(play && play.classList.contains('primary')),
          capText: txt(cap), diffLive: txt(live),
          diffCount: diff ? diff.querySelectorAll('[data-tdiff]').length : 0,
          extraRuleInputs,
          playBox: rb(play), dailyBox: rb(daily), contBox: rb(cont), diffBox: rb(diff),
          overX: document.documentElement.scrollWidth - innerWidth,
          cardOverX: card.scrollWidth - card.clientWidth,
          overBtns, smallBtns,
        };
      });

      // 1. Expert + 5-ball preference (standard ranked)
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: false, tipsSeen: true, textScale: 1 });
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
        await t.game('applySettings', { textScale: 1.3 });
      }
      await t.game('scene', 'title');
      await t.waitFrames(4);

      const exp5 = await readTitle();
      t.expect(/Play/i.test(exp5.playText) && /Expert/i.test(exp5.playText) && /5-ball/i.test(exp5.playText) && !/Practice/i.test(exp5.playText),
        'Play visibly states Expert + 5-ball before commit: ' + JSON.stringify(exp5.playText));
      t.expect(/Expert/i.test(exp5.playAcc) && /5-ball/i.test(exp5.playAcc),
        'Play accessible name states Expert + 5-ball: ' + JSON.stringify(exp5.playAcc));
      t.expect(/Daily table/i.test(exp5.dailyText) && /Standard/i.test(exp5.dailyText) && /3-ball/i.test(exp5.dailyText),
        'Daily visibly states fixed Standard + 3-ball before commit: ' + JSON.stringify(exp5.dailyText));
      t.expect(/Standard/i.test(exp5.dailyAcc) && /3-ball/i.test(exp5.dailyAcc),
        'Daily accessible name states fixed Standard + 3-ball: ' + JSON.stringify(exp5.dailyAcc));
      t.expect(/Play/i.test(exp5.diffLive) && /Expert table/i.test(exp5.diffLive) && /5-ball/i.test(exp5.diffLive),
        'difficulty live summary binds Play to Expert 5-ball: ' + JSON.stringify(exp5.diffLive));
      t.equal([exp5.diffCount, exp5.extraRuleInputs, exp5.playPrimary], [3, 0, true], 'single difficulty row, zero extra selectors (CD-WF5-01), Play is primary');
      t.expect(exp5.overX <= 0 && exp5.cardOverX <= 1, `no horizontal overflow (${exp5.overX}, ${exp5.cardOverX})`);
      t.equal(exp5.overBtns, [], 'no button text overflows horizontally: ' + JSON.stringify(exp5.overBtns));
      t.equal(exp5.smallBtns, [], 'all title buttons >= 44x44 px: ' + JSON.stringify(exp5.smallBtns));

      // Verify contrast passes WCAG >= 4.5:1 on both Play and Daily buttons
      const contrast1 = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast1.fails.length, 0, 'Title with Play/Daily rule terms passes WCAG contrast: ' + JSON.stringify(contrast1.fails.slice(0, 3)));

      // Live in-place difficulty switch updates Play's visible/accessible terms while leaving Daily fixed at Standard 3-ball
      await t.page.evaluate(() => { window.__playNode = document.getElementById('b-play'); });
      await t.page.click('[data-tdiff="easy"]');
      const afterEasy = await readTitle();
      t.expect(await t.page.evaluate(() => document.getElementById('b-play') === window.__playNode), 'difficulty pill updates Play terms in place without rebuilding DOM');
      t.expect(/Easy/i.test(afterEasy.playText) && /5-ball/i.test(afterEasy.playText), 'Play terms update live to Easy 5-ball: ' + afterEasy.playText);
      t.expect(/Standard/i.test(afterEasy.dailyText) && /3-ball/i.test(afterEasy.dailyText), 'Daily terms stay fixed at Standard 3-ball: ' + afterEasy.dailyText);
      await t.page.click('[data-tdiff="expert"]');

      // Keyboard Tab reaches both Play and Daily cleanly with distinct focused accessible names
      const tabSeen = [];
      await t.page.locator('#b-play').focus();
      for (let i = 0; i < 4; i++) {
        tabSeen.push(await t.page.evaluate(() => {
          const a = document.activeElement;
          return { id: a && a.id, text: a ? a.textContent.replace(/\s+/g, ' ').trim() : '' };
        }));
        await t.page.keyboard.press('Tab');
      }
      t.expect(tabSeen.some((x) => x.id === 'b-play' && /Expert/i.test(x.text) && /5-ball/i.test(x.text)), 'keyboard focus reaches Play with Expert 5-ball: ' + JSON.stringify(tabSeen));
      t.expect(tabSeen.some((x) => x.id === 'b-daily' && /Standard/i.test(x.text) && /3-ball/i.test(x.text)), 'keyboard focus reaches Daily with Standard 3-ball: ' + JSON.stringify(tabSeen));

      // 2. Practice + Expert + 5-ball: Play exposes Practice, Daily remains Standard 3-ball
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: true });
      await t.game('scene', 'title');
      await t.waitFrames(3);
      const prac = await readTitle();
      t.expect(/Expert/i.test(prac.playText) && /5-ball/i.test(prac.playText) && /Practice/i.test(prac.playText),
        'Play exposes Practice alongside Expert 5-ball: ' + prac.playText);
      t.expect(/Standard/i.test(prac.dailyText) && /3-ball/i.test(prac.dailyText) && !/Practice/i.test(prac.dailyText),
        'Daily remains fixed Standard 3-ball (not Practice): ' + prac.dailyText);
      t.expect(prac.overX <= 0 && prac.cardOverX <= 1 && prac.overBtns.length === 0 && prac.smallBtns.length === 0,
        'Practice title fits guarded layout cleanly: ' + JSON.stringify({ overX: prac.overX, cardOverX: prac.cardOverX, overBtns: prac.overBtns, smallBtns: prac.smallBtns }));

      // Start Play from Practice Expert 5-ball -> verify served rules match
      await t.page.click('#b-play');
      await t.waitFrames(4);
      const servedPrac = await t.state();
      t.equal([servedPrac.scene, servedPrac.demo, servedPrac.difficulty, servedPrac.player.ballsPerGame, servedPrac.practice, !!servedPrac.daily],
        ['game', false, 'expert', 5, true, false], 'served Play run matches Expert 5-ball Practice');

      // 3. Reload with Expert 5-ball (ranked) + valid Continue checkpoint: Continue stays primary, replace confirmation arms & restores rule terms on cancel
      await t.game('applySettings', { difficulty: 'expert', balls: 5, practice: false });
      await t.game('newGame', { balls: 5, difficulty: 'expert', seed: 12 });
      await t.game('pause');
      await t.game('setState', { player: { ball: 1, score: 42000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => !window.__game.boundaryPending, null, { timeout: 6000 });
      await t.reload();
      await t.waitIdle(30000);
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('backGuard', { android: true });
      }
      await t.waitFrames(4);

      const withRes = await readTitle();
      t.equal([withRes.contPrimary, withRes.playPrimary, withRes.extraRuleInputs], [true, false, 0], 'Continue has primary priority with zero extra selectors');
      t.expect(/Expert/i.test(withRes.playText) && /5-ball/i.test(withRes.playText), 'Play keeps Expert 5-ball terms beside Continue: ' + withRes.playText);
      t.expect(/Standard/i.test(withRes.dailyText) && /3-ball/i.test(withRes.dailyText), 'Daily keeps Standard 3-ball terms beside Continue: ' + withRes.dailyText);

      // Arm replace confirmation on Play, press Escape to cancel -> Play terms restored intact!
      await t.page.click('#b-play');
      await t.waitFrames(2);
      const armedText = await t.page.locator('#b-play').textContent();
      t.expect(/Tap again/i.test(armedText), 'first tap on Play with Continue arms replace confirm: ' + armedText);
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const disarmed = await readTitle();
      t.expect(/Play/i.test(disarmed.playText) && /Expert/i.test(disarmed.playText) && /5-ball/i.test(disarmed.playText),
        'cancelling replace confirm restores Play rule terms intact: ' + disarmed.playText);

      // Two-tap Daily replace confirmation -> launches Daily Standard 3-ball on dealt date, preserving saved Expert 5-ball preference afterward
      await t.page.click('#b-daily');
      await t.waitFrames(2);
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      const servedDaily = await t.state();
      const today = todayKey();
      t.equal([servedDaily.scene, servedDaily.demo, servedDaily.difficulty, servedDaily.player.ballsPerGame, servedDaily.practice, servedDaily.daily, servedDaily.seed],
        ['game', false, 'standard', 3, false, today, dailySeed(today)], 'Daily serves fixed Standard 3-ball on dealt date');

      // Return to Title -> saved Expert 5-ball preference is preserved on Play!
      await t.game('scene', 'title');
      await t.waitFrames(3);
      const afterDaily = await readTitle();
      t.expect(/Expert/i.test(afterDaily.playText) && /5-ball/i.test(afterDaily.playText),
        'previous Expert 5-ball preference preserved on Play after a Daily: ' + afterDaily.playText);
      t.expect(/Standard/i.test(afterDaily.dailyText) && /3-ball/i.test(afterDaily.dailyText),
        'Daily stays Standard 3-ball after returning to Title: ' + afterDaily.dailyText);

      if (mobile) {
        await t.game('backGuard', { android: false });
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
    },
  },
];
