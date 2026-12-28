// Pipeline wave 3, batch W3-B02 (12 December campaign):
// - W4-S2-03 (merged W4-S1-07): committed manual plunger stroke protection against 0-6 tick re-presses
// - W4-S2-02: plunger draw ownership & explicit pad disconnect/replace loss cancellation
// - W4-P-N02: gamepad mode-transition poll consumption & neutral-edge enforcement across Pause/blur/visibility/portal
// - W4-S4-04: same-switch stacked award receipts (Grand Soak Super + Raid Hurry/Complete), live timer & spent retirement
import fs from 'node:fs';
import path from 'node:path';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, LAYER, TICK, createWorld, addBall, step, setPlunger } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel, launchReady, api } from '../src/js/sim/rules.js';
import { createInput } from '../src/js/ui/input.js';
import * as dmdMod from '../src/js/ui/dmd.js';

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
  // ---------------------------------------------------------------------------------------------- W4-P-N02 (Node)
  {
    name: 'W4-P-N02 (pin4-held-pad-pause) Node: per-poll trace proves Start+A pauses without same-poll OK, blur/visibility/portal hold zero drift or auto-resume, and fresh flip executes with zero delay',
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
      const mkPad = () => ({
        id: 'pad-1', index: 0, connected: true,
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        axes: [0, 0, 0, 0],
      });
      const prevWin = globalThis.window, prevDoc = globalThis.document, prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const win = makeBus(), doc = makeBus(), target = makeBus();
      doc.hidden = false;
      const gp = mkPad();
      globalThis.window = win;
      globalThis.document = doc;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [gp] } });
      try {
        const G = freshGame(1, { difficulty: 'standard' });
        const ITEMS = ['b-resume', 'b-settings', 'b-help', 'b-quit'];
        let screen = null, paused = false, audioHold = false, focusIdx = 0, clock = 0, owner = null, scrolls = 0;
        const trace = [];
        const inp = createInput(target, {
          menuMode: () => !!screen,
          menuScroll() { scrolls++; },
          menu(cmd) {
            trace.at(-1).menuEvents.push(cmd);
            if (cmd === 'down') focusIdx = (focusIdx + 1) % ITEMS.length;
            else if (cmd === 'up') focusIdx = (focusIdx + ITEMS.length - 1) % ITEMS.length;
            else if (cmd === 'ok' && screen === 'pause' && ITEMS[focusIdx] === 'b-resume') {
              paused = false; audioHold = false; screen = null; inp.syncPad();
            }
          },
          action(a, down, ts, src) {
            trace.at(-1).actions.push({ a, down, src });
            if (a === 'pause' && down) {
              if (!paused) {
                paused = true; audioHold = true; owner = null;
                inp.releaseAll('pause', 'pause');
                plungerCancel(G);
                screen = 'pause'; focusIdx = 0;   // intentionally omit extra syncPad here to prove pollPad itself consumes the mode transition poll
              } else if (screen === 'pause') {
                paused = false; audioHold = false; screen = null; inp.syncPad();
              }
              return;
            }
            if (paused || screen) return;
            if (a === 'plunge') {
              if (down) { if (owner === null && plunger(G, true)) owner = src; }
              else if (src === 'blur' || src === 'pause' || (src === 'padLoss' && owner === 'pad')) { owner = null; plungerCancel(G); }
              else if (owner === src) { owner = null; plunger(G, false); }
            } else if (a === 'flipL') flipper(G, 'L', down);
          },
        });
        const poll = (ms) => {
          const rec = { ms, actions: [], menuEvents: [] };
          trace.push(rec);
          inp.pollPad(ms);
          if (!paused) { tick(G); clock += TICK; }
          rec.screen = screen; rec.paused = paused; rec.audioHold = audioHold;
          rec.focus = screen ? ITEMS[focusIdx] : 'table';
          rec.clock = +clock.toFixed(4);
          rec.ballY = G.w.balls[0] ? +G.w.balls[0].y.toFixed(2) : null;
          return rec;
        };

        // Neutral poll registers pad
        poll(0);
        // 1. Hold A for 40 ticks to draw plunger
        gp.buttons[0].pressed = true; gp.buttons[0].value = 1;
        for (let i = 1; i <= 40; i++) poll(i * 16);
        t.equal([G.w.plunger.holding, G.w.plunger.pull > 10, paused], [true, true, false], 'pad A drew plunger for 40 ticks');
        const clockAtPause = +clock.toFixed(4);

        // Press Start while keeping A held -> Pause MUST stay open on b-resume in THAT SAME POLL (zero menu ok!)
        gp.buttons[9].pressed = true; gp.buttons[9].value = 1;
        const pPause = poll(700);
        t.equal([pPause.paused, pPause.screen, pPause.focus, pPause.audioHold, pPause.menuEvents, G.w.plunger.holding, G.w.plunger.pull, G.ball.launched],
          [true, 'pause', 'b-resume', true, [], false, 0, false], 'Start while holding A opens Pause on b-resume with zero same-poll OK and cancels draw');
        // Keep BOTH A and Start held for 5 more polls -> zero menu events, zero drift, zero clock advance
        for (let i = 1; i <= 5; i++) {
          const r = poll(700 + i * 16);
          t.equal([r.paused, r.screen, r.focus, r.audioHold, r.clock, r.menuEvents], [true, 'pause', 'b-resume', true, clockAtPause, []], `held A+Start poll ${i}: no drift, launch, or resume`);
        }
        // Release A and Start -> still on Pause
        gp.buttons[0].pressed = false; gp.buttons[0].value = 0;
        gp.buttons[9].pressed = false; gp.buttons[9].value = 0;
        const pRel = poll(800);
        t.equal([pRel.paused, pRel.screen, pRel.focus, pRel.menuEvents], [true, 'pause', 'b-resume', []], 'releasing A+Start stays paused on b-resume');
        // Deliberate fresh A press -> single OK confirms Resume once
        gp.buttons[0].pressed = true; gp.buttons[0].value = 1;
        const pRes = poll(816);
        t.equal([pRes.paused, pRes.screen, pRes.audioHold, pRes.menuEvents, G.w.plunger.holding], [false, null, false, ['ok'], false], 'deliberate A confirms Resume once without starting plunger draw');
        // Fresh LB flip on the VERY NEXT poll (even before releasing A!) takes effect with zero extra polling delay
        gp.buttons[4].pressed = true; gp.buttons[4].value = 1;
        const pFlip = poll(832);
        t.equal([G.w.flippers.find((f) => f.side === 'L').held, pFlip.actions.some((a) => a.a === 'flipL' && a.down)], [true, true], 'fresh LB flip takes effect on the very next poll with zero delay');
        gp.buttons[0].pressed = false; gp.buttons[4].pressed = false;
        poll(848);

        // 2. Loose return with D-pad Down + stick Left + right-stick held, menu opened by blur + visibility return with A held
        G.ball.inLane = false; G.ball.launched = true;
        Object.assign(G.w.balls[0], { x: 250, y: 450, px: 250, py: 450, vx: 0, vy: -100 });
        gp.buttons[13].pressed = true; gp.axes[0] = -0.8; gp.axes[3] = 0.85;
        poll(900);
        // Simulate window blur opening Pause
        paused = true; audioHold = true; screen = 'pause'; focusIdx = 0;
        win.dispatch('blur', {});
        inp.syncPad();
        scrolls = 0;
        const clockBlur = +clock.toFixed(4);
        for (let i = 1; i <= 5; i++) {
          const r = poll(900 + i * 16);
          t.equal([r.paused, r.screen, r.focus, r.clock, r.menuEvents, scrolls], [true, 'pause', 'b-resume', clockBlur, [], 0], `blur Pause with held D-pad/sticks poll ${i}: zero drift or scroll`);
        }
        // Tab hidden then visible + focus with A held -> never auto-resumes
        doc.hidden = true; doc.dispatch('visibilitychange', {});
        gp.buttons[0].pressed = true;
        doc.hidden = false; doc.dispatch('visibilitychange', {});
        win.dispatch('focus', {});
        for (let i = 1; i <= 4; i++) {
          const r = poll(1000 + i * 16);
          t.equal([r.paused, r.screen, r.focus, r.audioHold, r.menuEvents], [true, 'pause', 'b-resume', true, []], `visibility/focus return with A held poll ${i}: stays paused on b-resume`);
        }
        inp.destroy();
      } finally {
        if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
        if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-P-N02 (Browser)
  {
    name: 'W4-P-N02 (pin4-held-pad-pause) live browser: Start while holding A stays paused on #b-resume, blur/visibility return never resumes or drifts, fresh confirm acts once & fresh flip has zero lag, and hosted portal close absorbs held pad',
    viewports: ['desktop'],
    initScript: () => {
      window.__pad = { id: 'pad-1', index: 0, connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });

      // 1. Draw with A for 40 ticks, press Start while holding A -> stays paused on #b-resume, zero launch/clock advance, audio held
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1; });
      await t.waitFrames(3);
      await t.game('step', 40);
      t.equal([(await t.state()).physics.plunger.holding, (await t.game('inputInfo')).plungeOwner], [true, 'pad'], 'pad A drawing before Start');
      await t.game('resume');
      await t.page.evaluate(() => { window.__pad.buttons[9].pressed = true; window.__pad.buttons[9].value = 1; });
      await t.waitFrames(6);
      const p0 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        active: document.activeElement && document.activeElement.id,
      }));
      t.equal([p0.s.screen, p0.s.paused, p0.active, p0.s.audio.paused, p0.s.physics.plunger.holding, p0.s.physics.plunger.pull, p0.s.ball.launched],
        ['pause', true, 'b-resume', true, false, 0, false], 'Start while holding A opens Pause on #b-resume without same-poll dismissal or launch');
      // Keep both A and Start held for 8 more frames -> clock frozen, no navigation drift
      await t.waitFrames(8);
      const p1 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        active: document.activeElement && document.activeElement.id,
      }));
      t.equal([p1.s.screen, p1.s.paused, p1.active, p1.ti.clock, p1.s.t], ['pause', true, 'b-resume', p0.ti.clock, p0.s.t], 'holding A+Start keeps Pause open on #b-resume with frozen clock');
      // Release A and Start -> still paused on #b-resume
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0; window.__pad.buttons[9].pressed = false; window.__pad.buttons[9].value = 0; });
      await t.waitFrames(4);
      t.equal(await t.page.evaluate(() => [window.__game.getState().screen, document.activeElement && document.activeElement.id]), ['pause', 'b-resume'], 'releasing A+Start keeps Pause open on #b-resume');
      // Deliberate fresh A confirm (held across resume!) -> resumes play once without starting plunger draw or firing when A lifts
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1; });
      await t.waitFrames(5);
      const res0 = await t.state();
      t.equal([res0.screen, res0.paused, res0.audio.paused, res0.physics.plunger.holding, res0.physics.plunger.pull], [null, false, false, false, 0], 'fresh A confirms #b-resume once without drawing plunger while still held');
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0; });
      await t.waitFrames(4);
      t.equal((await t.state()).ball.launched, false, 'releasing A after confirming Resume does not launch the ball');

      // 2. Loose return with D-pad Down & stick Left held + blur + visibility return with A pressed while hidden -> never auto-resumes or drifts; fresh flip zero lag
      await t.game('act', 'placeBall', 250, 480, 0, -80);
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__pad.buttons[13].pressed = true; window.__pad.axes[0] = -0.8; });
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
      await t.waitFrames(6);
      const b0 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        active: document.activeElement && document.activeElement.id,
      }));
      t.equal([b0.s.screen, b0.s.paused, b0.active, b0.s.audio.paused], ['pause', true, 'b-resume', true], 'blur with held D-pad/stick opens Pause on #b-resume without navigation drift');
      // Tab hidden, THEN press A while hidden, THEN return visibility & focus -> must NOT auto-resume play!
      const hidHold = await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        const duringHidden = window.__game.getState().audio.hold;
        window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        return duringHidden;
      });
      await t.waitFrames(6);
      const b1 = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        ti: window.__game.timingInfo(),
        active: document.activeElement && document.activeElement.id,
      }));
      t.equal([hidHold, b1.s.screen, b1.s.paused, b1.active, b1.s.audio.paused, b1.ti.clock, b1.s.t],
        [true, 'pause', true, 'b-resume', true, b0.ti.clock, b0.s.t], 'visibility/focus return with A pressed while hidden stays paused on #b-resume');
      // Release all -> deliberate A resumes -> fresh LB flip takes effect on the polled frame (zero extra lag)
      await t.page.evaluate(() => {
        window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0;
        window.__pad.buttons[13].pressed = false; window.__pad.axes[0] = 0;
      });
      await t.waitFrames(3);
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1; });
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0; });
      t.equal((await t.state()).screen, null, 'deliberate A resumes after visibility return');
      await t.game('act', 'clearBalls');
      const zeroLag = await t.page.evaluate(async () => {
        const raf = () => new Promise((r) => requestAnimationFrame(r));
        await raf();
        window.__pad.buttons[4].pressed = true;
        await raf();
        const fL = window.__game.getState().physics.flippers.find((f) => f.side === 'L');
        window.__pad.buttons[4].pressed = false;
        return !!(fL && fL.held && fL.theta > 0);
      });
      t.equal(zeroLag, true, 'fresh LB flip after resume executes on the exact polled frame with zero extra polling delay');

      // 3. Hosted comparison (hsg-scores-v1) close while holding A & D-pad Down restores opener without firing or drifting
      const p = t.page, url = p.url(), host = t.origin + '/play/pinball/';
      const msg = { channel: 'hsg-scores-v1', game: 'pinball' };
      await p.route(host, (r) => r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><script>window.inbox=[];addEventListener('message',e=>{if(e.source===document.querySelector('iframe').contentWindow&&e.origin===location.origin&&e.data?.channel==='hsg-scores-v1')inbox.push(e.data)})</script><iframe title="Pinball" src="${url}"></iframe>`,
      }));
      await p.goto(host);
      const fr = p.frames().find((q) => q.url() === url);
      await fr.waitForFunction(() => window.__game?.isIdle(), null, { timeout: 30000 });
      await p.evaluate((o) => document.querySelector('iframe').contentWindow.postMessage(o, location.origin), { ...msg, type: 'ready' });
      await fr.waitForSelector('#b-high-scores', { timeout: 5000 });
      await fr.locator('#b-high-scores').click();
      await p.waitForFunction(() => window.inbox.some((m) => m.type === 'open'), null, { timeout: 5000 });
      const opensBefore = await p.evaluate(() => window.inbox.filter((m) => m.type === 'open').length);
      // Hold A and D-pad Down before host posts 'closed'
      await fr.evaluate(() => {
        window.__pad.buttons[0].pressed = true; window.__pad.buttons[0].value = 1;
        window.__pad.buttons[13].pressed = true; window.__pad.buttons[13].value = 1;
      });
      await p.evaluate((o) => document.querySelector('iframe').contentWindow.postMessage(o, location.origin), { ...msg, type: 'closed' });
      await fr.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))))));
      const afterClose = await fr.evaluate(() => ({ active: document.activeElement && document.activeElement.id, inert: document.getElementById('screens').inert }));
      const opensAfter = await p.evaluate(() => window.inbox.filter((m) => m.type === 'open').length);
      t.equal([afterClose.active, afterClose.inert, opensAfter], ['b-high-scores', false, opensBefore], 'hosted close with A+D-pad held keeps focus on #b-high-scores without re-opening or drifting');
      await fr.evaluate(() => { window.__pad.buttons[0].pressed = false; window.__pad.buttons[0].value = 0; window.__pad.buttons[13].pressed = false; window.__pad.buttons[13].value = 0; });
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S4-04 (Node)
  {
    name: 'W4-S4-04 (pin4-stack-receipt) Node: Seed 1212 two-ball Grand Soak + Raid Fordyce (70k) then Vapors (330k = 400k total) batches both receipts statically in full & reduced DMD, deduplicates live text, retires spent targets, and preserves tilt preemption',
    node: true,
    run(t) {
      const { DMD, textWidth } = dmdMod;
      const batch = dmdMod.batchDmdCues || ((xs) => xs);
      const G = freshGame(1212, { difficulty: 'standard' });
      const b1 = G.w.balls[0];
      Object.assign(b1, { x: 290, y: 370, px: 290, py: 370, vx: 0, vy: 0, layer: LAYER.FIELD, held: null });
      G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = 0;
      G.f.springTemp = 95; G.f.boilUntil = 0; G.ball.combo = 0; G.ball.lastMajor = { t: -10, side: '' };
      api.startMode(G, 2);   // Raid! 1967
      G.mode.t0 = 0; G.mode.end = G.t + 40; G.mode.lit = [3]; G.mode.progress = 2;
      api.startGrandSoak(G);
      G.mb.mult = 1; G.mb.hit = [1, 1, 1, 0, 1, 1, 1, 1]; G.mb.superLit = false;
      G.timers.length = 0;
      while (G.w.balls.length > 1) G.w.balls.pop();
      addBall(G.w, 126, 330, 0, 0);
      G.cues.length = 0;

      // 1. Switch 1: Fordyce (40,000 Grand Soak Jackpot + 30,000 Raid lead = 70,000)
      const score0 = G.player.score;
      G.w.events.push({ t: 'hit', sw: T.sw.bhFordyce, speed: 900, dir: 1, ball: b1.id });
      tick(G);
      const fordyceDelta = G.player.score - score0;
      t.equal([fordyceDelta, G.mb.superLit, G.mode.phase], [70000, true, 2], 'Fordyce awards 40k + 30k = 70,000 and arms Super + Raid Hurry');
      const raw1 = G.cues.filter((c) => c.k === 'dmd');
      t.expect(raw1.some((c) => c.text === 'SUPER JACKPOT LIT') && raw1.some((c) => c.text === 'HURRY UP'), 'rules.js emits both untouched raw prio-3 cues with shared cause');
      t.equal(new Set(raw1.map((c) => c.cause)).size, 1, 'all Fordyce DMD cues share one switch cause');
      const grp1 = batch(raw1);
      const d = new DMD();
      for (const c of grp1) d.push(c);
      t.equal([grp1.length, d.cur.text, d.cur.sub, d.queue.length], [1, 'SUPER LIT + HURRY UP', 'SHOOT THE VAPORS', 0], 'Fordyce collapses to one concise receipt naming both Super and Hurry with empty queue');
      t.equal(d.scrollMs(d.cur), 0, 'Fordyce stacked receipt fits statically on 128x32 DMD with zero scrolling');
      t.expect(textWidth(d.cur.text) <= 126 && textWidth(d.cur.sub) <= 126, 'Fordyce stacked receipt pixel width fits inside 128 px DMD');
      t.expect(/super/i.test(d.cur.live || '') && /hurry/i.test(d.cur.live || ''), 'Fordyce receipt carries single combined accessible live text: ' + d.cur.live);
      d.frame(1000, () => {}, false);
      const fullDots1 = d.buf.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);
      d.frame(1000, () => {}, true);
      const redDots1 = d.buf.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);
      t.expect(fullDots1 > 200 && redDots1 === fullDots1, `Fordyce DMD renders identically in full (${fullDots1}) and reduced (${redDots1}) motion`);

      // 2. Switch 2: Vapors with hurry value 50,000 (5,000 saucer + 250,000 Super + 75,000 Raid = 330,000; total 400,000)
      G.mode.data.value = 50000;
      G.cues.length = 0;
      G.w.events.push({ t: 'hit', sw: T.sw.vapors, speed: 900, dir: 1, ball: b1.id });
      tick(G);
      const vaporsDelta = G.player.score - score0 - fordyceDelta;
      t.equal([vaporsDelta, G.player.score - score0], [330000, 400000], 'Vapors awards 5k + 250k + 75k = 330,000 (400,000 across both switches)');
      const raw2 = G.cues.filter((c) => c.k === 'dmd');
      t.expect(raw2.some((c) => c.text === 'SUPER JACKPOT' && c.sub === '250,000') && raw2.some((c) => c.text === 'RAID COMPLETE' && c.sub === '75,000'), 'rules.js emits both untouched raw win cues');
      const grp2 = batch(raw2);
      for (const c of grp2) d.push(c);
      t.equal([grp2.length, d.cur.text, d.cur.sub, d.queue.length], [1, 'SUPER JACKPOT 250,000', 'RAID COMPLETE 75,000', 0], 'Vapors keeps both win names and amounts in one protected receipt');
      t.equal(d.scrollMs(d.cur), 0, 'Vapors stacked receipt fits statically on 128x32 DMD with zero scrolling');
      t.expect(textWidth(d.cur.text) <= 126 && textWidth(d.cur.sub) <= 126, 'Vapors stacked receipt fits inside 1-px frame on 128 px DMD');
      t.expect(/Super Jackpot 250,000/i.test(d.cur.live || '') && /Raid Complete 75,000/i.test(d.cur.live || ''), 'Vapors receipt carries single combined accessible live text: ' + d.cur.live);
      d.frame(1500, () => {}, false);
      const fullDots2 = d.buf.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);
      d.frame(1500, () => {}, true);
      const redDots2 = d.buf.reduce((a, v) => a + (v > 0 ? 1 : 0), 0);
      t.expect(fullDots2 > 350 && redDots2 > 350, `Vapors stacked receipt renders crisp two-line dots in full (${fullDots2}) and reduced (${redDots2})`);

      // 3. Spent retirement via prune() and TILT hard preemption
      t.equal(typeof d.prune, 'function', 'DMD exposes prune() to retire spent instructions');
      const dRet = new DMD();
      for (const c of grp1) dRet.push(c);
      dRet.prune((c) => c.retire !== 'vaporsEntitle');
      t.equal([dRet.cur, dRet.queue.length], [null, 0], 'prune() immediately retires spent entitlement receipt');
      const dTilt = new DMD();
      for (const c of grp2) dTilt.push(c);
      dTilt.push({ text: 'TILT', sub: 'NO FLIPPERS, NO BONUS', ms: 3000, prio: 4 });
      t.equal([dTilt.cur.text, dTilt.queue.length], ['TILT', 0], 'TILT immediately preempts stacked receipt and flushes queue');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S4-04 (Browser)
  {
    name: 'W4-S4-04 (pin4-stack-receipt) live browser: Fordyce & Vapors stacked receipts render on DMD, #callout, and #modeline with single #live delivery across desktop, 320px compact mobile, muted+reduced motion, and tilt interruption',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      const shotDir = process.env.W3_B02_SHOT_DIR || '';
      const saveShot = async (tag) => {
        if (!shotDir) return;
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `${t.viewport}-${tag}.png`) });
      };
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });

      const setupFixture = async ({ reduced = false, muted = false } = {}) => {
        await t.game('applySettings', { tipsSeen: true, callouts: true, motion: reduced ? 'reduced' : 'full' });
        await t.page.evaluate((wantMute) => {
          const cur = window.__game.getState().audio.muted;
          if (!!cur !== wantMute) document.getElementById('b-mute').click();
        }, muted);
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 30);
        await t.game('act', 'mode', 2);          // Seed 1212 Raid lights [Fordyce, Ozark, Quapaw]
        await t.game('act', 'multiball', 'soak');
        await t.page.evaluate(() => {
          const g = window.__game;
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { springTemp: 95, boilUntil: 0 } });
          g.step(300);   // pass 2.2 s mode intro & Grand Soak auto-launch timers
          g.act('clearBalls');
          g.act('addBall', 290, 370, 0, 0);
          g.act('addBall', 126, 330, 0, 0);
          // Clear the 7 non-Fordyce bathhouses via real switches so ONLY Fordyce remains for both Grand Soak (7/8) and Raid (2/3)
          for (const h of ['Superior', 'Hale', 'Maurice', 'Quapaw', 'Ozark', 'Buckstaff', 'Lamar']) {
            g.act('switch', 'bh' + h, 'hit');
          }
          g.step(1);
          g.act('clearBalls');
          g.act('addBall', 290, 370, 0, 0);
          g.act('addBall', 126, 330, 0, 0);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 0, combo: 0, lastMajor: { t: -10, side: '' } }, features: { springTemp: 95, boilUntil: 0 } });
        });
        // Flush pre-test #live backlog cleanly via real pause/resume cycle with readyMs = 0
        await t.page.evaluate(() => { window.__game.readyMs = 0; });
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await t.game('pause');
        await t.page.evaluate(() => {
          const g = window.__game;
          g.act('dmdClear');
          g.act('clock', 50000);
          g.step(0);
          window.__liveLog = [];
          if (window.__liveObs) window.__liveObs.disconnect();
          const el = document.getElementById('live');
          window.__liveObs = new MutationObserver(() => {
            const txt = (el.textContent || '').trim();
            if (txt) window.__liveLog.push(txt);
          });
          window.__liveObs.observe(el, { childList: true, characterData: true, subtree: true });
        });
      };

      const runStackedPass = async (label, opts) => {
        await setupFixture(opts);
        const s0 = await t.state();
        const score0 = s0.player.score;
        // 1. Strike Fordyce -> 70,000 delta + SUPER LIT + HURRY UP receipt + live hurry timer + 1 #live delivery
        await t.game('act', 'switch', 'bhFordyce', 'hit');
        await t.game('act', 'clock', 50100);
        await t.game('step', 1);
        const afterF = await t.page.evaluate(() => ({
          s: window.__game.getState(),
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          coHidden: document.getElementById('callout').hidden,
          modeLine: document.getElementById('modeline').textContent,
          liveLog: window.__liveLog.slice(),
          live: window.__game.liveState(),
          dmdDots: window.__game.dmdRows().join('').replace(/0/g, '').length,
        }));
        if (label === 'full') await saveShot('w4-s4-04-fordyce');
        const fordyceDelta = afterF.s.player.score - score0;
        t.log(`${t.viewport}/${label} fordyce: ${JSON.stringify({ delta: fordyceDelta, dmd: afterF.s.dmd, co: [afterF.coT, afterF.coS], modeLine: afterF.modeLine, liveLog: afterF.liveLog, pending: afterF.live.pending })}`);
        t.equal(fordyceDelta, 70000, `${label}: Fordyce score delta is 70,000`);
        t.equal([afterF.s.dmd.text, afterF.s.dmd.sub, afterF.s.dmd.queue.length], ['SUPER LIT + HURRY UP', 'SHOOT THE VAPORS', 0], `${label}: DMD shows both Super and Hurry with zero stale queue`);
        if (t.viewport === 'desktop') t.equal([afterF.coHidden, afterF.coT, afterF.coS], [false, 'SUPER LIT + HURRY UP', 'SHOOT THE VAPORS'], `${label}: desktop #callout mirrors stacked entitlement`);
        t.expect(/Hurry up/i.test(afterF.modeLine) && /\d+s/.test(afterF.modeLine), `${label}: #modeline keeps live hurry countdown visible: ${afterF.modeLine}`);
        t.expect(afterF.dmdDots > 200, `${label}: DMD canvas rendered Fordyce receipt dots (${afterF.dmdDots})`);
        const fordyceDeliveries = afterF.liveLog.length + afterF.live.pending.length;
        t.equal(fordyceDeliveries, 1, `${label}: Fordyce produces strictly 1 accessible #live delivery (got ${fordyceDeliveries}: ${JSON.stringify({ log: afterF.liveLog, pending: afterF.live.pending })})`);

        // 2. Let Raid hurry decay naturally to its 50,000 floor (~9.4 s), then collect at Vapors -> 330,000 delta (400,000 total across both switches)
        await t.page.evaluate(() => {
          const g = window.__game;
          for (let k = 0; k < 12; k++) {
            g.act('clearBalls');
            g.act('addBall', 250, 500, 0, 0);
            g.act('addBall', 250, 440, 0, 0);
            g.step(96);
          }
          g.act('clearBalls');
          g.act('addBall', 290, 370, 0, 0);
          g.act('addBall', 126, 330, 0, 0);
          g.setState({ ball: { combo: 0, lastMajor: { t: -10, side: '' } }, features: { springTemp: 95, boilUntil: 0 } });
        });
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await t.game('pause');
        const scoreBeforeV = (await t.state()).player.score;
        await t.page.evaluate(() => {
          window.__liveLog.length = 0;
          window.__game.act('dmdClear');
          window.__game.act('clock', 60000);
          window.__game.step(0);
        });
        await t.game('act', 'switch', 'vapors', 'hit');
        await t.game('act', 'clock', 60100);
        await t.game('step', 1);
        const afterV = await t.page.evaluate(() => ({
          s: window.__game.getState(),
          coT: document.getElementById('co-t').textContent,
          coS: document.getElementById('co-s').textContent,
          coHidden: document.getElementById('callout').hidden,
          liveLog: window.__liveLog.slice(),
          live: window.__game.liveState(),
          dmdDots: window.__game.dmdRows().join('').replace(/0/g, '').length,
        }));
        if (label === 'full') await saveShot('w4-s4-04-vapors');
        const vaporsDelta = afterV.s.player.score - scoreBeforeV;
        t.log(`${t.viewport}/${label} vapors: ${JSON.stringify({ vaporsDelta, totalBoth: fordyceDelta + vaporsDelta, dmd: afterV.s.dmd, co: [afterV.coT, afterV.coS], liveLog: afterV.liveLog, pending: afterV.live.pending })}`);
        t.equal([vaporsDelta, fordyceDelta + vaporsDelta], [330000, 400000], `${label}: Vapors delta is 330,000 and combined Fordyce + Vapors delta is 400,000`);
        t.equal([afterV.s.dmd.text, afterV.s.dmd.sub, afterV.s.dmd.queue.length], ['SUPER JACKPOT 250,000', 'RAID COMPLETE 75,000', 0], `${label}: DMD shows both Super Jackpot 250,000 and Raid Complete 75,000`);
        if (t.viewport === 'desktop') t.equal([afterV.coHidden, afterV.coT, afterV.coS], [false, 'SUPER JACKPOT 250,000', 'RAID COMPLETE 75,000'], `${label}: desktop #callout mirrors both win names and amounts`);
        t.expect(afterV.dmdDots > 350, `${label}: DMD canvas rendered Vapors two-line receipt dots (${afterV.dmdDots})`);
        const allVLive = [...afterV.liveLog, ...afterV.live.pending.map((q) => q.text)];
        t.equal(allVLive.length, 1, `${label}: Vapors produces strictly 1 accessible #live delivery (got ${JSON.stringify(allVLive)})`);
        t.expect(/Super Jackpot 250,000/i.test(allVLive[0]) && /Raid Complete 75,000/i.test(allVLive[0]), `${label}: Vapors #live names both wins and amounts: ${allVLive[0]}`);
      };

      // Pass A: Full motion, audio on
      await runStackedPass('full', { reduced: false, muted: false });
      // Pass B: Muted + Reduced motion parity
      await runStackedPass('muted-reduced', { reduced: true, muted: true });

      // Pass C: Second run interrupted by TILT after Fordyce -> immediate preemption, zero stale request after tilt
      await setupFixture({ reduced: false, muted: false });
      await t.game('act', 'switch', 'bhFordyce', 'hit');
      await t.game('act', 'clock', 60100);
      await t.game('step', 1);
      t.equal((await t.state()).dmd.text, 'SUPER LIT + HURRY UP', 'Fordyce receipt active before tilt');
      await t.page.evaluate(() => { window.__liveLog.length = 0; });
      await t.game('setState', { player: { bob: 1.5, warnings: 2, tilted: false } });
      await t.game('act', 'nudge', 'up');
      await t.game('act', 'clock', 60200);
      await t.game('step', 1);
      const onTilt = await t.page.evaluate(() => ({ s: window.__game.getState(), live: window.__game.liveState(), liveLog: window.__liveLog.slice() }));
      t.equal([onTilt.s.dmd.text, onTilt.s.dmd.queue.length, onTilt.live.pending.length], ['TILT', 0, 0], 'TILT immediately preempts stacked entitlement and flushes DMD + #live');
      // Advance 260 ticks (> 2.1 s, past delayed 1.8 s THE RAID timer) -> zero stale hurry/super/raid callout ever appears
      await t.game('act', 'clock', 63500);
      await t.game('step', 260);
      const afterTilt = await t.page.evaluate(() => ({ s: window.__game.getState(), live: window.__game.liveState(), liveLog: window.__liveLog.slice() }));
      const stale = [afterTilt.s.dmd.text, ...(afterTilt.s.dmd.queue || []), ...afterTilt.liveLog, ...afterTilt.live.pending.map((q) => q.text)].filter(Boolean).filter((x) => /SUPER|HURRY|VAPORS|RAID/i.test(x));
      t.equal(stale, [], 'zero stale Super/Hurry/Vapors/Raid requests after tilt');

      // Clean up mute & clock & readyMs & viewport
      await t.page.evaluate(() => {
        window.__game.readyMs = null;
        if (window.__liveObs) { window.__liveObs.disconnect(); window.__liveObs = null; }
        if (window.__game.getState().audio.muted) document.getElementById('b-mute').click();
      });
      await t.game('act', 'clock', null);
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
];
