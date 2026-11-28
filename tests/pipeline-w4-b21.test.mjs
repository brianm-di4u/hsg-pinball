// Pipeline wave 4, batch W4-B21: WF-6 technical_polish
// (W6-P-N04: audiokit dead[] cleanup when Music & Ambience stop, autoPause during bonus + pause() launchPtr cleanup).
import { audio, unlock, setVolumes, startMusic, stopMusic, pauseAudio, resumeAudio, audioNow } from '../src/js/ui/audio.js';

function makeLifecycleAudioCtx() {
  const nodes = [];
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  const param = (val = 0) => ({
    value: val,
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  const mkNode = (kind) => {
    const o = {
      kind, loop: false, started: 0, stopped: 0, disconnected: 0,
      gain: param(1), frequency: param(0), Q: { value: 0 }, pan: param(0), delayTime: { value: 0 }, detune: { value: 0 },
      threshold: param(0), ratio: param(1), attack: param(0), release: param(0),
      connect(x) { return x; },
      start() { o.started++; },
      stop() { o.stopped++; },
      disconnect() { o.disconnected++; },
    };
    nodes.push(o);
    return new Proxy(o, { get: (t, k) => (k in t ? t[k] : stub()), set: (t, k, v) => { t[k] = v; return true; } });
  };
  class FakeCtx {
    constructor() {
      this.currentTime = 1.0;
      this.sampleRate = 22050;
      this.state = 'running';
      this.destination = { kind: 'destination' };
      FakeCtx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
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
  return { FakeCtx, nodes };
}

async function waitFor(pred, maxMs = 1500) {
  const t0 = Date.now();
  while (!pred() && Date.now() - t0 < maxMs) await new Promise((r) => setTimeout(r, 15));
  return pred();
}

export const tests = [
  {
    name: 'W6-P-N04 turning off Music & Ambience (or calling stopMusic) keeps the audiokit cleanup sweep alive until all retired looping noise/LFO nodes stop & disconnect, then stops the interval',
    node: true,
    async run(t) {
      const { FakeCtx, nodes } = makeLifecycleAudioCtx();
      globalThis.window = { AudioContext: FakeCtx };
      try {
        unlock();
        const c = FakeCtx.last;
        c.currentTime = 10.0;
        setVolumes({ sound: true, music: true, ambience: true, muted: false });
        startMusic('main', null, true);

        const activeLoops = nodes.filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        const activeLfos = nodes.filter((n) => n.kind === 'osc' && n.started > 0 && n.stopped === 0);
        t.expect(activeLoops.length >= 2, 'ambience beds started looping noise sources: ' + activeLoops.length);
        t.expect(activeLfos.length >= 1, 'ambience beds started continuous LFO oscillators: ' + activeLfos.length);
        t.equal(audioNow().kitRunning, true, 'scheduler interval running while music & ambience play');

        // 1. Disable both Music & Ambience in Settings (triggers startMusic -> stop(1) / stop(1.5) -> k.stop())
        c.currentTime = 11.0;
        setVolumes({ music: false, ambience: false });
        t.equal([audioNow().music, audioNow().ambience], [null, null], 'both music and ambience are stopped');
        t.equal(audioNow().deadCount, 2, 'both retired sub-buses queued in dead[]');
        t.equal(audioNow().kitRunning, true, 'cleanup sweep stays alive while dead[] is non-empty');

        // Advance past music fade (11.0 + 0.03 + 1.0 + 0.2 = 12.23) but before ambience fade (12.73)
        c.currentTime = 12.35;
        t.expect(await waitFor(() => audioNow().deadCount === 1), 'music retired group swept after 1.2 s fade (deadCount -> 1)');
        t.equal(audioNow().kitRunning, true, 'cleanup sweep still alive while ambience group awaits fade end');

        // Advance past ambience fade (11.0 + 0.03 + 1.5 + 0.2 = 12.73)
        c.currentTime = 12.9;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'ambience retired group swept and interval auto-stopped once dead[] is empty');
        t.expect(activeLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'every retired looping AudioBufferSourceNode was stopped and disconnected');
        t.expect(activeLfos.every((n) => n.stopped > 0 && n.disconnected > 0), 'every retired continuous LFO OscillatorNode was stopped and disconnected');

        // 2. Direct stopMusic() path also drains dead[] cleanly and stops the interval
        const prevLen = nodes.length;
        c.currentTime = 20.0;
        setVolumes({ music: true, ambience: true });
        startMusic('mode', 'derby', { now: true, fade: 0.5 });
        const derbyLoops = nodes.slice(prevLen).filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        t.expect(derbyLoops.length >= 1, 'Derby ambience started looping bed');
        c.currentTime = 21.0;
        stopMusic();
        t.expect(audioNow().deadCount >= 2 && audioNow().kitRunning, 'stopMusic() keeps sweep alive until dead[] empties');
        c.currentTime = 23.0;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'stopMusic() sweeps dead[] and stops interval');
        t.expect(derbyLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'stopMusic() stopped and disconnected every retired Derby looping bed');

        // 3. Turning off Music & Ambience while paused (held === true, ctx running) also sweeps dead[] and stops interval
        const prevLen2 = nodes.length;
        c.currentTime = 30.0;
        startMusic('main', null, true);
        const pauseLoops = nodes.slice(prevLen2).filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        pauseAudio();
        c.currentTime = 31.0;
        setVolumes({ music: false, ambience: false });
        t.expect(audioNow().deadCount >= 2 && audioNow().kitRunning, 'paused off-switch keeps sweep alive');
        c.currentTime = 33.0;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'paused off-switch drains dead[] and stops interval');
        t.expect(pauseLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'paused off-switch stopped and disconnected all looping beds');
        resumeAudio();
      } finally {
        if (FakeCtx.last) FakeCtx.last.state = 'closed';
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false; audio.music = true; audio.ambience = true;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W6-P-N04 live browser: disabling Music & Ambience drains audiokit dead[] and stops interval; window.blur & visibilitychange during bonus pause before nextBall(), and pause() clears launchPtr',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, music: true, ambience: true });
      await t.page.click('#b-play');
      await t.page.waitForFunction(() => {
        const a = window.__game.getState().audio;
        return a.state === 'running' && a.music === 'main' && a.ambience === 'springs' && a.kitRunning;
      }, null, { timeout: 10000 });

      // 1. Live audio: disable both Music & Ambience -> deadCount > 0 then drains to 0 and stops kit interval
      await t.game('applySettings', { music: false, ambience: false });
      const mid = (await t.state()).audio;
      t.expect(mid.deadCount >= 2 && mid.kitRunning, 'disabling both queues retired groups and keeps sweep alive: ' + JSON.stringify({ deadCount: mid.deadCount, kitRunning: mid.kitRunning }));
      await t.page.waitForFunction(() => {
        const a = window.__game.getState().audio;
        return a.deadCount === 0 && !a.kitRunning;
      }, null, { timeout: 5000 });
      const afterAudio = (await t.state()).audio;
      t.equal([afterAudio.deadCount, afterAudio.kitRunning], [0, false], 'live AudioContext drains dead[] to 0 and stops kit interval cleanly');
      await t.game('applySettings', { music: true, ambience: true });

      // 2. window.blur during G.scene === 'bonus' pauses cleanly and freezes bonus before nextBall()
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.page.waitForFunction(() => window.__game.getState().scene === 'bonus', null, { timeout: 5000 });
      const b0 = await t.state();
      t.equal([b0.scene, b0.player.ball, b0.paused, b0.physics.balls.length], ['bonus', 1, false, 0], 'entered bonus interlude on Ball 1 with 0 balls');

      await t.page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause' && window.__game.getState().paused, null, { timeout: 5000 });
      const bPaused = await t.state();
      t.equal([bPaused.scene, bPaused.player.ball, bPaused.screen], ['bonus', 1, 'pause'], 'window.blur during bonus opens Pause and holds Ball 1 bonus');

      // Confirm sim does NOT advance unattended into Ball 2 while paused
      const tFrozen = bPaused.t;
      await t.waitFrames(15);
      const bStill = await t.state();
      t.equal([bStill.scene, bStill.player.ball, bStill.t], ['bonus', 1, tFrozen], 'bonus stays frozen at exact sim time while unfocused/paused');

      // Resume -> bonus completes normally into Ball 2
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().screen === null && !window.__game.getState().paused, null, { timeout: 5000 });
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().player.ball === 2, null, { timeout: 6000 });

      // 3. visibilitychange (tab hidden) during bonus also pauses cleanly
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.page.waitForFunction(() => window.__game.getState().scene === 'bonus', null, { timeout: 5000 });
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause' && window.__game.getState().paused, null, { timeout: 5000 });
      t.equal((await t.state()).scene, 'bonus', 'hidden tab during bonus pauses cleanly');
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().player.ball === 3, null, { timeout: 6000 });

      // 4. pause() clears launchPtr while Launch button is held
      await t.page.evaluate(() => {
        const b = document.getElementById('b-launch');
        const r = b.getBoundingClientRect();
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
      });
      await t.page.waitForFunction(() => window.__game.inputInfo().launchHeld === true, null, { timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 3000 });
      t.equal((await t.game('inputInfo')).launchHeld, false, 'pause() clears launchPtr');
    },
  },
];
