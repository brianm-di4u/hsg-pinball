// Pipeline wave 3, batch W3-B07: sonic information & audio engineering (W4-S4-02, W4-S4-01, W4-P-N03, W4-P-N04).
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

function makeGraphSpy() {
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
      id: nodes.length, kind, outs, gCalls, fCalls, lp: null,
      type: '',
      gain: param(gCalls, 1),
      frequency: param(fCalls, 0),
      Q: { value: 0 },
      pan: param([], 0),
      buffer: null,
      curve: null,
      oversample: 'none',
      connect(x) { outs.push(x && x._raw ? x._raw : x); return x; },
      start() {}, stop() {}, disconnect() {},
    };
    o._raw = o;
    const p = new Proxy(o, { get: (_, k) => (k in o ? o[k] : stub()), set: (_, k, v) => { o[k] = v; return true; } });
    nodes.push(o);
    return p;
  };
  class Ctx {
    constructor() {
      this.currentTime = 1;
      this.sampleRate = 22050;
      this.state = 'running';
      this.destination = { kind: 'destination' };
      this.nodes = nodes;
      this.buffers = [];
      Ctx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) {
      const chs = Array.from({ length: ch }, () => new Float32Array(len));
      const buf = { numberOfChannels: ch, length: len, getChannelData: (i) => chs[i] };
      this.buffers.push(buf);
      return buf;
    }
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
  // ---------------------------------------------------------------------------------------------- W4-S4-02
  {
    name: 'W4-S4-02 live reverb routes 180 Hz HPF -> 4.2 kHz LPF -> progressively HF-damped IR -> wet -> sfxBus, keeps < 80 Hz sub-bass dry, and applies warm 1.8-4.5 kHz LPF + sculpted ADSR to square/saw cues',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeGraphSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const c = Ctx.last;
        // 1. Reverb chain: HPF(180) -> LPF(4200) -> Convolver -> wet(0.18) -> sfxBus (NOT master!)
        const master = nodes.find((n) => n.kind === 'gain' && n.lp);
        const sfxBus = nodes.find((n) => n.kind === 'gain' && n !== master && n.outs.includes(master));
        const conv = nodes.find((n) => n.kind === 'conv');
        t.expect(!!master && !!sfxBus && !!conv, 'live graph builds master, sfxBus, and convolver');
        const verbHp = nodes.find((n) => n.kind === 'biquad' && n.type === 'highpass' && n.frequency.value === 180);
        const verbLp = nodes.find((n) => n.kind === 'biquad' && n.type === 'lowpass' && n.frequency.value === 4200);
        t.expect(!!verbHp && !!verbLp, '180 Hz HPF and 4.2 kHz LPF sit ahead of reverb');
        t.expect(verbHp.outs.includes(verbLp) && verbLp.outs.includes(conv), 'reverb input feeds 180 Hz HPF -> 4.2 kHz LPF -> convolver');
        const wet = conv.outs[0];
        t.expect(wet && wet.kind === 'gain' && Math.abs(wet.gain.value - 0.18) < 1e-6, 'convolver feeds 0.18 wet gain');
        t.expect(wet.outs.includes(sfxBus) && !wet.outs.includes(master), 'wet reverb routes into sfxBus (not master)');

        // 2. Progressively HF-damped IR: late tail zero-crossing rate is substantially lower than early reflections
        const ir = conv.buffer.getChannelData(0);
        const zcr = (a, b) => { let z = 0; for (let i = a + 1; i < b; i++) if ((ir[i] < 0) !== (ir[i - 1] < 0)) z++; return z / (b - a); };
        const earlyZcr = zcr(0, Math.floor(ir.length * 0.15));
        const lateZcr = zcr(Math.floor(ir.length * 0.6), Math.floor(ir.length * 0.9));
        t.expect(earlyZcr > lateZcr * 1.4, `IR progressively damps highs: early ZCR ${earlyZcr.toFixed(3)} vs late ${lateZcr.toFixed(3)}`);

        // 3. < 80 Hz sub-bass stays strictly dry (never connects to verbHp)
        const beforeCount = nodes.length;
        sfx('wizard');
        const wizNodes = nodes.slice(beforeCount);
        const subOscs = wizNodes.filter((n) => n.kind === 'osc' && n.fCalls.some((x) => x[0] === 'set' && x[1] < 80));
        t.expect(subOscs.length >= 2, 'wizard emits < 80 Hz sub oscillators: ' + subOscs.length);
        for (const so of subOscs) {
          // Walk its chain to its gain node and confirm it does NOT connect to verbHp
          let cur = so.outs[0];
          while (cur && cur.kind === 'biquad') cur = cur.outs[0];
          const hitsVerb = cur && cur.outs && cur.outs.some((o) => o.type === 'highpass' && o.frequency.value === 180);
          t.equal(!!hitsVerb, false, 'sub-bass oscillator (< 80 Hz) stays strictly dry');
        }

        // 4. Square/saw cues keep vintage waveforms (CD-WF4-06) with warm 1.8-4.5 kHz low-pass EQ and sculpted ADSR / anticipation swells
        const beforeJp = nodes.length;
        sfx('jackpot');
        const jpNodes = nodes.slice(beforeJp);
        const jpRich = jpNodes.filter((n) => n.kind === 'osc' && (n.type === 'sawtooth' || n.type === 'square'));
        t.expect(jpRich.length >= 4, 'CD-WF4-06: jackpot retains sawtooth/square brass voices');
        for (const o of jpRich) {
          const fl = o.outs[0];
          t.expect(fl && fl.kind === 'biquad' && fl.type === 'lowpass' && fl.frequency.value >= 1800 && fl.frequency.value <= 4500,
            `jackpot ${o.type} routed through warm 1.8-4.5 kHz LPF (got ${fl && fl.frequency && fl.frequency.value})`);
        }
        // Sculpted ADSR on held jackpot brass: has attack -> decay -> sustain hold -> release (>= 4 gain automation points)
        const jpHeld = jpNodes.filter((n) => n.kind === 'gain' && n.gCalls.length >= 4);
        t.expect(jpHeld.length >= 2, 'jackpot held brass uses multi-stage ADSR envelope');

        // Anticipation swell (>= 0.15 s attack) on multiball / wizard
        const beforeMb = nodes.length;
        sfx('multiball');
        const mbNodes = nodes.slice(beforeMb);
        const hasSwell = mbNodes.some((n) => n.kind === 'gain' && n.gCalls.length >= 2 && n.gCalls[0][0] === 'set' && n.gCalls[1][0] === 'exp' && (n.gCalls[1][2] - n.gCalls[0][2]) >= 0.15);
        t.expect(hasSwell, 'multiball anticipation swell uses >= 150 ms attack');

        // Fast 1-2 ms transient attack on solenoid/impact cues
        const beforeFlip = nodes.length;
        sfx('flip');
        const flipNodes = nodes.slice(beforeFlip);
        const fastAtt = flipNodes.some((n) => n.kind === 'gain' && n.gCalls.length >= 2 && n.gCalls[0][0] === 'set' && n.gCalls[1][0] === 'exp' && (n.gCalls[1][2] - n.gCalls[0][2]) <= 0.0025);
        t.expect(fastAtt, 'flip solenoid transient uses 1-2 ms attack');
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S4-02 offline cueRender routes wet reverb through sfxBus: sfxVol = 0 silences both dry and wet reverb completely',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      for (const name of ['bumper', 'jackpot', 'wizard', 'complete', 'extraBall']) {
        const silent = await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 2, sfxVol: 0 }), name);
        const normal = await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 2, sfxVol: 1 }), name);
        t.equal(silent.peak, 0, `${name} at sfxVol=0 has zero wet reverb leak (peak ${silent.peak})`);
        t.expect(normal.peak > 0.15, `${name} at sfxVol=1 still sounds normally (peak ${normal.peak})`);
      }
    },
  },
];
