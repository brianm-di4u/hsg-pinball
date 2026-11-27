// Pipeline wave 3, batch W3-B10: WF-5 layout & ergonomics (W5-S3-02 overlay zone budget & tablet DMD cap; W5-S3-03 phone-landscape & Title fit).
// Note: W5-P-N03 narrow split-screen regression check lives in tests/desktop-layout.test.mjs per work-order acceptance criteria.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b10', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};
const box = (t, sel) => t.page.evaluate((q) => {
  const n = document.querySelector(q);
  if (!n || n.hidden) return null;
  const r = n.getBoundingClientRect();
  return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
}, sel);
const meets = (a, b) => !!a && !!b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W5-S3-02
  {
    name: 'W5-S3-02 portrait tablet (820x1180) and narrow-tall window (800x1100) cap .dmd-frame <= 440x112 and mount #coach and #toast inside #table cleanly below .side at 100-130% text',
    viewports: ['mobile'],
    async run(t) {
      await t.page.evaluate(() => ['settings', 'stats'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      await t.game('setState', { player: { skillShots: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 6000 });
      await t.waitForAnimations();

      for (const [w, h] of [[820, 1180], [800, 1100], [390, 844]]) {
        for (const scale of [1, 1.3]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.game('applySettings', { textScale: scale });
          await t.waitFrames(5);
          await t.waitForAnimations();
          const at = `${w}x${h} ${Math.round(scale * 100)}%: `;
          const m = await t.page.evaluate(() => {
            const c = document.getElementById('coach'), to = document.getElementById('toast');
            const df = document.querySelector('.dmd-frame'), dmd = document.getElementById('dmd');
            const rb = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
            const csT = getComputedStyle(to), csC = getComputedStyle(c);
            return {
              coachParent: c.parentNode.id, toastParent: to.parentNode.id,
              coachPos: csC.position, toastPos: csT.position,
              toastWrap: csT.whiteSpace, toastSpanEllipsis: getComputedStyle(to.querySelector('span')).textOverflow,
              dmdFrame: rb(df), dmdCanvas: rb(dmd),
              side: rb(document.getElementById('side')),
              table: rb(document.getElementById('table')),
              coach: rb(c), toast: rb(to),
              score: rb(document.getElementById('score')),
              pill: rb(document.getElementById('modeline')),
              grid: rb(document.getElementById('modegrid')),
            };
          });
          t.equal([m.coachParent, m.toastParent], ['table', 'table'], at + '#coach and portrait #toast mounted inside #table');
          t.equal([m.coachPos, m.toastPos], ['absolute', 'absolute'], at + 'both use position: absolute inside #table');
          t.equal([m.toastWrap, m.toastSpanEllipsis], ['nowrap', 'ellipsis'], at + 'portrait #toast stays compact single-line with ellipsis');
          t.expect(m.dmdFrame.w <= 440.5 && m.dmdFrame.h <= 112.5, at + `portrait .dmd-frame capped <= 440x112 (${m.dmdFrame.w.toFixed(1)}x${m.dmdFrame.h.toFixed(1)})`);
          const aspect = m.dmdCanvas.w / m.dmdCanvas.h;
          t.expect(Math.abs(aspect - 4) < 0.08, at + `DMD canvas keeps 4:1 ratio (${aspect.toFixed(2)})`);
          t.expect(m.coach.t >= m.side.b - 0.5, at + `#coach starts cleanly below .side (${m.coach.t.toFixed(1)} >= ${m.side.b.toFixed(1)})`);
          t.expect(m.toast.t >= m.coach.b + 4, at + `#toast stacks cleanly below #coach (${m.toast.t.toFixed(1)} >= ${(m.coach.b + 4).toFixed(1)})`);
          for (const k of ['dmdFrame', 'score', 'pill', 'grid']) {
            t.expect(!meets(m.coach, m[k]), at + `#coach clear of ${k}`);
            t.expect(!meets(m.toast, m[k]), at + `#toast clear of ${k}`);
          }
          if (w === 820 && scale === 1) await shot(t, 'w5-s3-02-tablet-820x1180');
        }
      }
      // Opening any modal dialog suppresses both #toast and #coach immediately
      await t.game('scene', 'settings');
      await t.waitFrames(4);
      t.equal([await box(t, '#toast'), await box(t, '#coach')], [null, null], 'modal dialog suppresses both #toast and #coach');
      await t.game('applySettings', { textScale: 1 });
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
  {
    name: 'W5-S3-02 desktop and 640x768 split window mount #coach inside #table and dock #toast inside #side clear of #callout and modals',
    viewports: ['desktop'],
    async run(t) {
      await t.page.evaluate(() => ['settings', 'stats'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 40);
      await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      await t.game('setState', { player: { skillShots: 1 } });
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 6000 });
      await t.waitForAnimations();

      for (const [w, h] of [[1280, 800], [640, 768]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(5);
        const at = `${w}x${h}: `;
        const cParent = await t.page.evaluate(() => document.getElementById('coach').parentNode.id);
        const tInfo = await t.game('toast');
        const tb = await box(t, '#table'), side = await box(t, '#side'), coach = await box(t, '#coach'), toast = await box(t, '#toast');
        t.equal(cParent, 'table', at + '#coach is mounted inside #table');
        t.equal(tInfo.docked, true, at + '#toast is docked in #side .info');
        t.expect(coach.l >= tb.l && coach.r <= tb.r, at + `#coach stays centered inside #table (${coach.l.toFixed(0)}..${coach.r.toFixed(0)} in ${tb.l.toFixed(0)}..${tb.r.toFixed(0)})`);
        t.expect(toast.l >= side.l - 1 && toast.r <= side.r + 1 && !meets(toast, tb), at + '#toast stays inside #side off #table');
        t.expect(!meets(toast, coach), at + '#toast clear of #coach');
        if (w === 640) await shot(t, 'w5-s3-02-split-coach-toast');
      }
      await t.page.setViewportSize({ width: 1280, height: 800 });
    },
  },
];
