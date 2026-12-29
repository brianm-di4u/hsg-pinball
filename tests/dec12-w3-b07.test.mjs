// Pipeline dec12 Wave 3, Batch W3-B07 (WF-4 sonic_world_music — W4-S5-01 / CD-WF4-16):
// Schedule the opening bar from the destination game state (intensity + ambience bed params),
// separate pure mix computation from checkGoals() side effects, keep Title and Results calm across
// periodic updates & hosted comparison open/close, and match entry state in offline cueRender tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as music from '../src/js/ui/music.js';
import { makeAudioKit } from '../src/js/ui/audiokit.js';
import { audio, unlock, startMusic, stopMusic, setVolumes, musicIntensity, ambienceParam, audioNow } from '../src/js/ui/audio.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const barDurOf = (score, inten) => (60 / (score.bpm * (1 + 0.06 * inten))) * (score.beats || 4);
const freqToMidi = (f) => Math.round(69 + 12 * Math.log2(f / 440));

function makeAudioSpy(startTime = 10) {
  const nodes = [];
  const starts = [];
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
      id: nodes.length, kind, outs, gCalls, fCalls, type: 'sine',
      gain: param(gCalls, 1), frequency: param(fCalls, 0), Q: param([], 0), pan: param([], 0),
      buffer: null, curve: null, oversample: 'none', startAt: null, stopAt: null,
      connect(x) { outs.push(x && x._raw ? x._raw : x); return x; },
      start(t = 0) { o.startAt = t; starts.push(o); },
      stop(t = 0) { o.stopAt = t; },
      disconnect() {},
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
  return { Ctx, nodes, starts };
}

function summarizeSpyBar(starts, t0, barDur) {
  const lo = t0 - 0.004, hi = t0 + barDur - 0.004;
  const inBar = starts.filter((n) => n.startAt != null && n.startAt >= lo && n.startAt < hi);
  const hats = inBar.filter((n) => n.kind === 'bufsrc' && n.stopAt != null && Math.abs((n.stopAt - n.startAt) - 0.06) < 0.006);
  const snares = inBar.filter((n) => n.kind === 'bufsrc' && n.stopAt != null && Math.abs((n.stopAt - n.startAt) - 0.15) < 0.006);
  const kicks = inBar.filter((n) => n.kind === 'osc' && n.fCalls.some((c) => c[0] === 'set' && Math.abs(c[1] - 115) < 1));
  const byTime = new Map();
  for (const n of inBar) {
    if (n.kind !== 'osc' || n.type !== 'sine' || !(n.frequency.value > 40)) continue;
    const key = n.startAt.toFixed(4);
    if (!byTime.has(key)) byTime.set(key, []);
    byTime.get(key).push(n.frequency.value);
  }
  const organLeadMidis = [];
  for (const [tk, fs] of byTime) {
    for (const f of fs) {
      if (fs.some((x) => Math.abs(x - f * 2) < 1.5) && fs.some((x) => Math.abs(x - f * 3) < 2.5)) {
        const m = freqToMidi(f);
        if (m > 61) organLeadMidis.push({ dt: +(+tk - t0).toFixed(4), midi: m });
      }
    }
  }
  return {
    hats: hats.length,
    snares: snares.length,
    kicks: kicks.length,
    hatDts: hats.map((n) => +(n.startAt - t0).toFixed(4)).sort((a, b) => a - b),
    snareDts: snares.map((n) => +(n.startAt - t0).toFixed(4)).sort((a, b) => a - b),
    organLeadMidis: organLeadMidis.sort((a, b) => a.dt - b.dt),
  };
}

const AUDIO_SPY_INIT = () => {
  const events = [];
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC && !AC.__w3b07Patched) {
    AC.__w3b07Patched = true;
    const origOsc = AC.prototype.createOscillator;
    const origBuf = AC.prototype.createBufferSource;
    AC.prototype.createOscillator = function (...args) {
      const node = origOsc.apply(this, args);
      const origStart = node.start.bind(node);
      const origStop = node.stop.bind(node);
      const rec = { kind: 'osc', startAt: null, stopAt: null, type: 'sine', freq: 440, createdAt: this.currentTime };
      node.start = function (t = 0, ...rest) {
        rec.startAt = typeof t === 'number' ? t : this.context.currentTime;
        rec.type = node.type;
        rec.freq = node.frequency.value;
        events.push(rec);
        return origStart(t, ...rest);
      };
      node.stop = function (t = 0, ...rest) {
        rec.stopAt = typeof t === 'number' ? t : this.context.currentTime;
        return origStop(t, ...rest);
      };
      return node;
    };
    AC.prototype.createBufferSource = function (...args) {
      const node = origBuf.apply(this, args);
      const origStart = node.start.bind(node);
      const origStop = node.stop.bind(node);
      const rec = { kind: 'bufsrc', startAt: null, stopAt: null, createdAt: this.currentTime };
      node.start = function (t = 0, ...rest) {
        rec.startAt = typeof t === 'number' ? t : this.context.currentTime;
        events.push(rec);
        return origStart(t, ...rest);
      };
      node.stop = function (t = 0, ...rest) {
        rec.stopAt = typeof t === 'number' ? t : this.context.currentTime;
        return origStop(t, ...rest);
      };
      return node;
    };
  }
  window.__w3b07Spy = { events };
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W4-S5-01 [node]
  {
    name: 'W4-S5-01 pure sceneMix & ENTRY_INTENSITY separate mix state from checkGoals, keep title/results calm, preserve closed doors, and schedule Bar 0 from destination state across two offsets & muted entry',
    node: true,
    async run(t) {
      const { SCORES, MB_SCORES, MODE_SCORES, MUSIC_LEVEL, AMBIENCE_LEVEL, ENTRY_INTENSITY, sceneMix } = music;
      // Closed-door invariants (CD-WF4-04, CD-WF4-05, CD-WF4-08, CD-WF4-16)
      t.equal(SCORES.wizard.bpm, 132, 'CD-WF4-05: Valley base stays 132 BPM');
      t.equal(SCORES.multiball.bpm, 150, 'multiball base stays 150 BPM');
      t.equal(SCORES.results.bpm, 72, 'results ballad stays 72 BPM');
      t.equal([MUSIC_LEVEL, AMBIENCE_LEVEL], [0.4, 1], 'CD-WF4-04: quiet music/ambience levels preserved');
      t.expect(typeof sceneMix === 'function' && ENTRY_INTENSITY && ENTRY_INTENSITY.multiball === 0.7 && ENTRY_INTENSITY.wizard === 1, 'music.js exports ENTRY_INTENSITY & pure sceneMix');

      // Pure sceneMix matrix: title, results (even with high modesPlayed/boil), quiet main, mode, multiball, boil floor, wizard, bonus
      t.equal(sceneMix({ demo: true, f: { modesPlayed: [1, 1, 1, 1, 1, 1], boilUntil: 99, springTemp: 143 }, t: 5 }), { intensity: 0, steam: 0, crowd: 0, raid2: 0 }, 'title stays calm (0)');
      t.equal(sceneMix({ demo: false, scene: 'over', f: { modesPlayed: [1, 1, 1, 1, 0, 0], boilUntil: 99, springTemp: 143 }, t: 5 }), { intensity: 0, steam: 0, crowd: 0, raid2: 0 }, 'results (scene=over) stays calm (0) despite prior modes & boil');
      t.equal(sceneMix({ demo: false, scene: 'game', target: 'results', f: { modesPlayed: [1, 1, 1, 0, 0, 0] }, t: 5 }).intensity, 0, 'explicit results target stays calm (0)');
      t.equal(sceneMix({ demo: false, scene: 'game', f: { modesPlayed: [0, 0, 0, 0, 0, 0], springTemp: 100 }, t: 5 }), { intensity: 0.2, steam: 0, crowd: 0, raid2: 0 }, 'quiet main starts at 0.2');
      t.equal(sceneMix({ demo: false, scene: 'bonus', f: { modesPlayed: [1, 1, 0, 0, 0, 0], springTemp: 100 }, t: 5 }).intensity, 0.44, 'bonus keeps main intensity (not results 0)');
      t.equal(sceneMix({ demo: false, scene: 'game', mode: { id: 'derby', data: { horses: [0, 40, 20, 10], surge: [4], surge2: [] } }, modeLeft: 25, surgeSecs: 3, t: 5, f: { modesPlayed: [0, 0, 0, 0, 0, 0], springTemp: 100 } }), { intensity: 0.6, steam: 0, crowd: 0.6, raid2: 0 }, 'mode computes 0.6 intensity & Derby crowd+surge');
      t.equal(sceneMix({ demo: false, scene: 'game', mb: { kind: 'arlington' }, f: { modesPlayed: [0, 0, 0, 0, 0, 0], springTemp: 100 }, t: 5 }).intensity, 0.7, 'Arlington multiball computes 0.7');
      t.equal(sceneMix({ demo: false, scene: 'game', mb: { kind: 'arlington' }, f: { modesPlayed: [0, 0, 0, 0, 0, 0], springTemp: 143, boilUntil: 20 }, t: 5 }), { intensity: 0.75, steam: 1, crowd: 0, raid2: 0 }, '143 F Boil keeps 0.75 intensity floor & steam=1');
      t.equal(sceneMix({ demo: false, scene: 'game', mb: { kind: 'valley' }, f: { modesPlayed: [1, 1, 1, 1, 0, 0], springTemp: 121.5 }, t: 5 }), { intensity: 1, steam: 0.5, crowd: 0, raid2: 0 }, 'Valley computes intensity 1 & live steam');

      // Source ordering verification in main.js: destination mix applied BEFORE startMusic, and separated from checkGoals
      const mainSrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'main.js'), 'utf8');
      t.expect(/applyAudioMix\(['"]title['"]\);\s*startMusic\(['"]title['"]\)/.test(mainSrc), 'startDemo applies title mix before startMusic');
      t.expect(/applyAudioMix\(['"]main['"]\);\s*startMusic\(['"]main['"]/.test(mainSrc), 'app.start applies main mix before startMusic');
      t.expect(/applyAudioMix\(['"]results['"]\);\s*startMusic\(['"]results['"]\)/.test(mainSrc), 'gameOverFlow applies results mix before startMusic');
      const modeLine = mainSrc.match(/case 'mode':[^\n]+/)?.[0] || '';
      const mbLine = mainSrc.match(/case 'mb':[^\n]+/)?.[0] || '';
      t.expect(modeLine.indexOf('applyAudioMix') >= 0 && modeLine.indexOf('applyAudioMix') < modeLine.indexOf('startMusic'), 'routeCues mode applies mix before startMusic: ' + modeLine);
      t.expect(mbLine.indexOf('applyAudioMix') >= 0 && mbLine.indexOf('applyAudioMix') < mbLine.indexOf('startMusic'), 'routeCues mb applies mix before startMusic: ' + mbLine);
      const mixFn = mainSrc.slice(mainSrc.indexOf('function applyAudioMix'), mainSrc.indexOf('function applyAudioMix') + 450);
      t.equal(/checkGoals/.test(mixFn), false, 'applyAudioMix has zero checkGoals() side effects');

      // Seeded Node audiokit reference comparison for Arlington (0.2 -> 0.7) and Valley (0.7 -> 1.0) at 2 offsets + muted entry
      const refRun = (score, inten, seed = 0x5EED1) => {
        const spy = makeAudioSpy(10);
        const ctx = new spy.Ctx();
        const kit = makeAudioKit(ctx, ctx.destination, { seed, music: MUSIC_LEVEL, ambience: AMBIENCE_LEVEL });
        kit.music.intensity(inten);
        kit.music.play(score, { at: 10.03, fade: 0.6 });
        const d = barDurOf(score, inten);
        kit.scheduleUntil(10.03 + d * 1.5);
        return {
          info: kit.music.info(),
          b0: summarizeSpyBar(spy.starts, 10.03, d),
          b1: summarizeSpyBar(spy.starts, 10.03 + d, d),
        };
      };
      const refArl = refRun(MB_SCORES.arlington, 0.7);
      const refVal = refRun(SCORES.wizard, 1.0);
      t.equal([refArl.b0.hats, refArl.b0.snares, refArl.b0.kicks], [8, 3, 2], 'seeded Arlington reference bar 0 has full perc+perc2 kit (8 hats, 3 snares, 2 kicks)');
      const refFirstValLead = refVal.b0.organLeadMidis.length ? refVal.b0.organLeadMidis : refVal.b1.organLeadMidis;
      t.expect(refFirstValLead.length > 0 && refFirstValLead.every((n) => n.midi >= 70), 'seeded Valley reference first played lead phrase is lifted (>= MIDI 70): ' + JSON.stringify(refFirstValLead));

      // Verify transition at two offsets in old bar (early +0.40 s, late +1.85 s) through audio.js + unlock pre-sync + muted entry
      const saved = { ctx: audio.ctx, on: audio.on, music: audio.music, ambience: audio.ambience, hold: audio.hold, paused: audio.paused, muted: audio.muted, intensity: audio.intensity, params: { ...audio.params } };
      try {
        // Pre-unlock intensity & param sync into unlock()
        const preSpy = makeAudioSpy(10);
        globalThis.window = { AudioContext: preSpy.Ctx };
        audio.ctx = null; audio.kit = null; audio.muted = false; audio.hold = false; audio.paused = false;
        musicIntensity(0.7);
        ambienceParam('steam', 0.8);
        startMusic('multiball', 'arlington', { now: true, fade: 0.6 });
        unlock();
        const preNow = audioNow();
        t.equal([preNow.musicTrack, preNow.intensity, preNow.musicFade], ['multiball:arlington', 0.7, 0.6], 'unlock() syncs pre-unlock intensity & pending opt before scheduling Bar 0');
        t.expect(Math.abs(preNow.musicBarDur - barDurOf(MB_SCORES.arlington, 0.7)) < 1e-4, 'pre-unlock Arlington Bar 0 barDur matches 0.7: ' + preNow.musicBarDur);
        t.expect(preNow.barLog && preNow.barLog[0] && preNow.barLog[0].perc2 === true, 'pre-unlock Arlington Bar 0 includes perc2');
        stopMusic(); audio.ctx = null; audio.kit = null;

        // Two offsets in old bar: Arlington from quiet main (0.2 -> 0.7) and Valley from Arlington (0.7 -> 1.0)
        for (const offset of [0.4, 1.85]) {
          const spy = makeAudioSpy(10);
          globalThis.window = { AudioContext: spy.Ctx };
          audio.ctx = null; audio.kit = null; audio.muted = false; audio.hold = false; audio.paused = false;
          unlock();
          const c = spy.Ctx.last;
          musicIntensity(0.2);
          startMusic('main', null, true);
          c.currentTime = 10 + offset;
          audio.kit.scheduleUntil(c.currentTime + 0.25);
          const markArl = spy.starts.length;
          musicIntensity(0.7);
          startMusic('multiball', 'arlington', { now: true, fade: 0.6 });
          const arlAt = audioNow().musicAt, arlDur = barDurOf(MB_SCORES.arlington, 0.7);
          c.currentTime = arlAt + arlDur + 0.1;
          audio.kit.scheduleUntil(c.currentTime + 0.25);
          const arlNow = audioNow();
          const arlSpyB0 = summarizeSpyBar(spy.starts.slice(markArl), arlAt, arlDur);
          const arlSpyB1 = summarizeSpyBar(spy.starts.slice(markArl), arlAt + arlDur, arlDur);
          t.expect(Math.abs(arlNow.musicBarDur - arlDur) < 1e-4, `offset ${offset}: Arlington barDur matches destination 0.7 (${arlNow.musicBarDur} vs ${arlDur})`);
          t.equal([arlSpyB0.hats, arlSpyB0.snares, arlSpyB0.kicks], [refArl.b0.hats, refArl.b0.snares, refArl.b0.kicks], `offset ${offset}: Arlington Bar 0 WebAudio drum counts match destination reference`);
          t.equal([arlSpyB1.hats, arlSpyB1.snares, arlSpyB1.kicks], [refArl.b1.hats, refArl.b1.snares, refArl.b1.kicks], `offset ${offset}: Arlington Bar 1 WebAudio drum counts match destination reference`);
          t.equal(arlSpyB0.hatDts, refArl.b0.hatDts, `offset ${offset}: Arlington Bar 0 hi-hat timestamps match destination reference`);
          t.equal(arlSpyB0.snareDts, refArl.b0.snareDts, `offset ${offset}: Arlington Bar 0 snare timestamps match destination reference`);

          // Valley from Arlington (0.7 -> 1.0) at offset within Arlington bar
          c.currentTime = arlAt + (offset < 1 ? 0.35 : arlDur - 0.12);
          audio.kit.scheduleUntil(c.currentTime + 0.25);
          const markVal = spy.starts.length;
          musicIntensity(1);
          startMusic('wizard', null, { now: true, fade: 0.6 });
          const valAt = audioNow().musicAt, valDur = barDurOf(SCORES.wizard, 1);
          c.currentTime = valAt + valDur + 0.1;
          audio.kit.scheduleUntil(c.currentTime + 0.25);
          const valNow = audioNow();
          const valSpyB0 = summarizeSpyBar(spy.starts.slice(markVal), valAt, valDur);
          const valSpyB1 = summarizeSpyBar(spy.starts.slice(markVal), valAt + valDur, valDur);
          const firstValLead = valSpyB0.organLeadMidis.length ? valSpyB0.organLeadMidis : valSpyB1.organLeadMidis;
          t.expect(Math.abs(valNow.musicBarDur - valDur) < 1e-4, `offset ${offset}: Valley barDur matches destination 1.0 (${valNow.musicBarDur} vs ${valDur})`);
          t.expect(valSpyB0.hats === 8 && valSpyB0.snares >= 4 && firstValLead.length > 0 && firstValLead.every((n) => n.midi >= 70), `offset ${offset}: Valley Bar 0 has perc2 & lifted organ lead (>=70): ${JSON.stringify({ hats: valSpyB0.hats, snares: valSpyB0.snares, firstValLead })}`);
          stopMusic(); audio.ctx = null; audio.kit = null;
        }

        // Muted entry stays silent (0 new starts), unmute immediately selects destination scene with full Bar 0 state
        const mSpy = makeAudioSpy(10);
        globalThis.window = { AudioContext: mSpy.Ctx };
        audio.ctx = null; audio.kit = null; audio.muted = false; audio.hold = false; audio.paused = false;
        unlock();
        const mc = mSpy.Ctx.last;
        musicIntensity(0.2);
        startMusic('main', null, true);
        setVolumes({ muted: true });
        mc.currentTime = 10.6;
        const mutedMark = mSpy.starts.length;
        musicIntensity(0.7);
        startMusic('multiball', 'arlington', { now: true, fade: 0.6 });
        audio.kit.scheduleUntil(mc.currentTime + 0.5);
        t.equal(mSpy.starts.length, mutedMark, 'muted Arlington entry starts 0 WebAudio nodes');
        t.equal([audioNow().scene, audioNow().mode, audioNow().held], ['multiball', 'arlington', true], 'muted entry tracks destination scene while held');
        setVolumes({ muted: false });
        const unmNow = audioNow();
        const unmDur = barDurOf(MB_SCORES.arlington, 0.7);
        const unmB0 = summarizeSpyBar(mSpy.starts.slice(mutedMark), unmNow.musicAt, unmDur);
        t.equal([unmNow.musicTrack, unmNow.held, unmNow.musicFade], ['multiball:arlington', false, 0.6], 'unmute immediately selects Arlington with 0.6 s fade');
        t.equal([unmB0.hats, unmB0.snares], [8, 3], 'unmuted Arlington Bar 0 plays full perc2 driving kit');
      } finally {
        stopMusic();
        Object.assign(audio, saved);
        delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S5-01 [desktop, mobile] pinball-first-bar-state
  {
    name: 'W4-S5-01 live browser (pinball-first-bar-state): Arlington 3rd-lock & Valley entries at two old-bar offsets, muted entry + unmute, and cueRender entry state on desktop & mobile',
    url: 'index.html?tier=2d',
    initScript: AUDIO_SPY_INIT,
    async run(t) {
      await t.waitIdle(30000);
      if (t.viewport === 'mobile') await t.tap([20, 400]); else await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.state === 'running', null, { timeout: 10000 });
      await t.game('applySettings', { sound: true, music: true, ambience: true, volume: 0.8, tipsSeen: true });

      const ARL_DUR = barDurOf(music.MB_SCORES.arlington, 0.7);
      const VAL_DUR = barDurOf(music.SCORES.wizard, 1.0);

      // 1. Offline cueRender uses exact destination entry state across two offsets in the old bar vs seeded destination audioRender
      const cr = await t.page.evaluate(async () => {
        const g = window.__game;
        const refArl = await g.audioRender('multiball:arlington', 4.5, false, 0.7);
        const refVal = await g.audioRender('wizard', 4.5, false, 1.0);
        const arlEarly = await g.cueRender('multiball', { under: 'main', underIntensity: 0.2, starts: 'multiball:arlington', at: 0.4, seconds: 5.5, fade: 0.6, seed: 7 });
        const arlLate = await g.cueRender('multiball', { under: 'main', underIntensity: 0.2, starts: 'multiball:arlington', at: 1.85, seconds: 6.5, fade: 0.6, seed: 7 });
        const valEarly = await g.cueRender('wizard', { under: 'multiball:arlington', underIntensity: 0.7, starts: 'wizard', at: 0.4, seconds: 5.5, fade: 0.6, seed: 7 });
        const valLate = await g.cueRender('wizard', { under: 'multiball:arlington', underIntensity: 0.7, starts: 'wizard', at: 1.45, seconds: 6.5, fade: 0.6, seed: 7 });
        const valStartDefault = await g.cueRender('saucer', { under: 'main', underIntensity: 0.2, with: ['combo', 'wizard'], starts: 'wizard', at: 2.0, seconds: 5.0, fade: 0.6, vol: 0.8 });
        const valStartFull = await g.cueRender('saucer', { under: 'main', underIntensity: 0.2, with: ['combo', 'wizard'], starts: 'wizard', at: 2.0, seconds: 5.0, fade: 0.6, vol: 1.0 });
        return { refArl, refVal, arlEarly, arlLate, valEarly, valLate, valStartDefault, valStartFull };
      });
      t.expect(cr.valStartDefault.peak < 0.75 && cr.valStartFull.peak <= 0.90, `cueRender Valley start respects volume gates: default=${cr.valStartDefault.peak} (<0.75), full=${cr.valStartFull.peak} (<=0.90)`);
      for (const [label, r] of [['cueRender Arlington early', cr.arlEarly], ['cueRender Arlington late', cr.arlLate]]) {
        t.expect(!!(r.built && r.built.barLog && r.built.barLog.length >= 2), `${label}: built.barLog has >= 2 bars`);
        if (r.built && r.built.barLog && r.built.barLog.length >= 2) {
          const [b0, b1] = r.built.barLog;
          t.expect(b0.inten === 0.7 && b0.perc2 === true && b0.drums.length === 13 && Math.abs(b0.barDur - ARL_DUR) < 0.002, `${label} Bar 0 matches 0.7 destination state: ${JSON.stringify({ inten: b0.inten, perc2: b0.perc2, drums: b0.drums.length, barDur: b0.barDur })}`);
          t.expect(b1.inten === 0.7 && b1.perc2 === true && b1.drums.length === 13 && Math.abs(b1.barDur - ARL_DUR) < 0.002, `${label} Bar 1 matches 0.7 destination state`);
          t.equal(b0.drums.map(([k, dt, l]) => [k, +(dt - b0.t0).toFixed(3), l]), cr.refArl.built.barLog[0].drums.map(([k, dt, l]) => [k, +(dt - cr.refArl.built.barLog[0].t0).toFixed(3), l]), `${label} Bar 0 drum grid matches seeded reference`);
        }
      }
      for (const [label, r] of [['cueRender Valley early', cr.valEarly], ['cueRender Valley late', cr.valLate]]) {
        t.expect(!!(r.built && r.built.barLog && r.built.barLog.length >= 2), `${label}: built.barLog has >= 2 bars`);
        if (r.built && r.built.barLog && r.built.barLog.length >= 2) {
          const [b0, b1] = r.built.barLog;
          const firstLead = b0.lead.length ? b0.lead : b1.lead;
          const refLead = cr.refVal.built.barLog[0].lead.length ? cr.refVal.built.barLog[0].lead : cr.refVal.built.barLog[1].lead;
          t.expect(b0.inten === 1 && b0.perc2 === true && Math.abs(b0.barDur - VAL_DUR) < 0.002 && Math.abs(b1.barDur - VAL_DUR) < 0.002, `${label} Bar 0 & 1 match 1.0 destination state: b0=${b0.barDur}, b1=${b1.barDur}`);
          t.expect(firstLead.length > 0 && firstLead.every(([, m]) => m >= 70), `${label} first played lead phrase is lifted (>= MIDI 70): ${JSON.stringify(firstLead)}`);
          t.expect(refLead.every(([, m]) => m >= 70), 'seeded Valley reference lead is lifted (>= MIDI 70)');
        }
      }

      // Helper: wait until live AudioContext reaches desired offset fraction inside current bar
      const waitBarOffset = async (fracLo, fracHi) => {
        await t.page.waitForFunction(([lo, hi]) => {
          const a = window.__game.getState().audio;
          if (!a.musicNext || !a.musicBarDur || a.clock == null) return false;
          const rem = a.musicNext - a.clock;
          const frac = 1 - (rem / a.musicBarDur);
          return frac >= lo && frac <= hi;
        }, [fracLo, fracHi], { timeout: 10000, polling: 20 });
      };

      const inspectLiveBar = (markIdx, t0, dur) => t.page.evaluate(([mark, start, barDur]) => {
        const evs = window.__w3b07Spy.events.slice(mark).filter((e) => e.startAt != null && e.startAt >= start - 0.005 && e.startAt < start + barDur - 0.005);
        const hats = evs.filter((e) => e.kind === 'bufsrc' && e.stopAt != null && Math.abs((e.stopAt - e.startAt) - 0.06) < 0.006).length;
        const snares = evs.filter((e) => e.kind === 'bufsrc' && e.stopAt != null && Math.abs((e.stopAt - e.startAt) - 0.15) < 0.006).length;
        const byT = new Map();
        for (const e of evs) {
          if (e.kind !== 'osc' || e.type !== 'sine' || !(e.freq > 40)) continue;
          const k = e.startAt.toFixed(3);
          if (!byT.has(k)) byT.set(k, []);
          byT.get(k).push(e.freq);
        }
        const organLeadMidis = [];
        for (const fs of byT.values()) {
          for (const f of fs) {
            if (fs.some((x) => Math.abs(x - f * 2) < 2) && fs.some((x) => Math.abs(x - f * 3) < 3)) {
              const m = Math.round(69 + 12 * Math.log2(f / 440));
              if (m > 61) organLeadMidis.push(m);
            }
          }
        }
        return { hats, snares, organLeadMidis };
      }, [markIdx, t0, dur]);

      // 2. Live Arlington entry via 3rd lock from quiet play (intensity 0.2) at TWO offsets in old main bar
      for (const [tag, lo, hi] of [['early', 0.12, 0.42], ['late', 0.65, 0.94]]) {
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.page.waitForFunction(() => { const a = window.__game.getState().audio; return a.music === 'main' && a.bars >= 1 && a.intensity === 0.2; }, null, { timeout: 10000 });
        await waitBarOffset(lo, hi);
        const mark = await t.page.evaluate(() => {
          const g = window.__game, m = window.__w3b07Spy.events.length;
          g.setState({ features: { locks: 2, locksLit: 1, lockLit: true }, ball: { inLane: false, launched: true, saveUntil: 0 } });
          g.act('placeBall', 240, 770, 0, 0, 1);
          g.act('switch', 'lock', 'hole', 240);
          g.step(2);
          return { mark: m, clock0: g.getState().audio.clock };
        });
        await t.page.waitForFunction(() => { const a = window.__game.getState().audio; return a.musicTrack === 'multiball:arlington' && a.barLog && a.barLog.length >= 2; }, null, { timeout: 10000 });
        const st = (await t.state()).audio;
        t.expect(st.intensity === 0.7 && st.musicFade === 0.6 && st.musicAt - mark.clock0 <= 0.15, `${t.viewport} Arlington ${tag}: opens promptly with 0.6 s fade at intensity 0.7 (wait=${(st.musicAt - mark.clock0).toFixed(3)}, fade=${st.musicFade}, int=${st.intensity})`);
        t.expect(Math.abs(st.musicBarDur - ARL_DUR) < 0.002, `${t.viewport} Arlington ${tag}: barDur matches 0.7 (${st.musicBarDur} vs ${ARL_DUR.toFixed(4)})`);
        t.expect(st.barLog && st.barLog.length >= 2 && st.barLog[0].perc2 === true && st.barLog[0].inten === 0.7 && Math.abs(st.barLog[0].barDur - ARL_DUR) < 0.002, `${t.viewport} Arlington ${tag}: barLog[0] has perc2 & 0.7 (${JSON.stringify(st.barLog && st.barLog[0])})`);
        const spyB0 = await inspectLiveBar(mark.mark, st.musicAt, ARL_DUR);
        const spyB1 = await inspectLiveBar(mark.mark, st.musicAt + ARL_DUR, ARL_DUR);
        t.expect(spyB0.hats >= 8 && spyB0.snares >= 3, `${t.viewport} Arlington ${tag}: real WebAudio Bar 0 has driving perc2 kit (hats=${spyB0.hats}, snares=${spyB0.snares})`);
        t.expect(spyB1.hats >= 8 && spyB1.snares >= 3, `${t.viewport} Arlington ${tag}: real WebAudio Bar 1 keeps driving perc2 kit (hats=${spyB1.hats}, snares=${spyB1.snares})`);

        // 3. Live Valley entry from Arlington (intensity 0.7 < 0.8) at TWO offsets in Arlington bar
        await waitBarOffset(lo, hi);
        const vMark = await t.page.evaluate(() => {
          const g = window.__game, m = window.__w3b07Spy.events.length;
          const preInt = g.getState().audio.intensity;
          g.act('multiball', 'valley');
          g.step(2);
          return { mark: m, preInt, clock0: g.getState().audio.clock };
        });
        t.expect(vMark.preInt < 0.8, `${t.viewport} Valley ${tag}: entered from intensity ${vMark.preInt} (< 0.8)`);
        await t.page.waitForFunction(() => { const a = window.__game.getState().audio; return a.music === 'wizard' && a.barLog && a.barLog.length >= 2; }, null, { timeout: 10000 });
        const vst = (await t.state()).audio;
        t.expect(vst.intensity === 1 && vst.musicFade === 0.6 && vst.ambience === 'valley' && vst.musicAt - vMark.clock0 <= 0.15, `${t.viewport} Valley ${tag}: opens promptly with 0.6 s fade at intensity 1 (wait=${(vst.musicAt - vMark.clock0).toFixed(3)}, fade=${vst.musicFade})`);
        t.expect(Math.abs(vst.musicBarDur - VAL_DUR) < 0.002, `${t.viewport} Valley ${tag}: barDur matches 132 BPM @ int=1 (${vst.musicBarDur} vs ${VAL_DUR.toFixed(4)})`);
        const vFirstLog = vst.barLog && vst.barLog.length >= 2 ? (vst.barLog[0].lead.length ? vst.barLog[0] : vst.barLog[1]) : null;
        t.expect(!!(vFirstLog && vst.barLog[0].inten === 1 && vst.barLog[0].perc2 === true && vst.barLog[0].lift === true && Math.abs(vst.barLog[0].barDur - VAL_DUR) < 0.002), `${t.viewport} Valley ${tag}: barLog[0] scheduled at intensity 1 with perc2 & lift`);
        if (vFirstLog) {
          t.expect(vFirstLog.lead.length > 0 && vFirstLog.lead.every(([, m]) => m >= 70), `${t.viewport} Valley ${tag}: first played lead phrase lifted >= MIDI 70: ${JSON.stringify(vFirstLog.lead)}`);
        }
        const vSpyB0 = await inspectLiveBar(vMark.mark, vst.musicAt, VAL_DUR);
        const vSpyB1 = await inspectLiveBar(vMark.mark, vst.musicAt + VAL_DUR, VAL_DUR);
        const vSpyFirst = vSpyB0.organLeadMidis.length ? vSpyB0.organLeadMidis : vSpyB1.organLeadMidis;
        t.expect(vSpyFirst.length > 0 && vSpyFirst.every((m) => m >= 70), `${t.viewport} Valley ${tag}: real WebAudio first played organ phrase lifted >= MIDI 70: ${JSON.stringify(vSpyFirst)}`);
      }

      // 4. Muted entry stays silent and unmute selects the current scene with full Bar 0 state
      await t.game('newGame', { balls: 3, seed: 6 });
      await t.game('pause');
      await t.page.waitForFunction(() => window.__game.getState().audio.music === 'main' && window.__game.getState().audio.bars >= 1, null, { timeout: 10000 });
      await t.page.click('#b-mute');
      await t.page.waitForFunction(() => window.__game.getState().audio.muted && window.__game.getState().audio.held, null, { timeout: 5000 });
      const muteMark = await t.page.evaluate(() => {
        const g = window.__game, m = window.__w3b07Spy.events.length;
        g.act('multiball', 'arlington');
        g.step(2);
        return m;
      });
      await t.waitFrames(12);
      const duringMute = await t.page.evaluate((m) => ({
        newStarts: window.__w3b07Spy.events.length - m,
        audio: window.__game.getState().audio,
      }), muteMark);
      t.equal(duringMute.newStarts, 0, `${t.viewport} muted Arlington entry creates 0 WebAudio source starts`);
      t.equal([duringMute.audio.scene, duringMute.audio.mode, duringMute.audio.intensity, duringMute.audio.held], ['multiball', 'arlington', 0.7, true], `${t.viewport} muted Arlington tracks destination scene & intensity while held`);

      // Unmute -> selects Arlington immediately with perc2 from Bar 0
      const unmuteMark = await t.page.evaluate(() => window.__w3b07Spy.events.length);
      await t.page.click('#b-mute');
      await t.page.waitForFunction(() => { const a = window.__game.getState().audio; return !a.muted && !a.held && a.musicTrack === 'multiball:arlington' && a.bars >= 1; }, null, { timeout: 10000 });
      const afterUnmute = (await t.state()).audio;
      const unmSpy = await inspectLiveBar(unmuteMark, afterUnmute.musicAt, ARL_DUR);
      t.expect(afterUnmute.intensity === 0.7 && afterUnmute.barLog && afterUnmute.barLog[0] && afterUnmute.barLog[0].perc2 === true && unmSpy.hats >= 8 && unmSpy.snares >= 3, `${t.viewport} unmute selects Arlington at 0.7 with full Bar 0 perc2 kit (hats=${unmSpy.hats}, snares=${unmSpy.snares})`);
      t.log(`cueRender peaks: valStartDefault=${cr.valStartDefault.peak}, valStartFull=${cr.valStartFull.peak}; arlB0=${JSON.stringify({ inten: cr.arlEarly.built.barLog[0].inten, barDur: cr.arlEarly.built.barLog[0].barDur, perc2: cr.arlEarly.built.barLog[0].perc2, drums: cr.arlEarly.built.barLog[0].drums.length })}; valB0=${JSON.stringify({ inten: cr.valEarly.built.barLog[0].inten, barDur: cr.valEarly.built.barLog[0].barDur, lift: cr.valEarly.built.barLog[0].lift, lead: cr.valEarly.built.barLog[0].lead })}; unmute=${JSON.stringify({ track: afterUnmute.musicTrack, inten: afterUnmute.intensity, hats: unmSpy.hats, snares: unmSpy.snares })}`);
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S5-01 [desktop, mobile] pinball-results-cadence
  {
    name: 'W4-S5-01 live browser (pinball-results-cadence): bonus stays on ducked main, results stay calm across 40+ frames & 2 bars on skipped/finished ordinary & Daily runs, and hosted comparison returns focus & calm audio',
    url: 'index.html?tier=2d',
    async run(t) {
      await t.waitIdle(30000);
      const RES_DUR = barDurOf(music.SCORES.results, 0);
      const TITLE_DUR = barDurOf(music.SCORES.title, 0);

      // 1. Offline standalone: Title stays calm across 45 rendered frames; Ordinary 5-ball Expert qualifier with nonzero modes & SKIPPED bonus stays calm across 45+ frames & 2 results bars
      if (t.viewport === 'mobile') await t.tap([20, 400]); else await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.state === 'running', null, { timeout: 10000 });
      await t.game('applySettings', { sound: true, music: true, ambience: true, volume: 0.8, tipsSeen: true, balls: 5, difficulty: 'expert' });

      await t.game('scene', 'title');
      const tf0 = (await t.state()).frame;
      await t.page.waitForFunction((f) => window.__game.getState().frame >= f + 45, tf0, { timeout: 10000 });
      const titleSt = (await t.state()).audio;
      t.expect(titleSt.music === 'title' && titleSt.intensity === 0 && Math.abs(titleSt.musicBarDur - TITLE_DUR) < 0.002, `${t.viewport} title stays calm across 45 frames: int=${titleSt.intensity}, dur=${titleSt.musicBarDur}`);

      // Ordinary 5-ball Expert qualifier with 3 modes played; skip Ball 5 bonus with real flipper press
      await t.page.evaluate(() => {
        localStorage.removeItem('hsg-pinball:scores5');
        localStorage.removeItem('hsg-pinball:pending');
        const g = window.__game;
        g.newGame({ balls: 5, difficulty: 'expert', seed: 11 });
        g.pause();
        g.overDelay = 0;
        g.step(20);
        g.setState({
          player: { ball: 5, ballsPerGame: 5, score: 3200000, bonusX: 2 },
          features: { modesPlayed: [1, 1, 1, 0, 0, 0], modesWon: [1, 1, 0, 0, 0, 0], springTemp: 130 },
          ball: { saveUntil: 0, inLane: false, launched: true },
        });
        g.act('placeBall', 242, 60, 0, -1500);
        for (let i = 0; i < 40 && g.getState().scene !== 'bonus'; i++) g.step(10);
      });
      const ordBonus = await t.state();
      t.equal(ordBonus.scene, 'bonus', `${t.viewport} ordinary run entered bonus`);
      t.equal(ordBonus.audio.music, 'main', `${t.viewport} CD-WF4-08: bonus stays on SCORES.main (not results)`);
      t.expect(ordBonus.audio.duck && ordBonus.audio.duck.db >= 6, `${t.viewport} bonus ducks main by 6 dB: ${JSON.stringify(ordBonus.audio.duck)}`);

      // Advance past BONUS_SKIP_AFTER (0.8 s) and skip bonus via flipper
      await t.page.evaluate(() => {
        const g = window.__game;
        g.step(105);   // 0.875 s into bonus
        g.act('flip', 'L', true);
        g.step(2);
        g.act('flip', 'L', false);
        g.resume();
      });
      await t.page.waitForSelector('#b-ok', { timeout: 10000 });
      await t.page.click('#b-ok');
      await t.page.waitForSelector('#hs-h', { timeout: 10000 });
      const ordF0 = (await t.state()).frame;
      await t.page.waitForFunction((f) => {
        const s = window.__game.getState();
        return s.frame >= f + 45 && s.audio.music === 'results' && s.audio.bars >= 2;
      }, ordF0, { timeout: 15000 });
      const ordRes = (await t.state()).audio;
      t.equal([ordRes.scene, ordRes.music, ordRes.ambience, ordRes.intensity], ['results', 'results', 'street', 0], `${t.viewport} ordinary skipped-bonus results stay calm (intensity=0) past 45 frames`);
      t.expect(Math.abs(ordRes.musicBarDur - RES_DUR) < 0.002 && Array.isArray(ordRes.barLog) && ordRes.barLog.length >= 2 && ordRes.barLog.every((b) => b.inten === 0 && Math.abs(b.barDur - RES_DUR) < 0.002), `${t.viewport} ordinary results keep 72 BPM (${RES_DUR.toFixed(4)} s) across 2+ bars: dur=${ordRes.musicBarDur}, log=${JSON.stringify((ordRes.barLog || []).map((b) => [b.bar, b.inten, b.barDur]))}`);
      t.equal(ordRes.played.filter((x) => x === 'gameOver').length, 1, `${t.viewport} ordinary finish plays gameOver once`);

      // 2. Mock hosted player (same-origin iframe with hsg-scores-v1): Daily run with 4 modes played + active Boil, LET BONUS FINISH naturally, observe >=45 frames & 2 bars, Share Score + retry + close
      const isHttp = await t.page.evaluate(() => /^https?:$/.test(location.protocol));
      if (!isHttp) return;
      await t.page.evaluate(() => {
        window.__inbox = [];
        document.querySelector('#screens').inert = true;
        const fr = document.createElement('iframe');
        fr.id = 'mock-player';
        fr.style.cssText = 'position:fixed;inset:0;border:0;width:100%;height:100%;z-index:9999';
        window.addEventListener('message', (e) => {
          if (e.source === fr.contentWindow && e.origin === location.origin) window.__inbox.push(e.data);
        });
        fr.src = location.href;
        document.body.appendChild(fr);
      });
      const fr = await (await t.page.waitForSelector('#mock-player')).contentFrame();
      await fr.waitForFunction(() => window.__game && window.__game.isIdle(), null, { timeout: 30000 });
      await t.page.waitForFunction(() => window.__inbox.some((m) => m.type === 'hello'), null, { timeout: 10000 });
      const sendHost = (type) => t.page.evaluate((tp) => {
        document.getElementById('mock-player').contentWindow.postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type: tp }, location.origin);
      }, type);
      await sendHost('ready');

      // Unlock audio inside iframe via real gesture
      await fr.locator('#b-play').focus();
      const box = await t.page.locator('#mock-player').boundingBox();
      if (t.viewport === 'mobile') await t.tap([box.x + 20, box.y + 300]); else await t.page.mouse.click(box.x + 20, box.y + 300);
      await fr.waitForFunction(() => window.__game.getState().audio.state === 'running', null, { timeout: 10000 });

      // Start Daily (2026-12-12) with 4 modes played & active Boil, non-qualifier score, drain Ball 3 and let bonus finish naturally
      await fr.evaluate(() => {
        const g = window.__game;
        g.applySettings({ sound: true, music: true, ambience: true, volume: 0.8, tipsSeen: true });
        g.setToday('2026-12-12');
        g.startDaily();
        g.pause();
        g.overDelay = 0;
        g.step(20);
        const tNow = g.getState().t;
        g.setState({
          player: { ball: 3, ballsPerGame: 3, score: 12340, bonusX: 2 },
          features: { modesPlayed: [1, 1, 1, 1, 0, 0], modesWon: [1, 1, 1, 0, 0, 0], springTemp: 143, boilUntil: tNow + 30 },
          ball: { saveUntil: 0, inLane: false, launched: true },
        });
        g.act('placeBall', 242, 60, 0, -1500);
        for (let i = 0; i < 40 && g.getState().scene !== 'bonus'; i++) g.step(10);
      });
      const dailyBonus = await fr.evaluate(() => window.__game.getState());
      t.equal([dailyBonus.scene, dailyBonus.audio.music], ['bonus', 'main'], `${t.viewport} Daily bonus stays on ducked main`);
      t.expect(dailyBonus.audio.duck && dailyBonus.audio.duck.db >= 6, `${t.viewport} Daily bonus ducks main by 6 dB`);

      // Let bonus finish naturally (no skip!)
      await fr.evaluate(() => {
        const g = window.__game;
        for (let i = 0; i < 60 && g.getState().scene !== 'over'; i++) g.step(15);
        g.resume();
      });
      await fr.waitForSelector('#o-h', { timeout: 10000 });
      await fr.waitForSelector('#b-share-score', { timeout: 10000 });

      // Observe >=45 rendered frames and >=2 scheduled bars on the Results card
      const df0 = await fr.evaluate(() => window.__game.getState().frame);
      await fr.waitForFunction((f) => {
        const s = window.__game.getState();
        return s.frame >= f + 45 && s.audio.music === 'results' && s.audio.bars >= 2;
      }, df0, { timeout: 15000 });
      const beforeShare = await fr.evaluate(() => {
        const s = window.__game.getState();
        return {
          scene: s.scene, screen: s.screen, daily: s.daily, score: s.player.score,
          audio: s.audio,
          overCount: s.audio.played.filter((x) => x === 'gameOver').length,
          celebCount: s.audio.played.filter((x) => x === 'celebrateTag').length,
        };
      });
      t.equal([beforeShare.scene, beforeShare.audio.music, beforeShare.audio.ambience, beforeShare.audio.intensity], ['over', 'results', 'street', 0], `${t.viewport} Daily natural-bonus results stay calm (intensity=0) past 45 frames even after Boil + 4 modes`);
      t.expect(Math.abs(beforeShare.audio.musicBarDur - RES_DUR) < 0.002 && beforeShare.audio.barLog.every((b) => b.inten === 0 && Math.abs(b.barDur - RES_DUR) < 0.002), `${t.viewport} Daily results bars stay at 72 BPM (${RES_DUR.toFixed(4)} s)`);

      // First hosted Share Score + close, then mutate settings & retry Share Score + close
      await fr.locator('#b-share-score').click();
      await t.page.waitForFunction(() => window.__inbox.filter((m) => m.type === 'share').length === 1, null, { timeout: 5000 });
      const share1 = await t.page.evaluate(() => window.__inbox.filter((m) => m.type === 'share')[0]);
      const duringPortal = await fr.evaluate(() => ({ inert: document.querySelector('#screens').inert, held: window.__game.getState().audio.held }));
      t.equal(duringPortal, { inert: true, held: true }, `${t.viewport} results card is inert and audio held while hosted comparison is open`);
      t.equal(share1.board, 'daily', `${t.viewport} Share Score sends Daily board`);
      t.equal(share1.dimensions, { date: '2026-12-12' }, `${t.viewport} Share Score preserves dealt Daily date`);

      await sendHost('closed');
      await fr.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-share-score', null, { timeout: 5000 });
      const afterClose1 = await fr.evaluate(() => {
        const s = window.__game.getState();
        return {
          scene: s.scene, screen: s.screen, active: document.activeElement?.id,
          held: s.audio.held, paused: s.audio.paused, music: s.audio.music, intensity: s.audio.intensity,
          overCount: s.audio.played.filter((x) => x === 'gameOver').length,
          celebCount: s.audio.played.filter((x) => x === 'celebrateTag').length,
        };
      });
      t.equal([afterClose1.scene, afterClose1.screen, afterClose1.active, afterClose1.held, afterClose1.paused, afterClose1.music, afterClose1.intensity],
        ['over', 'over', 'b-share-score', false, false, 'results', 0],
        `${t.viewport} hosted close restores focus & calm results ballad without restarting a game: ${JSON.stringify(afterClose1)}`);
      t.equal([afterClose1.overCount, afterClose1.celebCount], [beforeShare.overCount, beforeShare.celebCount], `${t.viewport} hosted close does not repeat finish fanfare`);

      // Mutate settings to 5-ball Expert, retry Share Score, close again -> identical runId & Daily division, calm intensity across 25+ more frames
      await fr.evaluate(() => window.__game.applySettings({ balls: 5, difficulty: 'expert' }));
      await fr.locator('#b-share-score').click();
      await t.page.waitForFunction(() => window.__inbox.filter((m) => m.type === 'share').length === 2, null, { timeout: 5000 });
      const share2 = await t.page.evaluate(() => window.__inbox.filter((m) => m.type === 'share')[1]);
      t.equal(share2, share1, `${t.viewport} retry Share Score keeps exact runId & final Daily division despite settings change`);
      await sendHost('closed');
      await fr.waitForFunction(() => !document.querySelector('#screens').inert && document.activeElement?.id === 'b-share-score', null, { timeout: 5000 });
      const fPost = await fr.evaluate(() => window.__game.getState().frame);
      await fr.waitForFunction((f) => window.__game.getState().frame >= f + 25, fPost, { timeout: 10000 });
      const finalRes = await fr.evaluate(() => {
        const s = window.__game.getState();
        return {
          scene: s.scene, active: document.activeElement?.id,
          music: s.audio.music, intensity: s.audio.intensity, barDur: s.audio.musicBarDur, held: s.audio.held,
          overCount: s.audio.played.filter((x) => x === 'gameOver').length,
          celebCount: s.audio.played.filter((x) => x === 'celebrateTag').length,
        };
      });
      t.equal([finalRes.scene, finalRes.active, finalRes.music, finalRes.intensity, finalRes.held], ['over', 'b-share-score', 'results', 0, false], `${t.viewport} retry close stays calm on results with focus intact`);
      t.expect(Math.abs(finalRes.barDur - RES_DUR) < 0.002, `${t.viewport} results barDur stays at 72 BPM (${finalRes.barDur})`);
      t.equal([finalRes.overCount, finalRes.celebCount], [beforeShare.overCount, beforeShare.celebCount], `${t.viewport} retry never repeats finish fanfare`);
      t.log(`ordRes=${JSON.stringify({ inten: ordRes.intensity, dur: +ordRes.musicBarDur.toFixed(4), bars: ordRes.barLog.map((b) => [b.bar, b.inten, b.barDur]) })}; dailyRes=${JSON.stringify({ inten: beforeShare.audio.intensity, dur: +beforeShare.audio.musicBarDur.toFixed(4), afterCloseHeld: afterClose1.held, finalHeld: finalRes.held, active: finalRes.active, board: share2.board, date: share2.dimensions.date })}`);
    },
  },
];
