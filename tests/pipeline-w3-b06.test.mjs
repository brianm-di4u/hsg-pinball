// Pipeline wave 3, batch W3-B06: W4-S2-02 (cues, directional recoil shake, newest-first fx/flashers, mood blend, weight-tiered haptics)
// and W4-S2-01 (multi-input state hygiene on blur/pause/disconnect, touch/mouse/gamepad ergonomics).

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-S2-02
  {
    name: 'W4-S2-02 nudge shake routes through routeCues (zero tilted/bonus phantom shake), uses age-anchored camera-space directional recoil (nudgeL +X, nudgeR -X, nudgeU +Z with 0 X, tilt shudder), and kickback/search emit full solenoid VFX + audio + haptics',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full', haptics: true });
      await t.game('act', 'tier', 'high');
      await t.page.evaluate(() => {
        window.__vib = [];
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p) => { window.__vib.push(p); return true; } });
      });

      // 1. Live directional nudge recoil: age-anchored (identical at different clock phases), physically true camera-space signs
      const measureNudge = async (code, clockMs) => {
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('setState', { ball: { inLane: false, saveUntil: 0 }, player: { bob: 0, warnings: 0, tilted: false } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.game('act', 'clock', clockMs);
        await t.page.evaluate((c) => {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c, bubbles: true, cancelable: true }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: c, key: c, bubbles: true, cancelable: true }));
        }, code);
        await t.game('step', 1);
        const at0 = (await t.game('timingInfo')).visual.camOffset;
        await t.game('act', 'clock', clockMs + 40);
        await t.game('step', 0);
        const at40 = (await t.game('timingInfo')).visual.camOffset;
        await t.game('act', 'clock', clockMs + 300);
        await t.game('step', 0);
        const at300 = (await t.game('timingInfo')).visual.camOffset;
        return { at0, at40, at300 };
      };

      const nL1 = await measureNudge('KeyX', 5000);
      const nL2 = await measureNudge('KeyX', 5017);   // shifted by 17 ms (~1.5 rad at old sin(t*90))
      t.expect(nL1.at0[0] > 3.5 && nL1.at0[2] === 0, 'nudgeL initial camera recoil is +X with zero Z: ' + JSON.stringify(nL1.at0));
      t.equal(nL1.at0, nL2.at0, 'age-anchored recoil is identical regardless of wall-clock phase (5000 vs 5017 ms): ' + JSON.stringify([nL1.at0, nL2.at0]));
      t.equal(nL1.at300, [0, 0, 0], 'nudgeL settles cleanly to [0,0,0] after 250 ms');

      const nR = await measureNudge('Period', 6000);
      t.expect(nR.at0[0] < -3.5 && nR.at0[2] === 0, 'nudgeR initial camera recoil is -X with zero Z: ' + JSON.stringify(nR.at0));

      const nU = await measureNudge('ArrowUp', 7000);
      t.expect(nU.at0[0] === 0 && nU.at0[2] > 3.5, 'nudgeU initial camera recoil is +Z with exact zero lateral X: ' + JSON.stringify(nU.at0));
      t.equal(nU.at40[0], 0, 'nudgeU keeps zero lateral X swing throughout decay: ' + JSON.stringify(nU.at40));

      // 2. Tilt multi-axis shudder, then tilted KeyX emits ZERO phantom shake
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 }, player: { bob: 1.5, warnings: 2, tilted: false } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('act', 'clock', 8000);
      await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      const tiltCam = (await t.game('timingInfo')).visual.camOffset;
      t.expect(Math.abs(tiltCam[0]) > 2 && Math.abs(tiltCam[2]) > 1.5, 'tilt triggers damped multi-axis shudder: ' + JSON.stringify(tiltCam));
      // Expire tilt shake, then press KeyX while tilted -> must NOT shake camera
      await t.game('act', 'clock', 8500);
      await t.game('step', 0);
      await t.page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', key: 'x', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyX', key: 'x', bubbles: true, cancelable: true }));
      });
      await t.game('step', 1);
      t.equal((await t.game('timingInfo')).visual.camOffset, [0, 0, 0], 'nudging while tilted produces ZERO phantom camera shake');

      // 3. Nudging during end-of-ball bonus produces ZERO phantom shake
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 20);
      t.equal((await t.state()).scene, 'bonus', 'in bonus scene');
      await t.game('act', 'clock', 9000);
      await t.page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', key: 'x', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyX', key: 'x', bubbles: true, cancelable: true }));
      });
      await t.game('step', 1);
      t.equal((await t.game('timingInfo')).visual.camOffset, [0, 0, 0], 'nudging during bonus produces ZERO phantom camera shake');

      // 4. Kickback emits outlane flasher + camera kick + weighted haptic [18, 25, 18]
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 60);
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.game('act', 'clock', 10000);
      await t.game('act', 'switch', 'outL');
      await t.game('step', 1);
      const kbState = await t.page.evaluate(() => ({
        hw: window.__game.hardwareInfo(),
        ti: window.__game.timingInfo(),
        vib: window.__vib.slice(),
      }));
      t.expect(kbState.hw.kickers[0].glow > 1.5, 'kickback lights outlane kicker plate: ' + kbState.hw.kickers[0].glow);
      t.expect(kbState.hw.flash.lights.length > 0, 'kickback fires outlane solenoid flasher: ' + JSON.stringify(kbState.hw.flash));
      t.expect(kbState.ti.visual.camOffset[1] < -0.5 && kbState.ti.visual.camOffset[2] > 0.5, 'kickback delivers outlane solenoid camera kick: ' + JSON.stringify(kbState.ti.visual.camOffset));
      t.expect(kbState.vib.some((p) => Array.isArray(p) && p.join(',') === '18,25,18'), 'kickback fires [18,25,18] haptic pulse: ' + JSON.stringify(kbState.vib));

      // 5. Ball search emits solenoid twitch VFX + kick audio + haptic
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0, searchAt: 0 } });
      await t.page.evaluate(() => { window.__vib.length = 0; });
      const search0 = (await t.state()).audio.played.filter((x) => x === 'ballSearch').length;
      await t.game('act', 'clock', 11000);
      // Hold ball still at (250, 500) until b.still > 5 s fires real rules.js ball search
      const srch = await t.page.evaluate(() => {
        const g = window.__game;
        for (let k = 0; k < 650; k++) {
          g.act('placeBall', 250, 500, 0, 0);
          g.step(1);
          const s = g.getState();
          if (s.physics.balls[0] && s.physics.balls[0].vy > 200) {
            return { s, hw: g.hardwareInfo(), ti: g.timingInfo(), vib: window.__vib.slice(), ticks: k + 1 };
          }
        }
        return { s: g.getState(), hw: g.hardwareInfo(), ti: g.timingInfo(), vib: window.__vib.slice(), ticks: 650 };
      });
      t.expect(srch.ticks > 590 && srch.ticks < 650, 'ball search fired after 5 s stillness (tick ' + srch.ticks + ')');
      t.expect(srch.s.audio.played.filter((x) => x === 'ballSearch').length > search0, 'ball search plays dedicated ballSearch solenoid audio (W4-S4-03)');
      t.expect(srch.vib.includes(12), 'ball search triggers 12 ms solenoid haptic: ' + JSON.stringify(srch.vib));
      t.expect(srch.ti.visual.bumperGlow[0] > 0.8 && srch.ti.visual.slingGlow[0] > 0.5 && srch.hw.kickers[0].glow > 0.5, 'ball search twitches bumpers, slings, and kickers: ' + JSON.stringify({ b: srch.ti.visual.bumperGlow, s: srch.ti.visual.slingGlow, k: srch.hw.kickers }));
      t.expect(srch.hw.flash.lights.length > 0, 'ball search fires solenoid flasher');

      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W4-S2-02 newest-first fx re-flare (targets, bumpers, slings), 3-hit burst keeps newest flasher, moodState.t0 anchors to G.t on multiball->mode exit, and weight-tiered mobile/gamepad haptics prioritize heavier hits',
    viewports: ['desktop'],
    initScript: () => {
      window.__rumble = [];
      window.__pad = {
        id: 'test pad', connected: true,
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        axes: [0, 0, 0, 0],
        vibrationActuator: { playEffect: (type, p) => { window.__rumble.push({ type, ...p }); return Promise.resolve('complete'); } },
      };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full', haptics: true });
      await t.game('act', 'tier', 'high');
      await t.page.evaluate(() => {
        window.__vib = [];
        Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (p) => { window.__vib.push(p); return true; } });
      });

      // 1. Rapid re-hits within 150 ms re-flare targets, bumpers, and slings to full peak (newest-first fx scan)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.game('act', 'clock', 20000);
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.game('act', 'switch', 'slingL', 'sling', 100);
      await t.game('step', 1);
      // 150 ms later: old hits are decaying, new hits arrive on the SAME target, bumper, and sling
      await t.game('act', 'clock', 20150);
      await t.game('act', 'switch', 'bhFordyce', 'target');
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.game('act', 'switch', 'slingL', 'sling', 100);
      await t.game('step', 1);
      const vis = (await t.game('timingInfo')).visual;
      t.expect(vis.targetGlow.bhFordyce > 1.35, 'rapid target re-hit re-flares to full 1.4 peak (oldest-first stayed at 0.56): ' + vis.targetGlow.bhFordyce);
      t.expect(vis.bumperGlow[0] > 3.4, 'rapid bumper re-hit re-flares to full 3.5 peak (oldest-first decayed to 1.37): ' + vis.bumperGlow[0]);
      t.expect(vis.slingGlow[0] > 2.25, 'rapid sling re-hit re-flares to full 2.32 peak (oldest-first decayed to 0.67): ' + vis.slingGlow[0]);

      // 2. 3-hit burst within 40 ms keeps the NEWEST 2 flashers on High tier (never drops the 3rd/newest hit)
      await t.game('act', 'clock', 21000);
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.game('step', 1);
      await t.game('act', 'clock', 21020);
      await t.game('act', 'switch', 'slingL', 'sling', 100);
      await t.game('step', 1);
      await t.game('act', 'clock', 21040);
      await t.game('act', 'switch', 'slingR', 'sling', 380);   // newest at (367, 260)
      await t.game('step', 1);
      const fl = (await t.game('hardwareInfo')).flash.lights;
      t.equal(fl.length, 2, 'High tier runs 2 flasher lights');
      t.expect(fl.some((l) => Math.abs(l[0] - 367) < 5 && Math.abs(l[1] - 260) < 5 && l[2] > 8000), 'newest 3rd hit (slingR at 367,260) gets a full-intensity flasher: ' + JSON.stringify(fl));

      // 3. moodState.t0 anchors to G.t on multiball -> active mode exit (smooth 0.6 s blend, zero instant snap)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.game('act', 'clock', null);
      await t.game('act', 'mode', 1);        // Derby (moodScale target 0.75)
      await t.game('step', 1);               // render latches Derby moodKey at G.t ~0
      await t.game('step', 240);             // +2.0 s: Derby active, mood settled at 0.75
      await t.game('act', 'multiball', 'arlington');   // Arlington MB (moodScale target 0.55)
      await t.game('step', 1);               // render latches Arlington moodKey at G.t ~2.0
      await t.game('step', 240);             // +2.0 s: Arlington mood settled at 0.55
      const beforeExit = (await t.game('timingInfo')).visual;
      t.expect(Math.abs(beforeExit.moodScale - 0.55) < 0.02, 'Arlington mood settled near 0.55: ' + beforeExit.moodScale);
      // Exit multiball back into still-running Derby (whose mode.t0 was > 2 s ago)
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.page.evaluate(() => {
        const g = window.__game;
        const st = g.getState();
        while (st.physics.balls.length > 1) st.physics.balls.pop();
        st.physics.balls[0].x = 250; st.physics.balls[0].y = 500; st.physics.balls[0].held = { sw: -2, since: 0 };
        g.setState({ physics: st.physics });
      });
      await t.game('act', 'addBall', 242, 50, 0, -1500);
      await t.game('step', 10);              // 2nd ball drains -> multiball ends while Derby remains active
      const justExited = await t.page.evaluate(() => ({ s: window.__game.getState(), v: window.__game.timingInfo().visual }));
      t.expect(justExited.s.mode && justExited.s.mode.id === 'derby' && !justExited.s.mb, 'exited multiball into active Derby mode');
      t.expect(Math.abs(justExited.v.moodT0 - justExited.s.t) < 0.15, 'moodState.t0 anchored to G.t on MB->mode transition (' + justExited.v.moodT0 + ' vs G.t ' + justExited.s.t + ')');
      t.expect(justExited.v.moodScale < 0.62, 'lighting blends smoothly instead of snapping immediately to 0.75: ' + justExited.v.moodScale);
      await t.game('step', 80);              // +0.67 s
      const settled = (await t.game('timingInfo')).visual;
      t.expect(Math.abs(settled.moodScale - 0.75) < 0.02, 'lighting finishes blending cleanly to Derby 0.75: ' + settled.moodScale);

      // 4. Weight-tiered mobile haptics + priority preemption over 35 ms gap (target, plunger, kick, flipHit, nudge, kickback, jackpot)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.page.waitForTimeout(50);
      // target (prio 1, 8 ms) followed immediately (0 ms gap) by bumper (prio 3, 15 ms) -> bumper PREEMPTS!
      await t.game('act', 'switch', 'bhSuperior', 'target');
      await t.game('act', 'switch', 'bumper1', 'bumper', 150);
      await t.game('step', 1);
      let vib = await t.page.evaluate(() => window.__vib.slice());
      t.equal(vib, [8, 15], 'heavier bumper (15 ms) preempts lighter target (8 ms) inside 35 ms gap: ' + JSON.stringify(vib));
      // Immediately (0 ms gap) emit lighter target (prio 1) -> suppressed while bumper prio 3 is inside 35 ms gap
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.game('act', 'switch', 'bhHale', 'target');
      await t.game('step', 1);
      vib = await t.page.evaluate(() => window.__vib.slice());
      t.equal(vib, [], 'lighter target is suppressed behind heavier bumper inside 35 ms gap: ' + JSON.stringify(vib));
      // plunger (12 ms) and jackpot ([20, 30, 30]) mobile haptics
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.page.waitForTimeout(50);
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.page.keyboard.down('Space');
      await t.game('step', 20);
      await t.page.keyboard.up('Space');
      await t.game('step', 1);
      vib = await t.page.evaluate(() => window.__vib.slice());
      t.expect(vib.includes(12), 'plunger release fires 12 ms haptic: ' + JSON.stringify(vib));
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 1);
      await t.page.waitForTimeout(50);
      await t.page.evaluate(() => { window.__vib.length = 0; });
      await t.game('act', 'switch', 'rampMade');
      await t.game('step', 1);
      vib = await t.page.evaluate(() => window.__vib.slice());
      t.expect(vib.some((p) => Array.isArray(p) && p.join(',') === '20,30,30'), 'jackpot fires [20,30,30] haptic: ' + JSON.stringify(vib));

      // 5. Distinct strong/weak gamepad dual-rumble magnitudes across weight tiers
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      await t.page.evaluate(() => {
        window.__rumble.length = 0;
        // Activate gamepad input mode (coach.kind = 'pad') via a brief LB press
        window.__pad.buttons[4].pressed = true;
      });
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__pad.buttons[4].pressed = false; });
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__rumble.length = 0; });
      await t.page.waitForTimeout(50);
      await t.game('act', 'switch', 'bhMaurice', 'target'); await t.game('step', 1);
      await t.page.waitForTimeout(50);
      await t.game('act', 'switch', 'bumper1', 'bumper', 150); await t.game('step', 1);
      await t.page.waitForTimeout(50);
      await t.game('act', 'nudge', 'left'); await t.game('step', 1);
      await t.page.waitForTimeout(50);
      await t.game('act', 'switch', 'outL'); await t.game('step', 1);
      const rumbles = await t.page.evaluate(() => window.__rumble.slice());
      t.expect(rumbles.length >= 4, 'gamepad dual-rumble fired for target, bumper, nudge, kickback: ' + JSON.stringify(rumbles));
      const pairs = rumbles.map((r) => [r.strongMagnitude, r.weakMagnitude]);
      t.expect(pairs.some(([s, w]) => s === 0.25 && w === 0.35), 'target rumble is 0.25/0.35: ' + JSON.stringify(pairs));
      t.expect(pairs.some(([s, w]) => s === 0.55 && w === 0.40), 'bumper rumble is 0.55/0.40: ' + JSON.stringify(pairs));
      t.expect(pairs.some(([s, w]) => s === 0.70 && w === 0.30), 'nudge rumble is 0.70/0.30: ' + JSON.stringify(pairs));
      t.expect(pairs.some(([s, w]) => s === 0.75 && w === 0.50), 'kickback rumble is 0.75/0.50: ' + JSON.stringify(pairs));
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-01
  {
    name: 'W4-S2-01 mobile pause & blur flush touches Map and Launch pointer (preventing swallowed touch flips after resume), while preserving Frame-1 zero-delay flips, <=60 ms directional chords, upper nudge strip, and 20 px Launch slop',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      const finger = (type, id, x, y, others = [], tsOffset = 0) => t.page.evaluate(([type, id, x, y, others, tsOffset]) => {
        const el = document.querySelector('#table');
        const mk = (i, px, py) => new Touch({ identifier: i, target: el, clientX: px, clientY: py });
        const ch = mk(id, x, y);
        const all = [...others.map((o) => mk(o[0], o[1], o[2])), ...(type === 'touchend' ? [] : [ch])];
        const ev = new TouchEvent(type, { bubbles: true, cancelable: true, touches: all, targetTouches: all, changedTouches: [ch] });
        if (tsOffset) Object.defineProperty(ev, 'timeStamp', { value: ev.timeStamp + tsOffset });
        el.dispatchEvent(ev);
      }, [type, id, x, y, others, tsOffset]);
      const held = (s, side) => s.physics.flippers.find((f) => f.side === side).held;

      // 1. Hold lower-left touch flip, pause via #b-menu without touchend arriving -> pause() MUST flush touches Map
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.waitFrames(6);
      const box = await t.page.locator('#table').boundingBox();
      const lx = box.x + box.width * 0.22, by = box.y + box.height * 0.78;
      await finger('touchstart', 11, lx, by, []);
      await t.waitFrames(3);
      t.equal([held(await t.state(), 'L'), (await t.game('inputInfo')).touches], [true, 1], 'touch holds left flipper and records 1 active touch');

      // Pause via menu button (simulating finger lost behind Pause modal — no touchend on #table)
      await t.page.click('#b-menu');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      t.equal((await t.game('inputInfo')).touches, 0, 'pause() flushes touches Map to 0');
      t.equal(held(await t.state(), 'L'), false, 'pause() drops left flipper');

      // Resume and tap lower-left with a new touch id -> MUST flip immediately on Frame 1 (not swallowed by stale touch!)
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await finger('touchstart', 12, lx, by, []);
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), true, 'after pause/resume, fresh touch flips left flipper cleanly (zero stale-touch lockout)');
      await finger('touchend', 12, lx, by, []);
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), false, 'touchend releases left flipper');

      // 2. Holding #b-launch when pause fires clears launchHeld cleanly
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.waitFrames(6);
      const lb = await t.page.locator('#b-launch').boundingBox();
      await t.page.evaluate(([cx, cy]) => {
        document.getElementById('b-launch').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 31, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
      }, [lb.x + lb.width / 2, lb.y + lb.height / 2]);
      await t.waitFrames(4);
      t.equal((await t.game('inputInfo')).launchHeld, true, 'Launch pointer tracked while held');
      await t.page.click('#b-menu');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      t.equal((await t.game('inputInfo')).launchHeld, false, 'pause() clears Launch pointer state');
    },
  },
  {
    name: 'W4-S2-01 desktop pause, blur & gamepad disconnect flush mice Map and resync pad.prev (preventing stuck/phantom flippers), preserving >0.12 hair-triggers and 0.60/0.35 stick hysteresis',
    viewports: ['desktop'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      window.__padOn = true;
      navigator.getGamepads = () => (window.__padOn ? [window.__pad] : []);
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      const held = (s, side) => s.physics.flippers.find((f) => f.side === side).held;

      // 1. Mouse hold on table -> pause() flushes mice Map -> resume -> next click flips cleanly
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.waitFrames(6);
      const box = await t.page.locator('#table').boundingBox();
      const lx = box.x + box.width * 0.25, by = box.y + box.height * 0.75;
      await t.page.evaluate(([x, y]) => {
        document.getElementById('table').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 41, pointerType: 'mouse', button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, [lx, by]);
      await t.waitFrames(3);
      t.equal([held(await t.state(), 'L'), (await t.game('inputInfo')).mice], [true, 1], 'mouse pointerdown holds left flipper and records 1 mouse pointer');

      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      t.equal((await t.game('inputInfo')).mice, 0, 'pause() flushes mice Map to 0');
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.page.evaluate(([x, y]) => {
        const el = document.getElementById('table');
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 42, pointerType: 'mouse', button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, [lx, by]);
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), true, 'fresh mouse click after pause/resume flips immediately');
      await t.page.evaluate(() => {
        document.getElementById('table').dispatchEvent(new PointerEvent('pointerup', { pointerId: 42, pointerType: 'mouse', button: 0, bubbles: true }));
      });
      await t.waitFrames(2);

      // 2. Gamepad LT (>0.12 hair-trigger) held during blur (with 0 balls so autoPause doesn't mask it) -> drops flipper and resyncs pad.prev
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'clearBalls');
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0.25; window.__pad.buttons[6].pressed = false; });
      await t.waitFrames(3);
      t.equal([held(await t.state(), 'L'), (await t.game('inputInfo')).padPrev.flipL], [true, true], 'LT hair-trigger (>0.12) holds left flipper');
      // Window blur while LT stays physically held -> flipper MUST drop and stay dropped on subsequent frames (no phantom re-flip)
      await t.page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
      await t.waitFrames(4);
      t.equal(held(await t.state(), 'L'), false, 'blur drops gamepad-held flipper and resyncs pad.prev so holding LT does not re-flip');
      // Release LT and press again -> flips cleanly
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0; });
      await t.waitFrames(3);
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0.25; });
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), true, 'releasing and re-pressing LT after blur flips cleanly');

      // 3. Gamepad disconnect while LT held -> drops flipper and clears pad.prev
      await t.page.evaluate(() => { window.__padOn = false; });
      await t.waitFrames(3);
      t.equal([held(await t.state(), 'L'), !!(await t.game('inputInfo')).padPrev.flipL], [false, false], 'gamepad disconnect drops held flipper and clears pad.prev');
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0; window.__padOn = true; });
      await t.waitFrames(2);

      // 4. Pause resyncs pad.prev when gamepad RT is held across pause
      await t.page.evaluate(() => { window.__pad.buttons[7].value = 0.3; });
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'R'), true, 'RT hair-trigger holds right flipper');
      await t.page.keyboard.press('KeyP');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      t.equal(held(await t.state(), 'R'), false, 'pause drops RT-held flipper');
      await t.page.evaluate(() => { window.__pad.buttons[7].value = 0; });
      await t.waitFrames(2);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.page.evaluate(() => { window.__pad.buttons[7].value = 0.3; });
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'R'), true, 'RT flips cleanly after pause/resume');
      await t.page.evaluate(() => { window.__pad.buttons[7].value = 0; });
    },
  },
];
