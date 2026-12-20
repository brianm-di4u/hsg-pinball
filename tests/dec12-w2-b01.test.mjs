// Pipeline wave 2, batch W2-B01:
//   W1-S1-04 opening skill-lane banner/announcement synchronization across early flips (including pre-route & reversals)
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, laneChange, tick, api } from '../src/js/sim/rules.js';
import { SKILL_LANES, addBall, LAYER } from '../src/js/sim/physics.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';
import * as Progress from '../src/js/progress.js';
const { startMode } = api;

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
  {
    name: 'W1-S2-01 Coaster Hill awards exactly one lap per physical orbit passage per ball (45,300 pts on 28-spin climb), preserves spinner-only reversals, concurrent balls, fresh climbs and Boil ramp drops',
    node: true,
    async run(t) {
      const setupCoaster = (seed = 1, round = 0) => {
        const G = createGame(T, { seed });
        newGame(G, { balls: 3, difficulty: 'standard', seed });
        G.ball.inLane = false;
        G.f.round = round;
        startMode(G, 5); // Coaster Hill
        G.mode.t0 = G.t;
        G.w.balls.length = 0;
        G.player.score = 0;
        G.f.spins = 0; G.f.fifth = 0; G.f.orbits = 0;
        G.cues.length = 0;
        return G;
      };
      const runBall = (G, x, y, vx, vy, ticks = 40) => {
        const b = addBall(G.w, x, y, vx, vy);
        for (let i = 0; i < ticks; i++) tick(G);
        return b;
      };

      // 1. Fast climb: ball at (36, 685) vy=2000 -> 28 spins + orbitTop -> exactly 1 lap, 45,300 pts
      {
        const G = setupCoaster(1);
        runBall(G, 36, 685, 0, 2000, 30);
        t.equal(G.f.spins, 28, 'fast pass counts 28 raw spins');
        t.equal(G.f.fifth, 28, 'Fifth Season retains all 28 spins');
        t.equal(G.f.orbits, 1, 'fast pass counts 1 physical orbit');
        t.equal(G.mode.progress, 1, 'fast pass awards exactly 1 Coaster lap (not 2)');
        t.equal(G.player.score, 45300, 'fast pass pays 2800 + 7500 + 35000 = 45,300 points');
        const lapCues = G.cues.filter((c) => c.k === 'dmd' && /^COASTER LAP /.test(c.text));
        t.equal(lapCues.length, 1, 'fast pass emits exactly one COASTER LAP callout');
      }

      // 2. Carried 24 spins + slower climb crossing both spinner and orbitTop -> 1 lap only, no premature win at 2/4
      {
        const G = setupCoaster(1);
        G.mode.progress = 2;
        G.mode.data.spins = 24;
        runBall(G, 36, 660, 0, 1350, 45);
        t.equal(G.f.orbits, 1, 'slow climb with 24 carried spins reaches orbitTop');
        t.equal(G.mode.progress, 3, '24 carried spins + complete climb advances strictly by 1 (2 -> 3, no premature win)');
      }

      // 3. Spinner-only trip with 24 carried spins that reverses BEFORE orbitTop -> 1 lap, 0 orbits, rollback pays spins but no 2nd lap, fresh ascent scores next lap
      {
        const G = setupCoaster(1);
        G.mode.data.spins = 24;
        const b = addBall(G.w, 36, 660, 0, 420); // crosses spinner (y=700), peaks ~y=758 (below orbitTop y=820), rolls back down across spinner and orbitDown (y=600)
        for (let i = 0; i < 120; i++) tick(G);
        t.equal(G.f.orbits, 0, 'reversal below orbitTop adds 0 orbits');
        t.equal(G.mode.progress, 1, 'qualifying spinner-only reversal earns exactly 1 lap');
        t.expect(G.f.spins >= 6, 'raw spins credited on reversal: ' + G.f.spins);
        // Fresh ascent by the same ball after exiting downward scores Lap 2
        Object.assign(b, { x: 36, y: 685, px: 36, py: 685, vx: 0, vy: 2000, held: null, layer: LAYER.FIELD });
        for (let i = 0; i < 30; i++) tick(G);
        t.equal(G.mode.progress, 2, 'fresh ascent by the same ball after leaving orbit lane earns Lap 2');
      }

      // 4. Partial nonqualifying trip (0 spins, slow poke + rollback) preserves raw spins and carried progress without awarding a lap
      {
        const G = setupCoaster(1);
        addBall(G.w, 36, 675, 0, 360);
        for (let i = 0; i < 100; i++) tick(G);
        t.equal(G.f.orbits, 0, 'partial nonqualifying trip adds 0 orbits');
        t.equal(G.mode.progress, 0, 'partial nonqualifying trip adds 0 laps');
        t.expect(G.f.spins > 0 && G.f.spins < 25, 'partial trip pays its real spins: ' + G.f.spins);
        t.equal(G.player.score, G.f.spins * 100, 'partial trip pays exact spin points');
      }

      // 5. Two concurrent balls climbing Central Avenue simultaneously -> 1 lap EACH (2 laps total, not 4 and not blocked to 1)
      {
        const G = setupCoaster(1);
        addBall(G.w, 36, 685, 0, 2000);
        for (let i = 0; i < 5; i++) tick(G);
        addBall(G.w, 36, 650, 0, 2200);
        for (let i = 0; i < 40; i++) tick(G);
        t.equal(G.f.orbits, 2, 'two concurrent balls record 2 orbits');
        t.equal(G.mode.progress, 2, 'two concurrent balls earn exactly 1 lap each (2 total, no global cooldown)');
      }

      // 6. Later-round Boil ramp drop retains its explicit 2-lap bonus (coasterBoilDouble in Round 3+)
      {
        const G = setupCoaster(1, 3);
        G.f.springTemp = 143; G.f.boilUntil = G.t + 20;
        const b = addBall(G.w, 200, 500, 0, 0);
        G.w.events.push({ t: 'roll', sw: T.sw.rampMade, dir: 1, speed: 1200, ball: b.id, x: 200, y: 700 });
        tick(G);
        t.equal(G.mode.progress, 2, 'Round 3+ Boil ramp drop preserves explicit 2-lap bonus');
      }
    },
  },
  {
    name: 'W1-S2-03 hosted portal handshake, untrusted/malformed rejection, Title/Pause/Records open, inert pause & focus return, and all eligible/ineligible Share Score finish paths (desktop & mobile)',
    url: 'index.html?tier=2d',
    async run(t) {
      const p = t.page;
      const mobile = t.viewport === 'mobile';
      const gameUrl = p.url();
      const hostUrl = t.origin + '/play/pinball/';
      const externalReqs = [];
      p.on('request', (req) => {
        const u = req.url();
        if (/^https?:\/\//i.test(u) && !u.startsWith(t.origin)) externalReqs.push(u);
        if (/\/scores\b/i.test(u) && req.resourceType() !== 'document') externalReqs.push(u);
      });

      await p.route(hostUrl, (r) => r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:100vw;height:100dvh;display:block}</style>
<script>
window.inbox = [];
addEventListener('message', (e) => {
  const f = document.querySelector('#g');
  if (e.source === f.contentWindow && e.origin === location.origin) window.inbox.push({ origin: e.origin, data: e.data });
});
</script>
<iframe id="g" title="Pinball" src="${gameUrl}"></iframe>
<iframe id="other" title="Other" srcdoc="<script>addEventListener('message',()=>{})</script>" style="display:none"></iframe>`,
      }));
      await p.goto(hostUrl);
      const f = p.frames().find((fr) => fr.url() === gameUrl);
      await f.waitForFunction(() => window.__game?.isIdle());

      // 1. Exactly one startup hello sent to location.origin; no hosted buttons before ready
      await p.waitForFunction(() => window.inbox.length >= 1);
      const hellos = await p.evaluate(() => window.inbox.map((m) => m.data));
      t.equal(hellos, [{ channel: 'hsg-scores-v1', game: 'pinball', type: 'hello' }], 'exactly one startup hello with exact channel/game');
      t.equal(await f.locator('#b-high-scores').count(), 0, 'High Scores hidden before ready');

      // 2. Reject malformed, wrong-channel, wrong-game, wrong-source (sibling iframe & self), wrong-origin messages
      await p.evaluate(() => {
        const gw = document.querySelector('#g').contentWindow;
        const bad = [
          null, 'ready', [], { channel: 'other', game: 'pinball', type: 'ready' },
          { channel: 'hsg-scores-v1', game: 'trivia', type: 'ready' },
          { channel: 'hsg-scores-v1', game: 'pinball', type: 'unknown' },
          { channel: 'hsg-scores-v1', game: 'pinball', type: 'closed' },
        ];
        for (const m of bad) gw.postMessage(m, location.origin);
      });
      await f.evaluate(() => {
        window.postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type: 'ready' }, location.origin);
        window.dispatchEvent(new MessageEvent('message', { data: { channel: 'hsg-scores-v1', game: 'pinball', type: 'ready' }, origin: 'https://evil.example', source: window.parent }));
      });
      await t.waitFrames(4);
      t.equal(await f.locator('#b-high-scores').count(), 0, 'untrusted/malformed/wrong-origin ready ignored');

      // 3. Valid ready sent TWICE -> single #b-high-scores button, no duplicate
      const sendParent = (type) => p.evaluate((type) => {
        document.querySelector('#g').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type }, location.origin);
      }, type);
      await sendParent('ready');
      await sendParent('ready');
      await f.waitForSelector('#b-high-scores');
      t.equal(await f.locator('#b-high-scores').count(), 1, 'duplicate ready mounts exactly one High Scores button');

      // 4. Open High Scores from Title -> sends open once, sets inert, blocks duplicate open/keys, ignores wrong closed, valid closed restores exact focus
      await f.locator('#b-high-scores').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'open').length === 1);
      const open1 = await p.evaluate(() => window.inbox.filter((m) => m.data.type === 'open')[0].data);
      t.equal(open1, { channel: 'hsg-scores-v1', game: 'pinball', type: 'open', board: 'table', dimensions: { balls: '3', difficulty: 'standard' } }, 'Title open sends exact table dimensions');
      t.expect(await f.locator('#screens').evaluate((el) => el.inert), 'screens inert while hosted dialog open');
      // Try keyboard Escape and untrusted closed while open -> stays open & inert
      await p.keyboard.press('Escape');
      await f.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', { data: { channel: 'hsg-scores-v1', game: 'pinball', type: 'closed' }, origin: 'https://evil.example', source: window.parent }));
      });
      t.expect(await f.locator('#screens').evaluate((el) => el.inert), 'untrusted closed and Escape do not dismiss hosted dialog');
      // Valid closed restores focus to #b-high-scores
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-high-scores');

      // 5. Pause & Records also offer High Scores; play stays paused and frozen while open, focus returns on closed
      await f.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
        g.newGame({ balls: 3, difficulty: 'standard', seed: 1 });
        g.act('plunge', 0.85);
        g.step(20);
        g.scene('pause');
      });
      await f.waitForSelector('#b-high-scores');
      const tickBefore = await f.evaluate(() => window.__game.getState().time);
      await f.locator('#b-high-scores').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'open').length === 2);
      await p.keyboard.press('KeyZ');
      await p.keyboard.press('Space');
      await t.waitFrames(6);
      const duringOpen = await f.evaluate(() => ({ time: window.__game.getState().time, paused: window.__game.getState().paused, screen: window.__game.getState().screen }));
      t.equal(duringOpen.time, tickBefore, 'paused game clock stays frozen while hosted board is open');
      t.expect(duringOpen.paused && duringOpen.screen === 'pause', 'game stays paused behind hosted dialog');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-high-scores');
      t.expect((await f.evaluate(() => window.__game.getState().paused)), 'closing hosted dialog keeps game paused without resuming');

      // 5b. Records also offers High Scores and returns focus on closed
      await f.evaluate(() => window.__game.scene('title'));
      await f.waitForSelector('#b-records');
      await f.locator('#b-records').click();
      await f.waitForSelector('#r-h');
      await f.waitForSelector('#b-high-scores');
      await f.locator('#b-high-scores').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'open').length === 3);
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-high-scores');
      t.equal(await f.locator('#b-share-score').count(), 0, 'demo/menu never offers Share Score');

      // 6. Eligible ordinary non-qualifier (including 0-point boundary!) & 999,999,999 & out-of-bounds & Practice exclusions
      const finishRun = async ({ balls = 3, difficulty = 'standard', score = 12345, practice = false, daily = null, finishDay = null, tilted = false }) => {
        await f.evaluate(({ balls, difficulty, score, practice, daily, finishDay, tilted }) => {
          const g = window.__game;
          g.applySettings({ tier: '2d', tipsSeen: true, sound: false, practice, balls, difficulty });
          if (daily) { g.setToday(daily); g.startDaily(); }
          else g.newGame({ balls, difficulty, practice, seed: 1 });
          g.pause(); g.step(20); g.overDelay = 0;
          g.setState({ player: { ball: balls, ballsPerGame: balls, score, tilted }, ball: { saveUntil: 0 } });
          if (finishDay) g.setToday(finishDay);
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        }, { balls, difficulty, score, practice, daily, finishDay, tilted });
      };

      // 6a. Practice game -> NEVER offers Share Score (tilted bypasses endless practice ball-save to reach Game Over)
      await finishRun({ balls: 3, difficulty: 'standard', score: 500000, practice: true, tilted: true });
      await f.waitForSelector('#o-h');
      t.equal(await f.locator('#b-share-score').count(), 0, 'Practice finish never offers Share Score');

      // 6b. 0-point ranked non-qualifier -> eligible (min=0 in boards/pinball.json)
      await finishRun({ balls: 3, difficulty: 'easy', score: 0 });
      await f.waitForSelector('#o-h');
      await f.waitForSelector('#b-share-score');
      await f.locator('#b-share-score').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'share').length === 1);
      const share0 = await p.evaluate(() => window.inbox.filter((m) => m.data.type === 'share')[0].data);
      t.equal(Object.keys(share0).sort(), ['board', 'channel', 'dimensions', 'game', 'runId', 'type', 'value'], 'share packet contains exact allowlisted keys only');
      t.equal(share0, { channel: 'hsg-scores-v1', game: 'pinball', type: 'share', board: 'table', dimensions: { balls: '3', difficulty: 'easy' }, value: 0, runId: share0.runId }, '0-point easy 3-ball ordinary finish shares accurately');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-share-score');
      // Change Settings mid-card, retry Share Score -> SAME runId and ORIGINAL rules (easy, 3 balls)!
      await f.evaluate(() => window.__game.applySettings({ balls: 5, difficulty: 'expert' }));
      await f.locator('#b-share-score').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'share').length === 2);
      const share0Retry = await p.evaluate(() => window.inbox.filter((m) => m.data.type === 'share')[1].data);
      t.equal(share0Retry, share0, 'retry after Settings change reuses exact runId and original division');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert);

      // 6c. New game with IDENTICAL score (0) -> DISTINCT runId!
      await finishRun({ balls: 3, difficulty: 'easy', score: 0 });
      await f.waitForSelector('#b-share-score');
      await f.locator('#b-share-score').click();
      await p.waitForFunction(() => window.inbox.filter((m) => m.data.type === 'share').length === 3);
      const share0New = await p.evaluate(() => window.inbox.filter((m) => m.data.type === 'share')[2].data);
      t.expect(share0New.runId !== share0.runId, 'distinct finish with equal score gets distinct runId');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert);

      // 6d. Remaining table divisions (3/5 x easy/standard/expert) all emit exact string dimensions
      let shareCount = 3;
      for (const [balls, difficulty] of [[3, 'standard'], [3, 'expert'], [5, 'easy'], [5, 'standard']]) {
        await finishRun({ balls, difficulty, score: 1200 });
        await f.waitForSelector('#o-h');
        await f.waitForSelector('#b-share-score');
        await f.locator('#b-share-score').click();
        shareCount++;
        await p.waitForFunction((n) => window.inbox.filter((m) => m.data.type === 'share').length === n, shareCount);
        const s = await p.evaluate((n) => window.inbox.filter((m) => m.data.type === 'share')[n - 1].data, shareCount);
        t.equal(s.dimensions, { balls: String(balls), difficulty }, `${balls}-ball ${difficulty} emits exact string dimensions`);
        await sendParent('closed');
        await f.waitForFunction(() => !document.querySelector('#screens').inert);
      }

      // 6e. 5-ball Expert qualifier (999,999,999 max bound) -> Entry + Scores share same runId across local tab switches
      await finishRun({ balls: 5, difficulty: 'expert', score: 999999999 });
      await f.waitForSelector('#b-ok');
      await f.waitForSelector('#b-share-score');
      await f.locator('#b-share-score').click();
      shareCount++;
      await p.waitForFunction((n) => window.inbox.filter((m) => m.data.type === 'share').length === n, shareCount);
      const shareMax = await p.evaluate((n) => window.inbox.filter((m) => m.data.type === 'share')[n - 1].data, shareCount);
      t.equal(shareMax, { channel: 'hsg-scores-v1', game: 'pinball', type: 'share', board: 'table', dimensions: { balls: '5', difficulty: 'expert' }, value: 999999999, runId: shareMax.runId }, '999,999,999 max bound 5-ball expert shares on Entry');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert);
      await f.locator('#b-ok').click();
      await f.waitForSelector('#hs-h');
      await f.locator('[data-balls="3"]').click();
      await f.locator('[data-diff="easy"]').click();
      await f.locator('#b-share-score').click();
      shareCount++;
      await p.waitForFunction((n) => window.inbox.filter((m) => m.data.type === 'share').length === n, shareCount);
      const shareMaxAfterTabs = await p.evaluate((n) => window.inbox.filter((m) => m.data.type === 'share')[n - 1].data, shareCount);
      t.equal(shareMaxAfterTabs, shareMax, 'switching local score tabs after initials preserves exact final board and runId');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert);

      // 6f. Out-of-range (>999,999,999), negative (-1), and non-integer (123.5) scores rejected (Share Score hidden)
      for (const badScore of [1000000000, -1, 123.5]) {
        await finishRun({ balls: 3, difficulty: 'standard', score: badScore });
        await f.waitForSelector('#o-h, #b-ok');
        t.equal(await f.locator('#b-share-score').count(), 0, `invalid score ${badScore} hides Share Score`);
        if (await f.locator('#b-skip-entry').count()) {
          await f.locator('#b-skip-entry').click();
          await f.waitForSelector('#hs-h');
          t.equal(await f.locator('#b-share-score').count(), 0, `invalid score ${badScore} stays hidden on Scores`);
        }
      }

      // 6g. Overnight Daily (dealt 2026-12-12, finished 2026-12-13) -> sends ONLY { date: '2026-12-12' }
      await finishRun({ balls: 3, difficulty: 'standard', score: 42000, daily: '2026-12-12', finishDay: '2026-12-13' });
      await f.waitForSelector('#o-h, #b-ok');
      await f.waitForSelector('#b-share-score');
      await f.locator('#b-share-score').click();
      shareCount++;
      await p.waitForFunction((n) => window.inbox.filter((m) => m.data.type === 'share').length === n, shareCount);
      const shareDaily = await p.evaluate((n) => window.inbox.filter((m) => m.data.type === 'share')[n - 1].data, shareCount);
      t.equal(shareDaily, { channel: 'hsg-scores-v1', game: 'pinball', type: 'share', board: 'daily', dimensions: { date: '2026-12-12' }, value: 42000, runId: shareDaily.runId }, 'overnight Daily shares original dealt date with no extra dimensions');
      await sendParent('closed');
      await f.waitForFunction(() => !document.querySelector('#screens').inert);

      // 7. Zero external network requests from game code
      t.equal(externalReqs, [], 'zero runtime network calls issued by game code');
      if (mobile) {
        const rect = await f.locator('#b-share-score').boundingBox();
        t.expect(rect && rect.height >= 44 && rect.width >= 44, 'mobile Share Score touch target >= 44x44 CSS px');
      }
    },
  },
  {
    name: 'W1-S2-03 late ready on 320px guarded mobile at 130% type, cross-tab storage rebuild while hosted viewer open, and two-tab stale Daily finish',
    url: 'index.html?tier=2d',
    reducedMotion: true,
    async run(t) {
      const p = t.page, mobile = t.viewport === 'mobile', url = p.url(), host = t.origin + '/play/pinball/';
      if (mobile) await p.setViewportSize({ width: 320, height: 568 });
      const msg = { channel: 'hsg-scores-v1', game: 'pinball' };
      const wire = (type) => p.evaluate((o) => document.querySelector('iframe').contentWindow.postMessage(o, location.origin), { ...msg, type });
      await p.route(host, (r) => r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:100vw;height:100dvh;display:block}</style><script>window.inbox=[];addEventListener('message',e=>{if(e.source===document.querySelector('iframe').contentWindow&&e.origin===location.origin&&e.data?.channel==='hsg-scores-v1')inbox.push(e.data)})</script><iframe title="Pinball" src="${url}"></iframe><dialog><button>Close</button></dialog>`,
      }));
      await p.goto(host);
      const f = p.frames().find((fr) => fr.url() === url);
      await f.waitForFunction(() => window.__game?.isIdle());
      const title = '#b-high-scores', share = '#b-share-score';
      const use = async (sel) => {
        const btn = f.locator(sel);
        await btn.scrollIntoViewIfNeeded({ timeout: 3200 });
        if (mobile) await btn.tap({ timeout: 3200 }); else await btn.press('Enter', { timeout: 3200 });
      };
      const peek = async (name, sel) => {
        const btn = f.locator(sel);
        await btn.scrollIntoViewIfNeeded({ timeout: 3200 });
        await t.waitFrames(4);
        const rect = await btn.boundingBox();
        const { width, height } = p.viewportSize(), guard = mobile ? 32 : 0;
        const info = await f.evaluate(() => { const d = document.querySelector('.screen'); return { width: d.clientWidth, content: d.scrollWidth }; });
        t.expect(rect.x >= guard - 0.5 && rect.x + rect.width <= width - guard + 0.5 && rect.y >= 0 && rect.y + rect.height <= height + 0.5 && rect.width >= 44 && rect.height >= 44, `${name} bounds ${JSON.stringify(rect)}`);
        t.expect(info.content <= info.width + 1, `${name} zero horizontal overflow ${JSON.stringify(info)}`);
      };
      const open = async (sel, n) => {
        await use(sel);
        await p.waitForFunction((n) => inbox.length > n, n, { timeout: 3000 });
        return p.evaluate((n) => { document.querySelector('dialog').showModal(); return inbox[n]; }, n);
      };
      const close = async (sel) => {
        await p.evaluate(() => document.querySelector('dialog').close());
        await wire('closed');
        await f.waitForFunction((id) => document.activeElement === document.querySelector(id), sel, { timeout: 3500 });
        t.expect(!(await f.locator('#screens').evaluate((el) => el.inert)), 'restored input after closed');
      };

      // 1. Late ready arriving AFTER Entry is visible at 320px Android guard + 130% textScale
      await f.evaluate((m) => {
        const g = window.__game;
        if (m) g.backGuard({ android: true });
        g.applySettings({ tier: '2d', textScale: m ? 1.3 : 1, tipsSeen: true, practice: false, balls: 5, difficulty: 'expert' });
        g.newGame({ balls: 5, difficulty: 'expert' }); g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 5, score: 8250000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      }, mobile);
      await f.waitForSelector('#b-ok', { timeout: 4200 });
      t.equal(await f.locator(share).count(), 0, 'no Share Score before late ready');
      await wire('ready'); await wire('ready');
      await f.waitForSelector(share, { timeout: 4200 });
      await peek('late-entry', share);
      const first = await open(share, 1);
      const expected = await f.evaluate(() => window.__game.getState().player.score);
      t.equal(first, { ...msg, type: 'share', board: 'table', dimensions: { balls: '5', difficulty: 'expert' }, value: expected, runId: first.runId }, 'late ready shares dealt rules');
      await close(share);
      await use('#b-ok');
      await f.waitForSelector('#hs-h', { timeout: 4000 });
      await peek('late-record', share);
      t.equal(await open(share, 2), first, 'same result and runId after local initials save');
      await close(share);
      await use('#b-back');
      await f.waitForSelector(title, { timeout: 4000 });
      await peek('late-title', title);
      t.equal((await open(title, 3)).type, 'open', 'Title opens public boards');
      // Cross-tab storage update rebuilds Title while hosted viewer is open -> stays inert & restores focus on closed
      await p.evaluate(() => { const k = 'hsg-pinball:settings'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), difficulty: 'easy' })); });
      await f.waitForSelector('[data-tdiff="easy"][aria-pressed="true"]', { timeout: 5000 });
      t.expect(await f.locator('#screens').evaluate((el) => el.inert), 'Title stays inert after storage rebuild while hosted dialog open');
      await close(title);
      t.equal(await p.evaluate(() => inbox.map((x) => x.type)), ['hello', 'share', 'share', 'open'], 'exact portal message ledger');

      // 2. Two-tab stale Daily finish across midnight (desktop only to keep runtime lean)
      if (!mobile) {
        const tabB = await p.context().newPage();
        try {
          await tabB.goto(url);
          await tabB.waitForFunction(() => window.__game?.isIdle());
          await tabB.evaluate(() => { localStorage.clear(); addEventListener('storage', (e) => e.stopImmediatePropagation(), true); });
          const startD = (pg) => pg.evaluate(() => { const g = window.__game; g.applySettings({ tier: '2d', tipsSeen: true, sound: false }); g.setToday('2026-12-12'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0; });
          await startD(tabB);
          await startD(f);
          // Tab A (in portal) finishes higher on 2026-12-12
          await f.evaluate(() => { const g = window.__game; g.setToday('2026-12-12'); g.setState({ player: { ball: 3, score: 67500 }, ball: { saveUntil: 0 } }); g.act('placeBall', 242, 60, 0, -1500); g.step(400); });
          await f.waitForSelector('#o-h, #b-ok');
          const aShare = await open(share, 4);
          t.equal(aShare, { ...msg, type: 'share', board: 'daily', dimensions: { date: '2026-12-12' }, value: 67500, runId: aShare.runId }, 'Tab A Daily share uses dealt date');
          await close(share);
          const aRetry = await open(share, 5);
          t.equal(aRetry, aShare, 'Tab A retry reuses exact runId');
          await close(share);
          // Tab B finishes lower AFTER midnight on 2026-12-13
          await tabB.evaluate(() => { const g = window.__game; g.setToday('2026-12-13'); g.setState({ player: { ball: 3, score: 12000 }, ball: { saveUntil: 0 } }); g.act('placeBall', 242, 60, 0, -1500); g.step(400); });
          await tabB.waitForSelector('#o-h', { timeout: 8000 });
          const resB = await tabB.evaluate(() => {
            const g = window.__game, pr = g.progress();
            return { days: pr.daily.days, longest: pr.daily.longest, earned: pr.stats.earned.daily, notice: document.querySelector('#screens').textContent.includes('Daily Soak') };
          });
          t.equal(resB.days['2026-12-12'].best, 67500, 'stale tab preserves higher 2026-12-12 best');
          t.equal(resB.days['2026-12-12'].plays, 2, 'both legitimate finishes count on dealt date');
          t.expect(!resB.days['2026-12-13'], 'no fabricated 2026-12-13 row');
          t.equal(resB.longest, 1, 'repeat same-day play does not add streak day');
          t.equal(resB.earned, '2026-12-12', 'Daily Soak retains first award date');
          t.expect(!resB.notice, 'stale second finish does not re-award Daily Soak');
        } finally { await tabB.close(); }
      }
    },
  },
  {
    name: 'W1-S2-03 standalone HTTP hides hosted actions while direct www.hsargames.com/g/pinball/ shows user-activated /scores/?game=pinball link only',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      // 1. Standalone localhost HTTP (not embedded, not www.hsargames.com/g/pinball/)
      t.equal(await p.locator('#b-high-scores').count(), 0, 'standalone localhost hides Public High Scores');
      t.equal(await p.locator('#b-share-score').count(), 0, 'standalone localhost hides Share Score');
      await p.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
        g.newGame({ balls: 3, difficulty: 'standard', seed: 1 });
        g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 3, score: 42000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      });
      await p.waitForSelector('#o-h');
      t.equal(await p.locator('#b-share-score').count(), 0, 'standalone localhost finish hides Share Score');

      // 2. Direct production path https://www.hsargames.com/g/pinball/ (intercepted locally, zero real network)
      const html = await p.evaluate(() => fetch(location.href).then((r) => r.text()));
      const artJs = await p.evaluate(() => fetch(new URL('assets/art.js', location.href)).then((r) => r.text()));
      const directUrl = 'https://www.hsargames.com/g/pinball/?tier=2d';
      await p.route('https://www.hsargames.com/**', (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/g/pinball/' || u.pathname === '/g/pinball/index.html') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
        if (u.pathname.endsWith('/assets/art.js')) return r.fulfill({ contentType: 'text/javascript', body: artJs });
        return r.abort();
      });
      await p.goto(directUrl);
      await p.waitForFunction(() => window.__game?.isIdle());
      const link = p.locator('a#b-high-scores');
      t.equal(await link.count(), 1, 'direct www.hsargames.com/g/pinball/ renders user-activated Public High Scores link');
      t.equal(await link.getAttribute('href'), '/scores/?game=pinball', 'direct link points to /scores/?game=pinball');
      // Finish a game on direct path -> NO Share Score (sharing is hosted-player-only)
      await p.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
        g.newGame({ balls: 3, difficulty: 'standard', seed: 1 });
        g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 3, score: 42000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      });
      await p.waitForSelector('#o-h');
      t.equal(await p.locator('#b-share-score').count(), 0, 'direct hosted path without player hides Share Score');
    },
  },
  {
    name: 'W1-S2-03 offline file:// hides hosted controls and keeps local play and scoring intact',
    url: 'index.html?tier=2d',
    fileUrl: true,
    viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      t.expect(p.url().startsWith('file:'), 'loaded over file:// protocol: ' + p.url());
      t.equal(await p.locator('#b-high-scores').count(), 0, 'file:// hides Public High Scores');
      t.equal(await p.locator('#b-share-score').count(), 0, 'file:// hides Share Score');
      await p.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
        g.newGame({ balls: 3, difficulty: 'standard', seed: 1 });
        g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 3, score: 50000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      });
      await p.waitForSelector('#o-h');
      t.equal(await p.locator('#b-share-score').count(), 0, 'file:// finish hides Share Score');
      t.expect(await p.locator('.big-score').textContent() === '50,000', 'file:// local Game Over score renders cleanly');
    },
  },
];
