// Pipeline wave 3, batch W3-B22: W4-S5-02 sonic world & adaptive music transitions
// (Arlington vs Grand Soak timbre contrast, 143 F Boil intensity floor >= 0.75, tight 0.5-0.7 s now:true multiball/wizard crossfades,
// <= 0.8 s half-bar mode entry, Raid noir club murmur + Phase 2 coins accentuation, and regression checks for 6 MODE_SCORES + soak/tub/coaster beds).
import { MODES } from '../src/js/sim/rules.js';
import * as music from '../src/js/ui/music.js';
import { audio, unlock, startMusic, stopMusic, audioNow } from '../src/js/ui/audio.js';

function makeAudioSpy() {
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  class Ctx {
    constructor() {
      this.currentTime = 1.0;
      this.sampleRate = 22050;
      this.state = 'running';
      this.destination = { kind: 'destination' };
      Ctx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) { const chs = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, getChannelData: (i) => chs[i] }; }
    createGain() { return stub(); }
    createOscillator() { return stub(); }
    createBiquadFilter() { return stub(); }
    createBufferSource() { return stub(); }
    createDynamicsCompressor() { return stub(); }
    createWaveShaper() { return stub(); }
    createConvolver() { return stub(); }
    createDelay() { return stub(); }
    createStereoPanner() { return stub(); }
  }
  return Ctx;
}

const brightness = (wav) => {
  const b = Buffer.from(wav, 'base64'), rate = b.readUInt32LE(24), n = (b.length - 44) / 4;
  const L = (i) => b.readInt16LE(44 + i * 4) / 32768;
  let z = 0;
  for (let i = 1; i < n; i++) if ((L(i) < 0) !== (L(i - 1) < 0)) z++;
  return z / (n / rate);
};

export const tests = [
  // ------------------------------------------------------------------------------------------------------ (1) Data & CD-WF4-04/05/06
  {
    name: 'W4-S5-02 MB_SCORES contrast Arlington vs Grand Soak timbres, MODE_SCORES + soak/tub/coaster beds are complete, and Raid keeps coins Foley with noir murmur + Phase 2 accent',
    node: true,
    async run(t) {
      const { SCORES, MODE_SCORES, MB_SCORES, scoreFor, SCENES, AMBIENCE_FOR, MUSIC_LEVEL, AMBIENCE_LEVEL } = music;
      // Owner-locked architecture & closed doors (CD-WF4-04/05/06)
      t.equal(Object.keys(SCORES), ['title', 'main', 'mode', 'multiball', 'wizard', 'results'], 'SCORES keeps 6 canonical pieces (CD-WF4-04)');
      t.equal(MUSIC_LEVEL, 0.4, 'MUSIC_LEVEL remains 0.4 (CD-WF4-04)');
      t.equal(AMBIENCE_LEVEL, 1, 'AMBIENCE_LEVEL remains 1 (CD-WF4-04)');
      t.equal(SCORES.wizard.bpm, 132, 'SCORES.wizard stays heavy 132 BPM (CD-WF4-05)');

      // Arlington vs Grand Soak timbre contrast
      t.expect(!!MB_SCORES && !!MB_SCORES.arlington && !!MB_SCORES.soak, 'MB_SCORES defines arlington and soak');
      t.equal(scoreFor('multiball', 'arlington'), MB_SCORES.arlington, 'scoreFor("multiball", "arlington") resolves MB_SCORES.arlington');
      t.equal(scoreFor('multiball', 'soak'), MB_SCORES.soak, 'scoreFor("multiball", "soak") resolves MB_SCORES.soak');
      t.equal(scoreFor('multiball', null), SCORES.multiball, 'scoreFor("multiball", null) falls back to canonical SCORES.multiball');
      t.expect(MB_SCORES.arlington.lead.inst !== MB_SCORES.soak.lead.inst, `Arlington (${MB_SCORES.arlington.lead.inst}) vs Grand Soak (${MB_SCORES.soak.lead.inst}) have contrasting lead voices`);
      t.expect(MB_SCORES.arlington.comp.inst !== MB_SCORES.soak.comp.inst, `Arlington (${MB_SCORES.arlington.comp.inst}) vs Grand Soak (${MB_SCORES.soak.comp.inst}) have contrasting comp voices`);
      t.expect(MB_SCORES.arlington.lp > MB_SCORES.soak.lp && MB_SCORES.soak.delay > MB_SCORES.arlington.delay, 'Arlington is brighter/drier while Grand Soak is warmer with lusher spa delay');

      // All 6 modes + soak/tub/coaster ambience beds
      for (const m of MODES) {
        t.expect(!!MODE_SCORES[m.id], 'MODE_SCORES covers ' + m.id);
        t.equal(AMBIENCE_FOR['mode:' + m.id], m.id, 'AMBIENCE_FOR routes mode:' + m.id);
        t.expect(!!SCENES[m.id] && SCENES[m.id].beds.length >= 2 && SCENES[m.id].spots.length >= 2, 'SCENES.' + m.id + ' has beds and spots');
      }

      // Raid! 1967 protects base coins Foley spot (CD-WF4-06) + adds subtle noir murmur bed & Phase-2 coins accent spot
      const baseCoins = SCENES.raid.spots.find((s) => typeof s.make === 'function' && s.make.name === 'coins' && !s.param);
      const phase2Coins = SCENES.raid.spots.find((s) => typeof s.make === 'function' && s.make.name === 'coins' && s.param === 'raid2');
      const murmurBed = SCENES.raid.beds.find((b) => b.type === 'bandpass' && b.freq >= 400 && b.freq <= 700);
      t.expect(!!baseCoins, 'CD-WF4-06: SCENES.raid preserves unconditional base coins Foley spot');
      t.expect(!!phase2Coins, 'SCENES.raid accentuates coins in Phase 2 via raid2 ambience param');
      t.expect(!!murmurBed, 'SCENES.raid layers subtle noir club murmur bed');
    },
  },

  // ------------------------------------------------------------------------------------------------------ (2) Quantization & fade mechanics
  {
    name: 'W4-S5-02 audiokit/startMusic: multiball/wizard use now:true 0.5-0.7 s fade, mode entry snaps to half-bar with <= 0.8 s fade, and normal switches wait for full bar',
    node: true,
    async run(t) {
      const Ctx = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const c = Ctx.last;
        c.currentTime = 10.0;
        startMusic('main', null, true);
        // Bar 0 of main (120 BPM, barDur = 2.0 s) scheduled at t = 10.03 -> next bar at 12.03
        const m0 = audioNow();
        t.equal(m0.music, 'main', 'main started');
        t.expect(Math.abs(m0.musicBarDur - 2.0) < 0.01, 'main barDur is ~2.0 s: ' + m0.musicBarDur);

        // 1. Half-bar mode entry early in the bar (t = 10.2 -> 1.83 s before cur.t = 12.03) snaps to beat 3 (11.03, wait = 0.83 s <= halfBar + 0.03)
        c.currentTime = 10.2;
        startMusic('mode', 'soak', { fade: 0.7, quantize: 'half' });
        const mMode = audioNow();
        t.equal(mMode.musicTrack, 'mode:soak', 'mode:soak active');
        t.expect(mMode.musicFade <= 0.8 && mMode.musicFade >= 0.5, 'mode fade <= 0.8 s: ' + mMode.musicFade);
        t.expect(Math.abs(mMode.musicAt - (m0.musicNext - m0.musicBarDur / 2)) < 1e-4, `mode entry snapped to half-bar (${mMode.musicAt.toFixed(3)} vs ${(m0.musicNext - m0.musicBarDur / 2).toFixed(3)})`);
        t.expect(mMode.musicAt - c.currentTime < 1.05, 'mode wait is under half a bar: ' + (mMode.musicAt - c.currentTime).toFixed(3));

        // 2. Climax multiball start with now:true, fade:0.6 starts immediately at now + 0.03 regardless of bar position
        c.currentTime = 11.1;
        startMusic('multiball', 'arlington', { now: true, fade: 0.6 });
        const mArl = audioNow();
        t.equal([mArl.music, mArl.musicTrack, mArl.ambience], ['multiball', 'multiball:arlington', 'springs'], 'Arlington multiball track and springs ambience active');
        t.expect(Math.abs(mArl.musicAt - (c.currentTime + 0.03)) < 1e-6, `Arlington starts immediately at now+0.03 (${mArl.musicAt} vs ${c.currentTime + 0.03})`);
        t.expect(mArl.musicFade >= 0.5 && mArl.musicFade <= 0.7, 'Arlington fade in [0.5, 0.7]: ' + mArl.musicFade);

        // 3. Grand Soak multiball switches to distinct multiball:soak track while keeping springs ambience
        c.currentTime = 11.5;
        startMusic('multiball', 'soak', { now: true, fade: 0.6 });
        const mSoak = audioNow();
        t.equal([mSoak.music, mSoak.musicTrack, mSoak.ambience], ['multiball', 'multiball:soak', 'springs'], 'Grand Soak multiball uses distinct multiball:soak track');
        t.expect(Math.abs(mSoak.musicAt - (c.currentTime + 0.03)) < 1e-6, 'Grand Soak starts immediately at now+0.03');

        // 4. Returning to main without quantize:'half' still waits for cur.t (full bar)
        c.currentTime = 11.7;
        const soakNext = audioNow().musicNext;
        startMusic('main', null);
        const mBack = audioNow();
        t.equal(mBack.music, 'main', 'returned to main');
        t.expect(Math.abs(mBack.musicAt - soakNext) < 1e-6, 'normal return to main still waits for full bar end');
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },

  // ------------------------------------------------------------------------------------------------------ (3) Live browser & offline renders
  {
    name: 'W4-S5-02 live browser: Arlington/Grand Soak renders & timbre contrast, Raid mix limits, 143 F Boil intensity >= 0.75, and tight climax/mode transitions',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      for (let i = 0; i < 40; i++) { if ((await t.state()).audio.ctx) break; await t.page.waitForTimeout(50); }
      const render = (name, secs, wav = false, inten = 0) => t.page.evaluate(([n, s, w, i]) => window.__game.audioRender(n, s, w, i), [name, secs, wav, inten]);

      // 1. Offline mix-limit & timbre verification for Arlington vs Grand Soak multiballs
      const arl = await render('multiball:arlington', 60, false, 0);
      const arlHard = await render('multiball:arlington', 30, false, 1);
      const soakMb = await render('multiball:soak', 60, false, 0);
      const soakMbHard = await render('multiball:soak', 30, false, 1);
      const arlWav = await render('multiball:arlington', 12, true, 0.7);
      const soakWav = await render('multiball:soak', 12, true, 0.7);
      const arlZcr = brightness(arlWav.wav), soakZcr = brightness(soakWav.wav);
      t.log(`multiball:arlington peak ${arl.peak} rms ${arl.rmsDb} dB hard ${arlHard.peak} zcr ${Math.round(arlZcr)}; multiball:soak peak ${soakMb.peak} rms ${soakMb.rmsDb} dB hard ${soakMbHard.peak} zcr ${Math.round(soakZcr)}`);
      for (const [label, r, h] of [['multiball:arlington', arl, arlHard], ['multiball:soak', soakMb, soakMbHard]]) {
        t.expect(r.peak >= 0.06 && r.peak <= 0.16, `${label} peak ${r.peak} in [0.06, 0.16]`);
        t.expect(r.rmsDb >= -40 && r.rmsDb <= -28, `${label} rms ${r.rmsDb} dB in [-40, -28]`);
        t.expect(r.longestSilence <= 2, `${label} silence ${r.longestSilence} <= 2 s`);
        t.expect(r.built.formSeconds >= 45, `${label} form ${r.built.formSeconds} >= 45 s`);
        t.expect(r.built.distinctBars >= 6 && r.built.pitches >= 6, `${label} variety`);
        t.expect(h.peak <= 0.2, `${label} full intensity peak ${h.peak} <= 0.20`);
      }
      t.expect(Math.abs(arlZcr - soakZcr) > 150, `Arlington (${Math.round(arlZcr)} Hz) and Grand Soak (${Math.round(soakZcr)} Hz) exhibit distinct rendered timbre`);

      // 2. Raid ambience with noir murmur stays within mix limits, and full-volume multiball pile-ups stay <= 0.851
      const raidAmb = await render('raid', 30, false, 0.6);
      t.log(`raid ambience: peak ${raidAmb.peak} rms ${raidAmb.rmsDb} dB silence ${raidAmb.longestSilence} s`);
      t.expect(raidAmb.peak < 0.07, `raid ambience peak ${raidAmb.peak} < 0.07`);
      t.expect(raidAmb.rmsDb >= -52 && raidAmb.rmsDb <= -38, `raid ambience rms ${raidAmb.rmsDb} in [-52, -38]`);
      t.expect(raidAmb.longestSilence <= 2, `raid ambience silence ${raidAmb.longestSilence} <= 2 s`);

      for (const under of ['multiball:arlington', 'multiball:soak']) {
        const pile = await t.page.evaluate((u) => window.__game.cueRender('superJackpot', { seconds: 4.5, vol: 1, under: u, with: ['bumper', 'sling', 'kick', 'flipHit', 'wall'] }), under);
        t.log(`${under} full-volume pile-up: ${pile.peak}`);
        t.expect(pile.peak <= 0.851, `${under} full-volume pile-up holds <= 0.851 (${pile.peak})`);
      }

      // 3. Live 143 F Boil intensity floor >= 0.75 across open play, active mode, and Arlington multiball
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 4);
      let s = await t.state();
      const baseInt = s.audio.intensity;
      t.expect(baseInt < 0.5, 'open play starts below 0.5 intensity: ' + baseInt);

      await t.game('setState', { features: { springTemp: 143, boilUntil: s.t + 25 } });
      await t.game('step', 4);
      s = await t.state();
      t.expect(s.audio.intensity >= 0.75, `143 F Boil lifts open-play musicIntensity from ${baseInt} to >= 0.75 (${s.audio.intensity})`);

      await t.game('act', 'mode', 0); await t.game('step', 4);
      s = await t.state();
      t.expect(s.audio.intensity >= 0.75, `143 F Boil lifts mode musicIntensity to >= 0.75 (${s.audio.intensity})`);
      t.expect(s.audio.musicFade <= 0.8 && s.audio.musicFade >= 0.5, `live mode start uses <= 0.8 s fade (${s.audio.musicFade})`);

      // Arlington multiball + Grand Soak multiball + Valley wizard live switches use now:true + 0.5-0.7 s fade
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 2);
      s = await t.state();
      t.equal([s.audio.music, s.audio.musicTrack], ['multiball', 'multiball:arlington'], 'live Arlington multiball activates multiball:arlington');
      t.expect(s.audio.musicFade >= 0.5 && s.audio.musicFade <= 0.7, `live Arlington fade in [0.5, 0.7] (${s.audio.musicFade})`);
      t.expect(s.audio.musicAt - s.audio.clock <= 0.15, `live Arlington starts immediately (wait ${(s.audio.musicAt - s.audio.clock).toFixed(3)} s)`);
      t.expect(s.audio.intensity >= 0.75, `143 F Boil lifts Arlington intensity to >= 0.75 (${s.audio.intensity})`);

      // Expire Boil -> intensity drops back cleanly
      await t.game('setState', { features: { boilUntil: 0, springTemp: 110 } });
      await t.game('step', 4);
      s = await t.state();
      t.equal(s.audio.intensity, 0.7, 'after Boil expires, Arlington returns to 0.7 intensity');

      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'multiball', 'soak'); await t.game('step', 2);
      s = await t.state();
      t.equal([s.audio.music, s.audio.musicTrack], ['multiball', 'multiball:soak'], 'live Grand Soak multiball activates multiball:soak');
      t.expect(s.audio.musicFade >= 0.5 && s.audio.musicFade <= 0.7, `live Grand Soak fade in [0.5, 0.7] (${s.audio.musicFade})`);
      t.expect(s.audio.musicAt - s.audio.clock <= 0.15, `live Grand Soak starts immediately (wait ${(s.audio.musicAt - s.audio.clock).toFixed(3)} s)`);

      await t.game('act', 'multiball', 'valley'); await t.game('step', 2);
      s = await t.state();
      t.equal([s.audio.music, s.audio.ambience], ['wizard', 'valley'], 'live Valley activates wizard piece and valley ambience');
      t.expect(s.audio.musicFade >= 0.5 && s.audio.musicFade <= 0.7, `live Valley fade in [0.5, 0.7] (${s.audio.musicFade})`);
      t.expect(s.audio.musicAt - s.audio.clock <= 0.15, `live Valley starts immediately (wait ${(s.audio.musicAt - s.audio.clock).toFixed(3)} s)`);

      // Raid Phase 2 lifts ambienceParams.raid2 to 1 (hit 3 lit bathhouse targets legitimately after 2.2 s intro)
      const bhNames = ['Superior', 'Hale', 'Maurice', 'Fordyce', 'Quapaw', 'Ozark', 'Buckstaff', 'Lamar'];
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'mode', 2);
      await t.game('step', 280);
      s = await t.state();
      t.equal(s.audio.ambienceParams.raid2, 0, 'Raid Phase 1 keeps raid2 at 0');
      for (let k = 0; k < 3; k++) {
        const st = await t.state();
        const litIdx = st.mode && st.mode.lit ? st.mode.lit[0] : k;
        await t.game('act', 'switch', 'bh' + bhNames[litIdx], 'hit', 200);
        await t.game('step', 4);
      }
      s = await t.state();
      t.equal(s.mode && s.mode.phase, 2, 'Raid reached Phase 2');
      t.equal(s.audio.ambienceParams.raid2, 1, 'Raid Phase 2 lifts raid2 to 1 to accentuate coins Foley');
    },
  },
];
