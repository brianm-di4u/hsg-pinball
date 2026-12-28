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
];
