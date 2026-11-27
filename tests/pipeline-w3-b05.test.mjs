// Pipeline wave 3, batch W3-B05: state-machine & feel (W4-P-N01, W4-P-N02, W4-S2-03, W4-S2-04).
import { DMD } from '../src/js/ui/dmd.js';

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
];
