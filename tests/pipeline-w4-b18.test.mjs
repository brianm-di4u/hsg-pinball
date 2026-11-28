// Pipeline wave 4, batch W4-B18 (W5-S3-04): desktop .score-line reserves height permanently and #score crossfades
// smoothly over 120 ms when dmd.cur takes over (snapping cleanly under reduced motion), alongside verification of
// the three earlier-landed parts of W5-S3-04 (0.62x desktop .table from 4b69244, soft->hard A-P-S chevron from
// d5bc454, and flex-stacking portrait #b-launch at 130% text scale from 42cc0be).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'w4-b18');
const shot = async (t, name) => {
  const dir = path.join(SHOTS, t.viewport);
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, name + '.png') });
};

const still = async (t, seed = 5) => {
  await t.waitIdle(30000);
  await t.game('applySettings', { tipsSeen: true, motion: 'full', textScale: 1 });
  await t.game('newGame', { balls: 3, seed });
  await t.game('pause');
  await t.game('step', 241);
};

export const tests = [
  {
    name: 'W5-S3-04 desktop .score-line reserves height permanently across Demo, open play, and callouts with a 120 ms #score opacity crossfade (instant under reduced motion) and zero layout shift',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', textScale: 1 });
      await t.game('scene', 'title');
      await t.waitFrames(4);

      const measure = () => t.page.evaluate(() => {
        const sl = document.querySelector('.score-line');
        const sc = document.querySelector('#score');
        const bn = document.querySelector('#ballno');
        const dmd = document.querySelector('.dmd-frame');
        const ml = document.querySelector('#modeline');
        const mg = document.querySelector('#modegrid');
        const rb = (el) => { const r = el.getBoundingClientRect(); return { t: +r.top.toFixed(2), b: +r.bottom.toFixed(2), h: +r.height.toFixed(2) }; };
        const cs = getComputedStyle(sc);
        return {
          sl: rb(sl), bn: rb(bn), dmd: rb(dmd), ml: rb(ml), mg: rb(mg),
          text: sc.textContent,
          on: sc.classList.contains('on'),
          ariaHidden: sc.getAttribute('aria-hidden'),
          opacity: +parseFloat(cs.opacity).toFixed(3),
          transProp: cs.transitionProperty,
          transDur: cs.transitionDuration,
        };
      });

      const demoM = await measure();
      t.equal([demoM.text, demoM.on, demoM.ariaHidden, demoM.opacity], ['', false, 'true', 0], 'demo: #score is hidden and aria-hidden');
      t.expect(demoM.sl.h >= 26, 'demo: .score-line already reserves full height: ' + demoM.sl.h);
      t.expect(demoM.transProp.includes('opacity') && demoM.transDur === '0.12s', 'full motion: #score uses 120 ms opacity transition: ' + demoM.transProp + ' ' + demoM.transDur);

      // Enter active play and clear the initial serve callout so DMD shows the 2x score
      await still(t, 5);
      await t.game('setState', { player: { score: 42500 } });
      await t.game('act', 'dmdClear');
      await t.game('step', 1);
      await t.waitForAnimations();
      const openM = await measure();
      t.equal([openM.text, openM.on, openM.ariaHidden, openM.opacity], ['42,500', false, 'true', 0], 'open play (no callout): #score keeps formatted text for reserved layout/fade-out while faded to opacity 0 (no visual battle with 2x DMD score)');
      t.expect(Math.abs(openM.sl.h - demoM.sl.h) <= 0.5, `open play matches demo .score-line reserved height: ${JSON.stringify(openM.sl)} vs ${JSON.stringify(demoM.sl)}`);
      await shot(t, 'w5-s3-04-desktop-open');

      // Trigger a DMD callout -> #score crossfades to opacity 1 over 120 ms with zero vertical shift
      await t.game('act', 'mode', 2);
      await t.game('step', 1);
      await t.page.waitForFunction(() => document.querySelector('#score').classList.contains('on'), null, { timeout: 5000 });
      const animsIn = await t.page.evaluate(() => document.querySelector('#score').getAnimations().map((a) => ({ dur: a.effect && a.effect.getComputedTiming().duration })));
      t.expect(animsIn.some((a) => Math.abs(a.dur - 120) <= 2), 'fade-in runs a 120 ms CSS transition animation: ' + JSON.stringify(animsIn));
      await t.waitForAnimations();
      const callM = await measure();
      t.equal([callM.text, callM.on, callM.ariaHidden, callM.opacity], ['42,500', true, null, 1], 'under DMD callout: #score fades in to opacity 1 and clears aria-hidden');
      for (const k of ['sl', 'bn', 'dmd', 'ml', 'mg']) {
        t.expect(Math.abs(callM[k].t - openM[k].t) <= 0.5 && Math.abs(callM[k].h - openM[k].h) <= 0.5, `${k} never shifts vertically when #score fades in: open=${JSON.stringify(openM[k])} callout=${JSON.stringify(callM[k])}`);
      }
      await shot(t, 'w5-s3-04-desktop-callout');

      // Clear DMD callout -> #score keeps its text while fading smoothly back to opacity 0 over 120 ms
      await t.game('act', 'dmdClear');
      await t.game('step', 1);
      await t.page.waitForFunction(() => !document.querySelector('#score').classList.contains('on'), null, { timeout: 5000 });
      const midOut = await t.page.evaluate(() => {
        const sc = document.querySelector('#score');
        return { text: sc.textContent, anims: sc.getAnimations().map((a) => ({ dur: a.effect && a.effect.getComputedTiming().duration })) };
      });
      t.equal(midOut.text, '42,500', 'fade-out keeps score digits intact so opacity visibly fades out (no hard-cut blanking)');
      t.expect(midOut.anims.some((a) => Math.abs(a.dur - 120) <= 2), 'fade-out runs a 120 ms CSS transition animation: ' + JSON.stringify(midOut.anims));
      await t.waitForAnimations();
      const afterM = await measure();
      t.equal([afterM.on, afterM.ariaHidden, afterM.opacity], [false, 'true', 0], 'post-callout: #score settles cleanly back to opacity 0');
      for (const k of ['sl', 'bn', 'dmd', 'ml', 'mg']) {
        t.expect(Math.abs(afterM[k].t - openM[k].t) <= 0.5 && Math.abs(afterM[k].h - openM[k].h) <= 0.5, `${k} never shifts vertically after #score fades out: open=${JSON.stringify(openM[k])} after=${JSON.stringify(afterM[k])}`);
      }

      // Text scale 130% on desktop still keeps zero layout jump between open play and callout
      await t.game('applySettings', { textScale: 1.3 });
      await t.waitFrames(3);
      const open130 = await measure();
      await t.game('act', 'mode', 1);
      await t.game('step', 1);
      await t.waitForAnimations();
      const call130 = await measure();
      t.expect(call130.opacity === 1 && Math.abs(call130.sl.h - open130.sl.h) <= 0.5 && Math.abs(call130.ml.t - open130.ml.t) <= 0.5, `130% text scale keeps zero .score-line jump: open=${JSON.stringify(open130.sl)} callout=${JSON.stringify(call130.sl)}`);

      // Reduced motion disables the transition and snaps opacity cleanly
      await t.game('applySettings', { motion: 'reduced', textScale: 1 });
      await t.waitFrames(2);
      const redM = await measure();
      t.equal(redM.transDur, '0s', 'reduced motion disables #score opacity transition');
      await t.game('act', 'dmdClear');
      await t.game('step', 1);
      const redOff = await measure();
      t.equal([redOff.on, redOff.opacity], [false, 0], 'reduced motion snaps immediately to opacity 0');
      await t.game('applySettings', { motion: 'full' });
    },
  },
  {
    name: 'W5-S3-04 integrated ergonomics check: 0.62x desktop .table, truthful A-P-S + soft->hard chevron, and flex-stacking portrait #b-launch at 130% text scale',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await still(t, 5);
      await t.game('applySettings', { textScale: 1.3 });
      await t.waitFrames(4);
      const m = await t.page.evaluate(() => {
        const tb = document.querySelector('#table').getBoundingClientRect();
        const btn = document.querySelector('#b-launch');
        const br = btn.getBoundingClientRect();
        const lbl = btn.querySelector('.lbl').getBoundingClientRect();
        const sk = btn.querySelector('#skill').getBoundingClientRect();
        const marks = [...btn.querySelectorAll('#skill i')].map((el) => ({ t: el.textContent, x: el.getBoundingClientRect().left }));
        const dir = btn.querySelector('.pull-dir');
        const dr = dir ? dir.getBoundingClientRect() : null;
        const sc = document.querySelector('#score');
        return {
          ratio: +(tb.width / innerHeight).toFixed(3),
          order: marks.sort((a, b) => a.x - b.x).map((q) => q.t).join('-'),
          dirOk: !!dr && dr.width > 8 && dr.height > 4 && dr.right <= br.right + 1,
          launchFlex: getComputedStyle(btn).display,
          launchH: +br.height.toFixed(1),
          lblAboveSkill: lbl.bottom <= sk.top + 0.5,
          clipped: btn.scrollWidth > btn.clientWidth + 1 || btn.scrollHeight > btn.clientHeight + 1,
          scoreOpacity: +parseFloat(getComputedStyle(sc).opacity).toFixed(3),
          scoreText: sc.textContent,
        };
      });
      t.equal(m.order, 'A-P-S', 'Launch skill marks keep physical A-P-S order (CD-WF1-04)');
      t.equal(m.dirOk, true, 'Launch shows soft->hard directional chevron');
      t.equal(m.clipped, false, 'Launch is unclipped at 130% text scale');
      if (t.viewport === 'desktop') {
        t.expect(m.ratio >= 0.6 && m.ratio <= 0.64, 'desktop .table width holds ~0.62x dvh: ' + m.ratio);
      } else {
        t.equal(m.launchFlex, 'flex', 'portrait #b-launch uses flex stacking');
        t.expect(m.launchH > 48 && m.lblAboveSkill, 'portrait #b-launch scales above 46px cleanly with .lbl above #skill at 130%: ' + JSON.stringify(m));
        t.expect(m.scoreOpacity === 1 && /^[0-9,]+$/.test(m.scoreText), 'portrait #score remains permanently visible: ' + JSON.stringify([m.scoreOpacity, m.scoreText]));
        await shot(t, 'w5-s3-04-portrait-130');
      }
      await t.game('applySettings', { textScale: 1 });
    },
  },
];
