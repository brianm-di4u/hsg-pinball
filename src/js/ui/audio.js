// WebAudio synthesis for every sound and the music (collection rule: no sample files). Pattern from
// hsg-property-game audio.js (tone, noise, unlock on the first gesture), grown into a small mixer: SFX and music
// buses through a compressor, a generated room reverb, rate limiting so a bumper frenzy never clips. The music
// (six jazz pieces of 24 to 32 bars) and the ambience beds are played by the collection's audio kit (audiokit.js)
// from the scores and scenes in music.js, on their own buses under the same master and compressor.
import { makeAudioKit, measureAudio } from './audiokit.js';
import { SCORES, MODE_SCORES, MB_SCORES, scoreFor, SCENES, AMBIENCE_FOR, MUSIC_LEVEL, AMBIENCE_LEVEL, ENTRY_INTENSITY } from './music.js';

export const audio = { ctx: null, on: true, music: true, ambience: true, vol: 0.8, sfxVol: 1, musicVol: 1, ambienceVol: 1, muted: false, played: [], audible: [], demoPlayed: [], last: {}, scene: null, mode: null, hold: false, paused: false, kit: null, intensity: 0, params: {}, pans: {}, depths: {}, roll: { n: 0, fs: 0, ts: 0, layer: 0, pan: 0 }, charge: { n: 0, p: 0, hz: 0, inBand: false }, lastDuck: null, dips: 0 };

let master, sfxBus, verb, noiseBuf;
// W6-S1-01 / rulings 76 and 80: the climax rides the table down, 4 dB (RIDE) a layer, whatever order the cues are struck in.
// The contact cues (CONTACT) play through their own bus, contactBus -> contactRide -> sfxBus:
//  - while the Valley of the Vapors plays (its piece, 'wizard') contactBus sits RIDE lower (eased in and out as the scene changes, never stepped);
//  - while a Tier-1 ceremony (TIER1) sounds (its DUCK length, else 0.6 s) contactRide sits RIDE lower, RIDE x RIDE in the Valley, and lets go
//    over RIDE_RELEASE after it. Contacts already sounding (struck in the last CONTACT_TAIL) are ridden down with a RIDE_ATTACK linear ramp, not a
//    step; when none is, the ride is set at the ceremony's own instant, before anything sounds through it, so a contact struck in the same instant
//    sits at the ridden level from its first sample whether it was struck before the ceremony or after it.
// In the Valley a ceremony struck while one from an earlier instant sounds sits RIDE x RIDE lower, and of the ceremonies struck in one instant all
// but the longest do, whichever was struck first (gains set for that instant, before anything sounds through them). Outside the Valley ceremonies
// are not ridden. The Valley's mixes then stay under the limiter's knee in every strike order (WF-4 section 4.1: default-volume wizard-valley mixes under
// 0.75; tests/pipeline-w5-b01). A cue alone, and the table outside a ceremony and the Valley, are unchanged (the two bus gains sit at 1).
// Ruling 91b (wave 6): the saucer's catch is a contact too. The Valley starts in the instant the ball lands in the Vapors saucer, and the catch's
// thunk under the wizard's own, over the piece the wizard is replacing, peaked 0.78; ridden as a contact, the start stays under 0.75.
const CONTACT = new Set(['flipHit', 'bumper', 'sling', 'wall', 'clack', 'saucer']), TIER1 = new Set(['wizard', 'jackpot', 'superJackpot', 'valleyCollect', 'valleySuperCollect', 'valleyHit', 'valleyReady', 'multiball', 'boil', 'extraBall', 'complete']), RIDE = 0.63;
const RIDE_ATTACK = 0.01, RIDE_RELEASE = 0.4, CONTACT_TAIL = 0.4;   // s; CONTACT_TAIL: the longest a contact cue's dry sound lasts (the bumper's ring, 0.37 s)
let ride = null;   // the contact ride of the context cues are built on (the live one, or a render's own)
function makeRide(c, bus, valley = false) {
  const base = c.createGain(), gain = c.createGain(); base.gain.value = valley ? RIDE : 1; base.connect(gain).connect(bus);
  return { input: base, base, gain, valley, until: -1, seg: null, lastAt: -Infinity, prevAt: -Infinity, cerAt: null, cerUnder: false, cers: [] };
}
// the ride's level at time x, from the last envelope scheduled on it (seg: from v0 at t0, to low at t1, held to u, back to 1 at t2)
function rideLevel(R, x) {
  const s = R.seg;
  if (!s || x >= s.t2) return 1;
  if (x < s.t1) return x <= s.t0 ? s.v0 : s.v0 + ((s.low - s.v0) * (x - s.t0)) / (s.t1 - s.t0);
  return x < s.u ? s.low : s.low + ((1 - s.low) * (x - s.u)) / (s.t2 - s.u);
}
function rideScene(R, valley, t) {   // the Valley's layer: eased over about 0.1 s, so a contact sounding as the scene changes is not stepped
  if (!R || R.valley === valley) return;
  R.valley = valley; R.base.gain.setTargetAtTime(valley ? RIDE : 1, t, 0.03);
}
function rideCeremony(R, t, secs) {
  const s = R.seg, held = s && t < s.u, low = Math.min(R.valley ? RIDE * RIDE : RIDE, held ? s.low : 1), u = Math.max(t + secs, held ? s.u : -1);
  const v0 = rideLevel(R, t), g = R.gain.gain;
  const last = R.lastAt < t ? R.lastAt : R.prevAt, sounding = last > t - CONTACT_TAIL;   // a contact struck before this instant may still be sounding
  if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t); else g.cancelScheduledValues(t);
  let t1 = t;
  // a sounding contact is ramped to the new level, down or up (up: the Valley ended during a release, so RIDE sits above where it has got to)
  if (v0 !== low && sounding) { g.setValueAtTime(v0, t); t1 = t + RIDE_ATTACK; g.linearRampToValueAtTime(low, t1); }
  else g.setValueAtTime(low, t);   // nothing sounds through the ride yet (or it is already this low): set at the instant itself
  g.setValueAtTime(low, u); g.linearRampToValueAtTime(1, u + RIDE_RELEASE);
  R.seg = { t0: t, v0, t1, low, u, t2: u + RIDE_RELEASE };
}
// where a cue struck at t goes, and what it does to the ride: a contact into the contact bus; a ceremony rides the contacts (and, in the Valley,
// sits RIDE x RIDE lower itself if another ceremony still sounds); anything else straight to the bus
function rideRoute(name, t, bus) {
  const R = ride;
  if (!R) return bus;
  if (CONTACT.has(name)) { if (t > R.lastAt) { R.prevAt = R.lastAt; R.lastAt = t; } return R.input; }
  if (!TIER1.has(name)) return bus;
  const secs = ((DUCK[name] || [0, 600])[1]) / 1000;
  if (t !== R.cerAt) { R.cerAt = t; R.cerUnder = t < R.until; R.cers = []; }   // the first ceremony of a new instant: is one from an earlier instant still sounding?
  R.until = Math.max(R.until, t + secs);
  rideCeremony(R, t, R.until - t);
  if (!R.valley) return bus;
  // In the Valley each ceremony has its own gain, set for its instant before anything sounds through it. Struck under a ceremony of an earlier
  // instant it sits RIDE x RIDE lower; of the ceremonies struck in one instant the longest (by its DUCK length, then its name) keeps its level and
  // the others sit RIDE x RIDE lower, in whichever order they were struck.
  const g = cx.createGain(); g.connect(bus);
  R.cers.push({ g, name, secs });
  const lead = R.cers.reduce((a, b) => (b.secs > a.secs || (b.secs === a.secs && b.name < a.name) ? b : a));
  for (const c of R.cers) { const k = R.cerUnder || c !== lead ? RIDE * RIDE : 1; c.g.gain.cancelScheduledValues(t); c.g.gain.setValueAtTime(k, t); }
  return g;
}
// cx is the context the cue synthesis builds on (the live one, or an offline one while a cue is rendered for a test);
// dst is where the current cue's dry sound goes: the sfx bus, or a stereo panner / depth stage in front of it
let cx = null, dst = null, roll = null, quiet = false, verbSend = 1;   // quiet: attract demo (no reverb); verbSend: subtle up-table reverb lift (W6-S5-05)
function sendVerb(node) {
  if (verbSend === 1) { node.connect(verb); return; }
  const g = cx.createGain(); g.gain.value = verbSend; node.connect(g).connect(verb);
}
// music and ambience obey the sound switch as well as their own
// Sound effects, Music and Ambience are three separate switches. Music never depended on the effects switch: a player
// who turns the effects off keeps the music, as before the ambience was added.
const musicOn = () => audio.music;
// the bus levels the settings give: the Effects and Music sliders scale what the switches allow; a mute (the M key, the speaker button) closes the master for the session
const SFX_LEVEL = 1.1;   // the effects bus with its slider at the maximum (was 0.9, S5-14: the table's cues sat near -14 dBFS, quiet beside other audio)
const DEFAULT_VOLUME = 0.8;   // the master volume a new player starts with
const sfxLevel = () => (audio.on ? SFX_LEVEL * audio.sfxVol : 0);
const musicLevel = () => (musicOn() ? MUSIC_LEVEL * audio.musicVol : 0);
const masterLevel = () => (audio.muted ? 0 : audio.vol);
const ambOn = () => audio.ambience;
const ambLevel = () => (ambOn() ? AMBIENCE_LEVEL * audio.ambienceVol : 0);

// The master volume and the compressor in front of the speakers, on any context: the live one, or an offline one that renders a
// piece or a cue for a test. vol is the master volume (the Volume slider; 0.8 by default, 1 at its maximum).
const DIP_OPEN = 20000, DIP_SHUT = 1200;   // the slow-motion dip: the master low-pass goes from DIP_OPEN down to DIP_SHUT and back
const SOFT_KNEE = 0.55, SOFT_CEIL = 0.85, SOFT_PRE = 0.5;   // W4-P-N03 / CD-WF6-01: 0.5 pre-gain maps [-2, 2] (+6 dBFS) smoothly into SOFT_CEIL <= 0.85 with zero |x|=1 kink
let softCurve = null;
function softCeiling() {
  if (softCurve) return softCurve;
  const n = 2049, k = new Float32Array(n), room = SOFT_CEIL - SOFT_KNEE;
  // pre-gain of SOFT_PRE (0.5) ahead of WaveShaper maps [-1, 1] across a full +6 dBFS input domain (a = 2 * |x|)
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x) / SOFT_PRE; k[i] = Math.sign(x) * (a <= SOFT_KNEE ? a : SOFT_KNEE + room * Math.tanh((a - SOFT_KNEE) / room)); }
  return (softCurve = k);
}
function masterChain(c, dest, vol, live = false) {
  const m = c.createGain(); m.gain.value = vol;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
  // W4-P-N03 / CD-WF6-01: 0.5 pre-gain + smooth pre-scaled tanh across +6 dBFS (SOFT_CEIL = 0.85) eliminates
  // the old |x|=1.0 slope kink (0.264 -> 0.00025). oversample stays 'none' per CD-WF6-01 because Chromium 2x
  // decimation ringing pushed heavy 5-cue pile-ups to 0.9268 (> 0.90); 'none' holds <= 0.8500 with 0 clips.
  const pre = c.createGain(); pre.gain.value = SOFT_PRE;
  const lim = c.createWaveShaper(); lim.curve = softCeiling(); lim.oversample = 'none';
  // the live chain has a low-pass in front of the compressor that is wide open (20 kHz) except while the ball-save slow motion dips it (slowmoDip)
  if (live) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = DIP_OPEN; lp.Q.value = -3.01; m.connect(lp).connect(comp); m.lp = lp; }
  else m.connect(comp);
  comp.connect(pre).connect(lim).connect(dest);
  return m;
}

// Damped room reverb (W4-S4-02): 180 Hz HPF + 4.2 kHz LPF ahead of a progressively HF-damped 0.9 s IR,
// routed into sfxBus so Effects volume governs dry + wet uniformly (zero wet leak at sfxVol = 0).
const VERB_HP = 180, VERB_LP = 4200, SUB_DRY_HZ = 80;
function makeVerb(c, bus) {
  const len = Math.floor(c.sampleRate * 0.9), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const alpha = 0.65 * Math.pow(1 - u, 1.5) + 0.04;
      lp += alpha * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - u, 3) * 1.45;
    }
  }
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = VERB_HP; hp.Q.value = 0.7;
  const lpf = c.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = VERB_LP; lpf.Q.value = 0.7;
  const conv = c.createConvolver(); conv.buffer = ir;
  const wet = c.createGain(); wet.gain.value = 0.18;
  hp.connect(lpf).connect(conv).connect(wet).connect(bus);
  return hp;
}

// wake the context from any state but running: Safari on iOS leaves it 'interrupted' after a call or an app switch, not 'suspended'.
// W4-P-N04: if resume() rejects (non-gesture visibilitychange on iOS) or resolves non-running, re-arm gesture listeners so the next tap restores audio.
const wake = (c) => {
  if (c.state === 'running' || c.state === 'closed') return;
  const rearm = () => { if (!audio.hold && c.state !== 'running' && c.state !== 'closed') armGesture(); };
  try {
    const p = c.resume();
    if (p && p.then) p.then(() => { if (c.state === 'running') flushPendingMusic(); else rearm(); }, rearm);
    else if (c.state === 'running') flushPendingMusic();
    else rearm();
  } catch { rearm(); }
};

export function unlock() {
  if (audio.ctx) { if (!audio.hold) wake(audio.ctx); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (audio.ctx = new AC()); cx = c;
    audio.last = {};   // Ruling 62(b): a new AudioContext starts its own clock origin; never let prior-context timestamps suppress cues
    c.onstatechange = () => {
      if (c.state === 'running') flushPendingMusic();
      else if (c.state !== 'closed' && !audio.hold) armGesture();   // the system took the sound away: the next tap or key brings it back
    };
    master = masterChain(c, c.destination, masterLevel(), true);
    sfxBus = c.createGain(); sfxBus.gain.value = sfxLevel(); sfxBus.connect(master);
    ride = makeRide(c, sfxBus);
    verb = makeVerb(c, sfxBus);
    const n = c.sampleRate; noiseBuf = c.createBuffer(1, n, n);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    dst = sfxBus;
    audio.kit = makeAudioKit(c, master, { seed: (Math.random() * 0xffffff) | 0, music: musicLevel(), ambience: ambLevel() });
    audio.kit.music.intensity(audio.intensity);
    for (const [k, v] of Object.entries(audio.params)) audio.kit.amb.set(k, v, 0.01);
    if (audio.hold) { audio.kit.hold(); c.suspend(); }
    else if (audio.paused || audio.muted) { audio.kit.hold(); }
    const pm = pendingMusic && pendingMusic.name === audio.scene && pendingMusic.mode === audio.mode ? pendingMusic.opt : false;
    if (audio.scene) startMusic(audio.scene, audio.mode, pm);
  } catch { audio.ctx = null; }
}

// browsers only allow audio after a gesture: the first tap, click or key anywhere starts it (touchend and click, not touchstart, for iOS).
// The listeners come off once the sound is running and go back on if the system takes it away again.
const GESTURES = ['pointerdown', 'keydown', 'touchend', 'click'];
function onGesture() {
  unlock();
  if (audio.ctx && audio.ctx.state === 'running') for (const e of GESTURES) window.removeEventListener(e, onGesture, true);
}
function armGesture() { if (typeof window !== 'undefined' && window.addEventListener) for (const e of GESTURES) window.addEventListener(e, onGesture, true); }
armGesture();

// W4-P-N04: split in-game Pause (pauseAudio: holds kit, silences roll/charge, keeps ctx awake for UI clicks and Settings previews)
// from tab-hidden suspension (suspendAudio: strictly document.hidden per hsar-web Hard Constraint #2).
export function pauseAudio() {
  audio.paused = true;
  if (audio.kit) {
    audio.kit.hold();
    if (audio.kit.music.clearDuck) audio.kit.music.clearDuck('bonus');
  }
  if (audio.lastDuck && audio.lastDuck.name === 'bonus') audio.lastDuck = null;
  if (roll) roll.set(0, 0, 0, audio.roll.pan);
  if (charge) charge.set(0);
  chargeInBand = false;
}
export function suspendAudio() {
  audio.hold = true;
  if (audio.kit) {
    audio.kit.hold();
    if (audio.kit.music.clearDuck) audio.kit.music.clearDuck('bonus');
  }
  if (audio.lastDuck && audio.lastDuck.name === 'bonus') audio.lastDuck = null;
  if (roll) roll.set(0, 0, 0, audio.roll.pan);
  if (charge) charge.set(0);
  chargeInBand = false;
  if (audio.ctx && audio.ctx.state === 'running') audio.ctx.suspend();
}
// Returning to a visible tab while in-game Pause is open: wake ctx for UI/Settings previews while keeping kit held.
export function unsuspendAudio() {
  audio.hold = false;
  if (audio.ctx) wake(audio.ctx);
}
// The ball save's slow motion (0.35x for about half a second) is heard as well as seen: everything dulls to a muffled 1.2 kHz and opens again over the same
// time, down in the first third and back up through the rest. Sound effects off means no cinematic beat; a held (paused) game is silent anyway.
export function slowmoDip(ms = 500) {
  if (!master || !master.lp || !audio.ctx || !audio.on || audio.hold || audio.paused || audio.muted) return;
  const f = master.lp.frequency, t = audio.ctx.currentTime, d = ms / 1000;
  f.cancelScheduledValues(t); f.setValueAtTime(DIP_OPEN, t);
  f.exponentialRampToValueAtTime(DIP_SHUT, t + d / 3); f.exponentialRampToValueAtTime(DIP_OPEN, t + d);
  audio.dips++;
}
export function resumeAudio(opt = null) {
  audio.hold = false;
  audio.paused = false;
  if (audio.ctx) wake(audio.ctx);
  if (audio.kit && !audio.muted) {
    if (opt && opt.bonusMs > 0 && audio.kit.music.primeDuck) {
      audio.kit.music.primeDuck(6, opt.bonusMs, 'bonus');
      audio.lastDuck = { name: 'bonus', db: 6, ms: opt.bonusMs };
    }
    audio.kit.release();
  }
  flushPendingMusic();
}

export function setVolumes({ sound = audio.on, music = audio.music, ambience = audio.ambience, volume = audio.vol, sfxVol = audio.sfxVol, musicVol = audio.musicVol, ambienceVol = audio.ambienceVol, muted = audio.muted } = {}) {
  const switched = music !== audio.music || ambience !== audio.ambience;
  const wasMuted = audio.muted;
  audio.on = sound; audio.music = music; audio.ambience = ambience; audio.vol = volume; audio.sfxVol = sfxVol; audio.musicVol = musicVol; audio.ambienceVol = ambienceVol; audio.muted = muted;
  if (!audio.ctx) return;
  const t = audio.ctx.currentTime;
  master.gain.setTargetAtTime(masterLevel(), t, 0.05);
  sfxBus.gain.setTargetAtTime(sfxLevel(), t, 0.05);
  audio.kit.music.level(musicLevel()); audio.kit.amb.level(ambLevel());
  if (muted && !wasMuted) {
    audio.kit.hold(0.05);
    if (roll) roll.set(0, 0, 0, audio.roll.pan);
    if (charge) charge.set(0);
    chargeInBand = false;
  } else if (!muted && wasMuted && !audio.hold && !audio.paused) {
    audio.kit.release(0.15);
    if (!switched) flushPendingMusic();
  }
  if (switched) startMusic(audio.scene, audio.mode);   // plays or stops the pieces when a switch changes without restarting on slider drags
}

// ADSR / AR envelope (W4-S4-02): supports simple (a, peak, dur) or sculpted { a, d, s, r } envelopes.
function env(g, t0, a, peak, dur, o = null) {
  const pk = Math.max(0.0002, peak);
  const att = Math.min(Math.max(0.001, o && o.a != null ? o.a : a), Math.max(0.001, dur * 0.85));
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(pk, t0 + att);
  if (o && (o.d != null || o.s != null || o.r != null)) {
    const dec = Math.max(0.002, Math.min(dur - att, o.d ?? Math.min(0.08, dur * 0.25)));
    const sus = Math.max(0.0002, pk * Math.max(0.05, Math.min(1, o.s ?? 0.7)));
    const rel = Math.max(0.005, o.r ?? Math.min(0.18, dur * 0.35));
    const tDec = t0 + att + dec;
    const tRel = Math.max(tDec, t0 + dur - rel);
    g.gain.exponentialRampToValueAtTime(sus, tDec);
    if (tRel > tDec + 0.001) g.gain.setValueAtTime(sus, tRel);
    g.gain.exponentialRampToValueAtTime(0.0001, Math.max(tRel + 0.005, t0 + dur));
  } else {
    g.gain.exponentialRampToValueAtTime(0.0001, Math.max(t0 + att + 0.002, t0 + dur));
  }
}
// Warm 1.8-4.5 kHz low-pass EQ defaults for square/sawtooth cues (W4-S4-02, CD-WF4-06: preserve vintage synth punch)
const DEFAULT_LP = { square: 3600, sawtooth: 3000 };
function tone(f, t0, dur, type = 'sine', g = 0.3, slide = 0, bus = sfxBus, wet = 0, o = null) {
  const c = cx, osc = c.createOscillator(), a = c.createGain();
  osc.type = type; osc.frequency.setValueAtTime(f, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t0 + dur);
  env(a, t0, dur <= 0.12 ? 0.0015 : 0.005, g, dur, o);
  let tail = osc;
  const hpHz = o && typeof o.hp === 'number' ? o.hp : 0;
  const lpHz = o && o.lp === false ? 0 : (o && typeof o.lp === 'number' ? o.lp : DEFAULT_LP[type] || 0);
  if (hpHz) { const fl = c.createBiquadFilter(); fl.type = 'highpass'; fl.frequency.value = hpHz; fl.Q.value = 0.7; tail.connect(fl); tail = fl; }
  if (lpHz) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lpHz; fl.Q.value = 0.7; tail.connect(fl); tail = fl; }
  tail.connect(a).connect(bus === sfxBus ? dst : bus);
  if (wet && !quiet && f >= SUB_DRY_HZ) sendVerb(a);   // keep < 80 Hz sub-bass strictly dry (W4-S4-02)
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
function noise(t0, dur, g = 0.2, freq = 800, type = 'highpass', q = 0.7, bus = sfxBus, wet = 0, o = null) {
  const c = cx, src = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
  src.buffer = noiseBuf; src.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q;
  env(a, t0, 0.002, g, dur, o);
  src.connect(f).connect(a).connect(bus === sfxBus ? dst : bus); if (wet && !quiet) sendVerb(a);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
}
// a bandpass noise that slides from f0 to f1: the rush of a ball on a ramp, steam
function sweep(t0, dur, f0, f1, g = 0.2, q = 1.5, bus = sfxBus, wet = 0, o = null) {
  const c = cx, src = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
  src.buffer = noiseBuf; src.loop = true; f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  env(a, t0, Math.min(0.08, dur / 3), g, dur, o);
  src.connect(f).connect(a).connect(bus === sfxBus ? dst : bus); if (wet && !quiet) sendVerb(a);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
}
const J = (cents = 20) => 2 ** (((Math.random() * 2 - 1) * cents) / 1200);   // a random detune, so no two repeats are the same
const G = (db = 1.5) => 10 ** (((Math.random() * 2 - 1) * db) / 20);   // a random gain spread of +/- db
// the cues heard most (flippers, bumpers, slings, walls, the ball clack) vary on every repeat: the detune is +/- JITTER_CENTS,
// the gain +/- JITTER_DB, and every noise burst starts at a random point of the noise buffer
const JITTER_CENTS = 25, JITTER_DB = 1.5;
const jf = () => J(JITTER_CENTS), jg = () => G(JITTER_DB);
const thunk = (t, f = 90, g = 0.35) => { tone(f, t, 0.09, 'sine', g, -40, sfxBus, 0, { a: 0.0015 }); noise(t, 0.04, g * 0.5, 1200, 'bandpass', 1.2); };

// Impacts (S1-23): what the ball does to a flipper and to the table's rails, posts and rubbers, each built from three layers: a
// short noise click (the transient, brighter the harder the hit), a body tuned to the material that falls in pitch, and a ring
// (resonant noise) that lasts a little. body: [start Hz, end Hz, seconds, wave, gain]; click and ring: [type, Hz, Q, gain, seconds].
// Gains are at a hit of full strength; a softer one is quieter and duller. Each repeat picks one of three pitches (IMPACT_PITCH) and
// is detuned a little more, so two hits are not the same.
const IMPACT = {
  flip:   { body: [190, 110, 0.09, 'sine', 0.44], click: ['highpass', 3000, 0.7, 0.28, 0.012], ring: ['bandpass', 1100, 6, 0.12, 0.12] },    // the ball on the flipper's rubber: a solid thump with a little ring
  rubber: { body: [150, 95, 0.07, 'sine', 0.34], click: ['bandpass', 1400, 0.8, 0.17, 0.012], ring: null },                                   // a rubber ring or post: a dull thud
  metal:  { body: [320, 240, 0.05, 'triangle', 0.28], click: ['highpass', 4500, 0.7, 0.40, 0.01], ring: ['bandpass', 2300, 10, 0.34, 0.14] }, // a rail or guide: a tick and a bright ring (W4-S4-01: wall <= 0.22)
  post:   { body: [230, 150, 0.06, 'sine', 0.31], click: ['bandpass', 2500, 1, 0.25, 0.01], ring: ['bandpass', 1600, 8, 0.11, 0.09] },        // a chrome post in its rubber: between the two
};
const IMPACT_PITCH = [0.92, 1, 1.09];
const MATERIAL = { 0: 'metal', 1: 'rubber', 4: 'metal', 6: 'post' };   // by the segment kind sim/physics.js K (WALL, RUBBER, GATE, POST); anything else is metal
function impact(t, m, v) {
  const I = IMPACT[m] || IMPACT.metal, k = 0.35 + 0.65 * v, pitch = IMPACT_PITCH[Math.floor(Math.random() * 3)];
  tone(I.body[0] * pitch * jf(), t, I.body[2], I.body[3], I.body[4] * v * jg(), I.body[1] - I.body[0], sfxBus, 0, { a: 0.0015 });
  noise(t, I.click[4], I.click[3] * k * jg(), I.click[1] * jf(), I.click[0], I.click[2]);
  if (I.ring) noise(t, I.ring[4], I.ring[3] * k * jg(), I.ring[1] * pitch * jf(), I.ring[0], I.ring[2]);
}

// Ceremony cues (S4-19): each payoff has its own voice and its own contour, layered (a fundamental, a detuned octave, a noise sweep or
// a sub drop), and they are as loud as the table's own cues. CEREMONY scales them all (each peak was measured with cueRender).
const CEREMONY = 1;
// W6-S6-10: the two cues whose render-to-render spread crossed their WF-4 section 4.2 tier ceiling at vol 0.8 (wizard: Tier 1, 0.44 at most;
// achieve: Tier 4, about 0.26) are trimmed as a whole, 1 dB each; the shape of each cue is unchanged. The spread is mostly where a layer starts
// against the others (the wizard's first bell lands on its swelling chord at t + 0.9 s in a random phase), not the +/-0.4 dB gain jitter, so
// the 0.4-0.5 dB trim the finding estimated still left 1 in 100 wizard renders and 1 in 40 achieve renders over (400 renders each)
const WIZARD_TRIM = 10 ** (-1 / 20), ACHIEVE_TRIM = 10 ** (-1 / 20);
// W6-S5-04 (CD-WF6-22, CD-WF6-10): Tier 1 is an award ladder, ordered by value: jackpot < complete < superJackpot < valleyCollect < valleySuperCollect.
// Each rung is longer, has more layers and its loudest render is louder than the one below (twenty seeded renders at the shipped volume,
// tests/pipeline-w7-b01: 0.409 < 0.427 < 0.430 < 0.434 < 0.437), all under the 0.44 Tier-1 ceiling. The jackpot and complete keep their levels; RANK sets each rung over them as a
// whole, so the shape of each cue is unchanged (the Valley's collect had played the Super Jackpot, which peaked under a plain jackpot).
// Also under the ceiling (W6-S6-05, its loudest render, not its median): MULTIBALL_TRIM brings the multiball start's from 0.4445 to 0.4355.
// W7-B06-hotfix: the ladder holds for the median render too, not only the loudest (it was 0.389 < 0.396 < 0.398, then the collects 0.371 and
// 0.375, the quietest of Tier 1, in renders as play makes them). The three top rungs play at a fixed pitch and gain (no J/G jitter: their spread
// was about 0.07, rung-wide; the noise and the room still vary every render), so their RANK can sit them over the complete within the ceiling:
// medians over 200 renders 0.390 < 0.400 < 0.414 < 0.423 < 0.426, loudest of the seeded twenty 0.409 < 0.427 < 0.428 < 0.431 < 0.435.
const RANK = { superJackpot: 1.1186, valleyCollect: 0.9616, valleySuperCollect: 0.9715 }, MULTIBALL_TRIM = 0.978;
// A Valley shot (valleyHit) sounds over a standup target's, and climbs: each shot of the eight a step higher in pitch (LADDER) and VALLEY_HIT.step
// louder, a third voice from the fourth shot and a bell from the seventh (W6-S5-04: it was 0.19-0.21, under a standup's 0.22-0.24).
const VALLEY_HIT = { gain: 1.12, step: 0.02 };
// A lost mode (modeEnd) ends with a gesture over the countdown ticks before it (W6-S5-04: it was 0.09 under the ticks' 0.27-0.38) and under a
// won mode's loudest: a muted brass falling through the active key, its last note held and bending down, over a soft low thump.
const MODE_END = 1.68;
const bell = (t, f, dur, g) => { const c = CEREMONY * g; tone(f, t, dur, 'sine', c, 0, sfxBus, 1); tone(f * 2.76, t, dur * 0.45, 'sine', c * 0.32, 0, sfxBus, 1); tone(f * 5.4, t, dur * 0.2, 'sine', c * 0.12, 0, sfxBus, 1); };   // a struck bell: partials that fade faster than the fundamental
const pair = (f, t, dur, type, g, o = null) => { tone(f * 0.997, t, dur, type, CEREMONY * g, 0, sfxBus, 1, o); tone(f * 1.003, t, dur, type, CEREMONY * g, 0, sfxBus, 1, o); };   // a voice doubled and detuned by about 5 cents each way

// peak gains of the quiet foley cues (each measured: cueRender in the test hooks) and of the new event cues
const LV = { rollover: 0.25, spinner: 0.2, switch: 0.28, rampEnter: 0.34, wireDrop: 0.3, launch: 0.6, cue: 0.45 };
const RAMP_SWEEP = 0.55;   // seconds: about the time a shot takes from the ramp mouth to the top
const MODE_VOICE = [{ wave: 'sine' }, { wave: 'square' }, { wave: 'triangle' }, { wave: 'triangle' }, { wave: 'sawtooth' }, { wave: 'square' }];   // by mode: soak, derby, raid, tower, tub, coaster (pitches lock to active piece; W4-S5-03)
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16];   // major pentatonic, two octaves, by progress
const LADDER_RATIO = (n) => 2 ** (LADDER[Math.max(0, Math.min(LADDER.length - 1, n | 0))] / 12);   // the pitch ratio of step n of the pentatonic ladder
// W4-S5-03: read active piece's tonic MIDI key & scale (fallback C major when music is off) so fanfares & ladders lock harmonically
const C_MAJOR = { key: 60, scale: [0, 2, 4, 5, 7, 9, 11] };
const PENT_MAJ = [0, 2, 4, 7, 9], PENT_MIN = [0, 3, 5, 7, 10];
let renderScore = null;
function activeHarmony(o) {
  let p = renderScore;
  if (!p && audio.music) {
    if (o && o.score) p = o.score;
    else if (o && o.scene) p = scoreFor(o.scene, o.modeId || null);
    else if (audio.kit && audio.kit.music.score) p = audio.kit.music.score;
    else if (audio.scene) p = scoreFor(audio.scene, audio.mode);
  }
  const src = p && typeof p.key === 'number' ? p : C_MAJOR;
  const scale = Array.isArray(src.scale) && src.scale.length === 7 ? src.scale : C_MAJOR.scale;
  const pc = ((src.key % 12) + 12) % 12;
  const minor = scale.includes(3) && !scale.includes(4);
  const pent = minor ? PENT_MIN : PENT_MAJ;
  const tonic = (ref = 72) => ref + (((pc - (ref % 12) + 18) % 12) - 6);
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const deg = (d, ref = 72) => hz(tonic(ref) + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7));
  const pen = (st, ref = 72) => hz(tonic(ref) + pent[((st % 5) + 5) % 5] + 12 * Math.floor(st / 5));
  return { key: src.key, pc, scale, minor, pent, tonic, hz, deg, pen };
}
const LIT = [[523, 659, 784], [784, 988, 1319, 1568], [392, 523, 659, 784, 1047]];   // lock, extra ball, wizard
// W4-S4-03: per-cue dynamic music ducking [db, ms] scaled to each fanfare/warning duration (400-1600 ms)
const DUCK = {
  jpLit: [5, 450], knocker: [6, 450], valleyReady: [6, 500], achieve: [5, 550], lock: [6, 550],
  skill: [6, 600], start: [6, 650], hurry: [6, 700], modeStart: [6, 750], jackpot: [7, 850],
  modeWon: [6, 950], celebrateTag: [6, 900], boil: [7, 1100], multiball: [7, 1100], gameOver: [7, 1100], extraBall: [7, 1150],
  tilt: [8, 1200], complete: [7, 1300], superJackpot: [8, 1400], wizard: [8, 1600], valleyCollect: [8, 1600], valleySuperCollect: [8, 1800],
};
// The attract demo plays the table with the sound of the table (S1-20): the contact cues at DEMO_GAIN of their level, through the same
// rate limits, and none of the fanfares, which belong to a game the player is playing.
const DEMO_GAIN = 0.35;
const DEMO_CUES = new Set(['flip', 'flipDown', 'flipStop', 'flipHit', 'bumper', 'sling', 'wall', 'clack', 'target', 'rollover', 'spinner', 'switch', 'plunger', 'plungerHit', 'launch', 'kick', 'saucer', 'rampEnter', 'rampMade', 'wireDrop', 'orbit']);
const LIMIT = { bumper: 0.045, wall: 0.03, spinner: 0.025, switch: 0.03, rollover: 0.04, target: 0.04, clack: 0.04, flipHit: 0.03, tiltClick: 0.06, bandTick: 0.08, laneTick: 0.03, uiStep: 0.03, uiFocus: 0.03 };

// pan: -0.7 (left) to 0.7 (right), from where the thing happened on the table; o: { n, m, yNorm } step, mode, normalized Y depth (0..1).
export function sfx(name, v = 1, pan = 0, o = {}) {
  const demo = !!o.demo;   // o.demo: a cue of the attract demo
  if (demo && !DEMO_CUES.has(name)) return;
  const log = demo ? audio.demoPlayed : audio.played; log.push(name); if (log.length > 40) log.shift();
  pan = Math.max(-0.7, Math.min(0.7, pan)); audio.pans[name] = +pan.toFixed(2);
  const yNorm = o.yNorm != null && Number.isFinite(o.yNorm) ? Math.max(0, Math.min(1, o.yNorm)) : null;
  if (yNorm != null) audio.depths[name] = +yNorm.toFixed(3);
  if (!audio.ctx || !audio.on || audio.hold || audio.muted) return;
  if (audio.ctx.state && audio.ctx.state !== 'running') return;   // W4-P-N04: never start nodes while context is suspended
  const t = audio.ctx.currentTime;
  if (LIMIT[name] && audio.last[name] !== undefined && t >= audio.last[name] && t - audio.last[name] < LIMIT[name]) return;   // the first cue of a name is never limited, whatever the clock says; a new context with an earlier clock never suppresses cues (Ruling 62b)
  audio.last[name] = t;
  v = Math.max(0.15, Math.min(1, v));
  const dk = DUCK[name];
  if (dk && !demo && audio.kit) { audio.kit.music.duck(dk[0], dk[1], t); audio.lastDuck = { name, db: dk[0], ms: dk[1] }; }
  try {
    dst = route(demo ? sfxBus : rideRoute(name, t, sfxBus), demo, pan, yNorm);
    synth(name, v, t, o);
    if (!demo) { audio.audible.push(name); if (audio.audible.length > 40) audio.audible.shift(); }   // only what was really sounded: past the missing context, the switches, the pause and the rate limit (played is every cue the game asked for)
  } catch { /* audio is optional */ }
  dst = sfxBus; quiet = false; verbSend = 1;
}

// where a cue's dry sound goes: demo gain, subtle Y-depth attenuation (16 kHz -> 6.5 kHz HF rolloff, 0 to -2.5 dB trim,
// and slight up-table reverb send lift per W6-S5-05 / wf-4 §4.2), and stereo panner when needed
function route(bus, demo, pan, yNorm = null) {
  quiet = demo;
  verbSend = 1;
  let d = bus;
  if (demo) { const g = cx.createGain(); g.gain.value = DEMO_GAIN; g.connect(d); d = g; }
  if (yNorm != null && Number.isFinite(yNorm) && yNorm > 0) {
    const yn = Math.max(0, Math.min(1, yNorm));
    const trim = cx.createGain(); trim.gain.value = 10 ** ((-2.5 * yn) / 20);
    const lp = cx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.round(16000 * Math.pow(6500 / 16000, yn)); lp.Q.value = 0.7;
    lp.connect(trim).connect(d); d = lp;
    verbSend = 1 + 0.35 * yn;
  }
  if (pan && cx.createStereoPanner) { const p = cx.createStereoPanner(); p.pan.value = pan; p.connect(d); d = p; }
  return d;
}

function synth(name, v, t, o) {
  switch (name) {
    case 'flip': thunk(t, 110 * jf(), 0.34 * jg()); noise(t, 0.03, 0.12 * jg(), 3000 * jf()); tone(220 * jf(), t, 0.04, 'triangle', 0.06 * jg()); break;
    case 'flipDown': tone(70 * jf(), t, 0.06, 'sine', 0.12 * jg(), -20); break;
    case 'flipStop': noise(t, 0.02, 0.08 * jg(), 2500 * jf()); break;
    case 'flipHit': impact(t, 'flip', v); break;
    case 'bumper': thunk(t, 80 * jf(), 0.42 * jg()); tone(523 * jf(), t + 0.01, 0.25, 'triangle', 0.12 * jg(), 0, sfxBus, 1); noise(t + 0.02, 0.3, 0.05 * jg(), 2500 * jf(), 'highpass', 0.7, sfxBus, 1); break;
    case 'sling': thunk(t, 95 * jf(), 0.34 * jg()); tone(330 * jf(), t, 0.07, 'square', 0.06 * jg()); break;
    case 'wall': impact(t, MATERIAL[o.kind] || 'metal', v); break;
    case 'clack': tone(1800 * jf(), t, 0.03, 'square', 0.08 * v * jg()); noise(t, 0.02, 0.1 * v * jg(), 4000 * jf()); break;
    case 'rollover': tone(1046 * J(12), t, 0.05, 'square', LV.rollover * G(0.6)); tone(1568 * J(12), t + 0.04, 0.06, 'square', LV.rollover * 0.7 * G(0.6)); break;
    // a standup target: climbs the active score's pentatonic ladder within 2 s (starts on A5=880 Hz in C major / music-off; W4-S5-03)
    case 'target': { const H = activeHarmony(o); thunk(t, 160 * J(50), 0.25 * G(0.6)); tone(H.pen(4 + Math.max(0, Math.min(7, o.n | 0)), 72) * J(50), t, 0.08, 'triangle', 0.15 * G(0.6)); break; }
    case 'spinner': for (let k = 0; k < Math.round(3 + v * 8); k++) tone((1400 - k * 40) * J(12), t + k * 0.035, 0.02, 'square', LV.spinner * G(0.6)); break;
    case 'switch': tone(1200 * J(12), t, 0.025, 'square', LV.switch * G(0.6)); break;
    case 'outlane': [392, 330, 262].forEach((f, k) => { tone(f * J(12), t + k * 0.08, 0.13, 'square', 0.21 * G(0.4), 0, sfxBus, 0, { lp: 2800 }); tone((f / 2) * J(12), t + k * 0.08, 0.13, 'triangle', 0.11 * G(0.4)); }); break;
    case 'rampEnter': sweep(t, RAMP_SWEEP, 300, 1700, LV.rampEnter, 1.6, sfxBus, 0, { a: 0.16 }); tone(110 * J(), t, RAMP_SWEEP, 'sine', LV.rampEnter * 0.55, 120, sfxBus, 0, { a: 0.16 }); break;
    case 'rampMade': [523, 659, 784, 1047].forEach((f, k) => tone(f * J(12), t + k * 0.06, 0.15, 'triangle', 0.28 * G(0.4), 0, sfxBus, 1)); break;
    case 'wireDrop': tone(2200 * J(), t, 0.06, 'triangle', LV.wireDrop); noise(t, 0.08, LV.wireDrop, 3500); break;
    case 'orbit': tone(392 * J(12), t, 0.12, 'sawtooth', 0.24 * G(0.4), 400, sfxBus, 0, { lp: 3200 }); tone(587 * J(12), t + 0.1, 0.14, 'triangle', 0.26 * G(0.4), 0, sfxBus, 1); break;
    // W4-S4-06: distinct thermal-chime Reserve St cue (ascending shimmering F#5-C#6-F#6 bell partials + gentle mist sweep, Tier 3)
    case 'reserve':
      [740, 1109, 1480].forEach((f, k) => {
        const at = t + k * 0.055;
        tone(f * J(12), at, 0.22, 'sine', 0.185 * G(0.8), 0, sfxBus, 1, { a: 0.002 });
        tone(f * 2 * J(12), at, 0.11, 'sine', 0.058 * G(0.8), 0, sfxBus, 1, { a: 0.002 });
      });
      sweep(t, 0.24, 1800, 4200, 0.065 * G(0.8), 2.2, sfxBus, 1, { a: 0.03 });
      break;
    case 'saucer': thunk(t, 70 * J(12), 0.4 * G(0.4)); noise(t, 0.12, 0.08 * G(0.4), 500 * J(12), 'lowpass'); break;
    case 'kick': thunk(t, 85 * J(12), 0.42 * G(0.4)); break;
    case 'plunger': noise(t, 0.08, 0.15 * G(0.4), 900 * J(12), 'bandpass', 1); thunk(t, 60 * J(12), 0.3 * G(0.4)); break;
    // W4-S4-12: soft damped spring-relax click when cancelling a pulled plunger (zero-fire return)
    case 'plungerRelax':
      tone(195 * J(15), t, 0.075, 'triangle', 0.14 * v * G(0.6), -95, sfxBus, 0, { a: 0.002 });
      noise(t + 0.012, 0.016, 0.12 * v * G(0.6), 2400 * J(15), 'bandpass', 2.0);
      tone(620 * J(15), t + 0.012, 0.022, 'sine', 0.07 * v * G(0.6), -180, sfxBus, 1, { a: 0.0015 });
      break;
    case 'plungerHit': tone(55, t, 0.08, 'sine', 0.2, 0, sfxBus, 0, { a: 0.005 }); break;   // kept deterministic for S1-20 / S5-14
    case 'launch': noise(t, 0.4, LV.launch * G(0.4), 900 * J(12), 'bandpass', 0.8); break;
    case 'drain': tone(196 * J(12), t, 0.5, 'sawtooth', 0.08 * G(0.4), -120, sfxBus, 0, { a: 0.008, d: 0.08, s: 0.62, r: 0.2, lp: 2000 }); tone(98 * J(12), t, 0.6, 'sine', 0.18 * G(0.4), -40); break;
    case 'save': thunk(t, 120 * J(12), 0.23 * G(0.4)); [784, 988, 1175].forEach((f, k) => { tone(f * J(12), t + k * 0.07, 0.18, 'triangle', 0.29 * G(0.4), 0, sfxBus, 1); tone(f * 2 * J(12), t + k * 0.07, 0.1, 'sine', 0.08 * G(0.4), 0, sfxBus, 1); }); break;
    // a skill shot: a quick sparkle run up and a shimmer of noise
    case 'skill': [1319, 1568, 1760, 2093, 2637].forEach((f, k) => { tone(f * J(10), t + k * 0.05, 0.3, 'sine', 0.2 * CEREMONY, 0, sfxBus, 1); tone(f * 2, t + k * 0.05, 0.12, 'sine', 0.05 * CEREMONY); }); sweep(t, 0.4, 2000, 7000, 0.14 * CEREMONY, 1.2, sfxBus, 1); break;
    // a jackpot: two brass hits (5th -> tonic of active score) over a sub drop (W4-S5-03)
    case 'jackpot': { const H = activeHarmony(o); thunk(t, 62, 0.56 * CEREMONY); [-3, 0].forEach((d, k) => { const f = H.deg(d, 72), at = t + k * 0.16, dur = k ? 0.6 : 0.18; pair(f * J(10), at, dur, 'sawtooth', 0.17, { a: 0.012, d: 0.06, s: 0.72, r: k ? 0.22 : 0.06, lp: 2800 }); tone(f / 2, at, dur, 'square', 0.115 * CEREMONY, 0, sfxBus, 0, { a: 0.01, d: 0.05, s: 0.68, r: k ? 0.2 : 0.05, lp: 2200 }); }); sweep(t + 0.16, 0.7, 500, 3200, 0.13 * CEREMONY, 1, sfxBus, 1); break; }
    // a super jackpot (and the Valley collected): scale-locked 2-octave pentatonic run over a sub drop and swell, ending on octave tonic bell (W4-S5-03)
    // (W7-B06-hotfix: a fixed pitch and gain, see RANK)
    case 'superJackpot': { const H = activeHarmony(o), c = CEREMONY * RANK.superJackpot; thunk(t, 52, 0.42 * c); tone(55, t, 1.2, 'sine', 0.24 * c, -20, sfxBus, 0, { a: 0.008, d: 0.15, s: 0.72, r: 0.35 }); sweep(t + 0.1, 1.4, 700, 6000, 0.10 * c, 0.9, sfxBus, 1, { a: 0.25 }); for (let k = 0; k < 10; k++) tone(H.pen(k, 72), t + k * 0.08, 0.22, 'square', 0.075 * c, 0, sfxBus, 1, { a: 0.004, d: 0.05, s: 0.65, r: 0.08, lp: 3800 }); bell(t + 0.8, H.deg(7, 72), 1, 0.15 * RANK.superJackpot); break; }
    // the Valley collected (W6-S5-04): its own cue, in the wizard piece's key. A sub drop and swell, a quick pentatonic pickup, a brass call (tonic,
    // fifth, octave: a doubled sawtooth over a muted one an octave down) whose last note is held, and a long bell and shimmer after it. The Super
    // Collect (the Row made in the Valley) answers the call an octave up and rings a second bell: longer again, more layers again
    case 'valleyCollect': case 'valleySuperCollect': {
      const H = activeHarmony(o), up = name === 'valleySuperCollect', c = CEREMONY * RANK[name];   // a fixed pitch and gain (W7-B06-hotfix, see RANK)
      thunk(t, 50, 0.4 * c);
      tone(H.deg(0, 36), t, 1.5, 'sine', 0.22 * c, -12, sfxBus, 0, { a: 0.01, d: 0.2, s: 0.75, r: 0.5 });
      for (let k = 0; k < 6; k++) tone(H.pen(k, 72), t + k * 0.05, 0.16, 'square', 0.06 * c, 0, sfxBus, 1, { a: 0.004, d: 0.05, s: 0.6, r: 0.06, lp: 3600 });
      [[0, 0.32, 0.16], [4, 0.5, 0.16], [7, 0.68, 0.95]].forEach(([d, at, dur], k) => {
        const f = H.deg(d, 60), last = k === 2;
        pair(f, t + at, dur, 'sawtooth', 0.11 * c, { a: 0.012, d: 0.06, s: 0.75, r: last ? 0.45 : 0.05, lp: 2800 });
        tone(f / 2, t + at, dur, 'sawtooth', 0.06 * c, 0, sfxBus, 0, { a: 0.012, d: 0.06, s: 0.7, r: last ? 0.4 : 0.05, lp: 1800 });
      });
      bell(t + 0.68, H.deg(7, 72), 1.8, 0.14 * c);
      sweep(t + 0.6, 1.6, 900, 6000, 0.08 * c, 0.9, sfxBus, 1, { a: 0.3 });
      if (up) {
        [[4, 1.05, 0.16], [7, 1.23, 0.9]].forEach(([d, at, dur], k) => pair(H.deg(d, 72), t + at, dur, 'sawtooth', 0.085 * c, { a: 0.012, d: 0.06, s: 0.72, r: k ? 0.45 : 0.05, lp: 3200 }));
        bell(t + 1.23, H.deg(11, 72), 1.8, 0.12 * c);
      }
      break;
    }
    case 'spa': [659, 784, 988].forEach((f, k) => tone(f * J(12), t + k * 0.09, 0.2, 'triangle', 0.28 * G(0.4), 0, sfxBus, 1)); break;
    // 143 F Boil (W4-S4-01): Tier-1 steam roar + dry sub punch + rising harmonic shimmer
    case 'boil': thunk(t, 72, 0.44); tone(65, t, 0.45, 'sine', 0.28, -22, sfxBus, 0); sweep(t, 1.0, 900, 4200, 0.32, 1.1, sfxBus, 1, { a: 0.18 }); noise(t, 1.1, 0.17, 1800, 'highpass', 0.7, sfxBus, 1, { a: 0.18 }); for (let k = 0; k < 12; k++) tone(380 + k * 95 + Math.random() * 140, t + k * 0.055, 0.12, 'sine', 0.14, 220, sfxBus, 1); break;
    // Bathhouse Row complete: a slow peal of four bright bells over a light low thump (distinct from modeWon in colour and ring length)
    case 'complete': thunk(t, 100 * J(12), 0.24 * CEREMONY * G(0.4)); [523, 659, 784, 1047].forEach((f, k) => bell(t + k * 0.17, f * J(12), 1.35, 0.24 * G(0.4))); break;
    // a mode won: three quick pickup notes and a held triad locked to the active score's key/scale (W4-S5-03)
    case 'modeWon': { const H = activeHarmony(o); [0, 2, 4].forEach((d, k) => { tone(H.deg(d, 72) * J(12), t + k * 0.075, 0.12, 'square', 0.075 * CEREMONY * G(0.4), 0, sfxBus, 1, { lp: 4200 }); tone(H.deg(d + 7, 72) * J(12), t + k * 0.075, 0.08, 'sine', 0.045 * CEREMONY, 0, sfxBus, 1); }); [7, 4, 2].forEach((d) => tone(H.deg(d, 72) * J(12), t + 0.25, 0.46, 'triangle', 0.11 * CEREMONY * G(0.4), 0, sfxBus, 1, { a: 0.012, d: 0.07, s: 0.65, r: 0.16 })); tone(H.deg(14, 72) * J(12), t + 0.25, 0.36, 'sine', 0.045 * CEREMONY, 0, sfxBus, 1); thunk(t + 0.25, 100 * J(12), 0.2 * CEREMONY); break; }
    // a Vapors mode starts (W6-S5-02): the key-locked brass run (degrees -3, 0, 2, 4) in WF-4 section 4.2's Tier 2 (0.28-0.34 at vol 0.8; it was
    // 0.18, under a flip), the thunk under its first note and a short sub thunk on the tonic under its last (t + 0.36): a thunk's sine body
    // without its 1.2 kHz click, which blurred into the brass and spread the cue's peak twice as wide from one render to the next
    case 'modeStart': { const H = activeHarmony(o); [-3, 0, 2, 4].forEach((d, k) => tone(H.deg(d, 72) * J(12), t + k * 0.12, 0.3, 'sawtooth', 0.12 * G(0.4), 0, sfxBus, 1, { a: 0.012, d: 0.06, s: 0.7, r: 0.12, lp: 3000 })); thunk(t, 60 * J(12), 0.3 * G(0.4)); tone(H.deg(0, 36) * J(12), t + 0.36, 0.14, 'sine', 0.3 * G(0.4), -20, sfxBus, 0, { a: 0.0015 }); break; }
    case 'modeHit': {
      // each mode keeps its own waveform while locking its pentatonic ladder to the active score's key/mode (W4-S5-03)
      const H = activeHarmony(o), mv = MODE_VOICE[o.m] || MODE_VOICE[0], st = Math.max(0, Math.min(7, (o.n || 1) - 1));
      tone(H.pen(st, 72) * J(12), t, 0.12, mv.wave, 0.4 * G(0.6)); tone(H.pen(st + 2, 72) * J(12), t + 0.05, 0.16, mv.wave, 0.32 * G(0.6), 0, sfxBus, 1); break;
    }
    case 'saveOn': tone(520 * J(12), t, 0.16, 'triangle', LV.cue * G(0.6), 520); tone(1568 * J(12), t + 0.12, 0.14, 'sine', LV.cue * 0.6 * G(0.6), 0, sfxBus, 1); break;
    // W4-S4-03: single per-second pip driven from rules.js perTick() so remaining pips cancel immediately on drain/save
    case 'saveEnd': { const f = (o.n === 1 ? 1568 : 1319) * J(10); tone(f, t, 0.07, 'square', LV.cue * 0.80); noise(t, 0.02, 0.08, 4000); break; }
    case 'hurryTick': tone((1100 + 900 * (o.n || 0)) * J(12), t, 0.035, 'square', LV.cue * G(0.6)); noise(t, 0.015, 0.12 * G(0.6), 4000); break;
    case 'countTick': tone((o.n === 1 ? 1568 : 1175) * J(12), t, 0.06, 'square', LV.cue * G(0.6)); if (o.n === 1) tone(2093 * J(12), t + 0.07, 0.09, 'square', LV.cue * 0.8 * G(0.6)); break;
    case 'multUp': { const f = 392 * 2 ** (Math.min(5, o.n || 1) / 4); tone(f * J(12), t, 0.12, 'square', LV.cue * 0.8 * G(0.6)); tone(f * 1.5 * J(12), t + 0.08, 0.16, 'square', LV.cue * 0.7 * G(0.6)); tone(f * 2 * J(12), t + 0.16, 0.22, 'triangle', LV.cue * 0.9 * G(0.6), 0, sfxBus, 1); break; }
    case 'mbEnd': [784, 659, 523, 392].forEach((f, k) => tone(f * J(12), t + k * 0.11, 0.2, 'triangle', LV.cue * 0.8 * G(0.6), 0, sfxBus, 1)); thunk(t + 0.4, 70 * J(12), 0.3 * G(0.6)); break;
    case 'vaporsClear': tone(220 * J(12), t, 0.9, 'sawtooth', LV.cue * 0.52 * G(0.4), -110, sfxBus, 0, { a: 0.02, d: 0.15, s: 0.68, r: 0.3, lp: 2400 }); sweep(t, 0.9, 1600, 300, LV.cue * 0.52 * G(0.4), 1, sfxBus, 1); break;
    case 'lit': (LIT[o.n] || LIT[0]).forEach((f, k) => tone(f * J(12), t + k * 0.09, 0.26, o.n === 2 ? 'sawtooth' : 'triangle', LV.cue * 0.7 * G(0.6), 0, sfxBus, 1)); break;
    case 'skillOn': tone(1760 * J(12), t, 0.07, 'sine', LV.cue * 0.9 * G(0.6)); tone(2349 * J(12), t + 0.09, 0.1, 'sine', LV.cue * 0.7 * G(0.6), 0, sfxBus, 1); break;
    case 'rivalPass': thunk(t, 125 * J(12), 0.4 * G(0.6)); thunk(t + 0.1, 105 * J(12), 0.36 * G(0.6)); break;
    case 'payPts': for (let k = 0; k < (o.n ? 4 : 2); k++) { tone(1319 * J(12), t + k * 0.07, 0.05, 'square', LV.cue * 0.7 * G(0.6)); tone(1760 * J(12), t + k * 0.07 + 0.035, 0.07, 'square', LV.cue * 0.6 * G(0.6), 0, sfxBus, 1); } break;
    case 'payHeat': sweep(t, 0.9, 300, 1800, LV.cue * 0.95 * G(0.4), 1.4, sfxBus, 1, { a: 0.32 }); tone(300 * J(12), t, 0.9, 'triangle', LV.cue * 0.36 * G(0.4), 600, sfxBus, 1, { a: 0.32, d: 0.12, s: 0.72, r: 0.22 }); break;
    case 'modeEnd': { const H = activeHarmony(o), m = MODE_END; [4, 2, 0].forEach((d, k) => { const f = H.deg(d, 60) * J(12), last = k === 2, dur = last ? 0.62 : 0.16; tone(f, t + k * 0.16, dur, 'sawtooth', 0.13 * m * G(0.4), last ? -f * 0.12 : 0, sfxBus, 1, { a: 0.012, d: 0.05, s: 0.7, r: last ? 0.3 : 0.05, lp: last ? 1500 : 2200 }); tone(f / 2, t + k * 0.16, dur, 'triangle', 0.09 * m * G(0.4), last ? -f * 0.06 : 0, sfxBus, 0, { a: 0.01, r: last ? 0.3 : 0.05 }); }); thunk(t + 0.32, 80 * J(12), 0.22 * m * G(0.4)); break; }
    case 'hurry': for (let k = 0; k < 6; k++) tone((k % 2 ? 880 : 660) * J(12), t + k * 0.1, 0.09, 'square', 0.26 * G(0.4), 0, sfxBus, 0, { lp: 3200 }); break;
    case 'towerUp': [392, 494, 587, 784].forEach((f, k) => tone(f * J(12), t + k * 0.08, 0.2, 'triangle', 0.25 * G(0.4), 0, sfxBus, 1)); break;
    case 'lock': thunk(t, 70 * J(12), 0.4 * G(0.4)); [262, 392, 523].forEach((f, k) => tone(f * J(12), t + 0.1 + k * 0.1, 0.25, 'sawtooth', 0.07 * G(0.4), 0, sfxBus, 1, { a: 0.01, d: 0.06, s: 0.68, r: 0.12, lp: 2800 })); break;
    // multiball: a rising swoosh into a key-locked triad arpeggio (E minor over multiball, D minor over wizard, C major fallback; W4-S5-03)
    case 'multiball': { const H = activeHarmony(o), lo = H.deg(0, 48), c = CEREMONY * MULTIBALL_TRIM; tone(lo * J(12), t, 0.50, 'sawtooth', 0.11 * c * G(0.4), lo * 2, sfxBus, 1, { a: 0.22, lp: 2600 }); sweep(t, 0.50, 300, 3000, 0.14 * c, 1, sfxBus, 1, { a: 0.20 }); thunk(t + 0.52, 70 * J(12), 0.50 * c * G(0.4)); [0, 2, 4, 7].forEach((d, k) => tone(H.deg(d, 60) * J(12), t + 0.55 + k * 0.07, 0.3, 'sawtooth', 0.105 * c * G(0.4), 0, sfxBus, 1, { a: 0.014, d: 0.06, s: 0.7, r: 0.14, lp: 3200 })); break; }
    // the wizard (the Valley of the Vapors): a deep sub drop and a long swell, a dark detuned chord, two bells above
    case 'wizard': { const jr = J(12), w = WIZARD_TRIM; thunk(t, 50 * jr, 0.36 * w * CEREMONY * G(0.4)); tone(49 * jr, t, 1.6, 'sine', 0.23 * w * CEREMONY * G(0.4), -10, sfxBus, 0, { a: 0.012, d: 0.2, s: 0.75, r: 0.5 }); sweep(t, 1.6, 400, 5000, 0.11 * w * CEREMONY, 0.8, sfxBus, 1, { a: 0.38 }); [147, 175, 220].forEach((f) => pair(f * J(12), t + 0.2, 1.3, 'sawtooth', 0.068 * w, { a: 0.35, d: 0.18, s: 0.72, r: 0.45, lp: 2200 })); bell(t + 0.9, 587 * J(12), 1.2, 0.15 * w); bell(t + 1.1, 698 * J(12), 1.2, 0.13 * w); break; }
    case 'reels': for (let k = 0; k < 14; k++) tone((900 + (k % 3) * 120) * J(12), t + k * 0.05, 0.03, 'square', 0.05 * G(0.4)); thunk(t + 0.5, 120 * J(12), 0.2); thunk(t + 0.75, 120 * J(12), 0.2); thunk(t + 1.0, 120 * J(12), 0.2); break;
    // an extra ball: four bright bells quickly up, and a rising shimmer
    case 'extraBall': sweep(t, 0.5, 1500, 6500, 0.12 * CEREMONY, 1, sfxBus, 1, { a: 0.18 }); [1047, 1319, 1568, 2093].forEach((f, k) => bell(t + k * 0.09, f * J(12), 0.9, 0.22 * G(0.4))); break;
    // the ball saved (the Shoot Again lamp): a short two-note ready call
    case 'shootAgain': tone(784 * J(12), t, 0.1, 'triangle', 0.2 * G(0.4), 0, sfxBus, 1); tone(1047 * J(12), t + 0.1, 0.28, 'triangle', 0.22 * G(0.4), 0, sfxBus, 1); tone(2093 * J(12), t + 0.1, 0.2, 'sine', 0.05 * G(0.4), 0, sfxBus, 1); break;
    case 'combo': { const H = activeHarmony(o), st = Math.max(0, Math.min(7, (o.n || 1) - 1)); tone(H.pen(2 + st, 72) * J(50), t, 0.1, 'square', 0.21 * G(0.6)); tone(H.pen(4 + st, 72) * J(50), t + 0.07, 0.15, 'square', 0.21 * G(0.6)); break; }   // each link climbs the active score's pentatonic scale (S5-15 / W4-S5-03)
    case 'bonus': for (let k = 0; k < 10; k++) tone(440 + k * 44, t + k * 0.12, 0.06, 'square', 0.055, 0, sfxBus, 0, { a: 0.005, lp: 3600 }); break;   // kept deterministic for CL-01 / S5-14
    // tilted NO BONUS power-down groan (W4-S4-01: replaces ascending bonus arpeggio on rules.js tilted drain)
    case 'noBonus': thunk(t, 78 * J(12), 0.31 * G(0.4)); tone(185 * J(12), t, 0.65, 'sawtooth', 0.26 * G(0.4), -125, sfxBus, 0, { a: 0.006, d: 0.12, s: 0.65, r: 0.22, lp: 1800 }); tone(92 * J(12), t + 0.04, 0.7, 'triangle', 0.19 * G(0.4), -50); break;
    // the end-of-ball count (S5-16): a tick for each part of the bonus as the display shows it, climbing the ladder, and a hit for the multiplier (o.n is the step, or the multiplier)
    case 'bonusTick': tone(523 * LADDER_RATIO(o.n) * J(), t, 0.1, 'square', LV.cue * 0.5); tone(1047 * LADDER_RATIO(o.n) * J(), t + 0.02, 0.08, 'triangle', LV.cue * 0.3, 0, sfxBus, 1); noise(t, 0.015, 0.08, 4000); break;
    case 'bonusX': { const f = 392 * 2 ** (Math.min(5, o.n || 1) / 4); thunk(t, 90 * J(12), 0.25 * G(0.4)); tone(f * J(12), t, 0.18, 'triangle', LV.cue * 0.8 * G(0.4), 0, sfxBus, 1); tone(f * 1.5 * J(12), t + 0.07, 0.3, 'triangle', LV.cue * 0.7 * G(0.4), 0, sfxBus, 1); break; }
    // layered woody cabinet-thud nudge (W4-S4-01): 95 -> 48 Hz body + 350 Hz bandpass knock + crisp cabinet transient
    case 'nudge': tone(95 * jf(), t, 0.11, 'sine', 0.52 * jg(), -47, sfxBus, 0, { a: 0.0015 }); noise(t, 0.07, 0.54 * jg(), 350 * jf(), 'bandpass', 1.2); noise(t, 0.025, 0.30 * jg(), 900 * jf(), 'bandpass', 1.4); break;
    case 'warning': [0, 0.28].forEach((dt) => { thunk(t + dt, 110 * J(12), 0.19 * G(0.4)); tone(220 * J(12), t + dt, 0.22, 'square', 0.20 * G(0.4), 0, sfxBus, 0, { a: 0.004, d: 0.05, s: 0.75, r: 0.06, lp: 2400 }); }); break;
    case 'tilt': thunk(t, 68 * J(12), 0.28 * G(0.4)); tone(130 * J(12), t, 1.2, 'sawtooth', 0.21 * G(0.4), -75, sfxBus, 0, { a: 0.004, d: 0.14, s: 0.65, r: 0.4, lp: 1800 }); tone(65 * J(12), t, 1.1, 'triangle', 0.15 * G(0.4), -28); break;
    case 'start': [262, 330, 392, 523, 392, 523].forEach((f, k) => tone(f * J(12), t + k * 0.09, 0.2, 'triangle', 0.13 * G(0.4), 0, sfxBus, 1)); break;
    case 'gameOver': { const H = activeHarmony(o); [4, 3, 2, 0].forEach((d, k) => tone(H.deg(d, 60) * J(12), t + k * 0.22, 0.4, 'triangle', 0.12 * G(0.4), 0, sfxBus, 1)); break; }
    // W4-S4-09: Oaklawn post-call bugle triggered once on Derby Day start (replaces random 16-30 s ambient spot)
    case 'derbyBugle':
      [[440, 0, 0.12], [587, 0.13, 0.12], [740, 0.26, 0.14], [880, 0.41, 0.18], [740, 0.60, 0.11], [880, 0.72, 0.36]].forEach(([f, at, d]) => {
        pair(f * J(10), t + at, d, 'sawtooth', 0.115 * G(0.6), { a: 0.012, d: 0.04, s: 0.78, r: Math.min(0.12, d * 0.35), lp: 2400 });
        tone((f / 2) * J(10), t + at, d, 'triangle', 0.075 * G(0.6), 0, sfxBus, 1, { a: 0.01 });
      });
      break;
    // W4-S4-09: brief celebratory brass/bell tag in F major over results ballad on Match win or New Personal Best
    case 'celebrateTag':
      [[523, 0.35, 0.14], [698, 0.50, 0.14], [880, 0.65, 0.18], [1047, 0.84, 0.55]].forEach(([f, at, d], k) => {
        pair(f * J(10), t + at, d, 'sawtooth', (k === 3 ? 0.088 : 0.068) * G(0.6), { a: 0.014, d: 0.05, s: 0.74, r: k === 3 ? 0.22 : 0.06, lp: 2600 });
        if (k >= 2) bell(t + at, f * (k === 3 ? 1 : 2) * J(10), k === 3 ? 0.85 : 0.45, (k === 3 ? 0.14 : 0.08) * G(0.6));
      });
      break;
    // a goal reached: a bright three-note rise with a bell body underneath, a little different each time (W4-S4-01: routine/secondary ~0.26)
    case 'achieve': { const a = LV.cue * ACHIEVE_TRIM; [784, 988, 1319].forEach((f, k) => { tone(f * J(10), t + k * 0.1, 0.34, 'triangle', a * 0.46, 0, sfxBus, 1); tone(f * 2 * J(10), t + k * 0.1, 0.2, 'sine', a * 0.17, 0, sfxBus, 1); }); tone(392 * J(10), t, 0.5, 'sine', a * 0.29); break; }
    // W4-S4-03: dedicated non-vocal gameplay cues (CD-WF0-08: zero speech)
    case 'valleyHit': {
      const n = Math.max(1, Math.min(8, o.n || 1)), r = LADDER_RATIO(n - 1), k = VALLEY_HIT.gain * (1 + VALLEY_HIT.step * (n - 1));
      thunk(t, 120 * J(12), 0.22 * k * G(0.4));
      tone(440 * r * J(12), t, 0.16, 'triangle', 0.26 * k * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      tone(660 * r * J(12), t + 0.045, 0.2, 'sine', 0.19 * k * G(0.4), 0, sfxBus, 1, { a: 0.003 });
      if (n >= 4) tone(880 * r * J(12), t + 0.09, 0.22, 'sine', 0.1 * k * G(0.4), 0, sfxBus, 1, { a: 0.003 });
      if (n >= 7) bell(t + 0.12, 1320 * r * J(12), 0.45, 0.07 * k);
      break;
    }
    case 'valleyReady':
      [587, 880, 1175, 1760].forEach((f, k) => bell(t + k * 0.075, f * J(10), 0.55, 0.18));
      sweep(t, 0.35, 1400, 4800, 0.09, 1.3, sfxBus, 1, { a: 0.08 });
      break;
    case 'jpLit': {
      const notes = o.n ? [659, 880, 1047, 1319] : [523, 659, 1047];
      notes.forEach((f, k) => {
        tone(f * J(10), t + k * 0.07, 0.22, 'triangle', 0.23 * G(0.8), 0, sfxBus, 1, { a: 0.003 });
        tone(f * 2 * J(10), t + k * 0.07, 0.14, 'sine', 0.09 * G(0.8), 0, sfxBus, 1);
      });
      break;
    }
    case 'wrongSide':
      tone(285 * J(12), t, 0.12, 'sawtooth', 0.23 * G(0.8), -55, sfxBus, 0, { a: 0.003, lp: 2000 });
      tone(215 * J(12), t + 0.11, 0.16, 'square', 0.20 * G(0.8), -45, sfxBus, 0, { a: 0.003, lp: 1800 });
      break;
    case 'tiltClick':
      noise(t, 0.018, 0.22 * jg(), 2200 * jf(), 'bandpass', 2.0);
      tone(140 * jf(), t, 0.025, 'sine', 0.16 * jg(), -35, sfxBus, 0, { a: 0.0015 });
      break;
    case 'ballSearch':
      [0, 0.085, 0.17].forEach((dt, k) => {
        thunk(t + dt, (92 + k * 14) * jf(), 0.20 * G(0.8));
        noise(t + dt, 0.02, 0.12 * G(0.8), (2800 + k * 300) * jf(), 'bandpass', 1.6);
      });
      break;
    case 'boilCool':
      sweep(t, 0.65, 3200, 620, 0.24 * G(0.8), 1.4, sfxBus, 1, { a: 0.06, d: 0.18, s: 0.55, r: 0.28 });
      tone(220 * J(10), t + 0.04, 0.55, 'sine', 0.10 * G(0.8), -90, sfxBus, 1, { a: 0.06 });
      break;
    case 'kickback':
      thunk(t, 105 * jf(), 0.52 * jg());
      noise(t, 0.03, 0.32 * jg(), 3200 * jf(), 'bandpass', 1.4);
      tone(494 * J(12), t + 0.015, 0.11, 'square', 0.20 * G(0.8), 240, sfxBus, 1, { a: 0.002, lp: 3200 });
      tone(988 * J(12), t + 0.07, 0.18, 'triangle', 0.27 * G(0.8), 0, sfxBus, 1, { a: 0.002 });
      break;
    case 'soakStep': {
      const f = 520 * (1 + (o.n || 0) * 0.045) * J(10);
      tone(f, t, 0.055, 'sine', 0.14 * G(0.8), 90, sfxBus, 1, { a: 0.002 });
      tone(f * 2, t, 0.03, 'triangle', 0.05 * G(0.8), 0, sfxBus, 0, { a: 0.0015 });
      break;
    }
    case 'bandTick':
      tone(1480 * J(10), t, 0.045, 'triangle', 0.14 * G(0.8), 0, sfxBus, 1, { a: 0.0015 });
      tone(2960 * J(10), t, 0.025, 'sine', 0.07 * G(0.8), 0, sfxBus, 0, { a: 0.0015 });
      noise(t, 0.012, 0.07 * G(0.8), 4200 * J(12), 'highpass', 0.9);
      break;
    case 'knocker':
      tone(135 * jf(), t, 0.085, 'sine', 0.46 * jg(), -78, sfxBus, 0, { a: 0.0015 });
      noise(t, 0.055, 0.46 * jg(), 760 * jf(), 'bandpass', 1.1, sfxBus, 1);
      noise(t, 0.022, 0.34 * jg(), 2800 * jf(), 'bandpass', 1.6, sfxBus, 1);
      tone(420 * jf(), t, 0.032, 'triangle', 0.19 * jg(), -220, sfxBus, 0, { a: 0.0015 });
      break;
    case 'laneTick': {
      const f = (1650 + (o.n || 0) * 180) * J(12);
      tone(f, t, 0.032, 'triangle', 0.16 * G(0.6), 140, sfxBus, 1, { a: 0.0015 });
      noise(t, 0.012, 0.11 * G(0.6), 3800 * J(12), 'bandpass', 1.8);
      break;
    }
    // W4-S5-01: cohesive Bathhouse Brass-Detent & Glass-Chime UI audio family with J(15) jitter and subtle room reverb
    case 'ui':
      noise(t, 0.012, 0.055 * G(0.4), 2900 * J(15), 'bandpass', 2.2);
      tone(340 * J(15), t, 0.028, 'triangle', 0.055 * G(0.4), -120, sfxBus, 0, { a: 0.0015 });
      tone(1047 * J(15), t + 0.004, 0.09, 'sine', 0.085 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      tone(2094 * J(15), t + 0.004, 0.045, 'sine', 0.028 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      break;
    case 'uiBack':
      noise(t, 0.012, 0.045 * G(0.4), 2100 * J(15), 'bandpass', 2.0);
      tone(659 * J(15), t, 0.055, 'sine', 0.075 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      tone(523 * J(15), t + 0.032, 0.085, 'sine', 0.08 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      break;
    case 'uiStep':
      noise(t, 0.01, 0.045 * G(0.4), 3400 * J(15), 'bandpass', 2.4);
      tone(1319 * J(15), t + 0.002, 0.052, 'sine', 0.068 * G(0.4), 0, sfxBus, 1, { a: 0.0015 });
      tone(2637 * J(15), t + 0.002, 0.025, 'sine', 0.02 * G(0.4), 0, sfxBus, 1, { a: 0.0015 });
      break;
    case 'uiFocus':
      noise(t, 0.008, 0.022 * G(0.4), 2400 * J(15), 'bandpass', 2.2);
      tone(740 * J(15), t, 0.032, 'sine', 0.032 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      break;
    case 'uiWarn':
      noise(t, 0.014, 0.05 * G(0.4), 1900 * J(15), 'bandpass', 1.8);
      [0, 0.062].forEach((dt, k) => {
        tone((k ? 466 : 330) * J(15), t + dt, 0.09, 'triangle', 0.095 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
        tone((k ? 932 : 659) * J(15), t + dt, 0.06, 'sine', 0.045 * G(0.4), 0, sfxBus, 1, { a: 0.002 });
      });
      break;
  }
}

// ------------------------------------------------------------------------------------------------- music
// startMusic(name, mode): name is a piece in SCORES; the ambience follows it (a mode asks for its own bed).
// A switch that is off plays nothing: no node is made for a muted bus or a suspended context (W4-P-N04).
let pendingMusic = null;
function flushPendingMusic() {
  if (!pendingMusic || !audio.ctx || !audio.kit) return;
  if ((audio.ctx.state && audio.ctx.state !== 'running') || audio.muted || audio.hold || audio.paused) return;
  const { name, mode, opt } = pendingMusic;
  pendingMusic = null;
  startMusic(name, mode, opt);
}
export function startMusic(name, mode = null, opt = false) {
  audio.scene = name; audio.mode = mode;
  const o = opt && typeof opt === 'object' ? { now: !!opt.now, fade: opt.fade ?? 1.6, quantize: opt.quantize || 'bar' } : { now: !!opt, fade: 1.6, quantize: 'bar' };
  if (audio.ctx) rideScene(ride, name === 'wizard', audio.ctx.currentTime);
  const k = audio.kit;
  if (!k || !audio.ctx) { pendingMusic = { name, mode, opt: o }; return; }
  const piece = scoreFor(name, mode);
  const ambKey = mode && AMBIENCE_FOR[name + ':' + mode] ? name + ':' + mode : name;
  const amb = AMBIENCE_FOR[ambKey];
  const ready = (!audio.ctx.state || audio.ctx.state === 'running') && !audio.muted && !audio.hold && !audio.paused;
  if (!ready) {
    pendingMusic = { name, mode, opt: o };
    if (!musicOn() || !piece) k.music.stop(1);
    if (!ambOn() || !SCENES[amb]) k.amb.stop(1.5);
    if (!k.music.score && !k.amb.scene) k.stop();
    return;
  }
  pendingMusic = null;
  if (musicOn() && piece) k.music.play(piece, { fade: o.fade, now: o.now, quantize: o.quantize }); else k.music.stop(1);
  if (ambOn() && SCENES[amb]) k.amb.play(SCENES[amb], { fade: o.now ? Math.min(1.2, Math.max(0.6, o.fade * 1.5)) : 2.5 }); else k.amb.stop(1.5);
  if (k.music.score || k.amb.scene) { k.scheduleUntil(audio.ctx.currentTime + 0.25); k.start(); } else k.stop();   // first bar scheduled now; k.stop() keeps sweep alive until dead[] drains (W6-P-N04)
}
export function stopMusic() { pendingMusic = null; audio.scene = null; audio.mode = null; if (audio.ctx) rideScene(ride, false, audio.ctx.currentTime); if (audio.kit) { if (audio.kit.music.clearDuck) audio.kit.music.clearDuck(); audio.kit.music.stop(1); audio.kit.amb.stop(1.5); audio.kit.stop(); } }
export function resetMusic() { if (audio.kit && audio.kit.music.clearMem) audio.kit.music.clearMem(); }
// state the music follows: 0 (a quiet table) to 1 (hurry-up, last seconds, the wizard): the rhythm section and lead lift
export function musicIntensity(x) { audio.intensity = x; if (audio.kit) audio.kit.music.intensity(x); }
// W4-S5-01 / W4-S4-02 / CD-WF4-08: softly duck active music with an independently releasable tag (e.g. 'bonus')
export function duckMusic(db = 6, ms = 2600, name = 'bonus') {
  if (!audio.ctx || audio.hold || audio.paused || audio.muted || !audio.kit) return;
  audio.kit.music.duck(db, ms, audio.ctx.currentTime, name);
  audio.lastDuck = { name, db, ms };
}
export function unduckMusic(name = null) {
  if (!audio.ctx || !audio.kit) return;
  const has = name ? ((audio.kit.music.hasDuck && audio.kit.music.hasDuck(name)) || (audio.lastDuck && audio.lastDuck.name === name)) : true;
  if (name && !has) return;
  if (audio.hold || audio.paused || audio.muted) {
    if (audio.kit.music.clearDuck) audio.kit.music.clearDuck(name);
    if (name && audio.lastDuck && audio.lastDuck.name === name) audio.lastDuck = null;
    return;
  }
  audio.kit.music.duck(0, 50, audio.ctx.currentTime, name);
  if (name && audio.lastDuck && audio.lastDuck.name === name) audio.lastDuck = null;
}
// a quantity the ambience follows (steam from the spring temperature, the crowd from the race), 0..1
export function ambienceParam(name, v) { v = Math.max(0, Math.min(1, v)); audio.params[name] = +v.toFixed(3); if (audio.kit) audio.kit.amb.set(name, v); }

// ------------------------------------------------------------------------------------------------- test hooks
// what is playing, for the tests: the piece and bed by name, the levels the buses were told, and the bars scheduled so far
export function audioNow() {
  const k = audio.kit, name = (table, v) => Object.keys(table).find((n) => table[n] === v) || null;
  const modeKey = k ? name(MODE_SCORES, k.music.score) : null;
  const mbKey = k ? name(MB_SCORES, k.music.score) : null;
  const musicKey = k ? (name(SCORES, k.music.score) || (modeKey ? 'mode' : mbKey ? 'multiball' : null)) : null;
  const musicTrack = k ? (name(SCORES, k.music.score) || (modeKey ? 'mode:' + modeKey : mbKey ? 'multiball:' + mbKey : null)) : null;
  const info = k ? k.music.info() : null;
  return {
    scene: audio.scene, mode: audio.mode, intensity: audio.intensity, held: !!(k && k.held),
    music: musicKey, musicTrack, ambience: k ? name(SCENES, k.amb.scene) : null,
    musicLevel: musicLevel(), sfxLevel: sfxLevel(), masterLevel: masterLevel(), muted: audio.muted, ambienceLevel: ambLevel(),
    ambienceParams: { ...audio.params },
    bars: info ? info.bars : 0, memKeys: info ? info.memKeys : 0, memResets: info ? info.memResets : 0,
    deadCount: k ? k.deadCount : 0, kitRunning: !!(k && k.running),
    duck: k && k.music.duckState ? k.music.duckState() : null,
    musicAt: info ? info.at : null, musicNext: info ? info.next : null, musicFade: info ? info.fade : null, musicBarDur: info ? info.barDur : null, barLog: info ? info.barLog : [], clock: audio.ctx ? audio.ctx.currentTime : null,   // when the piece starts, where its next bar starts, fade, bar duration, per-bar log, and the audio clock
  };
}
// cues: every sfx cue the game ships, read off synth()'s own cases (the build drops the space after case) so the list cannot drift from it (ruling 86; the full-volume sweep, W6-S5-04, renders each)
export function audioList() { return { music: Object.keys(SCORES), ambience: Object.keys(SCENES), cues: [...new Set([...synth.toString().matchAll(/case\s*'(\w+)'/g)].map((m) => m[1]))] }; }
// Renders one piece or scene by itself at the level the game ships (default volume, the same compressor) on an
// OfflineAudioContext and measures it. It never touches the live audio or the settings.
// vol is the master volume to render at (CL-01); it defaults to the one the game starts with.
export function audioRender(name, seconds = 60, wav = false, intensity = 0, vol = DEFAULT_VOLUME) {
  const music = SCORES[name]
    || (typeof name === 'string' && name.startsWith('mode:') ? MODE_SCORES[name.slice(5)] : null)
    || (typeof name === 'string' && name.startsWith('multiball:') ? MB_SCORES[name.slice(10)] : null);
  const scene = SCENES[name];
  if (!music && !scene) return Promise.reject(new Error('unknown piece: ' + name));
  return measureAudio((oc, dest) => {
    const m = masterChain(oc, dest, vol);
    const kit = makeAudioKit(oc, m, { seed: 7, music: MUSIC_LEVEL, ambience: AMBIENCE_LEVEL });
    if (music) { kit.music.intensity(intensity); kit.music.play(music, { at: 0, fade: 0.02 }); }
    else { kit.amb.set('steam', intensity); kit.amb.set('crowd', intensity); kit.amb.play(scene, { at: 0, fade: 0.02 }); }
    kit.scheduleUntil(seconds);
    return () => (music ? { ...kit.music.info(), formSeconds: +(kit.music.info().formBars * 240 / music.bpm).toFixed(1) } : null);
  }, seconds, { wav });
}

// ------------------------------------------------------------------------------------------------- ball foley
// One voice under the whole game that follows the balls: a lowpassed noise that opens with the speed of the fastest ball on
// the playfield, a bandpass rumble while a ball climbs a ramp and a brighter rattle on the wire rail. Gains are the peak at
// full speed; ROLL.speed is the speed (mm/s) that counts as full. makeRoll builds it on any context so a test can render it.
export const ROLL = { gain: 0.06, ramp: 0.14, wire: 0.2, speed: 2400 };
const LAYER_RAMP = 2, LAYER_WIRE = 4;   // sim/physics.js LAYER (the field layer is 1)
function makeRoll(c, out) {
  const n = c.sampleRate * 3, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  let last = 0; for (let i = 0; i < n; i++) { last = (last + 0.06 * (Math.random() * 2 - 1)) / 1.06; d[i] = last * 7; }   // brown-ish, so a loop of three seconds is not heard
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
  const pan = c.createStereoPanner ? c.createStereoPanner() : null;
  const end = pan ? pan.connect(out) && pan : out;
  const chain = (type, f, q) => { const fl = c.createBiquadFilter(), g = c.createGain(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; src.connect(fl).connect(g).connect(end); return { fl, g }; };
  const field = chain('lowpass', 200, 0.7), track = chain('bandpass', 500, 1.5);
  src.start(0, Math.random() * 2);
  const ease = (p, v, at) => { p.setTargetAtTime(v, at, 0.05); };
  return {
    // fs: field speed, ts: track speed (mm/s, 0 for none), layer of the ball on the track, pan -0.7..0.7
    set(fs, ts, layer, p, at = c.currentTime) {
      const f = Math.min(1, fs / ROLL.speed), r = Math.min(1, ts / ROLL.speed);
      ease(field.g.gain, fs > 40 ? ROLL.gain * Math.pow(f, 1.3) : 0, at); ease(field.fl.frequency, 180 + 1700 * f, at);
      const wire = layer === LAYER_WIRE;
      ease(track.g.gain, ts > 40 ? (wire ? ROLL.wire : ROLL.ramp) * (0.4 + 0.6 * r) : 0, at);
      ease(track.fl.frequency, wire ? 1600 + 1400 * r : 350 + 900 * r, at); ease(track.fl.Q, wire ? 4 : 1.5, at);
      if (pan) ease(pan.pan, p, at);
    },
    stop() { try { src.stop(); } catch { /* already stopped */ } },
  };
}

// balls: the sim's balls { x, vx, vy, layer, held }; width: the table's width; on: false silences it (paused, demo, no game).
// Speed-weighted average pan across active field balls in multiball; preserves previous pan when idle (W6-S5-05 / wf-4 §4.2).
export function setRoll(balls, width, on) {
  if (!audio.ctx || !sfxBus) return;
  try {
    const active = on && audio.on && !audio.hold && !audio.paused && !audio.muted && (!audio.ctx.state || audio.ctx.state === 'running');
    let fs = 0, fx = 0, fSumX = 0, fSumW = 0, ts = 0, tx = 0, tl = 0;
    if (active) {
      for (const b of balls) {
        if (b.held) continue;
        const sp = Math.hypot(b.vx, b.vy);
        if (b.layer === LAYER_RAMP || b.layer === LAYER_WIRE) { if (sp > ts) { ts = sp; tx = b.x; tl = b.layer; } }
        else { if (sp > fs) fs = sp; if (sp > 40) { fSumX += b.x * sp; fSumW += sp; } }
      }
      if (fSumW > 0) fx = fSumX / fSumW;
    }
    const hasMotion = ts > 40 || fs > 40;
    const x = ts > fs ? tx : fx;
    const pan = hasMotion ? Math.max(-0.7, Math.min(0.7, (x / width) * 2 - 1)) : audio.roll.pan;
    if (!roll && active) roll = makeRoll(audio.ctx, sfxBus);
    if (roll) roll.set(fs, ts, tl, pan);
    audio.roll = { n: audio.roll.n + 1, fs: Math.round(fs), ts: Math.round(ts), layer: tl, pan: +pan.toFixed(2) };   // what the voice was last told (the tests read it)
  } catch { /* audio is optional */ }
}

// ------------------------------------------------------------------------------------------------- plunger charge (S5-20)
// A low tone that rises while the plunger is held back, so the strength of the launch can be heard as well as seen: a sine and a
// quieter triangle an octave above it (so a phone speaker has something to play). CHARGE.gain is its peak at a full pull, before the
// effects bus; lo and hi are the pitch (Hz) at no pull and a full one.
export const CHARGE = { gain: 0.1, lo: 70, hi: 230 };
const chargeHz = (p) => CHARGE.lo + (CHARGE.hi - CHARGE.lo) * Math.pow(p, 1.3);
let charge = null, chargeInBand = false;
function makeCharge(c, out) {
  const o1 = c.createOscillator(), o2 = c.createOscillator(), g1 = c.createGain(), g2 = c.createGain();
  o1.type = 'sine'; o2.type = 'triangle'; g1.gain.value = 0; g2.gain.value = 0;
  o1.connect(g1).connect(out); o2.connect(g2).connect(out);
  o1.start(); o2.start();
  return {
    // p: how far the plunger is drawn back, 0 to 1 (0 is silent)
    set(p, at = c.currentTime) {
      const f = chargeHz(p);
      o1.frequency.setTargetAtTime(f, at, 0.03); o2.frequency.setTargetAtTime(f * 2, at, 0.03);
      g1.gain.setTargetAtTime(p > 0.01 ? CHARGE.gain * (0.4 + 0.6 * p) : 0, at, 0.03); g2.gain.setTargetAtTime(p > 0.01 ? CHARGE.gain * 0.35 * p : 0, at, 0.03);
    },
  };
}
// p: the pull (0..1); on: false silences it (not holding, paused, demo, no game); band: optional [lo, hi] lit SKILL_LANES range (W4-S4-03).
export function setCharge(p, on, band = null) {
  if (!audio.ctx || !sfxBus) return;
  try {
    const active = on && audio.on && !audio.hold && !audio.paused && !audio.muted && (!audio.ctx.state || audio.ctx.state === 'running');
    const q = active ? Math.max(0, Math.min(1, p)) : 0;
    const inBand = !!(active && band && q >= band[0] && q <= band[1]);
    if (inBand && !chargeInBand) sfx('bandTick', 1, 0.7);
    chargeInBand = inBand;
    if (!charge) { if (!q) return; charge = makeCharge(audio.ctx, sfxBus); }
    charge.set(q);
    audio.charge = { n: audio.charge.n + 1, p: +q.toFixed(3), hz: q ? Math.round(chargeHz(q)) : 0, inBand };
  } catch { /* audio is optional */ }
}
// the charge tone over a scripted pull (0 to full over the first half, held, then let go), for a test
export function chargeRender(seconds = 4, wav = false) {
  return measureAudio((oc, dest) => {
    const { bus } = offlineChain(oc, dest), v = makeCharge(oc, bus), n = 40;
    for (let i = 0; i <= n; i++) v.set(Math.min(1, (i / n) * 1.6), (seconds * 0.6 * i) / n);
    v.set(0, seconds * 0.8);
    return null;
  }, seconds, { wav });
}

// ------------------------------------------------------------------------------------------------- test hooks for cues
// Renders one cue (or the roll voice) by itself through the same chain the game ships (sfx bus 0.9, default volume 0.8,
// the same compressor), on an OfflineAudioContext. It never touches the live audio or the settings.
function offlineChain(oc, dest, vol = DEFAULT_VOLUME, sfxVol = 1) {
  const m = masterChain(oc, dest, vol);
  const bus = oc.createGain(); bus.gain.value = SFX_LEVEL * sfxVol; bus.connect(m);
  return { m, bus };
}
// vol: the master volume to render at (CL-01: 1 is the slider at its maximum). under: the name of a piece of music to play, at full
// intensity with its ambience bed, underneath the cue (the busiest moment of the game); with: more cues struck at the same moment.
// starts: the piece the strike starts, as play does it (ruling 91b, the Valley's start: sfx ducks the music bus by each struck cue's DUCK, then
// startMusic(starts, null, { now: true, fade }) swaps the scene's contact ride, fades `under` out and the new piece and its bed in from the strike).
function resolveTrack(spec) {
  if (typeof spec !== 'string') return null;
  if (spec.startsWith('mode:')) { const mode = spec.slice(5), score = MODE_SCORES[mode]; return score ? { scene: 'mode', mode, score, bed: AMBIENCE_FOR[spec] || AMBIENCE_FOR.mode } : null; }
  if (spec.startsWith('multiball:')) { const mode = spec.slice(10), score = MB_SCORES[mode]; return score ? { scene: 'multiball', mode, score, bed: AMBIENCE_FOR.multiball } : null; }
  return SCORES[spec] ? { scene: spec, mode: null, score: SCORES[spec], bed: AMBIENCE_FOR[spec] || null } : null;
}
export function cueRender(name, { v = 1, pan = 0, y = null, n = 0, m = 0, seconds = 2.5, wav = false, vol = DEFAULT_VOLUME, sfxVol = 1, under = null, underIntensity = null, underParams = null, with: also = [], demo = false, kind, starts = null, startIntensity = null, startParams = null, at: strikeAt = null, seed = 7, fade = 0.6, quantize = null, duck = null } = {}) {
  return measureAudio((oc, dest) => {
    const { m: mg, bus } = offlineChain(oc, dest, vol, sfxVol);
    const keep = [cx, sfxBus, verb, noiseBuf, dst];
    let kit = null;
    try {
      cx = oc; sfxBus = bus; dst = bus;
      verb = makeVerb(oc, bus);
      noiseBuf = oc.createBuffer(1, oc.sampleRate, oc.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      dst = route(bus, demo, pan, y);
      let at = strikeAt != null ? Math.max(0.05, +strikeAt) : 0.05;
      const uTrk = resolveTrack(under), sTrk = resolveTrack(starts);
      if (uTrk) {
        if (strikeAt == null) at = 2;
        kit = makeAudioKit(oc, mg, { seed, music: MUSIC_LEVEL, ambience: AMBIENCE_LEVEL });
        kit.music.intensity(underIntensity != null ? underIntensity : 1);
        if (underParams) for (const [pk, pv] of Object.entries(underParams)) kit.amb.set(pk, pv, 0.01, 0);
        kit.music.play(uTrk.score, { at: 0, fade: 0.02 });
        const bed = uTrk.bed && SCENES[uTrk.bed]; if (bed) kit.amb.play(bed, { at: 0, fade: 0.02 });
        kit.scheduleUntil(sTrk ? at + 0.25 : seconds);   // a piece that is swapped at the strike was scheduled 0.25 s ahead, as play does
        renderScore = uTrk.score;
      }
      // as in play (sfx): the cues go through this render's own contact ride (rideRoute), in the order given; a `with` entry [name, dt] is struck dt s later
      const keepR = ride; ride = makeRide(oc, bus, under === 'wizard');
      const doDuck = duck != null ? !!duck : !!starts;
      try {
        const strikes = [[name, 0], ...also.map((c) => (Array.isArray(c) ? [c[0], +c[1] || 0] : [c, 0]))].map(([c, dt], i) => [c, at + Math.max(0, dt), i]).sort((p, q) => p[1] - q[1] || p[2] - q[2]);
        for (const [cue, t] of strikes) { const dk = DUCK[cue]; if (doDuck && kit && dk && !demo) kit.music.duck(dk[0], dk[1], t); dst = route(demo ? bus : rideRoute(cue, t, bus), demo, pan, y); synth(cue, Math.max(0.15, Math.min(1, v)), t, { n, m, kind }); }
        if (sTrk && kit) {   // W4-S5-01: apply destination intensity & bed params before starting starts (matching live routeCues order)
          const destInt = startIntensity != null ? startIntensity : (ENTRY_INTENSITY[sTrk.scene] ?? 1);
          kit.music.intensity(destInt);
          if (startParams) for (const [pk, pv] of Object.entries(startParams)) kit.amb.set(pk, pv, 0.01, at);
          rideScene(ride, sTrk.scene === 'wizard', at);
          let playAt = at + 0.03;
          if (quantize === 'half') {
            const prev = kit.music.info();
            const half = (prev && prev.barDur ? prev.barDur : (60 / uTrk.score.bpm) * (uTrk.score.beats || 4)) / 2;
            let cand = prev && prev.next != null ? prev.next : playAt;
            while (cand - half > at + 0.03) cand -= half;
            playAt = Math.max(at + 0.03, cand);
          }
          kit.music.play(sTrk.score, { at: playAt, fade });
          const bed = sTrk.bed && SCENES[sTrk.bed]; if (bed) kit.amb.play(bed, { at: playAt, fade: Math.min(1.2, Math.max(0.6, fade * 1.5)) });
          kit.scheduleUntil(seconds);
        }
      } finally { ride = keepR; }
    } finally { [cx, sfxBus, verb, noiseBuf, dst] = keep; quiet = false; verbSend = 1; renderScore = null; }
    return () => (kit ? kit.music.info() : null);
  }, seconds, { wav });
}
// W4-S4-02: render the music bus's ducking gain over scripted events (['cue', name, t], ['duck', db, ms, t, tag],
// ['unduck', tag, t], ['level', v, t], ['hold', tc, t], ['release', tc, t]) on an OfflineAudioContext at `rate`.
export async function duckRender(events = [], { seconds = 3, level = MUSIC_LEVEL, rate = 48000, windows = [] } = {}) {
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext, oc = new OC(1, Math.ceil(rate * seconds), rate);
  const kit = makeAudioKit(oc, oc.destination, { seed: 7, music: level, ambience: 0 });
  const bus = kit.music.bus, targets = [];
  const origTarget = bus.gain.setTargetAtTime.bind(bus.gain), origCancel = bus.gain.cancelScheduledValues.bind(bus.gain);
  bus.gain.cancelScheduledValues = (t) => { targets.push(['cancel', +t.toFixed(6)]); return origCancel(t); };
  bus.gain.setTargetAtTime = (v, t, tc) => { targets.push(['target', +v.toFixed(6), +t.toFixed(6), tc]); return origTarget(v, t, tc); };
  const src = oc.createConstantSource(); src.offset.value = 1; src.connect(bus); src.start(0);
  for (const ev of events) {
    const kind = ev[0];
    if (kind === 'cue') { const dk = DUCK[ev[1]]; if (dk) kit.music.duck(dk[0], dk[1], ev[2], ev[3] ?? null); }
    else if (kind === 'duck') kit.music.duck(ev[1], ev[2], ev[3], ev[4] ?? null);
    else if (kind === 'unduck') kit.music.duck(0, 50, ev[2], ev[1] ?? null);
    else if (kind === 'level') kit.music.level(ev[1], ev[2]);
    else if (kind === 'hold') kit.hold(ev[1] ?? 0.08, ev[2]);
    else if (kind === 'release') kit.release(ev[1] ?? 0.3, ev[2]);
  }
  const d = (await oc.startRendering()).getChannelData(0), ms = [];
  for (let i = 0; i < seconds * 1000; i++) ms.push(+d[Math.min(d.length - 1, Math.round((i * rate) / 1000))].toFixed(5));
  const steps = windows.map(([a, b]) => { let s = 0; for (let i = Math.max(1, Math.floor(a * rate)); i < Math.min(d.length, Math.ceil(b * rate)); i++) s = Math.max(s, Math.abs(d[i] - d[i - 1])); return +s.toFixed(5); });
  return { rate, ms, steps, targets };
}
// the contact ride's own gain over a scripted set of strikes ([name, t] in seconds; '@valley' and '@open' change the scene), measured on a steady
// signal through the contact bus at `rate`: the level every millisecond, and the largest change from one sample to the next in each window
// [from, to) of `windows` (a step would show there as a jump; a 10 ms ramp from 1 to 0.63 moves about 0.0008 a sample at 48 kHz). For tests.
export async function rideRender(events = [], { seconds = 2, valley = false, rate = 48000, windows = [] } = {}) {
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext, oc = new OC(1, Math.ceil(rate * seconds), rate);
  const keep = [cx, ride];
  try {
    cx = oc; ride = makeRide(oc, oc.destination, valley);
    const src = oc.createConstantSource(); src.offset.value = 1; src.connect(ride.input); src.start(0);
    for (const [name, t] of events.map((e, i) => [e[0], e[1], i]).sort((p, q) => p[1] - q[1] || p[2] - q[2])) {
      if (name === '@valley' || name === '@open') rideScene(ride, name === '@valley', t); else rideRoute(name, t, oc.destination);
    }
  } finally { [cx, ride] = keep; }
  const d = (await oc.startRendering()).getChannelData(0), ms = [];
  for (let i = 0; i < seconds * 1000; i++) ms.push(+d[Math.min(d.length - 1, Math.round((i * rate) / 1000))].toFixed(5));
  const steps = windows.map(([a, b]) => { let s = 0; for (let i = Math.max(1, Math.floor(a * rate)); i < Math.min(d.length, Math.ceil(b * rate)); i++) s = Math.max(s, Math.abs(d[i] - d[i - 1])); return +s.toFixed(5); });
  return { rate, ms, steps };
}
// the roll voice over a scripted run: a field ball speeding up and slowing down, then a ramp climb, then the wire rail
export function rollRender(seconds = 12, wav = false) {
  return measureAudio((oc, dest) => {
    const { bus } = offlineChain(oc, dest);
    const r = makeRoll(oc, bus);
    const f = seconds / 3;
    for (let i = 0; i < 24; i++) { const k = i / 24, tri = 1 - Math.abs(2 * k - 1); r.set(tri * 2400, 0, 0, -0.5 + k, f * k); }
    for (let i = 0; i < 24; i++) { const k = i / 24, tri = 1 - Math.abs(2 * k - 1); r.set(0, 400 + tri * 1600, LAYER_RAMP, 0.6, f + f * k); }
    for (let i = 0; i < 24; i++) { const k = i / 24, tri = 1 - Math.abs(2 * k - 1); r.set(0, 400 + tri * 1600, LAYER_WIRE, 0.6, 2 * f + f * k); }
    return null;
  }, seconds, { wav });
}
