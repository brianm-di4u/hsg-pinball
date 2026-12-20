// Pipeline wave 2, batch W2-B01:
//   W1-S1-04 opening skill-lane banner/announcement synchronization across early flips (including pre-route & reversals)
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, laneChange, tick } from '../src/js/sim/rules.js';
import { SKILL_LANES } from '../src/js/sim/physics.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';
import * as Progress from '../src/js/progress.js';

const T = compileTable(spec);
const LAMPS = buildLamps();

export const tests = [
  {
    name: 'W1-S1-04 opening cue in rules.js updates live skill letter on laneChange before routeCues, preserves first-mode subtitle/1400ms expiry, and stays fixed after lane exit',
    node: true,
    async run(t) {
      const G = createGame(T, { seed: 1 });
      newGame(G, { balls: 3, difficulty: 'expert', seed: 1, firstMode: 2 });
      const open0 = G.cues.find((c) => c.k === 'dmd' && /^BALL 1 · LANE [SPA]$/.test(c.text));
      t.expect(!!open0, 'opening Ball 1 lane cue is queued');
      t.equal(open0.openLane, true, 'opening cue is explicitly tagged openLane');
      t.equal(open0.ms, 1400, 'opening cue keeps 1400 ms duration');
      t.equal(open0.sub, 'FIRST: RAID! 1967', 'opening cue keeps first-mode subtitle');

      const startLane = G.ball.skillLane;
      const expectedAfterRight = (startLane + 1) % 3;
      laneChange(G, 1);
      const open1 = G.cues.find((c) => c.k === 'dmd' && c.openLane);
      t.equal(open1.text, 'BALL 1 · LANE ' + 'SPA'[expectedAfterRight], 'pre-route right flip updates queued opening lane letter');
      t.equal(open1.sub, 'FIRST: RAID! 1967', 'first-mode subtitle preserved on right flip');
      t.equal(open1.ms, 1400, '1400 ms duration preserved on right flip');
      const tickSound = G.cues.filter((c) => c.k === 'sound' && c.name === 'laneTick');
      t.equal(tickSound.length, 1, 'isolated rotation emits one laneTick cue');
      t.equal(tickSound[0].n, expectedAfterRight, 'laneTick carries updated lane index');

      // Flip back left (fast reversal)
      laneChange(G, -1);
      t.equal(open1.text, 'BALL 1 · LANE ' + 'SPA'[startLane], 'pre-route left flip restores opening lane letter');
      const lamps = lampStates(G, LAMPS, 0.25, false, null);
      t.expect(lamps['lane' + 'SPA'[startLane]] > 0, 'matching top lane lamp is lit');

      // After exiting the shooter lane, flips rotate S-P-A but must leave skillLane and opening banner fixed
      G.ball.inLane = false;
      laneChange(G, 1);
      t.equal(G.ball.skillLane, startLane, 'skillLane stays fixed after exiting shooter lane');
      t.equal(open1.text, 'BALL 1 · LANE ' + 'SPA'[startLane], 'opening cue stays fixed after exiting shooter lane');
      // A-P-S physical pull order preserved (softest = A [2], middle = P [1], hardest = S [0])
      t.expect(SKILL_LANES[2][0] < SKILL_LANES[1][0] && SKILL_LANES[1][0] < SKILL_LANES[0][0], 'physical A-P-S pull order preserved');
    },
  },
  {
    name: 'W1-S1-04 live browser: early flips (pre-route, active banner, during pull, muted, Reduced, desktop & phone) sync DMD, pending live text, lamp and mark without restarting 1400ms expiry',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      const mobile = t.viewport === 'mobile';
      // 1. Pre-route flip across two consecutive games where Game 2 rotates onto Game 1's cached uiCache.openLane
      const preRoute = await t.page.evaluate(() => {
        const g = window.__game;
        g.ladder = true;
        g.applySettings({ tier: '2d', tipsSeen: true, difficulty: 'expert', sound: true, motion: 'full' });
        g.newGame({ balls: 3, difficulty: 'expert', seed: 1 });
        g.pause();
        g.step(2);
        const game1Lane = g.getState().ball.skillLane;
        // Start Game 2 whose initial lane differs, then flip immediately BEFORE routeCues/step runs so skillLane equals game1Lane
        g.newGame({ balls: 3, difficulty: 'expert', seed: 4 });
        const init2 = g.getState().ball.skillLane;
        let flips = 0;
        while (g.getState().ball.skillLane !== game1Lane && flips < 3) { g.act('flip', 'R', true); g.act('flip', 'R', false); flips++; }
        if (flips === 0) { g.act('flip', 'R', true); g.act('flip', 'R', false); }
        const targetLane = g.getState().ball.skillLane;
        g.step(1);
        const st = g.getState();
        const lv = g.liveState();
        const litIdx = [...document.querySelectorAll('#skill i')].findIndex((el) => el.classList.contains('lit'));
        return { game1Lane, init2, targetLane, letter: 'SPA'[targetLane], dmdText: st.dmd.text, dmdSub: st.dmd.sub, litIdx, lamp: st.lamps['lane' + 'SPA'[targetLane]], liveText: lv.text, pending: lv.pending };
      });
      t.equal(preRoute.dmdText, 'BALL 1 · LANE ' + preRoute.letter, 'pre-route flip onto cached lane syncs DMD banner: ' + JSON.stringify(preRoute));
      t.equal(preRoute.litIdx, preRoute.targetLane, 'gold Launch mark matches pre-route lane');
      t.expect(preRoute.lamp > 0, 'top lane lamp matches pre-route lane');
      const spokenAll = [preRoute.liveText, ...preRoute.pending.map((p) => p.text)].join(' | ');
      t.expect(spokenAll.includes('BALL 1 · LANE ' + preRoute.letter), 'accessible live/pending text matches pre-route lane: ' + spokenAll);

      // 2. Real input flips during active 1400 ms banner (unmuted + Reduced/muted), during held Launch, expiry, and post-exit lock
      const seq = await t.page.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tier: '2d', tipsSeen: true, difficulty: 'expert', sound: true, motion: 'full' });
        g.act('clock', 10000);
        g.newGame({ balls: 3, difficulty: 'expert', seed: 2 });
        g.pause();
        g.step(1);
        const s0 = g.getState();
        return { lane0: s0.ball.skillLane, text0: s0.dmd.text, sub0: s0.dmd.sub };
      });
      t.equal(seq.text0, 'BALL 1 · LANE ' + 'SPA'[seq.lane0], 'initial banner agrees with skillLane');

      // Advance 400 ms (still inside 1400 ms), flip right via real input, then left via real input
      await t.page.evaluate(() => window.__game.act('clock', 10400));
      if (mobile) {
        const box = await t.page.locator('#table').boundingBox();
        await t.page.touchscreen.tap(box.x + box.width * 0.75, box.y + box.height * 0.72);
      } else {
        await t.page.locator('#table').focus();
        await t.page.keyboard.press('Slash');
      }
      await t.page.evaluate(() => window.__game.step(1));
      const afterR = await t.page.evaluate(() => {
        const s = window.__game.getState(), lv = window.__game.liveState();
        const litIdx = [...document.querySelectorAll('#skill i')].findIndex((el) => el.classList.contains('lit'));
        const gaugeIdx = [...document.querySelectorAll('#gauge .skill i')].findIndex((el) => el.classList.contains('lit'));
        return { lane: s.ball.skillLane, text: s.dmd.text, sub: s.dmd.sub, litIdx, gaugeIdx, lamp: s.lamps['lane' + 'SPA'[s.ball.skillLane]], live: lv.text, pending: lv.pending.map((q) => q.text), played: s.audio.played };
      });
      const wantR = (seq.lane0 + 1) % 3;
      t.equal(afterR.lane, wantR, 'real right flip rotated skillLane');
      t.equal(afterR.text, 'BALL 1 · LANE ' + 'SPA'[wantR], 'DMD banner synced on next render after real flip');
      t.equal(afterR.sub, seq.sub0, 'opening subtitle preserved after real flip');
      t.equal([afterR.litIdx, afterR.gaugeIdx], [wantR, wantR], 'both launch meter gold marks agree');
      t.expect(afterR.lamp > 0, 'playfield top lane lamp agrees');
      t.expect([afterR.live, ...afterR.pending].some((x) => x.includes('BALL 1 · LANE ' + 'SPA'[wantR])), 'live/pending announcement agrees on rotated lane');

      // Flip left at 900 ms while holding Launch, then check expiration at 1450 ms (must NOT have restarted 1400 ms clock!)
      await t.page.evaluate(() => window.__game.act('clock', 10900));
      if (mobile) {
        const box = await t.page.locator('#table').boundingBox();
        await t.page.touchscreen.tap(box.x + box.width * 0.25, box.y + box.height * 0.72);
      } else {
        await t.page.keyboard.press('KeyZ');
      }
      await t.page.evaluate(() => window.__game.step(1));
      const afterL = await t.page.evaluate(() => ({ lane: window.__game.getState().ball.skillLane, text: window.__game.getState().dmd.text, sub: window.__game.getState().dmd.sub }));
      t.equal(afterL.lane, seq.lane0, 'real left flip returned to original lane');
      t.equal(afterL.text, 'BALL 1 · LANE ' + 'SPA'[seq.lane0], 'DMD banner synced back on left flip');
      t.equal(afterL.sub, seq.sub0, 'subtitle preserved on left flip');

      // Original 1400 ms timer started at 10000 ms -> at 11450 ms it MUST have expired (not restarted at 10900 ms!)
      await t.page.evaluate(() => { window.__game.act('clock', 11450); window.__game.step(1); });
      const expired = await t.page.evaluate(() => window.__game.getState().dmd);
      t.equal(expired.text, null, 'opening banner expired at original 1400 ms deadline without restarting timer');
      t.equal(expired.line, 'SKILL SHOT: LANE ' + 'SPA'[seq.lane0], 'idle base line agrees with current skill lane');

      // Reduced motion + muted: rotation still syncs banner, lamp, mark and live text
      const redRes = await t.page.evaluate(() => {
        const g = window.__game;
        g.applySettings({ sound: false, motion: 'reduced' });
        g.act('clock', 20000);
        g.newGame({ balls: 3, difficulty: 'expert', seed: 3 });
        g.pause();
        g.step(1);
        const before = g.getState().ball.skillLane;
        g.act('flip', 'R', true); g.act('flip', 'R', false);
        g.step(1);
        const after = g.getState();
        const litIdx = [...document.querySelectorAll('#skill i')].findIndex((el) => el.classList.contains('lit'));
        return { before, lane: after.ball.skillLane, text: after.dmd.text, litIdx, lamp: after.lamps['lane' + 'SPA'[after.ball.skillLane]], reduced: after.reduced };
      });
      t.expect(redRes.reduced, 'reduced motion active');
      t.equal(redRes.lane, (redRes.before + 1) % 3, 'muted reduced flip rotates lane');
      t.equal(redRes.text, 'BALL 1 · LANE ' + 'SPA'[redRes.lane], 'muted reduced DMD banner syncs');
      t.equal(redRes.litIdx, redRes.lane, 'muted reduced gold mark syncs');
      t.expect(redRes.lamp > 0, 'muted reduced lamp syncs');
      await t.page.evaluate(() => { window.__game.act('clock', null); window.__game.ladder = false; });
    },
  },
  {
    name: 'W1-P-N03 progress.streakSpan measures connected played days across a late-filled gap while preserving streakOf backward semantics',
    node: true,
    async run(t) {
      t.equal(typeof Progress.streakSpan, 'function', 'progress.js exports streakSpan');
      if (typeof Progress.streakSpan !== 'function') return;
      const days3 = { '2026-12-08': { best: 10000, plays: 1 }, '2026-12-09': { best: 20000, plays: 1 }, '2026-12-10': { best: 30000, plays: 1 } };
      t.equal(Progress.streakSpan(days3, '2026-12-09'), 3, 'Dec 9 bridges Dec 8 and Dec 10 to span 3');
      t.equal(Progress.streakOf(days3, '2026-12-09'), 2, 'backward streak ending on Dec 9 stays 2');
      t.equal(Progress.streakOf(days3, '2026-12-12'), 0, 'current streak on Dec 12 with no Dec 11/12 play stays 0');
      const days7 = {};
      for (let d = 1; d <= 7; d++) days7['2026-12-0' + d] = { best: 1000 * d, plays: 1 };
      t.equal(Progress.streakSpan(days7, '2026-12-06'), 7, 'day 6 bridges days 1-5 and day 7 to span 7');
      t.equal(Progress.streakOf(days7, '2026-12-06'), 6, 'backward streak ending on day 6 stays 6');
      const gap = { '2026-12-08': { best: 10000, plays: 1 }, '2026-12-09': { best: 15000, plays: 1 }, '2026-12-11': { best: 20000, plays: 1 } };
      t.equal(Progress.streakSpan(gap, '2026-12-09'), 2, 'genuine gap at Dec 10 stops connected span at 2');
      t.equal(Progress.streakSpan(gap, '2026-12-10'), 0, 'unplayed day has span 0');
    },
  },
  {
    name: 'W1-P-N03 live browser: late Daily finishing middle day (3-day on Dec 12 and 7-day bridge, plus genuine gap control) unlocks streak goals once, updates longest, preserves dealt-date result and survives reload',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      // 1. Dec 8 & Dec 10 played; Dec 9 open and finished late on Dec 12 (no Dec 12 play)
      const tab2 = await p.context().newPage();
      try {
        await tab2.goto(p.url());
        await tab2.waitForFunction(() => window.__game?.isIdle());
        // Seed Dec 8 played, start Dec 9 in tab1, finish Dec 10 in tab2 first
        await p.evaluate(() => {
          localStorage.clear();
          localStorage.setItem('hsg-pinball:daily', JSON.stringify({ v: 1, days: { '2026-12-08': { best: 40000, plays: 1 } }, longest: 1 }));
          const g = window.__game;
          g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
          g.setToday('2026-12-09'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
        });
        await tab2.evaluate(() => {
          const g = window.__game;
          g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
          g.setToday('2026-12-10'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
          g.setState({ player: { ball: 3, score: 55000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        });
        await tab2.waitForSelector('#o-h', { timeout: 6000 });
        // Now finish tab1's Dec 9 game late on Dec 12
        await p.evaluate(() => {
          const g = window.__game;
          g.setToday('2026-12-12');
          g.setState({ player: { ball: 3, score: 62000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        });
        await p.waitForSelector('#o-h', { timeout: 6000 });
        const after3 = await p.evaluate(() => {
          const pr = window.__game.progress();
          const card = document.querySelector('#screens').textContent;
          return { days: pr.daily.days, longest: pr.daily.longest, streak: pr.streak, earned: pr.stats.earned, card };
        });
        t.expect(!!after3.days['2026-12-09'] && !after3.days['2026-12-12'], 'credited to dealt Dec 9, not Dec 12');
        t.equal(after3.days['2026-12-09'].best, 62000, 'Dec 9 best recorded');
        t.equal(after3.days['2026-12-09'].plays, 1, 'Dec 9 plays = 1');
        t.equal(after3.longest, 3, 'history longest acknowledges connected 3-day span');
        t.equal(after3.streak, 0, 'current streak on Dec 12 stays 0');
        t.expect(!!after3.earned.streak3, 'Three Days Running unlocked on late bridge: ' + JSON.stringify(after3.earned));
        t.expect(after3.card.includes('2 days running'), 'result card retains backward end-at-deal streak (2 days running): ' + after3.card);
        t.expect(after3.card.includes('Three Days Running'), 'result card lists newly unlocked Three Days Running goal');

        // Reload and verify Records & Goals persist and a replay of Dec 9 does not re-earn streak3
        await p.reload();
        await t.waitIdle(30000);
        const reloaded = await p.evaluate(() => {
          const g = window.__game;
          g.setToday('2026-12-12');
          const pr = g.progress();
          return { longest: pr.daily.longest, streak3: pr.stats.earned.streak3 };
        });
        t.equal(reloaded.longest, 3, 'longest=3 survives reload');
        t.equal(reloaded.streak3, '2026-12-12', 'streak3 earned date survives reload');

        // 2. 7-day bridge: days 1-5 + 7 played, day 6 finishes late -> unlocks streak7 once, longest=7
        await p.evaluate(() => {
          localStorage.clear();
          const days = {};
          for (const d of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07']) days[d] = { best: 30000, plays: 1 };
          localStorage.setItem('hsg-pinball:daily', JSON.stringify({ v: 1, days, longest: 5 }));
          const g = window.__game;
          g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
          g.setToday('2026-12-06'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
          g.setToday('2026-12-08');
          g.setState({ player: { ball: 3, score: 45000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        });
        await p.waitForSelector('#o-h', { timeout: 6000 });
        const after7 = await p.evaluate(() => {
          const pr = window.__game.progress();
          return { longest: pr.daily.longest, streak7: pr.stats.earned.streak7, card: document.querySelector('#screens').textContent };
        });
        t.equal(after7.longest, 7, '7-day late bridge updates longest to 7');
        t.expect(!!after7.streak7, 'A Week on the Row (streak7) unlocked on 7-day bridge');
        t.expect(after7.card.includes('A Week on the Row'), 'result card shows A Week on the Row once');

        // Replaying Dec 6 does NOT re-award streak7
        await p.evaluate(() => {
          const g = window.__game;
          g.setToday('2026-12-06'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
          g.setToday('2026-12-08');
          g.setState({ player: { ball: 3, score: 20000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        });
        await p.waitForSelector('#o-h', { timeout: 6000 });
        const replay = await p.evaluate(() => ({
          best: window.__game.progress().daily.days['2026-12-06'].best,
          plays: window.__game.progress().daily.days['2026-12-06'].plays,
          card: document.querySelector('#screens').textContent,
        }));
        t.equal(replay.best, 45000, 'lower replay preserves higher Dec 6 best');
        t.equal(replay.plays, 2, 'second distinct play increments Dec 6 plays');
        t.expect(!replay.card.includes('A Week on the Row'), 'already-earned streak7 is not awarded a second time');

        // 3. Genuine gap control: Dec 8 + Dec 11 played, Dec 9 finished -> span 2, no streak3
        await p.evaluate(() => {
          localStorage.clear();
          localStorage.setItem('hsg-pinball:daily', JSON.stringify({ v: 1, days: { '2026-12-08': { best: 10000, plays: 1 }, '2026-12-11': { best: 10000, plays: 1 } }, longest: 1 }));
          const g = window.__game;
          g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
          g.setToday('2026-12-09'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
          g.setToday('2026-12-12');
          g.setState({ player: { ball: 3, score: 25000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        });
        await p.waitForSelector('#o-h', { timeout: 6000 });
        const gapRes = await p.evaluate(() => ({ longest: window.__game.progress().daily.longest, earned: window.__game.progress().stats.earned }));
        t.equal(gapRes.longest, 2, 'genuine gap yields longest=2');
        t.expect(!gapRes.earned.streak3, 'genuine gap earns no streak3 goal');
      } finally {
        await tab2.close();
      }
    },
  },
];
