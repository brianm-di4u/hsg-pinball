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
    name: 'W5-S3-02 desktop and 640x768 split window dock #coach and #toast inside #side clear of #callout and modals',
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
        t.equal(cParent, 'side', at + '#coach is mounted inside #side');
        t.equal(tInfo.docked, true, at + '#toast is docked in #side .info');
        t.expect(coach.l >= side.l && coach.r <= side.r && coach.b <= h && !meets(coach, tb), at + '#coach stays inside the side rail and off the whole field');
        for (const id of ['#modegrid', '#modeline', '#b-launch', '#gauge']) t.expect(!meets(coach, await box(t, id)), at + 'lesson clear of ' + id);
        t.expect(toast.l >= side.l - 1 && toast.r <= side.r + 1 && !meets(toast, tb), at + '#toast stays inside #side off #table');
        t.expect(!meets(toast, coach), at + '#toast clear of #coach');
        if (w === 640) await shot(t, 'w5-s3-02-split-coach-toast');
      }
      await t.page.setViewportSize({ width: 1280, height: 800 });
    },
  },
  // ------------------------------------------------------------------------------------------------------ W5-S3-03
  {
    name: 'W5-S3-03 phone landscape uses shared --table-w clamp(220px, 74dvh, 56vw), 0.08 .t-big formula, and 0.14em nowrap .t-small with .glass visible',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, textScale: 1 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 60);
      for (const [w, h] of [[844, 390], [568, 320], [667, 375], [460, 480]]) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(4);
        const at = `${w}x${h}: `;
        const m = await t.page.evaluate(() => {
          const tb = document.getElementById('table').getBoundingClientRect();
          const ga = document.querySelector('.glass-art').getBoundingClientRect();
          const sm = document.querySelector('.glass-title .t-small');
          const bg = document.querySelector('.glass-title .t-big');
          const csSm = getComputedStyle(sm), csBg = getComputedStyle(bg);
          const spanBox = (n) => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return { l: b.left, r: b.right, rows: new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size }; };
          return {
            tableW: tb.width, ga: { l: ga.left, r: ga.right, w: ga.width },
            smSpacing: parseFloat(csSm.letterSpacing), smFont: parseFloat(csSm.fontSize), smWrap: csSm.whiteSpace, smBox: spanBox(sm),
            bgFont: parseFloat(csBg.fontSize), bgBox: spanBox(bg),
          };
        });
        const wantW = Math.max(220, Math.min(h * 0.74, w * 0.56));
        t.expect(Math.abs(m.tableW - wantW) < 1.5, at + `.table width matches clamp(220px, 74dvh, 56vw): ${m.tableW.toFixed(1)} vs ${wantW.toFixed(1)}`);
        t.expect(m.ga.w >= 70, at + `.glass stays visible (${m.ga.w.toFixed(0)}px, CD-WF2-04)`);
        t.equal(m.smWrap, 'nowrap', at + '.t-small has white-space: nowrap');
        t.expect(Math.abs(m.smSpacing / m.smFont - 0.14) < 0.02, at + `.t-small letter-spacing is 0.14em (${(m.smSpacing / m.smFont).toFixed(3)}em)`);
        t.expect(m.smBox.rows === 1 && m.bgBox.rows === 1, at + 'title lines stay single-line');
        const wantBig = Math.max(9.6, Math.min((w - wantW) * 0.08, 32));
        t.expect(Math.abs(m.bgFont - wantBig) < 1.2, at + `.t-big tracks (100vw - --table-w) * 0.08 (${m.bgFont.toFixed(1)} vs ${wantBig.toFixed(1)})`);
        t.expect(m.bgBox.l >= m.ga.l - 1 && m.bgBox.r <= m.ga.r + 1, at + '.t-big fits inside .glass-art');
        if (w === 844) await shot(t, 'w5-s3-03-landscape-844x390');
      }
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
  {
    name: 'W5-S3-03 Title screen keeps Credits, difficulty pill, and hints above the fold at 100% and 130% --text-scale on 844x390, 568x320, 320x568, and 360x640',
    viewports: ['mobile'],
    async run(t) {
      await t.page.evaluate(() => ['settings', 'resume', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('scene', 'title');
      for (const [w, h] of [[844, 390], [568, 320], [320, 568], [360, 640]]) {
        for (const scale of [1, 1.3]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.game('applySettings', { textScale: scale });
          await t.waitFrames(4);
          const at = `${w}x${h} ${Math.round(scale * 100)}%: `;
          const m = await t.page.evaluate(() => {
            const card = document.querySelector('.screen.title');
            const cr = card.getBoundingClientRect();
            const rb = (q) => { const n = document.querySelector(q); if (!n) return null; const r = n.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
            const btns = [...card.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.tdiff, w: r.width, h: r.height }; });
            return {
              scrollH: card.scrollHeight, clientH: card.clientHeight,
              over: document.documentElement.scrollWidth - innerWidth,
              card: { t: cr.top, b: cr.bottom },
              art: rb('.screen.title .title-art'),
              credits: rb('#b-credits'), diff: rb('#t-diff'), rank: rb('#t-rank'),
              btns,
            };
          });
          t.expect(m.over <= 0, at + 'no horizontal overflow');
          t.expect(m.scrollH <= m.clientH + 1, at + `Title fits above fold without scrolling (${m.scrollH} <= ${m.clientH})`);
          t.expect(m.credits && m.credits.b <= h + 0.5 && m.credits.b <= m.card.b + 0.5, at + `Credits above fold (${m.credits && m.credits.b.toFixed(1)} <= ${h})`);
          t.expect(m.diff && m.diff.b <= h + 0.5 && m.rank && m.rank.b <= h + 0.5, at + 'difficulty pill and rank/daily hint above fold');
          if (w <= 360) t.expect(m.art && Math.abs(m.art.h - 84) <= 1, at + `<=360px portrait .title-art is 84px (${m.art && m.art.h})`);
          const small = m.btns.filter((b) => b.w < 43.9 || b.h < 43.9);
          t.equal(small, [], at + 'every Title button >= 44x44 px');
          if (scale === 1.3 && (w === 844 || w === 320)) await shot(t, `w5-s3-03-title-${w}x${h}-130`);
        }
      }
      await t.game('applySettings', { textScale: 1 });
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
];
