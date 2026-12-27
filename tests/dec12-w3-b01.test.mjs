// Wave 3 Batch W3-B01 (hsg-pinball-deep-1212): W4-P-N04, W4-S3-03, W4-S3-04.
// Commit 1 tests cover W4-P-N04 (merged W5-S4-03, W5-S1-04, W6-S5-06, W6-S2-05):
// pin4-goal-crosses-launch, goal-feedback-yields-to-live-play, receipt_yields_to_live_ball,
// busy-goal-clear-arch, visible_arlington_arch.

const meets = (a, b) => a && b && a[0] < b[2] - 0.5 && a[2] > b[0] + 0.5 && a[1] < b[3] - 0.5 && a[3] > b[1] + 0.5;

const boxOf = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el || el.hidden || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility === 'hidden') return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? [+r.left.toFixed(1), +r.top.toFixed(1), +r.right.toFixed(1), +r.bottom.toFixed(1)] : null;
}, sel);

const clearProfile = async (t) => {
  await t.page.evaluate(() => ['settings', 'stats', 'resume', 'scores', 'scores5', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
  await t.reload();
  await t.waitIdle(30000);
};

const installLiveLog = (page) => page.evaluate(() => {
  window.__w3b01Live = [];
  const el = document.getElementById('live');
  if (window.__w3b01Obs) window.__w3b01Obs.disconnect();
  window.__w3b01Obs = new MutationObserver(() => {
    const txt = (el.textContent || '').trim();
    if (txt) window.__w3b01Live.push(txt);
  });
  window.__w3b01Obs.observe(el, { childList: true, characterData: true, subtree: true });
});

export const tests = [
  // ----------------------------------------------------------------------------------------------- W4-P-N04 (Portrait 320 & 390, Tips On/Off, Full/Reduced, Manual + Staged Auto-Feed + Pause/Menu + Records)
  {
    name: 'W4-P-N04 [pin4-goal-crosses-launch / goal-feedback-yields-to-live-play / receipt_yields_to_live_ball]: goal toast yields immediately on manual plunge, staged auto-feed, or Pause/Menu across 320/390 portrait (tips on/off, Full/Reduced, 2D/High) and completes once at safe serve without re-firing achieve/live',
    viewports: ['mobile'],
    async run(t) {
      const origVp = t.page.viewportSize();
      const hasGL = (await t.state()).view === '3d';
      try {
        // 1. Portrait 390x844 and 320x568 matrix: tips on/off, Full & Reduced, manual release + Pause/Menu interruption + Records check
        const cases = [
          { w: 390, h: 844, tier: '2d', motion: 'full', tipsSeen: false, label: '390-2d-full-tipsOn' },
          { w: 390, h: 844, tier: '2d', motion: 'reduced', tipsSeen: true, label: '390-2d-reduced-tipsOff' },
          { w: 320, h: 568, tier: '2d', motion: 'full', tipsSeen: false, label: '320-2d-full-tipsOn' },
          { w: 320, h: 568, tier: '2d', motion: 'reduced', tipsSeen: true, label: '320-2d-reduced-tipsOff' },
        ];
        if (hasGL) cases.push({ w: 390, h: 844, tier: 'high', motion: 'full', tipsSeen: true, label: '390-high-full-tipsOff' });

        for (const c of cases) {
          await t.page.setViewportSize({ width: c.w, height: c.h });
          await clearProfile(t);
          await t.game('applySettings', { tier: c.tier, motion: c.motion, tipsSeen: c.tipsSeen, sound: false, music: false, ambience: false });
          await t.waitIdle(30000);
          await installLiveLog(t.page);
          await t.page.evaluate(() => { window.__game.toastHoldSec = 5; });

          await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
          await t.game('pause');
          await t.game('act', 'clock', 100000);
          await t.game('step', 4);
          await t.game('setState', { player: { skillShots: 1 } });
          await t.game('step', 1);
          await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 15000 });
          await t.waitFrames(2);

          // Check geometry while visible at waiting serve (clear of #table, #coach, #b-launch, .dmd-frame, #score, #modegrid, inside viewport)
          const serveCheck = await t.page.evaluate(() => {
            const g = window.__game, el = document.getElementById('toast'), cs = getComputedStyle(el);
            const st = g.getState();
            return {
              toast: g.toast(),
              text: el.textContent.trim(),
              anim: cs.animationName,
              hasEnter: el.classList.contains('entering'),
              hasExit: el.classList.contains('exiting'),
              score: st.player.score,
              ball: st.player.ball,
              achieves: st.audio.played.filter((n) => n === 'achieve').length,
              liveGoals: (window.__w3b01Live || []).filter((s) => /Goal reached: Straight Shooter/.test(s)).length,
              earned: Object.keys(g.progress().stats.earned),
            };
          });
          t.equal(serveCheck.toast.goal, 'skill', `${c.label}: skill goal toast active on serve`);
          t.expect(/Goal reached/.test(serveCheck.text) && /Straight Shooter/.test(serveCheck.text), `${c.label}: toast words present (${serveCheck.text})`);
          t.equal(serveCheck.earned, ['skill'], `${c.label}: goal persisted once immediately`);
          t.equal(serveCheck.achieves, 1, `${c.label}: achieve cue fires once`);
          if (c.motion === 'reduced') {
            t.equal([serveCheck.toast.phase, serveCheck.anim, serveCheck.hasEnter, serveCheck.hasExit], ['hold', 'none', false, false],
              `${c.label}: Reduced motion has zero entrance/exit animation`);
          }

          const tBox = await boxOf(t.page, '#toast');
          const tblBox = await boxOf(t.page, '#table');
          const coachBox = await boxOf(t.page, '#coach');
          const launchBox = await boxOf(t.page, '#b-launch');
          const dmdBox = await boxOf(t.page, '.dmd-frame');
          const scoreBox = await boxOf(t.page, '#score');
          t.expect(!!tBox && tBox[0] >= 0 && tBox[2] <= c.w + 0.5 && tBox[3] <= c.h + 0.5,
            `${c.label}: toast inside viewport ${c.w}x${c.h}: ${JSON.stringify(tBox)}`);
          t.expect(!meets(tBox, tblBox), `${c.label}: toast off #table (${JSON.stringify(tBox)} vs ${JSON.stringify(tblBox)})`);
          if (coachBox) t.expect(!meets(tBox, coachBox), `${c.label}: toast clear of #coach tip (${JSON.stringify(tBox)} vs ${JSON.stringify(coachBox)})`);
          if (launchBox) t.expect(!meets(tBox, launchBox), `${c.label}: toast clear of Launch button`);
          t.expect(!meets(tBox, dmdBox) && !meets(tBox, scoreBox), `${c.label}: toast clear of DMD and score`);

          // Pause/Menu interruption while visible -> hides immediately, stays queued, resumes WITHOUT second achieve/live
          await t.game('scene', 'pause');
          await t.waitFrames(1);
          const pausedSnap = await t.game('toast');
          t.equal(pausedSnap.shown, false, `${c.label}: toast hides immediately on Pause/Menu`);
          t.equal(pausedSnap.waiting[0], 'skill', `${c.label}: interrupted toast stays queued during Pause`);
          await t.page.click('#b-resume');
          await t.page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 10000 });
          const afterMenu = await t.page.evaluate(() => ({
            toast: window.__game.toast(),
            achieves: window.__game.getState().audio.played.filter((n) => n === 'achieve').length,
            liveGoals: (window.__w3b01Live || []).filter((s) => /Goal reached: Straight Shooter/.test(s)).length,
          }));
          t.equal(afterMenu.toast.goal, 'skill', `${c.label}: toast resumes after Menu closes`);
          t.equal(afterMenu.achieves, 1, `${c.label}: achieve cue NOT replayed after Menu interruption (CD-WF5-13)`);
          t.expect(afterMenu.liveGoals <= 1, `${c.label}: live announcement NOT replayed after Menu interruption (got ${afterMenu.liveGoals})`);

          // Manual plunge release while toast is visible -> MUST withdraw on the VERY NEXT rendered frame!
          const launchSnap = await t.page.evaluate(() => {
            const g = window.__game;
            const beforeScore = g.getState().player.score, beforeBall = g.getState().player.ball;
            g.act('plunge', 0.85);
            const syncAfterPlunge = g.toast();
            g.step(1);
            const nextFrame = g.toast();
            const ball0 = g.getState().physics.balls[0];
            g.step(20);
            const inFlight = g.toast();
            const ball20 = g.getState().physics.balls[0];
            return {
              syncAfterPlunge, nextFrame, inFlight,
              scoreDelta: g.getState().player.score - beforeScore,
              ballDelta: g.getState().player.ball - beforeBall,
              ballIds: [ball0 && ball0.id, ball20 && ball20.id],
              ballYs: [ball0 && Math.round(ball0.y), ball20 && Math.round(ball20.y)],
            };
          });
          t.equal(launchSnap.syncAfterPlunge.shown, false, `${c.label}: toast withdraws synchronously on manual release`);
          t.equal(launchSnap.nextFrame.shown, false, `${c.label}: toast hidden on very next rendered frame after plunge`);
          t.equal(launchSnap.inFlight.shown, false, `${c.label}: toast stays hidden during ball passage (${JSON.stringify(launchSnap.ballYs)})`);
          t.equal(launchSnap.nextFrame.waiting[0], 'skill', `${c.label}: interrupted goal remains queued for next safe serve`);
          t.equal([launchSnap.scoreDelta, launchSnap.ballDelta], [0, 0], `${c.label}: withdrawing toast causes zero score or turn change`);

          // Return to a safe waiting serve -> toast returns with preserved remaining hold, still <= 1 achieve & <= 1 live!
          const safeReturn = await t.page.evaluate(() => {
            const g = window.__game;
            g.act('clearBalls');
            g.setState({ mb: null, ball: { inLane: true, fed: false, launched: false } });
            g.act('placeBall', 498.5, 103.5, 0, 0);
            g.act('clock', 102000);
            g.step(1);
            return {
              toast: g.toast(),
              achieves: g.getState().audio.played.filter((n) => n === 'achieve').length,
              liveGoals: (window.__w3b01Live || []).filter((s) => /Goal reached: Straight Shooter/.test(s)).length,
              earned: Object.keys(g.progress().stats.earned),
            };
          });
          t.equal(safeReturn.toast.shown, true, `${c.label}: toast returns at next safe serve`);
          t.equal(safeReturn.toast.goal, 'skill', `${c.label}: same goal id returned`);
          t.equal(safeReturn.achieves, 1, `${c.label}: strictly 1 achieve cue across Menu + launch interruptions`);
          t.expect(safeReturn.liveGoals <= 1, `${c.label}: at most 1 live announcement across Menu + launch interruptions (${safeReturn.liveGoals})`);
          t.equal(safeReturn.earned, ['skill'], `${c.label}: goal persisted strictly once`);

          // Verify Records screen lists the saved goal once
          await t.game('scene', 'records');
          await t.waitFrames(1);
          const recText = await t.page.locator('#screens').textContent();
          t.expect(/Straight Shooter/.test(recText), `${c.label}: Records lists Straight Shooter`);
          t.equal((await t.game('toast')).shown, false, `${c.label}: toast hidden while Records is open`);
        }

        // 2. Staged automatic feed (`autoLaunch` / `G.ball.fed`) withdraws toast immediately in BOTH Full and Reduced
        await t.page.setViewportSize({ width: 390, height: 844 });
        for (const motion of ['full', 'reduced']) {
          await clearProfile(t);
          await t.game('applySettings', { tier: '2d', motion, tipsSeen: true, sound: false, music: false, ambience: false });
          await t.page.evaluate(() => { window.__game.toastHoldSec = 5; });
          await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
          await t.game('pause');
          await t.game('act', 'clock', 110000);
          await t.game('step', 4);
          await t.game('setState', { player: { skillShots: 1 } });
          await t.game('step', 1);
          t.equal((await t.game('toast')).shown, true, `staged-feed ${motion}: toast shown before auto-feed`);
          const fedRes = await t.page.evaluate(() => {
            const g = window.__game;
            // Trigger kickback-style / lock-style staged automatic feed (ball.fed = true while ball staged in shooter lane)
            g.setState({ ball: { inLane: false, fed: true, launched: false } });
            g.step(1);
            return g.toast();
          });
          t.equal(fedRes.shown, false, `staged-feed ${motion}: toast withdraws immediately when staged automatic feed begins`);
          t.equal(fedRes.waiting[0], 'skill', `staged-feed ${motion}: toast preserved in queue`);
        }
      } finally {
        await t.page.setViewportSize(origVp);
      }
    },
  },

  // ----------------------------------------------------------------------------------------------- W4-P-N04 (Busy two-ball Arlington arch in High & 2D, Full & Reduced + Desktop & Rotation controls)
  {
    name: 'W4-P-N04 [busy-goal-clear-arch / visible_arlington_arch]: two-ball Arlington fixture keeps arch, balls, and active shot cue clear in High & 2D (Full & Reduced) and desktop/rotation controls dock toast off playfield',
    viewports: ['mobile'],
    async run(t) {
      const origVp = t.page.viewportSize();
      const hasGL = (await t.state()).view === '3d';
      try {
        const tiers = hasGL ? ['2d', 'high'] : ['2d'];
        for (const tier of tiers) {
          for (const motion of ['full', 'reduced']) {
            await t.page.setViewportSize({ width: 390, height: 844 });
            await clearProfile(t);
            await t.game('applySettings', { tier, motion, tipsSeen: true, sound: false, music: false, ambience: false });
            await t.waitIdle(30000);
            await installLiveLog(t.page);
            await t.page.evaluate(() => { window.__game.toastHoldSec = 5; });

            await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
            await t.game('pause');
            await t.game('act', 'clock', 120000);
            await t.game('step', 4);
            // Admit a goal on waiting serve, then enter two-ball Arlington fixture (ball near upper arch + second ball mid-table)
            await t.game('setState', { player: { skillShots: 1 } });
            await t.game('step', 1);
            t.equal((await t.game('toast')).shown, true, `${tier}/${motion}: serve toast up before Arlington`);

            const busy = await t.page.evaluate(() => {
              const g = window.__game;
              g.act('placeBall', 252, 727, 320, -450);
              g.act('multiball', 'arlington');
              g.act('clock', 120600);
              g.step(70);
              const st = g.getState();
              return {
                toast: g.toast(),
                toastHidden: document.getElementById('toast').hidden,
                balls: st.physics.balls.map((b) => ({ id: b.id, x: Math.round(b.x), y: Math.round(b.y) })),
                mb: st.mb && st.mb.kind,
                dmd: st.dmd.text,
                earned: Object.keys(g.progress().stats.earned).sort(),
              };
            });
            t.expect(busy.balls.length >= 2 && busy.mb === 'arlington', `${tier}/${motion}: 2-ball Arlington live (${JSON.stringify(busy.balls)})`);
            t.equal([busy.toast.shown, busy.toastHidden], [false, true], `${tier}/${motion}: no goal banner during busy 2-ball Arlington play`);
            t.expect(busy.toast.waiting.includes('skill') && busy.toast.waiting.includes('arlington'),
              `${tier}/${motion}: both goals preserved in queue while Arlington runs (${JSON.stringify(busy.toast.waiting)})`);
            t.expect(busy.earned.includes('arlington') && busy.earned.includes('skill'), `${tier}/${motion}: goals saved immediately`);

            // End Arlington naturally via drain -> bonus -> next safe serve: skill resumes once without re-announcing!
            const safe = await t.page.evaluate(() => {
              const g = window.__game;
              g.setState({ ball: { saveUntil: 0 } });
              // Drain all active balls so multiball ends and bonus/next serve opens naturally
              for (let tries = 0; tries < 6; tries++) {
                const st = g.getState();
                if (st.scene === 'bonus' || (st.scene === 'game' && !st.mb && st.ball.inLane && !st.ball.fed && st.player.ball >= 2)) break;
                g.act('clearBalls');
                g.act('placeBall', 242, 4, 0, -500);
                g.step(20);
              }
              let bonusToast = null;
              for (let k = 0; k < 600; k++) {
                g.step(1);
                const st = g.getState();
                if (st.scene === 'bonus' && !bonusToast && g.toast().shown) bonusToast = g.toast();
                if (st.scene === 'game' && !st.mb && st.ball.inLane && !st.ball.fed && st.player.ball >= 2) break;
              }
              return {
                scene: g.getState().scene,
                ball: g.getState().player.ball,
                bonusToast,
                toast: g.toast(),
                achieves: g.getState().audio.played.filter((n) => n === 'achieve').length,
              };
            });
            t.expect(safe.ball >= 2 || safe.scene === 'bonus', `${tier}/${motion}: transitioned naturally to bonus/next serve (${safe.scene} ball ${safe.ball})`);
            t.equal([safe.toast.shown, safe.toast.goal], [true, 'skill'], `${tier}/${motion}: goal resumes cleanly at safe serve`);
            t.equal(safe.achieves, 1, `${tier}/${motion}: resumed goal does NOT replay achieve cue`);
          }
        }

        // Rotation control: portrait 390x844 -> landscape 844x390 -> desktop 1280x800 -> portrait 390x844
        await t.page.setViewportSize({ width: 390, height: 844 });
        await clearProfile(t);
        await t.game('applySettings', { tier: '2d', motion: 'full', tipsSeen: true, sound: false, music: false, ambience: false });
        await t.page.evaluate(() => { window.__game.toastHoldSec = 8; });
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'clock', 130000);
        await t.game('step', 4);
        await t.game('setState', { player: { skillShots: 1 } });
        await t.game('step', 1);

        for (const [w, h, expectDocked, label] of [
          [390, 844, false, 'portrait-390'],
          [844, 390, true, 'landscape-844x390'],
          [1280, 800, true, 'desktop-1280x800'],
          [390, 844, false, 'portrait-return'],
        ]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.waitFrames(3);
          const s = await t.game('toast');
          const tBox = await boxOf(t.page, '#toast');
          const tblBox = await boxOf(t.page, '#table');
          t.equal([s.shown, s.docked], [true, expectDocked], `${label}: docked=${expectDocked} while on safe serve`);
          t.expect(!!tBox && !meets(tBox, tblBox), `${label}: toast stays clear of #table (${JSON.stringify(tBox)} vs ${JSON.stringify(tblBox)})`);
        }
        // Release plunge on desktop -> withdraws immediately on desktop too!
        const deskLaunch = await t.page.evaluate(() => {
          const g = window.__game;
          g.act('plunge', 0.85); g.step(1);
          return g.toast();
        });
        t.equal(deskLaunch.shown, false, 'desktop/portrait: toast withdraws on plunge');
      } finally {
        await t.page.setViewportSize(origVp);
      }
    },
  },
];
