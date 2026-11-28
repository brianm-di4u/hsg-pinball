// Pipeline wave 3, batch W3-B05: state-machine & feel (W4-P-N01, W4-P-N02, W4-S2-03, W4-S2-04).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DMD } from '../src/js/ui/dmd.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, flipper, plunger, launchReady, api } from '../src/js/sim/rules.js';
import { TAP_PULL, MIN_STRENGTH, SKILL_LANES, heldStrength, autoPlunge, TICK } from '../src/js/sim/physics.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b05', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-P-N01
  {
    name: 'W4-P-N01 gamepad flip executes on the polled frame (zero +1-frame lag), app.start/resume reset acc, and pause freezes view.draw, effects[] expiry, and DMD clock',
    viewports: ['desktop'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });

      // 1. Gamepad zero-lag: LB press polled on frame N executes on frame N (zero +1-frame lag behind Frame-1 audio)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'clearBalls');
      const sameFrame = await t.page.evaluate(async () => {
        const raf = () => new Promise((r) => requestAnimationFrame(r));
        await raf();
        let hits = 0;
        for (let k = 0; k < 5; k++) {
          await raf();
          window.__pad.buttons[4].pressed = true;
          await raf();
          const fL = window.__game.getState().physics.flippers.find((f) => f.side === 'L');
          if (fL.held && fL.theta > 0) hits++;
          window.__pad.buttons[4].pressed = false;
          await raf(); await raf();
        }
        return hits;
      });
      t.equal(sameFrame, 5, 'gamepad flip executes on the exact frame it is polled (5/5, got ' + sameFrame + ')');

      // 2. Pause freezes render clock, view.draw (steam/ripples/drawn), effects[] expiry, and DMD callout lifetime
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.waitFrames(4);
      // Emit a short 1.0 s DMD callout + bumper flash/steam effects right before pausing
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.waitFrames(2);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      await t.waitFrames(3);

      const p0 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        gl: window.__game.glowInfo(),
      }));
      t.equal(p0.ti.paused, true, 'real pause active');
      t.equal(p0.ti.acc, 0, 'acc reset to 0 on pause');
      t.expect(p0.ti.effects > 0, 'active effects present when paused: ' + p0.ti.effects);
      t.expect(!!p0.s.dmd.text, 'active DMD callout present when paused: ' + p0.s.dmd.text);

      // Hold paused past both the 2.0 s effects[] TTL and the 1.5 s DMD callout duration (2.3 s wall-clock)
      await t.page.waitForTimeout(2300);
      await t.waitFrames(6);

      const p1 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        gl: window.__game.glowInfo(),
      }));
      t.equal(p1.ti.clock, p0.ti.clock, 'render clock stays frozen while paused: ' + p0.ti.clock + ' vs ' + p1.ti.clock);
      t.equal(p1.s.drawn, p0.s.drawn, 'view.draw stops churning behind Pause menu: ' + p0.s.drawn + ' vs ' + p1.s.drawn);
      t.equal(p1.gl.uploads, p0.gl.uploads, '3D steam does not advance or upload while paused');
      t.equal(p1.s.gfx.ripple.map((r) => [r.x, r.y]), p0.s.gfx.ripple.map((r) => [r.x, r.y]), '3D lake ripples stay frozen while paused');
      t.equal(p1.ti.effects, p0.ti.effects, 'effects[] do not expire while paused: ' + p1.ti.effects + ' vs ' + p0.ti.effects);
      t.equal(p1.s.dmd.text, p0.s.dmd.text, 'DMD callout does not expire while paused: ' + p1.s.dmd.text);

      // Resume: clock resumes seamlessly from the frozen timestamp (not jumping +2.3 s), so DMD callout & effects survive resume
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.waitFrames(2);
      const r0 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
      }));
      t.expect(r0.ti.clock - p0.ti.clock >= 0 && r0.ti.clock - p0.ti.clock < 0.6, 'clock resumed seamlessly without absorbing 2.3 s pause jump: +' + (r0.ti.clock - p0.ti.clock).toFixed(3) + ' s');
      t.equal(r0.s.dmd.text, p0.s.dmd.text, 'DMD callout is still live immediately after resume: ' + r0.s.dmd.text);
      t.expect(r0.s.drawn > p0.s.drawn, 'view.draw resumes drawing after unpause');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-P-N02
  {
    name: 'W4-P-N02 DMD priority queue: prio >= 3 preempts equal priority, scene transitions flush stale queue without re-queuing, TILT never replays celebrations, and routine backlog caps at 1 fresh entry',
    node: true,
    async run(t) {
      // 1. Equal prio >= 3 preemption: VALLEY OF THE VAPORS immediately preempts ARLINGTON MULTIBALL (no 2.6 s wait, no replay)
      const d = new DMD();
      d.push({ text: 'ARLINGTON MULTIBALL', sub: 'RAMP JACKPOTS', ms: 2600, prio: 3, anim: 'multiball' });
      d.push({ text: '2-WAY COMBO', sub: '20,000', ms: 1100, prio: 2 });
      d.push({ text: 'MOUNTAIN TOWER', sub: '2 MORE', ms: 1100, prio: 1 });
      d.push({ text: 'VALLEY OF THE VAPORS', sub: 'ALL SHOTS LIT', ms: 3000, prio: 3, anim: 'wizard' });
      t.equal(d.cur.text, 'VALLEY OF THE VAPORS', 'wizard immediately preempts equal-prio multiball');
      t.equal(d.queue.map((q) => q.text), [], 'wizard flushes stale lower-prio queue and does not re-queue ARLINGTON MULTIBALL');

      // 2. Mode start flushes stale pre-mode combos & routine callouts
      const d2 = new DMD();
      d2.push({ text: '2-WAY COMBO', sub: '20,000', ms: 1100, prio: 2 });
      d2.push({ text: 'MOUNTAIN TOWER', sub: '1 MORE', ms: 1100, prio: 1 });
      d2.push({ text: 'DERBY DAY', sub: 'RAMPS, ORBITS', ms: 2200, prio: 3, anim: { kind: 'mode', id: 'derby' } });
      t.equal(d2.cur.text, 'DERBY DAY', 'mode start immediately takes screen');
      t.equal(d2.queue.map((q) => q.text), [], 'stale pre-mode callouts flushed (cannot interrupt DERBY DAY later)');

      // 3. TILT (prio 4) clears queue and NEVER unshifts prior prio 2/3 celebrations to replay after TILT
      const d3 = new DMD();
      d3.push({ text: 'SUPER JACKPOT', sub: '250,000', ms: 2500, prio: 3, anim: 'jackpot' });
      d3.push({ text: '2-WAY COMBO', sub: '20,000', ms: 1100, prio: 2 });
      d3.push({ text: 'TILT', sub: 'NO FLIPPERS, NO BONUS', ms: 3000, prio: 4 });
      t.equal(d3.cur.text, 'TILT', 'TILT immediately preempts active celebration');
      t.equal(d3.queue.map((q) => q.text), [], 'TILT flushes queue and never re-queues pre-Tilt celebrations');
      // A prio-3 callout cannot interrupt active TILT (prio 4)
      d3.push({ text: 'EXTRA BALL', sub: '', ms: 2000, prio: 3, anim: 'eb' });
      t.equal(d3.cur.text, 'TILT', 'prio 3 does not interrupt prio 4 TILT');

      // 4. GAME OVER clears stale queue and takes screen immediately
      const d4 = new DMD();
      d4.push({ text: 'BALL SAVED', sub: '', ms: 1400, prio: 3 });
      d4.push({ text: 'FORDYCE', sub: '1915', ms: 1500, prio: 1 });
      d4.push({ text: 'GAME OVER', sub: '500,000', ms: 2500, prio: 3 });
      t.equal(d4.cur.text, 'GAME OVER', 'GAME OVER preempts equal-prio callout');
      t.equal(d4.queue.map((q) => q.text), [], 'GAME OVER flushes stale queue');

      // 5. Routine backlog (prio <= 1) capped at 1 fresh latest-wins entry
      const d5 = new DMD();
      d5.push({ text: 'BALL 1 · LANE S', sub: 'SKILL SHOT', ms: 1400, prio: 2 });
      for (const h of ['SUPERIOR', 'HALE', 'MAURICE', 'FORDYCE', 'OZARK']) d5.push({ text: h, sub: 'FACT', ms: 1500, prio: 1 });
      t.equal(d5.cur.text, 'BALL 1 · LANE S', 'prio 2 stays active while routine hits arrive');
      t.equal(d5.queue.map((q) => q.text), ['OZARK'], 'routine backlog capped to 1 fresh latest-wins entry (OZARK)');
    },
  },
  {
    name: 'W4-P-N02 live browser: DMD and #callout immediately show VALLEY OF THE VAPORS over ARLINGTON MULTIBALL and flush pre-Tilt celebrations',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 1);
      t.equal((await t.state()).dmd.text, 'ARLINGTON MULTIBALL', 'Arlington Multiball banner active');
      await t.game('act', 'multiball', 'valley');
      await t.game('step', 1);
      const s = await t.state();
      const coTitle = await t.page.locator('#co-t').textContent();
      t.equal([s.dmd.text, coTitle, s.dmd.queue.length], ['VALLEY OF THE VAPORS', 'VALLEY OF THE VAPORS', 0], 'DMD and #callout immediately reflect VALLEY OF THE VAPORS with zero stale Arlington backlog');
      // Trigger TILT while Valley banner is up
      await t.game('setState', { player: { bob: 1.5, warnings: 2, tilted: false } });
      await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      const sTilt = await t.state();
      t.equal([sTilt.dmd.text, sTilt.dmd.queue.length], ['TILT', 0], 'TILT immediately replaces active climax with empty queue (no pre-Tilt replay)');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-03
  {
    name: 'W4-S2-03 ball-save slowmo keeps slowmoDip and smooth 180 ms ease without stretching 0.9 s autoLaunch, slowLeft survives pause, climax beats stay 1.0x with VFX/haptics, and resetVisualState clears session bleed',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full', haptics: true });
      await t.page.evaluate(() => {
        window.__vib = [];
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p) => { window.__vib.push(p); return true; } });
        window.__game.slowmo = true;
      });

      // 1. Lone ball save: slowmoDip fires, timeScale starts at 0.35, slowLeft survives a 650 ms pause without expiring,
      //    and resumes with smooth ease-out back to 1.0 without stretching autoLaunch's 0.9 s relaunch
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      const s0 = await t.state();
      const dips0 = s0.audio.dips;
      await t.game('setState', { ball: { saveUntil: s0.t + 60, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 10);
      const afterDrain = await t.page.evaluate(() => ({ s: window.__game.getState(), ti: window.__game.timingInfo() }));
      t.equal(afterDrain.s.audio.dips, dips0 + 1, 'CD-WF4-07: ball-save slowmoDip still plays');
      t.equal(afterDrain.ti.timeScale, 0.35, 'visual relief starts at 0.35');
      t.expect(afterDrain.ti.slowLeft > 0.45 && afterDrain.ti.slowLeft <= 0.5, 'pause-safe slowLeft initialized: ' + afterDrain.ti.slowLeft);

      // Real pause for 650 ms (> 500 ms slowmo window): slowLeft must NOT expire on wall clock
      await t.game('resume');
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      const slBeforePause = (await t.game('timingInfo')).slowLeft;
      await t.page.waitForTimeout(650);
      const slDuringPause = (await t.game('timingInfo')).slowLeft;
      t.equal(slDuringPause, slBeforePause, 'slowLeft does not expire during 650 ms wall-clock pause: ' + slDuringPause + ' vs ' + slBeforePause);

      // Unpause: monitor real-time autoLaunch delivery + smooth timeScale ramp (intermediate values between 0.35 and 1.0)
      const launchRes = await t.page.evaluate(async () => {
        const g = window.__game;
        const scales = [];
        const t0 = performance.now();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        let launchedAt = null;
        while (performance.now() - t0 < 2200) {
          await new Promise((r) => requestAnimationFrame(r));
          const ti = g.timingInfo();
          scales.push(ti.timeScale);
          const s = g.getState();
          if (launchedAt == null && s.physics.balls.some((b) => !b.held && b.y > 160)) launchedAt = performance.now() - t0;
          if (launchedAt != null && ti.timeScale === 1) break;
        }
        return { launchedAt, scales, endScale: g.timingInfo().timeScale };
      });
      t.expect(launchRes.scales.some((v) => v > 0.36 && v < 0.99), 'timeScale eases smoothly back over final 180 ms (no hard snap): ' + JSON.stringify([...new Set(launchRes.scales)].slice(0, 10)));
      t.equal(launchRes.endScale, 1, 'timeScale settles cleanly at 1.0');
      t.expect(launchRes.launchedAt != null && launchRes.launchedAt < 1120, 'autoLaunch 0.9 s relaunch is NOT stretched by slowmo (~0.9 s, got ' + Math.round(launchRes.launchedAt) + ' ms)');

      // 2. Climax beats (Boil / Lock / Super Jackpot) keep timeScale === 1.0 (CD-WF4-01) with VFX flasher, camera micro-kick, and weighted haptics
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 }, features: { springTemp: 141, boilUntil: 0 } });
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.game('step', 2);
      const boilState = await t.page.evaluate(() => ({
        ti: window.__game.timingInfo(),
        hw: window.__game.hardwareInfo(),
        vib: window.__vib.slice(),
      }));
      t.equal(boilState.ti.timeScale, 1, 'CD-WF4-01: 143 F Boil keeps timeScale === 1.0 (zero physics hit-stop)');
      t.expect(boilState.hw.flash.lights.length > 0 || !!boilState.hw.flash.glow, 'Boil fires snap-out climax VFX flasher');
      t.expect(boilState.ti.visual && boilState.ti.visual.camOffset[1] < -0.5, 'Boil delivers non-blocking camera micro-kick: ' + JSON.stringify(boilState.ti.visual && boilState.ti.visual.camOffset));
      t.expect(boilState.vib.some((p) => Array.isArray(p) && p.length === 3), 'Boil delivers weighted haptic pulse: ' + JSON.stringify(boilState.vib));

      // 3. resetVisualState() on app.start() and startDemo() clears timeScale, slowLeft, acc, effects[], spinVel, and moodState
      await t.game('act', 'mode', 1);
      await t.game('act', 'switch', 'spinner', 'spinner', 36);
      await t.game('setState', { ball: { saveUntil: 999, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 10);
      const dirty = await t.game('timingInfo');
      t.expect(dirty.timeScale < 1 && dirty.slowLeft > 0 && dirty.effects > 0 && dirty.visual.spinVel !== 0 && dirty.visual.moodKey !== 'none', 'dirty state populated before restart: ' + JSON.stringify(dirty));

      await t.game('scene', 'game');   // triggers app.start() -> resetVisualState()
      const cleanStart = await t.game('timingInfo');
      t.equal([cleanStart.timeScale, cleanStart.slowLeft, cleanStart.acc, cleanStart.effects, cleanStart.visual.spinVel, cleanStart.visual.moodKey], [1, 0, 0, 0, 0, 'none'], 'app.start() clears all transient visual/timing state: ' + JSON.stringify(cleanStart));

      // Re-dirty and quit to title (startDemo())
      await t.game('pause');
      await t.game('act', 'mode', 2);
      await t.game('act', 'switch', 'spinner', 'spinner', 36);
      await t.game('setState', { ball: { saveUntil: 999, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 10);
      await t.game('scene', 'title');   // triggers startDemo() -> resetVisualState()
      const cleanDemo = await t.game('timingInfo');
      t.equal([cleanDemo.timeScale, cleanDemo.slowLeft, cleanDemo.acc, cleanDemo.effects, cleanDemo.visual.spinVel, cleanDemo.visual.moodKey], [1, 0, 0, 0, 0, 'none'], 'startDemo() clears all transient visual/timing state: ' + JSON.stringify(cleanDemo));

      await t.page.evaluate(() => { window.__game.slowmo = false; });
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-04
  {
    name: 'W4-S2-04 TAP_PULL tightened to 4 mm with lane A at 0.14-0.28 (clear gap left of A), plunger gated to manual serve, and zero phantom flipDown after skipBonus',
    node: true,
    async run(t) {
      // 1. TAP_PULL = 4 mm (100 ms, 8% pull), MIN_STRENGTH = 0.7 (CD-WF0-06), A-P-S order (CD-WF1-04) with clean gap 0.08..0.14
      t.equal(TAP_PULL, 4, 'TAP_PULL tightened to 4 mm (100 ms)');
      t.equal(MIN_STRENGTH, 0.7, 'CD-WF0-06: MIN_STRENGTH preserved at 0.7');
      // W6-S3-06 (wave 5) narrowed the P and S marks to their stable cores inside these bands; A's band, and the gap left of it, are as they were
      t.equal(SKILL_LANES[2], [0.14, 0.28], 'lane A starts at 0.14-0.28 leaving 0.08..0.14 gap left of A');
      t.expect(SKILL_LANES[1][0] >= 0.30 && SKILL_LANES[1][1] <= 0.43 && SKILL_LANES[0][0] >= 0.46 && SKILL_LANES[0][1] <= 0.60 && SKILL_LANES[1][0] < SKILL_LANES[1][1] && SKILL_LANES[0][0] < SKILL_LANES[0][1], 'the P mark is inside 0.30-0.43 and the S mark inside 0.46-0.60: ' + JSON.stringify(SKILL_LANES));
      t.expect(SKILL_LANES[2][0] - TAP_PULL / 50 >= 0.055, 'clear >= 5.5% buffer between TAP_PULL (0.08) and lane A (0.14)');
      t.expect(heldStrength(TAP_PULL / 50) >= 0.7 && heldStrength(0.14) >= 0.7, 'every hold >= 4 mm clears the shooter lane');

      // 2. Plunger strictly gated to manual serve (G.ball.inLane && G.w.balls.length === 1)
      const G = createGame(T, { seed: 5 });
      newGame(G, { balls: 3, seed: 5 });
      t.equal(launchReady(G), true, 'manual serve is launchReady');
      autoPlunge(G.w, 0.9);
      for (let i = 0; i < 120; i++) tick(G);
      t.equal(launchReady(G), false, 'mid-rally is NOT launchReady');
      plunger(G, true);
      t.equal(G.w.plunger.holding, false, 'mid-rally plunger(G, true) does not pull the rod');
      api.startArlington(G);
      for (let i = 0; i < 80; i++) { tick(G); plunger(G, true); t.equal(G.w.plunger.holding, false, 'multiball autoLaunch ignores manual plunger(G, true)'); }

      // 3. Zero phantom flipDown after skipBonus() (both synchronous and queued with timestamp), while real press->release still plays flipDown
      const H = createGame(T, { seed: 7 });
      newGame(H, { balls: 3, seed: 7 });
      autoPlunge(H.w, 0.9);
      for (let i = 0; i < 120; i++) tick(H);
      // Normal synchronous press -> release plays flipDown once; repeated release does not
      H.cues.length = 0;
      flipper(H, 'L', true);
      flipper(H, 'L', false);
      t.equal(H.cues.filter((c) => c.k === 'sound' && c.name === 'flipDown').length, 1, 'real held -> released emits flipDown');
      H.cues.length = 0;
      flipper(H, 'L', false);
      t.equal(H.cues.filter((c) => c.k === 'sound' && c.name === 'flipDown').length, 0, 'releasing an unheld flipper emits zero flipDown');
      // Same-frame queued press -> release emits flipDown
      H.cues.length = 0;
      const tNow = H.w.tick * TICK;
      flipper(H, 'R', true, tNow + 0.002);
      flipper(H, 'R', false, tNow + 0.004);
      t.equal(H.cues.filter((c) => c.k === 'sound' && c.name === 'flipDown').length, 1, 'same-frame queued press -> release emits flipDown');
      for (let i = 0; i < 4; i++) tick(H);

      // Drain into bonus, wait past BONUS_SKIP_AFTER (0.8 s), press flipper to skipBonus, then release: ZERO phantom flipDown
      H.ball.saveUntil = 0;
      H.w.events.push({ t: 'drain', ball: H.w.balls[0].id, x: 242 });
      for (let i = 0; i < 110; i++) tick(H);   // ~0.92 s into bonus
      t.equal(H.scene, 'bonus', 'in end-of-ball bonus');
      H.cues.length = 0;
      flipper(H, 'L', true, H.w.tick * TICK + 0.001);
      t.equal(H.scene, 'game', 'flipper down skipped bonus straight to next ball');
      H.cues.length = 0;
      flipper(H, 'L', false, H.w.tick * TICK + 0.005);
      t.equal(H.cues.filter((c) => c.k === 'sound' && c.name === 'flipDown').length, 0, 'releasing the skipBonus flipper key emits ZERO phantom flipDown');
    },
  },
  {
    name: 'W4-S2-04 browser: Launch button displays tap-zone boundary at 8% with a clear visual gap left of Lane A (14-28%), and Space mid-rally does not ramp charge synth',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.waitFrames(6);
      const geom = await t.page.evaluate(() => {
        const sk = document.querySelector('#skill');
        const r = sk.getBoundingClientRect();
        const bef = getComputedStyle(sk, '::before');
        const marks = [...sk.querySelectorAll('i')].map((m) => { const b = m.getBoundingClientRect(); return { text: m.textContent, l: (b.left - r.left) / r.width, r: (b.right - r.left) / r.width }; });
        return { tapW: parseFloat(bef.width) / r.width, marks };
      });
      t.equal(geom.marks.map((m) => m.text).join(''), 'SPA', 'marks remain S, P, A');
      t.expect(Math.abs(geom.tapW - 0.08) < 0.02, 'tap zone ::before width is ~8%: ' + geom.tapW.toFixed(3));
      t.expect(Math.abs(geom.marks[2].l - 0.14) < 0.02 && Math.abs(geom.marks[2].r - 0.28) < 0.02, 'Lane A sits at 14-28%: ' + JSON.stringify(geom.marks[2]));
      t.expect(geom.marks[2].l - geom.tapW >= 0.04, 'clear visual gap between tap boundary and Lane A');
      await shot(t, 'w4-s2-04-launch-gap');

      // Mid-rally: holding Space does NOT pull plunger or ramp charge synth
      await t.game('act', 'plunge', 0.9);
      await t.page.waitForFunction(() => !window.__game.getState().ball.inLane, null, { timeout: 10000 });
      await t.page.keyboard.down('Space');
      await t.waitFrames(10);
      const mid = await t.state();
      await t.page.keyboard.up('Space');
      t.equal([mid.physics.plunger.holding, mid.physics.plunger.pull, mid.audio.charge.p], [false, 0, 0], 'mid-rally Space never pulls rod or ramps charge synth');
    },
  },
];
