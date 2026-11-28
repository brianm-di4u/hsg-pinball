// Pipeline wave 4, batch W4-B16: Ruling 62(b) audio context rate-limit reset + WF-5 ui_ecosystem (W5-P-N05, W5-S2-03; W5-S4-13 & W5-S5-11 verified already_done).
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

function makeAudioSpy(startTime = 10) {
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
      this.currentTime = startTime; this.sampleRate = 22050; this.state = 'running';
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
  // ---------------------------------------------------------------------------------------------- Ruling 62(b)
  {
    name: 'Ruling 62(b) unlock() clears stale audio.last timestamps so a new AudioContext at an earlier currentTime never suppresses rate-limited cues like target',
    node: true,
    async run(t) {
      const saved = { ctx: audio.ctx, on: audio.on, hold: audio.hold, paused: audio.paused, muted: audio.muted, last: { ...audio.last } };
      try {
        // Simulate an earlier AudioContext advancing currentTime to 25 and firing target
        const spy1 = makeAudioSpy(25);
        globalThis.window = { AudioContext: spy1.Ctx };
        audio.ctx = null; audio.on = true; audio.hold = false; audio.paused = false; audio.muted = false;
        unlock();
        sfx('target', 1, 0, { n: 0 });
        t.equal(audio.last.target, 25, 'first context recorded audio.last.target at 25');
        stopMusic();
        audio.ctx = null;

        // Fresh AudioContext starting at currentTime = 10 (< 25): unlock() must clear audio.last so target plays
        const spy2 = makeAudioSpy(10);
        globalThis.window = { AudioContext: spy2.Ctx };
        unlock();
        t.equal(audio.last.target, undefined, 'unlock() cleared stale audio.last timestamps for fresh AudioContext');
        const b0 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 1 });
        const oscs = spy2.nodes.slice(b0).filter((n) => n.kind === 'osc');
        t.expect(oscs.length >= 2, `target emitted oscillators on fresh AudioContext at earlier currentTime (${oscs.length})`);
        t.equal(audio.last.target, 10, 'fresh context recorded audio.last.target at 10');

        // Rate limit still enforces LIMIT.target (40 ms) within the same AudioContext
        spy2.Ctx.last.currentTime = 10.01;
        const b1 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 2 });
        t.equal(spy2.nodes.slice(b1).filter((n) => n.kind === 'osc').length, 0, 'repeat target within 40 ms is still rate-limited');
        spy2.Ctx.last.currentTime = 10.06;
        const b2 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 2 });
        t.expect(spy2.nodes.slice(b2).filter((n) => n.kind === 'osc').length >= 2, 'target after 40 ms plays again');
      } finally {
        stopMusic();
        Object.assign(audio, saved);
        delete globalThis.window;
      }
    },
  },
];
