// Pipeline wave 4, batch W4-B13: W4-S4-06 distinct thermal-chime Reserve St cue + anti-repetition gain/pitch
// jitter across recurring cues (Y-depth attenuation, idle/multiball roll pan & laneTick already landed in 8e32af8),
// plus Ruling 61 build-size headroom guard.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick } from '../src/js/sim/rules.js';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const fresh = (seed = 41) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };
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

const zcrOf = (wav, t0 = 0.05, t1 = 0.30) => {
  const b = Buffer.from(wav, 'base64'), rate = b.readUInt32LE(24), n = (b.length - 44) / 4;
  const L = (i) => b.readInt16LE(44 + i * 4) / 32768;
  const a = Math.min(n - 1, Math.round(rate * t0)), m = Math.min(n, Math.round(rate * t1));
  let z = 0;
  for (let i = a + 1; i < m; i++) if ((L(i) < 0) !== (L(i - 1) < 0)) z++;
  return z / ((m - a) / rate);
};

export const tests = [
  {
    name: 'W4-S4-06 Reserve St emits distinct positional reserve cue (not orbit) with table x/y, while Central Ave still emits orbit',
    node: true,
    async run(t) {
      const G = fresh(41);
      G.ball.inLane = false;
      G.cues.length = 0;
      G.w.events.push({ t: 'roll', sw: T.sw.reserve, speed: 1200, dir: 1, x: 420, y: 740, ball: G.w.balls[0].id });
      tick(G);
      const res = sounds(G, 'reserve');
      const orb = sounds(G, 'orbit');
      t.equal(res.length, 1, 'Reserve St emits dedicated reserve cue');
      t.equal(orb.length, 0, 'Reserve St no longer clones orbit cue');
      t.equal(res[0].x, 420, 'reserve cue carries positional x');
      t.equal(res[0].y, 740, 'reserve cue carries table depth y');

      G.cues.length = 0;
      G.w.events.push({ t: 'hit', sw: T.sw.orbitTop, speed: 1200, dir: 1, x: 60, y: 920, ball: G.w.balls[0].id });
      tick(G);
      t.equal(sounds(G, 'orbit').length, 1, 'Central Ave orbitTop still emits orbit');
      t.equal(sounds(G, 'reserve').length, 0, 'orbitTop does not emit reserve');
    },
  },
  {
    name: 'W4-S4-06 WebAudio reserve synthesizes ascending thermal-chime sine partials + bandpass mist sweep distinct from orbit, with Y-depth routing',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const b0 = nodes.length;
        sfx('reserve', 1, 0.55, { yNorm: 0.67 });
        const rNodes = nodes.slice(b0);
        const sines = rNodes.filter((n) => n.kind === 'osc' && n.type === 'sine');
        const saws = rNodes.filter((n) => n.kind === 'osc' && n.type === 'sawtooth');
        const mistBp = rNodes.find((n) => n.kind === 'biquad' && n.type === 'bandpass' && n.fCalls.some((c) => c[0] === 'set' && c[1] >= 1500));
        const depthLp = rNodes.find((n) => n.kind === 'biquad' && n.type === 'lowpass' && n.frequency.value >= 7000 && n.frequency.value <= 12000);
        t.expect(sines.length >= 6, 'reserve synthesizes layered sine chime partials (' + sines.length + ')');
        t.equal(saws.length, 0, 'reserve uses shimmering chimes rather than orbit sawtooth sweep');
        t.expect(!!mistBp, 'reserve layers a high-band thermal mist sweep');
        t.expect(!!depthLp, 'reserve honors Y-depth low-pass attenuation');
        t.equal(audio.pans.reserve, 0.55, 'audio.pans records reserve pan');
        t.equal(audio.depths.reserve, 0.67, 'audio.depths records reserve yNorm');
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S4-06 live browser: reserve sits in Tier-3 [0.18, 0.28], is brighter than orbit, varies across repeats (incl. rollover/switch/countTick), 0 clips at vol 1.0, and fires live',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      const render = (name, opts = {}) => t.page.evaluate(([n, o]) => window.__game.cueRender(n, { seconds: 1.8, ...o }), [name, opts]);

      // 1. Reserve St loudness (Tier 3: 0.18-0.28 at default vol 0.8) and distinct spectral character vs orbit
      const resPeaks = [], resZcrs = [], orbZcrs = [];
      for (let i = 0; i < 7; i++) {
        const rr = await render('reserve', { wav: true });
        resPeaks.push(rr.peak);
        resZcrs.push(zcrOf(rr.wav));
        if (i < 5) orbZcrs.push(zcrOf((await render('orbit', { wav: true })).wav));
      }
      const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
      const resPeak = med(resPeaks), resZcr = med(resZcrs), orbZcr = med(orbZcrs);
      t.log(`reserve median peak=${resPeak}, zcr=${Math.round(resZcr)} vs orbit zcr=${Math.round(orbZcr)}; distinct peaks=${new Set(resPeaks).size}/7`);
      t.expect(resPeak >= 0.18 && resPeak <= 0.28, `Tier-3 reserve median peak in [0.18, 0.28]: ${resPeak}`);
      t.expect(resZcr > orbZcr * 1.25, `reserve thermal chime is brighter/distinct from orbit: ${Math.round(resZcr)} vs ${Math.round(orbZcr)} Hz`);
      t.expect(new Set(resPeaks).size >= 4, `reserve varies across repeats (${new Set(resPeaks).size}/7 distinct peaks)`);

      // 2. Previously low-distinctness recurring cues now vary strongly across repeats
      for (const name of ['rollover', 'switch', 'countTick', 'spinner', 'target', 'combo', 'modeHit', 'saveOn', 'multUp', 'mbEnd', 'lit', 'skillOn', 'rivalPass', 'payPts']) {
        const ps = [];
        for (let i = 0; i < 6; i++) ps.push((await render(name)).peak);
        const uniq = new Set(ps).size;
        t.expect(uniq >= 4, `${name} varies across repeats (${uniq}/6 distinct peaks: ${ps.join(', ')})`);
      }

      // 3. Full-volume (vol 1.0) single reserve and heavy pile-up hold ceiling <= 0.851 with 0 clips
      const fullSingle = (await render('reserve', { vol: 1 })).peak;
      const fullPile = (await render('wizard', { seconds: 4.5, vol: 1, under: 'wizard', with: ['reserve', 'bumper', 'sling', 'jackpot'] })).peak;
      t.log(`reserve vol=1.0: single=${fullSingle}, heavyPile=${fullPile}`);
      t.expect(fullSingle < 0.70, `reserve alone at vol=1.0 < 0.70: ${fullSingle}`);
      t.expect(fullPile <= 0.851, `heavy pile-up with reserve at vol=1.0 <= 0.851: ${fullPile}`);

      // 4. Live browser Reserve St switch plays reserve (not orbit) with right-side pan and up-table depth
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'placeBall', 420, 740, 0, 200);
      await t.game('act', 'switch', 'reserve', 'roll', 420);
      await t.game('step', 2);
      const a = (await t.state()).audio;
      t.expect(a.played.includes('reserve') && a.audible.includes('reserve'), 'live Reserve St switch plays reserve cue');
      t.expect(!a.played.includes('orbit'), 'live Reserve St switch does not clone orbit');
      t.expect(a.pans.reserve > 0.4, 'live reserve pans right: ' + a.pans.reserve);
      t.expect(a.depths.reserve > 0.5, 'live reserve carries up-table depth: ' + a.depths.reserve);
    },
  },
  {
    name: 'Ruling 61 built index.html frees >= 40 KB below 1536 KB flat-table budget and bundled script parses cleanly',
    node: true,
    async run(t) {
      const htmlBytes = fs.statSync(path.join(GAME, 'index.html')).size;
      const artBytes = fs.statSync(path.join(GAME, 'assets', 'art.js')).size;
      const flatKb = (htmlBytes + artBytes) / 1024;
      const headroomKb = 1536 - flatKb;
      t.log(`index.html ${htmlBytes} B (${(htmlBytes / 1024).toFixed(2)} KB), flat total ${flatKb.toFixed(2)} KB, headroom ${headroomKb.toFixed(2)} KB`);
      t.expect(headroomKb >= 40, `flat-table download keeps >= 40 KB headroom below 1536 KB: ${headroomKb.toFixed(2)} KB`);
      const html = fs.readFileSync(path.join(GAME, 'index.html'), 'utf8');
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
      t.expect(scripts.length >= 2, 'built page holds inline scripts');
      for (const s of scripts) new vm.Script(s, { filename: 'index.html' });
    },
  },
];
