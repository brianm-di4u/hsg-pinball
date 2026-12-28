// Pipeline wave 3, batch W3-B04 (12 December campaign):
// - W4-S4-02 (merged W4-S5-04): strongest active music duck arbitration (order-independent, longer shallow tails, slider/bonus/pause/mute hygiene)
// - W4-S4-01: per-earning opportunity token binding & spent-opportunity retirement (lock, extra ball, Valley)
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER, addBall } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';
import { makeAudioKit } from '../src/js/ui/audiokit.js';
import { SCORES, MUSIC_LEVEL } from '../src/js/ui/music.js';
import { audio, unlock, sfx, startMusic, stopMusic, setVolumes, duckMusic, unduckMusic, pauseAudio, suspendAudio, resumeAudio } from '../src/js/ui/audio.js';

const T = compileTable(spec);
const advance = (G, n) => { for (let i = 0; i < n; i++) tick(G); };

function freshGame(seed = 1212, opts = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, difficulty: 'standard', seed, ...opts });
  advance(G, 30);
  G.cues.length = 0;
  return G;
}

// AudioContext spy that tracks AudioParam scheduling with exact timeline reconstruction
function makeAudioSpy(startTime = 10) {
  const nodes = [];
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  const param = (calls, val = 0) => ({
    value: val,
    cancelScheduledValues: (t) => calls.push(['cancel', +t.toFixed(6)]),
    cancelAndHoldAtTime: (t) => calls.push(['hold', +t.toFixed(6)]),
    setValueAtTime: (v, t) => calls.push(['set', v, +t.toFixed(6)]),
    exponentialRampToValueAtTime: (v, t) => calls.push(['exp', v, +t.toFixed(6)]),
    linearRampToValueAtTime: (v, t) => calls.push(['lin', v, +t.toFixed(6)]),
    setTargetAtTime: (v, t, tc) => calls.push(['target', v, +t.toFixed(6), tc]),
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
    createConstantSource() { return mkNode('const'); }
  }
  return { Ctx, nodes };
}

// Reconstruct the effective surviving AudioParam event timeline from gCalls (respecting cancelScheduledValues)
function activeTimeline(calls) {
  let evs = [];
  for (const c of calls) {
    if (c[0] === 'cancel') evs = evs.filter((e) => e.t < c[1] - 1e-9);
    else if (c[0] === 'target') evs.push({ kind: 'target', v: c[1], t: c[2], tc: c[3] });
    else if (c[0] === 'set') evs.push({ kind: 'set', v: c[1], t: c[2] });
  }
  return evs.sort((a, b) => a.t - b.t);
}

// Evaluate effective setTargetAtTime curve at time x from initial value v0
function evalTimeline(evs, v0, x) {
  let v = v0, tPrev = -Infinity, cur = null;
  const stepTo = (tEnd) => {
    if (!cur || tEnd <= tPrev) return;
    if (cur.kind === 'target') v = cur.v + (v - cur.v) * Math.exp(-(tEnd - tPrev) / cur.tc);
    tPrev = tEnd;
  };
  for (const e of evs) {
    if (e.t > x) break;
    stepTo(e.t);
    if (e.kind === 'set') { v = e.v; cur = null; tPrev = e.t; }
    else { cur = e; tPrev = e.t; }
  }
  stepTo(x);
  return v;
}

const dbGain = (lvl, db) => lvl * 10 ** (-db / 20);
const near = (a, b, tol = 1e-4) => Math.abs(a - b) <= tol;

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-S4-02 (Node)
  {
    name: 'W4-S4-02 (pin4-duck-overlap & pinball-award-duck-overlap) Node: strongest active music attenuation is order-independent across same-time, 100 ms offset, longer shallow tails, slider changes, bonus skip, pause/mute, and Seed 1212 Fordyce->Vapors stacked collect',
    node: true,
    run(t) {
      // 1. Direct makeAudioKit interval scheduling checks at level 0.4
      const runKit = (fn, level = MUSIC_LEVEL) => {
        const { Ctx, nodes } = makeAudioSpy(10);
        const ctx = new Ctx();
        const kit = makeAudioKit(ctx, ctx.destination, { seed: 7, music: level, ambience: 1 });
        // musicBus is the first gain node created by makeAudioKit
        const musicBus = nodes.find((n) => n.kind === 'gain' && Math.abs(n.gain.value - level) < 1e-9);
        fn(kit, ctx, musicBus);
        return { ctx, kit, musicBus, timeline: activeTimeline(musicBus.gCalls) };
      };

      const g8 = dbGain(0.4, 8);   // 0.15924...
      const g7 = dbGain(0.4, 7);   // 0.17869...
      const g6 = dbGain(0.4, 6);   // 0.20047...
      const g5 = dbGain(0.4, 5);   // 0.22494...

      // 1A. Alone: matches original (-8 dB at 10.0 tc 0.02, return 0.4 at 11.4 tc 0.25)
      const alone = runKit((kit) => kit.music.duck(8, 1400, 10));
      t.equal(alone.timeline.length, 2, 'single duck schedules attack and return');
      t.expect(near(alone.timeline[0].v, g8) && alone.timeline[0].t === 10 && alone.timeline[0].tc === 0.02, 'alone attack: -8 dB at 10.0 tc 0.02');
      t.expect(near(alone.timeline[1].v, 0.4) && alone.timeline[1].t === 11.4 && alone.timeline[1].tc === 0.25, 'alone return: 0.4 at 11.4 tc 0.25');

      // 1B. Shared start t=10: Super (-8 dB, 1400 ms) + modeWon (-6 dB, 950 ms) in BOTH orders
      const abSame = runKit((kit) => { kit.music.duck(8, 1400, 10); kit.music.duck(6, 950, 10); });
      const baSame = runKit((kit) => { kit.music.duck(6, 950, 10); kit.music.duck(8, 1400, 10); });
      t.equal(abSame.timeline, baSame.timeline, 'Super + modeWon at t=10 produce identical gain schedules in both orders');
      t.equal(abSame.timeline, alone.timeline, 'Super + shorter weaker modeWon at t=10 matches Super alone (full -8 dB through 11.40 s)');

      // 1C. Shared start t=10: jackpot (-7 dB, 850 ms) + jpLit (-5 dB, 450 ms) in BOTH orders
      const jl1 = runKit((kit) => { kit.music.duck(7, 850, 10); kit.music.duck(5, 450, 10); });
      const jl2 = runKit((kit) => { kit.music.duck(5, 450, 10); kit.music.duck(7, 850, 10); });
      t.equal(jl1.timeline, jl2.timeline, 'jackpot + jpLit at t=10 produce identical schedules in both orders');
      t.expect(jl1.timeline.length === 2 && near(jl1.timeline[0].v, g7) && jl1.timeline[1].t === 10.85 && near(jl1.timeline[1].v, 0.4),
        'jackpot keeps -7 dB for full 850 ms when jpLit overlaps');

      // 1D. 100 ms apart: Super at 10.0 then modeWon at 10.1 (short follower MUST NOT weaken or shorten Super!)
      const superThenMode = runKit((kit) => { kit.music.duck(8, 1400, 10.0); kit.music.duck(6, 950, 10.1); });
      t.equal(superThenMode.timeline.length, 2, '100 ms follower modeWon adds no weaker target during Super');
      t.expect(near(superThenMode.timeline[0].v, g8) && superThenMode.timeline[0].t === 10.0, 'Super stays at -8 dB from 10.0');
      t.expect(near(superThenMode.timeline[1].v, 0.4) && superThenMode.timeline[1].t === 11.4, 'Super holds full 1400 ms to 11.4');
      // Reverse 100 ms apart: modeWon at 10.0 then Super at 10.1
      const modeThenSuper = runKit((kit) => { kit.music.duck(6, 950, 10.0); kit.music.duck(8, 1400, 10.1); });
      t.equal(modeThenSuper.timeline.length, 3, 'modeWon at 10.0 -> Super at 10.1 schedules 3 transitions (-6, -8, 0)');
      t.expect(near(modeThenSuper.timeline[0].v, g6) && modeThenSuper.timeline[0].t === 10.0 && modeThenSuper.timeline[0].tc === 0.02, 'starts at -6 dB at 10.0');
      t.expect(near(modeThenSuper.timeline[1].v, g8) && modeThenSuper.timeline[1].t === 10.1 && modeThenSuper.timeline[1].tc === 0.02, 'attacks to -8 dB at 10.1 (no additive -14 dB)');
      t.expect(near(modeThenSuper.timeline[2].v, 0.4) && modeThenSuper.timeline[2].t === 11.5 && modeThenSuper.timeline[2].tc === 0.25, 'holds Super full 1400 ms to 11.5 then returns');

      // jackpot at 10.0 then jpLit at 10.1 (100 ms apart)
      const jpThenLit = runKit((kit) => { kit.music.duck(7, 850, 10.0); kit.music.duck(5, 450, 10.1); });
      t.expect(jpThenLit.timeline.length === 2 && near(jpThenLit.timeline[0].v, g7) && jpThenLit.timeline[1].t === 10.85, 'jpLit 100 ms after jackpot cannot weaken or shorten jackpot');

      // 1E. Weaker longer tail survives after Super ends (no additive attenuation!)
      const tailA = runKit((kit) => { kit.music.duck(8, 1400, 10.0); kit.music.duck(5, 2100, 10.1); });
      const tailB = runKit((kit) => { kit.music.duck(5, 2200, 10.0); kit.music.duck(8, 1400, 10.0); });
      t.equal(tailA.timeline.length, 3, 'Super + weaker longer tail schedules -8 -> -5 -> 0');
      t.expect(near(tailA.timeline[0].v, g8) && tailA.timeline[0].t === 10.0 && tailA.timeline[0].tc === 0.02, 'Super holds -8 dB from 10.0');
      t.expect(near(tailA.timeline[1].v, g5) && tailA.timeline[1].t === 11.4 && tailA.timeline[1].tc === 0.25, 'eases up to -5 dB tail at 11.4 with 250 ms return tc');
      t.expect(near(tailA.timeline[2].v, 0.4) && tailA.timeline[2].t === 12.2 && tailA.timeline[2].tc === 0.25, 'returns to 0.4 at 12.2 when tail ends');
      t.equal(tailB.timeline, tailA.timeline, 'tail first then Super at t=10 matches exact same -8 -> -5 -> 0 envelope');
      t.expect(evalTimeline(tailA.timeline, 0.4, 10.5) >= g8 - 1e-4, 'no additive attenuation below -8 dB during overlap');

      // 1F. Slider level change during active duck: scales target & recovery to new level with zero stale recovery
      const lvl = runKit((kit, ctx) => {
        kit.music.duck(8, 1400, 10.0);
        ctx.currentTime = 10.3;
        kit.music.level(0.2);
      });
      const afterLvl = lvl.timeline.filter((e) => e.t >= 10.3 - 1e-9);
      t.equal(afterLvl.length, 2, 'level(0.2) mid-duck reschedules ducked target and new recovery');
      t.expect(near(afterLvl[0].v, dbGain(0.2, 8)) && afterLvl[0].t === 10.3 && afterLvl[0].tc === 0.05, 'tracks new slider level 0.2 at -8 dB (tc 0.05)');
      t.expect(near(afterLvl[1].v, 0.2) && afterLvl[1].t === 11.4 && afterLvl[1].tc === 0.25, 'recovers to new slider level 0.2 (never stale 0.4)');

      // 1G. Pause (hold), slider change during pause, resume (release): silent while held, no stale recovery
      const pr = runKit((kit, ctx) => {
        kit.music.duck(8, 1400, 10.0);
        ctx.currentTime = 10.2;
        kit.hold(0.08);
        ctx.currentTime = 10.5;
        kit.music.level(0.25);
        // While held, music must stay silent past 11.4
        t.expect(evalTimeline(activeTimeline(kit.music.bus ? kit.music.bus.gCalls : []), 0.4, 12.0) < 0.001, 'stays silent past original 11.4 expiry while held');
        ctx.currentTime = 12.0;
        kit.release(0.3);
      });
      const lastRel = pr.timeline[pr.timeline.length - 1];
      t.expect(near(lastRel.v, 0.25) && lastRel.t === 12.0 && lastRel.tc === 0.3, 'resume after pause returns cleanly to updated slider level 0.25');

      // 2. Through audio.js: bonus hold, independent unduck after intervening cue, mute, pause/resume, and Seed 1212 Fordyce->Vapors
      const saved = { ctx: audio.ctx, on: audio.on, music: audio.music, ambience: audio.ambience, vol: audio.vol, sfxVol: audio.sfxVol, musicVol: audio.musicVol, ambienceVol: audio.ambienceVol, muted: audio.muted, hold: audio.hold, paused: audio.paused, kit: audio.kit, last: { ...audio.last }, lastDuck: audio.lastDuck };
      try {
        const spy = makeAudioSpy(10);
        globalThis.window = { AudioContext: spy.Ctx };
        audio.ctx = null; audio.on = true; audio.music = true; audio.ambience = true;
        audio.vol = 0.8; audio.sfxVol = 1; audio.musicVol = 1; audio.ambienceVol = 1;
        audio.muted = false; audio.hold = false; audio.paused = false;
        unlock();
        startMusic('main', null, true);
        const mBus = spy.nodes.find((n) => n.kind === 'gain' && Math.abs(n.gain.value - MUSIC_LEVEL) < 1e-9);

        // 2A. Bonus hold survives intervening cue & still releases cleanly on unduckMusic('bonus') without killing active cue!
        spy.Ctx.last.currentTime = 20.0;
        duckMusic(6, 2600, 'bonus');
        spy.Ctx.last.currentTime = 20.2;
        sfx('achieve');   // -5 dB for 550 ms -> ends 20.75 (changes audio.lastDuck.name to 'achieve')
        spy.Ctx.last.currentTime = 20.4;
        unduckMusic('bonus');   // must release 'bonus' (20.0..22.6) while keeping 'achieve' (-5 dB until 20.75)!
        const tlBonus = activeTimeline(mBus.gCalls).filter((e) => e.t >= 20.4 - 1e-9);
        t.expect(tlBonus.some((e) => near(e.v, g5) && e.t === 20.4) && tlBonus.some((e) => near(e.v, 0.4) && near(e.t, 20.75)),
          'unduckMusic("bonus") releases bonus even after achieve overwrote lastDuck, while preserving achieve tail to 20.75: ' + JSON.stringify(tlBonus));

        // 2B. Pause during bonus + resumeAudio({ bonusMs: 1200 }) restores ONLY remaining sim time
        spy.Ctx.last.currentTime = 25.0;
        duckMusic(6, 2600, 'bonus');
        spy.Ctx.last.currentTime = 25.5;
        pauseAudio();
        spy.Ctx.last.currentTime = 30.0;   // 4.5 real seconds pass while paused
        resumeAudio({ bonusMs: 1200 });    // only 1.2 s sim bonus remained
        const tlRes = activeTimeline(mBus.gCalls).filter((e) => e.t >= 30.0 - 1e-9);
        t.expect(tlRes.length === 2 && near(tlRes[0].v, g6) && tlRes[0].t === 30.0 && near(tlRes[1].v, 0.4) && near(tlRes[1].t, 31.2),
          'resumeAudio restores bonus duck for remaining 1.2 s sim time only: ' + JSON.stringify(tlRes));
        spy.Ctx.last.currentTime = 30.4;
        unduckMusic('bonus');
        const tlSkip = activeTimeline(mBus.gCalls).filter((e) => e.t >= 30.4 - 1e-9);
        t.expect(tlSkip.length === 1 && near(tlSkip[0].v, 0.4) && tlSkip[0].t === 30.4, 'skipping restored bonus returns immediately to 0.4');

        // 2C. Mute during active Super stays silent; unmute returns to current slider
        spy.Ctx.last.currentTime = 40.0;
        sfx('superJackpot');
        spy.Ctx.last.currentTime = 40.2;
        setVolumes({ muted: true });
        t.expect(evalTimeline(activeTimeline(mBus.gCalls), 0.4, 42.0) < 0.001, 'muted music stays silent past Super expiry');
        spy.Ctx.last.currentTime = 42.0;
        setVolumes({ muted: false });
        t.expect(near(evalTimeline(activeTimeline(mBus.gCalls), 0.4, 44.0), 0.4, 0.01), 'unmute returns smoothly to 0.4');

        // 2D. Seed 1212 two-ball Grand Soak + Raid: Fordyce (70k) -> Vapors (330k = 400k total)
        const G = freshGame(1212, { difficulty: 'standard' });
        const b1 = G.w.balls[0];
        Object.assign(b1, { x: 290, y: 370, px: 290, py: 370, vx: 0, vy: 0, layer: LAYER.FIELD, held: null });
        G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = 0;
        G.f.springTemp = 95; G.f.boilUntil = 0; G.ball.combo = 0; G.ball.lastMajor = { t: -10, side: '' };
        api.startMode(G, 2);
        G.mode.t0 = 0; G.mode.end = G.t + 40; G.mode.lit = [3]; G.mode.progress = 2;
        api.startGrandSoak(G);
        G.mb.mult = 1; G.mb.hit = [1, 1, 1, 0, 1, 1, 1, 1]; G.mb.superLit = false;
        G.timers.length = 0;
        while (G.w.balls.length > 1) G.w.balls.pop();
        addBall(G.w, 126, 330, 0, 0);
        G.cues.length = 0;
        const score0 = G.player.score;

        // Fordyce strike -> jackpot (-7 dB 850 ms), jpLit (-5 dB 450 ms), hurry (-6 dB 700 ms)
        G.w.events.push({ t: 'hit', sw: T.sw.bhFordyce, speed: 900, dir: 1, ball: b1.id });
        tick(G);
        const fSounds = G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
        t.expect(fSounds.includes('jackpot') && fSounds.includes('jpLit') && fSounds.includes('hurry'), 'Fordyce emits jackpot, jpLit, and hurry: ' + fSounds.join(','));
        spy.Ctx.last.currentTime = 50.0;
        for (const c of G.cues) if (c.k === 'sound') sfx(c.name, c.v, 0, c);
        const tlFord = activeTimeline(mBus.gCalls).filter((e) => e.t >= 50.0 - 1e-9);
        t.expect(tlFord.length === 2 && near(tlFord[0].v, g7) && near(tlFord[1].t, 50.85) && near(tlFord[1].v, 0.4),
          'Fordyce preserves jackpot -7 dB for full 850 ms despite jpLit & hurry followers: ' + JSON.stringify(tlFord));

        // Vapors strike -> saucer, superJackpot (-8 dB 1400 ms), modeWon (-6 dB 950 ms)
        G.mode.data.value = 50000;
        G.cues.length = 0;
        G.w.events.push({ t: 'hit', sw: T.sw.vapors, speed: 900, dir: 1, ball: b1.id });
        tick(G);
        t.equal(G.player.score - score0, 400000, 'Fordyce (70k) + Vapors (330k) totals 400,000');
        const vSounds = G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
        t.expect(vSounds.includes('superJackpot') && vSounds.includes('modeWon'), 'Vapors emits both superJackpot and modeWon: ' + vSounds.join(','));
        spy.Ctx.last.currentTime = 60.0;
        for (const c of G.cues) if (c.k === 'sound') sfx(c.name, c.v, 0, c);
        const tlVap = activeTimeline(mBus.gCalls).filter((e) => e.t >= 60.0 - 1e-9);
        t.expect(tlVap.length === 2 && near(tlVap[0].v, g8) && near(tlVap[1].t, 61.4) && near(tlVap[1].v, 0.4),
          'Vapors preserves superJackpot -8 dB for full 1400 ms (not displaced by modeWon -6 dB / 950 ms): ' + JSON.stringify(tlVap));

        // Suspend audio cleanly stays silent
        spy.Ctx.last.currentTime = 60.3;
        suspendAudio();
        t.expect(evalTimeline(activeTimeline(mBus.gCalls), 0.4, 62.0) < 0.001, 'suspendAudio keeps musicBus silent past 61.4');
      } finally {
        stopMusic();
        Object.assign(audio, saved);
        delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S4-02 (Browser: OfflineAudioContext envelopes, bus bounds & live play)
  {
    name: 'W4-S4-02 (pin4-duck-overlap, pin4-bus-bounds, pinball-award-duck-overlap) live browser: real OfflineAudioContext duck envelopes match in both orders, live-equivalent ducked & unducked stacked/Valley mixes hold <=0.90 full / <0.75 Valley with 0 clips, and live pause/skip/slider behave cleanly',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.waitForFunction(() => window.__game && window.__game.duckRender && window.__game.cueRender, null, { timeout: 60000 });
      const DR = (ev, o = {}) => t.page.evaluate(([e, opts]) => window.__game.duckRender(e, opts), [ev, o]);

      const g8 = dbGain(0.4, 8), g7 = dbGain(0.4, 7), g6 = dbGain(0.4, 6), g5 = dbGain(0.4, 5);

      // 1. OfflineAudioContext real rendered gain envelopes: Super (-8 dB 1400 ms) + modeWon (-6 dB 950 ms)
      const solo = await DR([['cue', 'superJackpot', 0.5]], { seconds: 3.0, windows: [[0, 3.0]] });
      const smSame = await DR([['cue', 'superJackpot', 0.5], ['cue', 'modeWon', 0.5]], { seconds: 3.0, windows: [[0, 3.0]] });
      const msSame = await DR([['cue', 'modeWon', 0.5], ['cue', 'superJackpot', 0.5]], { seconds: 3.0, windows: [[0, 3.0]] });
      const sm100 = await DR([['cue', 'superJackpot', 0.5], ['cue', 'modeWon', 0.6]], { seconds: 3.0, windows: [[0, 3.0]] });
      const ms100 = await DR([['cue', 'modeWon', 0.5], ['cue', 'superJackpot', 0.6]], { seconds: 3.0, windows: [[0, 3.0]] });
      t.equal(smSame.ms, msSame.ms, 'Super+modeWon rendered envelopes match bit-for-bit in both orders at t=0.5');
      t.equal(smSame.ms, solo.ms, 'Super+modeWon at t=0.5 matches Super alone');
      t.equal(sm100.ms, solo.ms, 'modeWon 100 ms after Super leaves Super envelope completely undisturbed');
      t.expect(Math.abs(smSame.ms[1000] - g8) < 0.002 && Math.abs(smSame.ms[1880] - g8) < 0.002 && smSame.ms[2800] > 0.39,
        `Super holds -8 dB (${g8.toFixed(4)}) through 1.9 s then returns to 0.4: 1.0s=${smSame.ms[1000]}, 1.88s=${smSame.ms[1880]}, 2.8s=${smSame.ms[2800]}`);
      t.expect(Math.abs(ms100.ms[580] - g6) < 0.01 && Math.abs(ms100.ms[1000] - g8) < 0.002 && Math.abs(ms100.ms[1980] - g8) < 0.002,
        `modeWon->Super (+100 ms) steps smoothly -6 -> -8 through 2.0 s: 0.58s=${ms100.ms[580]}, 1.0s=${ms100.ms[1000]}, 1.98s=${ms100.ms[1980]}`);
      t.expect(smSame.steps[0] < 0.002 && ms100.steps[0] < 0.002, `zero sample jump across duck transitions (${smSame.steps[0]}, ${ms100.steps[0]})`);

      // 2. jackpot (-7 dB 850 ms) vs jpLit (-5 dB 450 ms) in both orders & 100 ms apart
      const jlA = await DR([['cue', 'jackpot', 0.5], ['cue', 'jpLit', 0.5]], { seconds: 2.5 });
      const jlB = await DR([['cue', 'jpLit', 0.5], ['cue', 'jackpot', 0.5]], { seconds: 2.5 });
      const jl100 = await DR([['cue', 'jackpot', 0.5], ['cue', 'jpLit', 0.6]], { seconds: 2.5 });
      t.equal(jlA.ms, jlB.ms, 'jackpot+jpLit match identically in both orders');
      t.equal(jlA.ms, jl100.ms, 'jpLit 100 ms after jackpot leaves jackpot -7 dB / 850 ms untouched');
      t.expect(Math.abs(jlA.ms[1300] - g7) < 0.003, `jackpot holds -7 dB (${g7.toFixed(4)}) through 1.35 s: ${jlA.ms[1300]}`);

      // 3. Longer weaker tail (-5 dB extending to 2.7 s) after Super (-8 dB ending 1.9 s)
      const tail = await DR([['cue', 'superJackpot', 0.5], ['duck', 5, 2100, 0.6]], { seconds: 3.8, windows: [[0, 3.8]] });
      const minTail = Math.min(...tail.ms);
      t.expect(minTail >= g8 - 0.002, `no additive attenuation below -8 dB: min=${minTail} vs ${g8.toFixed(4)}`);
      t.expect(Math.abs(tail.ms[1880] - g8) < 0.002 && Math.abs(tail.ms[2650] - g5) < 0.005 && tail.ms[3600] > 0.39,
        `tail eases -8 (${tail.ms[1880]}) -> -5 (${tail.ms[2650]}) -> 0.4 (${tail.ms[3600]})`);
      t.expect(tail.steps[0] < 0.002, 'zero sample jump on tail transition: ' + tail.steps[0]);

      // 4. Slider change mid-duck + bonus hold/skip + pause/resume
      const sl = await DR([['cue', 'superJackpot', 0.5], ['level', 0.2, 0.8]], { seconds: 3.0, windows: [[0, 3.0]] });
      t.expect(Math.abs(sl.ms[1850] - dbGain(0.2, 8)) < 0.003 && Math.abs(sl.ms[2900] - 0.2) < 0.005,
        `slider drag 0.4->0.2 mid-duck holds 0.2@-8dB (${sl.ms[1850]}) and recovers to 0.2 (${sl.ms[2900]}), never stale 0.4`);
      const bs = await DR([['duck', 6, 2600, 0.2, 'bonus'], ['cue', 'superJackpot', 0.4], ['unduck', 'bonus', 0.7]], { seconds: 3.0 });
      t.expect(Math.abs(bs.ms[1750] - g8) < 0.002 && bs.ms[2700] > 0.39,
        `skipping bonus during Super keeps Super to 1.8 s (${bs.ms[1750]}) then returns to 0.4 (${bs.ms[2700]}) without bonus tail`);
      const hm = await DR([['cue', 'superJackpot', 0.5], ['hold', 0.05, 0.7], ['level', 0.25, 1.0], ['release', 0.2, 2.2]], { seconds: 3.5 });
      t.expect(hm.ms[1950] < 0.002 && Math.abs(hm.ms[3400] - 0.25) < 0.005,
        `hold stays quiet past Super expiry (${hm.ms[1950]}), release returns cleanly to new level 0.25 (${hm.ms[3400]})`);

      // 5. Live-equivalent ducked renders beside conservative unducked stress mixes (stacked Fordyce/Vapors + Valley)
      const renderMix = (n, o) => t.page.evaluate(([name, opts]) => window.__game.cueRender(name, opts), [n, o]);
      const stackedCases = [
        ['Vapors Super+modeWon+saucer (ducked, Super first)', 'superJackpot', { under: 'multiball', with: ['modeWon', 'saucer'], duck: true }],
        ['Vapors modeWon+Super+saucer (ducked, reversed)', 'modeWon', { under: 'multiball', with: ['superJackpot', 'saucer'], duck: true }],
        ['Vapors Super+modeWon+saucer (unducked stress)', 'superJackpot', { under: 'multiball', with: ['modeWon', 'saucer'], duck: false }],
        ['Fordyce jackpot+jpLit+hurry+target (ducked)', 'jackpot', { under: 'multiball', with: ['jpLit', 'hurry', 'target'], duck: true }],
        ['Fordyce jackpot+jpLit+hurry+target (unducked stress)', 'jackpot', { under: 'multiball', with: ['jpLit', 'hurry', 'target'], duck: false }],
      ];
      for (const [label, cue, opts] of stackedCases) {
        const defR = await renderMix(cue, { seconds: 4.5, vol: 0.8, ...opts });
        const fullR = await renderMix(cue, { seconds: 4.5, vol: 1.0, ...opts });
        t.log(`${label}: default(0.8)=${defR.peak} rms=${defR.rms}, full(1.0)=${fullR.peak}`);
        t.expect(defR.peak < 0.9 && fullR.peak <= 0.9, `${label}: full=${fullR.peak} <= 0.90, default=${defR.peak}`);
      }

      // Valley permutations: default < 0.75, full <= 0.90
      for (const [label, cue, opts] of [
        ['Valley wizard+bumper+sling+jackpot', 'wizard', { under: 'wizard', with: ['bumper', 'sling', 'jackpot'] }],
        ['Valley contacts-first bumper+sling+jackpot+wizard', 'bumper', { under: 'wizard', with: ['sling', 'jackpot', 'wizard'] }],
        ['Valley collect+saucer+bumper+sling', 'valleySuperCollect', { under: 'wizard', with: ['saucer', 'bumper', 'sling'] }],
        ['Valley start saucer+combo+wizard over main', 'saucer', { under: 'main', with: ['combo', 'wizard'], starts: 'wizard', fade: 0.6 }],
      ]) {
        const d = await renderMix(cue, { seconds: 5, vol: 0.8, ...opts });
        const f = await renderMix(cue, { seconds: 5, vol: 1.0, ...opts });
        t.log(`${label}: default=${d.peak}, full=${f.peak}`);
        t.expect(d.peak < 0.75 && f.peak <= 0.9, `${label}: default=${d.peak} < 0.75, full=${f.peak} <= 0.90`);
      }

      // 6. Live browser game: unlock audio, enter bonus, pause mid-bonus, resume (only remaining sim time), skip bonus
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full', music: true, sound: true, musicVol: 1 });
      await t.game('newGame', { balls: 3, seed: 1212 });
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', { player: { ball: 1, bonusX: 2 }, ball: { saveUntil: 0, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 40 && (await t.state()).scene !== 'bonus'; i++) await t.game('step', 20);
      // Advance ~1.0 s into the 2.6 s bonus -> ~1.6 s remaining
      await t.game('step', 120);
      const prePause = await t.state();
      t.equal(prePause.scene, 'bonus', 'live browser in bonus scene');
      const simRemMs = Math.round((prePause.bonus.until - prePause.t) * 1000);
      t.expect(simRemMs > 1200 && simRemMs < 1900, `~1.6 s simulation bonus remaining before pause: ${simRemMs} ms`);
      await t.game('resume');
      // Real Escape pause -> wait 350 ms wall time -> real Escape resume
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      await t.page.waitForTimeout(350);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === null, null, { timeout: 5000 });
      await t.game('pause');
      const afterResume = await t.state();
      t.expect(afterResume.audio.lastDuck && afterResume.audio.lastDuck.name === 'bonus' && afterResume.audio.lastDuck.ms <= simRemMs + 80 && afterResume.audio.lastDuck.ms >= simRemMs - 200,
        `resumed bonus duck restored for remaining sim time only (~${simRemMs} ms): ${JSON.stringify(afterResume.audio.lastDuck)}`);
      // Skip bonus with flipper -> serves Ball 2 and clears bonus duck immediately
      await t.game('act', 'flip', 'L', true);
      await t.game('step', 2);
      const afterSkip = await t.state();
      t.equal([afterSkip.scene, afterSkip.player.ball], ['game', 2], 'flipper skipped bonus to Ball 2');
      t.expect(!afterSkip.audio.duck || !afterSkip.audio.duck.active.some((d) => d.tag === 'bonus'),
        'bonus duck cleared immediately on skip: ' + JSON.stringify(afterSkip.audio.duck));

      // 7. Live browser Seed 1212 Fordyce -> Vapors stacked collect: Super keeps -8 dB active despite modeWon follower, live slider & mute behave cleanly
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.game('act', 'mode', 2);
      await t.game('act', 'multiball', 'soak');
      await t.page.evaluate(() => {
        const g = window.__game;
        g.setState({ ball: { inLane: false, launched: true, saveUntil: 999 }, features: { springTemp: 95, boilUntil: 0 } });
        g.step(300);
        g.act('clearBalls');
        g.act('addBall', 290, 370, 0, 0);
        g.act('addBall', 126, 330, 0, 0);
        for (const h of ['Superior', 'Hale', 'Maurice', 'Quapaw', 'Ozark', 'Buckstaff', 'Lamar']) g.act('switch', 'bh' + h, 'hit');
        g.step(1);
        g.act('clearBalls');
        g.act('addBall', 290, 370, 0, 0);
        g.act('addBall', 126, 330, 0, 0);
        g.setState({ ball: { inLane: false, launched: true, saveUntil: 0, combo: 0, lastMajor: { t: -10, side: '' } }, features: { springTemp: 95, boilUntil: 0 } });
      });
      await t.game('act', 'switch', 'bhFordyce', 'hit');
      await t.game('step', 1);
      const liveFord = await t.state();
      t.expect(liveFord.audio.duck && liveFord.audio.duck.db === 7, 'live Fordyce holds jackpot -7 dB (not weakened by jpLit/hurry): ' + JSON.stringify(liveFord.audio.duck));
      t.equal(liveFord.dmd.text, 'SUPER LIT + HURRY UP', 'live Fordyce keeps stacked DMD receipt');
      await t.game('act', 'switch', 'vapors', 'hit');
      await t.game('step', 1);
      const liveVap = await t.state();
      t.expect(liveVap.audio.audible.includes('superJackpot') && liveVap.audio.audible.includes('modeWon'), 'live Vapors plays both superJackpot and modeWon');
      t.expect(liveVap.audio.duck && liveVap.audio.duck.db === 8, 'live Vapors holds superJackpot -8 dB (not weakened to modeWon -6 dB): ' + JSON.stringify(liveVap.audio.duck));
      t.equal([liveVap.dmd.text, liveVap.dmd.sub.startsWith('RAID COMPLETE')], ['SUPER JACKPOT 250,000', true], 'live Vapors keeps both award receipts');
      // Live slider drag + mute during active duck
      await t.game('applySettings', { musicVol: 0.5 });
      const afterDrag = await t.state();
      t.expect(Math.abs(afterDrag.audio.musicLevel - 0.2) < 1e-6 && afterDrag.audio.duck.db === 8, 'live slider drag updates musicLevel to 0.2 while preserving active -8 dB duck');
      await t.page.click('#b-mute');
      const afterMute = await t.state();
      t.equal([afterMute.audio.muted, afterMute.audio.held], [true, true], 'live mute holds music bus silent');
      await t.page.click('#b-mute');
      await t.game('applySettings', { musicVol: 1 });
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S4-01 (Node)
  {
    name: 'W4-S4-01 (pin4-lock-spent & pin4-vapors-spent) Node: spent lock, Valley, and extra-ball opportunities suppress delayed DMD/lit(n) calls while untouched earnings, stacked entitlements, and fresh relights announce once with 3/4/5-note phrases',
    node: true,
    run(t) {
      const holdBall = (G) => {
        for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, px: 250, py: 500, vx: 0, vy: 0, layer: LAYER.FIELD, held: { sw: -2, since: G.t } });
        G.ball.inLane = false; G.ball.launched = true; G.ball.saveUntil = 0; G.ball.skillUntil = 0;
      };
      const stepLog = (G, ticks) => {
        const dmds = [], snds = [];
        for (let i = 0; i < ticks; i++) {
          tick(G);
          for (const c of G.cues) {
            if (c.k === 'dmd') dmds.push({ ...c });
            else if (c.k === 'sound') snds.push({ ...c });
          }
          G.cues.length = 0;
        }
        return { dmds, snds };
      };
      const hitSw = (G, name, kind = 'hit') => {
        const b = G.w.balls[0];
        if (kind === 'hole') {
          const h = T.holes.find((q) => q.name === name);
          Object.assign(b, { x: h.x, y: h.y, held: { sw: h.sw, since: G.t } });
          G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
        } else {
          G.w.events.push({ t: kind, sw: T.sw[name], speed: 1200, dir: 1, ball: b.id, x: 240, y: 500 });
        }
        return stepLog(G, 1);
      };

      // 1. pin4-lock-spent: Seed 1212, locks=2, locksLit=0, ramps=2 -> rampMade -> 122 ticks -> lock -> through 2.2 s
      const Gspent = freshGame(1212);
      holdBall(Gspent);
      Gspent.f.locks = 2; Gspent.f.locksLit = 0; Gspent.f.lockRamps = 0; Gspent.f.ramps = 2; Gspent.f.towerLevel = 0;
      const r1 = hitSw(Gspent, 'rampMade');
      t.equal([Gspent.f.towerLevel, Gspent.f.locksLit], [1, 1], 'ramp 3 lifts Tower to 1 and lights Lock 3');
      t.expect(r1.dmds.some((d) => d.text === 'TOWER LEVEL 1'), 'TOWER LEVEL 1 emitted immediately');
      const mid1 = stepLog(Gspent, 122);
      t.equal(mid1.snds.filter((s) => s.name === 'lit').length, 0, 'no early lit before 2.1 s');
      const lk1 = hitSw(Gspent, 'lock', 'hole');
      t.equal([Gspent.mb && Gspent.mb.kind, Gspent.f.locks, Gspent.f.locksLit], ['arlington', 0, 0], '3rd lock starts Arlington with 0 lit locks');
      t.expect(lk1.dmds.some((d) => d.text === 'ARLINGTON MULTIBALL'), 'Arlington multiball announced on lock');
      const after1 = stepLog(Gspent, 160);   // ~1.33 s more -> total > 2.35 s past rampMade
      t.equal(after1.dmds.filter((d) => d.text === 'LOCK IS LIT'), [], 'spent lock emits ZERO delayed LOCK IS LIT DMD');
      t.equal(after1.snds.filter((s) => s.name === 'lit'), [], 'spent lock emits ZERO delayed lit(0) phrase');

      // 2. pin4-lock-spent: untouched lock announces ONCE at 2.1 s with opp metadata & original score/state
      const Gkeep = freshGame(1212);
      holdBall(Gkeep);
      Gkeep.f.locks = 2; Gkeep.f.locksLit = 0; Gkeep.f.lockRamps = 0; Gkeep.f.ramps = 2; Gkeep.f.towerLevel = 0;
      const s0 = Gkeep.player.score;
      hitSw(Gkeep, 'rampMade');
      const afterKeep = stepLog(Gkeep, 280);
      const keepD = afterKeep.dmds.filter((d) => d.text === 'LOCK IS LIT');
      const keepS = afterKeep.snds.filter((s) => s.name === 'lit');
      t.equal([keepD.length, keepS.length, keepS[0] && keepS[0].n], [1, 1, 0], 'untouched lock announces LOCK IS LIT + lit(0) exactly once');
      t.expect(keepD[0] && keepD[0].opp && keepD[0].opp.kind === 'lock', 'untouched LOCK IS LIT carries lock opp token: ' + JSON.stringify(keepD[0]));
      t.equal([Gkeep.player.score - s0, Gkeep.f.locksLit, Gkeep.f.towerLevel], [10000, 1, 1], 'untouched score, locksLit, and towerLevel match original rules');

      // 3. pin4-lock-spent: spend earned lock at 0.8 s, then fresh relight at 1.4 s before 2.1 s -> old callback MUST NOT duplicate!
      const Grel = freshGame(1212);
      holdBall(Grel);
      Grel.f.locks = 0; Grel.f.locksLit = 0; Grel.f.lockRamps = 0; Grel.f.ramps = 2; Grel.f.towerLevel = 0;
      hitSw(Grel, 'rampMade');   // Tower 0->1 + Lock A scheduled at +2.1 s
      stepLog(Grel, 96);         // +0.8 s
      hitSw(Grel, 'lock', 'hole');   // spends Lock A (locks=1, locksLit=0)
      Grel.timers = Grel.timers.filter((q) => !q.kick);   // keep test ball controlled without autoLaunch interfering
      if (!Grel.w.balls.length) addBall(Grel.w, 250, 500, 0, 0);
      holdBall(Grel);
      stepLog(Grel, 72);         // +0.6 s (total 1.4 s)
      const relHit = hitSw(Grel, 'rampMade');   // ramp 4 (no towerUp) -> fresh Lock B immediate
      t.equal([relHit.dmds.filter((d) => d.text === 'LOCK IS LIT').length, relHit.snds.filter((s) => s.name === 'lit' && s.n === 0).length], [1, 1],
        'fresh relight announces its own LOCK IS LIT + lit(0) once');
      const afterRel = stepLog(Grel, 120);   // passes old Lock A's 2.1 s mark
      t.equal(afterRel.dmds.filter((d) => d.text === 'LOCK IS LIT'), [], 'old spent Lock A callback never fires over fresh Lock B relight');
      t.equal(afterRel.snds.filter((s) => s.name === 'lit'), [], 'old spent Lock A never fires duplicate lit(0) over fresh relight');

      // 4. pin4-lock-spent: stacked locks (Lock 1 pre-lit + ramp 3 stacks Lock 2) -> spending 1 preserves Lock 2; spending both suppresses
      const Gstk = freshGame(1212);
      holdBall(Gstk);
      Gstk.f.locks = 0; Gstk.f.locksLit = 1; Gstk.f.lockRamps = 0; Gstk.f.ramps = 2; Gstk.f.towerLevel = 0;
      hitSw(Gstk, 'rampMade');   // locksLit 1 -> 2, Tower 0->1, Lock 2 delayed 2.1 s
      stepLog(Gstk, 96);
      hitSw(Gstk, 'lock', 'hole');   // consumes Lock 1 -> locks=1, locksLit=1 (Lock 2 still live!)
      if (!Gstk.w.balls.length) addBall(Gstk.w, 250, 500, 0, 0);
      holdBall(Gstk);
      const afterStk = stepLog(Gstk, 200);
      t.equal([afterStk.dmds.filter((d) => d.text === 'LOCK IS LIT').length, afterStk.snds.filter((s) => s.name === 'lit' && s.n === 0).length], [1, 1],
        'stacked lock: spending pre-lit Lock 1 preserves unspent Lock 2 announcement');

      // 5. pin4-vapors-spent: Valley earned on 4th mode win -> collected at 1.30 s suppresses delayed 2.30 s lit(2); untouched announces once
      const setupWin = (wonCount, modeIdx = 3) => {
        const G = freshGame(1212);
        holdBall(G);
        G.f.modesWon = Array.from({ length: 6 }, (_, i) => (i < wonCount ? 1 : 0));
        G.f.modesPlayed = [...G.f.modesWon];
        G.f.ebLitByModes = wonCount >= 2;
        G.f.wizardLit = false;
        G.f.ebsLit = 0;
        api.startMode(G, modeIdx);
        G.mode.t0 = 0; G.mode.end = G.t + 40;
        G.cues.length = 0;
        api.endMode(G, true);
        G.cues.length = 0;
        return G;
      };

      const GvalSpent = setupWin(3, 3);   // 4th mode win -> wizardLit = true, delayed 2.3 s
      t.equal(GvalSpent.f.wizardLit, true, '4th win lights Valley');
      stepLog(GvalSpent, 156);   // 1.30 s
      const valCol = hitSw(GvalSpent, 'vapors', 'hole');
      t.equal([GvalSpent.mb && GvalSpent.mb.kind, GvalSpent.f.wizardLit], ['valley', false], 'Vapors at 1.30 s starts Valley and clears wizardLit');
      t.expect(valCol.snds.some((s) => s.name === 'wizard'), 'Valley collection fanfare plays');
      const afterValSpent = stepLog(GvalSpent, 180);   // past 2.30 s
      t.equal(afterValSpent.dmds.filter((d) => d.sub === 'IS LIT AT THE VAPORS'), [], 'spent Valley emits ZERO delayed IS LIT AT THE VAPORS DMD');
      t.equal(afterValSpent.snds.filter((s) => s.name === 'lit'), [], 'spent Valley emits ZERO delayed lit(2)');

      const GvalKeep = setupWin(3, 3);
      const afterValKeep = stepLog(GvalKeep, 310);   // past 2.30 s
      const vkD = afterValKeep.dmds.filter((d) => d.text === 'VALLEY OF THE VAPORS' && d.sub === 'IS LIT AT THE VAPORS');
      const vkS = afterValKeep.snds.filter((s) => s.name === 'lit');
      t.equal([vkD.length, vkS.length, vkS[0] && vkS[0].n], [1, 1, 2], 'untouched Valley announces IS LIT AT THE VAPORS + lit(2) once');

      // 6. pin4-vapors-spent: Extra Ball (2nd mode win) — spent before 2.3 s, untouched, stacked EB (collect 1 vs collect 2), and spent+relight
      const GebSpent = setupWin(1, 1);   // 2nd mode win -> ebsLit = 1, delayed 2.3 s
      t.equal(GebSpent.f.ebsLit, 1, '2nd win lights Extra Ball');
      stepLog(GebSpent, 132);   // 1.1 s
      const ebCol = hitSw(GebSpent, 'vapors', 'hole');
      t.equal([GebSpent.f.ebsLit, GebSpent.player.extraBalls], [0, 1], 'Vapors collects EB and clears ebsLit');
      t.expect(ebCol.snds.some((s) => s.name === 'extraBall'), 'extraBall collection fanfare plays');
      const afterEbSpent = stepLog(GebSpent, 200);
      t.equal(afterEbSpent.dmds.filter((d) => d.text === 'EXTRA BALL IS LIT'), [], 'spent EB emits ZERO delayed EXTRA BALL IS LIT');
      t.equal(afterEbSpent.snds.filter((s) => s.name === 'lit'), [], 'spent EB emits ZERO delayed lit(1)');

      const GebKeep = setupWin(1, 1);
      const afterEbKeep = stepLog(GebKeep, 310);
      const ekD = afterEbKeep.dmds.filter((d) => d.text === 'EXTRA BALL IS LIT');
      const ekS = afterEbKeep.snds.filter((s) => s.name === 'lit');
      t.equal([ekD.length, ekS.length, ekS[0] && ekS[0].n], [1, 1, 1], 'untouched EB announces EXTRA BALL IS LIT + lit(1) once');

      // Stacked EB: EB #1 pre-lit (Fifth Season) + 2nd mode win stacks EB #2 -> collect 1 leaves EB #2 live!
      const GebStack1 = freshGame(1212);
      holdBall(GebStack1);
      GebStack1.f.modesWon = [1, 0, 0, 0, 0, 0]; GebStack1.f.modesPlayed = [1, 0, 0, 0, 0, 0];
      GebStack1.f.fifth = 299;
      hitSw(GebStack1, 'spinner');   // Fifth Season earns EB #1 (ebsLit = 1)
      t.equal(GebStack1.f.ebsLit, 1, 'Fifth Season earned EB #1');
      api.startMode(GebStack1, 1); GebStack1.mode.t0 = 0; GebStack1.mode.end = GebStack1.t + 40;
      api.endMode(GebStack1, true);   // 2nd mode win stacks EB #2 (ebsLit = 2, delayed 2.3 s)
      GebStack1.cues.length = 0;
      t.equal(GebStack1.f.ebsLit, 2, '2nd mode win stacked EB #2 (ebsLit = 2)');
      stepLog(GebStack1, 120);   // 1.0 s
      const col1 = hitSw(GebStack1, 'vapors', 'hole');   // collects EB #1 -> ebsLit = 1 (EB #2 still unspent!)
      t.equal([GebStack1.f.ebsLit, col1.dmds.some((d) => d.text === 'EXTRA BALL' && d.sub === 'ANOTHER LIT')], [1, true], 'collecting 1 of 2 stacked EBs leaves 1 unspent');
      const afterStk1 = stepLog(GebStack1, 200);   // passes 2.3 s
      t.equal([afterStk1.dmds.filter((d) => d.text === 'EXTRA BALL IS LIT').length, afterStk1.snds.filter((s) => s.name === 'lit' && s.n === 1).length], [1, 1],
        'stacked EB: genuine unspent EB #2 still announces once at 2.3 s with lit(1)');

      // Stacked EB: collecting BOTH before 2.3 s suppresses EB #2 delayed announcement
      const GebStack2 = freshGame(1212);
      holdBall(GebStack2);
      GebStack2.f.modesWon = [1, 0, 0, 0, 0, 0]; GebStack2.f.modesPlayed = [1, 0, 0, 0, 0, 0];
      GebStack2.f.fifth = 299;
      hitSw(GebStack2, 'spinner');
      api.startMode(GebStack2, 1); GebStack2.mode.t0 = 0; GebStack2.mode.end = GebStack2.t + 40;
      api.endMode(GebStack2, true);
      GebStack2.cues.length = 0;
      stepLog(GebStack2, 60);
      hitSw(GebStack2, 'vapors', 'hole');
      GebStack2.timers = GebStack2.timers.filter((q) => !q.kick);
      holdBall(GebStack2);
      stepLog(GebStack2, 60);
      hitSw(GebStack2, 'vapors', 'hole');   // collects EB #2 as well -> ebsLit = 0
      t.equal(GebStack2.f.ebsLit, 0, 'both stacked EBs collected before 2.3 s');
      const afterStk2 = stepLog(GebStack2, 220);
      t.equal([afterStk2.dmds.filter((d) => d.text === 'EXTRA BALL IS LIT').length, afterStk2.snds.filter((s) => s.name === 'lit').length], [0, 0],
        'collecting both stacked EBs before 2.3 s suppresses delayed EXTRA BALL IS LIT + lit(1)');

      // Spent EB + fresh Fifth Season relight before 2.3 s -> spent callback must not duplicate
      const GebRel = setupWin(1, 1);   // mode-2 EB #A delayed 2.3 s
      stepLog(GebRel, 96);             // 0.8 s
      hitSw(GebRel, 'vapors', 'hole'); // spends EB #A (ebsLit = 0)
      GebRel.timers = GebRel.timers.filter((q) => !q.kick);
      holdBall(GebRel);
      GebRel.f.fifth = 299;
      const fsHit = hitSw(GebRel, 'spinner');   // fresh Fifth Season EB #B (ebsLit = 1)
      t.equal([GebRel.f.ebsLit, fsHit.snds.filter((s) => s.name === 'lit' && s.n === 1).length], [1, 1], 'fresh Fifth Season relight emits its own lit(1)');
      const afterEbRel = stepLog(GebRel, 220);   // passes old EB #A's 2.3 s timer
      t.equal([afterEbRel.dmds.filter((d) => d.text === 'EXTRA BALL IS LIT').length, afterEbRel.snds.filter((s) => s.name === 'lit').length], [0, 0],
        'spent mode-2 EB callback never fires over fresh Fifth Season relight');

      // 7. Retain distinct 3, 4, and 5-note lit phrases spaced 90 ms (lock=0, extraBall=1, valley=2)
      const saved = { ctx: audio.ctx, on: audio.on, hold: audio.hold, paused: audio.paused, muted: audio.muted, last: { ...audio.last } };
      try {
        const spy = makeAudioSpy(10);
        globalThis.window = { AudioContext: spy.Ctx };
        audio.ctx = null; audio.on = true; audio.hold = false; audio.paused = false; audio.muted = false;
        unlock();
        for (const [idx, wantCount] of [[0, 3], [1, 4], [2, 5]]) {
          const t0 = (spy.Ctx.last.currentTime += 1), b0 = spy.nodes.length;
          sfx('lit', 1, 0, { n: idx });
          const oscs = spy.nodes.slice(b0).filter((n) => n.kind === 'osc');
          t.equal(oscs.length, wantCount, `lit(${idx}) synthesizes ${wantCount} distinct notes`);
          t.equal(oscs.map((o) => +(o.fCalls[0][2] - t0).toFixed(3)), Array.from({ length: wantCount }, (_, k) => +(k * 0.09).toFixed(3)), `lit(${idx}) notes spaced 90 ms`);
        }
      } finally {
        stopMusic();
        Object.assign(audio, saved);
        delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S4-01 (Browser: live DMD, #live queue, audio on/off)
  {
    name: 'W4-S4-01 (pin4-lock-spent & pin4-vapors-spent) live browser: spent opportunities retire delayed phrases and waiting DMD/#live banners immediately (effects on & off) while genuine stacks and untouched earnings announce cleanly',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('applySettings', { tipsSeen: true, motion: 'full', callouts: true, sound: true, music: true });

      const resetTrace = () => t.page.evaluate(() => {
        window.__w4Live = [];
        if (window.__w4Obs) window.__w4Obs.disconnect();
        const el = document.getElementById('live');
        window.__w4Obs = new MutationObserver(() => { const s = (el.textContent || '').trim(); if (s) window.__w4Live.push(s); });
        window.__w4Obs.observe(el, { childList: true, characterData: true, subtree: true });
        const a = window.__game.getState().audio;
        window.__w4LastP = a.played.slice();
        window.__w4LastA = a.audible.slice();
        window.__w4NewP = [];
        window.__w4NewA = [];
        window.__w4Sample = () => {
          const cur = window.__game.getState().audio;
          const diff = (prev, next, dst) => {
            let k = Math.min(prev.length, next.length);
            while (k > 0) {
              let ok = true;
              for (let i = 0; i < k; i++) if (prev[prev.length - k + i] !== next[i]) { ok = false; break; }
              if (ok) break;
              k--;
            }
            for (let i = k; i < next.length; i++) dst.push(next[i]);
          };
          diff(window.__w4LastP, cur.played, window.__w4NewP);
          diff(window.__w4LastA, cur.audible, window.__w4NewA);
          window.__w4LastP = cur.played.slice();
          window.__w4LastA = cur.audible.slice();
        };
      });
      const stepChunk = async (ticks, clockMs = null) => t.page.evaluate(([n, clk]) => {
        window.__game.act('placeBall', 250, 500, 0, 0);
        if (clk != null) window.__game.act('clock', clk);
        window.__game.step(n);
        window.__w4Sample();
      }, [ticks, clockMs]);

      // 1. pin4-lock-spent in live browser (effects ON then effects OFF): spent -> 0 delayed LOCK IS LIT/lit; untouched -> 1
      for (const soundOn of [true, false]) {
        await t.game('applySettings', { sound: soundOn });
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 30);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.setState({ features: { locks: 2, locksLit: 0, lockRamps: 0, ramps: 2, towerLevel: 0 }, ball: { inLane: false, launched: true, saveUntil: 999 } });
          g.act('placeBall', 250, 500, 0, 0);
          g.act('dmdClear');
        });
        await resetTrace();
        await t.game('act', 'switch', 'rampMade', 'hit');
        await stepChunk(1);
        for (let k = 0; k < 6; k++) await stepChunk(20);
        await stepChunk(2);   // 122 ticks (~1.017 s)
        await t.game('act', 'switch', 'lock', 'hole');
        await stepChunk(1);
        for (let k = 0; k < 8; k++) await stepChunk(20);
        const spent = await t.page.evaluate(() => ({
          s: window.__game.getState(),
          live: window.__game.liveState(),
          log: window.__w4Live.slice(),
          newPlayed: window.__w4NewP.slice(),
          newAudible: window.__w4NewA.slice(),
        }));
        t.equal(spent.s.mb && spent.s.mb.kind, 'arlington', `sound=${soundOn}: Arlington started on 3rd lock`);
        t.expect(spent.s.dmd.text !== 'LOCK IS LIT' && !spent.s.dmd.queue.includes('LOCK IS LIT'), `sound=${soundOn}: zero stale LOCK IS LIT on DMD`);
        t.expect(!spent.log.some((x) => /LOCK IS LIT/i.test(x)) && !spent.live.pending.some((q) => /LOCK IS LIT/i.test(q.text)),
          `sound=${soundOn}: zero stale LOCK IS LIT in #live: ${JSON.stringify({ log: spent.log, pending: spent.live.pending })}`);
        t.equal(spent.newPlayed.filter((n) => n === 'lit'), [], `sound=${soundOn}: zero delayed lit cues played`);
        t.equal(spent.newAudible.filter((n) => n === 'lit'), [], `sound=${soundOn}: zero delayed lit cues audible`);

        // Untouched earning -> announces LOCK IS LIT once; lit audible only when soundOn
        await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
        await t.game('pause');
        await t.game('step', 30);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.setState({ features: { locks: 2, locksLit: 0, lockRamps: 0, ramps: 2, towerLevel: 0 }, ball: { inLane: false, launched: true, saveUntil: 999 } });
          g.act('placeBall', 250, 500, 0, 0);
          g.act('dmdClear');
        });
        await resetTrace();
        await t.game('act', 'clock', 50000);
        await t.game('act', 'switch', 'rampMade', 'hit');
        await stepChunk(1, 50010);
        for (let k = 0; k < 14; k++) await stepChunk(20, 50000 + (k + 1) * 170);
        const kept = await t.page.evaluate(() => ({
          s: window.__game.getState(),
          live: window.__game.liveState(),
          log: window.__w4Live.slice(),
          newPlayed: window.__w4NewP.slice(),
          newAudible: window.__w4NewA.slice(),
        }));
        const sawLockText = kept.s.dmd.text === 'LOCK IS LIT' || kept.s.dmd.queue.includes('LOCK IS LIT') || kept.log.some((x) => /LOCK IS LIT/i.test(x)) || kept.live.pending.some((q) => /LOCK IS LIT/i.test(q.text));
        t.expect(sawLockText, `sound=${soundOn}: untouched lock announces LOCK IS LIT`);
        t.equal(kept.newPlayed.filter((n) => n === 'lit').length, 1, `sound=${soundOn}: untouched lock enqueues lit cue once`);
        if (soundOn) t.equal(kept.newAudible.filter((n) => n === 'lit').length, 1, 'sound=true: untouched lock renders audible lit once');
        else t.equal(kept.newAudible.filter((n) => n === 'lit').length, 0, 'sound=false: effects-off emits zero audible lit');
      }
      await t.game('applySettings', { sound: true });
      await t.game('act', 'clock', null);

      // 2. pin4-vapors-spent: collect EB while EXTRA BALL IS LIT is WAITING in DMD queue and #live queue -> immediately retired!
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.evaluate(() => {
        const g = window.__game;
        g.setState({ features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 0, 0, 0, 0, 0], ebLitByModes: false, ebsLit: 0, wizardLit: false }, ball: { inLane: false, launched: true, saveUntil: 999 } });
        g.act('placeBall', 250, 500, 0, 0);
        g.act('mode', 1);
        g.step(2);
        g.act('endMode', true);   // 2nd win -> ebsLit=1, schedules EXTRA BALL IS LIT at +2.3 s
        g.act('clock', 60000);
        g.act('dmdClear');
      });
      await resetTrace();
      // Hold ball steady through 2.17 s, then trigger a prio-3 DANGER banner right before 2.3 s so EXTRA BALL IS LIT lands in dmd.queue & liveQ!
      for (let k = 0; k < 13; k++) await stepChunk(20);
      await t.page.evaluate(() => {
        const g = window.__game;
        g.setState({ player: { bob: 1.5, warnings: 0, tilted: false } });
        g.act('nudge', 'up');   // prio-3 DANGER on dmd.cur + active #live cooldown!
        g.act('clock', 60100);
        g.step(1);
        window.__w4Sample();
      });
      await stepChunk(24, 60250);   // crosses 2.3 s -> EXTRA BALL IS LIT (prio 2) sits waiting behind DANGER (prio 3)!
      const waiting = await t.page.evaluate(() => ({ s: window.__game.getState(), live: window.__game.liveState(), log: window.__w4Live.slice() }));
      t.equal([waiting.s.dmd.text, waiting.s.dmd.queue.includes('EXTRA BALL IS LIT')], ['DANGER', true],
        'EXTRA BALL IS LIT is waiting in dmd.queue behind DANGER: ' + JSON.stringify(waiting.s.dmd));
      t.expect(waiting.live.pending.some((q) => /EXTRA BALL IS LIT/i.test(q.text)),
        'EXTRA BALL IS LIT is waiting in #live queue: ' + JSON.stringify(waiting.live));
      // Now collect EB at Vapors while EXTRA BALL IS LIT is waiting!
      await t.game('act', 'switch', 'vapors', 'hole');
      await stepChunk(1, 60350);
      const afterWaitCol = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        live: window.__game.liveState(),
        log: window.__w4Live.slice(),
        newAudible: window.__w4NewA.slice(),
      }));
      t.equal([afterWaitCol.s.dmd.text, afterWaitCol.s.dmd.queue.includes('EXTRA BALL IS LIT'), afterWaitCol.s.features.ebsLit, afterWaitCol.s.player.extraBalls],
        ['EXTRA BALL', false, 0, 1], 'collecting at Vapors shows EXTRA BALL and immediately purges waiting EXTRA BALL IS LIT from dmd.queue');
      t.equal(afterWaitCol.live.pending.filter((q) => /EXTRA BALL IS LIT/i.test(q.text)), [],
        'waiting EXTRA BALL IS LIT immediately purged from #live queue on collection');
      t.expect(afterWaitCol.newAudible.includes('extraBall'), 'extraBall collection fanfare played');

      // 3. pin4-vapors-spent: Valley collected before 2.3 s suppresses delayed IS LIT AT THE VAPORS & lit(2) in live browser
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.evaluate(() => {
        const g = window.__game;
        g.setState({ features: { modesWon: [1, 1, 1, 0, 0, 0], modesPlayed: [1, 1, 1, 0, 0, 0], ebLitByModes: true, ebsLit: 0, wizardLit: false }, ball: { inLane: false, launched: true, saveUntil: 999 } });
        g.act('placeBall', 250, 500, 0, 0);
        g.act('mode', 3);
        g.step(2);
        g.act('endMode', true);   // 4th win -> wizardLit=true, delayed 2.3 s
        g.act('clock', 70000);
        g.act('dmdClear');
      });
      await resetTrace();
      for (let k = 0; k < 7; k++) await stepChunk(22);   // ~1.28 s
      await t.game('act', 'switch', 'vapors', 'hole');
      await stepChunk(1, 70200);
      for (let k = 0; k < 9; k++) await stepChunk(20, 70200 + (k + 1) * 180);
      const valRes = await t.page.evaluate(() => ({
        s: window.__game.getState(),
        live: window.__game.liveState(),
        log: window.__w4Live.slice(),
        newPlayed: window.__w4NewP.slice(),
        newAudible: window.__w4NewA.slice(),
      }));
      t.equal(valRes.s.mb && valRes.s.mb.kind, 'valley', 'Valley started on Vapors collection before 2.3 s');
      t.expect(valRes.newPlayed.includes('wizard') && valRes.newAudible.includes('wizard') && !valRes.newPlayed.includes('lit'),
        'wizard fanfare played with ZERO delayed lit(2): ' + JSON.stringify(valRes.newPlayed));
      t.expect(!valRes.log.some((x) => /IS LIT AT THE VAPORS/i.test(x)) && !valRes.live.pending.some((q) => /IS LIT AT THE VAPORS/i.test(q.text)),
        'zero stale IS LIT AT THE VAPORS in #live: ' + JSON.stringify({ log: valRes.log, pending: valRes.live.pending }));

      // 4. pin4-vapors-spent: active #live opportunity text immediately retires on collection AND stacked EB preserves unspent EB #2 in live browser
      await t.game('newGame', { seed: 1212, balls: 3, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 30);
      await t.page.evaluate(() => {
        const g = window.__game;
        g.setState({ features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 0, 0, 0, 0, 0], ebLitByModes: false, ebsLit: 0, fifth: 299, wizardLit: false }, ball: { inLane: false, launched: true, saveUntil: 999 } });
        g.act('placeBall', 250, 500, 0, 0);
        g.act('dmdClear');
      });
      await resetTrace();
      // Fifth Season immediately puts FIFTH SEASON / EXTRA BALL IS LIT into active #live
      await t.game('act', 'switch', 'spinner', 'hit');
      await stepChunk(1, 80000);
      const activeLive = await t.page.evaluate(() => window.__game.liveState());
      t.expect(/EXTRA BALL IS LIT/i.test(activeLive.text) || activeLive.pending.some((q) => /EXTRA BALL IS LIT/i.test(q.text)),
        'Fifth Season delivers EXTRA BALL IS LIT to #live: ' + JSON.stringify(activeLive));
      // Stack EB #2 via 2nd mode win, then collect EB #1 immediately while Fifth Season banner is active
      await t.page.evaluate(() => {
        const g = window.__game;
        g.act('mode', 1);
        g.step(2);
        g.act('endMode', true);   // stacks EB #2 (ebsLit=2, delayed 2.3 s)
        window.__w4Sample();
      });
      await stepChunk(60, 80500);
      await t.game('act', 'switch', 'vapors', 'hole');
      await stepChunk(1, 80600);
      const afterStk1Col = await t.page.evaluate(() => ({ s: window.__game.getState(), live: window.__game.liveState() }));
      t.equal([afterStk1Col.s.features.ebsLit, afterStk1Col.s.dmd.text, afterStk1Col.s.dmd.sub], [1, 'EXTRA BALL', 'ANOTHER LIT'],
        'stacked EB #1 collect shows EXTRA BALL / ANOTHER LIT with 1 unspent EB left');
      t.expect(!/FIFTH SEASON/i.test(afterStk1Col.live.text) && !afterStk1Col.live.pending.some((q) => /FIFTH SEASON/i.test(q.text)),
        'spent Fifth Season EB #1 retired from active #live and queue: ' + JSON.stringify(afterStk1Col.live));
      // Advance past 2.3 s -> unspent EB #2 still announces once!
      const preEb2Lit = await t.page.evaluate(() => window.__w4NewP.filter((n) => n === 'lit').length);
      for (let k = 0; k < 12; k++) await stepChunk(20, 80600 + (k + 1) * 180);
      const afterEb2 = await t.page.evaluate((p0) => ({
        s: window.__game.getState(),
        live: window.__game.liveState(),
        log: window.__w4Live.slice(),
        addedLit: window.__w4NewP.filter((n) => n === 'lit').length - p0,
      }), preEb2Lit);
      t.equal(afterEb2.addedLit, 1, 'unspent stacked EB #2 announces delayed lit(1) once in live browser');
      t.expect(afterEb2.s.dmd.text === 'EXTRA BALL IS LIT' || afterEb2.s.dmd.queue.includes('EXTRA BALL IS LIT') || afterEb2.log.some((x) => /EXTRA BALL IS LIT\. AT THE VAPORS/i.test(x)) || afterEb2.live.pending.some((q) => /EXTRA BALL IS LIT\. AT THE VAPORS/i.test(q.text)),
        'unspent stacked EB #2 announces EXTRA BALL IS LIT in live browser');

      // Clean up
      await t.page.evaluate(() => { if (window.__w4Obs) { window.__w4Obs.disconnect(); window.__w4Obs = null; } });
      await t.game('act', 'clock', null);
    },
  },
];
