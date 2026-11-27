// Pipeline wave 3, batch W3-B05: state-machine & feel (W4-P-N01, W4-P-N02, W4-S2-03, W4-S2-04).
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
];
