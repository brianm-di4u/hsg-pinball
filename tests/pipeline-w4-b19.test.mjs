// Pipeline wave 4, batch W4-B19: WF-5 ui_mograph (W5-S4-04, W5-S4-05, W5-S4-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
];
