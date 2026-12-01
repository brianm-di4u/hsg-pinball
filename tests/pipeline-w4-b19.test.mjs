// Pipeline wave 4, batch W4-B19: WF-5 ui_mograph (W5-S4-04, W5-S4-05, W5-S4-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILL_LANES } from '../src/js/sim/physics.js';
import { BONUS_STEP } from '../src/js/sim/rules.js';
import { DMD, DW, DH, HORSE } from '../src/js/ui/dmd.js';
import { NAME_FLASH, nameFlashAlpha, nameFlashRise } from '../src/js/gfx/view3d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'w4-b19');
const shot = async (t, name) => {
  const dir = path.join(SHOTS, t.viewport);
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, name + '.png') });
};

const clearProfile = async (t) => {
  await t.page.evaluate(() => ['settings', 'stats', 'resume', 'scores', 'scores5', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
  await t.reload();
  await t.waitIdle(30000);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S4-04
  {
    name: 'W5-S4-04 queued #toast runs 180 ms enter -> hold -> 140 ms exit -> 180 ms re-enter lifecycle (instant under reduced motion), #coach pulses 140 ms on step swap, and #callout uses priority-tiered enter/exit transitions',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. Queued #toast distinct 180 ms enter -> hold -> 140 ms exit -> 180 ms next-toast enter
      await clearProfile(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', callouts: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.evaluate(() => { window.__game.toastHoldSec = 0.28; });

      // Trigger two goals simultaneously while ball is in the shooter lane (ballOver === true)
      await t.game('setState', { player: { skillShots: 1 }, features: { boils: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown && window.__game.toast().phase === 'enter', null, { timeout: 5000 });
      const firstEnter = await t.page.evaluate(() => {
        const el = document.getElementById('toast'), cs = getComputedStyle(el);
        return { t: window.__game.toast(), cls: [...el.classList], anim: cs.animationName, dur: cs.animationDuration, text: el.textContent };
      });
      const wantIn = t.viewport === 'desktop' ? 'toast-dock-in' : 'toast-strip-in';
      const wantOut = t.viewport === 'desktop' ? 'toast-dock-out' : 'toast-strip-out';
      t.equal([firstEnter.t.phase, firstEnter.anim, firstEnter.dur], ['enter', wantIn, '0.18s'], 'first queued toast enters with 180 ms animation: ' + JSON.stringify(firstEnter));
      t.expect(firstEnter.t.waiting.length >= 1, 'second goal is queued behind first: ' + JSON.stringify(firstEnter.t));
      const firstGoal = firstEnter.t.goal, secondGoal = firstEnter.t.waiting[0];

      // Wait for hold, then 140 ms exit phase of first toast BEFORE second toast enters
      await t.page.waitForFunction(() => window.__game.toast().phase === 'exit', null, { timeout: 5000 });
      const firstExit = await t.page.evaluate(() => {
        const el = document.getElementById('toast'), cs = getComputedStyle(el);
        return { t: window.__game.toast(), anim: cs.animationName, dur: cs.animationDuration };
      });
      t.equal([firstExit.t.goal, firstExit.t.phase, firstExit.anim, firstExit.dur], [firstGoal, 'exit', wantOut, '0.14s'], 'first toast runs 140 ms exit before swap: ' + JSON.stringify(firstExit));

      // Wait for second queued toast to enter freshly with its own 180 ms enter lifecycle
      await t.page.waitForFunction((g) => { const s = window.__game.toast(); return s.goal === g && s.phase === 'enter'; }, secondGoal, { timeout: 5000 });
      const secondEnter = await t.page.evaluate(() => {
        const el = document.getElementById('toast'), cs = getComputedStyle(el);
        return { t: window.__game.toast(), anim: cs.animationName, dur: cs.animationDuration };
      });
      t.equal([secondEnter.t.goal, secondEnter.t.phase, secondEnter.anim, secondEnter.dur], [secondGoal, 'enter', wantIn, '0.18s'], 'second queued toast re-enters cleanly with fresh 180 ms enter: ' + JSON.stringify(secondEnter));
      await shot(t, 'w5-s4-04-toast-enter');

      // Wait for second toast to finish exiting and hide
      await t.page.waitForFunction(() => !window.__game.toast().shown && window.__game.toast().phase === 'idle', null, { timeout: 5000 });

      // Reduced motion: instant show/swap with zero exit phase and animation: none
      await clearProfile(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.evaluate(() => { window.__game.toastHoldSec = 0.22; });
      await t.game('setState', { player: { skillShots: 1 }, features: { boils: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 5000 });
      const redToast = await t.page.evaluate(() => {
        const el = document.getElementById('toast'), cs = getComputedStyle(el);
        return { phase: window.__game.toast().phase, anim: cs.animationName, hasEnter: el.classList.contains('entering') };
      });
      t.equal(redToast, { phase: 'hold', anim: 'none', hasEnter: false }, 'reduced motion skips toast enter/exit animation');
      await t.page.evaluate(() => { window.__game.toastHoldSec = null; });

      // 2. #coach 140 ms step-swap pulse (full motion) vs instant (reduced motion)
      await clearProfile(t);
      await t.game('applySettings', { motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 5000 });
      const beforeSwap = await t.page.evaluate(() => ({
        step: document.getElementById('coach').dataset.step,
        swap: document.getElementById('coach').classList.contains('swap'),
      }));
      t.equal(beforeSwap, { step: 'plunge', swap: false }, '#coach opens on plunge without spurious swap pulse');

      // Launch ball out of shooter lane -> coach advances from 'plunge' to 'flip' and triggers 140 ms swap pulse
      await t.page.evaluate(() => {
        const co = document.getElementById('coach'), txt = document.getElementById('coach-text');
        window.__coachSwap = null;
        const obs = new MutationObserver(() => {
          if (co.dataset.step === 'flip' && !window.__coachSwap) {
            const cs = getComputedStyle(co), tcs = getComputedStyle(txt);
            window.__coachSwap = {
              step: co.dataset.step,
              hasSwap: co.classList.contains('swap'),
              anim: cs.animationName,
              dur: cs.animationDuration,
              textAnim: tcs.animationName,
              textDur: tcs.animationDuration,
            };
            obs.disconnect();
          }
        });
        obs.observe(co, { attributes: true, attributeFilter: ['data-step', 'class'] });
        window.__game.act('placeBall', 250, 500, 0, -200);
        window.__game.step(60);
      });
      await t.page.waitForFunction(() => !!window.__coachSwap, null, { timeout: 5000 });
      const swapRes = await t.page.evaluate(() => window.__coachSwap);
      t.equal([swapRes.step, swapRes.hasSwap, swapRes.anim, swapRes.dur, swapRes.textAnim, swapRes.textDur],
        ['flip', true, 'coach-swap', '0.14s', 'coach-text-swap', '0.14s'],
        '#coach runs 140 ms step-swap pulse on step transition: ' + JSON.stringify(swapRes));
      await shot(t, 'w5-s4-04-coach-swap');
      await t.page.waitForFunction(() => !document.getElementById('coach').classList.contains('swap'), null, { timeout: 3000 });

      // Reduced motion: step swap adds no .swap pulse
      await clearProfile(t);
      await t.game('applySettings', { motion: 'reduced' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 5000 });
      await t.page.evaluate(() => {
        window.__game.act('placeBall', 250, 500, 0, -200);
        window.__game.step(60);
      });
      await t.page.waitForFunction(() => document.getElementById('coach').dataset.step === 'flip', null, { timeout: 5000 });
      const redSwap = await t.page.evaluate(() => {
        const co = document.getElementById('coach');
        return { step: co.dataset.step, hasSwap: co.classList.contains('swap'), anim: getComputedStyle(co).animationName };
      });
      t.equal(redSwap, { step: 'flip', hasSwap: false, anim: 'none' }, 'reduced motion omits #coach step-swap pulse');

      // 3. #callout priority-tiered enter/exit transitions (desktop; portrait hides #callout above table)
      if (t.viewport === 'desktop') {
        await clearProfile(t);
        await t.game('applySettings', { tipsSeen: true, motion: 'full', callouts: true });
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 60);

        // Routine callout (bhSuperior, prio 1): subtle fade (callout-in 0.14s), no .climax
        await t.game('act', 'dmdClear');
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('step', 2);
        const routine = await t.page.evaluate(() => {
          const el = document.getElementById('callout'), cs = getComputedStyle(el);
          return { hidden: el.hidden, climax: el.classList.contains('climax'), exiting: el.classList.contains('exiting'), anim: cs.animationName, dur: cs.animationDuration, border: cs.borderTopColor };
        });
        t.equal([routine.hidden, routine.climax, routine.exiting, routine.anim, routine.dur],
          [false, false, false, 'callout-in', '0.14s'],
          'routine callout uses subtle 140 ms fade without .climax: ' + JSON.stringify(routine));

        // Climax callout (prio >= 3, e.g. Valley of the Vapors): warm gilded .climax highlight + 180 ms callout-climax-in
        await t.game('act', 'multiball', 'valley');
        await t.game('step', 2);
        const climax = await t.page.evaluate(() => {
          const el = document.getElementById('callout'), cs = getComputedStyle(el);
          return { hidden: el.hidden, climax: el.classList.contains('climax'), anim: cs.animationName, dur: cs.animationDuration, border: cs.borderTopColor, shadow: cs.boxShadow };
        });
        t.equal([climax.hidden, climax.climax, climax.anim, climax.dur],
          [false, true, 'callout-climax-in', '0.18s'],
          'prio >= 3 climax callout upgrades to warm gilded 180 ms callout-climax-in: ' + JSON.stringify(climax));
        t.expect(climax.border !== routine.border && /212,\s*175,\s*55/.test(climax.shadow), 'climax border/glow visually elevates over routine: ' + JSON.stringify({ routine: routine.border, climax }));
        await shot(t, 'w5-s4-04-callout-climax');

        // Exit transition: when no callout/mode remains in full motion, #callout runs 120 ms callout-out then hides cleanly
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 60);
        await t.game('act', 'dmdClear');
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('step', 2);
        const exitStart = await t.page.evaluate(() => {
          const g = window.__game, el = document.getElementById('callout');
          g.act('dmdClear');
          g.step(0);
          const cs = getComputedStyle(el);
          return { hidden: el.hidden, exiting: el.classList.contains('exiting'), anim: cs.animationName, dur: cs.animationDuration, text: document.getElementById('co-t').textContent };
        });
        t.equal([exitStart.hidden, exitStart.exiting, exitStart.anim, exitStart.dur],
          [false, true, 'callout-out', '0.12s'],
          'clearing #callout in full motion runs 120 ms callout-out exit fade: ' + JSON.stringify(exitStart));
        t.expect(exitStart.text.length > 0, 'text stays intact during 120 ms exit fade: ' + exitStart.text);
        await t.page.waitForFunction(() => document.getElementById('callout').hidden, null, { timeout: 3000 });
        const afterExit = await t.page.evaluate(() => ({
          hidden: document.getElementById('callout').hidden,
          exiting: document.getElementById('callout').classList.contains('exiting'),
          t: document.getElementById('co-t').textContent,
        }));
        t.equal(afterExit, { hidden: true, exiting: false, t: '' }, '#callout hides cleanly after 120 ms exit');

        // Reduced motion: climax keeps gilded border without animation, and clearing hides immediately
        await t.game('applySettings', { motion: 'reduced' });
        await t.game('act', 'multiball', 'valley');
        await t.game('step', 2);
        const redCo = await t.page.evaluate(() => {
          const el = document.getElementById('callout'), cs = getComputedStyle(el);
          return { climax: el.classList.contains('climax'), anim: cs.animationName };
        });
        t.equal(redCo, { climax: true, anim: 'none' }, 'reduced motion keeps gilded climax cue with animation: none');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 60);
        await t.game('act', 'switch', 'bhSuperior', 'target');
        await t.game('step', 2);
        const redExit = await t.page.evaluate(() => {
          window.__game.act('dmdClear'); window.__game.step(0);
          const el = document.getElementById('callout');
          return { hidden: el.hidden, exiting: el.classList.contains('exiting') };
        });
        t.equal(redExit, { hidden: true, exiting: false }, 'reduced motion hides #callout immediately without exit delay');
        await t.game('applySettings', { motion: 'full' });
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S4-05 (Node)
  {
    name: 'W5-S4-05 DMD tower climb & silhouette cubic ease-out, 2-frame 7x5 Derby horses, and NAME_FLASH cubic ease-out + 0.55 s hold remain intact',
    node: true,
    async run(t) {
      // Tower climb cubic ease-out (landed in ef8c9fb): at age=375 ms (u=0.5), height is 26 dots (cubic 30*(1-0.125)=26.25) vs linear 15
      const d = new DMD();
      const towerH = (age, still = false) => {
        d.queue.length = 0; d.cur = null;
        d.push({ text: 'TOWER', sub: 'UP', ms: 1500, prio: 2, anim: 'tower' });
        d.frame(0, () => {}, still);
        d.frame(age, () => {}, still);
        let h = 0;
        for (let y = 0; y < DH; y++) if (d.buf[(DH - 1 - y) * DW + 4] > 0) h++;
        return h;
      };
      const hHalf = towerH(375), hFull = towerH(750), hStill = towerH(100, true);
      t.expect(hHalf >= 25 && hHalf <= 27 && hFull === 30 && hStill === 30, `DMD tower climb uses cubic ease-out (half=${hHalf}, full=${hFull}, still=${hStill})`);
      // 2-frame 7x5 Derby horses (landed in W3-S1-04 / 3402428)
      t.equal([HORSE.length, HORSE[0].length, HORSE[1].length], [2, 5, 5], 'Derby horses are 2-frame 7x5 sprites');
      t.expect(HORSE[0].join() !== HORSE[1].join(), 'Derby horse gallop frames differ');
      // NAME_FLASH cubic ease-out & 0.55 s hold (landed in W2-S4-05 / 3402428)
      t.equal(NAME_FLASH.holdS, 0.55, 'NAME_FLASH holds 0.55 s');
      t.expect(nameFlashAlpha(NAME_FLASH.inS / 2) > 0.8 && nameFlashRise(0.25) > NAME_FLASH.rise * 0.8, 'NAME_FLASH uses cubic ease-out alpha & rise');
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S4-05 (Browser)
  {
    name: 'W5-S4-05 #power updates with toFixed(3) sub-1% precision and toggles warm gold .in-band glow on #b-launch and #skill i.lit strictly while holding inside SKILL_LANES[skillLane]',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearProfile(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);

      const res = await t.page.evaluate((lanes) => {
        const g = window.__game;
        const btn = document.getElementById('b-launch');
        const pwr = document.getElementById('power');
        const marks = [...document.querySelectorAll('#skill i')];
        const r = btn.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const laneIdx = g.getState().ball.skillLane;
        const band = lanes[laneIdx];
        const read = () => {
          const pStr = pwr.style.getPropertyValue('--p').trim();
          const bcs = getComputedStyle(btn);
          const mcs = getComputedStyle(marks[laneIdx]);
          return {
            pStr,
            p: parseFloat(pStr),
            btnIn: btn.classList.contains('in-band'),
            markIn: marks.map((m) => m.classList.contains('in-band')),
            markLit: marks.map((m) => m.classList.contains('lit')),
            btnBorder: bcs.borderTopColor,
            btnShadow: bcs.boxShadow,
            markBg: mcs.backgroundColor,
          };
        };

        const before = read();
        // Hold #b-launch and step 1 tick at a time across before-band, inside-band, and past-band
        btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 41, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
        const pStrings = [];
        let subPctSteps = 0, prevP = 0, preBand = null, inBand = null, postBand = null;
        for (let k = 0; k < 120; k++) {
          g.step(1);
          const cur = read();
          pStrings.push(cur.pStr);
          if (cur.p > prevP && cur.p - prevP < 0.01 && cur.p - prevP > 0.0005) subPctSteps++;
          prevP = cur.p;
          if (!preBand && cur.p > 0.02 && cur.p < band[0] - 0.01) preBand = cur;
          if (!inBand && cur.p >= band[0] && cur.p <= band[1]) inBand = cur;
          if (!postBand && cur.p > band[1] + 0.02) postBand = cur;
        }
        // Slide off to cancel (> 20 px slop): .in-band must stay false throughout cancel glide
        btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 41, pointerType: 'touch', clientX: r.left - 35, clientY: cy, bubbles: true, cancelable: true }));
        g.step(0);
        const afterCancel = read();
        return { laneIdx, band, before, pStrings, subPctSteps, preBand, inBand, postBand, afterCancel };
      }, SKILL_LANES);

      t.expect(res.pStrings.every((s) => /^\d\.\d{3}$/.test(s)), '#power --p uses toFixed(3) 3-decimal precision: ' + JSON.stringify(res.pStrings.slice(0, 6)));
      t.expect(res.subPctSteps >= 10, '#power steps smoothly below 1% increments (>=10 sub-1% steps, got ' + res.subPctSteps + ')');
      t.equal([res.before.btnIn, res.before.markIn.some(Boolean)], [false, false], 'idle #b-launch has no .in-band');
      t.expect(!!res.preBand && !res.preBand.btnIn && !res.preBand.markIn.some(Boolean), 'below skill band: no .in-band: ' + JSON.stringify(res.preBand));
      t.expect(!!res.inBand && res.inBand.btnIn && res.inBand.markIn[res.laneIdx] && res.inBand.markLit[res.laneIdx],
        'inside SKILL_LANES[skillLane]: both #b-launch and lit #skill i gain .in-band: ' + JSON.stringify(res.inBand));
      t.equal(res.inBand.markIn.filter(Boolean).length, 1, 'strictly the one lit lane mark gets .in-band');
      t.expect(res.inBand.markBg !== res.before.markBg, 'lit mark immediately highlights warm gold when pull enters band: ' + JSON.stringify({ before: res.before.markBg, inBand: res.inBand.markBg }));
      t.expect(!!res.postBand && !res.postBand.btnIn && !res.postBand.markIn.some(Boolean), 'past skill band: .in-band clears cleanly: ' + JSON.stringify(res.postBand));
      t.equal([res.afterCancel.btnIn, res.afterCancel.markIn.some(Boolean)], [false, false], 'after cancel: .in-band stays off');

      // Hold inside the lit skill-shot band on a fresh serve, wait for the 40 ms crisp border/glow transition, verify settled gold styling & capture screenshot
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      await t.waitFrames(2);
      await t.page.evaluate((lanes) => {
        const g = window.__game, btn = document.getElementById('b-launch'), pwr = document.getElementById('power'), r = btn.getBoundingClientRect();
        const band = lanes[g.getState().ball.skillLane];
        btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 42, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
        for (let k = 0; k < 120; k++) {
          g.step(1);
          if (parseFloat(pwr.style.getPropertyValue('--p') || '0') >= (band[0] + band[1]) / 2) break;
        }
      }, SKILL_LANES);
      await t.waitForAnimations();
      const settled = await t.page.evaluate(() => {
        const btn = document.getElementById('b-launch'), cs = getComputedStyle(btn);
        return { inBand: btn.classList.contains('in-band'), border: cs.borderTopColor, shadow: cs.boxShadow };
      });
      t.equal(settled.inBand, true, '#b-launch holds .in-band while plunger stays inside lit skill band');
      t.expect(settled.border === 'rgb(255, 216, 119)' && /255,\s*216,\s*119/.test(settled.shadow),
        'warm gold .in-band border and glow settle on #b-launch: ' + JSON.stringify(settled));
      await shot(t, 'w5-s4-05-launch-in-band');
      await t.page.evaluate(() => {
        const btn = document.getElementById('b-launch'), r = btn.getBoundingClientRect();
        btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 42, pointerType: 'touch', clientX: r.left - 35, clientY: r.top, bubbles: true, cancelable: true }));
      });
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S4-03
  {
    name: 'W5-S4-03 upper-table tap skips gameOverFlow delay after 0.65 s with stale DMD flush, .match-stamp lands in 220 ms, .bar i eases in 250 ms, >=25k score jumps pulse 1.06x (all instant under reduced motion), and 0.45 s stepped DMD bonus tally is preserved',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.equal(BONUS_STEP, 0.45, '0.45 s stepped DMD bonus tally constant preserved');

      // 1. >= 25k score jump triggers 1.06x .score-pop pulse; < 25k does not; reduced motion disables it
      await clearProfile(t);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);

      const scoreRes = await t.page.evaluate(() => {
        const g = window.__game, sc = document.getElementById('score');
        const rules = [];
        for (const sheet of document.styleSheets) {
          try { for (const r of sheet.cssRules) rules.push(r.cssText); } catch { /* ignore */ }
        }
        const cssText = rules.join('\n');
        // Small jump (+10,000 < 25,000): must NOT pulse
        g.setState({ player: { score: 10000 } });
        g.step(1);
        const smallPop = sc.classList.contains('score-pop');
        // Big jump (+25,000 => 35,000): MUST pulse 1.06x
        g.setState({ player: { score: 35000 } });
        g.step(1);
        const cs = getComputedStyle(sc);
        const big = { pop: sc.classList.contains('score-pop'), anim: cs.animationName, dur: cs.animationDuration };
        // Reduced motion: +50,000 jump must NOT add .score-pop
        g.applySettings({ motion: 'reduced' });
        sc.classList.remove('score-pop');
        g.setState({ player: { score: 85000 } });
        g.step(1);
        const red = { pop: sc.classList.contains('score-pop'), anim: getComputedStyle(sc).animationName };
        g.applySettings({ motion: 'full' });
        return {
          smallPop, big, red,
          hasScale106: /@keyframes\s+score-pop[\s\S]*scale\(1\.06\)/.test(cssText),
          hasStampKeyframes: /@keyframes\s+match-stamp-land[\s\S]*rotate\(-2\.5deg\)/.test(cssText),
        };
      });
      t.equal(scoreRes.smallPop, false, '+10k score increase (< 25k) does not trigger .score-pop');
      t.equal([scoreRes.big.pop, scoreRes.big.anim, scoreRes.big.dur], [true, 'score-pop', '0.24s'], '>= 25k score jump triggers score-pop animation: ' + JSON.stringify(scoreRes.big));
      t.equal([scoreRes.hasScale106, scoreRes.hasStampKeyframes], [true, true], 'CSS defines 1.06x score-pop and -2.5deg match-stamp-land keyframes');
      t.equal(scoreRes.red, { pop: false, anim: 'none' }, 'reduced motion skips >= 25k score pulse');

      // 2. Records Rank .bar i has 250 ms width ease + 250 ms entrance fill (disabled under reduced motion)
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:stats', JSON.stringify({ v: 1, games: 2, score: 350000, earned: {}, best: { easy: 0, standard: 200000, expert: 0 }, modeWins: [0, 0, 0, 0, 0, 0], mbs: [0, 0, 0] }));
      });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('scene', 'records');
      const barFull = await t.page.evaluate(() => {
        const bi = document.querySelector('.records-screen .bar i');
        const cs = getComputedStyle(bi);
        return { transProp: cs.transitionProperty, transDur: cs.transitionDuration, anim: cs.animationName, animDur: cs.animationDuration };
      });
      t.equal([barFull.transProp, barFull.transDur, barFull.anim, barFull.animDur],
        ['width', '0.25s', 'bar-fill', '0.25s'],
        'Records .bar i uses 250 ms width transition and 250 ms bar-fill entrance: ' + JSON.stringify(barFull));
      await t.waitForAnimations();
      await shot(t, 'w5-s4-03-records-bar');
      await t.game('applySettings', { motion: 'reduced' });
      const barRed = await t.page.evaluate(() => {
        const bi = document.querySelector('.records-screen .bar i'), cs = getComputedStyle(bi);
        return { transDur: cs.transitionDuration, anim: cs.animationName };
      });
      t.equal(barRed, { transDur: '0s', anim: 'none' }, 'reduced motion disables .bar i transition and fill animation');
      await t.game('applySettings', { motion: 'full' });

      // 3. Upper-table tap skips overDelay after 0.65 s (blocked before 0.65 s) & flushes stale non-Game-Over DMD callouts, and .match-stamp runs 220 ms rubber-stamp land
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'clock', 300000);
      await t.game('pause');
      await t.game('step', 30);
      // Queue a stale non-Game-Over callout right before draining the final ball with a matching score
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('step', 2);
      await t.page.evaluate(() => { window.__game.overDelay = 600000; });
      await t.game('setState', { player: { ball: 3, score: 12000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const stOver = await t.state();
      t.equal([stOver.scene, await t.game('overPending'), stOver.screen], ['over', true, null], 'Game Over waits on overDelay');
      t.expect(stOver.dmd.text === 'GAME OVER' && !stOver.dmd.queue.some((q) => /FORDYCE/.test(q)), 'stale non-Game-Over DMD callouts flushed on G.scene = over: ' + JSON.stringify(stOver.dmd));

      // Before 0.65 s (+400 ms): upper-table tap/click does NOT skip
      await t.game('act', 'clock', 300400);
      const tb = await t.page.locator('#table').boundingBox();
      const ux = tb.x + tb.width * 0.5, uy = tb.y + tb.height * 0.2;
      if (t.viewport === 'mobile') await t.tap([ux, uy]);
      else await t.page.mouse.click(ux, uy);
      await t.waitFrames(2);
      t.equal([await t.game('overPending'), (await t.state()).screen], [true, null], 'upper-table tap before 0.65 s does not skip overDelay');

      // After 0.65 s (+700 ms): upper-table tap/click skips straight to Game Over
      await t.game('act', 'clock', 300700);
      if (t.viewport === 'mobile') await t.tap([ux, uy]);
      else await t.page.mouse.click(ux, uy);
      await t.page.waitForSelector('#b-again');
      t.equal([await t.game('overPending'), (await t.state()).screen], [false, 'over'], 'upper-table tap after 0.65 s skips overDelay straight to Game Over');

      // Verify .match-stamp 220 ms rubber-stamp land animation (and instant under reduced motion)
      // Trigger a guaranteed match by finding the match number from #o-match on Game Over, or injecting a matching Game Over screen via real drain
      const matchNum = await t.page.evaluate(() => {
        const m = (document.getElementById('o-match')?.textContent || '').match(/ends in (\d{2})/);
        return m ? parseInt(m[1], 10) : 0;
      });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 20);
      await t.page.evaluate(() => { window.__game.overDelay = 50; });
      // seed 5 produces a deterministic match number: align score's last two digits with it (and keep score below #10 so Game Over opens directly)
      await t.game('setState', { player: { ball: 3, score: 10000 + matchNum }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForSelector('#o-stamp', { timeout: 6000 });
      const stampFull = await t.page.evaluate(() => {
        const el = document.getElementById('o-stamp'), cs = getComputedStyle(el);
        return { anim: cs.animationName, dur: cs.animationDuration };
      });
      t.equal(stampFull, { anim: 'match-stamp-land', dur: '0.22s' }, '.match-stamp runs 220 ms rubber-stamp land animation: ' + JSON.stringify(stampFull));
      await t.waitForAnimations();
      await shot(t, 'w5-s4-03-match-stamp');
      await t.game('applySettings', { motion: 'reduced' });
      const stampRed = await t.page.evaluate(() => getComputedStyle(document.getElementById('o-stamp')).animationName);
      t.equal(stampRed, 'none', 'reduced motion disables .match-stamp land animation');
      await t.game('applySettings', { motion: 'full' });
      await t.page.evaluate(() => { window.__game.overDelay = null; });
      await t.game('act', 'clock', null);
    },
  },
];
