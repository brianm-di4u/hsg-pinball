// Dec 12 Wave 3, Batch W3-B03: WF-4 state_machine_feel
//   - W4-P-N03 (pin4-rebind-held-release): cross-tab binding changes during active holds reconcile cleanly without stuck keys, wrong-side actions, exceptions, unattended shots, or aborted pause cleanup
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { BALL_R, TICK } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel } from '../src/js/sim/rules.js';
import { createInput, applyKeys, KEYS } from '../src/js/ui/input.js';

const T = compileTable(spec);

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
];
