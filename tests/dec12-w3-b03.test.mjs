// Dec 12 Wave 3, Batch W3-B03: WF-4 state_machine_feel
//   - W4-P-N03 (pin4-rebind-held-release): cross-tab binding changes during active holds reconcile cleanly without stuck keys, wrong-side actions, exceptions, unattended shots, or aborted pause cleanup
//   - W4-S2-04 (pin-feel-mixed-hold): aggregate flipper side owners across keyboard/touch/mouse/gamepad, convert only contributing chord touches, and flush cleanly on pause/loss/tilt/menu handoff
//   - W4-S1-06 (w4-pose-ready-phase & pin4-ready-warning-age): freeze play time, interpolation pose, effect age/expiry, and DMD current/pending lifetimes across Pause + READY while letting READY countdown and first play input work independently
import fs from 'node:fs';
import path from 'node:path';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, TICK } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel } from '../src/js/sim/rules.js';
import { createInput, applyKeys, KEYS } from '../src/js/ui/input.js';
import { DMD } from '../src/js/ui/dmd.js';

const T = compileTable(spec);
const LOCK_HOLE = T.holes.find((q) => q.name === 'lock');
const READY_DOTS = (() => { const d = new DMD(); d.center('READY', 9, 2); return Array.from({ length: 32 }, (_, y) => Array.from(d.buf.slice(y * 128, y * 128 + 128)).join('')); })();

function freshGame(seed = 1, opts = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, difficulty: 'standard', seed, ...opts });
  for (let i = 0; i < 30; i++) tick(G);
  G.cues.length = 0;
  return G;
}

function advance(G, ticks) {
  for (let i = 0; i < ticks; i++) tick(G);
}

function makeBus() {
  const ls = new Map();
  return {
    addEventListener(type, fn) { (ls.get(type) || ls.set(type, []).get(type)).push(fn); },
    removeEventListener(type, fn) { const a = ls.get(type); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    dispatch(type, ev) { for (const fn of [...(ls.get(type) || [])]) fn(ev); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 700 }),
    setPointerCapture() {},
  };
}

const mkKey = (code, ts = 100, repeat = false) => ({
  code,
  repeat,
  timeStamp: ts,
  preventDefault() {},
  getModifierState: () => false,
});

const mkPad = (id = 'pad-1', index = 0) => ({
  id,
  index,
  connected: true,
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  axes: [0, 0, 0, 0],
});

const held = (s, side) => s.physics.flippers.find((f) => f.side === side).held;

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-P-N03 (Node)
  {
    name: 'W4-P-N03 (pin4-rebind-held-release) Node: held key keeps original action across keymap change, repeat cannot trigger swapped side, charge rebind/reset cancels safely without unattended shot, pause cleanup never throws, and independent owners stay intact',
    node: true,
    run(t) {
      const prevWin = globalThis.window, prevDoc = globalThis.document, prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const win = makeBus(), doc = makeBus(), target = makeBus();
      doc.hidden = false;
      const gp = mkPad();
      globalThis.window = win;
      globalThis.document = doc;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [gp] } });
      try {
        applyKeys(null);
        const G = freshGame(1);
        const events = [];
        let owner = null;
        const inp = createInput(target, {
          menuMode: () => false,
          action(a, down, ts, src) {
            events.push({ a, down, src });
            if (a === 'flipL' || a === 'flipR') flipper(G, a === 'flipL' ? 'L' : 'R', down);
            else if (a === 'plunge') {
              if (down) {
                if (owner !== null && !G.w.plunger.holding) owner = null;
                if (owner !== null && owner !== src) return;
                if (plunger(G, true)) owner = src;
              } else if (src === 'blur' || src === 'pause' || (src === 'rebind' && owner === 'key') || (src === 'padLoss' && owner === 'pad')) {
                owner = null;
                plungerCancel(G);
              } else if (owner === src) {
                owner = null;
                plunger(G, false);
              }
            }
          },
        });
        t.equal(typeof inp.reconcileKeys, 'function', 'createInput exposes reconcileKeys() for binding reconciliation');

        // 1. Hold Z (flipL) -> rebind flipL->Q & flipR->Z -> OS repeat on Z -> release Z -> pause cleanup
        win.dispatch('keydown', mkKey('KeyZ', 100));
        advance(G, 8);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, inp.state().keys], [true, false, 1], 'KeyZ holds left flipper');
        applyKeys({ flipL: 'KeyQ', flipR: 'KeyZ' });
        inp.reconcileKeys('rebind');
        events.length = 0;
        // OS repeat on held KeyZ must NOT fire the newly mapped flipR
        win.dispatch('keydown', mkKey('KeyZ', 140, true));
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, events.length], [true, false, 0], 'repeat on held KeyZ never triggers newly bound flipR');
        // Release KeyZ releases flipL (not flipR) with 0 stuck keys
        win.dispatch('keyup', mkKey('KeyZ', 180));
        advance(G, 8);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, inp.state().keys, events], [false, false, 0, [{ a: 'flipL', down: false, src: 'key' }]], 'releasing original KeyZ drops flipL cleanly with 0 stuck keys');
        // Pause cleanup throws nothing
        inp.releaseAll('pause', 'pause');
        // Fresh KeyQ flips left once, fresh KeyZ now flips right once
        events.length = 0;
        win.dispatch('keydown', mkKey('KeyQ', 220));
        win.dispatch('keyup', mkKey('KeyQ', 240));
        win.dispatch('keydown', mkKey('KeyZ', 260));
        win.dispatch('keyup', mkKey('KeyZ', 280));
        t.equal(events.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'flipL:u', 'flipR:d', 'flipR:u'], 'new bindings work cleanly once after release');

        // 2. Hold Q (flipL) -> restore defaults -> pause BEFORE release -> release Q
        applyKeys({ flipL: 'KeyQ' });
        inp.reconcileKeys('rebind');
        win.dispatch('keydown', mkKey('KeyQ', 300));
        advance(G, 8);
        t.equal([G.w.flippers[0].held, inp.state().keys], [true, 1], 'KeyQ holds left flipper');
        applyKeys(null);
        inp.reconcileKeys('rebind');
        events.length = 0;
        inp.releaseAll('pause', 'pause');
        advance(G, 8);
        t.equal([G.w.flippers[0].held, inp.state().keys, events.filter((e) => e.a === 'flipL' && !e.down).length], [false, 0, 1], 'pause before release drops held bat cleanly without throwing');
        events.length = 0;
        win.dispatch('keyup', mkKey('KeyQ', 340));
        t.equal(events.length, 0, 'releasing old key after pause emits no stale edge');

        // 3. Hold Space (manual charge, 100 ticks deep) -> rebind plunge->KeyV -> cancels safely; releasing Space never fires
        applyKeys(null);
        win.dispatch('keydown', mkKey('Space', 400));
        advance(G, 100);
        t.equal([owner, G.w.plunger.holding, G.w.plunger.pull > 27], ['key', true, true], 'Space draws past 27 mm deep-cancel threshold');
        events.length = 0;
        G.cues.length = 0;
        applyKeys({ plunge: 'KeyV' });
        inp.reconcileKeys('rebind');
        advance(G, 40);
        t.equal([owner, G.w.plunger.holding, G.w.plunger.pull, G.ball.launched, G.ball.inLane, inp.state().keys],
          [null, false, 0, false, true, 0], 'rebinding charge key during deep pull cancels safely without firing or losing ball');
        t.expect(Math.abs(G.w.balls[0].y - (G.w.plunger.y + BALL_R)) < 0.05, 'ball reseats at resting tip after charge rebind');
        // OS repeat + release of Space must be inert (zero unattended shot)
        events.length = 0;
        win.dispatch('keydown', mkKey('Space', 450, true));
        win.dispatch('keyup', mkKey('Space', 480));
        advance(G, 60);
        t.equal([events.length, G.ball.launched, G.ball.inLane, inp.state().keys], [0, false, true, 0], 'releasing original Space after charge rebind emits zero shot');
        // Fresh KeyV charges and then restoring defaults cancels cleanly too
        win.dispatch('keydown', mkKey('KeyV', 520));
        advance(G, 100);
        t.equal([owner, G.w.plunger.holding], ['key', true], 'new plunge binding KeyV draws cleanly');
        applyKeys(null);
        inp.reconcileKeys('rebind');
        advance(G, 40);
        win.dispatch('keyup', mkKey('KeyV', 600));
        advance(G, 40);
        t.equal([owner, G.w.plunger.holding, G.ball.launched, G.ball.inLane], [null, false, false, true], 'restoring defaults during KeyV draw cancels safely without launching');

        // 4. Unrelated binding change (flipL->KeyQ) does NOT cancel Space charge, and pad plunge stays independent of keyboard rebind
        win.dispatch('keydown', mkKey('Space', 700));
        advance(G, 40);
        applyKeys({ flipL: 'KeyQ' });
        inp.reconcileKeys('rebind');
        t.equal([owner, G.w.plunger.holding], ['key', true], 'unrelated flipL rebind preserves active Space charge');
        win.dispatch('keyup', mkKey('Space', 760));
        advance(G, 120);
        t.equal(G.ball.launched, true, 'deliberate Space release still fires normally after unrelated rebind');

        // Independent pad owner survives keyboard plunge rebind
        const G2 = freshGame(2);
        let owner2 = null;
        const inp2 = createInput(target, {
          menuMode: () => false,
          action(a, down, ts, src) {
            if (a !== 'plunge') return;
            if (down) { if (owner2 === null && plunger(G2, true)) owner2 = src; }
            else if (src === 'blur' || src === 'pause' || (src === 'rebind' && owner2 === 'key') || (src === 'padLoss' && owner2 === 'pad')) { owner2 = null; plungerCancel(G2); }
            else if (owner2 === src) { owner2 = null; plunger(G2, false); }
          },
        });
        inp2.pollPad(10);
        gp.buttons[0].pressed = true; gp.buttons[0].value = 1;
        inp2.pollPad(26);
        advance(G2, 40);
        applyKeys({ plunge: 'KeyV' });
        inp2.reconcileKeys('rebind');
        t.equal([owner2, G2.w.plunger.holding], ['pad', true], 'keyboard plunge rebind leaves independent pad draw untouched');
        inp2.destroy();
        inp.destroy();
      } finally {
        applyKeys(null);
        if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
        if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-P-N03 (Browser two-page)
  {
    name: 'W4-P-N03 (pin4-rebind-held-release) live two-page storage trace: cross-tab Left/charge rebinds, default resets, unrelated settings, and v>1 newer settings preserve safe pause/resume, zero stuck keys, zero unattended shots, and clean fresh bindings',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      const pageA = t.page;
      const errors = [];
      const onErr = (e) => errors.push(String(e));
      const onConsole = (m) => { if (m.type() === 'error') errors.push(m.text()); };
      pageA.on('pageerror', onErr);
      pageA.on('console', onConsole);
      const pageB = await pageA.context().newPage();
      try {
        await pageA.evaluate(() => localStorage.clear());
        await pageA.reload();
        await t.waitIdle(30000);
        await pageA.evaluate(() => { window.__game.applySettings({ tipsSeen: true, motion: 'full' }); window.__game.readyMs = 0; });
        await pageB.goto(pageA.url(), { waitUntil: 'domcontentloaded' });
        await pageB.waitForFunction(() => !!window.__game, null, { timeout: 30000 });

        const writeFromB = async (patch) => {
          await pageB.evaluate((p) => {
            const cur = JSON.parse(localStorage.getItem('hsg-pinball:settings') || '{"v":1}');
            const next = { ...cur, v: 1, ...p };
            if ('keys' in p && p.keys === null) delete next.keys;
            localStorage.setItem('hsg-pinball:settings', JSON.stringify(next));
          }, patch);
        };

        // 1. Hold Z on Page A -> Page B maps Left to Q -> Release Z -> Pause -> Resume -> Fresh Q
        await pageA.evaluate(() => {
          const g = window.__game;
          g.newGame({ seed: 1, balls: 3, difficulty: 'standard' });
          g.act('placeBall', 250, 750, 0, 0);
          g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 } });
        });
        await t.waitFrames(2);
        await pageA.keyboard.down('KeyZ');
        await t.waitFrames(4);
        t.equal([held(await t.state(), 'L'), held(await t.state(), 'R'), (await t.game('inputInfo')).keys], [true, false, 1], 'Case 1: Z holds left bat');
        await writeFromB({ keys: { flipL: 'KeyQ' } });
        await pageA.waitForFunction(() => window.__game.getState().settings.keys?.flipL === 'KeyQ', null, { timeout: 5000 });
        await pageA.keyboard.up('KeyZ');
        await t.waitFrames(4);
        let s = await t.state();
        t.equal([held(s, 'L'), held(s, 'R'), (await t.game('inputInfo')).keys], [false, false, 0], 'Case 1: releasing original Z drops left bat with 0 stuck keys');
        await pageA.keyboard.press('Escape');
        await pageA.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        t.equal([await pageA.evaluate(() => document.activeElement?.id), (await t.game('inputInfo')).keys], ['b-resume', 0], 'Case 1: Pause opens on #b-resume with 0 holds');
        await pageA.click('#b-resume');
        await pageA.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        // Old KeyZ no longer flips left; new KeyQ flips left once
        await pageA.keyboard.down('KeyZ'); await t.waitFrames(3);
        t.equal(held(await t.state(), 'L'), false, 'Case 1: old Z no longer flips after recovery');
        await pageA.keyboard.up('KeyZ');
        await pageA.keyboard.down('KeyQ'); await t.waitFrames(4);
        t.equal(held(await t.state(), 'L'), true, 'Case 1: new binding Q flips left on fresh press');
        await pageA.keyboard.up('KeyQ'); await t.waitFrames(3);
        t.equal(held(await t.state(), 'L'), false, 'Case 1: Q releases cleanly');

        // 2. Hold Q -> Page B restores defaults -> Pause BEFORE releasing Q -> Release Q -> Resume -> Fresh Z
        await pageA.keyboard.down('KeyQ'); await t.waitFrames(4);
        t.equal(held(await t.state(), 'L'), true, 'Case 2: Q holds left bat');
        await writeFromB({ keys: null });
        await pageA.waitForFunction(() => !window.__game.getState().settings.keys, null, { timeout: 5000 });
        await pageA.keyboard.press('Escape');
        await pageA.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        t.equal([await pageA.evaluate(() => document.activeElement?.id), held(await t.state(), 'L'), (await t.game('inputInfo')).keys],
          ['b-resume', false, 0], 'Case 2: pausing before release opens on #b-resume and clears bat & keys');
        await pageA.keyboard.up('KeyQ');
        await pageA.click('#b-resume');
        await pageA.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await pageA.keyboard.down('KeyZ'); await t.waitFrames(4);
        t.equal(held(await t.state(), 'L'), true, 'Case 2: default Z works on fresh press after restore');
        await pageA.keyboard.up('KeyZ'); await t.waitFrames(3);

        // 3. Hold Space (manual charge 100 ticks deep) -> Page B maps plunge->KeyV -> Release Space -> Pause -> Resume -> Fresh KeyV
        await pageA.evaluate(() => { const g = window.__game; g.newGame({ seed: 1, balls: 3, difficulty: 'standard' }); g.pause(); g.step(30); });
        await pageA.keyboard.down('Space');
        await t.game('step', 100);
        const charged = await pageA.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
        t.equal([charged.inp.plungeOwner, charged.s.physics.plunger.holding, charged.s.physics.plunger.pull > 27], ['key', true, true], 'Case 3: Space draws deep manual charge');
        await writeFromB({ keys: { plunge: 'KeyV' } });
        await pageA.waitForFunction(() => window.__game.getState().settings.keys?.plunge === 'KeyV', null, { timeout: 5000 });
        await pageA.keyboard.up('Space');
        await t.game('step', 60);
        const afterRel = await pageA.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
        t.equal([afterRel.s.ball.launched, afterRel.s.ball.inLane, afterRel.s.player.ball, afterRel.inp.plungeOwner, afterRel.inp.keys],
          [false, true, 1, null, 0], 'Case 3: rebinding charge key and releasing Space produces zero unattended shot or lost ball');
        t.expect(Math.abs(afterRel.s.physics.balls[0].y - 103.5) < 0.05, 'Case 3: ball stays seated at y=103.5 (' + afterRel.s.physics.balls[0].y + ')');
        await pageA.evaluate(() => { window.__game.resume(); });
        await pageA.keyboard.press('Escape');
        await pageA.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        t.equal(await pageA.evaluate(() => document.activeElement?.id), 'b-resume', 'Case 3: Pause opens on #b-resume');
        await pageA.click('#b-resume');
        await pageA.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await pageA.evaluate(() => { window.__game.pause(); });
        // Hold KeyV (new charge key) 100 ticks -> Page B restores defaults -> Pause BEFORE releasing KeyV -> Release KeyV -> Resume -> Space launches cleanly
        await pageA.keyboard.down('KeyV');
        await t.game('step', 100);
        t.equal([(await t.game('inputInfo')).plungeOwner, (await t.state()).physics.plunger.holding], ['key', true], 'Case 3b: new charge key KeyV draws cleanly');
        await writeFromB({ keys: null });
        await pageA.waitForFunction(() => !window.__game.getState().settings.keys, null, { timeout: 5000 });
        await pageA.evaluate(() => { window.__game.resume(); });
        await pageA.keyboard.press('Escape');
        await pageA.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await pageA.keyboard.up('KeyV');
        t.equal([await pageA.evaluate(() => document.activeElement?.id), (await t.game('inputInfo')).keys, (await t.game('inputInfo')).plungeOwner],
          ['b-resume', 0, null], 'Case 3b: pausing before KeyV release opens on #b-resume with 0 holds');
        await pageA.click('#b-resume');
        await pageA.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
        await pageA.evaluate(() => { window.__game.pause(); window.__game.step(40); });
        const safeBall = await t.state();
        t.equal([safeBall.ball.launched, safeBall.ball.inLane, safeBall.player.ball], [false, true, 1], 'Case 3b: ball still seated and unlaunched after default reset');

        // 4. Unrelated settings change from Page B preserves active Space draw and Z hold
        await pageA.keyboard.down('Space');
        await t.game('step', 45);
        await writeFromB({ callouts: false });
        await pageA.waitForFunction(() => window.__game.getState().settings.callouts === false, null, { timeout: 5000 });
        t.equal([(await t.game('inputInfo')).plungeOwner, (await t.state()).physics.plunger.holding], ['key', true], 'Case 4: unrelated settings write preserves active manual charge');
        await pageA.keyboard.up('Space');
        await t.game('step', 120);
        t.equal((await t.state()).ball.launched, true, 'Case 4: deliberate Space release launches cleanly after unrelated settings change');

        // 5. Newer v:2 settings written by Page B are preserved untouched in storage while active holds release & pause cleanly
        await pageA.evaluate(() => { window.__game.resume(); window.__game.act('placeBall', 250, 500, 0, 0); });
        await pageA.keyboard.down('KeyZ'); await t.waitFrames(4);
        await pageB.evaluate(() => {
          localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 2, futureFlag: 'keep-me', keys: { flipL: 'KeyQ' } }));
        });
        await pageA.waitForFunction(() => window.__game.getState().newerSave === true, null, { timeout: 5000 });
        await pageA.keyboard.up('KeyZ'); await t.waitFrames(3);
        await pageA.keyboard.press('Escape');
        await pageA.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        const rawNewer = await pageA.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:settings')));
        t.equal([rawNewer.v, rawNewer.futureFlag, await pageA.evaluate(() => document.activeElement?.id), (await t.game('inputInfo')).keys],
          [2, 'keep-me', 'b-resume', 0], 'Case 5: v>1 newer settings data preserved untouched and pause opens cleanly on #b-resume');
        t.equal(errors, [], 'zero console/page errors across all cross-tab binding traces: ' + JSON.stringify(errors));
      } finally {
        pageA.off('pageerror', onErr);
        pageA.off('console', onConsole);
        await pageB.close().catch(() => {});
        await pageA.evaluate(() => { localStorage.clear(); window.__game.readyMs = null; window.__game.resume(); }).catch(() => {});
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-04 (Node)
  {
    name: 'W4-S2-04 (pin-feel-mixed-hold) Node: cross-source side owner aggregation (key/touch/mouse/pad), reverse order, pad disconnect, 60/61 ms chord with contributing-touch removal, right-side independence, and pause/blur/tilt flush',
    node: true,
    run(t) {
      const prevWin = globalThis.window, prevDoc = globalThis.document, prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const win = makeBus(), doc = makeBus(), target = makeBus();
      doc.hidden = false;
      let pads = [mkPad('pad-1', 0)];
      globalThis.window = win;
      globalThis.document = doc;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => pads } });
      try {
        applyKeys(null);
        const G = freshGame(1);
        const log = [];
        const inp = createInput(target, {
          menuMode: () => false,
          touchActive: () => true,
          wingsActive: () => false,
          action(a, down, ts, src) {
            log.push({ a, down, ts, src });
            if (a === 'flipL' || a === 'flipR') flipper(G, a === 'flipL' ? 'L' : 'R', down, G.w.tick * TICK);
          },
        });
        const mkTouch = (id, x, y, ts) => ({
          currentTarget: target,
          target,
          timeStamp: ts,
          cancelable: true,
          changedTouches: [{ identifier: id, clientX: x, clientY: y }],
          preventDefault() {},
        });
        const mkMouse = (id, x, y, ts) => ({
          pointerId: id,
          pointerType: 'mouse',
          button: 0,
          clientX: x,
          clientY: y,
          target,
          timeStamp: ts,
          preventDefault() {},
        });
        const flipCues = () => G.cues.filter((c) => c.k === 'sound' && c.name === 'flip').length;
        const laneTicks = () => G.cues.filter((c) => c.k === 'sound' && c.name === 'laneTick').length;

        // Hold right Slash as an independent control throughout
        win.dispatch('keydown', mkKey('Slash', 10));
        advance(G, 4);
        G.cues.length = 0; log.length = 0;
        const lane0 = G.ball.skillLane;

        // 1. Hold Z on serve, then touch left down + up while Z remains down -> 1 press, 1 lane step, 1 coil, bat stays held
        win.dispatch('keydown', mkKey('KeyZ', 20));
        advance(G, 2);
        const laneAfterZ = G.ball.skillLane;
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, flipCues(), laneTicks(), (lane0 + 2) % 3],
          [true, true, 1, 1, laneAfterZ], 'Z raises left once, steps lane once, plays 1 coil, right stays independent');
        target.dispatch('touchstart', mkTouch(1, 80, 560, 25));
        advance(G, 2);
        target.dispatch('touchend', mkTouch(1, 80, 560, 125));
        advance(G, 6);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, G.ball.skillLane, flipCues(), laneTicks()],
          [true, true, laneAfterZ, 1, 1], 'touch down/up while Z held emits zero duplicate down/lane/coil and never drops bat');
        win.dispatch('keyup', mkKey('KeyZ', 160));
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, log.filter((e) => e.a === 'flipL').map((e) => e.down)],
          [false, true, [true, false]], 'lifting final owner Z emits sole flipL release while right Slash stays up');

        // 2. Reverse order: touch left down (immediate!) -> Z down -> touch up -> Z up
        G.cues.length = 0; log.length = 0;
        const laneBeforeRev = G.ball.skillLane;
        target.dispatch('touchstart', mkTouch(2, 80, 560, 200));
        t.equal(log, [{ a: 'flipL', down: true, ts: 200, src: 'touch' }], 'first touch fires immediately with zero chord delay');
        advance(G, 2);
        win.dispatch('keydown', mkKey('KeyZ', 210));
        advance(G, 2);
        target.dispatch('touchend', mkTouch(2, 80, 560, 260));
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, flipCues(), laneTicks(), (laneBeforeRev + 2) % 3],
          [true, true, 1, 1, G.ball.skillLane], 'reverse order: Z joins without duplicate press, touch up keeps bat held');
        win.dispatch('keyup', mkKey('KeyZ', 300));
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, log.filter((e) => e.a === 'flipL').map((e) => e.down)],
          [false, true, [true, false]], 'reverse order: single release after final owner Z lifts');

        // 3. Mouse + Key, Pad + Key, and Pad disconnect while Key stays held
        G.cues.length = 0; log.length = 0;
        inp.pollPad(310);
        win.dispatch('keydown', mkKey('KeyZ', 320));
        target.dispatch('pointerdown', mkMouse(51, 80, 560, 330));
        pads[0].buttons[4].pressed = true; pads[0].buttons[4].value = 1;
        inp.pollPad(340);
        target.dispatch('pointerup', mkMouse(51, 80, 560, 350));
        pads = [];   // unplug pad while Z is still held!
        inp.pollPad(360);
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, log.filter((e) => e.a === 'flipL').map((e) => e.down), flipCues()],
          [true, true, [true], 1], 'mouse down/up and pad press/disconnect while Z held keep left bat held with 1 coil');
        win.dispatch('keyup', mkKey('KeyZ', 380));
        advance(G, 4);
        t.equal([G.w.flippers[0].held, G.w.flippers[1].held, log.filter((e) => e.a === 'flipL').map((e) => e.down)],
          [false, true, [true, false]], 'lifting Z releases once after mouse and pad left');
        // Pad alone holding flipL -> disconnect DOES drop flipL via padLoss
        pads = [mkPad('pad-1', 0)]; inp.pollPad(400);
        log.length = 0;
        pads[0].buttons[4].pressed = true; inp.pollPad(416);
        pads = []; inp.pollPad(432);
        t.equal(log, [{ a: 'flipL', down: true, ts: 416, src: 'pad' }, { a: 'flipL', down: false, ts: 432, src: 'padLoss' }], 'pad alone drops via padLoss on disconnect');

        // 4. Same-side touch chord at 60 ms (alone, with Z held, and with older >60 ms anchor touch) and at 61 ms
        log.length = 0;
        // 4a. Alone at 60 ms -> releases flipL and nudges left
        target.dispatch('touchstart', mkTouch(10, 80, 560, 500));
        target.dispatch('touchstart', mkTouch(11, 100, 560, 560));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'flipL:u', 'nudgeL:d'], 'alone 60 ms chord releases flipL and fires nudgeL');
        target.dispatch('touchend', mkTouch(10, 80, 560, 590));
        target.dispatch('touchend', mkTouch(11, 100, 560, 595));
        // 4b. Alone at 61 ms -> NO nudge, NO duplicate down, holds until both lift
        log.length = 0;
        target.dispatch('touchstart', mkTouch(12, 80, 560, 600));
        target.dispatch('touchstart', mkTouch(13, 100, 560, 661));
        target.dispatch('touchend', mkTouch(12, 80, 560, 690));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d'], '61 ms second touch neither nudges nor duplicates down, and holds past first lift');
        target.dispatch('touchend', mkTouch(13, 100, 560, 720));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'flipL:u'], '61 ms releases once after second lift');
        // 4c. 60 ms chord WHILE Z is held -> fires nudgeL WITHOUT dropping Z-held bat!
        log.length = 0;
        win.dispatch('keydown', mkKey('KeyZ', 800));
        target.dispatch('touchstart', mkTouch(14, 80, 560, 810));
        target.dispatch('touchstart', mkTouch(15, 100, 560, 870));
        target.dispatch('touchend', mkTouch(14, 80, 560, 890));
        target.dispatch('touchend', mkTouch(15, 100, 560, 895));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'nudgeL:d'], '60 ms touch chord while Z held fires nudgeL without dropping flipL');
        win.dispatch('keyup', mkKey('KeyZ', 910));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'nudgeL:d', 'flipL:u'], 'Z lift then releases flipL cleanly');
        // 4d. Older cradle touch (>60 ms) + fresh 40 ms chord -> removes ONLY contributing touches, cradle touch keeps bat held!
        log.length = 0;
        target.dispatch('touchstart', mkTouch(20, 80, 560, 1000));
        target.dispatch('touchstart', mkTouch(21, 95, 560, 1100));
        target.dispatch('touchstart', mkTouch(22, 110, 560, 1140));   // <=60 ms of 21, >60 ms of 20
        target.dispatch('touchend', mkTouch(21, 95, 560, 1170));
        target.dispatch('touchend', mkTouch(22, 110, 560, 1175));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'nudgeL:d'], 'chord converts only contributing touches 21 & 22; older touch 20 keeps flipL held');
        target.dispatch('touchend', mkTouch(20, 80, 560, 1200));
        t.equal(log.map((e) => `${e.a}:${e.down ? 'd' : 'u'}`), ['flipL:d', 'nudgeL:d', 'flipL:u'], 'lifting touch 20 releases flipL once');

        // 5. Pause flush (multi-owner -> single release per side) & Tilt flush (flushSides)
        pads = [mkPad('pad-1', 0)]; inp.pollPad(1300);
        log.length = 0;
        win.dispatch('keydown', mkKey('KeyZ', 1310));
        target.dispatch('touchstart', mkTouch(30, 80, 560, 1320));
        target.dispatch('pointerdown', mkMouse(60, 80, 560, 1330));
        pads[0].buttons[4].pressed = true; inp.pollPad(1340);
        t.equal(log.filter((e) => e.a === 'flipL').length, 1, '4 simultaneous left owners produce exactly 1 rising edge');
        log.length = 0;
        inp.releaseAll('pause', 'pause');
        t.equal([log.filter((e) => e.a === 'flipL' && !e.down).length, log.filter((e) => e.a === 'flipR' && !e.down).length, inp.state().keys, inp.state().touches, inp.state().mice, inp.state().held.flipL, inp.state().held.flipR],
          [1, 1, 0, 0, 0, false, false], 'releaseAll flushes all 4 left owners and right control with 1 release per side');
        // Tilt flush (flushSides): clears all side owners without spurious release and synchronizes next fresh press
        t.equal(typeof inp.flushSides, 'function', 'createInput exposes flushSides() for tilt cleanup');
        pads[0].buttons[4].pressed = false; inp.pollPad(1360);
        win.dispatch('keydown', mkKey('KeyZ', 1370));
        target.dispatch('touchstart', mkTouch(31, 80, 560, 1380));
        log.length = 0;
        inp.flushSides();
        t.equal([inp.state().keys, inp.state().touches, inp.state().held.flipL, log.length], [0, 0, false, 0], 'flushSides clears all side owners silently');
        // Repeat + keyup of pre-tilt Z must not emit stale events; fresh press fires immediately
        win.dispatch('keydown', mkKey('KeyZ', 1390, true));
        win.dispatch('keyup', mkKey('KeyZ', 1400));
        t.equal(log.length, 0, 'stale repeat/keyup after tilt flush emit zero events');
        win.dispatch('keydown', mkKey('KeyZ', 1410));
        t.equal(log, [{ a: 'flipL', down: true, ts: 1410, src: 'key' }], 'fresh press after tilt flush fires cleanly once');
        win.dispatch('keyup', mkKey('KeyZ', 1420));
        inp.destroy();
      } finally {
        applyKeys(null);
        if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
        if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-04 (Browser)
  {
    name: 'W4-S2-04 (pin-feel-mixed-hold) live browser: overlapping key/touch/mouse/pad holds emit 1 lane step & 1 coil and hold bat until final owner lifts, preserve 60/61 ms chords and opposite side, and flush cleanly across pause, disconnect, tilt, and menu handoff',
    viewports: ['desktop', 'mobile'],
    initScript: () => {
      const mk = () => ({ id: 'pad-1', index: 0, connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] });
      window.__mkPad = mk;
      window.__pads = [mk()];
      navigator.getGamepads = () => window.__pads;
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.page.evaluate(() => { window.__game.readyMs = 0; });

      const box = await t.page.locator('#table').boundingBox();
      const lx = box.x + box.width * 0.22, by = box.y + box.height * 0.78;
      const touchEv = (type, id, x, y, tsOffset = 0) => t.page.evaluate(([type, id, x, y, tsOffset]) => {
        const el = document.querySelector('#table');
        const ch = new Touch({ identifier: id, target: el, clientX: x, clientY: y });
        const ev = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [ch], targetTouches: type === 'touchend' ? [] : [ch], changedTouches: [ch] });
        if (tsOffset) Object.defineProperty(ev, 'timeStamp', { value: ev.timeStamp + tsOffset });
        el.dispatchEvent(ev);
      }, [type, id, x, y, tsOffset]);
      const mouseEv = (type, id, x, y) => t.page.evaluate(([type, id, x, y]) => {
        document.querySelector('#table').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'mouse', button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      }, [type, id, x, y]);
      const flipCount = async () => (await t.state()).audio.played.filter((x) => x === 'flip').length;

      // 1. Serve: hold Slash (control) + Z -> touch down/up -> 1 lane step, 1 flip coil, bat stays held; then reverse order
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause'); await t.game('step', 30);
      await t.page.keyboard.down('Slash');
      await t.game('step', 15);
      const lane0 = (await t.state()).ball.skillLane;
      const flips0 = await flipCount();
      await t.page.keyboard.down('KeyZ');
      await t.game('step', 15);
      const laneAfterZ = (await t.state()).ball.skillLane;
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R'), laneAfterZ, await flipCount() - flips0],
        [true, true, (lane0 + 2) % 3, 1], 'Z on serve steps lane once and emits 1 coil while Slash holds right');
      await touchEv('touchstart', 1, lx, by);
      await t.game('step', 15);
      await touchEv('touchend', 1, lx, by);
      await t.game('step', 15);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R'), (await t.state()).ball.skillLane, await flipCount() - flips0],
        [true, true, laneAfterZ, 1], 'touch down+up while Z down keeps left bat held with 0 extra lane step or coil');
      await t.page.keyboard.up('KeyZ');
      await t.game('step', 15);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R')], [false, true], 'lifting Z drops left bat while right Slash stays held');

      // 2. Moving return: reverse order (touch -> Z -> touch up -> Z up), plus mouse & pad disconnect while Z held
      await t.game('act', 'placeBall', 250, 620, 0, -120);
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 999 } });
      const flips1 = await flipCount();
      await touchEv('touchstart', 2, lx, by);
      await t.game('step', 15);
      await t.page.keyboard.down('KeyZ');
      await t.game('step', 15);
      await touchEv('touchend', 2, lx, by);
      await t.game('step', 15);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R'), await flipCount() - flips1],
        [true, true, 1], 'reverse order (touch -> Z -> touch up) keeps bat held with 1 coil');
      // Add mouse + pad LB while Z is still held, release mouse, unplug pad -> bat MUST stay held!
      await mouseEv('pointerdown', 71, lx, by);
      await t.page.evaluate(() => { window.__pads[0].buttons[4].pressed = true; window.__pads[0].buttons[4].value = 1; });
      await t.waitFrames(2);
      await mouseEv('pointerup', 71, lx, by);
      await t.page.evaluate(() => { window.__pads = []; });
      await t.waitFrames(2);
      await t.game('step', 15);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R'), await flipCount() - flips1],
        [true, true, 1], 'mouse up and pad disconnect while Z stays down keep left bat up with 1 total coil');
      await t.page.keyboard.up('KeyZ');
      await t.game('step', 15);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R')], [false, true], 'releasing Z drops left bat cleanly');

      // 3. Same-side touch chord at 60 ms while Z is held (nudge fires, Z bat stays up!) & 61 ms alone (no nudge, holds)
      await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
      await t.page.keyboard.down('KeyZ');
      await t.game('step', 15);
      await t.page.evaluate(([x, y]) => {
        const el = document.querySelector('#table');
        const t1 = new Touch({ identifier: 41, target: el, clientX: x, clientY: y });
        const t2 = new Touch({ identifier: 42, target: el, clientX: x + 14, clientY: y });
        const e1 = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t1], targetTouches: [t1], changedTouches: [t1] });
        const e2 = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t1, t2], targetTouches: [t1, t2], changedTouches: [t2] });
        Object.defineProperty(e1, 'timeStamp', { value: 5000 });
        Object.defineProperty(e2, 'timeStamp', { value: 5060 });
        el.dispatchEvent(e1);
        el.dispatchEvent(e2);
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [t2], targetTouches: [t2], changedTouches: [t1] }));
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t2] }));
      }, [lx, by]);
      await t.game('step', 15);
      let st = await t.state();
      t.expect(st.player.bob > 0.4, '60 ms chord while Z held fires nudge (bob=' + st.player.bob + ')');
      t.equal([held(st, 'L'), held(st, 'R')], [true, true], '60 ms touch chord while Z held keeps Z bat and Slash control up');
      await t.page.keyboard.up('KeyZ');
      await t.game('step', 15);
      // 61 ms second same-side touch alone: no nudge, holds across first lift, releases on second lift
      await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
      await t.page.evaluate(([x, y]) => {
        const el = document.querySelector('#table');
        const t1 = new Touch({ identifier: 43, target: el, clientX: x, clientY: y });
        const t2 = new Touch({ identifier: 44, target: el, clientX: x + 14, clientY: y });
        const e1 = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t1], targetTouches: [t1], changedTouches: [t1] });
        const e2 = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t1, t2], targetTouches: [t1, t2], changedTouches: [t2] });
        Object.defineProperty(e1, 'timeStamp', { value: 6000 });
        Object.defineProperty(e2, 'timeStamp', { value: 6061 });
        el.dispatchEvent(e1);
        el.dispatchEvent(e2);
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [t2], targetTouches: [t2], changedTouches: [t1] }));
      }, [lx, by]);
      await t.game('step', 15);
      st = await t.state();
      t.equal([st.player.bob, held(st, 'L'), held(st, 'R')], [0, true, true], '61 ms second touch does not nudge and stays held after first lift');
      await touchEv('touchend', 44, lx + 14, by);
      await t.page.keyboard.up('Slash');
      await t.game('step', 15);

      // 4. Pause flush, Tilt flush, and Menu handoff flush all synchronize next real press
      await t.page.evaluate(() => { window.__pads = [window.__mkPad()]; window.__game.resume(); });
      await t.waitFrames(2);
      await t.page.keyboard.down('KeyZ');
      await touchEv('touchstart', 50, lx, by);
      await t.waitFrames(2);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      t.equal([held(await t.state(), 'L'), (await t.game('inputInfo')).keys, (await t.game('inputInfo')).touches], [false, 0, 0], 'Pause flushes mixed owners cleanly');
      await t.page.keyboard.up('KeyZ');
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.game('pause');
      // Tilt flush while holding Z + touch -> clears owners cleanly so next fresh press fires tiltClick
      await t.game('setState', { player: { bob: 1.5, warnings: 2, tilted: false } });
      await t.page.keyboard.down('KeyZ');
      await touchEv('touchstart', 51, lx, by);
      await t.game('step', 15);
      await t.game('act', 'nudge', 'up');
      await t.game('step', 4);
      const afterTilt = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([afterTilt.s.player.tilted, afterTilt.inp.keys, afterTilt.inp.touches, afterTilt.inp.held.flipL],
        [true, 0, 0, false], 'TILT flushes mixed side owners cleanly');
      await t.page.keyboard.up('KeyZ');
      // Menu handoff (opening Settings directly during live play while holding Z) flushes owners cleanly
      await t.game('newGame', { seed: 1, balls: 3, difficulty: 'standard' });
      await t.game('pause'); await t.game('step', 30);
      await t.page.keyboard.down('KeyZ');
      await touchEv('touchstart', 52, lx, by);
      await t.game('step', 15);
      await t.game('scene', 'settings');
      const afterMenu = await t.page.evaluate(() => ({ s: window.__game.getState(), inp: window.__game.inputInfo() }));
      t.equal([afterMenu.s.screen, held(afterMenu.s, 'L'), afterMenu.inp.keys, afterMenu.inp.touches, afterMenu.inp.held.flipL],
        ['settings', false, 0, 0, false], 'menu handoff flushes all mixed side owners cleanly');
      await t.page.keyboard.up('KeyZ');
      await t.page.evaluate(() => { window.__game.readyMs = null; window.__game.resume(); });
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S1-06 (Node)
  {
    name: 'W4-S1-06 (pin4-ready-warning-age) Node: DMD.remaining() tracks exact remaining play ms, frozen clock preserves 700 ms remaining & queued item across READY, prune() promotes with start=null, and TILT preempts warning',
    node: true,
    run(t) {
      const d = new DMD();
      t.equal(typeof d.remaining, 'function', 'DMD exposes remaining(now) helper');
      d.push({ text: 'LAST WARNING', sub: 'STOP NUDGING', ms: 1200, prio: 3 });
      d.push({ text: 'LOCK IS LIT', sub: 'SHOOT THE ARLINGTON', ms: 1500, prio: 2 });
      t.equal(d.remaining(1000), 1200, 'unrendered item retains full 1200 ms before first draw');

      // Show LAST WARNING from t=1000 ms to t=1500 ms (500 ms shown, 700 ms remaining)
      d.frame(1000, () => {}, false);
      d.frame(1500, () => {}, false);
      t.equal([d.cur.text, d.remaining(1500), d.queue.map((q) => q.text), d.queue[0].start],
        ['LAST WARNING', 700, ['LOCK IS LIT'], null], 'after 500 ms shown: 700 ms remaining and LOCK IS LIT queued untouched');

      // Simulate 800 ms READY with play clock frozen at 1500 ms (dmd.frame not called during READY)
      // Resume at frozen play clock 1500 ms -> exact 700 ms remaining, queue intact
      d.frame(1500, () => {}, false);
      t.equal([d.cur.text, d.remaining(1500), d.queue.map((q) => q.text)],
        ['LAST WARNING', 700, ['LOCK IS LIT']], 'resuming after frozen READY preserves exact 700 ms and queue');
      d.frame(2190, () => {}, false);
      t.equal([d.cur.text, d.remaining(2190)], ['LAST WARNING', 10], 'LAST WARNING stays up through its remaining 700 ms');
      d.frame(2201, () => {}, false);
      t.equal([d.cur.text, d.remaining(2201), d.queue.length], ['LOCK IS LIT', 1500, 0], 'LOCK IS LIT promotes with full 1500 ms after LAST WARNING expires');

      // prune() promoting a queued item leaves start=null so it starts timing on the first rendered frame
      const d2 = new DMD();
      d2.push({ text: 'EXTRA BALL LIT', sub: 'SHOOT VAPORS', ms: 1600, prio: 3, retire: 'ebLit' });
      d2.push({ text: 'LOCK IS LIT', sub: 'SHOOT THE ARLINGTON', ms: 1500, prio: 2 });
      d2.frame(5000, () => {}, false);
      d2.prune((c) => c.retire !== 'ebLit');
      t.equal([d2.cur.text, d2.cur.start, d2.remaining(6000)], ['LOCK IS LIT', null, 1500], 'prune() promotes next valid item with start=null so it never pre-ages before render');
      d2.frame(6200, () => {}, false);
      t.equal([d2.cur.start, d2.remaining(6200)], [6200, 1500], 'promoted item begins timing on its first rendered frame');

      // TILT immediately preempts active warning and flushes queue
      const d3 = new DMD();
      d3.push({ text: 'LAST WARNING', sub: 'STOP NUDGING', ms: 1200, prio: 3 });
      d3.push({ text: 'LOCK IS LIT', sub: 'SHOOT THE ARLINGTON', ms: 1500, prio: 2 });
      d3.frame(1000, () => {}, false);
      d3.frame(1500, () => {}, false);
      d3.push({ text: 'TILT', sub: 'NO FLIPPERS, NO BONUS', ms: 3000, prio: 4 });
      t.equal([d3.cur.text, d3.queue.length], ['TILT', 0], 'TILT preempts LAST WARNING and flushes queued notice');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S1-06 (Browser: pin4-ready-warning-age)
  {
    name: 'W4-S1-06 (pin4-ready-warning-age) live browser: Pause, rotate, and 800 ms READY preserve ~700 ms remaining on 1200 ms LAST WARNING and keep queued LOCK IS LIT unconsumed; flip interrupts READY immediately; Reduced+mute & TILT preemption work',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      const origVp = t.page.viewportSize();
      const shotDir = process.env.W3_B03_SHOT_DIR || '';
      const saveShot = async (name) => {
        if (!shotDir) return;
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `${t.viewport}-${name}.png`) });
      };

      const setupWarning = async (motion = 'full') => {
        await t.page.setViewportSize(origVp);
        await t.game('applySettings', { tipsSeen: true, motion });
        await t.page.evaluate(() => { window.__game.readyMs = null; window.__game.resume(); });
        await t.game('newGame', { seed: 5, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'placeBall', 250, 780, 0, 0);
        await t.game('setState', {
          ball: { inLane: false, launched: true, saveUntil: 999 },
          player: { warnings: 1, bob: 1.5, tilted: false },
          features: { ramps: 0, lockRamps: 1, locks: 0, locksLit: 0, towerLevel: 0 },
        });
        await t.game('step', 1);
        // Emit 1200 ms LAST WARNING (prio 3) + valid 1500 ms LOCK IS LIT (prio 2, locksLit=1), run ~500 ms live, and Escape cleanly in rAF
        const start = await t.page.evaluate(() => new Promise((resolve) => {
          const g = window.__game;
          g.act('dmdClear');
          g.act('nudge', 'up');
          g.act('switch', 'rampMade');
          g.step(1);
          const s0 = g.getState();
          const t0 = g.timingInfo().clock;
          g.resume();
          const watch = () => {
            if (g.timingInfo().clock - t0 >= 0.48) {
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
              window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
              resolve(s0);
            } else requestAnimationFrame(watch);
          };
          requestAnimationFrame(watch);
        }));
        t.equal([start.dmd.text, start.dmd.queue[0], start.features.locksLit],
          ['LAST WARNING', 'LOCK IS LIT', 1], 'setup active LAST WARNING with valid LOCK IS LIT queued');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.waitFrames(2);
        return t.page.evaluate(() => ({ s: window.__game.getState(), ti: window.__game.timingInfo() }));
      };

      try {
        // 1. Wait out full 800 ms READY after Pause + rotate (zero blocking IPC during READY)
        const pre = await setupWarning('full');
        t.equal([pre.s.dmd.text, pre.s.dmd.queue[0]], ['LAST WARNING', 'LOCK IS LIT'], 'pre-pause: LAST WARNING up and LOCK IS LIT queued');
        t.expect(pre.ti.dmdLeft != null && pre.ti.dmdLeft >= 580 && pre.ti.dmdLeft <= 740,
          'pre-pause LAST WARNING has ~700 ms remaining: ' + pre.ti.dmdLeft + ' ms');
        // Rotate viewport while paused
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.click('#b-resume');
        const trace = await t.page.evaluate(() => new Promise((resolve, reject) => {
          const g = window.__game, tStart = performance.now();
          let mid = null;
          const poll = () => {
            const s = g.getState(), ti = g.timingInfo();
            if (!mid && s.ready > 0 && s.ready <= 0.45) {
              mid = { s, ti, dots: g.dmdRows() };
            }
            if (s.screen === null && s.ready === 0) {
              resolve({ mid, after: { s, ti, dots: g.dmdRows() }, elapsed: performance.now() - tStart });
              return;
            }
            if (performance.now() - tStart > 8000) { reject(new Error('READY timeout')); return; }
            requestAnimationFrame(poll);
          };
          requestAnimationFrame(poll);
        }));
        t.expect(trace.mid && trace.mid.s.ready > 0, 'mid-READY captured cleanly: ' + (trace.mid && trace.mid.s.ready));
        t.equal(trace.mid.dots, READY_DOTS, 'DMD displays READY during recovery hold');
        t.equal(trace.mid.ti.clock, pre.ti.clock, 'play clock stays frozen through Pause + rotate + READY');
        t.equal([trace.mid.s.dmd.text, trace.mid.s.dmd.queue[0], trace.mid.ti.dmdLeft], ['LAST WARNING', 'LOCK IS LIT', pre.ti.dmdLeft],
          'LAST WARNING remaining ms and queued LOCK IS LIT stay completely frozen behind READY');
        t.equal([trace.after.s.dmd.text, trace.after.s.dmd.queue[0]], ['LAST WARNING', 'LOCK IS LIT'],
          'after 800 ms READY ends: LAST WARNING is still active and LOCK IS LIT was NOT consumed behind READY');
        t.expect(Math.abs(trace.after.ti.dmdLeft - pre.ti.dmdLeft) <= 25,
          `LAST WARNING retains remaining play time within 1 display frame: pre=${pre.ti.dmdLeft} ms, after=${trace.after.ti.dmdLeft} ms`);
        t.expect(trace.after.dots.join('') !== READY_DOTS.join(''), 'READY cleared from DMD when hold ended');
        await saveShot('ready-warning-resumed');
        // Verify LOCK IS LIT shows once LAST WARNING finishes its remaining ~700 ms
        await t.page.waitForFunction(() => window.__game.getState().dmd.text === 'LOCK IS LIT', null, { timeout: 5000, polling: 'raf' });
        t.equal((await t.state()).dmd.text, 'LOCK IS LIT', 'queued LOCK IS LIT displays cleanly after LAST WARNING finishes');

        // 2. Interrupt READY at ~100 ms with KeyZ flip -> ends READY, applies flip immediately, preserves remaining warning & queue; then TILT preempts
        const pre2 = await setupWarning('full');
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(100);
        const tickAtBreak = (await t.state()).physics.tick;
        await t.page.keyboard.down('KeyZ');
        await t.page.waitForFunction((k) => {
          const g = window.__game, s = g.getState();
          if (s.ready === 0 && s.physics.tick > k && s.physics.flippers.find((f) => f.side === 'L').held) {
            window.__afterFlip = { s, ti: g.timingInfo() };
            return true;
          }
          return false;
        }, tickAtBreak, { timeout: 5000, polling: 'raf' });
        const afterFlip = await t.page.evaluate(() => window.__afterFlip);
        t.equal([afterFlip.s.ready, held(afterFlip.s, 'L'), afterFlip.s.dmd.text, afterFlip.s.dmd.queue[0]],
          [0, true, 'LAST WARNING', 'LOCK IS LIT'], 'flip ends READY immediately, raises left bat, and restores LAST WARNING + queue');
        const simDeltaMs = Math.round((afterFlip.s.t - pre2.s.t) * 1000);
        const dmdSpentMs = pre2.ti.dmdLeft - afterFlip.ti.dmdLeft;
        t.expect(Math.abs(dmdSpentMs - simDeltaMs) <= 35,
          `flip-interrupted READY matches uninterrupted sim-tick age: dmdSpent=${dmdSpentMs} ms vs simDelta=${simDeltaMs} ms (pre=${pre2.ti.dmdLeft}, after=${afterFlip.ti.dmdLeft})`);
        await t.page.keyboard.up('KeyZ');
        // TILT immediately preempts LAST WARNING and flushes LOCK IS LIT
        await t.game('setState', { player: { bob: 1.5, warnings: 2, tilted: false } });
        await t.game('act', 'nudge', 'up');
        await t.waitFrames(2);
        const afterTilt = await t.state();
        t.equal([afterTilt.player.tilted, afterTilt.dmd.text, afterTilt.dmd.queue.length],
          [true, 'TILT', 0], 'TILT still preempts restored LAST WARNING and flushes queued LOCK IS LIT');

        // 3. Reduced motion + muted: same warning retention & queue preservation with zero audible audio
        await t.page.setViewportSize(origVp);
        const wasMuted = await t.page.evaluate(() => document.getElementById('b-mute').getAttribute('aria-pressed') === 'true');
        if (!wasMuted) await t.page.click('#b-mute');
        const pre3 = await setupWarning('reduced');
        const aud0 = pre3.s.audio.audible.length;
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.click('#b-resume');
        const afterRed = await t.page.evaluate(() => new Promise((resolve, reject) => {
          const g = window.__game, tStart = performance.now();
          const poll = () => {
            const s = g.getState();
            if (s.screen === null && s.ready === 0) { resolve({ s, ti: g.timingInfo() }); return; }
            if (performance.now() - tStart > 8000) { reject(new Error('Reduced READY timeout')); return; }
            requestAnimationFrame(poll);
          };
          requestAnimationFrame(poll);
        }));
        t.equal([afterRed.s.reduced, afterRed.s.dmd.text, afterRed.s.dmd.queue[0], afterRed.s.audio.audible.length],
          [true, 'LAST WARNING', 'LOCK IS LIT', aud0], 'Reduced + mute preserves LAST WARNING & queue through 800 ms READY with zero audible cues');
        t.expect(Math.abs(afterRed.ti.dmdLeft - pre3.ti.dmdLeft) <= 25,
          `Reduced + mute preserves remaining ms: pre=${pre3.ti.dmdLeft}, after=${afterRed.ti.dmdLeft}`);
        await t.page.click('#b-mute');
        // 4. Deterministic window.__game.step(n) advances playClock in 1:1 lockstep with G.t when test-paused & unfrozen (W2-S3-03 / W3-S5-01)
        const stepCheck = await t.page.evaluate(() => {
          const g = window.__game;
          g.pause();
          const c0 = g.timingInfo().clock, t0 = g.getState().t;
          g.step(24);
          const out = { dc: +(g.timingInfo().clock - c0).toFixed(4), dt: +(g.getState().t - t0).toFixed(4) };
          g.resume();
          return out;
        });
        t.expect(Math.abs(stepCheck.dc - stepCheck.dt) <= 0.002 && stepCheck.dc >= 0.19,
          `step(24) advances playClock in 1:1 lockstep with G.t: ${JSON.stringify(stepCheck)}`);
        if (shotDir) {
          // Capture clean mid-READY visual proof with extended readyMs (non-blocking)
          await t.page.setViewportSize(origVp);
          await t.game('applySettings', { tipsSeen: true, motion: 'full' });
          await t.page.evaluate(() => { window.__game.readyMs = 60000; });
          await t.page.keyboard.press('Escape');
          await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
          await t.page.click('#b-resume');
          await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
          await t.waitFrames(2);
          await saveShot('ready-warning-mid');
          await t.page.evaluate(() => { window.__game.readyMs = null; });
        }
      } finally {
        await t.page.setViewportSize(origVp).catch(() => {});
        await t.page.evaluate(() => {
          if (document.getElementById('b-mute')?.getAttribute('aria-pressed') === 'true') document.getElementById('b-mute').click();
          window.__game.applySettings({ motion: 'full' });
          window.__game.readyMs = null;
          window.__game.resume();
        }).catch(() => {});
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S1-06 (Browser: w4-pose-ready-phase)
  {
    name: 'W4-S1-06 (w4-pose-ready-phase) live browser: kickPrep (full & reduced) and autoPull (full & reduced) freeze phase & pose through Pause, rotate, and 800 ms READY, then complete cleanly once (both wait-out and flip-interrupt)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      const origVp = t.page.viewportSize();
      const shotDir = process.env.W3_B03_SHOT_DIR || '';
      const saveShot = async (name) => {
        if (!shotDir) return;
        fs.mkdirSync(shotDir, { recursive: true });
        await t.page.screenshot({ path: path.join(shotDir, `${t.viewport}-${name}.png`) });
      };

      const setupKickPrep = async (motion = 'full') => {
        await t.page.setViewportSize(origVp);
        await t.game('applySettings', { tipsSeen: true, motion });
        await t.page.evaluate(() => { window.__game.readyMs = null; });
        await t.game('newGame', { seed: 5, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('act', 'placeBall', 250, 780, 0, 0);
        await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 999 }, features: { locksLit: 0 } });
        const b2 = await t.game('act', 'addBall', LOCK_HOLE.x, LOCK_HOLE.y, 0, 0);
        // 0.6 s lock hold -> kickPrep (0.16 s) triggers at 0.44 s (~53 ticks); step until ~60 ms into kickPrep (~100 ms left)
        await t.game('step', 60);
        await t.game('renderAlpha', 0.5);
        await t.page.keyboard.press('Escape');
        await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
        await t.waitFrames(2);
        const snap = await t.page.evaluate((id) => {
          const g = window.__game, s = g.getState(), ti = g.timingInfo();
          return {
            b2: id,
            s,
            ti,
            kicks: s.audio.played.filter((x) => x === 'kick').length,
            glow: ti.visual ? ti.visual.holeGlow.lock : null,
            ball2: ti.visual ? ti.visual.balls.find((b) => b.id === id) : null,
          };
        }, b2);
        return snap;
      };

      try {
        // 1. kickPrep full motion: Pause, rotate, wait out 800 ms READY -> glow & phase stay frozen, then finishes into single kick
        const kp1 = await setupKickPrep('full');
        t.expect(kp1.ti.kickPrep && kp1.ti.kickPrep.sw === 'lock' && kp1.ti.kickPrep.left > 0.06 && kp1.ti.kickPrep.left < 0.13,
          'pre-pause kickPrep is ~60 ms into 160 ms prep: ' + JSON.stringify(kp1.ti.kickPrep));
        if (kp1.glow != null) t.expect(kp1.glow > 0.15, '3D lock holeGlow active before pause: ' + kp1.glow);
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(380);   // > 2x the 160 ms kickPrep duration!
        const kpMid = await t.page.evaluate((id) => {
          const g = window.__game, s = g.getState(), ti = g.timingInfo();
          return {
            ready: s.ready,
            ti,
            kicks: s.audio.played.filter((x) => x === 'kick').length,
            held2: !!s.physics.balls.find((b) => b.id === id && b.held),
            glow: ti.visual ? ti.visual.holeGlow.lock : null,
          };
        }, kp1.b2);
        t.expect(kpMid.ready > 0, 'mid-READY still holding: ' + kpMid.ready);
        t.equal([kpMid.held2, kpMid.kicks, kpMid.ti.clock], [true, kp1.kicks, kp1.ti.clock],
          'mid-READY (380 ms > 160 ms kickPrep): ball stays captive, zero early kick, play clock frozen');
        t.expect(kpMid.ti.kickPrep && Math.abs(kpMid.ti.kickPrep.left - kp1.ti.kickPrep.left) < 0.005,
          `kickPrep remaining stays frozen through READY: pre=${JSON.stringify(kp1.ti.kickPrep)}, mid=${JSON.stringify(kpMid.ti.kickPrep)}`);
        if (kp1.glow != null) t.expect(Math.abs(kpMid.glow - kp1.glow) < 0.02, `3D holeGlow frozen through READY: ${kp1.glow} vs ${kpMid.glow}`);
        await saveShot('ready-kickprep-mid');

        // Wait out READY + kick completion -> kicks once and clears holeGlow
        await t.page.waitForFunction((id) => {
          const s = window.__game.getState();
          return s.ready === 0 && !s.physics.balls.some((b) => b.id === id && b.held);
        }, kp1.b2, { timeout: 10000, polling: 'raf' });
        await t.waitFrames(2);
        const kpEnd = await t.page.evaluate(() => {
          const g = window.__game, s = g.getState(), ti = g.timingInfo();
          return { kicks: s.audio.played.filter((x) => x === 'kick').length, glow: ti.visual ? ti.visual.holeGlow.lock : null, kp: ti.kickPrep };
        });
        t.equal(kpEnd.kicks, kp1.kicks + 1, 'kickPrep finishes into exactly 1 kick after READY');
        if (kpEnd.glow != null) t.equal(kpEnd.glow, 0, 'holeGlow clears to 0 immediately after kick');
        t.equal(kpEnd.kp, null, 'kickPrep clears after kick');

        // 2. kickPrep interrupted at ~100 ms of READY by KeyZ flip -> immediate flip + single kick
        const kp2 = await setupKickPrep('full');
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(100);
        await t.page.keyboard.down('KeyZ');
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.ready === 0 && s.physics.flippers.find((f) => f.side === 'L').held;
        }, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForFunction((id) => !window.__game.getState().physics.balls.some((b) => b.id === id && b.held), kp2.b2, { timeout: 5000, polling: 'raf' });
        const kp2Kicks = (await t.state()).audio.played.filter((x) => x === 'kick').length;
        await t.page.keyboard.up('KeyZ');
        t.equal(kp2Kicks, kp2.kicks + 1, 'flip-interrupted READY applies flip immediately and finishes kickPrep into 1 kick');

        // 3. kickPrep under Reduced motion: steady glow (no rattle), frozen through READY, clears on single kick
        const kpR = await setupKickPrep('reduced');
        if (kpR.glow != null) t.expect(Math.abs(kpR.glow - 0.76) < 0.02, 'Reduced kickPrep holds steady 0.76 holeGlow: ' + kpR.glow);
        if (kpR.ball2) t.expect(Math.hypot(kpR.ball2.x - LOCK_HOLE.x, kpR.ball2.y - LOCK_HOLE.y) < 0.5, 'Reduced kickPrep has zero rattle');
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(350);
        const kpRMid = await t.page.evaluate(() => ({ ti: window.__game.timingInfo(), ready: window.__game.getState().ready }));
        if (kpR.glow != null) t.equal(kpRMid.ti.visual.holeGlow.lock, kpR.glow, 'Reduced steady holeGlow stays frozen through READY');
        await t.page.waitForFunction((id) => !window.__game.getState().physics.balls.some((b) => b.id === id && b.held), kpR.b2, { timeout: 10000, polling: 'raf' });
        await t.waitFrames(2);
        const kpREnd = await t.page.evaluate(() => ({ kicks: window.__game.getState().audio.played.filter((x) => x === 'kick').length, glow: window.__game.timingInfo().visual?.holeGlow.lock ?? null }));
        t.equal(kpREnd.kicks, kpR.kicks + 1, 'Reduced kickPrep finishes into 1 kick');
        if (kpREnd.glow != null) t.equal(kpREnd.glow, 0, 'Reduced holeGlow clears on kick');

        // 4. autoPull with a loose ball (Arlington multiball feed): Pause at alpha=0.5, rotate, Resume -> pose frozen through READY, single launch; Reduced skips decorative pull
        const setupAutoPull = async (motion = 'full') => {
          await t.page.setViewportSize(origVp);
          await t.game('applySettings', { tipsSeen: true, motion });
          await t.page.evaluate(() => { window.__game.readyMs = null; });
          await t.game('newGame', { seed: 5, balls: 3, difficulty: 'standard' });
          await t.game('pause');
          await t.game('act', 'placeBall', 250, 780, 0, 0);
          await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 999 } });
          await t.game('act', 'multiball', 'arlington');
          // First feed spawns at 0.50 s, autoPull (180 ms) starts at 0.72 s -> tick 94 (~0.783 s) is ~63 ms into draw
          await t.game('step', 94);
          await t.game('renderAlpha', 0.5);
          await t.page.keyboard.press('Escape');
          await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
          await t.waitFrames(2);
          return t.page.evaluate(() => {
            const g = window.__game, s = g.getState(), ti = g.timingInfo(), vi = g.visualInfo();
            return {
              ti,
              pull: vi ? vi.plungerVisPull : null,
              seat: g.drawnShooter(),
              plunges: s.audio.played.filter((x) => x === 'plunger').length,
            };
          });
        };
        const ap1 = await setupAutoPull('full');
        t.expect(ap1.ti.autoPull && ap1.pull > 3, 'full autoPull active (~60 ms in) with visible pull: ' + JSON.stringify({ autoPull: ap1.ti.autoPull, pull: ap1.pull }));
        await t.page.setViewportSize({ width: origVp.height, height: origVp.width });
        await t.waitFrames(2);
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction(() => window.__game.getState().ready > 0, null, { timeout: 5000, polling: 'raf' });
        await t.page.waitForTimeout(380);   // > 2x the 180 ms autoPull draw!
        const apMid = await t.page.evaluate(() => {
          const g = window.__game, s = g.getState(), vi = g.visualInfo();
          return { ready: s.ready, ti: g.timingInfo(), pull: vi ? vi.plungerVisPull : null, seat: g.drawnShooter(), plunges: s.audio.played.filter((x) => x === 'plunger').length };
        });
        t.expect(apMid.ready > 0, 'autoPull mid-READY still active: ' + apMid.ready);
        t.equal([apMid.pull, apMid.plunges, apMid.ti.alpha], [ap1.pull, ap1.plunges, 0.5],
          'autoPull plungerVisPull, alpha=0.5 pose, and plunger count stay frozen through Pause + rotate + READY');
        if (ap1.seat && apMid.seat) t.expect(Math.abs(apMid.seat.y - ap1.seat.y) < 0.05, `seated fed ball Y frozen through READY: ${ap1.seat.y} vs ${apMid.seat.y}`);
        await t.page.waitForFunction((p0) => {
          const s = window.__game.getState();
          return s.ready === 0 && s.audio.played.filter((x) => x === 'plunger').length > p0;
        }, ap1.plunges, { timeout: 10000, polling: 'raf' });
        // Reduced motion: zero decorative autoPull, single launch
        const apR = await setupAutoPull('reduced');
        t.equal([apR.ti.autoPull, apR.pull], [null, 0], 'Reduced motion suppresses decorative autoPull');
        await t.page.evaluate(() => { window.__game.resume(); });
        await t.page.click('#b-resume');
        await t.page.waitForFunction((p0) => {
          const s = window.__game.getState();
          return s.ready === 0 && s.audio.played.filter((x) => x === 'plunger').length > p0;
        }, apR.plunges, { timeout: 10000, polling: 'raf' });
      } finally {
        await t.page.setViewportSize(origVp).catch(() => {});
        await t.page.evaluate(() => {
          window.__game.applySettings({ motion: 'full' });
          window.__game.readyMs = null;
          window.__game.resume();
        }).catch(() => {});
      }
    },
  },
];
