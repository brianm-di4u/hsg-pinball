// Pipeline wave 2, batch W2-B15: agency & onboarding funnels (W2-S4-03, W2-S4-01; W2-P-N02 and W2-S4-02 verified already_done).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, IDLE_ARROW, COACH_SPOT } from '../src/js/sim/lamps.js';
import { DMD, textWidth, DW } from '../src/js/ui/dmd.js';
import { GOAL_LINE, STEPS, TIP_MAX_WORDS, KINDS, tipText, createCoach } from '../src/js/ui/coach.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b15', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const T = compileTable(spec);
const L = buildLamps();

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
  // ------------------------------------------------------------------------------------------------------ W2-S4-01
  {
    name: 'W2-S4-01 coach survives Ball-1 ball saves and kickbacks, advances on bathhouse/vapors events, ends on genuine Ball-2 serve, and keeps every tip <= 12 words',
    node: true,
    async run(t) {
      for (let i = 0; i < STEPS.length; i++) for (const k of KINDS) {
        const w = tipText(i, k).trim().split(/\s+/).length;
        t.expect(w <= TIP_MAX_WORDS, `${STEPS[i].id}/${k}: ${w} words <= ${TIP_MAX_WORDS}`);
      }
      const mkHost = () => { const log = []; return { log, show: (text, id) => log.push(['show', id, text]), hide: () => log.push(['hide']), say: (text) => log.push(['say', text]), done: (s) => log.push(['done', s]) }; };
      // 1. Ball-1 ball save / kickback returning to shooter lane preserves tips 2-4 and pauses dwell timer
      let h = mkHost(), c = createCoach(h);
      c.start(0, 1);
      c.poll({ t: 1, lane: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'flip'], 'launch advances to flip');
      // Early Ball-1 save returns ball to shooter lane for 2 s
      c.poll({ t: 2, lane: true, balls: 1, ball: 1 });
      c.poll({ t: 4, lane: true, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'flip'], 'Ball-1 save/kickback in shooter lane does NOT abort coach');
      t.equal(h.log.filter((x) => x[0] === 'done').length, 0, 'done() not called on Ball-1 save');
      // Ball launches back out, player flips -> goal tip
      c.poll({ t: 4.5, lane: false, balls: 1, ball: 1 });
      c.note('flip');
      c.poll({ t: 5.5, lane: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'goal'], 'advances to goal tip after flip');
      // Another Ball-1 kickback during goal tip pauses the 6 s dwell timer instead of aborting or expiring it
      c.poll({ t: 6.5, lane: true, balls: 1, ball: 1 });
      c.poll({ t: 12.0, lane: true, balls: 1, ball: 1 });
      c.poll({ t: 12.1, lane: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'goal'], 'goal tip survives kickback and its dwell timer paused while in lane');
      // Event-gated completion: hitting a bathhouse advances goal -> vapors without waiting 6 s
      c.note('bathhouse');
      c.poll({ t: 12.3, lane: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'vapors'], 'bathhouse hit advances goal tip to vapors');
      // Event-gated completion: entering Vapors finishes coach cleanly
      c.note('vapors');
      c.poll({ t: 13.2, lane: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId, h.log[h.log.length - 1]], [false, null, ['done', false]], 'vapors event finishes onboarding cleanly');

      // 2. Genuine Ball-2 serve (ball > 1) ends onboarding cleanly
      h = mkHost(); c = createCoach(h);
      c.start(0, 1);
      c.poll({ t: 1, lane: false, balls: 1, ball: 1 });
      c.poll({ t: 3, lane: true, balls: 1, ball: 2 });
      t.equal([c.active, h.log[h.log.length - 1]], [false, ['done', false]], 'genuine Ball-2 serve finishes onboarding');
    },
  },
  {
    name: 'W2-S4-01 lampStates() spotlights Bathhouse Row during goal step and arrowVapors during vapors step while dimming unrelated idle arrows (and steady under reduced motion)',
    node: true,
    async run(t) {
      const mk = () => {
        const G = createGame(T, { seed: 9 });
        newGame(G, { balls: 3, seed: 9 });
        G.ball.inLane = false; G.ball.launched = true; G.ball.skillUntil = 0; G.lampShow = null;
        G.f.lockLit = false;   // a game starts with lock 1 lit (OQ-WF7-W2-01); the idle arrows are read with none lit, the earned lock below
        return G;
      };
      const G = mk();
      const times = Array.from({ length: 120 }, (_, i) => i / 60);
      const peak = (step, name, red = false) => Math.max(...times.map((tt) => lampStates(G, L, tt, red, step)[name]));
      const floor = (step, name, red = false) => Math.min(...times.map((tt) => lampStates(G, L, tt, red, step)[name]));

      // Baseline (no coach spotlight): unhit bathhouses dark (CD-WF2-07), idle arrows at IDLE_ARROW (0.12)
      t.equal(peak(null, 'bhSuperior'), 0, 'no coach: unhit bathhouse dark');
      t.equal(peak(null, 'arrowRamp'), IDLE_ARROW, 'no coach: idle arrow at IDLE_ARROW');
      t.equal(lampStates(G, L, 0.4, false, 'plunge'), lampStates(G, L, 0.4, false, null), 'plunge step leaves lamps unchanged');

      // 'goal' step: spotlights all 8 bathhouses gently (rowLo..rowHi full, rowCalm reduced) and dims unrelated idle arrows
      for (const b of BATHHOUSES) {
        const hi = peak('goal', 'bh' + b), lo = floor('goal', 'bh' + b);
        t.expect(hi >= COACH_SPOT.rowHi - 0.02 && lo <= COACH_SPOT.rowLo + 0.02, `goal full: bh${b} pulses gently (${lo.toFixed(2)}..${hi.toFixed(2)})`);
        t.equal([floor('goal', 'bh' + b, true), peak('goal', 'bh' + b, true)], [COACH_SPOT.rowCalm, COACH_SPOT.rowCalm], `goal reduced: bh${b} steady at ${COACH_SPOT.rowCalm}`);
      }
      for (const a of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock', 'arrowVapors']) {
        t.equal(peak('goal', a), COACH_SPOT.dimArrow, `goal full: ${a} dimmed to ${COACH_SPOT.dimArrow}`);
        t.equal(peak('goal', a, true), COACH_SPOT.dimArrow, `goal reduced: ${a} dimmed to ${COACH_SPOT.dimArrow}`);
      }
      // Earned lockLit is never suppressed by coach spotlight
      G.f.lockLit = true;
      t.equal(peak('goal', 'arrowLock'), 1, 'goal: earned arrowLock stays lit');
      G.f.lockLit = false;

      // 'vapors' step: spotlights arrowVapors at full 1.0 and dims unrelated idle arrows
      t.equal(peak('vapors', 'arrowVapors'), 1, 'vapors full: arrowVapors spotlights at 1.0');
      t.equal([floor('vapors', 'arrowVapors', true), peak('vapors', 'arrowVapors', true)], [1, 1], 'vapors reduced: arrowVapors steady 1.0');
      for (const a of ['arrowRamp', 'arrowOrbit', 'arrowReserve', 'arrowLock']) {
        t.equal(peak('vapors', a), COACH_SPOT.dimArrow, `vapors: unrelated ${a} dimmed to ${COACH_SPOT.dimArrow}`);
      }
      t.equal(peak('vapors', 'bhSuperior'), 0, 'vapors: unhit bathhouse back to dark');

      // Active mode overrides coach spotlight completely
      api.startMode(G, 1);   // Derby Day: wants Ramp, Orbit, Reserve
      for (let i = 0; i < 300; i++) tick(G);
      G.lampShow = null;
      for (const a of ['arrowRamp', 'arrowOrbit', 'arrowReserve']) {
        t.equal(peak('goal', a), 1, `active Derby mode: ${a} stays at 1.0 despite coach goal step`);
      }
    },
  },
  {
    name: 'W2-S4-01 live page: Ball-1 ball save preserves coach into goal & vapors tips with live lamp spotlights and event-gated progression',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => ['settings', 'stats', 'resume', 'scores', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 6000 });

      // Launch ball out of lane -> flip tip
      await t.game('act', 'plunge', 0.9);
      await t.game('step', 100);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'flip', null, { timeout: 6000 });

      // Trigger an early Ball-1 ball save: ball drains and autoLaunch puts a ball back in the shooter lane
      await t.page.evaluate(() => {
        const g = window.__game, s = g.getState();
        g.setState({ ball: { saveUntil: s.t + 30 } });
        g.act('placeBall', 242, 40, 0, -1600);
        for (let i = 0; i < 160 && !g.getState().physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150); i++) g.step(1);
      });
      await t.waitFrames(4);
      let c = await t.game('coach');
      const sLane = await t.state();
      t.expect(sLane.physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150), 'saved Ball 1 is sitting in shooter lane');
      t.equal([c.active, c.stepId, c.seen], [true, 'flip', false], 'Ball-1 ball save did NOT abort coach or mark tipsSeen');

      // Let saved ball auto-launch back into play, keep ball clear of drain, let coachFrame observe ball back out of lane, then flip -> goal tip
      await t.game('step', 180);
      await t.game('act', 'clearBalls');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') await t.tap([100, 600]); else await t.page.keyboard.press('z');
      await t.game('step', 100);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'goal', null, { timeout: 6000 });
      await t.waitFrames(3);
      let st = await t.state();
      t.expect(st.lamps.bhSuperior >= COACH_SPOT.rowLo - 0.01 && st.lamps.bhLamar >= COACH_SPOT.rowLo - 0.01, 'goal tip spotlights Bathhouse Row live: ' + st.lamps.bhSuperior);
      t.equal(st.lamps.arrowRamp, COACH_SPOT.dimArrow, 'goal tip dims unrelated arrowRamp');
      await shot(t, 'w2-s4-01-coach-goal');

      // Hit a bathhouse target -> event-gated jump to vapors tip with arrowVapors spotlight
      await t.game('step', 100);   // > 0.7 s dwell
      await t.game('act', 'switch', 'bhSuperior');
      await t.game('step', 4);
      await t.page.waitForFunction(() => window.__game.coach().stepId === 'vapors', null, { timeout: 6000 });
      await t.waitFrames(3);
      st = await t.state();
      t.expect(st.lamps.arrowVapors >= 0.15 && st.lamps.arrowOrbit === COACH_SPOT.dimArrow, 'vapors tip spotlights arrowVapors and dims arrowOrbit: ' + JSON.stringify({ vap: st.lamps.arrowVapors, orb: st.lamps.arrowOrbit }));
      await shot(t, 'w2-s4-01-coach-vapors');

      // On phone landscape, #coach stays docked in #side clear of #table
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 844, height: 390 });
        await t.waitFrames(5);
        const dock = await t.page.evaluate(() => {
          const co = document.querySelector('#coach'), tb = document.querySelector('#table').getBoundingClientRect(), cr = co.getBoundingClientRect();
          return { parent: co.parentNode.id, clear: cr.left >= tb.right - 0.5 || cr.right <= tb.left + 0.5 };
        });
        t.equal(dock, { parent: 'side', clear: true }, 'phone landscape docks #coach in #side clear of #table');
        await t.page.setViewportSize({ width: 390, height: 844 });
      }

      // Starting a mode (Vapors entry) after 0.7 s finishes the vapors tip cleanly
      await t.game('step', 100);
      await t.game('act', 'mode', 0);
      await t.game('step', 4);
      await t.page.waitForFunction(() => !window.__game.coach().active, null, { timeout: 6000 });
      c = await t.game('coach');
      t.equal([c.active, c.shown, c.seen], [false, false, true], 'mode start finishes vapors tip and marks tipsSeen');
    },
  },
];
