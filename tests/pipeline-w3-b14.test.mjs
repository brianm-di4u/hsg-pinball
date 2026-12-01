// Pipeline wave 3, batch W3-B14: W6-S5-05 remaining audio polish (Y-depth attenuation, J(12) jitter on static cues,
// laneTick on laneChange(), setRoll idle pan preservation & multiball speed-weighted pan) + Ruling 50 ballSearch stability.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, flipper, laneChange } from '../src/js/sim/rules.js';
import { audio, unlock, sfx, setRoll, stopMusic } from '../src/js/ui/audio.js';

const T = compileTable(spec);
const fresh = (seed = 31) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };
const sounds = (G, name) => G.cues.filter((c) => c.k === 'sound' && (!name || c.name === name));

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

const brightness = (wav, t0 = 0.05, t1 = 0.10) => {
  const b = Buffer.from(wav, 'base64'), rate = b.readUInt32LE(24), n = (b.length - 44) / 4;
  const L = (i) => b.readInt16LE(44 + i * 4) / 32768;
  const a = Math.min(n - 1, Math.round(rate * t0)), m = Math.min(n, Math.round(rate * t1));
  let z = 0;
  for (let i = a + 1; i < m; i++) if ((L(i) < 0) !== (L(i - 1) < 0)) z++;
  return z / ((m - a) / rate);
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- (1) laneTick & positional y
  {
    name: 'W6-S5-05 laneChange() emits panned/depth-tagged laneTick when skill lane or lit S-P-A rotates (silent on unlit open play), and positional cues carry table y',
    node: true,
    async run(t) {
      const G = fresh(31);
      // 1. Ball in shooter lane: flipper rotates skillLane -> emits laneTick at top lanes (y=905) + flip at flippers (y=112)
      G.ball.inLane = true;
      G.ball.skillLane = 0;
      G.cues.length = 0;
      flipper(G, 'R', true);
      const lt1 = sounds(G, 'laneTick');
      const fl1 = sounds(G, 'flip');
      t.equal(lt1.length, 1, 'flipping with ball in shooter lane emits laneTick');
      t.equal(lt1[0].y, 905, 'laneTick carries top-lane y=905');
      t.equal(lt1[0].n, 1, 'laneTick carries newly selected lane index');
      t.expect(lt1[0].x === 356 + 40 * 1, 'laneTick pans to newly lit top lane x=' + lt1[0].x);
      t.equal(fl1[0].y, 112, 'flip cue carries flipper y=112');

      // 2. Open play with all S-P-A unlit ([0,0,0]): laneChange changes nothing -> zero phantom laneTick
      G.ball.inLane = false;
      G.f.spa = [0, 0, 0];
      G.cues.length = 0;
      flipper(G, 'L', true);
      t.equal(sounds(G, 'laneTick').length, 0, 'unlit S-P-A in open play emits zero phantom laneTick');

      // 3. Open play with 1 lit S-P-A lane ([1,0,0]): laneChange rotates it -> emits laneTick
      G.f.spa = [1, 0, 0];
      G.cues.length = 0;
      laneChange(G, 1);
      const lt2 = sounds(G, 'laneTick');
      t.equal(lt2.length, 1, 'rotating lit S-P-A pattern emits laneTick');
      t.equal(lt2[0].n, 1, 'laneTick points at rotated lit lane index');

      // 4. Positional physics events carry their event y; non-positional fanfares carry no y
      G.cues.length = 0;
      G.w.events.push({ t: 'bumper', sw: T.sw.bumper1, speed: 1000, x: 160, y: 820, ball: G.w.balls[0].id });
      tick(G);
      const bp = sounds(G, 'bumper');
      t.equal(bp.length, 1, 'bumper emitted');
      t.equal(bp[0].y, 820, 'bumper cue carries event y=820');
      t.equal(sounds(G, 'boil').every((c) => c.y == null), true, 'fanfares stay unattenuated with no y');
    },
  },

  // ---------------------------------------------------------------------------------------------- (2) Y-depth graph & setRoll pan
  {
    name: 'W6-S5-05 WebAudio route() applies Y-depth LPF (16->6.5 kHz), 0..-2.5 dB trim, and reverb lift for yNorm > 0, and setRoll() preserves idle pan & speed-weights multiball pan',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const verbHp = nodes.find((n) => n.kind === 'biquad' && n.type === 'highpass' && n.frequency.value === 180);

        // 1. yNorm = 1.0 inserts 6500 Hz LPF, -2.5 dB (~0.75) trim gain, and 1.35x reverb send lift
        const b0 = nodes.length;
        sfx('bumper', 1, 0.2, { yNorm: 1.0 });
        const hiNodes = nodes.slice(b0);
        const depthLp = hiNodes.find((n) => n.kind === 'biquad' && n.type === 'lowpass' && n.frequency.value >= 6400 && n.frequency.value <= 6600);
        const depthTrim = hiNodes.find((n) => n.kind === 'gain' && Math.abs(n.gain.value - 10 ** (-2.5 / 20)) < 0.01);
        const verbLift = hiNodes.find((n) => n.kind === 'gain' && Math.abs(n.gain.value - 1.35) < 0.01 && n.outs.includes(verbHp));
        t.expect(!!depthLp, 'yNorm=1 inserts ~6.5 kHz HF rolloff lowpass');
        t.expect(!!depthTrim, 'yNorm=1 inserts -2.5 dB level trim gain');
        t.expect(!!verbLift, 'yNorm=1 lifts up-table reverb send to 1.35x');
        t.equal(audio.depths.bumper, 1, 'audio.depths records normalized y');

        // 2. yNorm = 0 / null inserts zero depth filter nodes
        Ctx.last.currentTime += 1;
        const b1 = nodes.length;
        sfx('bumper', 1, 0, { yNorm: 0 });
        const loNodes = nodes.slice(b1);
        const anyDepthLp = loNodes.some((n) => n.kind === 'biquad' && n.type === 'lowpass' && n.frequency.value >= 6000);
        t.equal(anyDepthLp, false, 'yNorm=0 skips extra depth LPF');

        // 3. setRoll() preserves previous pan when idle and computes speed-weighted average pan in multiball
        setRoll([{ x: 460, vx: 0, vy: 1200, layer: 1, held: false }], 530, true);
        t.expect(audio.roll.pan > 0.5, 'single right-side rolling ball pans right: ' + audio.roll.pan);
        const prevPan = audio.roll.pan;
        setRoll([{ x: 460, vx: 0, vy: 0, layer: 1, held: false }], 530, true);
        t.equal(audio.roll.pan, prevPan, 'idle ball preserves previous pan instead of snapping to -0.7');
        setRoll([], 530, false);
        t.equal(audio.roll.pan, prevPan, 'silenced roll voice preserves previous pan');
        setRoll([
          { x: 65, vx: 0, vy: 1000, layer: 1, held: false },
          { x: 465, vx: 0, vy: 1000, layer: 1, held: false },
        ], 530, true);
        t.expect(Math.abs(audio.roll.pan) < 0.1, 'equal-speed left+right multiballs average to center pan: ' + audio.roll.pan);
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- (3) Live browser offline & integration checks
  {
    name: 'W6-S5-05 live browser: Y-depth attenuates up-table cues, J(12) varies static cues while keeping bonus/plungerHit deterministic, and laneTick fires live at top-lane depth',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      const renderSeeded = (name, opts) => t.page.evaluate(async ([n, o]) => {
        const real = Math.random;
        let x = 98765;
        Math.random = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
        try { return await window.__game.cueRender(n, o); } finally { Math.random = real; }
      }, [name, opts]);

      // 1. Seeded Y-depth comparison on pure high-band noise (flipStop) & bumper: y=1 is quieter (~-2.5 dB) and duller (6.5 kHz HF rolloff) than y=0
      const fNear = await renderSeeded('flipStop', { seconds: 0.4, v: 1, y: 0, wav: true });
      const fFar = await renderSeeded('flipStop', { seconds: 0.4, v: 1, y: 1, wav: true });
      const bNear = await renderSeeded('bumper', { seconds: 1.2, y: 0, wav: true });
      const bFar = await renderSeeded('bumper', { seconds: 1.2, y: 1, wav: true });
      const zNear = brightness(fNear.wav, 0.05, 0.08), zFar = brightness(fFar.wav, 0.05, 0.08);
      t.log(`Y-depth flipStop: y=0 peak=${fNear.peak} rms=${fNear.rms} zcr=${Math.round(zNear)}, y=1 peak=${fFar.peak} rms=${fFar.rms} zcr=${Math.round(zFar)}; bumper: y=0 ${bNear.peak} -> y=1 ${bFar.peak}`);
      t.expect(fFar.rms < fNear.rms && fFar.peak < fNear.peak, `flipStop y=1 attenuates level: rms ${fNear.rms} -> ${fFar.rms}, peak ${fNear.peak} -> ${fFar.peak}`);
      t.expect(bFar.peak < bNear.peak * 0.82 && bFar.peak > bNear.peak * 0.68, `bumper y=1 attenuates ~-2.5 dB (0.75x): ${bNear.peak} -> ${bFar.peak}`);
      t.expect(zFar < zNear * 0.90, `flipStop y=1 rolls off high frequencies (16 -> 6.5 kHz): zcr ${Math.round(zNear)} -> ${Math.round(zFar)}`);

      // 2. J(12)/G(0.4) variation across previously static cues; bonus & plungerHit stay deterministic
      const staticCues = ['outlane', 'rampMade', 'orbit', 'kick', 'save', 'spa', 'towerUp', 'hurry', 'warning', 'tilt', 'noBonus', 'laneTick'];
      for (const name of staticCues) {
        const peaks = [];
        for (let i = 0; i < 6; i++) peaks.push((await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 1.5 }), name)).peak);
        const uniq = new Set(peaks).size;
        t.expect(uniq >= 3, `${name} varies across repeats (${uniq}/6 distinct peaks: ${peaks.join(', ')})`);
      }
      const b1 = (await t.page.evaluate(() => window.__game.cueRender('bonus', { seconds: 1.5 }))).peak;
      const b2 = (await t.page.evaluate(() => window.__game.cueRender('bonus', { seconds: 1.5 }))).peak;
      const p1 = (await t.page.evaluate(() => window.__game.cueRender('plungerHit', { seconds: 1.0 }))).peak;
      const p2 = (await t.page.evaluate(() => window.__game.cueRender('plungerHit', { seconds: 1.0 }))).peak;
      t.equal(b1, b2, 'bonus remains deterministic for CL-01/S5-14');
      t.equal(p1, p2, 'plungerHit remains deterministic for S1-20/S5-14');

      // 3. laneTick loudness & Ruling 50 ballSearch centered inside [0.16, 0.30]
      const med = async (name, reps = 5) => {
        const ps = [];
        for (let i = 0; i < reps; i++) ps.push((await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 1.5 }), name)).peak);
        ps.sort((a, b) => a - b);
        return ps[Math.floor(ps.length / 2)];
      };
      const ltPeak = await med('laneTick');
      const bsPeak = await med('ballSearch');
      t.log(`laneTick median=${ltPeak}, ballSearch median=${bsPeak}`);
      t.expect(ltPeak >= 0.06 && ltPeak <= 0.20, `laneTick sits in subtle Tier-4 band [0.06, 0.20]: ${ltPeak}`);
      t.expect(bsPeak >= 0.16 && bsPeak <= 0.27, `Ruling 50 ballSearch sits safely inside [0.16, 0.27] (margin under 0.30): ${bsPeak}`);

      // 4. Live integration: flipping while ball is in shooter lane plays laneTick with high depth (~0.87) vs flip low depth (~0.11)
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.waitFrames(3);
      await t.page.keyboard.press('Slash');
      await t.waitFrames(4);
      const st = (await t.state()).audio;
      t.expect(st.played.includes('laneTick'), 'live flipper press in shooter lane plays laneTick');
      t.expect(st.depths.laneTick > 0.7 && st.depths.flip < 0.2, `live depths distinguish top lane (${st.depths.laneTick}) from flipper (${st.depths.flip})`);
    },
  },
];
