// Pipeline wave 4, batch W4-B15: W4-S4-12 (90 ms damped plunger-cancel visual return glide + soft spring-relax click)
// and W4-S2-05 (2D fallback kinetic feedback parity).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { cancelPlunger, setPlunger, step } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, plunger, plungerCancel, launchReady, nudge } from '../src/js/sim/rules.js';
import { DAILY_OPTS } from '../src/js/progress.js';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';
import { PLUNGER_ANIM, plungerCancelPull, shakeOffset2D } from '../src/js/gfx/view2d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const fresh = (seed = 51) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b15', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

function makeAudioSpy() {
  const nodes = [];
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  const param = (calls, val = 0) => ({
    value: val,
    cancelScheduledValues: (t) => calls.push(['cancel', t]),
    setValueAtTime: (v, t) => calls.push(['set', v, t]),
    exponentialRampToValueAtTime: (v, t) => calls.push(['exp', v, t]),
    linearRampToValueAtTime: (v, t) => calls.push(['lin', v, t]),
    setTargetAtTime: (v, t, tc) => calls.push(['target', v, t, tc]),
  });
  const mkNode = (kind) => {
    const gCalls = [], fCalls = [], outs = [];
    const o = {
      id: nodes.length, kind, outs, gCalls, fCalls, type: '',
      gain: param(gCalls, 1), frequency: param(fCalls, 0), Q: param([], 0), pan: param([], 0),
      buffer: null, curve: null, oversample: 'none',
      connect(x) { outs.push(x && x._raw ? x._raw : x); return x; },
      start() {}, stop() {}, disconnect() {},
    };
    o._raw = o;
    nodes.push(o);
    return new Proxy(o, { get: (_, k) => (k in o ? o[k] : stub()), set: (_, k, v) => { o[k] = v; return true; } });
  };
  class Ctx {
    constructor() {
      this.currentTime = 10; this.sampleRate = 22050; this.state = 'running';
      this.destination = { kind: 'destination' }; Ctx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) { const chs = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, getChannelData: (i) => chs[i] }; }
    createGain() { return mkNode('gain'); }
    createOscillator() { return mkNode('osc'); }
    createBiquadFilter() { return mkNode('biquad'); }
    createBufferSource() { return mkNode('bufsrc'); }
    createDynamicsCompressor() { return mkNode('comp'); }
    createWaveShaper() { return mkNode('shaper'); }
    createConvolver() { return mkNode('conv'); }
    createDelay() { return mkNode('delay'); }
    createStereoPanner() { return mkNode('panner'); }
  }
  return { Ctx, nodes };
}

export const tests = [
  {
    name: 'W4-S2-01 nudged serve stays in its pocket throughout draw and rebound',
    node: true,
    run(t) {
      const advance = (G, n) => { while (n--) tick(G); };
      const misses = [];
      for (const hold of [81, 95, 120, 150, 180]) for (const dir of [null, 'up', 'left', 'right']) {
        for (const delay of [0, 1, 2, 3, 4, 8, 12, 24, 36]) {
          const G = fresh(1);
          advance(G, 30);
          const b = G.w.balls[0], lane = G.ball.skillLane;
          plunger(G, true); advance(G, hold);
          if (dir) nudge(G, dir);
          advance(G, delay);
          const before = [b.y, b.vy];
          plungerCancel(G);
          const reset = b.y === 103.5 && b.py === b.y && b.vy === 0;
          advance(G, 480);
          const sounds = G.cues.filter(c => c.k === 'sound').map(c => c.name);
          const ready = reset && launchReady(G) && G.w.balls[0] === b && G.player.ball === 1 && !G.player.score &&
            !G.ball.launched && !G.ball.saveUntil && !G.ball.switches && G.ball.skillLane === lane &&
            sounds.filter(s => s !== 'wall').join() === (dir ? 'nudge,plungerRelax' : 'plungerRelax');
          plunger(G, true); advance(G, 1); plunger(G, false); advance(G, 80);
          if (!ready || !G.ball.launched || G.w.balls[0] !== b) misses.push({ hold, dir, delay, before, sounds });
        }
      }
      t.equal(misses, [], 'same steel and one genuine launch');
      for (const delay of [1, 8, 20, 30]) {
        const G = fresh(1);
        plunger(G, true); advance(G, 180);
        for (let i = 0; i < 3; i++) nudge(G, 'up');
        advance(G, delay);
        plungerCancel(G); advance(G, 480);
        t.expect(!G.player.tilted && G.player.warnings === 1 && G.player.ball === 1 && launchReady(G), 'warning only, no drain');
      }
      for (const change of [{ held: {} }, { y: 118 }, { x: 450 }, { id: 2 }, { vy: 500 }]) {
        const G = fresh(1);
        plunger(G, true); advance(G, 180); nudge(G, 'up');
        const b = Object.assign(G.w.balls[0], change), before = { ...b };
        plungerCancel(G);
        t.equal(b, before, 'a nudge cannot enroll detached traffic');
      }
      const G = fresh(1);
      plunger(G, true); advance(G, 180); nudge(G, 'up'); plunger(G, false);
      const rod = { ...G.w.plunger };
      t.equal(plungerCancel(G), 0, 'do not interrupt an active shot');
      t.equal(G.w.plunger, rod);
    },
  },
  {
    name: 'W4-S2-01 nudged keyboard and touch holds can be interrupted and launched again',
    async run(t) {
      await t.waitIdle(30000);
      const p = t.page, mobile = t.viewport === 'mobile', kb = p.keyboard;
      const cdp = await p.context().newCDPSession(p);
      const touch = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type: 'touch' + type, touchPoints });
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });
      for (const [hold, key, delay] of [[81, 'ArrowUp', 0], [81, 'x', 2], [95, '.', 2], [120, 'ArrowUp', 0], [150, 'ArrowUp', 8], [180, 'ArrowUp', 8], [180, '.', 2]]) {
        await t.game('newGame', { seed: 1, balls: 3 }); await t.game('pause'); await t.game('step', 30);
        const start = await t.state();
        const r = await p.locator('#b-launch').boundingBox(), field = await p.locator('#table').boundingBox();
        const point = { id: 1, x: r.x + r.width / 2, y: r.y + r.height / 2 };
        if (mobile) await touch('Start', point);
        else await kb.down('Space');
        await t.game('step', hold);
        if (mobile) await touch('Start', point, { id: 2, x: field.x + field.width * ({ x: 0.2, ArrowUp: 0.5, '.': 0.8 }[key]), y: field.y + field.height * 0.15 });
        else await kb.press(key);
        if (delay) await t.game('step', delay);
        const s = await t.state();
        t.expect(s.player.bob > 0 && s.physics.plunger.holding, 'actual nudge during hold');
        if (mobile) await touch('Cancel');
        else { await kb.press('Escape'); await kb.up('Space'); await kb.press('Escape'); }
        await t.game('step', 480);
        const end = await t.state();
        t.log(JSON.stringify({ hold, key, delay, id: end.physics.balls[0]?.id, ball: end.player.ball }));
        t.expect(end.ball.inLane && !end.ball.launched && end.player.ball === 1 && !end.physics.plunger.holding &&
          !end.physics.plunger.pull && end.physics.balls[0]?.id === start.physics.balls[0].id, 'unplayed after cancel');
        if (mobile) await p.tap('#b-launch');
        else await kb.press('Space');
        await t.game('step', 80);
        t.expect((await t.state()).ball.launched, 'fresh release launches');
      }
    },
  },
  {
    name: 'W4-S2-01 cancel at every draw tick preserves the served ball, including long and repeated pulls',
    node: true,
    run(t) {
      const advance = (G, n) => { for (let i = 0; i < n; i++) tick(G); };
      const modes = ['easy', 'standard', 'expert'].flatMap(difficulty => [3, 5].map(balls => ({ difficulty, balls })));
      for (const mode of [...modes, DAILY_OPTS]) {
        const daily = mode === DAILY_OPTS, misses = [];
        for (let hold = 1; hold <= 180; hold++) {
          const G = createGame(T, { seed: 1 });
          if (daily) G.daily = '2026-12-12';
          newGame(G, { ...mode, seed: 1, firstMode: daily ? 1 : null });
          advance(G, 30);
          const id = G.w.balls[0].id, lane = G.ball.skillLane;
          const safe = () => G.scene === 'game' && G.player.ball === 1 && G.player.ballsPerGame === mode.balls &&
            G.player.score === 0 && G.ball.skillLane === lane && !G.ball.launched && !G.ball.saveUntil &&
            !G.ball.saving && !G.ball.skillUntil && !G.ball.switches && launchReady(G) &&
            G.w.balls[0].id === id && G.w.balls[0].y === 103.5 && !G.w.plunger.holding && !G.w.plunger.pull && !G.w.plunger.vel;
          G.cues.length = 0;
          let good = true;
          const count = hold === 120 ? 3 : 1;
          for (let i = 0; i < count; i++) {
            plunger(G, true); advance(G, hold); plungerCancel(G); plungerCancel(G);
            good &&= safe() && G.w.balls[0].py === 103.5 && G.w.balls[0].vy === 0;
            advance(G, 60); good &&= safe();
            advance(G, 420); good &&= safe();
          }
          const sounds = () => G.cues.filter(c => c.k === 'sound').map(c => c.name);
          good &&= sounds().join() === Array(count).fill('plungerRelax').join() &&
            G.cues.filter(c => c.k === 'plungerCancel' && c.ball === id).length === count;
          const state = { hold, count, id: G.w.balls[0]?.id, y: G.w.balls[0]?.y, scene: G.scene, ball: G.player.ball,
            score: G.player.score, lane: G.ball.skillLane, switches: G.ball.switches, timers: G.timers.length, save: G.ball.saveUntil };
          plunger(G, true); advance(G, 1); plunger(G, false); advance(G, 80);
          good &&= G.ball.launched && !G.ball.inLane && G.w.balls[0]?.id === id &&
            ['plunger', 'launch'].every(name => sounds().filter(s => s === name).length === 1);
          if (!good) misses.push(hold);
          if ([1, 80, 81, 82, 120, 150, 180].includes(hold) || !good && misses.length === 1)
            t.log(JSON.stringify({ mode, daily, ...state, cues: sounds(), launched: G.ball.launched }));
        }
        t.equal(misses, [], JSON.stringify({ mode, daily }));
      }
      for (const change of [{ y: 118 }, { x: 320 }, { vy: 500 }, { id: 42 }, { held: {} }]) {
        const G = fresh(1);
        plunger(G, true); advance(G, 180);
        const b = Object.assign(G.w.balls[0], change), before = { ...b };
        plungerCancel(G);
        t.equal(b, before, 'leave detached or unrelated traffic alone');
      }
    },
  },
  {
    name: 'W4-S2-01 interrupt a deep draw, show the same steel and rod returning together, then retry',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const kb = t.page.keyboard;
      const tiers = (await t.state()).view === '3d' ? ['high', '2d'] : ['2d'];
      for (const tier of tiers) for (const motion of ['full', 'reduced']) {
        await t.game('applySettings', { tipsSeen: true, motion, tier });
        await t.game('newGame', { balls: 3, seed: 1 });
        await t.game('pause');
        await t.game('step', 30);
        await kb.down('Space');
        await t.game('step', 180);
        const before = await t.state();
        t.equal(before.physics.plunger.pull, 50, 'full draw');
        await t.game('act', 'clock', 10000);
        await kb.press('Escape');
        await kb.up('Space');
        await kb.press('Escape');
        const trace = await t.page.evaluate(() => {
          const g = window.__game;
          return [0, 35, 90, 110].map(ms => {
            g.act('clock', 10000 + ms); g.step(0);
            const s = g.getState(), seat = g.drawnShooter?.() || s.physics.balls[0];
            const rod = (s.view === '2d' ? g.vfxInfo() : g.timingInfo().visual).plungerVisPull;
            return { ms, seat, rod, meter: +document.getElementById('power').style.getPropertyValue('--p') };
          });
        });
        t.log(JSON.stringify({ tier, motion, trace }));
        for (const { ms, seat, rod, meter } of trace) {
          const expected = motion === 'full' ? 50 * Math.max(0, 1 - ms / 90) ** 2 : 0;
          t.expect(seat?.id === before.physics.balls[0].id && Math.abs(seat.y + rod - 103.5) < 0.01 &&
            Math.abs(rod - expected) < 0.01 && Math.abs(meter * 50 - expected) < 0.03, 'synchronized pose at ' + ms);
        }
        await t.game('step', 480);
        const after = await t.state();
        t.equal([after.player.ball, after.physics.balls[0]?.id, after.ball.inLane], [1, before.physics.balls[0].id, true], 'no loss');
        await kb.press('Space'); await t.game('step', 80);
        t.expect((await t.state()).ball.launched, 'fresh tap clears the gate');
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S4-12 (Node)
  {
    name: 'W4-S4-12 cancelPlunger preserves instant zero-fire safety, plungerCancel emits positional plungerRelax + plungerCancel cues only when pulled, and plungerCancelPull glides smoothly over 90 ms (0 when reduced)',
    node: true,
    async run(t) {
      // 1. Damped 90 ms visual return curve
      t.equal(PLUNGER_ANIM.cancelDur, 0.09, 'cancel return duration is 90 ms');
      t.equal(plungerCancelPull(30, 0, false), 30, 'cancel glide starts at pulled mm');
      const mid = plungerCancelPull(30, 0.045, false);
      t.expect(Math.abs(mid - 7.5) < 1e-6, 'quadratic ease-out reaches 25% remaining at 45 ms midpoint: ' + mid);
      t.equal(plungerCancelPull(30, 0.09, false), 0, 'cancel glide settles cleanly to 0 at 90 ms');
      t.equal(plungerCancelPull(30, 0.03, true), 0, 'reduced motion snaps immediately to 0');
      t.equal(plungerCancelPull(0, 0.03, false), 0, 'zero pull returns 0');

      // 2. physics.cancelPlunger() returns pulled mm and resets instantly with zero firing velocity
      const G = fresh(51);
      t.equal(cancelPlunger(G.w), 0, 'cancelPlunger returns 0 when not held');
      setPlunger(G.w, true);
      for (let i = 0; i < 40; i++) step(G.w);
      const before = G.w.plunger.pull;
      t.expect(before > 10, 'plunger drew back before cancel: ' + before.toFixed(2));
      const got = cancelPlunger(G.w);
      t.equal(got, before, 'cancelPlunger returns exact pulled mm');
      t.equal([G.w.plunger.holding, G.w.plunger.pull, G.w.plunger.vel], [false, 0, 0], 'instant zero-fire safety preserved');

      // 3. rules.plungerCancel() emits positional plungerRelax + plungerCancel cues when pulled, none when idle, and never launches ball
      const H = fresh(52);
      const y0 = H.w.balls[0].y;
      plungerCancel(H);
      t.equal(H.cues.length, 0, 'cancelling an unheld plunger emits zero cues');
      plunger(H, true);
      for (let i = 0; i < 48; i++) tick(H);
      H.cues.length = 0;
      const pulled = plungerCancel(H);
      t.expect(pulled > 12, 'rules plungerCancel returns pulled distance: ' + pulled);
      const rel = H.cues.filter((c) => c.k === 'sound' && c.name === 'plungerRelax');
      const vis = H.cues.filter((c) => c.k === 'plungerCancel');
      t.equal(rel.length, 1, 'plungerCancel emits one plungerRelax sound cue');
      t.expect(rel[0].x > 480 && rel[0].y > 80 && rel[0].v >= 0.25 && rel[0].v <= 1, 'plungerRelax carries shooter-lane coords and pull-scaled velocity: ' + JSON.stringify(rel[0]));
      t.equal(vis.length, 1, 'plungerCancel emits one visual plungerCancel cue');
      t.equal(vis[0].from, pulled, 'plungerCancel cue carries exact from-pull distance');
      // Step 30 more ticks: ball stays safely at rest in shooter lane (zero-fire)
      for (let i = 0; i < 30; i++) tick(H);
      t.expect(Math.abs(H.w.balls[0].y - y0) < 1 && H.ball.inLane, 'cancelled plunger never fires the ball: y=' + H.w.balls[0].y.toFixed(2));

      // 4. WebAudio plungerRelax synthesizes soft downward coil glide + bandpass brass click
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const b0 = nodes.length;
        sfx('plungerRelax', 0.8, 0.7);
        const created = nodes.slice(b0);
        const tri = created.find((n) => n.kind === 'osc' && n.type === 'triangle');
        const bp = created.find((n) => n.kind === 'biquad' && n.type === 'bandpass');
        t.expect(!!tri && tri.fCalls.length >= 2 && tri.fCalls[1][1] < tri.fCalls[0][1], 'plungerRelax sweeps coil tone downward');
        t.expect(!!bp, 'plungerRelax layers a soft bandpass spring-settle click');
        t.equal(audio.pans.plungerRelax, 0.7, 'plungerRelax pans to shooter lane (+0.7)');
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S4-12 (Browser)
  {
    name: 'W4-S4-12 live browser: plungerRelax sits in soft Tier-4 [0.06, 0.22] (0 clips at vol 1.0), sliding off #b-launch or pausing plays plungerRelax immediately and glides plunger + #power over 90 ms (3D & 2D; instant under reduced motion)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });

      // 1. Audio loudness & ceiling check (desktop only to keep mobile fast)
      if (t.viewport === 'desktop') {
        const peaks = [];
        for (let i = 0; i < 7; i++) {
          peaks.push((await t.page.evaluate(() => window.__game.cueRender('plungerRelax', { seconds: 0.8 }))).peak);
        }
        const sorted = [...peaks].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
        const fullSingle = (await t.page.evaluate(() => window.__game.cueRender('plungerRelax', { seconds: 0.8, vol: 1 }))).peak;
        const fullPile = (await t.page.evaluate(() => window.__game.cueRender('wizard', { seconds: 4.5, vol: 1, under: 'wizard', with: ['plungerRelax', 'bumper', 'sling'] }))).peak;
        t.log(`plungerRelax vol=0.8 median=${med} (uniq ${new Set(peaks).size}/7), vol=1.0 single=${fullSingle}, pile=${fullPile}`);
        t.expect(med >= 0.06 && med <= 0.22, `plungerRelax sits in soft Tier-4 band [0.06, 0.22]: ${med}`);
        t.expect(new Set(peaks).size >= 4, `plungerRelax varies across repeats (${new Set(peaks).size}/7)`);
        t.expect(fullSingle < 0.50 && fullPile <= 0.851, `plungerRelax stays clip-free at vol=1.0: single=${fullSingle}, pile=${fullPile}`);
      }

      // 2. Live drag-off #b-launch cancel on BOTH 3D (when available) and 2D fallback: plays plungerRelax immediately, glides over 90 ms, preserves zero-fire
      const s0 = await t.state();
      const tiers = s0.view === '3d' ? ['high', '2d'] : ['2d'];
      for (const tier of tiers) {
        await t.game('applySettings', { tipsSeen: true, motion: 'full' });
        await t.game('act', 'tier', tier);
        await t.waitFrames(4);
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 40);
        const res = await t.page.evaluate((is2d) => {
          const g = window.__game, btn = document.getElementById('b-launch'), pwr = document.getElementById('power');
          const r = btn.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const readVis = () => (is2d ? g.vfxInfo().plungerVisPull : g.timingInfo().visual.plungerVisPull);
          const readPwr = () => parseFloat(pwr.style.getPropertyValue('--p') || '0');
          g.act('clock', 800000); g.step(0);
          const beforeRelax = g.getState().audio.played.filter((n) => n === 'plungerRelax').length;
          const beforeAud = g.getState().audio.audible.filter((n) => n === 'plungerRelax').length;
          const y0 = g.getState().physics.balls[0].y;
          btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 91, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
          for (let k = 0; k < 55; k++) { g.act('clock', 800000 + k * 8); g.step(1); }
          const pulledVis = readVis(), pulledPwr = readPwr();
          // Slide 30 px outside #b-launch (> 20 px slop) -> aborts launch with relax click & 90 ms glide
          g.act('clock', 800500);
          btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 91, pointerType: 'touch', clientX: r.left - 30, clientY: cy, bubbles: true, cancelable: true }));
          const physNow = g.getState().physics.plunger;
          g.step(0);
          const at0 = { vis: readVis(), pwr: readPwr() };
          g.act('clock', 800535); g.step(0);
          const at35 = { vis: readVis(), pwr: readPwr() };
          g.act('clock', 800610); g.step(0);
          const at110 = { vis: readVis(), pwr: readPwr() };
          for (let k = 0; k < 20; k++) g.step(1);
          const afterSt = g.getState();
          // Reduced motion cancel snaps straight to 0
          g.applySettings({ motion: 'reduced' });
          g.act('clock', 810000); g.step(0);
          btn.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 92, pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
          for (let k = 0; k < 45; k++) { g.act('clock', 810000 + k * 8); g.step(1); }
          g.act('clock', 810400);
          btn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 92, pointerType: 'touch', clientX: r.left - 30, clientY: cy, bubbles: true, cancelable: true }));
          g.act('clock', 810430); g.step(0);
          const red30 = { vis: readVis(), pwr: readPwr() };
          g.applySettings({ motion: 'full' });
          return {
            pulledVis, pulledPwr, physNow, at0, at35, at110, red30,
            ballMoved: Math.abs(afterSt.physics.balls[0].y - y0),
            inLane: afterSt.ball.inLane,
            relaxPlayed: afterSt.audio.played.filter((n) => n === 'plungerRelax').length - beforeRelax,
            relaxAudible: afterSt.audio.audible.filter((n) => n === 'plungerRelax').length - beforeAud,
            pan: afterSt.audio.pans.plungerRelax,
          };
        }, tier === '2d');
        t.equal([res.physNow.holding, res.physNow.pull, res.physNow.vel], [false, 0, 0], `${tier}: physics resets immediately with zero-fire safety`);
        t.expect(res.ballMoved < 1 && res.inLane, `${tier}: ball stays at rest in shooter lane after cancel`);
        t.expect(res.relaxPlayed >= 1 && res.relaxAudible >= 1 && res.pan === 0.7, `${tier}: soft plungerRelax plays immediately panned at +0.7: ${JSON.stringify(res)}`);
        t.expect(res.pulledVis > 12 && res.at35.vis > 1 && res.at35.vis < res.at0.vis && res.at110.vis === 0,
          `${tier}: plunger glides smoothly over 90 ms (${res.at0.vis} -> ${res.at35.vis} -> ${res.at110.vis})`);
        t.expect(res.pulledPwr > 0.25 && res.at35.pwr > 0.02 && res.at35.pwr < res.at0.pwr && res.at110.pwr === 0,
          `${tier}: #power bar glides smoothly over 90 ms (${res.at0.pwr} -> ${res.at35.pwr} -> ${res.at110.pwr})`);
        t.equal([res.red30.vis, res.red30.pwr], [0, 0], `${tier}: reduced motion snaps cancel immediately to 0`);
      }

      // 3. Pausing while holding Space plays plungerRelax immediately on pause (NOT delayed to resume)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 40);
      const pauseRes = await t.page.evaluate(() => {
        const g = window.__game;
        const count = () => g.getState().audio.audible.filter((n) => n === 'plungerRelax').length;
        const c0 = count();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        for (let k = 0; k < 45; k++) g.step(1);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        const onPause = count() - c0;
        const screen = g.getState().screen;
        const pulledAfterPause = g.getState().physics.plunger.pull;
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
        g.pause(); g.step(2);
        const afterResume = count() - c0;
        return { screen, pulledAfterPause, onPause, afterResume };
      });
      t.equal([pauseRes.screen, pauseRes.pulledAfterPause, pauseRes.onPause, pauseRes.afterResume], ['pause', 0, 1, 1],
        'pausing while holding Space fires plungerRelax immediately once (never delayed to resume): ' + JSON.stringify(pauseRes));

      await t.game('act', 'clock', null);
      await t.game('act', 'tier', s0.tier || 'high');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-05 (Node)
  {
    name: 'W4-S2-05 shakeOffset2D computes age-anchored directional 2D recoil (nudgeL -X, nudgeR +X, nudgeU -Y with 0 X, tilt shudder, kickback), decays to [0,0], and is strictly [0,0] under reduced motion',
    node: true,
    async run(t) {
      t.equal(shakeOffset2D([], 10, false), [0, 0], 'no active effects -> [0, 0]');
      const l0 = shakeOffset2D([{ k: 'shake', dir: 'nudgeL', t: 10 }], 10, false);
      const l0b = shakeOffset2D([{ k: 'shake', dir: 'nudgeL', t: 10.017 }], 10.017, false);
      const r0 = shakeOffset2D([{ k: 'shake', dir: 'nudgeR', t: 10 }], 10, false);
      const u0 = shakeOffset2D([{ k: 'shake', dir: 'nudgeU', t: 10 }], 10, false);
      const u40 = shakeOffset2D([{ k: 'shake', dir: 'nudgeU', t: 10 }], 10.04, false);
      const t0 = shakeOffset2D([{ k: 'tilt', t: 10 }], 10, false);
      const kbL = shakeOffset2D([{ k: 'kickback', side: 'L', t: 10 }], 10, false);
      const end = shakeOffset2D([{ k: 'shake', dir: 'nudgeL', t: 10 }], 10.30, false);
      const red = shakeOffset2D([{ k: 'shake', dir: 'nudgeL', t: 10 }, { k: 'tilt', t: 10 }], 10, true);
      t.expect(l0[0] < -3.5 && l0[1] === 0, 'nudgeL shifts table -X with 0 Y: ' + JSON.stringify(l0));
      t.equal(l0, l0b, 'shakeOffset2D is age-anchored across clock phases');
      t.expect(r0[0] > 3.5 && r0[1] === 0, 'nudgeR shifts table +X with 0 Y: ' + JSON.stringify(r0));
      t.expect(u0[0] === 0 && u0[1] < -3.5 && u40[0] === 0, 'nudgeU shifts table -Y with exact 0 X throughout decay: ' + JSON.stringify([u0, u40]));
      t.expect(Math.abs(t0[0]) > 2 && Math.abs(t0[1]) > 1.5, 'tilt produces multi-axis shudder: ' + JSON.stringify(t0));
      t.expect(kbL[0] < -1 && kbL[1] < -1.5, 'left kickback delivers solenoid impulse: ' + JSON.stringify(kbL));
      t.equal(end, [0, 0], 'shake settles cleanly to [0, 0] after 250 ms');
      t.equal(red, [0, 0], 'reduced motion strictly suppresses all 2D canvas translation');
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-S2-05 (Browser)
  {
    name: 'W4-S2-05 2D fallback kinetic parity: directional nudge/tilt shake (pixel-verified, 0 when reduced), bumper expand/ring pulse, slingshot rubber kick/edge flash, Bathhouse target hit flare, rotating spinner, and outlane kickback pulse',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state();
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('act', 'tier', '2d');
      await t.waitFrames(4);
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 120);

      const res = await t.page.evaluate(() => {
        const g = window.__game, c = document.getElementById('c2d'), ctx = c.getContext('2d');
        const snap = (xMm, yMm, half = 36) => {
          const r = c.getBoundingClientRect(), k = c.width / r.width, p = g.viewScreen(xMm, yMm);
          const x = Math.max(0, Math.min(c.width - half * 2, Math.round(p[0] * k) - half));
          const y = Math.max(0, Math.min(c.height - half * 2, Math.round(p[1] * k) - half));
          return Array.from(ctx.getImageData(x, y, half * 2, half * 2).data);
        };
        const diffPx = (a, b) => {
          let n = 0;
          for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
          return n;
        };

        // 1. Directional nudge shake + tilt shudder on #c2d (measured on static Arlington region far from ball, and zero under reduced motion)
        g.setState({ ball: { inLane: false, saveUntil: 0 }, player: { bob: 0, warnings: 0, tilted: false } });
        g.act('placeBall', 250, 300, 0, 0);
        g.act('clock', 900000); g.step(0);
        const calmTable = snap(254, 766, 60);
        const quietInfo = g.vfxInfo();

        g.act('nudge', 'left'); g.step(1);
        const nL = g.vfxInfo().shake;
        const leftShiftPx = diffPx(calmTable, snap(254, 766, 60));

        g.act('clock', 901000); g.step(0);
        g.setState({ player: { bob: 0, warnings: 0, tilted: false } });
        g.act('nudge', 'right'); g.step(1);
        const nR = g.vfxInfo().shake;

        g.act('clock', 902000); g.step(0);
        g.setState({ player: { bob: 0, warnings: 0, tilted: false } });
        g.act('nudge', 'up'); g.step(1);
        const nU = g.vfxInfo().shake;

        g.act('clock', 903000); g.step(0);
        g.setState({ player: { bob: 1.5, warnings: 2, tilted: false } });
        g.act('nudge', 'up'); g.step(1);
        const tiltShake = g.vfxInfo().shake;

        // Expire tilt, switch to reduced motion, nudge -> strictly [0, 0] and 0 shifted pixels on static Arlington region
        g.applySettings({ motion: 'reduced' });
        g.setState({ player: { bob: 0, warnings: 0, tilted: false } });
        g.act('placeBall', 250, 300, 0, 0);
        g.act('clock', 904000); g.step(0);
        const redBefore = snap(254, 766, 60);
        g.act('nudge', 'left'); g.step(1);
        const redShake = g.vfxInfo().shake;
        const redShiftPx = diffPx(redBefore, snap(254, 766, 60));
        g.applySettings({ motion: 'full' });

        // 2. Bumper expand + ring pulse
        g.act('clock', 910000); g.step(0);
        const bBefore = snap(150, 878, 40);
        g.act('switch', 'bumper1', 'bumper', 150); g.step(1);
        g.act('clock', 910025); g.step(0);
        const bInfo = g.vfxInfo(), bDiff = diffPx(bBefore, snap(150, 878, 40));

        // 3. Slingshot rubber kick/bow + edge flash (and 0 bow under reduced motion)
        g.act('clock', 920000); g.step(0);
        const sBefore = snap(118, 260, 42);
        g.act('switch', 'slingL', 'sling', 100); g.step(1);
        g.act('clock', 920055); g.step(0);
        const sInfo = g.vfxInfo(), sDiff = diffPx(sBefore, snap(118, 260, 42));
        g.applySettings({ motion: 'reduced' });
        g.act('clock', 921000); g.step(0);
        g.act('switch', 'slingL', 'sling', 100); g.step(1);
        g.act('clock', 921055); g.step(0);
        const sRed = g.vfxInfo();
        g.applySettings({ motion: 'full' });

        // 4. Bathhouse standup target hit flare
        g.act('clock', 930000); g.step(0);
        const tBefore = snap(195, 650, 40);
        g.act('switch', 'bhFordyce', 'target'); g.step(1);
        g.act('clock', 930025); g.step(0);
        const tInfo = g.vfxInfo(), tDiff = diffPx(tBefore, snap(195, 650, 40));

        // 5. Rotating spinner bar on spin cues
        g.act('clock', 940000); g.step(0);
        g.act('switch', 'spinner', 'spinner', 36); g.step(1);
        g.act('clock', 940035); g.step(0);
        const spFast = g.vfxInfo().spin;

        // 6. Outlane kickback pulse + solenoid kick
        g.act('clock', 950000); g.step(0);
        const kBefore = snap(35, 262, 42);
        g.act('switch', 'outL'); g.step(1);
        g.act('clock', 950025); g.step(0);
        const kInfo = g.vfxInfo(), kDiff = diffPx(kBefore, snap(35, 262, 42));

        return { quietInfo, nL, leftShiftPx, nR, nU, tiltShake, redShake, redShiftPx, bInfo, bDiff, sInfo, sDiff, sRed, tInfo, tDiff, spFast, kInfo, kDiff };
      });

      t.equal(res.quietInfo.shake, [0, 0], '2D starts with [0, 0] shake');
      t.expect(res.nL[0] < -3.5 && res.nL[1] === 0 && res.leftShiftPx > 80, `2D left nudge translates table -X (${JSON.stringify(res.nL)}, ${res.leftShiftPx} changed px)`);
      t.expect(res.nR[0] > 3.5 && res.nR[1] === 0, '2D right nudge translates table +X: ' + JSON.stringify(res.nR));
      t.expect(res.nU[0] === 0 && res.nU[1] < -3.5, '2D up nudge translates table -Y with exact 0 X: ' + JSON.stringify(res.nU));
      t.expect(Math.abs(res.tiltShake[0]) > 2 && Math.abs(res.tiltShake[1]) > 1.5, '2D tilt triggers multi-axis shudder: ' + JSON.stringify(res.tiltShake));
      t.equal([res.redShake, res.redShiftPx], [[0, 0], 0], '2D reduced motion strictly zeroes table shake translation');
      t.expect(res.bInfo.bumperPulse[0] > 0.6 && res.bInfo.rings >= 1 && res.bDiff >= 30, `2D bumper expand + ring pulse active (${JSON.stringify(res.bInfo.bumperPulse)}, ${res.bDiff} px)`);
      t.expect(res.sInfo.slingKick[0] > 3.5 && res.sInfo.slingKick[1] === 0 && res.sDiff >= 25, `2D slingL rubber bows outward & flashes (${JSON.stringify(res.sInfo.slingKick)}, ${res.sDiff} px)`);
      t.equal([res.sRed.slingKick[0], res.sRed.rings], [0, 0], '2D reduced motion keeps sling rigid with 0 rings');
      t.expect(res.tInfo.targetHits.includes('bhFordyce') && res.tDiff >= 20, `2D Bathhouse target hit flare active (${JSON.stringify(res.tInfo.targetHits)}, ${res.tDiff} px)`);
      t.expect(Math.abs(res.spFast.vel) > 2 && res.spFast.angle !== 0, '2D spinner rotates on spin cue: ' + JSON.stringify(res.spFast));
      t.expect(res.kInfo.kickback[0] > 0.7 && res.kInfo.kickback[1] === 0 && res.kDiff >= 25, `2D left outlane kickback pulses (${JSON.stringify(res.kInfo.kickback)}, ${res.kDiff} px)`);

      // Capture live 2D kinetic feedback screenshot (bumper + sling + target + kickback + spinner active together) for visual inspection
      await t.page.evaluate(() => {
        const g = window.__game;
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(60);
        g.setState({ ball: { inLane: false, saveUntil: 0 }, player: { bob: 0, warnings: 0, tilted: false } });
        g.act('placeBall', 250, 500, 0, 0);
        g.act('clock', 960000); g.step(0);
        g.act('switch', 'bumper1', 'bumper', 150);
        g.act('switch', 'slingL', 'sling', 100);
        g.act('switch', 'bhFordyce', 'target');
        g.act('switch', 'outL');
        g.act('switch', 'spinner', 'spinner', 36);
        g.step(1);
        g.act('clock', 960045); g.step(0);
      });
      await shot(t, 'w4-s2-05-2d-kinetic');

      await t.game('act', 'clock', null);
      await t.game('act', 'tier', s0.tier || 'high');
    },
  },
];
