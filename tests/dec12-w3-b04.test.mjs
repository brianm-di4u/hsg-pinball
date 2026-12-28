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
];
