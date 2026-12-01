// Pipeline wave 3, batch W3-B07: sonic information & audio engineering (W4-S4-02, W4-S4-01, W4-P-N03, W4-P-N04).
import { audio, unlock, sfx, setVolumes, startMusic, stopMusic, pauseAudio, suspendAudio, unsuspendAudio, resumeAudio } from '../src/js/ui/audio.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick } from '../src/js/sim/rules.js';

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
  // ---------------------------------------------------------------------------------------------- W4-S4-01
  {
    name: 'W4-S4-01 tilted NO BONUS emits descending noBonus groan (never ascending bonus arpeggio) and nudge synthesizes layered 95->48 Hz cabinet thud + 350 Hz knock',
    node: true,
    async run(t) {
      const T = compileTable(spec);
      const G = createGame(T, { seed: 9 });
      newGame(G, { balls: 3, seed: 9 });
      G.cues.length = 0;
      G.player.tilted = true;
      G.ball.saveUntil = 0; G.ball.inLane = false; G.ball.launched = true;
      G.w.events.push({ t: 'drain', ball: G.w.balls[0].id, x: 240 });
      tick(G);
      const soundNames = G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
      t.expect(soundNames.includes('noBonus'), 'tilted drain emits noBonus: ' + soundNames.join(','));
      t.expect(!soundNames.includes('bonus'), 'tilted drain never emits ascending bonus arpeggio');

      // Verify noBonus descends in frequency and nudge has 95->48 Hz body + 350 Hz bandpass knock
      const { Ctx, nodes } = makeGraphSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const b0 = nodes.length;
        sfx('noBonus');
        const nbOscs = nodes.slice(b0).filter((n) => n.kind === 'osc');
        t.expect(nbOscs.length >= 2, 'noBonus synthesizes layered oscillators');
        t.expect(nbOscs.every((o) => {
          const s = o.fCalls.find((x) => x[0] === 'set'), r = o.fCalls.find((x) => x[0] === 'exp');
          return s && r && r[1] < s[1];
        }), 'every noBonus oscillator descends in pitch');

        const n0 = nodes.length;
        sfx('nudge');
        const nNodes = nodes.slice(n0);
        const body = nNodes.find((n) => n.kind === 'osc' && n.type === 'sine');
        const knock = nNodes.find((n) => n.kind === 'biquad' && n.type === 'bandpass' && n.frequency.value >= 250 && n.frequency.value <= 450);
        t.expect(!!body && !!knock, 'nudge layers sine cabinet-thud body with ~350 Hz bandpass knock');
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S4-01 4-tier loudness hierarchy at default vol 0.8 (Climax 0.34-0.44, Hazards 0.26-0.36, Primary 0.18-0.28, Routine wall<=0.22 / saveEnd~0.24 / achieve~0.26)',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const med = async (name, opts = {}, reps = 5) => {
        const ps = [];
        for (let i = 0; i < reps; i++) ps.push((await t.page.evaluate(([n, o]) => window.__game.cueRender(n, o), [name, { seconds: 2.5, ...opts }])).peak);
        ps.sort((a, b) => a - b);
        return ps[Math.floor(ps.length / 2)];
      };
      const tier1 = ['wizard', 'superJackpot', 'jackpot', 'multiball', 'extraBall', 'boil', 'complete'];
      const tier2 = ['tilt', 'warning', 'outlane', 'hurry', 'save', 'nudge', 'modeStart'];   // modeStart: W6-S5-02, the mode start is a Tier-2 milestone
      const tier3 = ['flip', 'bumper', 'sling', 'target', 'combo', 'rampMade', 'orbit', 'towerUp', 'spa'];
      const res = {};
      for (const n of [...tier1, ...tier2, ...tier3, 'wall', 'saveEnd', 'achieve', 'noBonus']) res[n] = await med(n);
      t.log('W4-S4-01 median peaks (vol 0.8): ' + JSON.stringify(res));
      for (const n of tier1) t.expect(res[n] >= 0.34 && res[n] <= 0.44, `Tier 1 ${n} in [0.34, 0.44]: ${res[n]}`);
      for (const n of tier2) t.expect(res[n] >= 0.26 && res[n] <= 0.36, `Tier 2 ${n} in [0.26, 0.36]: ${res[n]}`);
      for (const n of tier3) t.expect(res[n] >= 0.18 && res[n] <= 0.28, `Tier 3 ${n} in [0.18, 0.28]: ${res[n]}`);
      t.expect(res.wall <= 0.22 && res.wall >= 0.15, `Tier 4 wall in [0.15, 0.22]: ${res.wall}`);
      t.expect(res.saveEnd >= 0.20 && res.saveEnd <= 0.26, `Tier 4 saveEnd near 0.24: ${res.saveEnd}`);
      t.expect(res.achieve >= 0.22 && res.achieve <= 0.28, `Tier 4 achieve near 0.26: ${res.achieve}`);
      t.expect(res.noBonus >= 0.22 && res.noBonus <= 0.34, `noBonus audible in hazard range: ${res.noBonus}`);
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-P-N03
  {
    name: 'W4-P-N03 masterChain inserts 0.5 pre-gain ahead of smooth +6 dBFS tanh WaveShaper with zero |x|=1 slope kink and CD-WF6-01 SOFT_CEIL <= 0.85',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeGraphSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const comp = nodes.find((n) => n.kind === 'comp');
        const shaper = nodes.find((n) => n.kind === 'shaper');
        t.expect(!!comp && !!shaper, 'masterChain constructs compressor and waveshaper');
        const pre = comp.outs[0];
        t.expect(pre && pre.kind === 'gain' && pre.gain.value === 0.5, '0.5 pre-gain sits between compressor and waveshaper');
        t.expect(pre.outs.includes(shaper), '0.5 pre-gain feeds waveshaper');
        t.equal(shaper.oversample, 'none', 'CD-WF6-01: oversample stays none when 2x decimation ringing pushes heavy pile-ups over 0.90');
        const k = shaper.curve;
        t.expect(k && k.length === 2049, '2049-sample soft ceiling curve present');
        // Linear unity below knee (s = 0.4 -> x = 0.2 -> index ~1229)
        const idx04 = Math.round(((0.2 + 1) / 2) * (k.length - 1));
        t.expect(Math.abs(k[idx04] - 0.4) < 0.002, 'below-knee input 0.4 maps with unity gain: ' + k[idx04].toFixed(4));
        // Smooth across |s| = 1.0 (x = 0.5, index 1536): no flat hard-clamp kink at s = 1.0
        const idx10 = Math.round(((0.5 + 1) / 2) * (k.length - 1));
        const idx15 = Math.round(((0.75 + 1) / 2) * (k.length - 1));
        t.expect(k[idx15] > k[idx10] + 0.01, `smooth headroom above |s|=1.0: s=1.0 -> ${k[idx10].toFixed(4)}, s=1.5 -> ${k[idx15].toFixed(4)}`);
        // CD-WF6-01 ceiling <= 0.85 and essentially zero derivative at +6 dBFS edge (no kink)
        const maxVal = k[k.length - 1];
        const dx = 2 / (k.length - 1);
        const edgeSlope = (k[k.length - 1] - k[k.length - 2]) / (dx * 2);
        t.expect(maxVal <= 0.85 && maxVal >= 0.82, `CD-WF6-01 SOFT_CEIL <= 0.85: edge ${maxVal.toFixed(5)}`);
        t.expect(edgeSlope < 0.01, `smooth asymptotic slope at +6 dBFS edge (< 0.01, got ${edgeSlope.toFixed(5)})`);
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-P-N03 default-volume wizard+valley climax stays < 0.75 and full-volume 4-cue pile-up stays <= 0.850 with 0 clipped samples (CD-WF6-01)',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const wizDefault = await t.page.evaluate(() => window.__game.cueRender('wizard', { v: 1, seconds: 5, vol: 0.8, under: 'wizard' }));
      const pileDefault = await t.page.evaluate(() => window.__game.cueRender('wizard', { v: 1, seconds: 5, vol: 0.8, under: 'wizard', with: ['bumper', 'sling', 'jackpot'] }));
      const pileFull = await t.page.evaluate(() => window.__game.cueRender('wizard', { v: 1, seconds: 5, vol: 1.0, under: 'wizard', with: ['bumper', 'sling', 'jackpot'] }));
      t.log(`W4-P-N03 peaks: wizDefault=${wizDefault.peak}, pileDefault=${pileDefault.peak}, pileFull=${pileFull.peak}`);
      t.expect(wizDefault.peak < 0.75, `default-volume wizard+valley stays inside < 0.75 band: ${wizDefault.peak}`);
      t.expect(pileDefault.peak < 0.85, `default-volume 4-cue pile-up avoids old 0.8503 hard clamp: ${pileDefault.peak}`);
      t.expect(pileFull.peak <= 0.851 && pileFull.peak < 1.0, `CD-WF6-01: full-volume 4-cue pile-up stays <= 0.851 with 0 clips: ${pileFull.peak}`);
    },
  },
  // ---------------------------------------------------------------------------------------------- W4-P-N04
  {
    name: 'W4-P-N04 iOS Safari tab-switch re-arms gesture on rejected/non-running resume, pauseAudio keeps ctx awake, Mute short-circuits sfx() and holds kit, and suspended contexts have 0 startsWhileSuspended',
    node: true,
    async run(t) {
      const listening = new Set();
      let startsWhileSuspended = 0, totalStarts = 0;
      const stub = () => new Proxy(function () {}, { get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()), set: () => true, apply: () => stub() });
      let curCtx = null;
      const mkSrc = () => new Proxy({
        connect(x) { return x; },
        start() { totalStarts++; if (curCtx && curCtx.state !== 'running') startsWhileSuspended++; },
        stop() {}, disconnect() {},
      }, { get: (o, k) => (k in o ? o[k] : stub()), set: () => true });
      class LifeCtx {
        constructor() { this.currentTime = 1; this.sampleRate = 8000; this.state = 'running'; this.destination = {}; this.rejects = false; this.staySuspended = false; curCtx = this; }
        suspend() { this.state = 'suspended'; if (this.onstatechange) this.onstatechange(); return Promise.resolve(); }
        resume() {
          if (this.rejects) return Promise.reject(new Error('NotAllowedError'));
          if (!this.staySuspended) this.state = 'running';
          return Promise.resolve();
        }
        createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
        createGain() { return stub(); } createBiquadFilter() { return stub(); } createDynamicsCompressor() { return stub(); }
        createWaveShaper() { return stub(); } createConvolver() { return stub(); } createDelay() { return stub(); } createStereoPanner() { return stub(); }
        createOscillator() { return mkSrc(); }
        createBufferSource() { return mkSrc(); }
      }
      globalThis.window = {
        AudioContext: LifeCtx,
        addEventListener: (e) => listening.add(e),
        removeEventListener: (e) => listening.delete(e),
      };
      try {
        unlock();
        const c = curCtx;
        startMusic('title');
        t.equal(startsWhileSuspended, 0, 'initial start on running ctx has 0 startsWhileSuspended');

        // 1. iOS Safari tab-switch: suspendAudio() sets hold=true & suspends -> resumeAudio() when resume() rejects MUST re-arm gesture listeners!
        listening.clear();
        suspendAudio();
        t.equal(c.state, 'suspended', 'suspendAudio suspends ctx');
        t.equal(listening.size, 0, 'while hidden, gesture listeners stay unarmed');
        c.rejects = true;
        resumeAudio();
        await new Promise((r) => setTimeout(r, 10));
        t.expect(['pointerdown', 'keydown', 'touchend', 'click'].every((e) => listening.has(e)), 'iOS rejected resume() re-arms gesture listeners: ' + [...listening]);

        // Also when resume() resolves without reaching running (Safari interrupted/suspended quirk)
        listening.clear();
        suspendAudio();
        c.rejects = false; c.staySuspended = true;
        resumeAudio();
        await new Promise((r) => setTimeout(r, 10));
        t.expect(['pointerdown', 'keydown', 'touchend', 'click'].every((e) => listening.has(e)), 'non-running resolved resume() re-arms gesture listeners: ' + [...listening]);
        c.staySuspended = false;
        resumeAudio();
        await new Promise((r) => setTimeout(r, 10));
        t.equal(c.state, 'running', 'ctx back to running');

        // 2. pauseAudio() keeps ctx running for UI/Settings previews while holding kit
        pauseAudio();
        t.equal(c.state, 'running', 'pauseAudio keeps AudioContext awake');
        t.equal(audio.kit.held, true, 'pauseAudio holds kit scheduling');
        const beforeUi = totalStarts;
        sfx('ui');
        t.expect(totalStarts > beforeUi, 'UI click plays while paused');
        // Tab hide while paused suspends ctx, tab show (unsuspendAudio) wakes ctx while keeping kit held
        suspendAudio();
        t.equal(c.state, 'suspended', 'tab hide suspends paused ctx');
        unsuspendAudio();
        await new Promise((r) => setTimeout(r, 10));
        t.equal([c.state, audio.kit.held], ['running', true], 'unsuspendAudio wakes ctx while keeping kit held for Pause');
        resumeAudio();
        t.equal(audio.kit.held, false, 'resumeAudio releases kit');

        // 3. Mute short-circuits sfx() and holds kit (zero synthesis CPU waste)
        setVolumes({ muted: true });
        t.equal(audio.kit.held, true, 'Mute holds kit scheduling');
        const sMute = totalStarts;
        sfx('bumper'); sfx('ui');
        t.equal(totalStarts, sMute, 'Mute short-circuits sfx() with zero started audio nodes');
        setVolumes({ muted: false });
        t.equal(audio.kit.held, false, 'Unmute releases kit');

        // 4. Suspended context: setVolumes(), startMusic(), and sfx() produce strictly 0 startsWhileSuspended
        suspendAudio();
        startsWhileSuspended = 0;
        setVolumes({ volume: 0.7 });
        setVolumes({ music: false }); setVolumes({ music: true });
        startMusic('main');
        sfx('ui'); sfx('bumper');
        t.equal(startsWhileSuspended, 0, '0 startsWhileSuspended across setVolumes/startMusic/sfx on suspended context');
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false; audio.music = true; audio.ambience = true;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-P-N04 live browser: Pause -> Settings slider input plays live audible preview while kit stays held, and toggling non-audio/audio settings has 0 startsWhileSuspended',
    viewports: ['desktop'],
    initScript: () => {
      window.__started = 0;
      window.__startsWhileSuspended = 0;
      for (const C of [OscillatorNode, AudioBufferSourceNode]) {
        const orig = C.prototype.start;
        C.prototype.start = function (...a) {
          window.__started++;
          if (this.context && this.context.state !== 'running') window.__startsWhileSuspended++;
          return orig.apply(this, a);
        };
      }
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.click('#b-play');
      await t.page.waitForFunction(() => window.__game.getState().audio.state === 'running', null, { timeout: 10000 });
      // Open Pause -> Settings
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      const sPaused = await t.state();
      t.equal([sPaused.audio.state, sPaused.audio.held, sPaused.audio.paused], ['running', true, true], 'in-game Pause keeps ctx running while holding kit');
      await t.page.click('#b-settings');
      await t.page.waitForSelector('#s-sfxvol');
      const before = await t.page.evaluate(() => ({ started: window.__started, audible: window.__game.getState().audio.audible.length }));
      // Drag slider in Pause Settings -> live audible preview fires!
      await t.page.evaluate(() => {
        const inp = document.getElementById('s-sfxvol');
        inp.value = '0.6';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await t.waitFrames(2);
      const after = await t.page.evaluate(() => ({ started: window.__started, audible: window.__game.getState().audio.audible.length, sws: window.__startsWhileSuspended }));
      t.expect(after.started > before.started && after.audible > before.audible, `Pause Settings slider preview plays audibly: started ${before.started}->${after.started}, audible ${before.audible}->${after.audible}`);
      // Toggle a non-audio setting (balls) -> zero startsWhileSuspended
      await t.page.selectOption('#s-balls', '5');
      await t.page.selectOption('#s-balls', '3');
      // Hide tab -> suspends ctx cleanly, toggling settings while suspended yields 0 startsWhileSuspended
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.waitForFunction(() => window.__game.getState().audio.state === 'suspended', null, { timeout: 5000 });
      await t.game('applySettings', { ballGlow: false });
      await t.game('applySettings', { ballGlow: true });
      const sws = await t.page.evaluate(() => window.__startsWhileSuspended);
      t.equal(sws, 0, 'startsWhileSuspended is strictly 0 across live Pause, Settings toggles, and hidden tab');
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.game('applySettings', { sfxVol: 1 });
    },
  },
];
