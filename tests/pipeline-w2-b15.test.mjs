// Pipeline wave 2, batch W2-B15: agency & onboarding funnels (W2-S4-03, W2-S4-01; W2-P-N02 and W2-S4-02 verified already_done).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, MODES } from '../src/js/sim/rules.js';
import { DMD, textWidth, DW } from '../src/js/ui/dmd.js';
import { GOAL_LINE } from '../src/js/ui/coach.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b15', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const T = compileTable(spec);

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-S4-03
  {
    name: 'W2-S4-03 newGame() emits one immediate 1.4 s Ball-1 DMD cue naming both the lit skill lane and first rotating mode without scrolling',
    node: true,
    async run(t) {
      const disp = new DMD();
      for (let m = 0; m < MODES.length; m++) {
        const G = createGame(T, { seed: 10 + m });
        newGame(G, { balls: 3, seed: 10 + m, firstMode: m });
        const dmds = G.cues.filter((c) => c.k === 'dmd');
        t.equal(dmds.length, 1, `mode ${m}: exactly one Ball-1 DMD cue (was two totaling 3.6 s)`);
        const c = dmds[0];
        const lane = 'SPA'[G.ball.skillLane];
        t.equal(c.ms, 1400, `mode ${m}: cue duration is 1400 ms`);
        t.equal(c.text, 'BALL 1 · LANE ' + lane, `mode ${m}: title names Ball 1 and lit skill lane ${lane}`);
        t.equal(c.sub, 'FIRST: ' + MODES[m].name, `mode ${m}: subtitle names rotating first mode`);
        t.expect(textWidth(c.text) <= DW - 2 && textWidth(c.sub) <= DW - 2, `mode ${m}: fits 128 px DMD without scrolling (${textWidth(c.text)}, ${textWidth(c.sub)})`);
        t.equal(disp.scrollMs(c), 0, `mode ${m}: scrollMs is 0 so total display time stays 1400 ms`);
      }
      const plain = createGame(T, { seed: 25 });
      newGame(plain, { balls: 3, seed: 25 });
      const dmds = plain.cues.filter((c) => c.k === 'dmd');
      t.equal(dmds.length, 1, 'without firstMode: one Ball-1 cue');
      t.equal([dmds[0].text, dmds[0].sub, dmds[0].ms], ['BALL 1 · LANE ' + 'SPA'[plain.ball.skillLane], 'SKILL SHOT', 1400], 'without firstMode: names skill lane and SKILL SHOT for 1.4 s');
    },
  },
  {
    name: 'W2-S4-03 Title shows GOAL_LINE, concise Daily cue, and interactive Easy/Standard/Expert pill with sharp non-blurred backdrop and above-the-fold fit across desktop, 320x568, 844x390 and 568x320',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => { localStorage.removeItem('hsg-pinball:settings'); localStorage.removeItem('hsg-pinball:resume'); localStorage.removeItem('hsg-pinball:daily'); });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('scene', 'title');
      await t.waitFrames(3);

      // 1. GOAL_LINE, Daily cue, single primary Play CTA, sharp unblurred backdrop
      const info = await t.page.evaluate(() => {
        const sc = document.querySelector('.screens'), cs = getComputedStyle(sc);
        const primaries = [...document.querySelectorAll('.screen.title .btn.primary')].map((b) => b.id);
        const diffBtns = [...document.querySelectorAll('#t-diff [data-tdiff]')].map((b) => ({ diff: b.dataset.tdiff, pressed: b.getAttribute('aria-pressed'), on: b.classList.contains('is-on') }));
        return {
          goal: (document.querySelector('#t-goal') || {}).textContent || '',
          rank: (document.querySelector('#t-rank') || {}).textContent || '',
          backdrop: cs.backdropFilter,
          webkitBackdrop: cs.webkitBackdropFilter,
          primaries,
          diffBtns,
        };
      });
      t.equal(info.goal.trim(), GOAL_LINE, 'Title displays GOAL_LINE');
      t.expect(/daily/i.test(info.rank), 'Title shows concise Daily cue: ' + info.rank);
      t.equal(info.primaries, ['b-play'], 'Play is the sole primary CTA on Title');
      t.equal(info.backdrop, 'none', 'backdrop-filter blur removed so attract showcase stays sharp');
      t.equal(info.diffBtns, [
        { diff: 'easy', pressed: 'false', on: false },
        { diff: 'standard', pressed: 'true', on: true },
        { diff: 'expert', pressed: 'false', on: false },
      ], 'interactive Easy/Standard/Expert pill defaults to Standard');

      // 2. Interactive difficulty pill switches difficulty in place, persists, and updates #t-diff text
      await t.page.evaluate(() => { window.__bPlayRef = document.querySelector('#b-play'); });
      await t.page.click('[data-tdiff="expert"]');
      const afterExp = await t.page.evaluate(() => ({
        sameNode: document.querySelector('#b-play') === window.__bPlayRef,
        diff: window.__game.getState().settings.difficulty,
        saved: JSON.parse(localStorage.getItem('hsg-pinball:settings')).difficulty,
        text: document.querySelector('#t-diff').textContent,
        pressed: document.querySelector('[data-tdiff="expert"]').getAttribute('aria-pressed'),
        stdPressed: document.querySelector('[data-tdiff="standard"]').getAttribute('aria-pressed'),
      }));
      t.equal(afterExp.sameNode, true, 'clicking difficulty patches in place without rebuilding Title DOM');
      t.equal([afterExp.diff, afterExp.saved, afterExp.pressed, afterExp.stdPressed], ['expert', 'expert', 'true', 'false'], 'Expert selected and saved');
      t.expect(/Expert table/.test(afterExp.text), '#t-diff reflects Expert table');
      await t.page.click('[data-tdiff="easy"]');
      t.equal((await t.state()).settings.difficulty, 'easy', 'Easy selected');
      await t.page.click('[data-tdiff="standard"]');
      t.equal((await t.state()).settings.difficulty, 'standard', 'Standard restored');

      // 3. Contrast check on Title (including active difficulty pill)
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Title contrast >= 4.5:1: ' + JSON.stringify(contrast.fails.slice(0, 3)));

      // 4. Above-the-fold layout check across key viewports
      const sizes = t.viewport === 'desktop' ? [[1280, 800], [1024, 600]] : [[390, 844], [320, 568], [844, 390], [568, 320]];
      for (const [w, h] of sizes) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.waitFrames(4);
        const at = `${w}x${h}: `;
        const m = await t.page.evaluate(() => {
          const card = document.querySelector('.screen.title');
          const cr = card.getBoundingClientRect();
          const box = (q) => { const n = document.querySelector(q); if (!n) return null; const r = n.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
          const btns = [...card.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.tdiff, w: r.width, h: r.height, b: r.bottom, t: r.top }; });
          return {
            vw: innerWidth, vh: innerHeight,
            scrollH: card.scrollHeight, clientH: card.clientHeight,
            docOver: document.documentElement.scrollWidth - innerWidth,
            card: { l: cr.left, t: cr.top, r: cr.right, b: cr.bottom },
            goal: box('#t-goal'), credits: box('#b-credits'), diff: box('#t-diff'), rank: box('#t-rank'),
            btns,
          };
        });
        t.expect(m.docOver <= 0, at + 'no horizontal overflow');
        t.expect(m.scrollH <= m.clientH + 1, at + `Title fits without scrolling (${m.scrollH} <= ${m.clientH})`);
        t.expect(m.card.t >= 0 && m.card.b <= h + 0.5, at + 'Title card inside viewport vertically: ' + JSON.stringify(m.card));
        for (const [k, b] of [['goal', m.goal], ['credits', m.credits], ['diff', m.diff], ['rank', m.rank]]) {
          t.expect(b && b.h > 0 && b.b <= h + 0.5 && b.b <= m.card.b + 0.5, at + `${k} visible above the fold: ` + JSON.stringify(b));
        }
        const small = m.btns.filter((b) => b.w < 43.9 || b.h < 43.9);
        t.equal(small, [], at + 'every Title button >= 44x44 px');
        await shot(t, `w2-s4-03-title-${w}x${h}`);
      }
      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
    },
  },
  {
    name: 'W2-S4-03 Ball-1 intro clears to SKILL SHOT: LANE after 1.4 s (not 3.6 s)',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => { localStorage.setItem('hsg-pinball:stats', JSON.stringify({ v: 1, started: 2 })); });
      await t.reload();
      await t.waitIdle(30000);
      await t.page.evaluate(() => { window.__game.ladder = true; window.__game.applySettings({ tipsSeen: true }); });
      await t.game('act', 'clock', 100000);
      await t.game('scene', 'game');
      await t.game('pause');
      await t.game('step', 1);
      let s = await t.state();
      const lane = 'SPA'[s.ball.skillLane];
      t.equal(s.dmd.text, 'BALL 1 · LANE ' + lane, 'immediate Ball-1 banner names skill lane');
      t.equal(s.dmd.sub, 'FIRST: RAID! 1967', 'and names first rotating mode');
      t.equal(s.dmd.queue, [], 'no second 1.8 s banner queued behind it');
      await t.game('act', 'clock', 101500);
      await t.game('step', 0);
      s = await t.state();
      t.equal(s.dmd.text, null, 'banner cleared by 1.5 s (1.4 s cue)');
      t.equal(s.dmd.line, 'SKILL SHOT: LANE ' + lane, 'SKILL SHOT: LANE is immediately visible on serve');
      await t.game('act', 'clock', null);
    },
  },
];
