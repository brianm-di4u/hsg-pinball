// Dec 12 Wave 4, Batch W4-B03: W2-S4-02 (pb-coach-idle-serve)
// Patient first serve advances only on real shooter-lane departure, preserves device verb & gold mark
// through 61 s idle wait, lane changes, cancelled pulls, and pause/resume, distinguishes the first
// manual serve from returned ball saves vs new manual serves, and never restarts on a later save.
import fs from 'node:fs';
import path from 'node:path';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel, launchReady } from '../src/js/sim/rules.js';
import { STEPS, KINDS, createCoach, tipText } from '../src/js/ui/coach.js';

const T = compileTable(spec);
const SHOT_DIR = process.env.W4_B03_SHOT_DIR || '';
const saveShot = async (t, name) => {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
};
const LAUNCH_RE = /Hold (Space|Launch|A)\.|Release at the gold mark|Launch is ready/i;
const mkHost = () => {
  const log = [];
  return {
    log,
    show: (text, id) => log.push(['show', id, text]),
    hide: () => log.push(['hide']),
    say: (text) => log.push(['say', text]),
    done: (skipped) => log.push(['done', skipped]),
  };
};

async function freshServe(t, { width, height } = {}) {
  const mobile = t.viewport === 'mobile';
  if (width && height) await t.page.setViewportSize({ width, height });
  await t.page.evaluate(() => {
    ['settings', 'stats', 'resume', 'scores', 'scores5', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k));
  });
  await t.reload();
  await t.waitIdle(30000);
  if (width && height) {
    await t.page.setViewportSize({ width, height });
    await t.page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  }
  await t.game('applySettings', { tipsSeen: false, difficulty: 'standard', sound: false, motion: 'reduced' });
  await t.page.evaluate(() => { window.__game.readyMs = 0; });
  if (mobile) {
    const b = await t.page.locator('#b-play').boundingBox();
    await t.tap([b.x + b.width / 2, b.y + b.height / 2]);
  } else {
    await t.page.click('#b-play');
  }
  await t.page.waitForFunction(() => window.__game.getState().screen === null && window.__game.getState().ball.inLane, null, { timeout: 10000 });
  await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 10000 });
}

async function tapLowerLeft(t) {
  const r = await t.page.locator('#table').boundingBox();
  await t.tap([r.x + r.width * 0.25, r.y + r.height * 0.78]);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W2-S4-02 Node deterministic checks
  {
    name: 'W2-S4-02 (pb-coach-idle-serve) Node: patient 61 s serve stays on plunge through lane changes, cancelled pulls, and mid-lane ascent; advances only on real departure; distinguishes returned saves from new manual serves',
    node: true,
    async run(t) {
      // 1. Deterministic coach.poll() trace across 61 s idle, device changes, lane change, mid-lane ascent, real departure, flip, returned save, and new manual serve
      const h = mkHost();
      const c = createCoach(h);
      t.equal(STEPS[0].id, 'plunge', 'opening step is plunge');
      t.equal(STEPS[0].max, undefined, 'plunge step has no idle timeout max');

      c.start(0, 1);
      t.equal([c.active, c.step, c.stepId], [true, 0, 'plunge'], 'starts on plunge');

      // Idle past the old 40 s timeout all the way to 61 s
      for (const tt of [1, 39, 40.01, 50, 61]) {
        c.poll({ t: tt, lane: true, manual: true, returned: false, balls: 1, ball: 1 });
        t.equal([c.active, c.step, c.stepId], [true, 0, 'plunge'], `t=${tt} s at rest stays on plunge`);
      }

      // Device switches during the idle serve preserve device verb + release + gold mark without advancing
      for (const [kind, verb] of [['touch', 'Launch'], ['pad', 'A'], ['key', 'Space']]) {
        c.setKind(kind);
        c.poll({ t: 61.1, lane: true, manual: true, returned: false, balls: 1, ball: 1 });
        t.equal(c.stepId, 'plunge', `device ${kind} stays on plunge after 61 s`);
        t.expect(c.text.includes(verb) && /release/i.test(c.text) && /gold mark/i.test(c.text), `${kind} verb/mark: "${c.text}"`);
      }

      // Early lane change via flipper input during plunge does not advance plunge or pre-complete flip
      c.note('flip');
      c.poll({ t: 61.2, lane: true, manual: true, returned: false, balls: 1, ball: 1 });
      t.equal(c.stepId, 'plunge', 'lane-change flip during plunge does not advance plunge');

      // Mid-lane ascent (left resting pocket y>=150, lane=false, but manual=true because G.ball.inLane is still true before shooterLane exit)
      c.poll({ t: 61.5, lane: false, manual: true, returned: false, balls: 1, ball: 1 });
      t.equal(c.stepId, 'plunge', 'mid-lane ascent before shooterLane departure stays on plunge');

      // Real departure (lane=false, manual=false) starts the flip lesson and resets pre-launch flip note
      c.poll({ t: 62.0, lane: false, manual: false, returned: false, balls: 1, ball: 1 });
      t.equal([c.active, c.step, c.stepId], [true, 1, 'flip'], 'real departure advances plunge -> flip');
      t.equal(h.log[h.log.length - 1], ['say', tipText(1, 'key')], 'real departure announces flip verb');

      // Without a post-departure flip, dwell past 0.7 s stays on flip (pre-launch lane change did NOT satisfy flip)
      c.poll({ t: 62.8, lane: false, manual: false, returned: false, balls: 1, ball: 1 });
      t.equal(c.stepId, 'flip', 'pre-launch lane change does not pre-satisfy flip step');

      // Post-departure flip advances flip -> goal
      c.note('flip');
      c.poll({ t: 63.0, lane: false, manual: false, returned: false, balls: 1, ball: 1 });
      t.equal(c.stepId, 'goal', 'post-departure flip advances flip -> goal');

      // Returned Ball-1 save pauses dwell on goal and NEVER restarts plunge
      c.poll({ t: 63.5, lane: true, manual: false, returned: true, balls: 1, ball: 1 });
      c.poll({ t: 70.5, lane: true, manual: false, returned: true, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'goal'], 'Ball-1 returned save keeps goal active and never restarts plunge');
      c.poll({ t: 70.6, lane: false, manual: false, returned: false, balls: 1, ball: 1 });
      t.equal([c.active, c.stepId], [true, 'goal'], 'goal dwell paused cleanly across Ball-1 returned save');

      // Fresh manual serve on the SAME ball number (e.g. Ball-1 Extra Ball SHOOT AGAIN) is distinguished from a returned save
      c.poll({ t: 71.0, lane: true, manual: true, returned: false, balls: 1, ball: 1 });
      t.equal([c.active, c.armed, h.log[h.log.length - 1]], [false, true, ['done', false]], 'fresh manual Extra Ball serve hands off opening tips while keeping contextual ladder armed');

      // Pending contextual tip defers while a fresh manual serve ascends the shooter lane, then pops on real departure
      t.equal(c.trigger('lock', 71.2, true, true), true, 'contextual lock tip queues while in lane');
      c.poll({ t: 71.5, lane: false, manual: true, returned: false, balls: 1, ball: 1, lockReady: true });
      t.equal(c.active, false, 'pending contextual tip waits during mid-lane manual ascent');
      c.poll({ t: 71.9, lane: false, manual: false, returned: false, balls: 1, ball: 1, lockReady: true });
      t.equal([c.active, c.stepId], [true, 'lock'], 'pending contextual tip pops on real departure');

      // 2. Voluntary Skip after 61 s idle ends tips permanently and never restarts on later saves
      const hs = mkHost();
      const cs = createCoach(hs);
      cs.start(0, 1);
      cs.poll({ t: 61, lane: true, manual: true, returned: false, balls: 1, ball: 1 });
      t.equal(cs.stepId, 'plunge', 'still on plunge at 61 s before skip');
      cs.skip();
      t.equal([cs.active, cs.armed, cs.skipped, hs.log[hs.log.length - 1]], [false, false, true, ['done', true]], 'voluntary Skip after 61 s ends and disarms coach');
      cs.poll({ t: 62, lane: false, manual: false, returned: false, balls: 1, ball: 1 });
      cs.poll({ t: 65, lane: true, manual: false, returned: true, balls: 1, ball: 1 });
      t.equal([cs.active, cs.stepId], [false, null], 'neither launch nor later save restarts skipped coach');

      // 3. Deterministic physics + coach simulation: 61 s wait -> lane change -> deep cancel -> launch ascent vs shooterLane departure
      const G = createGame(T, { seed: 7 });
      newGame(G, { balls: 3, seed: 7 });
      const hp = mkHost();
      const cp = createCoach(hp);
      cp.start(G.t, G.player.ball);
      const pollSim = () => {
        const manual = G.ball.inLane;
        const inShooter = G.w.balls.some((b) => !b.held && b.x > 480 && b.y < 150);
        cp.poll({ t: G.t, lane: manual || inShooter, balls: G.w.balls.length, ball: G.player.ball, manual, returned: !manual && inShooter });
      };
      for (let i = 0; i < 7320; i++) tick(G);
      pollSim();
      t.expect(G.t >= 61 && G.ball.inLane && launchReady(G), `after 61 s sim wait: t=${G.t.toFixed(2)}, inLane=${G.ball.inLane}`);
      t.equal(cp.stepId, 'plunge', 'sim 61 s idle stays on plunge');

      // Change lane + deep pull cancel
      const lane0 = G.ball.skillLane;
      flipper(G, 'L', true); cp.note('flip'); tick(G); flipper(G, 'L', false); tick(G);
      t.expect(G.ball.skillLane !== lane0, `lane rotated ${lane0} -> ${G.ball.skillLane}`);
      plunger(G, true);
      for (let i = 0; i < 90; i++) tick(G);
      plungerCancel(G);
      for (let i = 0; i < 10; i++) tick(G);
      pollSim();
      t.expect(G.ball.inLane && !G.ball.launched && launchReady(G) && Math.abs(G.w.balls[0].y - 103.5) < 1, 'deep cancel keeps ball seated on first serve');
      t.equal(cp.stepId, 'plunge', 'cancelled pull keeps plunge tip active');

      // Launch: verify mid-lane ascent (y > 160 with G.ball.inLane still true) stays on plunge, then departure advances to flip
      plunger(G, true);
      for (let i = 0; i < 60; i++) tick(G);
      plunger(G, false);
      let midLaneChecked = false, departed = false;
      for (let k = 1; k <= 140; k++) {
        tick(G);
        pollSim();
        const b = G.w.balls[0];
        if (b && b.y > 180 && G.ball.inLane) {
          midLaneChecked = true;
          t.equal(cp.stepId, 'plunge', `tick ${k} mid-lane y=${b.y.toFixed(1)} still inLane stays on plunge`);
        }
        if (!G.ball.inLane) {
          departed = true;
          t.equal(cp.stepId, 'flip', `tick ${k} real departure advances to flip`);
          break;
        }
      }
      t.equal([midLaneChecked, departed], [true, true], 'exercised both mid-lane ascent and real shooterLane departure');
      t.equal(KINDS.every((k) => /release/i.test(tipText(0, k)) && /gold mark/i.test(tipText(0, k))), true, 'all device plunge verbs name release and gold mark');
    },
  },

  // ---------------------------------------------------------------------------------------------- W2-S4-02 Live Browser (Desktop 1280x800 & Small Phone 320x568)
  {
    name: 'W2-S4-02 (pb-coach-idle-serve) live browser: 61 s idle wait, lane change, cancelled pull, pause/resume, mid-lane ascent vs real departure, flip, later ball save, and voluntary Skip on desktop and 320x568 phone',
    url: 'index.html?tier=2d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const origVp = t.page.viewportSize();
      const targetVp = mobile ? { width: 320, height: 568 } : { width: 1280, height: 800 };
      const kind = mobile ? 'touch' : 'key';
      const expectPlunge = tipText(0, kind);
      const expectFlip = tipText(1, kind);
      const expectGoal = tipText(2, kind);

      try {
        // 1. Fresh start with tips enabled -> plunge overlay and announced device verb
        await freshServe(t, targetVp);
        await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 8000 });
        await t.game('pause');

        // 2. Leave the first serve untouched for 61 seconds of game time (7320 ticks at 120 Hz)
        await t.game('step', 7320);
        await t.waitFrames(3);
        const at61 = await t.page.evaluate(() => {
          const g = window.__game, st = g.getState(), c = g.coach();
          const r = (sel) => {
            const el = document.querySelector(sel);
            if (!el || el.hidden || !el.offsetWidth) return null;
            const b = el.getBoundingClientRect();
            return { x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), r: +b.right.toFixed(1), b: +b.bottom.toFixed(1) };
          };
          return {
            t: +st.t.toFixed(2),
            inLane: st.ball.inLane,
            launched: st.ball.launched,
            serveId: st.ball.serveId,
            lane: st.ball.skillLane,
            ballY: st.physics.balls[0] ? +st.physics.balls[0].y.toFixed(1) : null,
            coach: c,
            coachText: document.getElementById('coach-text').textContent,
            coachParent: document.getElementById('coach').parentNode.id,
            skipText: document.getElementById('coach-skip').textContent,
            skipBox: r('#coach-skip'),
            coachBox: r('#coach'),
            launchBox: r('#b-launch'),
            tableBox: r('#table'),
            launchCoached: document.getElementById('b-launch').classList.contains('coached'),
            launchReady: document.getElementById('b-launch').classList.contains('ready'),
            liveText: document.getElementById('live').textContent,
            litSkill: document.querySelector('#skill i.lit')?.textContent || null,
            litGauge: document.querySelector('#gauge i.lit')?.textContent || null,
          };
        });
        t.expect(at61.t >= 61, `${t.viewport} 61 s idle: sim time reached ${at61.t} s`);
        t.equal([at61.inLane, at61.launched, at61.coach.active, at61.coach.shown, at61.coach.stepId, at61.coach.kind], [true, false, true, true, 'plunge', kind], `${t.viewport} 61 s idle: plunge tip remains active and visible`);
        t.equal(at61.coachText, expectPlunge, `${t.viewport} 61 s idle: exact device plunge text`);
        t.equal(at61.liveText, expectPlunge, `${t.viewport} 61 s idle: #live retains exact announced plunge verb`);
        t.equal([at61.launchCoached, at61.launchReady], [true, true], `${t.viewport} 61 s idle: Launch remains coached and ready`);
        t.expect(at61.skipBox && at61.skipBox.w >= 43.9 && at61.skipBox.h >= 43.9, `${t.viewport} 61 s idle: Skip remains visible >=44x44 (${JSON.stringify(at61.skipBox)})`);
        t.equal(at61.coachParent, mobile ? 'table' : 'side', `${t.viewport} 61 s idle: coach docked in expected container`);
        t.equal(at61.litSkill, 'SPA'[at61.lane], `${t.viewport} 61 s idle: gold mark matches skill lane`);
        if (mobile) {
          t.equal(at61.litGauge, at61.litSkill, '320x568 61 s idle: external gauge mark matches skill lane');
          t.expect(at61.coachBox && at61.coachBox.x >= 0 && at61.coachBox.r <= 320.5 && at61.coachBox.b <= 568.5, `320x568 overlay stays in viewport: ${JSON.stringify(at61.coachBox)}`);
        } else {
          t.expect(at61.coachBox && at61.tableBox && at61.coachBox.x >= at61.tableBox.r - 0.5, `desktop overlay stays in #side clear of #table: ${JSON.stringify({ coach: at61.coachBox, table: at61.tableBox })}`);
        }
        await saveShot(t, 'idle-61s');

        // 3. Change the lane -> gold mark rotates, plunge tip & announced verb stay intact
        if (mobile) await tapLowerLeft(t); else await t.page.keyboard.press('z');
        await t.game('step', 2);
        await t.waitFrames(2);
        const afterLane = await t.page.evaluate(() => ({
          lane: window.__game.getState().ball.skillLane,
          inLane: window.__game.getState().ball.inLane,
          coach: window.__game.coach(),
          coachText: document.getElementById('coach-text').textContent,
          liveText: document.getElementById('live').textContent,
          litSkill: document.querySelector('#skill i.lit')?.textContent || null,
          litGauge: document.querySelector('#gauge i.lit')?.textContent || null,
        }));
        t.expect(afterLane.lane !== at61.lane, `${t.viewport} lane change: rotated ${at61.lane} -> ${afterLane.lane}`);
        t.equal(afterLane.litSkill, 'SPA'[afterLane.lane], `${t.viewport} lane change: Launch gold mark updated`);
        if (mobile) t.equal(afterLane.litGauge, afterLane.litSkill, '320x568 lane change: external gauge gold mark updated');
        t.equal([afterLane.inLane, afterLane.coach.stepId, afterLane.coach.shown, afterLane.coachText, afterLane.liveText], [true, 'plunge', true, expectPlunge, expectPlunge], `${t.viewport} lane change: plunge cue and announced verb remain actionable`);

        // 4. Pull and cancel a deep draw (> 1 ball diameter) via slide-off beyond LAUNCH_SLOP
        await t.page.evaluate((isMob) => {
          const btn = document.getElementById('b-launch');
          const r = btn.getBoundingClientRect();
          btn.dispatchEvent(new PointerEvent('pointerdown', {
            pointerId: 77, pointerType: isMob ? 'touch' : 'mouse', button: 0,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true,
          }));
        }, mobile);
        await t.game('step', 90);
        const midPull = await t.state();
        t.expect(midPull.physics.plunger.holding && midPull.physics.plunger.pull > 25, `${t.viewport} deep draw active (${midPull.physics.plunger.pull.toFixed(1)} mm)`);
        await t.page.evaluate((isMob) => {
          const btn = document.getElementById('b-launch');
          const r = btn.getBoundingClientRect();
          btn.dispatchEvent(new PointerEvent('pointermove', {
            pointerId: 77, pointerType: isMob ? 'touch' : 'mouse', button: 0,
            clientX: r.left - 35, clientY: r.top - 5, bubbles: true, cancelable: true,
          }));
        }, mobile);
        await t.game('step', 10);
        await t.waitFrames(2);
        const afterCancel = await t.page.evaluate(() => {
          const st = window.__game.getState();
          return {
            inLane: st.ball.inLane,
            launched: st.ball.launched,
            serveId: st.ball.serveId,
            lane: st.ball.skillLane,
            pull: st.physics.plunger.pull,
            holding: st.physics.plunger.holding,
            ballY: st.physics.balls[0] ? +st.physics.balls[0].y.toFixed(1) : null,
            coach: window.__game.coach(),
            coachText: document.getElementById('coach-text').textContent,
            liveText: document.getElementById('live').textContent,
            launchCoached: document.getElementById('b-launch').classList.contains('coached'),
            launchReady: document.getElementById('b-launch').classList.contains('ready'),
          };
        });
        t.equal([afterCancel.inLane, afterCancel.launched, afterCancel.serveId, afterCancel.lane, afterCancel.holding, afterCancel.pull], [true, false, at61.serveId, afterLane.lane, false, 0], `${t.viewport} cancel: same ball seated in lane with zero pull and preserved lane`);
        t.expect(Math.abs(afterCancel.ballY - 103.5) < 1, `${t.viewport} cancel: ball back at y=103.5 (got ${afterCancel.ballY})`);
        t.equal([afterCancel.coach.stepId, afterCancel.coach.shown, afterCancel.coachText, afterCancel.liveText, afterCancel.launchCoached, afterCancel.launchReady], ['plunge', true, expectPlunge, expectPlunge, true, true], `${t.viewport} cancel: plunge overlay, coached ring, and announced verb intact`);

        // 5. Pause and Resume -> hides during Pause (CD-WF6-33 retires #live), restores plunge overlay cleanly on Resume
        if (mobile) {
          const mb = await t.page.locator('#b-menu').boundingBox();
          await t.tap([mb.x + mb.width / 2, mb.y + mb.height / 2]);
        } else {
          await t.page.keyboard.press('Escape');
        }
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 6000 });
        await t.waitFrames(2);
        const onPause = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          liveText: document.getElementById('live').textContent,
          inLane: window.__game.getState().ball.inLane,
        }));
        t.equal([onPause.coach.active, onPause.coach.shown, onPause.coach.stepId, onPause.inLane], [true, false, 'plunge', true], `${t.viewport} pause: coach hidden but held on plunge with ball in lane`);
        t.equal(LAUNCH_RE.test(onPause.liveText), false, `${t.viewport} pause (CD-WF6-33): active launch prompt retired from #live`);

        if (mobile) {
          const rb = await t.page.locator('#b-resume').boundingBox();
          await t.tap([rb.x + rb.width / 2, rb.y + rb.height / 2]);
        } else {
          await t.page.click('#b-resume');
        }
        await t.page.waitForFunction(() => window.__game.getState().screen === null && window.__game.coach().shown, null, { timeout: 6000 });
        await t.waitFrames(2);
        const onResume = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          coachText: document.getElementById('coach-text').textContent,
          liveText: document.getElementById('live').textContent,
          inLane: window.__game.getState().ball.inLane,
          launchCoached: document.getElementById('b-launch').classList.contains('coached'),
          launchReady: document.getElementById('b-launch').classList.contains('ready'),
          skipVisible: !document.getElementById('coach-skip').hidden && document.getElementById('coach-skip').offsetWidth > 0,
        }));
        t.equal([onResume.inLane, onResume.coach.stepId, onResume.coach.shown, onResume.coach.kind, onResume.coachText, onResume.launchCoached, onResume.launchReady, onResume.skipVisible], [true, 'plunge', true, kind, expectPlunge, true, true, true], `${t.viewport} resume: plunge overlay, device verb, coached Launch, and Skip restored`);
        t.equal(LAUNCH_RE.test(onResume.liveText), false, `${t.viewport} resume (CD-WF6-33): no stale launch text re-injected into #live`);

        // 6. Launch -> stays on plunge during mid-lane ascent (y > 160, inLane still true), transitions to flip ONLY on real shooterLane departure!
        if (mobile) {
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch');
            const r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointerdown', {
              pointerId: 88, pointerType: 'touch', button: 0,
              clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true,
            }));
          });
        } else {
          await t.page.keyboard.down('Space');
        }
        await t.game('step', 60);
        if (mobile) {
          await t.page.evaluate(() => {
            const btn = document.getElementById('b-launch');
            const r = btn.getBoundingClientRect();
            btn.dispatchEvent(new PointerEvent('pointerup', {
              pointerId: 88, pointerType: 'touch', button: 0,
              clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true,
            }));
          });
        } else {
          await t.page.keyboard.up('Space');
        }

        // Advance 15 ticks (~125 ms): ball is ascending the enclosed shooter channel (y > 160, still G.ball.inLane === true)
        await t.game('step', 15);
        await t.waitFrames(2);
        const midAscent = await t.page.evaluate(() => {
          const st = window.__game.getState();
          return {
            inLane: st.ball.inLane,
            launched: st.ball.launched,
            b: st.physics.balls[0] ? { x: +st.physics.balls[0].x.toFixed(1), y: +st.physics.balls[0].y.toFixed(1) } : null,
            coach: window.__game.coach(),
            liveText: document.getElementById('live').textContent,
          };
        });
        t.expect(midAscent.b && midAscent.b.x > 480 && midAscent.b.y > 160 && midAscent.b.y < 860 && midAscent.inLane && !midAscent.launched,
          `${t.viewport} mid-ascent: ball inside shooter channel before departure (${JSON.stringify(midAscent.b)}, inLane=${midAscent.inLane})`);
        t.equal(midAscent.coach.stepId, 'plunge', `${t.viewport} mid-ascent: does NOT switch to flip before real departure (got ${midAscent.coach.stepId})`);
        t.equal(LAUNCH_RE.test(midAscent.liveText), false, `${t.viewport} mid-ascent (CD-WF6-33): release already retired launch text from #live`);

        // Advance through real shooterLane departure
        for (let i = 0; i < 20 && (await t.state()).ball.inLane; i++) await t.game('step', 5);
        await t.waitFrames(2);
        const onDepart = await t.page.evaluate(() => ({
          inLane: window.__game.getState().ball.inLane,
          launched: window.__game.getState().ball.launched,
          coach: window.__game.coach(),
          coachText: document.getElementById('coach-text').textContent,
          launchCoached: document.getElementById('b-launch').classList.contains('coached'),
          live: window.__game.liveState(),
        }));
        t.equal([onDepart.inLane, onDepart.launched, onDepart.coach.stepId, onDepart.coachText, onDepart.launchCoached], [false, true, 'flip', expectFlip, false],
          `${t.viewport} real departure: switches to flip with exact device verb and drops launch coached ring`);
        const flipAnnounced = onDepart.live.text === expectFlip || onDepart.live.pending.some((q) => q.text === expectFlip);
        t.expect(flipAnnounced, `${t.viewport} real departure: #live announces or queues exact flip verb (${JSON.stringify(onDepart.live)})`);
        await saveShot(t, 'depart-flip');

        // 7. Verify earlier lane-change flip did NOT skip flip step; perform real flip -> goal tip
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 100);
        await t.waitFrames(2);
        t.equal((await t.game('coach')).stepId, 'flip', `${t.viewport} pre-launch lane change did not skip flip step`);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        if (mobile) await tapLowerLeft(t); else await t.page.keyboard.press('z');
        await t.game('step', 4);
        await t.page.waitForFunction(() => window.__game.coach().stepId === 'goal', null, { timeout: 6000 });
        const onGoal = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          coachText: document.getElementById('coach-text').textContent,
          live: window.__game.liveState(),
        }));
        t.equal([onGoal.coach.stepId, onGoal.coachText], ['goal', expectGoal], `${t.viewport} flip advances to goal tip`);

        // 8. Later ball save DURING active opening sequence preserves goal (never restarts plunge)
        await t.page.evaluate(() => {
          const g = window.__game, s = g.getState();
          g.setState({ ball: { saveUntil: s.t + 30 } });
          g.act('placeBall', 242, 40, 0, -1600);
          for (let i = 0; i < 160 && !g.getState().physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150); i++) g.step(1);
        });
        await t.waitFrames(3);
        const onSaveActive = await t.page.evaluate(() => ({
          inLane: window.__game.getState().ball.inLane,
          fed: window.__game.getState().ball.fed,
          inShooter: window.__game.getState().physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150),
          coach: window.__game.coach(),
          launchCoached: document.getElementById('b-launch').classList.contains('coached'),
          launchReady: document.getElementById('b-launch').classList.contains('ready'),
        }));
        t.equal([onSaveActive.inLane, onSaveActive.fed, onSaveActive.inShooter], [false, true, true], `${t.viewport} save during goal: returned ball waiting in shooter pocket`);
        t.equal([onSaveActive.coach.active, onSaveActive.coach.stepId, onSaveActive.launchCoached, onSaveActive.launchReady], [true, 'goal', false, false], `${t.viewport} save during goal: stays on goal and never restarts plunge`);

        // 9. Complete opening sequence -> later ball save NEVER restarts coach
        await t.game('step', 180);
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('step', 100);
        await t.game('act', 'switch', 'bhSuperior');
        await t.game('step', 4);
        await t.page.waitForFunction(() => window.__game.coach().stepId === 'vapors', null, { timeout: 6000 });
        await t.game('act', 'clearBalls');
        await t.game('step', 800);
        await t.page.waitForFunction(() => !window.__game.coach().active && window.__game.coach().seen, null, { timeout: 6000 });
        await t.page.evaluate(() => {
          const g = window.__game, s = g.getState();
          g.setState({ ball: { saveUntil: s.t + 30 } });
          g.act('placeBall', 242, 40, 0, -1600);
          for (let i = 0; i < 160 && !g.getState().physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150); i++) g.step(1);
        });
        await t.waitFrames(3);
        const onSaveDone = await t.game('coach');
        t.equal([onSaveDone.active, onSaveDone.shown, onSaveDone.stepId, onSaveDone.seen], [false, false, null, true], `${t.viewport} later save after finish never restarts sequence`);

        // 10. Voluntary Skip remains actionable after a 61 s idle wait
        await freshServe(t, targetVp);
        await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 8000 });
        await t.game('pause');
        await t.game('step', 7320);
        await t.waitFrames(2);
        t.equal((await t.game('coach')).stepId, 'plunge', `${t.viewport} fresh 61 s wait stays on plunge before Skip`);
        if (mobile) {
          const sb = await t.page.locator('#coach-skip').boundingBox();
          await t.tap([sb.x + sb.width / 2, sb.y + sb.height / 2]);
        } else {
          await t.page.click('#coach-skip');
        }
        await t.page.waitForFunction(() => !window.__game.coach().active && window.__game.coach().seen, null, { timeout: 6000 });
        const afterSkip = await t.page.evaluate(() => ({
          coach: window.__game.coach(),
          liveText: document.getElementById('live').textContent,
          pending: window.__game.liveState().pending.map((q) => q.text),
        }));
        t.equal([afterSkip.coach.active, afterSkip.coach.shown, afterSkip.coach.seen], [false, false, true], `${t.viewport} voluntary Skip after 61 s ends and remembers tips`);
        t.equal([LAUNCH_RE.test(afterSkip.liveText), afterSkip.pending.some((x) => LAUNCH_RE.test(x))], [false, false], `${t.viewport} voluntary Skip clears active plunge verb from #live and queue`);
      } finally {
        if (origVp) await t.page.setViewportSize(origVp);
      }
    },
  },
];
