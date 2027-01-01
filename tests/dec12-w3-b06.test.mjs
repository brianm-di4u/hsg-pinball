// Dec 12 Wave 3, Batch W3-B06: WF-5 ui_mograph (W5-S4-04 opportunity DMD/callout/#live retirement,
// W5-S5-04 static non-color plunger release-band cue, W5-S3-05 Arlington reading order & arch clearance).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILL_LANES } from '../src/js/sim/physics.js';
import { DMD, DW, DH } from '../src/js/ui/dmd.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
        t.equal(afterDeq.s.dmd.line, 'JP VIA ORBIT/RESERVE', `${label}: live actionable Arlington status remains available on DMD base`);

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

  // ---------------------------------------------------------------------------------------------- W5-S5-04 (Node)
  {
    name: 'W5-S5-04 (release_band_static_non_color) Node: physical A-P-S order holds and main.css defines static non-color in-band brackets/[REL] cues with zero CSS animations (CD-WF1-04, CD-WF5-11)',
    node: true,
    async run(t) {
      // CD-WF1-04: physical order A (index 2) < P (index 1) < S (index 0), non-overlapping
      t.expect(SKILL_LANES[2][1] < SKILL_LANES[1][0] && SKILL_LANES[1][1] < SKILL_LANES[0][0],
        'SKILL_LANES preserve left-to-right physical A-P-S order: ' + JSON.stringify(SKILL_LANES));
      const css = fs.readFileSync(path.join(ROOT, 'src/styles/main.css'), 'utf8');
      t.expect(/\.btn\.launch\.ready\.in-band::before/.test(css) && /\.btn\.launch\.ready\.in-band::after/.test(css),
        'main.css defines static flanking brackets (::before/::after) on .btn.launch.ready.in-band');
      t.expect(/#gauge\.in-band::after/.test(css) && /\[REL\]/.test(css),
        'main.css defines static [REL] cue on #gauge.in-band::after');
      // CD-WF0-03: no 800/900 faux-bold weights against bundled Rokkitt 700
      t.equal([...css.matchAll(/\b(800|900)\b/g)], [], 'CD-WF0-03: main.css contains zero 800/900 faux-bold weights');
      // CD-WF5-11: no CSS animation on any .in-band rule
      const inBandBlocks = css.match(/[^{}]*\.in-band[^{}]*\{[^}]*\}/g) || [];
      t.expect(inBandBlocks.length >= 4, 'at least 4 .in-band CSS blocks exist: ' + inBandBlocks.length);
      for (const blk of inBandBlocks) {
        const anim = blk.match(/animation(?:-name)?\s*:\s*([^;]+)/i);
        t.expect(!anim || /^\s*none\s*$/i.test(anim[1]), 'CD-WF5-11: .in-band rule must never animate: ' + blk);
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W5-S5-04 (Browser)
  {
    name: 'W5-S5-04 (release_band_static_non_color) live browser: muted + Reduced motion + grayscale release-band brackets, Release word, and #gauge [REL] toggle strictly inside A/P/S bands on pointer & Space holds without animating or firing',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.evaluate(() => ['settings', 'stats', 'resume'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced', sound: false, music: false, ambience: false, callouts: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);

      const readCue = () => t.page.evaluate(() => {
        const btn = document.getElementById('b-launch');
        const lbl = btn.querySelector('.lbl');
        const gauge = document.getElementById('gauge');
        const pwr = document.getElementById('power');
        const sMarks = [...document.querySelectorAll('#skill i')];
        const gMarks = [...document.querySelectorAll('#gauge .skill i')];
        const bcs = getComputedStyle(btn);
        const bb = getComputedStyle(btn, '::before');
        const ba = getComputedStyle(btn, '::after');
        const gcs = getComputedStyle(gauge);
        const ga = getComputedStyle(gauge, '::after');
        const br = btn.getBoundingClientRect();
        const lr = lbl.getBoundingClientRect();
        const gr = gauge.getBoundingClientRect();
        const sRects = sMarks.map((m) => { const r = m.getBoundingClientRect(); return { t: m.textContent, l: +r.left.toFixed(1), r: +r.right.toFixed(1), lit: m.classList.contains('lit'), ib: m.classList.contains('in-band'), bg: getComputedStyle(m).backgroundColor, anim: getComputedStyle(m).animationName }; });
        const gRects = gMarks.map((m) => { const r = m.getBoundingClientRect(); return { t: m.textContent, l: +r.left.toFixed(1), r: +r.right.toFixed(1), lit: m.classList.contains('lit'), ib: m.classList.contains('in-band'), bg: getComputedStyle(m).backgroundColor, anim: getComputedStyle(m).animationName }; });
        const st = window.__game.getState();
        return {
          p: parseFloat(pwr.style.getPropertyValue('--p') || '0'),
          inLane: st.ball.inLane,
          skillLane: st.ball.skillLane,
          holding: st.physics.plunger.holding,
          vel: st.physics.plunger.vel,
          btnIn: btn.classList.contains('in-band'),
          gaugeIn: gauge.classList.contains('in-band'),
          lblText: lbl.textContent,
          lblOverflow: lbl.scrollWidth - lbl.clientWidth,
          lblInside: lr.left >= br.left - 0.5 && lr.right <= br.right + 0.5 && lr.top >= br.top - 0.5 && lr.bottom <= br.bottom + 0.5,
          btnW: +br.width.toFixed(1), btnH: +br.height.toFixed(1),
          btnBorder: bcs.borderTopColor,
          btnShadow: bcs.boxShadow,
          btnAnim: bcs.animationName,
          beforeContent: bb.content, beforeAnim: bb.animationName, beforeW: parseFloat(bb.width) || 0, beforeBorderW: parseFloat(bb.borderLeftWidth) || 0,
          afterContent: ba.content, afterAnim: ba.animationName, afterW: parseFloat(ba.width) || 0, afterBorderW: parseFloat(ba.borderRightWidth) || 0,
          gaugeAnim: gcs.animationName,
          gaugeAfterContent: ga.content, gaugeAfterAnim: ga.animationName, gaugeAfterW: parseFloat(ga.width) || 0,
          gaugeRight: +gr.right.toFixed(1), gaugeLeft: +gr.left.toFixed(1),
          sMarks: sRects, gMarks: gRects,
        };
      });

      // Verify A-P-S physical order and exact textContent on both #skill and #gauge (CD-WF1-04)
      const idle = await readCue();
      t.equal(idle.sMarks.map((m) => m.t), ['S', 'P', 'A'], '#skill preserves S,P,A DOM text');
      t.equal(idle.gMarks.map((m) => m.t), ['S', 'P', 'A'], '#gauge preserves S,P,A DOM text');
      t.expect(idle.sMarks[2].l < idle.sMarks[1].l && idle.sMarks[1].l < idle.sMarks[0].l, 'physical A-P-S left-to-right on #skill');
      t.expect(idle.gMarks[2].l < idle.gMarks[1].l && idle.gMarks[1].l < idle.gMarks[0].l, 'physical A-P-S left-to-right on #gauge');
      t.equal([idle.btnIn, idle.gaugeIn, idle.lblText, idle.beforeContent, idle.afterContent, idle.gaugeAfterContent],
        [false, false, 'Launch', 'none', 'none', 'none'], 'idle Launch & #gauge show no in-band cue');

      // Test all 3 skill bands: A (2), P (1), S (0) via pointer hold (and Space key on desktop for lane P)
      for (const lane of [2, 1, 0]) {
        const band = SKILL_LANES[lane];
        const useKey = t.viewport === 'desktop' && lane === 1;
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 40);
        await t.game('setState', { ball: { skillLane: lane } });
        await t.game('step', 1);

        if (useKey) {
          await t.page.keyboard.down('Space');
        } else {
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch'), r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 61, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
          });
        }

        let below = null, inside = null, past = null, everFired = false;
        for (let k = 0; k < 140; k++) {
          await t.game('step', 1);
          const cur = await readCue();
          if (!cur.inLane || cur.vel > 0) everFired = true;
          if (!below && cur.p > 0.02 && cur.p < band[0] - 0.015) below = cur;
          if (!inside && cur.p >= band[0] + 0.01 && cur.p <= band[1] - 0.01) {
            inside = cur;
            if (lane === 1) {
              await saveShot(t, 'w5-s5-04-in-band-normal');
              await t.page.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
              await t.waitFrames(2);
              await saveShot(t, 'w5-s5-04-in-band-gray');
              await t.page.evaluate(() => { document.documentElement.style.filter = ''; });
            }
          }
          if (!past && cur.p > band[1] + 0.02) { past = cur; break; }
        }

        // Cancel hold without firing
        if (useKey) {
          await t.page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
          await t.page.keyboard.up('Space');
        } else {
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch'), r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 61, pointerType: 'touch', clientX: r.left - 35, clientY: r.top, bubbles: true, cancelable: true }));
          });
        }
        await t.game('step', 1);
        const afterCancel = await readCue();

        const tag = `${t.viewport}/lane-${'SPA'[lane]}/${useKey ? 'Space' : 'pointer'}`;
        t.equal(everFired, false, `${tag}: cue never fires ball itself while crossing band`);
        t.expect(!!below && !below.btnIn && !below.gaugeIn && below.lblText === 'Launch' && below.beforeContent === 'none' && below.gaugeAfterContent === 'none',
          `${tag}: below band keeps Launch & no static cue: ${JSON.stringify(below && { p: below.p, lbl: below.lblText, bc: below.beforeContent, gac: below.gaugeAfterContent })}`);
        t.expect(!!inside && inside.btnIn && inside.gaugeIn, `${tag}: inside band sets .in-band on #b-launch & #gauge`);
        t.equal(inside.lblText, 'Release', `${tag}: static word swaps to Release strictly inside band`);
        t.expect(inside.lblOverflow <= 1 && inside.lblInside, `${tag}: Release fits unclipped inside #b-launch (ov=${inside.lblOverflow}, inside=${inside.lblInside})`);
        t.expect(inside.beforeContent !== 'none' && inside.afterContent !== 'none' && inside.beforeBorderW >= 2 && inside.afterBorderW >= 2,
          `${tag}: static flanking brackets render on #b-launch: ${JSON.stringify({ bc: inside.beforeContent, ac: inside.afterContent, bw: inside.beforeBorderW, aw: inside.afterBorderW })}`);
        t.expect(/REL/.test(inside.gaugeAfterContent) && inside.gaugeAfterW >= 18,
          `${tag}: #gauge::after renders static [REL] badge: ${JSON.stringify({ c: inside.gaugeAfterContent, w: inside.gaugeAfterW })}`);
        t.expect(inside.gaugeRight - inside.gaugeAfterW >= inside.gMarks[0].r + 1,
          `${tag}: #gauge [REL] badge clears S tile (${inside.gMarks[0].r} vs ${inside.gaugeRight - inside.gaugeAfterW})`);
        t.equal([inside.btnAnim, inside.beforeAnim, inside.afterAnim, inside.gaugeAnim, inside.gaugeAfterAnim, inside.sMarks[lane].anim, inside.gMarks[lane].anim],
          ['none', 'none', 'none', 'none', 'none', 'none', 'none'], `${tag}: CD-WF5-11 zero CSS animations on any in-band element`);
        t.expect(inside.sMarks[lane].ib && inside.gMarks[lane].ib && inside.sMarks[lane].bg !== idle.sMarks[lane].bg,
          `${tag}: active tile highlights with distinct non-color background/border`);
        t.expect(!!past && !past.btnIn && !past.gaugeIn && past.lblText === 'Launch' && past.beforeContent === 'none' && past.gaugeAfterContent === 'none',
          `${tag}: past upper band edge clears Release, brackets, and [REL]: ${JSON.stringify(past && { p: past.p, lbl: past.lblText, bc: past.beforeContent, gac: past.gaugeAfterContent })}`);
        t.equal([afterCancel.btnIn, afterCancel.gaugeIn, afterCancel.lblText, afterCancel.beforeContent, afterCancel.gaugeAfterContent],
          [false, false, 'Launch', 'none', 'none'], `${tag}: after cancel, all cues reset cleanly`);
      }

      // Responsive layout & 130% text checks on narrow portrait (320x568, 430x860) and short landscape (863x256, 568x320)
      if (t.viewport === 'mobile') {
        const origVp = t.page.viewportSize();
        for (const [w, h, ts] of [[320, 568, 1], [320, 568, 1.3], [430, 860, 1.3], [863, 256, 1.3], [568, 320, 1]]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.game('applySettings', { textScale: ts });
          await t.game('newGame', { balls: 3, seed: 5 });
          await t.game('pause');
          await t.game('step', 40);
          await t.game('setState', { ball: { skillLane: 1 } });
          await t.game('step', 1);
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch'), r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
          });
          for (let k = 0; k < 100; k++) {
            await t.game('step', 1);
            const p = await t.page.evaluate(() => parseFloat(document.getElementById('power').style.getPropertyValue('--p') || '0'));
            if (p >= 0.36) break;
          }
          const c = await readCue();
          const vtag = `${w}x${h}@${Math.round(ts * 100)}%`;
          t.expect(c.btnIn && c.gaugeIn && c.lblText === 'Release', `${vtag}: in-band Release active`);
          t.expect(c.btnW >= 44 && c.btnH >= 44, `${vtag}: #b-launch >= 44x44 (${c.btnW}x${c.btnH})`);
          t.expect(c.lblOverflow <= 1 && c.lblInside, `${vtag}: Release unclipped inside #b-launch (ov=${c.lblOverflow}, inside=${c.lblInside})`);
          t.expect(/REL/.test(c.gaugeAfterContent) && c.gaugeRight - c.gaugeAfterW >= c.gMarks[0].r + 0.5,
            `${vtag}: #gauge [REL] clears S tile (${c.gMarks[0].r} vs ${c.gaugeRight - c.gaugeAfterW})`);
          if (w === 320 && ts === 1.3) await saveShot(t, 'w5-s5-04-320-130-in-band');
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch'), r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 77, pointerType: 'touch', clientX: r.left - 35, clientY: r.top, bubbles: true, cancelable: true }));
          });
        }
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize(origVp);
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W5-S3-05 (Desktop)
  {
    name: 'W5-S3-05 (arlington-reading-order-and-clearance) desktop: #callout docks clear of #table, upper arch, upper-lane steel, and .dmd-frame across 3D High & 2D flat (Full & Reduced, muted, 100/130% text) with single Arlington reading order',
    viewports: ['desktop'],
    async run(t) {
      const meets = (a, b, tol = 0.5) => a && b && a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 && a.l < b.r - tol && a.r > b.l + tol && a.t < b.b - tol && a.b > b.t + tol;
      const readLayout = () => t.page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
          const r = el.getBoundingClientRect();
          return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
        };
        const coEl = document.getElementById('callout');
        const tb = box('#table');
        const toPage = (x, y) => {
          const p = window.__game.viewScreen(x, y);
          return p ? { l: +(tb.l + p[0] - 8).toFixed(1), t: +(tb.t + p[1] - 8).toFixed(1), r: +(tb.l + p[0] + 8).toFixed(1), b: +(tb.t + p[1] + 8).toFixed(1), w: 16, h: 16 } : null;
        };
        const st = window.__game.getState();
        return {
          parent: coEl.parentNode ? coEl.parentNode.id : null,
          hidden: coEl.hidden,
          pe: getComputedStyle(coEl).pointerEvents,
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          coM: document.getElementById('co-m').textContent,
          modeline: document.getElementById('modeline').textContent,
          score: document.getElementById('score').textContent,
          scoreOp: +parseFloat(getComputedStyle(document.getElementById('score')).opacity).toFixed(2),
          dmd: st.dmd,
          view: st.view,
          vw: innerWidth, vh: innerHeight,
          co: box('#callout'),
          tb,
          side: box('#side'),
          dmdBox: box('.dmd-frame'),
          info: box('.info'),
          buttons: box('.buttons'),
          arch: toPage(242, 1084),
          laneP: toPage(356, 980),
          laneA: toPage(396, 1020),
        };
      });

      await t.page.evaluate(() => ['settings', 'stats', 'resume'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);

      for (const cfg of [
        { label: '3D-High-Full', tier: 'high', motion: 'full', shotTag: 'w5-s3-05-arlington-3d' },
        { label: '2D-Flat-Full', tier: '2d', motion: 'full', shotTag: 'w5-s3-05-arlington-2d' },
        { label: '3D-High-Reduced', tier: 'high', motion: 'reduced', shotTag: 'w5-s3-05-arlington-reduced' },
      ]) {
        await t.game('applySettings', { tipsSeen: true, callouts: true, tier: cfg.tier, motion: cfg.motion, sound: false, music: false, ambience: false, textScale: 1 });
        await t.waitIdle(30000);
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('act', 'clock', 30000);
        await t.game('step', 40);
        await t.game('setState', { player: { score: 88500 } });
        await t.game('act', 'multiball', 'arlington');
        await t.game('step', 2);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.act('clearBalls');
          g.act('addBall', 356, 980, 0, -40);
          g.act('addBall', 396, 1020, 0, -40);
          g.step(0);
        });
        await t.waitForAnimations();
        await saveShot(t, cfg.shotTag);

        const m = await readLayout();
        t.equal([m.hidden, m.parent, m.pe], [false, 'side', 'none'], `${cfg.label}: #callout stays visible, non-interactive, and docked inside #side (CD-WF5-12)`);
        t.equal([m.coT, m.coS, m.coM], ['ARLINGTON MULTIBALL', '', ''], `${cfg.label}: Arlington entry #callout shows concise scene identity only (no 3rd ramp copy)`);
        t.expect(/Arlington Multiball · Ramp JP lit · SAVE \d+s/.test(m.modeline), `${cfg.label}: #modeline holds live action + SAVE timer: ${m.modeline}`);
        t.equal([m.score, m.scoreOp], ['88,500', 1], `${cfg.label}: #score remains visible during Arlington callout`);
        t.equal(m.dmd.line, 'RAMP JP LIT', `${cfg.label}: DMD line shows RAMP JP LIT`);
        t.expect(!meets(m.co, m.tb) && !meets(m.co, m.arch) && !meets(m.co, m.laneP) && !meets(m.co, m.laneA),
          `${cfg.label}: #callout clears #table, upper arch, and upper-lane steel: co=${JSON.stringify(m.co)} tb=${JSON.stringify(m.tb)}`);
        t.expect(!meets(m.co, m.dmdBox) && !meets(m.co, m.info) && !meets(m.co, m.buttons),
          `${cfg.label}: #callout clears .dmd-frame, .info, and .buttons: co=${JSON.stringify(m.co)} dmd=${JSON.stringify(m.dmdBox)}`);
        t.expect(m.co.l >= m.side.l - 0.5 && m.co.r <= m.vw + 0.5 && m.co.t >= 0 && m.co.b <= m.vh + 0.5,
          `${cfg.label}: #callout fits inside #side & viewport bounds: ${JSON.stringify(m.co)}`);

        // Simultaneous scored switch (bhSuperior) then rampMade jackpot flip: single reading order stays intact off #table
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('act', 'clock', 30100);
        await t.game('step', 2);
        const sw = await readLayout();
        t.expect(!sw.hidden && !meets(sw.co, sw.tb) && !meets(sw.co, sw.dmdBox), `${cfg.label}: routine switch #callout stays clear of #table & .dmd-frame`);
        t.expect(/Arlington Multiball · Ramp JP lit · SAVE \d+s/.test(sw.modeline), `${cfg.label}: #modeline retains Ramp JP lit & SAVE during scored switch`);

        await t.game('act', 'switch', 'rampMade');
        await t.game('act', 'clock', 30200);
        await t.game('step', 2);
        const jp = await readLayout();
        t.equal(jp.dmd.line, 'JP VIA ORBIT/RESERVE', `${cfg.label}: jackpot flips DMD line to JP VIA ORBIT/RESERVE`);
        t.expect(/Arlington Multiball · JP via Orbit\/Reserve/.test(jp.modeline), `${cfg.label}: #modeline flips to JP via Orbit/Reserve: ${jp.modeline}`);
        t.expect(!jp.hidden && !meets(jp.co, jp.tb) && !meets(jp.co, jp.dmdBox), `${cfg.label}: jackpot #callout stays clear of #table & .dmd-frame`);
      }

      // Stacked Tower + Arlington entry: #co-m shows ONLY Tower (no duplicate Arlington copy)
      await t.game('applySettings', { tier: 'high', motion: 'reduced', callouts: true, textScale: 1 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'clock', 31000);
      await t.game('step', 40);
      await t.game('act', 'mode', 3);
      await t.game('step', 20);
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      const st = await readLayout();
      t.equal([st.coT, st.coS], ['ARLINGTON MULTIBALL', ''], 'stacked entry keeps concise title without sub');
      t.expect(/^Tower · \d+\/3 · \d+s$/.test(st.coM), 'stacked entry #co-m carries only the stacked mode without duplicating Arlington: ' + st.coM);
      t.expect(/Tower · \d+\/3 · \d+s · Arlington · Ramp JP lit/.test(st.modeline), 'stacked #modeline carries both Tower and Arlington: ' + st.modeline);

      // Multi-viewport desktop clearance at 100% and 130% text (wide, 1366x768, split 640x768, compact 500x600 & 440x540)
      for (const [w, h, ts] of [[1280, 800, 1.3], [1366, 768, 1], [640, 768, 1], [500, 600, 1], [440, 540, 1]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.game('applySettings', { textScale: ts });
        await t.waitFrames(3);
        await t.game('step', 1);
        const vp = await readLayout();
        const at = `${w}x${h}@${Math.round(ts * 100)}%`;
        t.expect(!vp.hidden && vp.parent === 'side', `${at}: #callout mounted inside #side`);
        t.expect(!meets(vp.co, vp.tb) && !meets(vp.co, vp.dmdBox) && !meets(vp.co, vp.info) && !meets(vp.co, vp.buttons),
          `${at}: #callout clears #table, .dmd-frame, .info, and .buttons: co=${JSON.stringify(vp.co)} dmd=${JSON.stringify(vp.dmdBox)} btn=${JSON.stringify(vp.buttons)}`);
        t.expect(vp.co.l >= vp.side.l - 0.5 && vp.co.r <= w + 0.5 && vp.co.t >= 0 && vp.co.b <= h + 0.5,
          `${at}: #callout stays inside #side and viewport: ${JSON.stringify(vp.co)}`);
      }

      // CD-WF5-12: "Callouts on the table" setting still toggles #callout off cleanly without losing #modeline/DMD
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await t.game('applySettings', { textScale: 1, callouts: false });
      await t.game('step', 1);
      const off = await readLayout();
      t.equal(off.hidden, true, 'callouts: false hides #callout');
      t.expect(/Arlington/.test(off.modeline), 'callouts: false keeps #modeline live');
      await t.game('applySettings', { callouts: true });
      await t.game('act', 'clock', null);
    },
  },

  // ---------------------------------------------------------------------------------------------- W5-S3-05 (Mobile)
  {
    name: 'W5-S3-05 (arlington-reading-order-and-clearance) mobile: portrait keeps Arlington action + timer + score legible across 320-430px @ 100/130% text during switches, and landscape docks #callout off #table & controls',
    viewports: ['mobile'],
    async run(t) {
      const meets = (a, b, tol = 0.5) => a && b && a.w > 0 && a.h > 0 && b.w > 0 && b.h > 0 && a.l < b.r - tol && a.r > b.l + tol && a.t < b.b - tol && a.b > b.t + tol;
      await t.page.evaluate(() => ['settings', 'stats', 'resume'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true, motion: 'reduced', sound: false, music: false, ambience: false, textScale: 1 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'clock', 32000);
      await t.game('step', 40);
      await t.game('setState', { player: { score: 88500 } });
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);

      const readMob = () => t.page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el || el.hidden || getComputedStyle(el).display === 'none') return null;
          const r = el.getBoundingClientRect();
          return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
        };
        const ml = document.getElementById('modeline');
        const sc = document.getElementById('score');
        const coEl = document.getElementById('callout');
        return {
          coHidden: coEl.hidden || getComputedStyle(coEl).display === 'none',
          coParent: coEl.parentNode ? coEl.parentNode.id : null,
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          coM: document.getElementById('co-m').textContent,
          modeline: ml.textContent,
          mlOver: ml.scrollWidth - ml.clientWidth,
          mlFs: +parseFloat(getComputedStyle(ml).fontSize).toFixed(1),
          score: sc.textContent,
          scOver: sc.scrollWidth - sc.clientWidth,
          dmd: window.__game.getState().dmd,
          co: box('#callout'), tb: box('#table'), side: box('#side'), dmdBox: box('.dmd-frame'), mlBox: box('#modeline'), scBox: box('#score'), mgBox: box('#modegrid'), btnBox: box('.buttons'),
        };
      });

      const origVp = t.page.viewportSize();
      for (const [w, h, ts] of [[390, 844, 1], [320, 568, 1], [320, 568, 1.3], [430, 860, 1.3]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.game('applySettings', { textScale: ts });
        await t.waitFrames(3);
        await t.game('step', 1);
        const m = await readMob();
        const at = `portrait ${w}x${h}@${Math.round(ts * 100)}%`;
        t.equal(m.coHidden, true, `${at}: portrait keeps #callout hidden`);
        t.expect(/SAVE \d+s · Arlington(?: Multiball)? · Ramp JP lit/.test(m.modeline), `${at}: #modeline holds SAVE + Arlington + Ramp JP lit: ${m.modeline}`);
        t.expect(m.mlOver <= 1 && m.mlFs >= 10, `${at}: #modeline fits without clipping (ov=${m.mlOver}, fs=${m.mlFs})`);
        t.equal(m.score, '88,500', `${at}: #score remains visible`);
        t.expect(m.scOver <= 1 && !meets(m.mlBox, m.scBox) && !meets(m.mlBox, m.dmdBox), `${at}: header tracks stay unclipped & non-overlapping`);
        if (w === 390 && ts === 1) await saveShot(t, 'w5-s3-05-arlington-portrait');
        if (w === 320 && ts === 1.3) await saveShot(t, 'w5-s3-05-arlington-320-130');
      }

      // Simultaneous scored switch on portrait keeps Arlington Ramp JP lit + SAVE on #modeline while DMD shows switch
      await t.page.setViewportSize({ width: 390, height: 844 });
      await t.game('applySettings', { textScale: 1 });
      await t.game('act', 'switch', 'bhSuperior', 'target');
      await t.game('step', 2);
      const pSw = await readMob();
      const swScore = parseInt(pSw.score.replace(/,/g, ''), 10);
      t.expect(/SAVE \d+s · Arlington(?: Multiball)? · Ramp JP lit/.test(pSw.modeline) && swScore >= 88500,
        'portrait keeps action + timer + updated score during scored switch: ' + JSON.stringify({ ml: pSw.modeline, sc: pSw.score }));

      // Landscape phones: #callout docks inside #side clear of #table, .dmd-frame, and .buttons
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'clock', 33000);
      await t.game('step', 40);
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      for (const [w, h] of [[844, 390], [568, 320], [863, 256]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(4);
        await t.game('step', 1);
        const lm = await readMob();
        const at = `landscape ${w}x${h}`;
        t.equal([lm.coHidden, lm.coParent, lm.coT, lm.coS, lm.coM], [false, 'side', 'ARLINGTON MULTIBALL', '', ''],
          `${at}: concise #callout docked inside #side`);
        t.expect(!meets(lm.co, lm.tb) && !meets(lm.co, lm.dmdBox) && !meets(lm.co, lm.btnBox),
          `${at}: #callout clears #table, .dmd-frame, and .buttons: co=${JSON.stringify(lm.co)} tb=${JSON.stringify(lm.tb)} btn=${JSON.stringify(lm.btnBox)}`);
        t.expect(lm.co.l >= lm.side.l - 0.5 && lm.co.r <= w + 0.5 && lm.co.t >= 0 && lm.co.b <= h + 0.5,
          `${at}: #callout stays inside #side and viewport bounds: ${JSON.stringify(lm.co)}`);
        if (w === 844) await saveShot(t, 'w5-s3-05-arlington-844x390');
      }
      await t.page.setViewportSize(origVp);
      await t.game('act', 'clock', null);
    },
  },
];
