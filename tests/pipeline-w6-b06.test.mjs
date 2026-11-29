// Pipeline wave 6, batch W6-B06 (W6-A): the mode-start cue (W6-S5-02), the climax cue peaks (W6-S6-10) and the Title's difficulty label
// (W6-S5-03). Locked specifics: wf-6/CONTRACT.md section 6 ("Audio tiers", "Title difficulty pill").
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

// a WebAudio context that only records what is built (as tests/pipeline-w4-b14's spy)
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
    cancelAndHoldAtTime: (t) => calls.push(['hold', t]),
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
    constructor() { this.currentTime = 10; this.sampleRate = 22050; this.state = 'running'; this.destination = { kind: 'destination' }; Ctx.last = this; }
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
    createConstantSource() { return mkNode('const'); }
  }
  return { Ctx, nodes };
}
// the oscillators one cue builds: wave, start time, start pitch and the peak of its envelope (the gain stage its filter chain ends in)
function oscsOf(nodes, from) {
  return nodes.slice(from).filter((n) => n.kind === 'osc').map((n) => {
    let g = n.outs[0];
    while (g && g.kind !== 'gain' && g.outs) g = g.outs[0];
    const pk = g && g.gCalls ? g.gCalls.find((c) => c[0] === 'exp') : null;
    return { type: n.type, f: n.fCalls[0][1], at: n.fCalls[0][2], peak: pk ? pk[1] : null };
  });
}
const pcOf = (f) => ((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12;

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W6-S5-02
  {
    name: 'W6-S5-02 the mode start is a Tier-2 milestone: its four key-locked sawtooth brass notes (G C E G over C major, 0.12 s apart) peak at 0.11-0.12 (they were 0.07), the thunk stays under the first, and a short sine sub on the tonic sounds under the last, at t + 0.36',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        audio.hold = false;
        stopMusic();
        const t0 = (Ctx.last.currentTime += 1), b0 = nodes.length;
        sfx('modeStart', 1, 0, {});
        const os = oscsOf(nodes, b0);
        const saws = os.filter((o) => o.type === 'sawtooth');
        t.equal(saws.length, 4, 'four brass notes');
        t.equal(saws.map((o) => pcOf(o.f)), [7, 0, 4, 7], 'on degrees -3, 0, 2, 4 of C major (no music: the fallback key)');
        t.equal(saws.map((o) => +(o.at - t0).toFixed(3)), [0, 0.12, 0.24, 0.36], 'struck 0.12 s apart');
        // G(0.4) spreads each gain by at most +/-0.4 dB (x 0.955 to 1.047)
        for (const o of saws) t.expect(o.peak >= 0.11 * 0.95 && o.peak <= 0.12 * 1.05, `each note peaks at 0.11-0.12 (+/- its 0.4 dB jitter), not 0.07: ${o.peak}`);
        const subs = os.filter((o) => o.type === 'sine' && o.f < 100);
        t.expect(subs.some((o) => Math.abs(o.at - t0) < 1e-6 && Math.abs(o.f - 60) < 1), 'the 60 Hz thunk under the first note: ' + JSON.stringify(subs));
        const sub = subs.find((o) => Math.abs(o.at - (t0 + 0.36)) < 1e-6);
        t.expect(!!sub, 'a sub under the last note, at t + 0.36: ' + JSON.stringify(subs));
        if (sub) {
          t.equal(pcOf(sub.f), 0, `the sub is on the tonic (C): ${sub.f.toFixed(1)} Hz`);
          t.expect(sub.f > 40 && sub.f < 100, `and it is a sub (40-100 Hz): ${sub.f.toFixed(1)} Hz`);
          t.expect(sub.peak >= 0.3 * 0.95 && sub.peak <= 0.3 * 1.05, `at 0.3 (+/- 0.4 dB): ${sub.peak}`);
        }
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  // ------------------------------------------------------------------------------------------------------ W6-S6-10
  {
    name: 'W6-S6-10 the wizard and goal (achieve) cues are trimmed as a whole, 1 dB each: every layer of the wizard and every note of achieve is built at its old gain x 10^(-1/20), so the shape of each cue is unchanged',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      const TRIM = 10 ** (-1 / 20);
      try {
        unlock();
        audio.hold = false;
        stopMusic();
        let b0 = nodes.length;
        Ctx.last.currentTime += 1;
        sfx('achieve', 1, 0, {});
        const ach = oscsOf(nodes, b0);
        // achieve has no gain jitter: three triangle notes at 0.45 x 0.46, their octave sines at 0.45 x 0.17, a 392 Hz sine at 0.45 x 0.29
        const want = [...[0, 1, 2].flatMap(() => [0.45 * 0.46, 0.45 * 0.17]), 0.45 * 0.29].map((g) => +(g * TRIM).toFixed(5));
        t.equal(ach.map((o) => +o.peak.toFixed(5)), want, 'achieve: every note at its old gain, 1 dB down');
        b0 = nodes.length;
        Ctx.last.currentTime += 3;
        sfx('wizard', 1, 0, {});
        const wiz = oscsOf(nodes, b0);
        const saws = wiz.filter((o) => o.type === 'sawtooth');
        t.equal(saws.length, 6, 'the wizard chord: three voices, each doubled');
        for (const o of saws) t.expect(Math.abs(o.peak - 0.068 * TRIM) < 1e-9, `each chord voice at 0.068, 1 dB down: ${o.peak}`);
        const sub = wiz.find((o) => o.type === 'sine' && o.f < 60 && Math.abs(o.peak - 0.23 * TRIM) <= 0.23 * TRIM * 0.05);
        t.expect(!!sub, 'the 49 Hz swell at 0.23, 1 dB down (+/- its 0.4 dB jitter): ' + JSON.stringify(wiz.filter((o) => o.f < 60)));
        const bells = wiz.filter((o) => o.type === 'sine' && o.f > 500 && o.f < 800).map((o) => +o.peak.toFixed(5));
        t.equal(bells, [0.15, 0.13].map((g) => +(g * TRIM).toFixed(5)), 'the two bells at 0.15 and 0.13, 1 dB down');
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W6-S6-10 at the shipped volume (0.8) five renders of the wizard cue each peak at 0.44 or under (WF-4 Tier 1) and five of the goal cue (achieve) at 0.26 or under (Tier 4), with their medians still in their tiers',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const five = async (n) => { const ps = []; for (let i = 0; i < 5; i++) ps.push((await t.page.evaluate((x) => window.__game.cueRender(x, { seconds: 2.5 }), n)).peak); return ps.sort((a, b) => a - b); };
      const w = await five('wizard'), a = await five('achieve');
      t.log(`W6-S6-10 peaks at vol 0.8: wizard ${w.join(', ')}; achieve ${a.join(', ')}`);
      t.expect(w[4] <= 0.44, `the wizard's loudest of five renders is 0.44 or under: ${w[4]}`);
      t.expect(w[2] >= 0.34, `and its median is still Tier 1 (0.34 or over): ${w[2]}`);
      t.expect(a[4] <= 0.26, `achieve's loudest of five renders is 0.26 or under: ${a[4]}`);
      t.expect(a[2] >= 0.22, `and its median is still Tier 4 (0.22 or over): ${a[2]}`);
    },
  },
];
