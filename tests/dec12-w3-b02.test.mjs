// Pipeline wave 3, batch W3-B02 (12 December campaign):
// - W4-S2-03 (merged W4-S1-07): committed manual plunger stroke protection against 0-6 tick re-presses
// - W4-S2-02: plunger draw ownership & explicit pad disconnect/replace loss cancellation
// - W4-P-N02: gamepad mode-transition poll consumption & neutral-edge enforcement across Pause/blur/visibility/portal
// - W4-S4-04: same-switch stacked award receipts (Grand Soak Super + Raid Hurry/Complete), live timer & spent retirement
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, LAYER, TICK, createWorld, addBall, step, setPlunger } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel, launchReady, api } from '../src/js/sim/rules.js';
import { createInput } from '../src/js/ui/input.js';

const T = compileTable(spec);
const advance = (G, n) => { for (let i = 0; i < n; i++) tick(G); };

function freshGame(seed = 1, opts = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, difficulty: 'standard', seed, ...opts });
  advance(G, 30);
  G.cues.length = 0;
  return G;
}

function runCommittedProbe({ seed = 1, difficulty = 'standard', drawTicks, repressAt = null, repressHold = 20, holdThroughExit = false, totalAfter = 140 }) {
  const G = freshGame(seed, { difficulty });
  const servedId = G.w.balls[0].id;
  const sounds = [];
  const collect = () => {
    for (const c of G.cues) if (c.k === 'sound') sounds.push({ name: c.name, t: +c.t.toFixed(4) });
    G.cues.length = 0;
  };
  plunger(G, true);
  if (drawTicks > 0) { advance(G, drawTicks); collect(); }
  plunger(G, false);
  collect();
  const readyImmediately = launchReady(G);
  let readyDuringRepress = null;
  let heldDuringRepress = null;
  for (let i = 0; i <= totalAfter; i++) {
    if (repressAt !== null && i === repressAt) {
      readyDuringRepress = launchReady(G);
      plunger(G, true);
      heldDuringRepress = G.w.plunger.holding;
      collect();
    }
    if (repressAt !== null && !holdThroughExit && i === repressAt + repressHold) {
      plunger(G, false);
      collect();
    }
    if (i < totalAfter) { tick(G); collect(); }
  }
  const b = G.w.balls.find((q) => q.id === servedId) || null;
  return {
    servedId,
    readyImmediately,
    readyDuringRepress,
    heldDuringRepress,
    launched: G.ball.launched,
    inLane: G.ball.inLane,
    plungerHolding: G.w.plunger.holding,
    plungerPull: G.w.plunger.pull,
    plungerVel: G.w.plunger.vel,
    ball: b ? { x: +b.x.toFixed(6), y: +b.y.toFixed(6), vx: +b.vx.toFixed(6), vy: +b.vy.toFixed(6), layer: b.layer } : null,
    plungerStarts: sounds.filter((s) => s.name === 'plunger').length,
    plungerHits: sounds.filter((s) => s.name === 'plungerHit').length,
    launches: sounds.filter((s) => s.name === 'launch').length,
    relaxes: sounds.filter((s) => s.name === 'plungerRelax').length,
    sounds,
    G,
  };
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-S2-03 / W4-S1-07 (Node)
  {
    name: 'W4-S2-03 (pin-feel-committed-stroke & w4-pose-repress) committed tap, 120/144/180-tick strokes reject 0-6 tick re-presses with identical trajectory, single launch/stop, lane rotation until exit, cancel re-pull, reseated re-arm, and immediate next serve',
    node: true,
    run(t) {
      // 1. pin-feel-committed-stroke: Seed 1 Standard — tap (1 tick), 144-tick pull, full 180-tick stroke; re-press at ticks 0..6 and hold through exit
      for (const [label, drawTicks] of [['tap', 1], ['144-tick', 144], ['full-180', 180]]) {
        const ctrl = runCommittedProbe({ seed: 1, difficulty: 'standard', drawTicks, repressAt: null, totalAfter: 160 });
        t.equal([ctrl.readyImmediately, ctrl.launched, ctrl.plungerStarts, ctrl.plungerHits, ctrl.launches], [false, true, 1, 1, 1], `${label} control commits cleanly`);
        for (let delay = 0; delay <= 6; delay++) {
          const got = runCommittedProbe({ seed: 1, difficulty: 'standard', drawTicks, repressAt: delay, holdThroughExit: true, totalAfter: 160 });
          t.equal([got.readyImmediately, got.readyDuringRepress, got.heldDuringRepress], [false, false, false], `${label} delay=${delay}: manual eligibility consumed at commit`);
          t.equal([got.plungerHolding, got.plungerPull, got.plungerVel], [false, 0, 0], `${label} delay=${delay}: no held plunger after departure`);
          t.equal([got.plungerStarts, got.plungerHits, got.launches, got.relaxes], [1, 1, 1, 0], `${label} delay=${delay}: exactly one plunger, stop, launch, zero relax`);
          t.equal(got.ball, ctrl.ball, `${label} delay=${delay}: trajectory bit-for-bit identical to control`);
        }
      }

      // 2. w4-pose-repress: Fresh Expert after 30 ticks, 120-tick draw, re-press at ticks 0..6, hold 20 ticks then release
      const expCtrl = runCommittedProbe({ seed: 1, difficulty: 'expert', drawTicks: 120, repressAt: null, totalAfter: 140 });
      t.equal([expCtrl.launched, expCtrl.plungerStarts, expCtrl.plungerHits, expCtrl.launches], [true, 1, 1, 1], 'Expert 120-tick control launches once');
      for (let delay = 0; delay <= 6; delay++) {
        const got = runCommittedProbe({ seed: 1, difficulty: 'expert', drawTicks: 120, repressAt: delay, repressHold: 20, holdThroughExit: false, totalAfter: 140 });
        t.equal([got.plungerStarts, got.plungerHits, got.launches, got.relaxes], [1, 1, 1, 0], `Expert delay=${delay}: single launch & stop, zero relax`);
        t.equal([got.plungerHolding, got.plungerPull], [false, 0], `Expert delay=${delay}: no empty charge or held rod`);
        t.equal(got.ball, expCtrl.ball, `Expert delay=${delay}: identical ball trajectory`);
        // Drain Ball 1 and confirm Ball 2 accepts immediately with no held plunger bleed
        const G = got.G;
        G.ball.saveUntil = 0;
        const b1 = G.w.balls[0];
        Object.assign(b1, { x: 242, y: 10, px: 242, py: 40, vx: 0, vy: -800, layer: LAYER.FIELD, held: null });
        advance(G, 360);
        t.equal([G.scene, G.player.ball, launchReady(G), G.w.plunger.holding, G.w.plunger.pull], ['game', 2, true, false, 0], `Expert delay=${delay}: Ball 2 serves cleanly and is immediately launchReady`);
        plunger(G, true);
        t.equal(G.w.plunger.holding, true, `Expert delay=${delay}: Ball 2 accepts manual press immediately`);
      }

      // 3. Direct physics setPlunger cannot overwrite active firing velocity
      const w = createWorld(T);
      addBall(w, 498.5, 104);
      for (let i = 0; i < 30; i++) step(w);
      setPlunger(w, true);
      for (let i = 0; i < 120; i++) step(w);
      setPlunger(w, false);
      const vel0 = w.plunger.vel;
      setPlunger(w, true);
      t.equal([w.plunger.holding, w.plunger.vel], [false, vel0], 'setPlunger(w, true) cannot steal an actively firing plunger');

      // 4. Lane rotation stays live until real shooterLane exit (even after commit!)
      const Grot = freshGame(1, { difficulty: 'expert' });
      const lane0 = Grot.ball.skillLane;
      plunger(Grot, true); advance(Grot, 120); plunger(Grot, false);
      advance(Grot, 5);
      t.equal([Grot.ball.inLane, launchReady(Grot)], [true, false], 'after commit ball is still inLane while launchReady is false');
      flipper(Grot, 'R', true);
      t.equal(Grot.ball.skillLane, (lane0 + 1) % 3, 'flipper still rotates skill lane until real shooterLane exit');
      flipper(Grot, 'R', false);

      // 5. Cancel + immediate re-pull still works cleanly (zero refusal after cancel)
      const Gcan = freshGame(1, { difficulty: 'expert' });
      plunger(Gcan, true); advance(Gcan, 120);
      const pulled = plungerCancel(Gcan);
      t.expect(pulled > 35, 'cancel returned pulled mm: ' + pulled);
      t.equal(launchReady(Gcan), true, 'cancel keeps launchReady immediately true');
      plunger(Gcan, true); advance(Gcan, 40); plunger(Gcan, false);
      advance(Gcan, 100);
      t.equal(Gcan.ball.launched, true, 'immediate re-pull after cancel launches cleanly');

      // 6. Genuine reseated return (ball fails to exit and settles back on the resting tip) re-arms cleanly (Ruling 26: <= 0.15 s refusal at rest)
      const Gret = freshGame(1, { difficulty: 'expert' });
      plunger(Gret, true); advance(Gret, 120); plunger(Gret, false);
      advance(Gret, 10);
      t.equal(launchReady(Gret), false, 'committed departing ball is not launchReady');
      // Simulate the same served ball falling back to rest on the tip without crossing shooterLane
      const rb = Gret.w.balls[0];
      Object.assign(rb, { x: 498.5, y: Gret.w.plunger.y + BALL_R, px: 498.5, py: Gret.w.plunger.y + BALL_R, vx: 0, vy: 0, still: 0, layer: LAYER.FIELD, held: null });
      let waitTicks = 0;
      while (!launchReady(Gret) && waitTicks < 60) { tick(Gret); waitTicks++; }
      const waitMs = +(waitTicks * TICK * 1000).toFixed(1);
      t.log(`W4-S2-03 Ruling 26 reseated-return re-arm wait: ${waitTicks} ticks (${waitMs} ms)`);
      t.expect(launchReady(Gret) && waitTicks <= 15, `genuinely reseated return re-arms promptly (${waitMs} ms <= 125 ms)`);
      plunger(Gret, true); advance(Gret, 60); plunger(Gret, false); advance(Gret, 120);
      t.equal(Gret.ball.launched, true, 're-armed reseated ball launches normally');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-03 (Browser: keyboard & Launch button)
  {
    name: 'W4-S2-03 live browser: keyboard Space and Launch button re-press at ticks 0-6 after release emit zero secondary charge tone, meter fill, or held state after departure; next serve accepts immediately',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });

      const runBrowserCase = async (useBtn, delay) => {
        await t.game('newGame', { seed: 1, balls: 3, difficulty: 'expert' });
        await t.game('pause');
        await t.game('step', 30);
        const lb = await t.page.locator('#b-launch').boundingBox();
        const cx = lb.x + lb.width / 2, cy = lb.y + lb.height / 2;
        const press = async (down, pid = 51) => {
          if (useBtn) {
            await t.page.evaluate(([d, id, x, y]) => {
              const el = document.getElementById('b-launch');
              el.dispatchEvent(new PointerEvent(d ? 'pointerdown' : 'pointerup', { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
            }, [down, pid, cx, cy]);
          } else {
            if (down) await t.page.keyboard.down('Space');
            else await t.page.keyboard.up('Space');
          }
        };
        const s0 = await t.state();
        const pCount0 = s0.audio.played.filter((x) => x === 'plunger').length;
        const hCount0 = s0.audio.played.filter((x) => x === 'plungerHit').length;
        await press(true, 51);
        await t.game('step', 120);
        await press(false, 51);
        if (delay > 0) await t.game('step', delay);
        // Immediate re-press during departure pocket
        await press(true, 52);
        await t.game('step', 20);
        const mid = await t.page.evaluate(() => ({
          s: window.__game.getState(),
          readyCls: document.getElementById('b-launch').classList.contains('ready'),
          meter: parseFloat(document.getElementById('power').style.getPropertyValue('--p') || '0'),
          gauge: parseFloat(document.getElementById('gauge').style.getPropertyValue('--p') || '0'),
        }));
        await press(false, 52);
        await t.game('step', 100);
        const end = await t.state();
        return {
          midHolding: mid.s.physics.plunger.holding,
          midChargeP: mid.s.audio.charge.p,
          midReadyCls: mid.readyCls,
          midMeter: mid.meter,
          midGauge: mid.gauge,
          endLaunched: end.ball.launched,
          endHolding: end.physics.plunger.holding,
          endPull: end.physics.plunger.pull,
          plungerDelta: end.audio.played.filter((x) => x === 'plunger').length - pCount0,
          hitDelta: end.audio.played.filter((x) => x === 'plungerHit').length - hCount0,
        };
      };

      const useBtn = t.viewport === 'mobile';
      for (const delay of [0, 1, 4, 6]) {
        const res = await runBrowserCase(useBtn, delay);
        t.log(`${t.viewport} (${useBtn ? 'Launch' : 'Space'}) delay=${delay}: ${JSON.stringify(res)}`);
        t.equal([res.midHolding, res.midReadyCls, res.midMeter, res.midGauge, res.midChargeP], [false, false, 0, 0, 0], `${t.viewport} delay=${delay}: zero secondary hold, .ready, meter, or charge tone`);
        t.equal([res.endLaunched, res.endHolding, res.endPull, res.plungerDelta, res.hitDelta], [true, false, 0, 1, 1], `${t.viewport} delay=${delay}: single launch and single stop with ball in play`);
      }

      // Verify next serve accepts immediately
      await t.game('act', 'placeBall', 242, 10, 0, -900);
      await t.game('step', 360);
      const b2 = await t.state();
      t.equal([b2.scene, b2.player.ball, b2.ball.inLane], ['game', 2, true], 'Ball 2 served cleanly');
      if (useBtn) {
        const lb = await t.page.locator('#b-launch').boundingBox();
        await t.page.evaluate(([x, y]) => {
          document.getElementById('b-launch').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 61, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
        }, [lb.x + lb.width / 2, lb.y + lb.height / 2]);
      } else {
        await t.page.keyboard.down('Space');
      }
      await t.game('step', 20);
      const b2Hold = await t.state();
      t.expect(b2Hold.physics.plunger.holding && b2Hold.physics.plunger.pull > 2, 'next serve accepts press immediately');
      if (useBtn) {
        await t.page.evaluate(() => {
          document.getElementById('b-launch').dispatchEvent(new PointerEvent('pointerup', { pointerId: 61, pointerType: 'touch', bubbles: true }));
        });
      } else {
        await t.page.keyboard.up('Space');
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-02 (Node)
  {
    name: 'W4-S2-02 (pin-feel-owner-loss) Node: createInput emits explicit padLoss on disconnect/replace, requires neutral edge on reconnect, preserves key aliases, and cancels rather than firing rules',
    node: true,
    run(t) {
      const makeBus = () => {
        const ls = new Map();
        return {
          addEventListener(type, fn) { (ls.get(type) || ls.set(type, []).get(type)).push(fn); },
          removeEventListener(type, fn) { const a = ls.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
          dispatch(type, ev) { for (const fn of [...(ls.get(type) || [])]) fn(ev); },
          getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 700 }),
          setPointerCapture() {},
        };
      };
      const mkPad = (id, index = 0, aDown = false) => ({
        id, index, connected: true,
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0 ? aDown : false, value: i === 0 && aDown ? 1 : 0 })),
        axes: [0, 0, 0, 0],
      });
      const prevWin = globalThis.window, prevDoc = globalThis.document, prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const win = makeBus(), doc = makeBus(), target = makeBus();
      doc.hidden = false;
      let pads = [mkPad('pad-1', 0, false)];
      globalThis.window = win;
      globalThis.document = doc;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => pads } });
      try {
        const G = freshGame(1, { difficulty: 'standard' });
        const events = [];
        let owner = null;
        const inp = createInput(target, {
          menuMode: () => false,
          action(a, down, ts, src) {
            events.push({ a, down, src });
            if (a !== 'plunge') return;
            if (down) {
              if (owner !== null && !G.w.plunger.holding) owner = null;
              if (owner !== null && owner !== src) return;
              if (plunger(G, true)) owner = src;
            } else if (src === 'blur' || src === 'pause') {
              owner = null; plungerCancel(G);
            } else if (src === 'padLoss') {
              if (owner === 'pad') { owner = null; plungerCancel(G); }
            } else if (owner === src) {
              owner = null; plunger(G, false);
            }
          },
        });
        // Neutral poll registers pad-1
        inp.pollPad(10);
        // 1. Hold pad A -> draw 40 ticks -> unplug pad
        pads[0].buttons[0].pressed = true; pads[0].buttons[0].value = 1;
        inp.pollPad(26);
        advance(G, 40);
        t.equal([owner, G.w.plunger.holding, G.w.plunger.pull > 10], ['pad', true, true], 'pad A owns and draws plunger');
        G.cues.length = 0; events.length = 0;
        pads = [];
        inp.pollPad(42);
        advance(G, 30);
        const unplugSounds = G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
        t.equal(events, [{ a: 'plunge', down: false, src: 'padLoss' }], 'unplug emits explicit padLoss instead of pad release');
        t.equal([owner, G.w.plunger.holding, G.w.plunger.pull, G.w.plunger.vel, G.ball.launched, G.ball.inLane], [null, false, 0, 0, false, true], 'unplug cancels safely without launching');
        t.equal(unplugSounds, ['plungerRelax'], 'unplug plays only plungerRelax (zero plunger/plungerHit/launch)');
        t.expect(Math.abs(G.w.balls[0].y - (G.w.plunger.y + BALL_R)) < 0.05, 'served ball reseats on resting tip after unplug');

        // 2. Reconnect with A already held -> zero press until neutralized -> fresh press/release works
        events.length = 0;
        pads = [mkPad('pad-1', 0, true)];
        inp.pollPad(58);
        inp.pollPad(74);
        t.equal([events.length, owner, G.w.plunger.holding], [0, null, false], 'reconnecting with A down emits zero press');
        pads[0].buttons[0].pressed = false; pads[0].buttons[0].value = 0;
        inp.pollPad(90);
        t.equal(events.length, 0, 'neutralizing carried A emits zero spurious release');
        pads[0].buttons[0].pressed = true; pads[0].buttons[0].value = 1;
        inp.pollPad(106);
        advance(G, 30);
        t.equal([owner, G.w.plunger.holding], ['pad', true], 'fresh A press after neutralize owns draw');

        // 3. Direct pad replacement (pad-1 holding A -> pad-2 already holding A in same poll) cancels pad-1 & does NOT start pad-2
        events.length = 0; G.cues.length = 0;
        pads = [mkPad('pad-2', 1, true)];
        inp.pollPad(122);
        inp.pollPad(138);
        t.equal(events, [{ a: 'plunge', down: false, src: 'padLoss' }], 'pad replacement emits explicit padLoss and zero new press for held pad-2');
        t.equal([owner, G.w.plunger.holding, G.w.plunger.pull, G.ball.launched], [null, false, 0, false], 'pad replacement cancels safely without firing');
        // Neutralize pad-2, press, then fire gamepaddisconnected event before next pollPad
        pads[0].buttons[0].pressed = false; pads[0].buttons[0].value = 0; inp.pollPad(154);
        pads[0].buttons[0].pressed = true; pads[0].buttons[0].value = 1; inp.pollPad(170);
        advance(G, 25);
        events.length = 0; G.cues.length = 0;
        const oldPad = pads[0]; pads = [];
        win.dispatch('gamepaddisconnected', { gamepad: oldPad, timeStamp: 186 });
        inp.pollPad(202);
        t.equal(events, [{ a: 'plunge', down: false, src: 'padLoss' }], 'gamepaddisconnected emits one padLoss with no duplicate on next poll');

        // 4. Held-key aliases (Space + Enter) stay owned until last key lifts
        events.length = 0; G.cues.length = 0;
        const mkKey = (code) => ({ code, repeat: false, timeStamp: 300, preventDefault() {}, getModifierState: () => false });
        win.dispatch('keydown', mkKey('Space'));
        advance(G, 30);
        win.dispatch('keydown', mkKey('Enter'));
        win.dispatch('keyup', mkKey('Space'));
        t.equal([owner, G.w.plunger.holding, G.ball.launched], ['key', true, false], 'lifting Space while Enter alias is held keeps draw alive');
        win.dispatch('keyup', mkKey('Enter'));
        advance(G, 120);
        t.equal([owner, G.ball.launched], [null, true], 'lifting final alias commits intentional shot');
        inp.destroy();
      } finally {
        if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
        if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-02 (Browser)
  {
    name: 'W4-S2-02 (pin-feel-owner-loss) live browser: pad unplug/replace & Launch capture loss cancel safely and silence charge; foreign sources cannot steal/fire/cancel; reconnect requires neutral edge; aliases & tap launch work',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      const mk = (id, index = 0, aDown = false) => ({
        id, index, connected: true,
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0 ? aDown : false, value: i === 0 && aDown ? 1 : 0 })),
        axes: [0, 0, 0, 0],
      });
      window.__mkPad = mk;
      window.__pads = [mk('pad-1', 0, false)];
      navigator.getGamepads = () => window.__pads;
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });

      const resetPad = async () => {
        await t.page.evaluate(() => { window.__pads = [window.__mkPad('pad-1', 0, false)]; });
        await t.waitFrames(3);
      };
      const counts = (s) => ({
        plunger: s.audio.played.filter((x) => x === 'plunger').length,
        hit: s.audio.played.filter((x) => x === 'plungerHit').length,
        launch: s.audio.played.filter((x) => x === 'launch').length,
        relax: s.audio.played.filter((x) => x === 'plungerRelax').length,
      });

      // 1. Pad A draws -> foreign Space & Launch pointer cannot steal/fire/cancel -> unplug cancels safely & silences charge
      await resetPad();
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      const c0 = counts(await t.state());
      await t.page.evaluate(() => { window.__pads[0].buttons[0].pressed = true; window.__pads[0].buttons[0].value = 1; });
      await t.waitFrames(3);
      await t.game('step', 50);
      const draw1 = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([draw1.inp.plungeOwner, draw1.s.physics.plunger.holding], ['pad', true], 'pad A owns active draw');
      t.expect(draw1.s.physics.plunger.pull > 12, 'pad A pulled plunger: ' + draw1.s.physics.plunger.pull.toFixed(1));
      // Foreign Space press/release and Launch pointer press/release must NOT steal, fire, or cancel
      await t.page.keyboard.down('Space');
      await t.page.keyboard.up('Space');
      const lb = await t.page.locator('#b-launch').boundingBox();
      await t.page.evaluate(([x, y]) => {
        const b = document.getElementById('b-launch');
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 81, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
        b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 81, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, [lb.x + lb.width / 2, lb.y + lb.height / 2]);
      await t.game('step', 10);
      const stillPad = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([stillPad.inp.plungeOwner, stillPad.s.physics.plunger.holding, stillPad.s.ball.launched], ['pad', true, false], 'foreign Space and Launch pointer cannot steal, fire, or cancel pad draw');
      // Unplug pad -> cancels cleanly, reseats ball, silences charge, zero launch
      await t.page.evaluate(() => { window.__pads = []; });
      await t.waitFrames(3);
      await t.game('step', 20);
      const afterUnplug = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      const cUnplug = counts(afterUnplug.s);
      t.equal([afterUnplug.inp.plungeOwner, afterUnplug.s.physics.plunger.holding, afterUnplug.s.physics.plunger.pull, afterUnplug.s.physics.plunger.vel, afterUnplug.s.audio.charge.p, afterUnplug.s.ball.launched, afterUnplug.s.ball.inLane],
        [null, false, 0, 0, 0, false, true], 'pad unplug cancels draw, silences charge, and does not launch');
      t.expect(Math.abs(afterUnplug.s.physics.balls[0].y - 103.5) < 0.05, 'served ball reseats cleanly after unplug: y=' + afterUnplug.s.physics.balls[0].y);
      t.equal([cUnplug.plunger - c0.plunger, cUnplug.hit - c0.hit, cUnplug.launch - c0.launch, cUnplug.relax - c0.relax], [0, 0, 0, 1], 'unplug emits only plungerRelax (zero launch cues)');

      // 2. Reconnect with A down -> no new press -> neutralize -> fresh press/release fires cleanly
      await t.page.evaluate(() => { window.__pads = [window.__mkPad('pad-1', 0, true)]; });
      await t.waitFrames(4);
      await t.game('step', 10);
      const afterReconn = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([afterReconn.inp.plungeOwner, afterReconn.s.physics.plunger.holding, afterReconn.s.physics.plunger.pull, afterReconn.s.audio.charge.p], [null, false, 0, 0], 'reconnect with A down adds no press');
      await t.page.evaluate(() => { window.__pads[0].buttons[0].pressed = false; window.__pads[0].buttons[0].value = 0; });
      await t.waitFrames(3);
      await t.page.evaluate(() => { window.__pads[0].buttons[0].pressed = true; window.__pads[0].buttons[0].value = 1; });
      await t.waitFrames(3);
      await t.game('step', 45);
      t.equal([(await t.game('inputInfo')).plungeOwner, (await t.state()).physics.plunger.holding], ['pad', true], 'fresh press after neutralize draws cleanly');
      await t.page.evaluate(() => { window.__pads[0].buttons[0].pressed = false; window.__pads[0].buttons[0].value = 0; });
      await t.waitFrames(3);
      await t.game('step', 120);
      const afterFire = await t.state();
      const cFire = counts(afterFire);
      t.equal([afterFire.ball.launched, cFire.plunger - c0.plunger, cFire.hit - c0.hit, cFire.launch - c0.launch], [true, 1, 1, 1], 'deliberate owner release after neutralize launches once');

      // 3. Pad replacement mid-draw cancels safely without starting replaced pad's held A
      await resetPad();
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      const cRep0 = counts(await t.state());
      await t.page.evaluate(() => { window.__pads[0].buttons[0].pressed = true; window.__pads[0].buttons[0].value = 1; });
      await t.waitFrames(3);
      await t.game('step', 45);
      await t.page.evaluate(() => { window.__pads = [window.__mkPad('pad-2', 1, true)]; });
      await t.waitFrames(4);
      await t.game('step', 15);
      const afterRep = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      const cRep1 = counts(afterRep.s);
      t.equal([afterRep.inp.plungeOwner, afterRep.s.physics.plunger.holding, afterRep.s.physics.plunger.pull, afterRep.s.ball.launched, cRep1.plunger - cRep0.plunger, cRep1.relax - cRep0.relax],
        [null, false, 0, false, 0, 1], 'replacing pad cancels draw with plungerRelax and rejects held A on replacement');

      // 4. Captured Launch pointer: second pointer, Space, and unused pad unplug cannot steal/fire/cancel; lostpointercapture cancels
      await resetPad();
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      const cPtr0 = counts(await t.state());
      const lb2 = await t.page.locator('#b-launch').boundingBox();
      const lx = lb2.x + lb2.width / 2, ly = lb2.y + lb2.height / 2;
      await t.page.evaluate(([x, y]) => {
        document.getElementById('b-launch').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 71, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, [lx, ly]);
      await t.game('step', 50);
      // Second pointer press/up/lostpointercapture + Space press/up + secondary pad unplug must NOT disturb pointer 71
      await t.page.evaluate(([x, y]) => {
        const b = document.getElementById('b-launch');
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 72, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
        b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 72, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
        b.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 72, pointerType: 'touch', bubbles: true }));
        window.__pads[0].buttons[0].pressed = true; window.__pads[0].buttons[0].value = 1;
      }, [lx, ly]);
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__pads = []; });
      await t.waitFrames(2);
      await t.page.keyboard.down('Space');
      await t.page.keyboard.up('Space');
      await t.game('step', 10);
      const stillPtr = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([stillPtr.inp.plungeOwner, stillPtr.inp.launchHeld, stillPtr.s.physics.plunger.holding, stillPtr.s.ball.launched],
        ['ptr:71', true, true, false], 'second Launch pointer, Space, and unused pad unplug cannot steal, fire, or cancel captured Launch pointer');
      // Capture loss on owner pointer 71 cancels cleanly
      await t.page.evaluate(() => {
        document.getElementById('b-launch').dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 71, pointerType: 'touch', bubbles: true }));
      });
      await t.game('step', 15);
      const afterLoss = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      const cPtr1 = counts(afterLoss.s);
      t.equal([afterLoss.inp.plungeOwner, afterLoss.inp.launchHeld, afterLoss.s.physics.plunger.holding, afterLoss.s.physics.plunger.pull, afterLoss.s.audio.charge.p, afterLoss.s.ball.launched, cPtr1.plunger - cPtr0.plunger, cPtr1.relax - cPtr0.relax],
        [null, false, false, 0, 0, false, 0, 1], 'owner lostpointercapture cancels draw, silences charge, and reseats ball');

      // 5. Space draw with held-key alias (Enter) + tap launch
      await resetPad();
      await t.page.keyboard.down('Space');
      await t.game('step', 45);
      await t.page.keyboard.down('Enter');
      await t.page.keyboard.up('Space');
      await t.game('step', 10);
      const aliasHeld = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([aliasHeld.inp.plungeOwner, aliasHeld.s.physics.plunger.holding, aliasHeld.s.ball.launched], ['key', true, false], 'Space -> Enter alias keeps draw alive until last key lifts');
      await t.page.keyboard.up('Enter');
      await t.game('step', 120);
      t.equal((await t.state()).ball.launched, true, 'releasing final plunge alias launches ball');
      // Quick tap launch still works
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.keyboard.down('Space');
      await t.game('step', 1);
      await t.page.keyboard.up('Space');
      await t.game('step', 140);
      t.equal((await t.state()).ball.launched, true, 'tap launch still works cleanly');
    },
  },
];
