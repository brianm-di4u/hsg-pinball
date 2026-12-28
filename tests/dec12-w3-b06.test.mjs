// Dec 12 Wave 3, Batch W3-B06: WF-5 ui_mograph (W5-S4-04 opportunity DMD/callout/#live retirement,
// W5-S5-04 static non-color plunger release-band cue, W5-S3-05 Arlington reading order & arch clearance).
import fs from 'node:fs';
import path from 'node:path';
import { DMD, DW, DH } from '../src/js/ui/dmd.js';

const saveShot = async (t, tag) => {
  const dir = process.env.W3_B06_SHOT_DIR || '';
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, `${t.viewport}-${tag}.png`) });
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S4-04 (Node)
  {
    name: 'W5-S4-04 (opportunity-message-retires-together) Node: DMD.push/prune/frame enforce live-state guards on active and queued scene/opportunity cues across Full and Reduced motion while preserving awards and new opportunities',
    node: true,
    async run(t) {
      for (const reduced of [false, true]) {
        const tag = reduced ? 'reduced' : 'full';
        const d = new DMD();
        let activeMode = 'derby';
        let activeMb = 'arlington';
        let jpLit = true;
        const keep = (c) => {
          if (!c) return false;
          const a = c.anim, k = typeof a === 'string' ? a : a && a.kind;
          if (k === 'mode') return activeMode === (a && a.id);
          if (k === 'multiball') {
            const id = (a && typeof a === 'object' && a.id) || (c.text && c.text.startsWith('ARLINGTON') ? 'arlington' : 'soak');
            return activeMb === id;
          }
          if (k === 'wizard') return activeMb === 'valley';
          if (c.text === 'JACKPOT IS LIT') return activeMb === 'arlington' && jpLit;
          return true;
        };

        // 1. Active mode intro expires from live state before timer -> frame(..., keep) immediately clears it to base
        d.push({ text: 'DERBY DAY', sub: 'RAMPS, ORBITS', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'derby' } }, keep);
        let baseDraws = 0;
        d.frame(1000, () => { baseDraws++; }, reduced, keep);
        t.equal([d.cur && d.cur.text, baseDraws], ['DERBY DAY', 0], `${tag}: active Derby intro renders while mode is live`);
        activeMode = null;
        d.frame(1100, () => { baseDraws++; }, reduced, keep);
        t.equal([d.cur, d.queue.length, baseDraws], [null, 0, 1], `${tag}: ending Derby clears DMD immediately in frame()`);

        // 2. Queued opportunity cue retired BEFORE dequeue when preceding award expires -> never resurfaces; award stays!
        const d2 = new DMD();
        activeMb = 'arlington'; jpLit = true;
        d2.push({ text: 'JACKPOT', sub: '100,000', ms: 1000, prio: 3, anim: 'jackpot', cause: 'same' }, keep);
        d2.push({ text: 'ARLINGTON MULTIBALL', sub: 'RAMP JACKPOTS', ms: 2600, prio: 3, anim: 'multiball', keepPeer: true, cause: 'same' }, keep);
        d2.push({ text: 'JACKPOT IS LIT', sub: 'SHOOT THE RAMP', ms: 1200, prio: 2 }, keep);
        d2.frame(2000, () => {}, reduced, keep);
        t.equal(d2.cur && d2.cur.text, 'JACKPOT', `${tag}: earned JACKPOT award is displayed first`);
        t.equal(d2.queue.map((q) => q.text), ['ARLINGTON MULTIBALL', 'JACKPOT IS LIT'], `${tag}: both ARLINGTON MULTIBALL and JACKPOT IS LIT queued behind JACKPOT`);
        // Arlington ends before JACKPOT finishes -> award stays up, stale queued cues vanish and never dequeue
        activeMb = null; jpLit = false;
        d2.frame(2500, () => {}, reduced, keep);
        t.equal([d2.cur && d2.cur.text, d2.queue.length], ['JACKPOT', 0], `${tag}: earned JACKPOT survives while spent queued opportunity cues purge`);
        let base2 = 0;
        d2.frame(3200, () => { base2++; }, reduced, keep);
        t.equal([d2.cur, base2], [null, 1], `${tag}: after JACKPOT expires, retired opportunity never dequeues`);

        // 3. Stale cue sitting in queue fails keepFn right at dequeue instant (state changed between frames)
        const d3 = new DMD();
        activeMode = 'raid';
        d3.push({ text: 'SUPER JACKPOT', sub: '250,000', ms: 500, prio: 3, anim: 'jackpot' });
        d3.queue.push({ text: 'RAID! 1967', sub: 'HIT 3 LIT TARGETS', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'raid' }, start: null });
        d3.frame(4000, () => {}, reduced, keep);
        t.equal(d3.cur && d3.cur.text, 'SUPER JACKPOT', `${tag}: award active before expiry`);
        activeMode = null;
        let base3 = 0;
        d3.frame(4600, () => { base3++; }, reduced, keep);
        t.equal([d3.cur, d3.queue.length, base3], [null, 0, 1], `${tag}: expired Raid intro skipped on dequeue and falls back to base`);

        // 4. DMD.push supersedes same-family queued scene intro and rejects already-stale pushes; prune returns boolean
        const d4 = new DMD();
        activeMode = 'soak';
        d4.push({ text: 'DERBY DAY', sub: 'GO', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'derby' } }, keep);
        t.equal(d4.cur, null, `${tag}: push(..., keep) rejects already-stale mode intro`);
        d4.push({ text: 'BATHHOUSE SOAK', sub: 'HIT 3', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'soak' } }, keep);
        t.equal(d4.cur && d4.cur.text, 'BATHHOUSE SOAK', `${tag}: live Soak intro accepted`);
        // Queue another mode intro manually, then push a new mode intro -> old queued mode intro superseded
        d4.queue.push({ text: 'DERBY DAY', sub: 'GO', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'derby' }, start: null });
        activeMode = 'tower';
        d4.push({ text: 'TOWER CLIMB', sub: 'RAMP', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'tower' } }, keep);
        t.equal([d4.cur && d4.cur.text, d4.queue.length], ['TOWER CLIMB', 0], `${tag}: genuine new mode intro announces and supersedes old queued mode`);
        const droppedFalse = d4.prune(keep);
        t.equal(droppedFalse, false, `${tag}: prune() returns false when cur stays valid`);
        activeMode = null;
        const droppedTrue = d4.prune(keep);
        t.equal([droppedTrue, d4.cur], [true, null], `${tag}: prune() returns true when cur is retired`);
        t.equal(d4.buf.length, DW * DH, `${tag}: DMD buffer size intact`);
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W5-S4-04 (Browser)
  {
    name: 'W5-S4-04 (opportunity-message-retires-together) live browser: retired/replaced mode and multiball intros clear together across DMD, #callout, and #live (including after Pause and on later dequeue) in Full and Reduced motion',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const readAll = () => t.page.evaluate(() => {
        const co = document.getElementById('callout');
        return {
          s: window.__game.getState(),
          coHidden: co.hidden || getComputedStyle(co).display === 'none',
          coExiting: co.classList.contains('exiting'),
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          modeline: document.getElementById('modeline').textContent,
          live: window.__game.liveState(),
          grid: [...document.querySelectorAll('#modegrid li')].map((li) => li.className),
        };
      });

      const runPass = async (reduced) => {
        const label = reduced ? 'reduced' : 'full';
        await t.game('applySettings', { tipsSeen: true, callouts: true, motion: reduced ? 'reduced' : 'full' });
        await t.page.evaluate(() => { window.__game.readyMs = 0; });
        await t.game('newGame', { seed: 41, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 20000);
        await t.game('step', 30);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 0 } });
          g.act('clearBalls');
          g.act('addBall', 250, 500, 0, 0);
          g.act('dmdClear');
          g.step(0);
        });

        // A. Active mode intro (Derby Day) -> Pause -> Resume -> endMode(false) retires DMD, #callout, and #live TOGETHER immediately
        await t.game('act', 'mode', 1);   // Derby Day
        await t.game('act', 'clock', 20100);
        await t.game('step', 2);
        const derbyOn = await readAll();
        t.equal(derbyOn.s.dmd.text, 'DERBY DAY', `${label}: Derby Day intro active on DMD`);
        if (t.viewport === 'desktop') t.equal([derbyOn.coHidden, derbyOn.coT], [false, 'DERBY DAY'], `${label}: Derby Day active on desktop #callout`);
        t.expect(/DERBY DAY/i.test(derbyOn.live.text) || derbyOn.live.pending.some((q) => /DERBY DAY/i.test(q.text)), `${label}: Derby Day entered #live: ${JSON.stringify(derbyOn.live)}`);
        if (!reduced) await saveShot(t, 'w5-s4-04-derby-active');

        // Real Pause -> Resume cycle while Derby intro is active
        await t.game('resume');
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await t.game('pause');
        await t.game('act', 'clock', 20200);
        await t.game('step', 1);
        const afterResume = await readAll();
        t.equal(afterResume.s.dmd.text, 'DERBY DAY', `${label}: Derby intro still active immediately after Pause/Resume while mode is live`);

        // End Derby while intro is still active (no mode-over callout via setState({ mode: null }) to isolate pure retirement without preemption!)
        await t.game('setState', { mode: null });
        await t.game('act', 'clock', 20300);
        await t.game('step', 1);
        const derbyGone = await readAll();
        t.expect(derbyGone.s.dmd.text !== 'DERBY DAY' && !derbyGone.s.dmd.queue.includes('DERBY DAY'),
          `${label}: ending Derby immediately clears DERBY DAY from DMD & queue: ${JSON.stringify(derbyGone.s.dmd)}`);
        if (t.viewport === 'desktop') {
          t.equal([derbyGone.coHidden, derbyGone.coExiting, derbyGone.coT], [true, false, ''],
            `${label}: ending Derby immediately hides #callout with zero stale text or exit lag: ${JSON.stringify({ h: derbyGone.coHidden, ex: derbyGone.coExiting, t: derbyGone.coT })}`);
        }
        t.expect(!/DERBY DAY/i.test(derbyGone.live.text) && !derbyGone.live.pending.some((q) => /DERBY DAY/i.test(q.text)),
          `${label}: ending Derby clears DERBY DAY from active and pending #live: ${JSON.stringify(derbyGone.live)}`);
        t.expect(derbyGone.modeline.length > 0 && derbyGone.grid.length === 6, `${label}: persistent #modeline and 6 #modegrid marks remain available`);
        if (!reduced) await saveShot(t, 'w5-s4-04-derby-retired');

        // B. Genuinely new opportunity (Arlington Multiball) still announces cleanly, and queued JACKPOT IS LIT retires before dequeue when jackpot is collected!
        await t.game('act', 'multiball', 'arlington');
        await t.game('act', 'clock', 21000);
        await t.game('step', 2);
        const arlOn = await readAll();
        t.equal(arlOn.s.dmd.text, 'ARLINGTON MULTIBALL', `${label}: genuine new Arlington Multiball announces on DMD`);
        if (t.viewport === 'desktop') t.equal([arlOn.coHidden, arlOn.coT], [false, 'ARLINGTON MULTIBALL'], `${label}: desktop #callout announces Arlington`);

        // Collect ramp jackpot (sets jackpotLit=false, pushes prio-3 JACKPOT), re-light via orbitTop (queues prio-2 JACKPOT IS LIT behind JACKPOT), then collect ramp again -> JACKPOT award stays, queued JACKPOT IS LIT is purged and never dequeues!
        await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
        await t.game('act', 'switch', 'rampMade');
        await t.game('act', 'clock', 21100);
        await t.game('step', 1);
        await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
        await t.game('act', 'switch', 'orbitTop');
        await t.game('act', 'clock', 21150);
        await t.game('step', 1);
        const queuedJp = await readAll();
        t.equal(queuedJp.s.dmd.text, 'JACKPOT', `${label}: JACKPOT award is active`);
        t.expect(queuedJp.s.dmd.queue.includes('JACKPOT IS LIT'), `${label}: JACKPOT IS LIT is queued behind JACKPOT: ${JSON.stringify(queuedJp.s.dmd)}`);
        // Spend the lit jackpot immediately on the ramp while JACKPOT is still up
        await t.game('setState', { ball: { combo: 0, lastMajor: { t: -10, side: '' } } });
        await t.game('act', 'switch', 'rampMade');
        await t.game('act', 'clock', 21200);
        await t.game('step', 1);
        const spentJp = await readAll();
        t.equal(spentJp.s.dmd.text, 'JACKPOT', `${label}: valid new JACKPOT award remains active`);
        t.equal(spentJp.s.dmd.queue.includes('JACKPOT IS LIT'), false, `${label}: spent JACKPOT IS LIT immediately purged from dmd.queue`);
        t.equal(spentJp.live.pending.some((q) => /JACKPOT IS LIT/i.test(q.text)), false, `${label}: spent JACKPOT IS LIT purged from pending #live`);
        // Advance clock past JACKPOT expiry -> retired JACKPOT IS LIT must NEVER dequeue!
        await t.game('act', 'clock', 24000);
        await t.game('step', 1);
        const afterDeq = await readAll();
        t.equal(afterDeq.s.dmd.text, null, `${label}: after JACKPOT expires, retired JACKPOT IS LIT never dequeues (got ${afterDeq.s.dmd.text})`);
        t.equal(afterDeq.s.dmd.line, 'ORBIT LIGHTS JP', `${label}: live actionable Arlington status remains available on DMD base`);

        // C. Multiball ending (real drain down to 1 ball) while ARLINGTON MULTIBALL intro is active retires it together across DMD, #callout, and #live
        await t.game('act', 'multiball', 'arlington');
        await t.game('act', 'clock', 25000);
        await t.game('step', 2);
        t.equal((await readAll()).s.dmd.text, 'ARLINGTON MULTIBALL', `${label}: fresh Arlington intro up`);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.act('clearBalls');
          g.act('addBall', 250, 500, 0, 0);
          g.act('addBall', 242, 60, 0, -1500);
          g.setState({ ball: { saveUntil: 0 } });
        });
        await t.game('act', 'clock', 25100);
        for (let k = 0; k < 20 && (await t.state()).mb; k++) await t.game('step', 4);
        await t.game('step', 1);
        const arlGone = await readAll();
        t.equal(arlGone.s.mb, null, `${label}: Arlington ended on real drain`);
        t.expect(arlGone.s.dmd.text !== 'ARLINGTON MULTIBALL' && !arlGone.s.dmd.queue.includes('ARLINGTON MULTIBALL'),
          `${label}: ending Arlington retires ARLINGTON MULTIBALL from DMD & queue: ${JSON.stringify(arlGone.s.dmd)}`);
        if (t.viewport === 'desktop') t.expect(arlGone.coT !== 'ARLINGTON MULTIBALL', `${label}: #callout agrees with DMD on retired Arlington: ${arlGone.coT}`);
        t.expect(!/ARLINGTON MULTIBALL/i.test(arlGone.live.text) && !arlGone.live.pending.some((q) => /ARLINGTON MULTIBALL/i.test(q.text)),
          `${label}: #live retires ARLINGTON MULTIBALL: ${JSON.stringify(arlGone.live)}`);

        // D. Replacement: active Arlington intro replaced by Valley of the Vapors -> Valley announces, zero stale Arlington anywhere
        await t.game('act', 'multiball', 'arlington');
        await t.game('act', 'clock', 26000);
        await t.game('step', 2);
        await t.game('act', 'multiball', 'valley');
        await t.game('act', 'clock', 26100);
        await t.game('step', 2);
        const valOn = await readAll();
        t.equal([valOn.s.dmd.text, valOn.s.dmd.queue.includes('ARLINGTON MULTIBALL')], ['VALLEY OF THE VAPORS', false],
          `${label}: Valley replaces Arlington cleanly on DMD`);
        if (t.viewport === 'desktop') t.equal([valOn.coHidden, valOn.coT], [false, 'VALLEY OF THE VAPORS'], `${label}: Valley replaces Arlington on #callout`);
        t.equal(valOn.live.pending.some((q) => /ARLINGTON MULTIBALL/i.test(q.text)), false, `${label}: zero stale Arlington left in #live queue`);
      };

      await runPass(false);
      await runPass(true);
      await t.page.evaluate(() => { window.__game.readyMs = null; window.__game.act('clock', null); });
    },
  },
];
