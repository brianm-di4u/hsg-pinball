// Wave 3 Batch W3-B01 (hsg-pinball-deep-1212): W4-P-N04, W4-S3-03, W4-S3-04.
// Commit 1 tests cover W4-P-N04 (merged W5-S4-03, W5-S1-04, W6-S5-06, W6-S2-05):
// pin4-goal-crosses-launch, goal-feedback-yields-to-live-play, receipt_yields_to_live_ball,
// busy-goal-clear-arch, visible_arlington_arch.
// Commit 2 tests cover W4-S3-03 (pin-contact-anchor).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import * as HW from '../src/js/gfx/hardware.js';

const MODE_TOWER = MODES.findIndex((m) => m.id === 'tower');

const T = compileTable(spec);
const SW_AT = HW.switchCenters(T);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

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

  // ----------------------------------------------------------------------------------------------- W4-S3-03 (Node: shared visualOrigin + rules.js sw tagging + scores/pan invariance)
  {
    name: 'W4-S3-03 [pin-contact-anchor] node: shared visualOrigin resolves all contact hardware, Tower Climb Round 3+ towerHeat tags triggering ramp/lock, and combos/springs/restarts preserve centered fanfare & exact scores',
    node: true,
    async run(t) {
      t.expect(typeof HW.visualOrigin === 'function', 'hardware.js exports shared visualOrigin(e, swAt, opts)');

      // 1. visualOrigin resolves every switch, hole, combo, climax, and burst within 0 mm of switchCenters(T)
      for (const sw of ['rampMade', 'orbitTop', 'reserve', 'lock', 'vapors', 'bumper1', 'bumper2', 'bumper3', 'bhSuperior', 'bhLamar']) {
        const p = HW.visualOrigin({ k: 'climax', name: 'boil', sw }, SW_AT);
        t.equal([p.x, p.y], [SW_AT[sw].x, SW_AT[sw].y], `visualOrigin resolves exact ${sw} coordinates`);
      }

      const freshGame = () => {
        const G = createGame(T, { seed: 1212 });
        newGame(G, { seed: 1212 });
        G.ball.inLane = false; G.ball.launched = true;
        G.w.balls[0].x = 246; G.w.balls[0].y = 420;
        G.cues.length = 0;
        return G;
      };
      const fireSw = (G, sw, type = 'hit') => {
        const c = SW_AT[sw];
        G.w.events.push({ t: type, sw: T.sw[sw], speed: 900, dir: 1, ball: (G.w.balls[0] || {}).id, x: c.x, y: c.y });
        tick(G);
        return G.cues.splice(0);
      };

      // 2. Tower Climb Round 3+ towerHeat boil tags triggering sw ('rampMade' and 'lock') while keeping centered pan (x === null)
      for (const trig of ['rampMade', 'lock']) {
        const G = freshGame();
        G.f.round = 3; // Round 3+ remix enables towerHeat
        api.startMode(G, MODE_TOWER);
        G.mode.t0 = G.t - 0.1; // active past mode intro without draining the ball
        G.cues.length = 0;
        G.f.springTemp = 140; G.f.boilUntil = 0;
        if (trig === 'lock') G.mode.data.lockAssist = true;
        const cues = fireSw(G, trig, trig === 'lock' ? 'hole' : 'trig');
        const boilCue = cues.find((c) => c.k === 'sound' && c.name === 'boil');
        t.expect(!!boilCue, `Tower Climb Round 3+ ${trig}: boil cue emitted`);
        t.equal(boilCue && boilCue.sw, trig, `Tower Climb Round 3+ ${trig}: towerHeat tags triggering switch sw=${trig}`);
        t.equal(boilCue && boilCue.x, null, `Tower Climb Round 3+ ${trig}: boil fanfare audio remains centered (x===null)`);
      }

      // 3. Cross-table combos (orbitTop->rampMade, rampMade->orbitTop, reserve->vapors, orbitTop->lock) tag exact triggering sw, centered combo audio, positional contact audio
      for (const [first, second, t2] of [['orbitTop', 'rampMade', 'trig'], ['rampMade', 'orbitTop', 'trig'], ['reserve', 'vapors', 'hole'], ['orbitTop', 'lock', 'hole']]) {
        const G = freshGame();
        fireSw(G, first, 'trig');
        const sBefore = G.player.score;
        const cues = fireSw(G, second, t2);
        const comboCue = cues.find((c) => c.k === 'sound' && c.name === 'combo');
        t.expect(!!comboCue, `combo ${first}->${second}: combo cue emitted`);
        t.equal(comboCue && comboCue.sw, second, `combo ${first}->${second}: anchored to triggering switch ${second}`);
        t.equal(comboCue && comboCue.x, null, `combo ${first}->${second}: fanfare stays centered`);
        t.expect(G.player.score - sBefore >= 30000, `combo ${first}->${second}: cross-table combo scored (${G.player.score - sBefore})`);
      }

      // 4. Boil threshold at each of bumper1, bumper2, bumper3
      for (const b of ['bumper1', 'bumper2', 'bumper3']) {
        const G = freshGame();
        G.f.springTemp = 140; G.f.boilUntil = 0;
        const cues = fireSw(G, b, 'bumper');
        const boilCue = cues.find((c) => c.k === 'sound' && c.name === 'boil');
        const bumpCue = cues.find((c) => c.k === 'sound' && c.name === 'bumper');
        t.equal([boilCue && boilCue.sw, boilCue && boilCue.x], [b, null], `${b}: boil anchored to ${b} with centered fanfare`);
        t.expect(bumpCue && Math.abs(bumpCue.x - SW_AT[b].x) < 1, `${b}: ordinary bumper cue keeps positional x`);
      }

      // 5. Both restart kinds (arlington & soak) at BOTH valid holes (lock & vapors)
      for (const kind of ['arlington', 'soak']) {
        for (const hole of ['lock', 'vapors']) {
          const G = freshGame();
          G.ball.mbRestart = { kind, until: G.t + 10, jackpot: 100000, hit: kind === 'soak' ? new Array(8).fill(0) : null, superLit: false, mult: 1, tickSec: null };
          const cues = fireSw(G, hole, 'hole');
          const mbCue = cues.find((c) => c.k === 'sound' && c.name === 'multiball');
          t.equal([mbCue && mbCue.sw, mbCue && mbCue.x], [hole, null], `restart ${kind}@${hole}: anchored to ${hole} with centered fanfare`);
          t.equal(G.mb && G.mb.kind, kind, `restart ${kind}@${hole}: multiball kind preserved`);
        }
      }
    },
  },

  // ----------------------------------------------------------------------------------------------- W4-S3-03 (Browser: desktop & mobile across 2D, High, Medium, Low)
  {
    name: 'W4-S3-03 [pin-contact-anchor] browser: controls (rampMade & far houses), cross-table combo, all 3 spring boils, and both restarts at both holes center within 13.5 mm while keeping dark holes, bumper caps, and clipped metal spill readable',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const hasGL = (await t.state()).view === '3d';
      const tiers = hasGL ? (t.viewport === 'desktop' ? ['2d', 'high', 'medium', 'low'] : ['2d', 'high']) : ['2d'];
      const wantPt = (sw) => [SW_AT[sw].x, SW_AT[sw].y];

      for (const tier of tiers) {
        const is2d = tier === '2d';
        await t.game('applySettings', { tier, motion: 'full', highlight: false, tipsSeen: true, callouts: false, sound: false, music: false, ambience: false });
        await t.waitIdle(30000);
        await t.waitFrames(2);
        if (!is2d && (await t.state()).view !== '3d') continue;

        const res = await t.page.evaluate(({ is2d, tier, swAt }) => {
          const g = window.__game;
          const patchLum2d = (tx, ty, rp = 4, sh = [0, 0], mode = 'mean') => {
            if (!is2d) return null;
            const c = document.getElementById('c2d'), ctx = c.getContext('2d');
            const rect = c.getBoundingClientRect(), dpr = c.width / Math.max(1, rect.width);
            const [sx, sy] = g.viewScreen(tx + (sh[0] || 0), ty - (sh[1] || 0));
            const x0 = Math.max(0, Math.round(sx * dpr) - rp), y0 = Math.max(0, Math.round(sy * dpr) - rp);
            const d = ctx.getImageData(x0, y0, rp * 2, rp * 2).data;
            let sum = 0, min = 255;
            for (let i = 0; i < d.length; i += 4) {
              const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
              sum += l; if (l < min) min = l;
            }
            return +(mode === 'min' ? min : sum / (d.length / 4)).toFixed(2);
          };
          const prep = (ms) => {
            g.newGame({ seed: 1212, balls: 3, difficulty: 'standard' });
            g.pause();
            g.act('clock', ms);
            g.act('clearBalls');
            g.act('placeBall', 246, 420, 0, 0, 1);
            g.step(1);
            g.act('clock', ms + 800);
            g.step(0);
          };
          const readOrigin = () => {
            const v = g.vfxInfo(), m = g.materialInfo(), hw = is2d ? null : g.hardwareInfo().flash;
            const origin = is2d ? v.lastAt : (tier === 'high' ? hw.lights[0] : hw.glow);
            const screen = origin ? g.viewScreen(origin[0], origin[1]) : null;
            const cubes = is2d ? 0 : (g.getState().gfx.cubes || 0);
            return { origin, screen, v, m, hw, cubes, pans: g.getState().audio.pans, score: g.getState().player.score };
          };

          const out = { controls: {}, combo: null, springs: {}, restarts: {} };
          let ms = 400000;

          // A. Controls: Arlington rampMade jackpot & far Grand Soak houses (bhSuperior, bhLamar)
          prep(ms); ms += 2000;
          g.act('multiball', 'arlington'); g.step(1); g.act('clock', ms); g.step(0);
          const s0r = g.getState().player.score;
          g.act('switch', 'rampMade', 'trig', swAt.rampMade.x); g.step(1);
          out.controls.rampMade = { ...readOrigin(), delta: g.getState().player.score - s0r, targetScr: g.viewScreen(swAt.rampMade.x, swAt.rampMade.y), pxScale: g.viewScale(swAt.rampMade.x, swAt.rampMade.y) };

          ms += 2000; prep(ms);
          g.act('multiball', 'soak'); g.step(1);
          for (const h of ['bhSuperior', 'bhLamar']) {
            ms += 2000; g.act('clock', ms); g.step(0);
            const s0 = g.getState().player.score;
            g.act('switch', h, 'target', swAt[h].x); g.step(1);
            out.controls[h] = { ...readOrigin(), delta: g.getState().player.score - s0, targetScr: g.viewScreen(swAt[h].x, swAt[h].y), pxScale: g.viewScale(swAt[h].x, swAt[h].y) };
          }

          // B. Cross-table combo: orbitTop -> rampMade
          ms += 2000; prep(ms);
          g.act('switch', 'orbitTop', 'trig', swAt.orbitTop.x); g.step(1);
          g.act('clock', ms + 1200); g.step(0);
          const s0c = g.getState().player.score;
          g.act('switch', 'rampMade', 'trig', swAt.rampMade.x); g.step(1);
          out.combo = { ...readOrigin(), delta: g.getState().player.score - s0c, targetScr: g.viewScreen(swAt.rampMade.x, swAt.rampMade.y), pxScale: g.viewScale(swAt.rampMade.x, swAt.rampMade.y) };

          // C. Threshold Boil at each spring (bumper1, bumper2, bumper3)
          for (const b of ['bumper1', 'bumper2', 'bumper3']) {
            ms += 2000; g.act('clock', ms); g.step(0);
            g.setState({ features: { springTemp: 140, boilUntil: 0 } });
            g.act('switch', b, 'bumper', swAt[b].x); g.step(1);
            const snap = readOrigin();
            const capMin = patchLum2d(swAt[b].x, swAt[b].y, 8, snap.v.shake, 'min');
            out.springs[b] = { ...snap, capMin, targetScr: g.viewScreen(swAt[b].x, swAt[b].y), pxScale: g.viewScale(swAt[b].x, swAt[b].y) };
          }

          // D. Both restarts (arlington & soak) at BOTH valid holes (lock & vapors)
          for (const kind of ['arlington', 'soak']) {
            for (const hole of ['lock', 'vapors']) {
              ms += 2000; prep(ms);
              const holeRest = patchLum2d(swAt[hole].x, swAt[hole].y, 4);
              const st0 = g.getState();
              g.setState({ ball: { mbRestart: { kind, until: st0.t + 10, jackpot: 100000, hit: kind === 'soak' ? new Array(8).fill(0) : null, superLit: false, mult: 1, tickSec: null } } });
              g.act('switch', hole, 'hole', swAt[hole].x); g.step(1);
              const snap = readOrigin();
              const holePeak = patchLum2d(swAt[hole].x, swAt[hole].y, 4, snap.v.shake);
              out.restarts[`${kind}@${hole}`] = { ...snap, holeRest, holePeak, targetScr: g.viewScreen(swAt[hole].x, swAt[hole].y), pxScale: g.viewScale(swAt[hole].x, swAt[hole].y) };
            }
          }
          return out;
        }, { is2d, tier, swAt: SW_AT });

        const checkAnchor = (label, r, sw, expectFanfare) => {
          t.expect(!!r.origin, `${t.viewport}/${tier} ${label}: origin active`);
          t.expect(dist(r.origin, wantPt(sw)) <= BALL_R,
            `${t.viewport}/${tier} ${label}: table origin ${JSON.stringify(r.origin)} within 13.5 mm of ${sw} ${JSON.stringify(wantPt(sw))}`);
          const pxTol = Math.max(4, BALL_R * r.pxScale + 1.5);
          t.expect(r.screen && dist(r.screen, r.targetScr) <= pxTol,
            `${t.viewport}/${tier} ${label}: projected screen ${JSON.stringify(r.screen)} within 1 ball radius (${pxTol.toFixed(1)} px) of ${JSON.stringify(r.targetScr)}`);
          if (expectFanfare) t.equal(r.pans[expectFanfare], 0, `${t.viewport}/${tier} ${label}: ${expectFanfare} fanfare centered (pan=0)`);
        };

        checkAnchor('control rampMade', res.controls.rampMade, 'rampMade', 'jackpot');
        t.expect(res.controls.rampMade.delta >= 75000, `${tier} rampMade jackpot scored`);
        for (const h of ['bhSuperior', 'bhLamar']) {
          checkAnchor(`control ${h}`, res.controls[h], h, 'jackpot');
          t.expect(res.controls[h].delta >= 20000, `${tier} ${h} soak jackpot scored`);
        }
        checkAnchor('cross-table combo', res.combo, 'rampMade', 'combo');
        t.expect(res.combo.delta >= 30000, `${tier} cross-table combo scored`);

        for (const b of ['bumper1', 'bumper2', 'bumper3']) {
          const r = res.springs[b];
          checkAnchor(`boil@${b}`, r, b, 'boil');
          if (tier === 'high') {
            t.expect(r.hw.lights[0][2] < 7000, `high boil@${b}: flasher attenuated (<7000) to protect 143F cap contrast (got ${r.hw.lights[0][2]})`);
          }
          if (is2d) {
            t.expect(r.capMin < 55, `2d boil@${b}: hollow collar preserves dark enamel cap emblem contrast (minLum=${r.capMin}, <55 vs >110 solid-disc washout)`);
          }
        }

        for (const kind of ['arlington', 'soak']) {
          for (const hole of ['lock', 'vapors']) {
            const key = `${kind}@${hole}`, r = res.restarts[key];
            checkAnchor(`restart ${key}`, r, hole, 'multiball');
            if (is2d) {
              t.expect(r.holePeak - r.holeRest < 14,
                `2d restart ${key}: dark hole mouth stays dark without solid disc washout (${r.holeRest} -> ${r.holePeak})`);
              const sp = r.m.spills || [];
              t.expect(sp.length >= 2 && sp[0][2] > sp[1][2] && sp[1][2] > 0,
                `2d restart ${key}: dominant metal rail catch brighter than neighbor recess (${JSON.stringify(sp)})`);
            } else if (tier === 'high') {
              t.expect(r.hw.lights[0][2] < 9500 && r.hw.lights[0][2] > 5000,
                `high restart ${key}: recess-moderated flasher intensity (${r.hw.lights[0][2]})`);
            } else {
              t.expect(r.hw.glow && r.hw.glow[2] <= 0.6 && r.hw.glow[2] >= 0.35,
                `${tier} restart ${key}: recess-moderated glow opacity (${JSON.stringify(r.hw.glow)})`);
            }
          }
        }
      }
      await t.game('act', 'clock', null);
      await t.game('applySettings', { tier: 'auto', motion: 'full', tipsSeen: true });
    },
  },

  // ----------------------------------------------------------------------------------------------- W4-S3-04 (Node: cause tagging + pure arbitrateAccents)
  {
    name: 'W4-S3-04 [pin-boil-admission] node: rules.js tags cues per contact cause, immediate 143F/2x applies, and shared arbitrateAccents prioritizes threshold peak over later routine hit with <=2 switch accents',
    node: true,
    async run(t) {
      t.expect(typeof HW.arbitrateAccents === 'function' && typeof HW.accentRegion === 'function' && !!HW.ACCENT_RANK,
        'hardware.js exports ACCENT_RANK, accentRegion, and arbitrateAccents');

      // 1. Single 140F bumper1 hit + simultaneous bhSuperior hit on same tick -> distinct deterministic causes, 143F + 2x applied immediately
      const G = createGame(T, { seed: 1212 });
      newGame(G, { seed: 1212 });
      G.ball.inLane = false; G.ball.launched = true;
      G.w.balls[0].x = 246; G.w.balls[0].y = 420;
      G.cues.length = 0;
      G.f.springTemp = 140; G.f.boilUntil = 0;
      const s0 = G.player.score;
      G.w.events.push(
        { t: 'bumper', sw: T.sw.bumper1, speed: 900, dir: 1, ball: G.w.balls[0].id, x: SW_AT.bumper1.x, y: SW_AT.bumper1.y },
        { t: 'target', sw: T.sw.bhSuperior, speed: 900, dir: 1, ball: G.w.balls[0].id, x: SW_AT.bhSuperior.x, y: SW_AT.bhSuperior.y },
      );
      tick(G);
      const cues = G.cues.splice(0);
      const boilSnd = cues.find((c) => c.k === 'sound' && c.name === 'boil');
      const bumpFl = cues.find((c) => c.k === 'flash' && c.name === 'bumper1');
      const bumpSt = cues.find((c) => c.k === 'steam');
      const supFl = cues.find((c) => c.k === 'flash' && c.name === 'bhSuperior');
      t.equal(G.f.springTemp, 143, '140F bumper hit reaches 143F immediately');
      t.expect(G.f.boilUntil > G.t, 'Boil multiplier active immediately');
      // bumper1 scores (500 + 10*143)*2 = 3860, bhSuperior unhit scores 3000*2 = 6000 -> total 9860
      t.equal(G.player.score - s0, 9860, '2x Boil multiplier applied immediately to threshold bumper and same-tick target');
      t.expect(!!boilSnd.cause && boilSnd.cause === bumpFl.cause && boilSnd.cause === bumpSt.cause,
        `same-contact boil/flash/steam share one deterministic cause (${JSON.stringify([boilSnd.cause, bumpFl.cause, bumpSt.cause])})`);
      t.expect(!!supFl.cause && supFl.cause !== boilSnd.cause,
        `adjacent contact on same tick gets distinct cause (${supFl.cause} !== ${boilSnd.cause})`);

      // 2. Pure arbitrateAccents: same-cause fold, priority over later routine hit (16 ms later), <=2 switch cap, Reduced parity
      const fx = [
        { k: 'climax', name: 'boil', sw: 'bumper1', cause: '1:0', t: 10.0 },
        { k: 'flash', name: 'bumper1', sw: 'bumper1', cause: '1:0', t: 10.0 },
        { k: 'flash', name: 'bhSuperior', sw: 'bhSuperior', cause: '2:0', t: 10.016 },
        { k: 'flash', name: 'bhLamar', sw: 'bhLamar', cause: '2:1', t: 10.016 },
        { k: 'flash', name: 'slingL', sw: 'slingL', cause: '2:2', t: 10.016 },
      ];
      const admitted = HW.arbitrateAccents(fx, 10.02, false);
      t.equal(admitted.length, 2, 'arbitrateAccents caps 4 overlapping switches at <=2 switch accents');
      t.equal([admitted[0].e.name, admitted[0].sw, admitted[0].role], ['boil', 'bumper1', 'peak'],
        'threshold boil at t=10.0 keeps slot 0 (sole peak) over later routine hits at t=10.016');
      t.equal(admitted[1].role, 'accent', 'slot 1 is subordinate accent');
      t.expect(admitted[1].sw !== 'bumper1', 'same-cause bumper1 flash folded into boil peak (never takes slot 1)');

      // Reduced: routine bumper flash omitted, climax/target steady retained; still flag never replays in Full
      const redAdmitted = HW.arbitrateAccents([
        { k: 'flash', name: 'bumper1', sw: 'bumper1', still: true, t: 10.0 },
        { k: 'flash', name: 'bhSuperior', sw: 'bhSuperior', still: true, t: 10.0 },
      ], 10.02, true);
      t.equal(redAdmitted.map((a) => a.sw), ['bhSuperior'], 'Reduced omits routine bumper flash while keeping target steady accent');
      t.equal(HW.arbitrateAccents([{ k: 'flash', name: 'bumper1', sw: 'bumper1', still: true, t: 10.0 }], 10.02, false).length, 0,
        'still-tagged Reduced effects never replay on return to Full');
      t.equal([HW.accentRegion('slingL'), HW.accentRegion('slingR'), HW.accentRegion('bumper1'), HW.accentRegion('bumper2')],
        ['slingL', 'slingR', 'springs', 'springs'], 'opposite-side slingshots map to distinct regions while bumpers share springs');
    },
  },

  // ----------------------------------------------------------------------------------------------- W4-S3-04 (Browser: single Boil, +16 ms routine overlap, 4-switch burst, regional <=3 peaks/s cap, muted & Reduced across tiers)
  {
    name: 'W4-S3-04 [pin-boil-admission] browser: Boil threshold peak survives overlapping routine target on High/Medium/Low/2D, caps 4-way hits to <=2 accents/1 peak/<=48 sparks, merges regional retriggers <=3 peaks/s, and matches muted & Reduced',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const hasGL = (await t.state()).view === '3d';
      const tiers = hasGL ? (t.viewport === 'desktop' ? ['2d', 'high', 'medium', 'low'] : ['2d', 'medium']) : ['2d'];

      for (const tier of tiers) {
        const is2d = tier === '2d';
        await t.game('applySettings', { tier, motion: 'full', highlight: false, tipsSeen: true, callouts: false, sound: false, music: false, ambience: false });
        await t.waitIdle(30000);
        await t.waitFrames(2);
        if (!is2d && (await t.state()).view !== '3d') continue;

        const r = await t.page.evaluate(({ is2d, tier, swAt }) => {
          const g = window.__game;
          const prep = (ms) => {
            g.newGame({ seed: 1212, balls: 3, difficulty: 'standard' });
            g.pause();
            g.act('clock', ms);
            g.act('clearBalls');
            g.act('placeBall', 246, 420, 0, 0, 1);
            g.step(1);
            g.act('clock', ms + 800);
            g.step(0);
          };
          const snap = () => ({
            accents: g.accentInfo ? g.accentInfo() : null,
            v: g.vfxInfo(),
            hw: is2d ? null : g.hardwareInfo().flash,
            vis: is2d ? null : g.timingInfo().visual,
            gfx: is2d ? null : g.getState().gfx,
            st: g.getState(),
          });

          // 1. Single 140F threshold bumper1 -> Boil (143F + 2x immediately)
          prep(500000);
          g.setState({ features: { springTemp: 140, boilUntil: 0 } });
          const s0 = g.getState().player.score;
          g.act('switch', 'bumper1', 'bumper', swAt.bumper1.x);
          g.step(1);
          const single = { scoreDelta: g.getState().player.score - s0, ...snap() };

          // 2. 16 ms later: routine target bhSuperior hits while Boil is active!
          g.act('clock', 500816);
          g.act('switch', 'bhSuperior', 'target', swAt.bhSuperior.x);
          g.step(1);
          const overlap16 = snap();

          // Fade check at +360 ms
          g.act('clock', 501200); g.step(0);
          const faded = snap();

          // 3. 4 simultaneous distinct switches (bumper1 boil + bhSuperior + bhLamar + slingL)
          prep(510000);
          g.setState({ features: { springTemp: 140, boilUntil: 0 } });
          g.act('switch', 'bumper1', 'bumper', swAt.bumper1.x);
          g.act('switch', 'bhSuperior', 'target', swAt.bhSuperior.x);
          g.act('switch', 'bhLamar', 'target', swAt.bhLamar.x);
          g.act('switch', 'slingL', 'sling', swAt.slingL.x);
          g.step(1);
          const fourWay = snap();

          // 4. Repeated 6-hit springs run within 0.6 s (bumper1/2/3 alternating every 120 ms) -> regional <=3 visible peaks/s + steady cap + steam subordinate
          prep(520000);
          const bNames = ['bumper1', 'bumper2', 'bumper3'];
          let peakSteps = 0, prevSparks = 0, prevPuffs = 0;
          const runTrace = [];
          for (let k = 0; k < 6; k++) {
            const ms = 520800 + k * 120, bn = bNames[k % 3];
            g.act('clock', ms);
            g.act('switch', bn, 'bumper', swAt[bn].x);
            g.step(1);
            const cur = snap();
            const isFreshPeak = cur.accents && cur.accents.some((a) => a.sw === bn && Math.abs(a.t - ms / 1000) < 0.005);
            if (isFreshPeak) peakSteps++;
            runTrace.push({ k, bn, fresh: !!isFreshPeak, active: is2d ? cur.v.active : (tier === 'high' ? cur.hw.lights.length : (cur.hw.glow ? 1 : 0)), puffs: is2d ? 0 : cur.v.steamPuffs, shown: is2d ? 0 : cur.gfx.steam.shown });
            prevSparks = is2d ? 0 : cur.v.sparks.active;
            prevPuffs = is2d ? 0 : cur.v.steamPuffs;
          }

          // 5. Reduced motion + muted at 140F -> same 143F/2x score, zero flashers/glow/sparks/rings
          g.applySettings({ motion: 'reduced', sound: false, music: false, ambience: false });
          prep(530000);
          g.setState({ features: { springTemp: 140, boilUntil: 0 } });
          const s0r = g.getState().player.score;
          g.act('switch', 'bumper1', 'bumper', swAt.bumper1.x);
          g.step(1);
          const redSingle = { scoreDelta: g.getState().player.score - s0r, ...snap() };
          g.applySettings({ motion: 'full' });

          return { single, overlap16, faded, fourWay, peakSteps, runTrace, redSingle };
        }, { is2d, tier, swAt: SW_AT });

        const bp1 = [SW_AT.bumper1.x, SW_AT.bumper1.y];
        const sup = [SW_AT.bhSuperior.x, SW_AT.bhSuperior.y];

        // 1. Single Boil check
        t.equal(r.single.st.features.springTemp, 143, `${t.viewport}/${tier} single: reaches 143F`);
        t.equal(r.single.scoreDelta, 3860, `${t.viewport}/${tier} single: 2x Boil multiplier applied immediately (3860)`);
        t.expect(r.single.accents && r.single.accents.length === 1 && r.single.accents[0].name === 'boil' && r.single.accents[0].role === 'peak',
          `${t.viewport}/${tier} single: 1 arbitrated peak (boil): ${JSON.stringify(r.single.accents)}`);
        if (is2d) {
          t.equal([r.single.v.active, r.single.v.rings], [1, 1], `${t.viewport}/2d single: 1 accent, 1 ring`);
          t.expect(dist(r.single.v.lastAt, bp1) <= BALL_R, `${t.viewport}/2d single: anchored at bumper1`);
        } else {
          t.equal(r.single.v.sparks.active, 16, `${t.viewport}/${tier} single: strictly 16 sparks (no 16+8 stacking)`);
          const orig = tier === 'high' ? r.single.hw.lights[0] : r.single.hw.glow;
          t.expect(!!orig && dist(orig, bp1) <= BALL_R, `${t.viewport}/${tier} single: light/glow anchored at bumper1`);
          if (tier === 'high') t.equal(r.single.hw.lights.length, 1, `${t.viewport}/high single: strictly 1 flasher`);
        }

        // 2. Overlapping routine target 16 ms later -> Boil MUST keep slot 0 peak & sole Medium/Low glow; bhSuperior keeps its switch response!
        t.equal(r.overlap16.accents.length, 2, `${t.viewport}/${tier} overlap16: 2 arbitrated accents`);
        t.equal([r.overlap16.accents[0].name, r.overlap16.accents[0].sw, r.overlap16.accents[0].role], ['boil', 'bumper1', 'peak'],
          `${t.viewport}/${tier} overlap16: boil keeps slot 0 peak over later bhSuperior`);
        t.equal([r.overlap16.accents[1].sw, r.overlap16.accents[1].role], ['bhSuperior', 'accent'],
          `${t.viewport}/${tier} overlap16: bhSuperior takes slot 1 accent`);
        if (is2d) {
          t.equal([r.overlap16.v.active, r.overlap16.v.rings], [2, 1], `${t.viewport}/2d overlap16: <=2 accents, strictly 1 expanding peak ring`);
          t.expect(dist(r.overlap16.v.lastAt, bp1) <= BALL_R, `${t.viewport}/2d overlap16: boil leads lastAt (${JSON.stringify(r.overlap16.v.lastAt)})`);
          t.expect(r.overlap16.v.targetHits.includes('bhSuperior'), `${t.viewport}/2d overlap16: bhSuperior keeps local switch response`);
          t.equal([r.faded.v.active, r.faded.v.rings], [0, 0], `${t.viewport}/2d faded: settles cleanly`);
        } else if (tier === 'high') {
          t.equal(r.overlap16.hw.lights.length, 2, `${t.viewport}/high overlap16: 2 flashers (peak + accent)`);
          t.expect(dist(r.overlap16.hw.lights[0], bp1) <= BALL_R && dist(r.overlap16.hw.lights[1], sup) <= BALL_R,
            `${t.viewport}/high overlap16: flasher[0]=boil, flasher[1]=bhSuperior (${JSON.stringify(r.overlap16.hw.lights)})`);
          t.expect(r.overlap16.vis.targetGlow.bhSuperior > 0, `${t.viewport}/high overlap16: bhSuperior keeps target glow`);
        } else {
          t.expect(!!r.overlap16.hw.glow && dist(r.overlap16.hw.glow, bp1) <= BALL_R,
            `${t.viewport}/${tier} overlap16: routine bhSuperior NEVER steals sole glow from Boil (got ${JSON.stringify(r.overlap16.hw.glow)})`);
          t.expect(r.overlap16.vis.targetGlow.bhSuperior > 0, `${t.viewport}/${tier} overlap16: bhSuperior still keeps its own target switch glow`);
        }

        // 3. 4 simultaneous switches -> strictly <=2 accents, 1 peak, <=48 sparks (<=24, NOT 35!)
        t.equal(r.fourWay.accents.length, 2, `${t.viewport}/${tier} fourWay: strictly capped at 2 arbitrated accents`);
        t.equal(r.fourWay.accents[0].name, 'boil', `${t.viewport}/${tier} fourWay: boil leads`);
        if (is2d) {
          t.equal([r.fourWay.v.active, r.fourWay.v.rings], [2, 1], `${t.viewport}/2d fourWay: strictly 2 active accents and 1 peak ring (not 4)`);
          t.expect(r.fourWay.v.targetHits.includes('bhSuperior') && r.fourWay.v.targetHits.includes('bhLamar'),
            `${t.viewport}/2d fourWay: further targets still show steady local switch response`);
        } else {
          t.expect(r.fourWay.v.sparks.active <= 24 && r.fourWay.v.sparks.active <= 48,
            `${t.viewport}/${tier} fourWay: sparks spawn only from <=2 arbitrated accents (${r.fourWay.v.sparks.active} <= 24, not 35)`);
          t.expect(r.fourWay.vis.targetGlow.bhSuperior > 0 && r.fourWay.vis.targetGlow.bhLamar > 0,
            `${t.viewport}/${tier} fourWay: further targets keep steady local target emissive`);
        }

        // 4. Repeated 6-hit springs run in 0.6 s -> <=3 visible peaks/s per region!
        t.expect(r.peakSteps <= 3, `${t.viewport}/${tier} 6-hit springs run capped at <=3 visible peaks/s (got ${r.peakSteps}: ${JSON.stringify(r.runTrace)})`);

        // 5. Reduced + muted parity
        t.equal([r.redSingle.st.features.springTemp, r.redSingle.scoreDelta], [143, 3860],
          `${t.viewport}/${tier} reduced/muted: identical 143F and 3860 score delta`);
        if (is2d) {
          t.equal([r.redSingle.v.rings, r.redSingle.v.shake[0], r.redSingle.v.shake[1]], [0, 0, 0],
            `${t.viewport}/2d reduced: zero expanding rings and zero shake`);
        } else {
          t.equal([r.redSingle.hw.lights.length, r.redSingle.hw.glow, r.redSingle.v.sparks.active], [0, null, 0],
            `${t.viewport}/${tier} reduced: zero flashers, glow sprite, and sparks`);
        }
      }
      await t.game('act', 'clock', null);
      await t.game('applySettings', { tier: 'auto', motion: 'full', tipsSeen: true });
    },
  },
];


