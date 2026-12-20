// Pipeline wave 2, batch W2-B01:
//   W1-S1-04 opening skill-lane banner/announcement synchronization across early flips (including pre-route & reversals)
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, laneChange, tick } from '../src/js/sim/rules.js';
import { SKILL_LANES } from '../src/js/sim/physics.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';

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
];
