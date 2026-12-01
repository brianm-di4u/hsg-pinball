// Pipeline wave 3, batch W3-B04: Multi-input ergonomics (W5-S5-04) and ARIA / screen-reader semantics (W5-S5-05).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b04', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t) => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
};

const finger = (page, type, id, x, y, others = [], tsOffset = 0) => page.evaluate(([type, id, x, y, others, tsOffset]) => {
  const el = document.querySelector('#table');
  const mk = (i, px, py) => new Touch({ identifier: i, target: el, clientX: px, clientY: py });
  const ch = mk(id, x, y);
  const all = [...others.map((o) => mk(o[0], o[1], o[2])), ...(type === 'touchend' ? [] : [ch])];
  const ev = new TouchEvent(type, { bubbles: true, cancelable: true, touches: all, targetTouches: all, changedTouches: [ch] });
  if (tsOffset) Object.defineProperty(ev, 'timeStamp', { value: ev.timeStamp + tsOffset });
  el.dispatchEvent(ev);
}, [type, id, x, y, others, tsOffset]);

const held = (s, side) => s.physics.flippers.find((f) => f.side === side).held;

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S5-04 (mobile touch, launch slop, disclosures, gamepad tabs/scroll)
  {
    name: 'W5-S5-04 touch ergonomics: upper-table single-tap L/U/R nudge strip, Frame-1 lower flip with >60 ms duplicate-flip guard, <=60 ms directional 2-finger chord releasing flipper, 20 px Launch cancel slop, touch Initials hint, collapsible Keyboard/Gamepad Help & Rebinding, and gamepad tab switching & .cols scrolling',
    viewports: ['mobile'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });

      // Zero permanent HUD or Settings nudge buttons (CD-WF5-03)
      t.equal(await t.page.locator('#side button, #table button').evaluateAll((bs) => bs.filter((b) => /nudge/i.test(b.id + ' ' + b.textContent + ' ' + (b.getAttribute('aria-label') || ''))).length), 0, 'zero permanent HUD nudge buttons (CD-WF5-03)');

      // 1. Upper-table single-tap L / U / R spatial nudge strip (top 28% of #table)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      const box = await t.page.locator('#table').boundingBox();
      const topY = box.y + box.height * 0.12;
      const botY = box.y + box.height * 0.78;

      const testStrip = async (fracX, label, checkVel) => {
        await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        const bob0 = (await t.state()).player.bob;
        const flips0 = (await t.state()).audio.played.filter((x) => x === 'flip').length;
        const px = box.x + box.width * fracX;
        await finger(t.page, 'touchstart', 10, px, topY, []);
        await finger(t.page, 'touchend', 10, px, topY, []);
        await t.game('step', 2);
        const s = await t.state();
        const b = s.physics.balls[0];
        t.expect(s.player.bob > bob0 + 0.4, label + ': upper-table tap counts a nudge (bob ' + s.player.bob + ')');
        t.expect(checkVel(b), label + ': ball impulse matches direction (vx=' + b.vx.toFixed(1) + ', vy=' + b.vy.toFixed(1) + ')');
        t.equal([held(s, 'L'), held(s, 'R')], [false, false], label + ': upper strip never lifts flippers');
        t.equal(s.audio.played.filter((x) => x === 'flip').length, flips0, label + ': zero flip audio');
      };
      await testStrip(0.16, 'upper-left strip (nudgeL)', (b) => b.vx > 40);
      await testStrip(0.50, 'upper-center strip (nudgeU)', (b) => b.vy < -40);
      await testStrip(0.84, 'upper-right strip (nudgeR)', (b) => b.vx < -40);

      // 2. Lower-table Frame-1 zero-delay flip + >60 ms duplicate-flip guard
      await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false }, features: { spa: [1, 0, 0] } });
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      const flipsBefore = (await t.state()).audio.played.filter((x) => x === 'flip').length;
      const f1 = [1, box.x + box.width * 0.22, botY];
      const f2 = [2, box.x + box.width * 0.30, botY];
      await finger(t.page, 'touchstart', f1[0], f1[1], f1[2], []);
      await t.game('step', 15);
      let s = await t.state();
      t.equal(held(s, 'L'), true, 'Frame-1 lower-left touch holds left flipper immediately');
      t.equal(s.features.spa.join(''), '001', 'first left touch rotates S-P-A once');
      t.equal(s.audio.played.filter((x) => x === 'flip').length, flipsBefore + 1, 'first left touch plays flip SFX once');

      // Second same-side finger >60 ms later (+140 ms): no duplicate flip, no lane shift, no extra flip SFX, no nudge
      await finger(t.page, 'touchstart', f2[0], f2[1], f2[2], [f1], 140);
      await t.game('step', 15);
      s = await t.state();
      t.equal([held(s, 'L'), s.player.bob, s.features.spa.join('')], [true, 0, '001'], '>60 ms 2nd same-side finger holds without duplicate flip, lane shift, or nudge');
      t.equal(s.audio.played.filter((x) => x === 'flip').length, flipsBefore + 1, '>60 ms 2nd finger emits zero duplicate flip SFX');
      await finger(t.page, 'touchend', f1[0], f1[1], f1[2], [f2]);
      await t.game('step', 15);
      t.equal(held(await t.state(), 'L'), true, 'lifting finger 1 while finger 2 stays down keeps flipper held');
      await finger(t.page, 'touchend', f2[0], f2[1], f2[2], []);
      await t.game('step', 15);
      t.equal(held(await t.state(), 'L'), false, 'lifting finger 2 releases flipper cleanly');

      // 3. <=60 ms same-side 2-finger chord immediately releases that side's flipper and fires directional nudgeL / nudgeR
      const testChord = async (side, x1, x2, checkVel) => {
        await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        const a = [3, box.x + box.width * x1, botY], b = [4, box.x + box.width * x2, botY];
        await finger(t.page, 'touchstart', a[0], a[1], a[2], []);
        await finger(t.page, 'touchstart', b[0], b[1], b[2], [a], 20);
        await t.game('step', 15);
        const st = await t.state();
        t.equal(held(st, side), false, side + ' <=60 ms 2-finger chord immediately releases flipper');
        t.expect(st.player.bob > 0.4, side + ' chord counts nudge (bob ' + st.player.bob + ')');
        t.expect(checkVel(st.physics.balls[0]), side + ' chord fires directional nudge (vx=' + st.physics.balls[0].vx.toFixed(1) + ')');
        await finger(t.page, 'touchend', a[0], a[1], a[2], [b]);
        await finger(t.page, 'touchend', b[0], b[1], b[2], []);
        await t.game('step', 15);
      };
      await testChord('L', 0.20, 0.30, (b) => b.vx > 40);
      await testChord('R', 0.72, 0.84, (b) => b.vx < -40);

      // 4. 20 px drag-cancel slop around #b-launch
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      const lb = await t.page.locator('#b-launch').boundingBox();
      await t.page.evaluate(([cx, cy]) => {
        const b = document.getElementById('b-launch');
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
      }, [lb.x + lb.width / 2, lb.y + lb.height / 2]);
      await t.game('step', 25);
      // Drift 12 px outside right edge (within 20 px slop) -> still holding
      await t.page.evaluate(([x, y]) => {
        const b = document.getElementById('b-launch');
        b.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
      }, [lb.x + lb.width + 12, lb.y + lb.height / 2]);
      await t.game('step', 10);
      s = await t.state();
      t.expect(s.physics.plunger.holding && s.physics.plunger.pull > 3, '12 px drift outside #b-launch stays within 20 px slop (pull ' + s.physics.plunger.pull.toFixed(1) + ')');
      // Drift 26 px outside right edge (past 20 px slop) -> cancels plunger
      await t.page.evaluate(([x, y]) => {
        const b = document.getElementById('b-launch');
        b.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
      }, [lb.x + lb.width + 26, lb.y + lb.height / 2]);
      await t.game('step', 5);
      s = await t.state();
      t.equal([s.physics.plunger.holding, s.physics.plunger.pull], [false, 0], '26 px drift outside #b-launch cancels pull cleanly');

      // 4b. Touch Initials Entry hint copy (screens.js:683)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('setState', { player: { ball: 3, score: 9000000 }, ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForSelector('#e-hint');
      t.equal((await t.page.locator('#e-hint').textContent()).trim(), 'Tap ▲ and ▼ to pick each letter · tap OK to save', 'touch Initials Entry hint matches W5-S5-04 copy');

      // 5. Collapsible Keyboard controls in Settings on mobile (coarse pointer)
      await t.game('scene', 'settings');
      await t.page.waitForSelector('#s-keys-wrap');
      const sumBox = await t.page.locator('#s-keys-wrap > summary').boundingBox();
      t.expect(sumBox && sumBox.height >= 44, 'Settings Keyboard disclosure summary is >= 44 px tall: ' + (sumBox && sumBox.height));
      t.equal(await t.page.locator('#s-keys-wrap').evaluate((d) => d.open), false, 'Settings Keyboard disclosure starts collapsed on touch');
      await t.page.click('#s-keys-wrap > summary');
      t.equal(await t.page.locator('#s-keys-wrap').evaluate((d) => d.open), true, 'clicking disclosure opens Key Rebinding on coarse-pointer hybrid device');
      t.equal(await t.page.locator('.keybtn').count(), 6, 'all 6 rebindable key buttons are exposed');
      await t.page.click('.keybtn[data-act="flipL"]');
      await t.page.keyboard.press('KeyA');
      t.equal((await t.page.locator('.keybtn[data-act="flipL"]').textContent()).trim(), 'A', 'rebind works inside mobile Settings disclosure');
      await shot(t, 'w5-s5-04-settings-keys');
      const setContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(setContrast.fails.length, 0, 'mobile Settings with open Keyboard disclosure passes WCAG contrast: ' + JSON.stringify(setContrast.fails.slice(0, 3)));
      await t.page.click('#s-keys-reset');
      await t.page.click('#b-back');

      // 6. Collapsible Keyboard, mouse & gamepad in Help on mobile + Gamepad role=tab Left/Right & LB/RB/right-stick .cols scrolling
      await t.game('scene', 'help');
      await t.page.waitForSelector('#h-kb-wrap');
      t.equal(await t.page.locator('#h-kb-wrap').evaluate((d) => d.open), false, 'Help Keyboard/Gamepad disclosure starts collapsed on touch');
      await t.page.click('#h-kb-wrap > summary');
      t.equal(await t.page.locator('#h-kb-wrap').evaluate((d) => d.open), true, 'Help Keyboard/Gamepad disclosure expands cleanly');
      t.expect(/Gamepad/.test(await t.page.locator('#h-kb-wrap').textContent()), 'expanded Help disclosure includes Gamepad instructions');
      await shot(t, 'w5-s5-04-help-kb');
      const helpContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(helpContrast.fails.length, 0, 'mobile Help with open Keyboard/Gamepad disclosure passes WCAG contrast: ' + JSON.stringify(helpContrast.fails.slice(0, 3)));
      await t.page.click('#h-kb-wrap > summary');

      // Gamepad tab switching (Left/Right on role=tab) and .cols scrolling (RB / LB / right-stick)
      const padPress = async (i) => {
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = true; }, i);
        await t.waitFrames(3);
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = false; }, i);
        await t.waitFrames(3);
      };
      await t.page.focus('#ht-a');
      await padPress(15);   // D-pad Right -> switches from Controls (#ht-a) to Table and modes (#ht-b)
      t.equal(await t.page.evaluate(() => [document.activeElement && document.activeElement.id, document.getElementById('ht-b').getAttribute('aria-selected')]), ['ht-b', 'true'], 'Gamepad Right on role=tab activates and focuses #ht-b');
      await padPress(14);   // D-pad Left -> switches back to #ht-a
      t.equal(await t.page.evaluate(() => [document.activeElement && document.activeElement.id, document.getElementById('ht-a').getAttribute('aria-selected')]), ['ht-a', 'true'], 'Gamepad Left on role=tab switches back to #ht-a');

      // Switch to long #ht-b tab and scroll .cols via RB, LB, and right stick (axes[3])
      await padPress(15);
      const scrollTop = () => t.page.evaluate(() => document.querySelector('#screens .cols').scrollTop);
      t.equal(await scrollTop(), 0, 'starts at top of #ht-b');
      await padPress(5);    // RB scrolls down
      const afterRb = await scrollTop();
      t.expect(afterRb > 50, 'Gamepad RB scrolls .cols down: ' + afterRb);
      await padPress(4);    // LB scrolls back up
      t.expect((await scrollTop()) < afterRb, 'Gamepad LB scrolls .cols up: ' + (await scrollTop()));
      await t.page.evaluate(() => { window.__pad.axes[3] = 0.85; });
      await t.waitFrames(8);
      await t.page.evaluate(() => { window.__pad.axes[3] = 0; });
      t.expect((await scrollTop()) > 40, 'Gamepad right stick scrolls .cols smoothly: ' + (await scrollTop()));
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S5-04 (desktop mouse nudge, live app.touch, gamepad zero-lag, hair-triggers, stick hysteresis)
  {
    name: 'W5-S5-04 desktop ergonomics: middle-click and upper-table mouse nudge, live dynamic app.touch on hybrid devices, zero-lag pollPad ordering, analog >0.12 hair-triggers, and 0.60/0.35 stick Schmitt hysteresis',
    viewports: ['desktop'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });

      // 1. Upper-table mouse nudge (L/U/R) and middle-click mouse nudge
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } });
      const box = await t.page.locator('#table').boundingBox();
      const mouseNudge = async (x, y, button, label, checkVel) => {
        await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
        await t.game('act', 'placeBall', 250, 500, 0, 0);
        await t.page.evaluate(([cx, cy, btn]) => {
          const el = document.getElementById('table');
          el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, pointerType: 'mouse', button: btn, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
          el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 12, pointerType: 'mouse', button: btn, clientX: cx, clientY: cy, bubbles: true }));
        }, [x, y, button]);
        await t.game('step', 2);
        const s = await t.state(), b = s.physics.balls[0];
        t.expect(s.player.bob > 0.4, label + ': counts nudge (bob ' + s.player.bob + ')');
        t.expect(checkVel(b), label + ': ball velocity matches (vx=' + b.vx.toFixed(1) + ', vy=' + b.vy.toFixed(1) + ')');
        t.equal([held(s, 'L'), held(s, 'R')], [false, false], label + ': flippers stay down');
      };
      await mouseNudge(box.x + box.width * 0.16, box.y + box.height * 0.12, 0, 'mouse upper-left (nudgeL)', (b) => b.vx > 40);
      await mouseNudge(box.x + box.width * 0.50, box.y + box.height * 0.12, 0, 'mouse upper-center (nudgeU)', (b) => b.vy < -40);
      await mouseNudge(box.x + box.width * 0.84, box.y + box.height * 0.12, 0, 'mouse upper-right (nudgeR)', (b) => b.vx < -40);
      await mouseNudge(box.x + box.width * 0.25, box.y + box.height * 0.78, 1, 'mouse middle-click (nudgeU)', (b) => b.vy < -40);

      // 2. Gamepad zero-lag: pollPad(ts) runs AFTER lastNow = ts so a press polled on frame N executes on frame N (zero +1-frame lag)
      await t.game('resume');
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'clearBalls');   // live unpaused loop with no ball draining
      const sameFrame = await t.page.evaluate(async () => {
        const raf = () => new Promise((r) => requestAnimationFrame(r));
        await raf();
        // Wait for a fresh frame boundary, then press LB; the VERY NEXT rAF runs frame(ts) -> pollPad(ts) -> step -> render
        let hits = 0;
        for (let k = 0; k < 6; k++) {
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
      t.equal(sameFrame, 6, 'gamepad flip executes on the exact frame it is polled (6/6 zero +1-frame lag, got ' + sameFrame + ')');

      // 3. Analog hair-triggers (buttons[6/7].value > 0.12 with pressed=false)
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0.08; window.__pad.buttons[6].pressed = false; });
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), false, 'LT value 0.08 below 0.12 threshold does not flip');
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0.18; });
      await t.waitFrames(3);
      t.equal(held(await t.state(), 'L'), true, 'LT value 0.18 (>0.12 hair-trigger) flips left flipper');
      await t.page.evaluate(() => { window.__pad.buttons[6].value = 0; window.__pad.buttons[7].value = 0.2; });
      await t.waitFrames(3);
      t.equal([held(await t.state(), 'L'), held(await t.state(), 'R')], [false, true], 'RT value 0.20 (>0.12 hair-trigger) flips right flipper');
      await t.page.evaluate(() => { window.__pad.buttons[7].value = 0; });
      await t.waitFrames(3);

      // 4. Schmitt stick hysteresis (0.60 engage / 0.35 release) prevents chatter nudges
      await t.game('pause');
      await t.game('setState', { player: { bob: 0, warnings: 0, tilted: false } });
      await t.page.evaluate(() => { window.__pad.axes[0] = -0.65; });
      await t.waitFrames(3);
      const bob1 = (await t.state()).player.bob;
      t.expect(bob1 > 0.4, 'stick at -0.65 (>=0.60) fires first nudge (bob ' + bob1 + ')');
      // Hover inside hysteresis band (0.40..0.58) and bounce back up to 0.65 -> must NOT re-trigger
      for (const v of [-0.50, -0.40, -0.65, -0.45, -0.65]) {
        await t.page.evaluate((x) => { window.__pad.axes[0] = x; }, v);
        await t.waitFrames(2);
      }
      const stHeld = await t.state();
      t.equal([stHeld.player.bob, stHeld.player.warnings], [bob1, 0], 'stick hovering above 0.35 never chatters a second nudge');
      // Drop below 0.35 (-0.20), then push past 0.60 (-0.65) -> fires second nudge cleanly
      await t.page.evaluate(() => { window.__pad.axes[0] = -0.20; });
      await t.waitFrames(2);
      await t.page.evaluate(() => { window.__pad.axes[0] = -0.65; });
      await t.waitFrames(3);
      const bob2 = (await t.state()).player.bob;
      t.expect(bob2 > bob1 + 0.4, 'after releasing below 0.35, pushing past 0.60 fires second nudge (' + bob1 + ' -> ' + bob2 + ')');
      await t.page.evaluate(() => { window.__pad.axes[0] = 0; });
      await t.waitFrames(2);

      // 5. Dynamic app.touch on hybrid devices (not frozen at boot)
      await t.page.evaluate(() => {
        const orig = window.matchMedia.bind(window);
        window.__origMM = orig;
        window.__forceCoarse = true;
        window.matchMedia = (q) => (q === '(pointer: coarse)' ? { matches: window.__forceCoarse, media: q, addEventListener() {}, removeEventListener() {} } : orig(q));
      });
      await t.game('scene', 'settings');
      t.equal(await t.page.locator('#s-keys-wrap').count(), 1, 'live coarse pointer switch renders collapsible Settings keyboard disclosure without reload');
      await t.page.evaluate(() => { window.__forceCoarse = false; });
      await t.game('scene', 'settings');
      t.equal(await t.page.locator('#s-keys-wrap').count(), 0, 'switching back to fine pointer restores desktop Keys section directly');
      await t.page.evaluate(() => { window.matchMedia = window.__origMM; });
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S5-05 (ARIA & screen-reader semantics)
  {
    name: 'W5-S5-05 ARIA & screen-reader semantics: #gl aria-hidden, prioritized & flushed #live queue, Settings slider outputs/aria-valuetext and #s-diff-hint aria-describedby, High Scores sr-only thead, unified mobile #hp-b tabpanel (no desktop tabpanel role), Records progressbar and calendar sr-only spans, and >=6 s confirmOn with blur/Esc disarm, .armed styling, and #live announcement',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });

      // 1. #gl canvas is aria-hidden="true" with no aria-label (relying on <main id="table">)
      const glAria = await t.page.evaluate(() => {
        const gl = document.getElementById('gl'), tbl = document.getElementById('table');
        return { glHidden: gl.getAttribute('aria-hidden'), glLabel: gl.getAttribute('aria-label'), tblLabel: tbl.getAttribute('aria-label'), tblDesc: tbl.getAttribute('aria-describedby') };
      });
      t.equal(glAria, { glHidden: 'true', glLabel: null, tblLabel: 'Pinball table', tblDesc: 'table-help' }, '#gl is aria-hidden="true" while <main id="table"> carries table ARIA');

      // 2. Prioritized #live queue: routine callouts cap to latest-wins, urgent/priority jump ahead, tilt/pause/quit/start flush queue & timer
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 2);   // routes Ball 1 dmd + serve, arming liveTimer
      // Emit 5 rapid routine bathhouse hits (prio 1) -> must collapse to strictly 1 latest-wins routine entry (OZARK)
      for (const sw of ['bhSuperior', 'bhHale', 'bhMaurice', 'bhFordyce', 'bhOzark']) {
        await t.game('act', 'switch', sw, 'target');
        await t.game('step', 1);
      }
      let ls = await t.game('liveState');
      const routines = ls.pending.filter((q) => q.kind === 'routine');
      t.equal(routines.length, 1, '5 rapid routine callouts collapse to 1 latest-wins pending routine entry: ' + JSON.stringify(ls.pending));
      t.expect(/OZARK/.test(routines[0].text), 'latest-wins routine entry keeps latest hit (OZARK): ' + routines[0].text);

      // Priority warning (DANGER) drops stale routine callout and jumps to front
      await t.game('setState', { player: { bob: 1.5, warnings: 0, tilted: false } });
      await t.game('act', 'nudge', 'up');
      await t.game('step', 1);
      ls = await t.game('liveState');
      t.equal(ls.pending.filter((q) => q.kind === 'routine').length, 0, 'urgent warning drops stale routine callout');
      t.expect(ls.pending[0] && /DANGER|LAST WARNING/.test(ls.pending[0].text), 'warning jumps to front of liveQ: ' + JSON.stringify(ls.pending));

      // TILT flushes queue & speaks TILT immediately
      for (let i = 0; i < 6 && !(await t.state()).player.tilted; i++) { await t.game('act', 'nudge', 'up'); await t.game('step', 1); }
      ls = await t.game('liveState');
      t.expect(/^TILT/.test(ls.text) && ls.pending.length === 0, 'TILT flushes stale queue and speaks immediately: ' + JSON.stringify(ls));

      // Pause flushes pending liveQ & clears liveTimer
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 2);
      await t.game('act', 'switch', 'bhHale', 'target');
      await t.game('step', 1);
      t.expect((await t.game('liveState')).pending.length >= 1, 'queue populated before pause');
      await t.game('scene', 'pause');
      ls = await t.game('liveState');
      t.equal([ls.pending.length, ls.active], [0, false], 'pause() flushes liveQ and clears liveTimer');

      // 3. confirmOn: >=6 s timeout, .armed warning styling, #live announcement, Escape disarm without closing Pause, and blur disarm
      const confirmCheck = await t.page.evaluate(() => {
        const origST = window.setTimeout;
        const delays = [];
        window.setTimeout = (fn, ms, ...a) => { delays.push(ms); return origST.call(window, fn, ms, ...a); };
        try {
          const q = document.getElementById('b-quit');
          q.focus();
          q.click();
          return {
            armed: q.classList.contains('armed'),
            text: q.textContent.trim(),
            live: document.getElementById('live').textContent.trim(),
            delays,
          };
        } finally {
          window.setTimeout = origST;
        }
      });
      t.equal(confirmCheck.armed, true, '#b-quit adds .armed warning class on first click');
      t.expect(confirmCheck.delays.some((d) => d >= 6000), 'confirmOn timeout is >= 6000 ms: ' + JSON.stringify(confirmCheck.delays));
      t.equal(confirmCheck.live, confirmCheck.text, 'confirmOn announces armed prompt via #live');
      const armedContrast = await t.contrastReport({ selector: '#screens' });
      t.equal(armedContrast.fails.length, 0, 'Pause with armed coral .btn.armed passes WCAG contrast: ' + JSON.stringify(armedContrast.fails.slice(0, 3)));
      await shot(t, 'w5-s5-05-pause-armed');

      // Pressing Escape disarms #b-quit WITHOUT closing Pause and announces Cancelled
      await t.page.keyboard.press('Escape');
      await t.waitFrames(2);
      const afterEsc = await t.page.evaluate(() => ({
        screen: window.__game.getState().screen,
        armed: document.getElementById('b-quit').classList.contains('armed'),
        text: document.getElementById('b-quit').textContent.trim(),
        live: document.getElementById('live').textContent.trim(),
      }));
      t.equal(afterEsc, { screen: 'pause', armed: false, text: 'Quit to title', live: 'Cancelled' }, 'Escape disarms confirmOn without closing Pause');

      // Blur disarms #b-quit cleanly
      await t.page.click('#b-quit');
      t.equal(await t.page.locator('#b-quit').evaluate((n) => n.classList.contains('armed')), true, '#b-quit re-armed');
      await t.page.focus('#b-resume');
      t.equal(await t.page.locator('#b-quit').evaluate((n) => [n.classList.contains('armed'), n.textContent.trim()]), [false, 'Quit to title'], 'blur disarms confirmOn cleanly');

      // Quit flushes liveQ
      await t.page.click('#b-quit');
      await t.page.click('#b-quit');
      await t.waitFrames(2);
      t.equal((await t.state()).screen, 'title', 'confirmed Quit returns to Title');
      ls = await t.game('liveState');
      t.equal([ls.pending.length, ls.active], [0, false], 'quit() flushes liveQ and clears liveTimer');

      // 4. Settings: slider % <output> + aria-valuetext + #s-difficulty aria-describedby="s-diff-hint" aria-live="polite"
      await t.game('scene', 'settings');
      const setAria = await t.page.evaluate(() => ({
        diffDesc: document.getElementById('s-difficulty').getAttribute('aria-describedby'),
        diffLive: document.getElementById('s-diff-hint').getAttribute('aria-live'),
        vol: [document.getElementById('s-vol').getAttribute('aria-valuetext'), document.getElementById('s-vol-out').textContent.trim()],
      }));
      t.equal(setAria, { diffDesc: 's-diff-hint', diffLive: 'polite', vol: ['80%', '80%'] }, 'Settings links #s-diff-hint aria-describedby/aria-live and slider % output/aria-valuetext');

      // 5. High Scores: <thead class="sr-only"> column headers
      await t.game('scene', 'scores');
      const ths = await t.page.evaluate(() => [...document.querySelectorAll('.scores thead.sr-only th[scope="col"]')].map((n) => n.textContent.trim()));
      t.equal(ths, ['Rank', 'Initials', 'Score'], 'High scores table exposes <thead class="sr-only"> column headers');

      // 6. Help: unified single #hp-b tabpanel on mobile (containing BOTH The table & Modes/Scoring), and zero role="tabpanel" on desktop when .help-tabs is hidden
      await t.game('scene', 'help');
      const helpAria = await t.page.evaluate(() => ({
        hpBCount: document.querySelectorAll('.hp-b').length,
        hasTableInHpB: !!document.querySelector('#hp-b .hp-b-table h3') && document.querySelector('#hp-b .hp-b-table h3').textContent.trim() === 'The table',
        hasModesInHpB: !!document.querySelector('#hp-b .hp-b-modes #help-scoring'),
        tabpanels: [...document.querySelectorAll('#screens [role="tabpanel"]')].map((n) => n.id),
      }));
      t.equal([helpAria.hpBCount, helpAria.hasTableInHpB, helpAria.hasModesInHpB], [1, true, true], 'The table and Modes/Scoring live inside ONE #hp-b wrapper');
      if (t.viewport === 'mobile') {
        t.equal(helpAria.tabpanels, ['hp-a', 'hp-b'], 'mobile Help sets role="tabpanel" on #hp-a and unified #hp-b');
        await t.page.click('#ht-b');
        t.equal(await t.page.locator('#hp-b .hp-b-table').isVisible(), true, 'mobile Table and modes tab shows The table inside #hp-b');
        t.equal(await t.page.locator('#hp-b #help-scoring').isVisible(), true, 'mobile Table and modes tab shows Scoring inside #hp-b');
        await shot(t, 'w5-s5-05-help-tab-b');
      } else {
        t.equal(helpAria.tabpanels, [], 'desktop Help removes role="tabpanel" when .help-tabs is hidden');
        t.equal(await t.page.locator('#hp-b .hp-b-table').isVisible(), true, 'desktop Help shows The table');
        t.equal(await t.page.locator('#hp-b #help-scoring').isVisible(), true, 'desktop Help shows Scoring');
        await shot(t, 'w5-s5-05-help-desktop');
      }
      await t.checkLayout({ allowScrollY: true });

      // 7. Records: role="progressbar" on .bar and .sr-only spans (no li[aria-label]) on .cal
      await t.game('scene', 'records');
      const recAria = await t.page.evaluate(() => {
        const bar = document.querySelector('.records-screen .bar');
        const calLis = [...document.querySelectorAll('.cal li')];
        return {
          barRole: bar.getAttribute('role'),
          barMin: bar.getAttribute('aria-valuemin'),
          barMax: bar.getAttribute('aria-valuemax'),
          barNow: Number(bar.getAttribute('aria-valuenow')),
          liWithAriaLabel: calLis.filter((li) => li.hasAttribute('aria-label')).length,
          liWithSrOnly: calLis.filter((li) => { const s = li.querySelector('.sr-only'); return s && s.textContent.trim().length > 5; }).length,
        };
      });
      t.equal([recAria.barRole, recAria.barMin, recAria.barMax], ['progressbar', '0', '100'], 'rank meter uses role="progressbar" with min/max');
      t.expect(Number.isFinite(recAria.barNow) && recAria.barNow >= 0 && recAria.barNow <= 100, 'rank meter has numeric aria-valuenow: ' + recAria.barNow);
      t.equal([recAria.liWithAriaLabel, recAria.liWithSrOnly], [0, 28], 'all 28 calendar cells replace li[aria-label] with .sr-only spans');
      await shot(t, 'w5-s5-05-records');
      await t.checkLayout({ allowScrollY: true });
    },
  },
];
