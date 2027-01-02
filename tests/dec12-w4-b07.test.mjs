// Pipeline wave 4 (dec12), batch W4-B07 (WF-3 tech_art_pipeline):
// W3-S4-08 (CD-WF3-10 / quiet-handoff, pin-w3-pull-handoff):
// Make the final 3D swap wait for a genuine lull via a dedicated handoff guard in src/js/main.js buildAndSwap.
// Never conflate shooter-pocket occupancy (y < 150) or a 30 s wait expiration with inactivity.
// Reject manual hold (including touch hold at y79.5), automatic feed/draw, plunger velocity, cancel glide,
// rebound, departure, and loose/held balls; permit demo, pause, and safe boundaries; recheck synchronously
// right before revealing 3D; yield and reschedule on timeout; cancel stale work and dispose abandoned
// candidates once on context loss, replacement, or flat selection during active deferral.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(GAME, ...p), 'utf8');

const countGL = () => {
  const P = WebGL2RenderingContext.prototype, live = (window.__live = {}), made = (window.__made = {});
  for (const k of ['Framebuffer', 'Texture', 'Renderbuffer', 'Buffer', 'Program', 'VertexArray']) {
    const make = P['create' + k], del = P['delete' + k], set = (live[k] = new Set()); made[k] = 0;
    P['create' + k] = function (...a) { const o = make.apply(this, a); if (this.canvas.id === 'gl') { set.add(o); made[k]++; } return o; };
    P['delete' + k] = function (o) { set.delete(o); return del.call(this, o); };
  }
};
const liveGL = (t) => t.page.evaluate(() => Object.fromEntries(Object.entries(window.__live || {}).map(([k, s]) => [k, s.size])));
const totalGL = (o) => Object.values(o).reduce((a, b) => a + b, 0);

const stateDigest = (s) => JSON.stringify({
  scene: s.scene,
  ball: s.player.ball,
  ballsPerGame: s.player.ballsPerGame,
  score: s.player.score,
  row: s.features.row,
  locks: s.features.locks,
  balls: s.physics.balls.map((b) => [b.id, Math.round(b.x), Math.round(b.y), b.layer, !!b.held]),
});

const litPixels = (t) => t.page.evaluate(() => {
  const c = document.getElementById('gl'), g = document.createElement('canvas');
  g.width = 64; g.height = 96;
  const x = g.getContext('2d'); x.drawImage(c, 0, 0, 64, 96);
  const d = x.getImageData(0, 0, 64, 96).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
  return sum;
});

const projOf = (t, x = 261, y = 550) => t.page.evaluate(([px, py]) => {
  const p = window.__game.viewScreen(px, py, 0);
  return [+p[0].toFixed(2), +p[1].toFixed(2)];
}, [x, y]);

const sameProj = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;

// Reload with models.js held until we install handoffWaitMs + handoffHold, then let 3D build & warm on quiet Title
// and pause right at the final handoff stage (after v3.warm(), before showing 3D).
async function bootToWarmedHold(t, waitMs = 100) {
  await t.page.unroute(/\/assets\/models\.js$/).catch(() => {});
  let releaseModels;
  const modelsGate = new Promise((r) => { releaseModels = r; });
  await t.page.route(/\/assets\/models\.js$/, async (route) => {
    await modelsGate;
    await route.continue().catch(() => {});
  });
  const cdp = await t.page.context().newCDPSession(t.page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await t.page.evaluate(() => {
    localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: 'auto', motion: 'full', tipsSeen: true }));
  });
  await t.page.reload({ waitUntil: 'commit' });
  await t.page.waitForFunction(() => window.__titleMs != null && !!window.__game, null, { timeout: 12000 });
  const hasHooks = await t.page.evaluate((ms) => {
    if (typeof window.__game.handoffInfo !== 'function') return false;
    window.__game.handoffWaitMs = ms;
    window.__game.handoffHold = () => new Promise((res) => { window.__releaseHandoff = res; });
    return true;
  }, waitMs);
  releaseModels();
  await t.page.unroute(/\/assets\/models\.js$/).catch(() => {});
  if (!hasHooks) return false;
  await t.page.waitForFunction(() => window.__game.handoffInfo().phase === 'hold', null, { timeout: 30000 });
  await t.page.evaluate(() => { window.__game.handoffHold = null; });
  return true;
}

const releaseWarmed = (t) => t.page.evaluate(() => {
  const fn = window.__releaseHandoff;
  window.__releaseHandoff = null;
  if (fn) fn();
});

const startLaunchHold = (t, ptrId = 51) => t.page.evaluate((pid) => {
  const b = document.getElementById('b-launch');
  const r = b.getBoundingClientRect();
  b.dispatchEvent(new PointerEvent('pointerdown', {
    pointerId: pid,
    pointerType: 'touch',
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
    bubbles: true,
    cancelable: true,
  }));
}, ptrId);

const cancelLaunchHold = (t, ptrId = 51) => t.page.evaluate((pid) => {
  const b = document.getElementById('b-launch');
  const r = b.getBoundingClientRect();
  b.dispatchEvent(new PointerEvent('pointermove', {
    pointerId: pid,
    pointerType: 'touch',
    clientX: r.left - 80,
    clientY: r.top - 80,
    bubbles: true,
    cancelable: true,
  }));
}, ptrId);

const releaseLaunchHold = (t, ptrId = 51) => t.page.evaluate((pid) => {
  const b = document.getElementById('b-launch');
  const r = b.getBoundingClientRect();
  b.dispatchEvent(new PointerEvent('pointerup', {
    pointerId: pid,
    pointerType: 'touch',
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
    bubbles: true,
    cancelable: true,
  }));
}, ptrId);

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-S4-08 (Node)
  {
    name: 'W3-S4-08 (CD-WF3-10) node: dedicated canHandoff3D guard replaces 150 mm pocket & timeout exit, reschedules on timeout, disposes abandoned candidates once, and preserves async-only view3d import',
    node: true,
    async run(t) {
      const mainSrc = read('src', 'js', 'main.js');
      const v3Src = read('src', 'js', 'gfx', 'view3d.js');

      t.expect(/function canHandoff3D\(\)/.test(mainSrc), 'src/js/main.js defines dedicated canHandoff3D() guard');
      t.expect(!/const quietTable\s*=\s*\(\)\s*=>[^\n]*b\.x\s*>\s*480\s*&&\s*b\.y\s*<\s*150/.test(mainSrc),
        'CD-WF3-10: old 150 mm shooter-pocket quietTable predicate removed');
      t.expect(!/async function whenQuiet\(maxMs = 30000\)\s*\{\s*const t0 = performance\.now\(\);\s*while \(!quietTable\(\) && performance\.now\(\) - t0 < maxMs\)/.test(mainSrc),
        'CD-WF3-10: old bare 30 s timeout-returning whenQuiet loop removed');
      t.expect(/timeout-reschedule/.test(mainSrc) && /function waitQuiet\(/.test(mainSrc),
        'waitQuiet yields and reschedules on expiration without granting permission');
      t.expect(/function disposeCandidate\(/.test(mainSrc) && /function cancelHandoff\(/.test(mainSrc),
        'cancellable handoff and single-disposal candidate helper exist');
      t.expect(/handoffInfo\(\)/.test(mainSrc) && /handoffWaitMs/.test(mainSrc),
        'diagnostic handoffInfo() and handoffWaitMs hooks exposed on window.__game');

      // Synchronous final recheck inside buildAndSwap right before revealing 3D
      const bsIdx = mainSrc.indexOf('async function buildAndSwap(');
      const bsEnd = mainSrc.indexOf('\nlet drawnWidth', bsIdx);
      const bsBody = mainSrc.slice(bsIdx, bsEnd);
      t.expect(bsIdx > 0 && bsBody.includes('canHandoff3D()'), 'buildAndSwap enforces canHandoff3D() before commit');
      const showIdx = bsBody.indexOf("document.body.dataset.view = '3d'");
      const recheckIdx = bsBody.lastIndexOf('canHandoff3D()', showIdx);
      t.expect(showIdx > 0 && recheckIdx > 0 && showIdx - recheckIdx < 900,
        'buildAndSwap rechecks canHandoff3D() synchronously right before showing 3D');

      // view3d.js checks shouldAbort in step & warm() and guards dispose() against double disposal
      t.expect(/async warm\(\)[\s\S]{0,1600}shouldAbort && shouldAbort\(\)/.test(v3Src),
        'view3d.js warm() honors shouldAbort across compile and render chunks');
      t.expect(/let disposed = false;/.test(v3Src) && /dispose\(\)\s*\{\s*if \(disposed\) return;\s*disposed = true;/.test(v3Src),
        'view3d.js dispose() is idempotent (disposes abandoned resources at most once)');

      // Keep lazy-deflate compression on view3d.js intact (Ruling 110 / W3-S4-02)
      const v3Import = /import\s*\{([^}]+)\}\s*from\s*'\.\/gfx\/view3d\.js'/.exec(mainSrc);
      t.expect(v3Import && v3Import[1].trim() === 'createView3D',
        `main.js still imports only async createView3D from view3d.js (got: ${v3Import ? v3Import[1].trim() : 'none'})`);
    },
  },

  // ---------------------------------------------------------------------------------------------- W3-S4-08 (quiet-handoff)
  {
    name: 'W3-S4-08 (quiet-handoff) browser: delayed final readiness with loose ball, held flipper, and running clock stays 2D across successive wait expirations, upgrades once at safe pause/park, and cancels cleanly on 2D choice or context loss',
    initScript: countGL,
    allowConsoleErrors: true,
    async run(t) {
      const errors = [];
      t.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      t.page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

      // ---- Variant A: Loose ball + held flipper + running clock across 3+ wait expirations -> Pause -> single upgrade
      const okA = await bootToWarmedHold(t, 100);
      t.expect(okA, 'handoff hooks present and warmed 3D view paused at final handoff stage');

      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('act', 'plunge', 0.9);
      await t.page.waitForFunction(() => {
        const s = window.__game.getState();
        return s.ballsInPlay > 0 && !s.ball.inLane;
      }, null, { timeout: 20000 });

      // Keep ball loose on playfield, award points so score > 0, hold left flipper, keep table focused
      await t.game('setState', { player: { score: 42500 } });
      await t.page.evaluate(() => {
        document.getElementById('table').focus({ preventScroll: true });
        window.__keepLooseB07 = true;
        const keep = () => {
          if (!window.__keepLooseB07) return;
          window.__game.act('placeBall', 240, 420, 0, 0);
          requestAnimationFrame(keep);
        };
        keep();
      });
      await t.game('act', 'flip', 'L', true);
      await t.waitFrames(4);

      const proj0 = await projOf(t, 261, 550);
      const clock0 = (await t.game('timingInfo')).clock;
      const focus0 = await t.page.evaluate(() => document.activeElement && document.activeElement.id);

      // Start frame watcher to prove ZERO blank frames and ONE stable projection across the entire rally
      await t.page.evaluate(() => {
        window.__rallyObs = { saw3d: false, blank: 0, projDrift: 0, samples: 0, flipLost: 0 };
        const p0 = window.__game.viewScreen(261, 550, 0);
        const watch = () => {
          if (!window.__keepLooseB07) return;
          const gl = document.getElementById('gl'), c2 = document.getElementById('c2d');
          const v = document.body.dataset.view;
          const gVis = getComputedStyle(gl).visibility, cVis = getComputedStyle(c2).visibility;
          const p = window.__game.viewScreen(261, 550, 0);
          const s = window.__game.getState();
          window.__rallyObs.samples++;
          if (v !== '2d') window.__rallyObs.saw3d = true;
          if (gVis === 'hidden' && cVis === 'hidden') window.__rallyObs.blank++;
          if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) > 0.1) window.__rallyObs.projDrift++;
          if (!s.physics.flippers[0].held) window.__rallyObs.flipLost++;
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      });

      // Release final readiness mid-rally and advance past 3 successive wait expirations!
      await releaseWarmed(t);
      await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 3, null, { timeout: 15000 });
      const midRally = await t.page.evaluate(() => ({
        view: document.body.dataset.view,
        ho: window.__game.handoffInfo(),
        st: window.__game.getState(),
        ti: window.__game.timingInfo(),
        proj: window.__game.viewScreen(261, 550, 0),
        focus: document.activeElement && document.activeElement.id,
        obs: window.__rallyObs,
      }));
      t.equal(midRally.view, '2d', 'Variant A: stays flat 2D across 3+ wait expirations with loose ball');
      t.equal(midRally.ho.upgrades, 0, 'Variant A: zero upgrades during active rally');
      t.expect(midRally.ho.timeouts >= 3 && midRally.ho.reschedules >= 3,
        `Variant A: crossed >= 3 timeout reschedules (${midRally.ho.timeouts}/${midRally.ho.reschedules})`);
      t.equal(midRally.ho.canHandoff, false, 'Variant A: canHandoff3D is false during loose ball');
      t.equal(midRally.obs.saw3d, false, 'Variant A: never flashed 3D on any rally frame');
      t.equal(midRally.obs.blank, 0, 'Variant A: zero blank frames during rally');
      t.equal(midRally.obs.projDrift, 0, 'Variant A: projection stayed rock-steady throughout rally');
      t.equal(midRally.obs.flipLost, 0, 'Variant A: held left flipper uninterrupted throughout rally');
      t.expect(sameProj(proj0, midRally.proj), `Variant A: projection unchanged (${proj0} vs ${midRally.proj})`);
      t.expect(midRally.ti.clock > clock0 + 0.1, `Variant A: play clock kept running (${clock0} -> ${midRally.ti.clock})`);
      t.equal(midRally.st.player.score, 42500, 'Variant A: score preserved during rally');
      t.equal(midRally.focus, focus0, `Variant A: focus preserved (${midRally.focus})`);

      // Stop keeping ball loose, record pre-handoff state, and reach first safe boundary (Pause)
      await t.page.evaluate(() => { window.__keepLooseB07 = false; });
      await t.game('scene', 'pause');
      const beforePause = await t.state();
      const pauseFocus = await t.page.evaluate(() => document.activeElement && document.activeElement.id);
      await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 15000 });
      await t.waitIdle(15000);
      await t.waitFrames(10);
      const afterPause = await t.state();
      const hoA = await t.game('handoffInfo');
      const litA = await litPixels(t);
      const afterFocus = await t.page.evaluate(() => document.activeElement && document.activeElement.id);
      t.equal(afterPause.view, '3d', 'Variant A: promoted to 3D at first safe pause boundary');
      t.equal(hoA.upgrades, 1, 'Variant A: exactly one upgrade');
      t.equal(hoA.candidateDisposals, 0, 'Variant A: zero candidate disposals on clean handoff');
      t.equal(stateDigest(afterPause), stateDigest(beforePause), 'Variant A: state hash (score, ball, features, balls) preserved across swap');
      t.equal(afterFocus, pauseFocus, `Variant A: focus preserved across swap (${afterFocus})`);
      t.expect(litA > 20000, `Variant A: first visible 3D frame is painted (lit=${litA})`);
      t.log(`quiet-handoff Variant A (${t.viewport}): timeouts=${hoA.timeouts}, reschedules=${hoA.reschedules}, upgrades=${hoA.upgrades}, samples=${midRally.obs.samples}, lit=${litA}, gl=${JSON.stringify(await liveGL(t))}`);

      // ---- Variant B: 2D choice while waiting in deferred handoff across timeouts -> cancels & disposes once, never swaps on pause/park
      const okB = await bootToWarmedHold(t, 100);
      t.expect(okB, 'Variant B: warmed 3D view ready at hold');
      await t.game('newGame', { balls: 3, seed: 6 });
      await t.game('act', 'plunge', 0.9);
      await t.page.waitForFunction(() => {
        const s = window.__game.getState();
        return s.ballsInPlay > 0 && !s.ball.inLane;
      }, null, { timeout: 20000 });
      await t.page.evaluate(() => {
        window.__keepLooseB07 = true;
        const keep = () => {
          if (!window.__keepLooseB07) return;
          window.__game.act('placeBall', 240, 420, 0, 0);
          requestAnimationFrame(keep);
        };
        keep();
      });
      const glBefore2d = await liveGL(t);
      await releaseWarmed(t);
      await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 2, null, { timeout: 15000 });
      await t.game('applySettings', { tier: '2d' });
      await t.page.waitForFunction(() => document.getElementById('boot-strip').hidden && !window.__game.loadInfo().upgrading, null, { timeout: 10000 });
      const glAfter2d = await liveGL(t);
      const hoB = await t.game('handoffInfo');
      const liB = await t.game('loadInfo');
      t.equal(hoB.upgrades, 0, 'Variant B (2D choice): zero upgrades');
      t.equal(hoB.candidateDisposals, 1, 'Variant B (2D choice): abandoned candidate disposed exactly once');
      t.expect(hoB.cancels >= 1 && hoB.lastReason === 'flat', `Variant B (2D choice): cancelled with reason flat (${JSON.stringify(hoB)})`);
      t.equal(liB.view3d, false, 'Variant B (2D choice): no leaked candidate cached in view3d');
      t.expect(totalGL(glAfter2d) < totalGL(glBefore2d),
        `Variant B (2D choice): GPU objects freed on cancel (${totalGL(glBefore2d)} -> ${totalGL(glAfter2d)})`);

      // Now clear balls & pause -> cancelled request MUST NOT activate stale work
      await t.page.evaluate(() => { window.__keepLooseB07 = false; });
      await t.game('act', 'clearBalls');
      await t.game('scene', 'pause');
      await t.waitFrames(20);
      t.equal((await t.state()).view, '2d', 'Variant B: stays flat 2D after parking & pausing');
      t.equal((await t.game('handoffInfo')).upgrades, 0, 'Variant B: stale request never activated');
      t.log(`quiet-handoff Variant B (${t.viewport}): gl ${totalGL(glBefore2d)} -> ${totalGL(glAfter2d)}, disposals=${hoB.candidateDisposals}`);

      // ---- Variant C: WebGL context loss during deferred handoff -> cancels & disposes once, stays flat while lost, rebuilds & waits for lull on restore
      const okC = await bootToWarmedHold(t, 100);
      t.expect(okC, 'Variant C: warmed 3D view ready at hold');
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('act', 'plunge', 0.9);
      await t.page.waitForFunction(() => {
        const s = window.__game.getState();
        return s.ballsInPlay > 0 && !s.ball.inLane;
      }, null, { timeout: 20000 });
      await t.page.evaluate(() => {
        window.__keepLooseB07 = true;
        const keep = () => {
          if (!window.__keepLooseB07) return;
          window.__game.act('placeBall', 240, 420, 0, 0);
          requestAnimationFrame(keep);
        };
        keep();
      });
      await releaseWarmed(t);
      await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 2, null, { timeout: 15000 });
      await t.page.evaluate(() => {
        window.__loseB07 = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context');
        window.__loseB07.loseContext();
      });
      await t.page.waitForFunction(() => document.getElementById('boot-strip').hidden && !window.__game.loadInfo().upgrading, null, { timeout: 15000 });
      const hoC1 = await t.game('handoffInfo');
      t.equal(hoC1.upgrades, 0, 'Variant C (context loss): zero upgrades while lost');
      t.equal(hoC1.candidateDisposals, 1, 'Variant C (context loss): abandoned candidate disposed exactly once');
      t.equal((await t.game('loadInfo')).view3d, false, 'Variant C (context loss): no leaked view3d');

      // Park ball while context is still lost -> cannot activate stale work
      await t.page.evaluate(() => { window.__keepLooseB07 = false; });
      await t.game('act', 'clearBalls');
      await t.waitFrames(15);
      t.equal((await t.state()).view, '2d', 'Variant C: stays flat 2D while context remains lost even at quiet boundary');

      // Put ball back loose, restore context -> rebuild must STILL wait for a lull, then upgrade once on clearBalls
      await t.page.evaluate(() => {
        window.__keepLooseB07 = true;
        const keep = () => {
          if (!window.__keepLooseB07) return;
          window.__game.act('placeBall', 240, 420, 0, 0);
          requestAnimationFrame(keep);
        };
        keep();
      });
      const toBeforeRestore = (await t.game('handoffInfo')).timeouts;
      await t.page.evaluate(() => window.__loseB07.restoreContext());
      await t.page.waitForFunction((n) => window.__game.handoffInfo().timeouts >= n + 2, toBeforeRestore, { timeout: 20000 });
      t.equal((await t.state()).view, '2d', 'Variant C: restored rebuild still waits on flat 2D while ball is loose');
      await t.page.evaluate(() => { window.__keepLooseB07 = false; });
      await t.game('act', 'clearBalls');
      await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
      const hoC2 = await t.game('handoffInfo');
      const stC2 = await t.state();
      t.equal([stC2.view, hoC2.upgrades, stC2.gfx.toys.models], ['3d', 1, 14],
        'Variant C: exactly one complete 14-model upgrade after context restore + safe park');
      const stray = errors.filter((e) => !/context lost|CONTEXT_LOST|THREE\.WebGLRenderer/i.test(e));
      t.equal(stray, [], `Variant C: zero unexpected console errors (${JSON.stringify(stray)})`);
    },
  },

  // ---------------------------------------------------------------------------------------------- W3-S4-08 (pin-w3-pull-handoff)
  {
    name: 'W3-S4-08 (pin-w3-pull-handoff) browser: delayed warm 3D stays constant across touch hold at y79.5, cancel glide, rebound, release/departure, and automatic feed, upgrades once at next safe boundary, and disposes on 2D choice/context loss',
    initScript: countGL,
    allowConsoleErrors: true,
    async run(t) {
      const errors = [];
      t.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      t.page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

      // ---- Phase 1: Real models.js arrival mid-touch-hold at y79.5 (proves TRUE RED on base 027db30 without handoffHold)
      // plus cancel glide -> settled rest -> single upgrade!
      {
        await t.page.unroute(/\/assets\/models\.js$/).catch(() => {});
        let releaseModels;
        const modelsGate = new Promise((r) => { releaseModels = r; });
        await t.page.route(/\/assets\/models\.js$/, async (route) => {
          await modelsGate;
          await route.continue().catch(() => {});
        });
        const cdp = await t.page.context().newCDPSession(t.page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await t.page.evaluate(() => {
          localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: 'auto', motion: 'full', tipsSeen: true }));
        });
        await t.page.reload({ waitUntil: 'commit' });
        await t.page.waitForFunction(() => window.__titleMs != null && !!window.__game, null, { timeout: 12000 });
        await t.page.evaluate(() => { if (window.__game.handoffWaitMs !== undefined) window.__game.handoffWaitMs = 100; });
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });

        await startLaunchHold(t, 61);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.plunger.holding && s.physics.balls[0] && s.physics.balls[0].y <= 79.5;
        }, null, { timeout: 10000 });

        const heldAt = await t.page.evaluate(() => ({
          y: +window.__game.getState().physics.balls[0].y.toFixed(2),
          pull: +window.__game.getState().physics.plunger.pull.toFixed(2),
          launchHeld: window.__game.inputInfo().launchHeld,
          proj: window.__game.viewScreen(498.5, 79.5, 0),
        }));
        t.expect(heldAt.y <= 79.5 && heldAt.launchHeld, `Phase 1: active touch hold at y=${heldAt.y} (pull=${heldAt.pull})`);

        // Release models.js while touch hold is active at y <= 79.5!
        releaseModels();
        await t.page.unroute(/\/assets\/models\.js$/).catch(() => {});
        await t.page.waitForFunction(() => !!window.THREE && !!window.__PB_MODELS, null, { timeout: 20000 });
        await t.waitFrames(40);
        const stillFlat = await t.page.evaluate(() => ({
          view: document.body.dataset.view,
          launchHeld: window.__game.inputInfo().launchHeld,
          proj: window.__game.viewScreen(498.5, 79.5, 0),
          ho: typeof window.__game.handoffInfo === 'function' ? window.__game.handoffInfo() : null,
        }));
        t.equal(stillFlat.view, '2d', 'Phase 1 (real models.js at y<=79.5): never swaps to 3D during active touch hold');
        t.equal(stillFlat.launchHeld, true, 'Phase 1: touch hold uninterrupted');
        t.expect(sameProj(heldAt.proj, stillFlat.proj), 'Phase 1: projection unchanged during touch hold');
        t.expect(stillFlat.ho && stillFlat.ho.canHandoff === false && stillFlat.ho.upgrades === 0,
          `Phase 1: canHandoff=false & upgrades=0 (${JSON.stringify(stillFlat.ho)})`);

        // Cancel hold (slide off Launch) -> wait for settled rest -> single upgrade!
        await cancelLaunchHold(t, 61);
        await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 30000 });
        const after1 = await t.state();
        const ho1 = await t.game('handoffInfo');
        t.equal([after1.view, ho1.upgrades, after1.player.score, after1.player.ball], ['3d', 1, 0, 1],
          'Phase 1: upgrades once after cancel & settled rest with Ball 1 score=0 intact');
      }

      // ---- Phase 2: Warmed 3D released during touch hold at y79.5 -> cross timeout -> cancel glide (stays 2D during glide) -> settled rest -> single upgrade
      {
        t.expect(await bootToWarmedHold(t, 100), 'Phase 2: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });

        await startLaunchHold(t, 62);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.plunger.holding && s.physics.balls[0] && s.physics.balls[0].y <= 79.5;
        }, null, { timeout: 10000 });
        const pHold = await projOf(t, 498.5, 79.5);
        await releaseWarmed(t);
        await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 2, null, { timeout: 15000 });
        const holdSnap = await t.page.evaluate(() => ({
          view: document.body.dataset.view,
          ho: window.__game.handoffInfo(),
          y: window.__game.getState().physics.balls[0].y,
          proj: window.__game.viewScreen(498.5, 79.5, 0),
        }));
        t.equal([holdSnap.view, holdSnap.ho.upgrades, holdSnap.ho.canHandoff], ['2d', 0, false],
          'Phase 2 (warmed at y<=79.5): stays 2D across 2+ timeouts');
        t.expect(sameProj(pHold, holdSnap.proj), 'Phase 2: constant projection across hold timeouts');

        // Trigger cancel glide and verify view is STILL 2D and canHandoff is FALSE immediately on cancel (during 90 ms return glide)
        const cancelCheck = await t.page.evaluate(() => {
          const b = document.getElementById('b-launch'), r = b.getBoundingClientRect();
          b.dispatchEvent(new PointerEvent('pointermove', {
            pointerId: 62, pointerType: 'touch', clientX: r.left - 80, clientY: r.top - 80, bubbles: true, cancelable: true,
          }));
          return {
            view: document.body.dataset.view,
            canHandoff: window.__game.handoffInfo().canHandoff,
            upgrades: window.__game.handoffInfo().upgrades,
          };
        });
        t.equal([cancelCheck.view, cancelCheck.canHandoff, cancelCheck.upgrades], ['2d', false, 0],
          'Phase 2 (cancel glide): canHandoff=false and stays 2D during return glide');

        await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 15000 });
        const ho2 = await t.game('handoffInfo');
        t.equal(ho2.upgrades, 1, 'Phase 2: exactly one upgrade after cancel glide settles');
      }

      // ---- Phase 3: Warmed 3D released during rebound (nudge bounce on rest tip) -> stays 2D during bounce -> upgrades once after settled rest
      {
        t.expect(await bootToWarmedHold(t, 100), 'Phase 3: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });
        await t.game('pause');
        await t.game('act', 'nudge', 'up');
        await t.game('step', 4);   // mid-rebound: y > 105, vy > 30
        const reb = await t.page.evaluate(() => ({
          y: +window.__game.getState().physics.balls[0].y.toFixed(2),
          vy: +window.__game.getState().physics.balls[0].vy.toFixed(1),
          canHandoff: window.__game.handoffInfo().canHandoff,
        }));
        t.expect(reb.y > 104.5 && reb.vy > 10 && reb.canHandoff === false,
          `Phase 3 (rebound): mid-rebound rejected (y=${reb.y}, vy=${reb.vy}, canHandoff=${reb.canHandoff})`);
        await releaseWarmed(t);
        await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 2, null, { timeout: 15000 });
        // Step through bounce apex (where vy crosses 0 while y > 104) — MUST still reject!
        await t.game('step', 3);
        const apex = await t.page.evaluate(() => ({
          view: document.body.dataset.view,
          y: +window.__game.getState().physics.balls[0].y.toFixed(2),
          vy: +window.__game.getState().physics.balls[0].vy.toFixed(1),
          canHandoff: window.__game.handoffInfo().canHandoff,
          upgrades: window.__game.handoffInfo().upgrades,
        }));
        t.equal([apex.view, apex.canHandoff, apex.upgrades], ['2d', false, 0],
          `Phase 3 (rebound apex): stays 2D at apex y=${apex.y} vy=${apex.vy}`);

        // Resume sim so rebound settles genuinely to rest at y=103.5 -> single upgrade
        await t.game('resume');
        await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 15000 });
        const ho3 = await t.game('handoffInfo');
        t.equal(ho3.upgrades, 1, 'Phase 3 (rebound): exactly one upgrade after rebound genuinely settles');
      }

      // ---- Phase 4: Warmed 3D released during manual hold -> release & departure -> loose flight across timeouts -> Pause -> single upgrade
      {
        t.expect(await bootToWarmedHold(t, 100), 'Phase 4: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });

        await startLaunchHold(t, 64);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.plunger.holding && s.physics.balls[0] && s.physics.balls[0].y <= 79.5;
        }, null, { timeout: 10000 });
        await releaseWarmed(t);
        await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 1, null, { timeout: 15000 });

        // Watch every frame across release, plunger vel > 0, shooter departure (y < 150..872), and loose flight
        await t.page.evaluate(() => {
          window.__depWatch = { active: true, saw3d: false, projDrift: 0, sawVel: false, sawDep: false, sawFlight: false };
          const p0 = window.__game.viewScreen(261, 550, 0);
          const f = () => {
            if (!window.__depWatch.active) return;
            const s = window.__game.getState();
            const p = window.__game.viewScreen(261, 550, 0);
            if (document.body.dataset.view !== '2d') window.__depWatch.saw3d = true;
            if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) > 0.1) window.__depWatch.projDrift++;
            if (s.physics.plunger.vel > 0) window.__depWatch.sawVel = true;
            const b = s.physics.balls[0];
            if (b && b.x > 480 && b.y > 105 && b.y < 872 && b.vy > 100) window.__depWatch.sawDep = true;
            if (s.ballsInPlay > 0 && !s.ball.inLane) window.__depWatch.sawFlight = true;
            requestAnimationFrame(f);
          };
          requestAnimationFrame(f);
        });
        await releaseLaunchHold(t, 64);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.ballsInPlay > 0 && !s.ball.inLane;
        }, null, { timeout: 15000 });
        // Keep ball loose past 2 more timeouts
        await t.page.evaluate(() => {
          window.__keepLooseB07 = true;
          const keep = () => { if (window.__keepLooseB07) { window.__game.act('placeBall', 240, 420, 0, 0); requestAnimationFrame(keep); } };
          keep();
        });
        const to4 = (await t.game('handoffInfo')).timeouts;
        await t.page.waitForFunction((n) => window.__game.handoffInfo().timeouts >= n + 2, to4, { timeout: 15000 });
        const dep = await t.page.evaluate(() => {
          window.__depWatch.active = false;
          window.__keepLooseB07 = false;
          return { w: window.__depWatch, ho: window.__game.handoffInfo(), view: document.body.dataset.view };
        });
        t.equal([dep.view, dep.w.saw3d, dep.w.projDrift, dep.ho.upgrades], ['2d', false, 0, 0],
          `Phase 4 (release & departure): constant 2D projection across full stroke & flight (${JSON.stringify(dep.w)})`);
        t.expect(dep.w.sawDep || dep.w.sawFlight, 'Phase 4: observed shooter departure and loose flight');

        const snap4 = stateDigest(await t.page.evaluate(() => {
          window.__game.scene('pause');
          return window.__game.getState();
        }));
        await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 15000 });
        const ho4 = await t.game('handoffInfo');
        t.equal(ho4.upgrades, 1, 'Phase 4: exactly one upgrade on Pause');
        t.equal(stateDigest(await t.state()), snap4, 'Phase 4: score & ball preserved on Pause handoff');
      }

      // ---- Phase 5: Automatic feed (Ball Save -> autoLaunch -> staged wait -> autoPull -> autoPlunge -> departure -> bonus safe boundary -> single upgrade)
      {
        t.expect(await bootToWarmedHold(t, 100), 'Phase 5: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5, difficulty: 'standard' });
        // Launch Ball 1 out so Ball Save arms, then drain Ball 1 immediately to trigger genuine autoLaunch (BALL SAVED)
        await t.game('act', 'plunge', 0.9);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.ballsInPlay > 0 && !s.ball.inLane;
        }, null, { timeout: 15000 });
        await t.game('setState', { ball: { saveUntil: 60 } });
        await t.game('act', 'placeBall', 242, 45, 0, -1500);
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.ball.fed && s.physics.balls.length === 1 && s.physics.balls[0].x > 480 && s.physics.balls[0].y < 150;
        }, null, { timeout: 10000 });

        // Release warmed 3D view right while the automatic feed occupies the shooter pocket!
        await t.page.evaluate(() => {
          window.__autoWatch = { active: true, saw3d: false, projDrift: 0, sawAutoPull: false, sawFedFlight: false };
          const p0 = window.__game.viewScreen(261, 550, 0);
          const f = () => {
            if (!window.__autoWatch.active) return;
            const s = window.__game.getState(), ti = window.__game.timingInfo();
            const p = window.__game.viewScreen(261, 550, 0);
            if (document.body.dataset.view !== '2d') window.__autoWatch.saw3d = true;
            if (Math.hypot(p[0] - p0[0], p[1] - p0[1]) > 0.1) window.__autoWatch.projDrift++;
            if (ti.autoPull) window.__autoWatch.sawAutoPull = true;
            if (s.ball.fed && s.physics.balls.some((b) => b.y > 200)) window.__autoWatch.sawFedFlight = true;
            requestAnimationFrame(f);
          };
          requestAnimationFrame(f);
        });
        await releaseWarmed(t);

        // Wait until the auto-launched ball clears the shooter and crosses >= 2 timeout expirations
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.some((b) => b.x < 470 || b.y > 300);
        }, null, { timeout: 15000 });
        await t.page.evaluate(() => {
          window.__keepLooseB07 = true;
          const keep = () => { if (window.__keepLooseB07) { window.__game.act('placeBall', 240, 420, 0, 0); requestAnimationFrame(keep); } };
          keep();
        });
        const to5 = (await t.game('handoffInfo')).timeouts;
        await t.page.waitForFunction((n) => window.__game.handoffInfo().timeouts >= n + 2, to5, { timeout: 15000 });
        const autoRes = await t.page.evaluate(() => {
          window.__autoWatch.active = false;
          window.__keepLooseB07 = false;
          return { w: window.__autoWatch, ho: window.__game.handoffInfo(), view: document.body.dataset.view };
        });
        t.equal([autoRes.view, autoRes.w.saw3d, autoRes.w.projDrift, autoRes.ho.upgrades], ['2d', false, 0, 0],
          `Phase 5 (automatic feed): stays flat 2D across staged wait, autoPull, autoPlunge & flight (${JSON.stringify(autoRes.w)})`);
        t.expect(autoRes.w.sawFedFlight, 'Phase 5: observed automatic feed departure into loose flight');

        // Drain with save expired -> enters 'bonus' safe boundary -> upgrades once!
        await t.game('setState', { ball: { saveUntil: 0 } });
        await t.game('act', 'placeBall', 242, 45, 0, -1500);
        await t.page.waitForFunction(() => document.body.dataset.view === '3d', null, { timeout: 15000 });
        const ho5 = await t.game('handoffInfo');
        t.equal(ho5.upgrades, 1, 'Phase 5: exactly one upgrade at bonus safe boundary');
      }

      // ---- Phase 6: 2D selection & context loss during active touch hold at y79.5 -> zero stale upgrade, zero leaked candidate, exact disposal count
      {
        // 6a: 2D selection during hold
        t.expect(await bootToWarmedHold(t, 100), 'Phase 6a: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });
        await startLaunchHold(t, 66);
        await t.page.waitForFunction(() => window.__game.getState().physics.balls[0].y <= 79.5, null, { timeout: 10000 });
        await releaseWarmed(t);
        await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 1, null, { timeout: 15000 });
        await t.game('applySettings', { tier: '2d' });
        await t.page.waitForFunction(() => document.getElementById('boot-strip').hidden && !window.__game.loadInfo().upgrading, null, { timeout: 10000 });
        await cancelLaunchHold(t, 66);
        await t.waitFrames(20);
        const ho6a = await t.game('handoffInfo');
        t.equal([(await t.state()).view, ho6a.upgrades, ho6a.candidateDisposals, (await t.game('loadInfo')).view3d],
          ['2d', 0, 1, false], 'Phase 6a (2D selection at y<=79.5): cancelled, disposed once, no stale upgrade on settle');

        // 6b: Context loss during hold
        t.expect(await bootToWarmedHold(t, 100), 'Phase 6b: warmed 3D paused at hold');
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.page.waitForFunction(() => {
          const s = window.__game.getState();
          return s.physics.balls.length === 1 && Math.abs(s.physics.balls[0].y - 103.5) <= 0.1;
        }, null, { timeout: 10000 });
        await startLaunchHold(t, 67);
        await t.page.waitForFunction(() => window.__game.getState().physics.balls[0].y <= 79.5, null, { timeout: 10000 });
        await releaseWarmed(t);
        await t.page.waitForFunction(() => window.__game.handoffInfo().timeouts >= 1, null, { timeout: 15000 });
        await t.page.evaluate(() => {
          window.__loseB07b = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context');
          window.__loseB07b.loseContext();
        });
        await t.page.waitForFunction(() => document.getElementById('boot-strip').hidden && !window.__game.loadInfo().upgrading, null, { timeout: 10000 });
        await cancelLaunchHold(t, 67);
        await t.waitFrames(20);
        const ho6b = await t.game('handoffInfo');
        t.equal([(await t.state()).view, ho6b.upgrades, ho6b.candidateDisposals, (await t.game('loadInfo')).view3d],
          ['2d', 0, 1, false], 'Phase 6b (context loss at y<=79.5): cancelled, disposed once, no stale upgrade on settle');
      }

      const stray = errors.filter((e) => !/context lost|CONTEXT_LOST|THREE\.WebGLRenderer/i.test(e));
      t.equal(stray, [], `pin-w3-pull-handoff: zero unexpected console errors (${JSON.stringify(stray)})`);
      t.log(`pin-w3-pull-handoff (${t.viewport}): all 6 phases passed cleanly`);
    },
  },
];
