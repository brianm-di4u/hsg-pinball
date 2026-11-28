// Pipeline wave 4, batch W4-B15: W4-S4-12 (90 ms damped plunger-cancel visual return glide + soft spring-relax click)
// and W4-S2-05 (2D fallback kinetic feedback parity).
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { cancelPlunger, setPlunger, step } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, plunger, plungerCancel } from '../src/js/sim/rules.js';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';
import { PLUNGER_ANIM, plungerCancelPull } from '../src/js/gfx/view2d.js';

const T = compileTable(spec);
const fresh = (seed = 51) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };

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
];
