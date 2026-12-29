// Dec 12 Wave 3, Batch W3-B09: W6-S5-03 (CD-WF6-33)
// Launch instruction & serve-bound live-region expiry across queue and active DOM node:
// - launch-live-expiry: fast skip + 600 ms launch, unskipped launch (before & after publication), pause during charge (queued & active) through first return
// - pin-live-node-expiry: queued & active skip/release, pause/resume, serve change (Ball 2 & fresh game), single warning delivery, and device replacement
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tipText } from '../src/js/ui/coach.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TRACE_DIR = process.env.W3_B09_TRACE_DIR || '';
const LAUNCH_RE = /Hold (Space|Launch|A)\.|Release at the gold mark|Launch is ready/i;
const PLUNGE_RE = /Hold (Space|Launch|A)\.|Release at the gold mark/i;

function writeTrace(name, data) {
  if (!TRACE_DIR) return;
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  fs.writeFileSync(path.join(TRACE_DIR, name), JSON.stringify(data, null, 2) + '\n');
}

async function installLiveObserver(page) {
  await page.evaluate(() => {
    const el = document.getElementById('live');
    if (window.__w3b09Obs) window.__w3b09Obs.disconnect();
    window.__w3b09T0 = performance.now();
    window.__w3b09Log = [];
    const rec = (text) => {
      const g = window.__game, st = g.getState(), c = g.coach();
      window.__w3b09Log.push({
        ms: +(performance.now() - window.__w3b09T0).toFixed(1),
        text,
        pending: g.liveState().pending.map((q) => q.text),
        ball: st.player.ball,
        serveId: st.ball.serveId,
        inLane: st.ball.inLane,
        plungeCommitted: st.ball.plungeCommitted,
        paused: st.paused,
        screen: st.screen,
        coachActive: c.active,
        coachStep: c.stepId,
      });
    };
    window.__w3b09Obs = new MutationObserver(() => rec(el.textContent));
    window.__w3b09Obs.observe(el, { childList: true, characterData: true, subtree: true });
  });
}

async function readSnapshot(page) {
  return page.evaluate(() => {
    const g = window.__game, st = g.getState(), c = g.coach(), lv = g.liveState();
    return {
      ms: +(performance.now() - (window.__w3b09T0 || 0)).toFixed(1),
      live: lv,
      domText: document.getElementById('live').textContent,
      coach: c,
      ball: st.player.ball,
      serveId: st.ball.serveId,
      inLane: st.ball.inLane,
      plungeCommitted: st.ball.plungeCommitted,
      balls: st.physics.balls.map((b) => ({ id: b.id, x: +b.x.toFixed(1), y: +b.y.toFixed(1), vy: +b.vy.toFixed(1) })),
      paused: st.paused,
      screen: st.screen,
      log: (window.__w3b09Log || []).slice(),
    };
  });
}

async function freshStart(t, { tipsSeen = false } = {}) {
  const mobile = t.viewport === 'mobile';
  await t.page.evaluate(() => {
    ['settings', 'stats', 'resume', 'scores', 'scores5', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k));
  });
  await t.reload();
  await t.waitIdle(30000);
  await t.game('applySettings', { tipsSeen, callouts: true, difficulty: 'expert', sound: false, motion: 'reduced' });
  await t.page.evaluate(() => { window.__game.readyMs = 0; });
  await installLiveObserver(t.page);
  if (mobile) {
    const box = await t.page.locator('#b-play').boundingBox();
    await t.tap([box.x + box.width / 2, box.y + box.height / 2]);
  } else {
    await t.page.click('#b-play');
  }
  await t.page.waitForFunction(() => window.__game.getState().screen === null && window.__game.getState().ball.inLane, null, { timeout: 10000 });
  if (!tipsSeen) {
    await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 10000 });
  }
}

async function holdPlunge(t, cdp, ms) {
  if (t.viewport === 'mobile') {
    const box = await t.page.locator('#b-launch').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    await t.page.waitForTimeout(ms);
    return { x, y };
  }
  await t.page.keyboard.down('Space');
  await t.page.waitForTimeout(ms);
  return null;
}

async function releasePlunge(t, cdp) {
  if (t.viewport === 'mobile') {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await t.page.keyboard.up('Space');
  }
}

async function skipCoach(t) {
  if (t.viewport === 'mobile') {
    const box = await t.page.locator('#coach-skip').boundingBox();
    await t.tap([box.x + box.width / 2, box.y + box.height / 2]);
  } else {
    await t.page.click('#coach-skip');
  }
  await t.page.waitForFunction(() => !window.__game.coach().active, null, { timeout: 5000 });
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S5-03 (Node static contract)
  {
    name: 'W6-S5-03 (CD-WF6-33) Node: main.js binds launch/coach #live prompts to serve & step, validates in announce/pumpLive/pruneLive, and retires active DOM text',
    node: true,
    async run(t) {
      const src = fs.readFileSync(path.join(ROOT, 'src/js/main.js'), 'utf8');
      t.expect(/function\s+pruneLive\s*\(/.test(src), 'main.js defines dedicated pruneLive() helper');
      t.expect(/tag\.coach/.test(src) && /tag\.serve\s*===\s*'launch'/.test(src), 'isLiveTagValid() checks coach step and serve launch tags');
      t.expect(/tag\.launch/.test(src) && /launchReady\(g\)/.test(src), 'launch prompt validity checks launchReady(g) and serve identity');
      t.expect(/if\s*\([^)]*!isLiveTagValid\(tag\)/.test(src), 'announce() rejects already-invalid tagged prompts before queueing');
      t.expect(/liveCurTag\s*=\s*null;\s*live\.textContent\s*=\s*''/.test(src) && /else\s+live\.textContent\s*=\s*''/.test(src), 'CD-WF6-33: active #live DOM node clears when liveCurTag expires in both pruneLive and pumpLive');
      t.expect(/function\s+pause\([\s\S]{0,400}pruneLive\(\)/.test(src), 'pause() retires active launch/coach prompt on interruption');
      t.expect(/function\s+syncAsyncPlunge\([\s\S]{0,400}pruneLive\(\)/.test(src), 'syncAsyncPlunge() retires launch prompt synchronously on release');
    },
  },

  // ---------------------------------------------------------------------------------------------- W6-S5-03 Check 1: launch-live-expiry
  {
    name: 'W6-S5-03 (launch-live-expiry) live browser: fast skip + 600 ms launch, unskipped launch (before & after publication), and pause during charge (queued & active) never publish or retain expired launch text through first return',
    url: 'index.html?tier=2d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const cdp = mobile ? await t.page.context().newCDPSession(t.page) : null;
      const expectPlunge = tipText(0, mobile ? 'touch' : 'key');
      const trace = { viewport: t.viewport, scenarios: {} };
      try {
        // --- A. Fast skip (while queued) + 600 ms launch through first ball return ---
        await freshStart(t, { tipsSeen: false });
        const beforeSkip = await readSnapshot(t.page);
        t.expect(beforeSkip.live.pending.some((q) => q.text === expectPlunge),
          `${t.viewport} fast-skip: plunge prompt is queued in liveQ before Skip (${JSON.stringify(beforeSkip.live)})`);
        t.expect(/^Ball 1 of 3\./.test(beforeSkip.domText),
          `${t.viewport} fast-skip: Ball 1 serve notice published first ("${beforeSkip.domText}")`);

        await skipCoach(t);
        const afterSkip = await readSnapshot(t.page);
        const skipMs = afterSkip.ms;
        t.equal(afterSkip.live.pending.some((q) => PLUNGE_RE.test(q.text)), false,
          `${t.viewport} fast-skip: Skip immediately purges queued plunge prompt: ${JSON.stringify(afterSkip.live)}`);
        t.equal(PLUNGE_RE.test(afterSkip.domText), false,
          `${t.viewport} fast-skip: Skip leaves no plunge prompt in active #live: "${afterSkip.domText}"`);

        await holdPlunge(t, cdp, 600);
        const midCharge = await readSnapshot(t.page);
        t.equal(midCharge.live.pending.some((q) => PLUNGE_RE.test(q.text)), false,
          `${t.viewport} fast-skip: charge has zero stale plunge prompt in queue`);

        await releasePlunge(t, cdp);
        const justReleased = await readSnapshot(t.page);
        const releaseMs = justReleased.ms;
        t.equal(LAUNCH_RE.test(justReleased.domText), false,
          `${t.viewport} fast-skip: release immediately retires launch text from #live (got "${justReleased.domText}")`);
        t.equal(justReleased.live.pending.some((q) => LAUNCH_RE.test(q.text)), false,
          `${t.viewport} fast-skip: release leaves zero launch text in queue (${JSON.stringify(justReleased.live.pending)})`);

        // Wait through lane exit and first ball return (> 1100 ms real time past pumpLive 900 ms)
        await t.page.waitForFunction(() => !window.__game.getState().ball.inLane, null, { timeout: 8000 });
        await t.page.waitForTimeout(1100);
        const onReturn = await readSnapshot(t.page);
        const lateAfterSkip = onReturn.log.filter((e) => e.ms >= skipMs && PLUNGE_RE.test(e.text));
        const lateAfterRel = onReturn.log.filter((e) => e.ms >= releaseMs && LAUNCH_RE.test(e.text));
        const ball1Turns = onReturn.log.filter((e) => /^Ball 1 of 3\./.test(e.text));
        t.equal(lateAfterSkip, [], `${t.viewport} fast-skip: plunge instruction NEVER first published after Skip: ${JSON.stringify(lateAfterSkip)}`);
        t.equal(lateAfterRel, [], `${t.viewport} fast-skip: launch instruction NEVER published after release: ${JSON.stringify(lateAfterRel)}`);
        t.equal(LAUNCH_RE.test(onReturn.domText), false, `${t.viewport} fast-skip: first return #live holds no expired launch text (got "${onReturn.domText}")`);
        t.expect(ball1Turns.length <= 1, `${t.viewport} fast-skip: no duplicate Ball 1 turn notice (count ${ball1Turns.length})`);
        trace.scenarios.fastSkip = { beforeSkip, afterSkip, justReleased, onReturn };

        // --- B1. Unskipped fast launch (600 ms hold & release BEFORE plunge prompt publishes) ---
        await freshStart(t, { tipsSeen: false });
        const b1Serve = await readSnapshot(t.page);
        t.expect(b1Serve.live.pending.some((q) => q.text === expectPlunge),
          `${t.viewport} unskipped-fast: plunge prompt queued before fast launch (${JSON.stringify(b1Serve.live)})`);
        await holdPlunge(t, cdp, 600);
        await releasePlunge(t, cdp);
        const b1Rel = await readSnapshot(t.page);
        t.equal(LAUNCH_RE.test(b1Rel.domText), false, `${t.viewport} unskipped-fast: active #live clear of launch prompt on release ("${b1Rel.domText}")`);
        t.equal(b1Rel.live.pending.some((q) => LAUNCH_RE.test(q.text)), false, `${t.viewport} unskipped-fast: queue clear of launch prompt on release`);
        await t.page.waitForFunction(() => !window.__game.getState().ball.inLane && window.__game.coach().stepId === 'flip', null, { timeout: 8000 });
        await t.page.waitForTimeout(1100);
        const b1Ret = await readSnapshot(t.page);
        const b1LatePlunge = b1Ret.log.filter((e) => PLUNGE_RE.test(e.text));
        t.equal(b1LatePlunge, [], `${t.viewport} unskipped-fast: plunge instruction never published after fast release: ${JSON.stringify(b1LatePlunge)}`);
        t.equal(LAUNCH_RE.test(b1Ret.domText), false, `${t.viewport} unskipped-fast: first return #live has no expired launch text ("${b1Ret.domText}")`);
        trace.scenarios.unskippedFast = { b1Serve, b1Rel, b1Ret };

        // --- B2. Unskipped patient launch (plunge prompt IS ALREADY ACTIVE in #live, stays active during charge, clears at release) ---
        await freshStart(t, { tipsSeen: false });
        await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 8000 });
        const b2Active = await readSnapshot(t.page);
        t.equal(b2Active.domText, expectPlunge, `${t.viewport} unskipped-patient: active plunge cue published while relevant`);
        await holdPlunge(t, cdp, 600);
        const b2Charging = await readSnapshot(t.page);
        t.equal(b2Charging.domText, expectPlunge, `${t.viewport} unskipped-patient: active plunge cue remains available while charging`);
        await releasePlunge(t, cdp);
        const b2Released = await readSnapshot(t.page);
        t.equal(LAUNCH_RE.test(b2Released.domText), false, `${t.viewport} unskipped-patient (CD-WF6-33): release immediately clears active plunge prompt from #live ("${b2Released.domText}")`);
        t.equal(b2Released.live.pending.some((q) => LAUNCH_RE.test(q.text)), false, `${t.viewport} unskipped-patient: zero launch text in queue on release`);
        await t.page.waitForFunction(() => !window.__game.getState().ball.inLane, null, { timeout: 8000 });
        await t.page.waitForTimeout(1000);
        const b2Ret = await readSnapshot(t.page);
        t.equal(LAUNCH_RE.test(b2Ret.domText), false, `${t.viewport} unskipped-patient: first return retains zero launch text ("${b2Ret.domText}")`);
        const b2AfterRel = b2Ret.log.filter((e) => e.ms >= b2Released.ms && LAUNCH_RE.test(e.text));
        t.equal(b2AfterRel, [], `${t.viewport} unskipped-patient: zero post-release launch mutations (${JSON.stringify(b2AfterRel)})`);
        trace.scenarios.unskippedPatient = { b2Active, b2Charging, b2Released, b2Ret };

        const pauseWhileHeld = async () => {
          if (mobile) {
            await t.page.evaluate(() => window.dispatchEvent(new Event('blur')));
          } else {
            await t.page.keyboard.press('Escape');
          }
          await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
          await releasePlunge(t, cdp);
        };

        // --- C1. Pause during charge while plunge prompt is STILL QUEUED -> Resume -> Release ---
        await freshStart(t, { tipsSeen: false });
        const c1Pre = await readSnapshot(t.page);
        t.expect(c1Pre.live.pending.some((q) => q.text === expectPlunge), `${t.viewport} pause-queued: plunge prompt queued before charge`);
        await holdPlunge(t, cdp, 250);
        await pauseWhileHeld();
        const c1Paused = await readSnapshot(t.page);
        t.equal([LAUNCH_RE.test(c1Paused.domText), c1Paused.live.pending.length, c1Paused.inLane], [false, 0, true],
          `${t.viewport} pause-queued (CD-WF6-33): Pause retires active serve launch text & queued plunge prompt while keeping ball in lane`);
        await t.page.waitForTimeout(1000);
        const c1PausedWait = await readSnapshot(t.page);
        t.equal(LAUNCH_RE.test(c1PausedWait.domText), false, `${t.viewport} pause-queued: no launch text dequeues while paused`);

        // --- C2. Pause during charge while plunge prompt is ACTIVE in #live -> Resume -> Release ---
        await freshStart(t, { tipsSeen: false });
        await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 8000 });
        await holdPlunge(t, cdp, 300);
        await pauseWhileHeld();
        const cPaused = await readSnapshot(t.page);
        t.equal(LAUNCH_RE.test(cPaused.domText), false, `${t.viewport} pause-active (CD-WF6-33): Pause retires active launch prompt from #live ("${cPaused.domText}")`);
        t.equal(cPaused.live.pending.length, 0, `${t.viewport} pause-active: Pause clears pending live queue`);
        t.equal(cPaused.inLane, true, `${t.viewport} pause-active: ball stayed safely in shooter lane`);
        if (mobile) {
          const rb = await t.page.locator('#b-resume').boundingBox();
          await t.tap([rb.x + rb.width / 2, rb.y + rb.height / 2]);
        } else {
          await t.page.click('#b-resume');
        }
        await t.page.waitForFunction(() => window.__game.getState().screen === null && window.__game.coach().shown, null, { timeout: 5000 });
        const cResumed = await readSnapshot(t.page);
        t.equal([cResumed.coach.shown, cResumed.coach.stepId, cResumed.coach.kind], [true, 'plunge', mobile ? 'touch' : 'key'], `${t.viewport} pause-active: visual coach plunge cue remains available on Resume with device wording intact`);
        t.equal(LAUNCH_RE.test(cResumed.domText), false, `${t.viewport} pause-active: no expired launch text left in #live on Resume`);
        await holdPlunge(t, cdp, 500);
        await releasePlunge(t, cdp);
        await t.page.waitForFunction(() => !window.__game.getState().ball.inLane, null, { timeout: 8000 });
        await t.page.waitForTimeout(1000);
        const cFinal = await readSnapshot(t.page);
        const cTurns = cFinal.log.filter((e) => /^Ball 1 of 3\./.test(e.text));
        t.expect(cTurns.length <= 1, `${t.viewport} pause-active: zero duplicate Ball 1 turn notice after Pause/Resume (count ${cTurns.length})`);
        t.equal(LAUNCH_RE.test(cFinal.domText), false, `${t.viewport} pause-active: zero stale launch text after post-resume launch`);
        trace.scenarios.pauseDuringCharge = { c1Paused, cPaused, cResumed, cFinal };

        writeTrace(`launch-live-expiry-${t.viewport}.json`, trace);
      } finally {
        if (cdp) await cdp.detach().catch(() => {});
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W6-S5-03 Check 2: pin-live-node-expiry
  {
    name: 'W6-S5-03 (pin-live-node-expiry) live browser: skip/release before & after publication, pause/resume, serve change (Ball 2 & fresh game), and single warning delivery',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const expectPlunge = tipText(0, mobile ? 'touch' : 'key');
      const trace = { viewport: t.viewport, steps: {} };

      // 1. Active prompt invalidated by Skip AFTER publication (CD-WF6-33) on default view
      await freshStart(t, { tipsSeen: false });
      await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 10000 });
      const actBeforeSkip = await readSnapshot(t.page);
      await skipCoach(t);
      const actAfterSkip = await readSnapshot(t.page);
      t.equal([actAfterSkip.domText, actAfterSkip.live.pending.length], ['', 0],
        `${t.viewport} skip-after-pub (CD-WF6-33): Skip immediately clears active #live node & queue (${JSON.stringify(actAfterSkip.live)})`);
      await t.page.waitForTimeout(1000);
      const actAfterSkipWait = await readSnapshot(t.page);
      t.equal(PLUNGE_RE.test(actAfterSkipWait.domText), false, `${t.viewport} skip-after-pub: no plunge text returns after 1 s`);
      trace.steps.skipAfterPub = { actBeforeSkip, actAfterSkip, actAfterSkipWait };

      // 2. Active prompt + queued urgent WARNING -> Skip/invalidation immediately publishes warning ONCE (never dropped, never duplicated)
      await freshStart(t, { tipsSeen: false });
      await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 10000 });
      await t.game('pause');
      await t.game('setState', { player: { bob: 1.5, warnings: 0, tilted: false } });
      await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      const warnQueued = await readSnapshot(t.page);
      t.expect(/DANGER|LAST WARNING/i.test(warnQueued.domText) || warnQueued.live.pending.some((q) => /DANGER|LAST WARNING/i.test(q.text)),
        `${t.viewport} warning-during-active: warning enters live/queue (${JSON.stringify(warnQueued.live)})`);
      await skipCoach(t);
      const afterSkipWarn = await readSnapshot(t.page);
      t.equal(PLUNGE_RE.test(afterSkipWarn.domText), false, `${t.viewport} warning-during-active: expired plunge cleared immediately`);
      t.expect(/DANGER|LAST WARNING/i.test(afterSkipWarn.domText),
        `${t.viewport} warning-during-active: urgent warning preserved and published immediately ("${afterSkipWarn.domText}")`);
      await t.page.waitForTimeout(1000);
      const warnAfterWait = await readSnapshot(t.page);
      const warnCount = warnAfterWait.log.filter((e) => /DANGER|LAST WARNING/i.test(e.text)).length;
      t.equal(warnCount, 1, `${t.viewport} warning-during-active: warning published strictly once (got ${warnCount})`);
      trace.steps.warningDuringActive = { warnQueued, afterSkipWarn, warnCount };

      // 3. Pause -> Resume -> Serve change (Ball 1 -> Ball 2) -> fresh serve speaks again, release clears it, and warning fires once
      await freshStart(t, { tipsSeen: false });
      await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 10000 });
      const serve1Id = (await readSnapshot(t.page)).serveId;
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      const pausedSnap = await readSnapshot(t.page);
      t.equal([pausedSnap.domText, pausedSnap.live.pending.length], ['', 0], `${t.viewport} pause-active: Pause clears active launch prompt & queue`);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      // Drain Ball 1 cleanly to advance to Ball 2 (fresh serve!)
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let k = 0; k < 25 && (await t.state()).player.ball < 2; k++) await t.game('step', 20);
      const ball2Snap = await readSnapshot(t.page);
      t.equal(ball2Snap.ball, 2, `${t.viewport} serve-change: advanced to Ball 2`);
      t.expect(ball2Snap.serveId !== serve1Id, `${t.viewport} serve-change: Ball 2 has distinct serveId (${serve1Id} -> ${ball2Snap.serveId})`);
      await t.page.waitForFunction(() => /^Ball 2 of 3\. Launch is ready\./.test(document.getElementById('live').textContent), null, { timeout: 6000 });
      const ball2Spoke = await readSnapshot(t.page);
      t.expect(/^Ball 2 of 3\. Launch is ready\./.test(ball2Spoke.domText), `${t.viewport} serve-change: fresh Ball 2 serve speaks again ("${ball2Spoke.domText}")`);
      // Release Ball 2 -> Ball 2's "Launch is ready." immediately clears!
      await t.game('act', 'plunge', 0.85);
      await t.game('step', 2);
      const ball2Rel = await readSnapshot(t.page);
      t.equal(LAUNCH_RE.test(ball2Rel.domText), false, `${t.viewport} serve-change: releasing Ball 2 clears Ball 2 launch prompt ("${ball2Rel.domText}")`);
      t.equal(ball2Rel.live.pending.some((q) => LAUNCH_RE.test(q.text)), false, `${t.viewport} serve-change: Ball 2 queue clear of launch text`);
      // Trigger a fresh warning on Ball 2 -> published strictly once!
      const preWarnLen = ball2Rel.log.length;
      await t.game('setState', { player: { bob: 1.5, warnings: 0, tilted: false } });
      await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      await t.page.waitForFunction(() => /DANGER|LAST WARNING/i.test(document.getElementById('live').textContent), null, { timeout: 5000 });
      await t.page.waitForTimeout(1000);
      const ball2Warn = await readSnapshot(t.page);
      const newWarns = ball2Warn.log.slice(preWarnLen).filter((e) => /DANGER|LAST WARNING/i.test(e.text));
      t.equal(newWarns.length, 1, `${t.viewport} serve-change: Ball 2 warning published strictly once (got ${JSON.stringify(newWarns)})`);
      trace.steps.serveChange = { serve1Id, pausedSnap, ball2Spoke, ball2Rel, newWarns };

      // 4. Fresh new game (tips enabled again) speaks its new launch prompt cleanly
      await freshStart(t, { tipsSeen: false });
      await t.page.waitForFunction((want) => document.getElementById('live').textContent === want, expectPlunge, { timeout: 10000 });
      const freshGameSnap = await readSnapshot(t.page);
      t.equal(freshGameSnap.domText, expectPlunge, `${t.viewport} fresh-game: fresh game serve speaks plunge instruction again`);
      trace.steps.freshGame = freshGameSnap;

      writeTrace(`pin-live-node-expiry-${t.viewport}.json`, trace);
    },
  },
];
