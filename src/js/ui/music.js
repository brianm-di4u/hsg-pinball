// Spa City Pinball: the music and the ambience as data, for the audio kit (audiokit.js).
// Hot Springs was a jazz-age town, so the table plays swing: a walking bass, comped chords, brushes and a lead that
// follows the chords. Every piece is an AABA form of 32 bars (24 for the slow results piece), so it runs 55 to 83
// seconds before it repeats, and the lead varies on every return. Chord roots are scale degrees (0 = I).
// Chords share one rule: sevenths on the degrees listed.

const ALL7 = [0, 1, 2, 3, 4, 5];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MIXO = [0, 2, 4, 5, 7, 9, 10];

export const SCORES = {
  // The title and the attract demo: easy swing in G, flute over vibraphone-soft comping, brushes only.
  title: {
    bpm: 92, swing: 0.22, key: 55, sevenths: ALL7, form: 'AABA',
    sections: { A: [1, 4, 0, 5, 1, 4, 0, 0], B: [3, 3, 2, 5, 1, 4, 0, 4] },
    pad: { inst: 'pad', gain: 0.05 }, bass: { inst: 'bass', pattern: 'walk', gain: 0.15 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.042 },
    lead: { inst: 'flute', gain: 0.085, oct: 1, vary: 0.3, rest: 0.18 },
    perc: { h: [0.5, 1.5, 2.5, 3.5], b: [1, 3], gain: 0.5 },
    lp: 3800, delay: 0.2, delayBeats: 0.75,
  },
  // In play: brisk swing in C with a vibraphone lead. A brush kit all the time; kick and snare join as modes are played.
  main: {
    bpm: 120, swing: 0.2, key: 60, sevenths: ALL7, form: 'AABA',
    sections: { A: [0, 5, 1, 4, 0, 5, 1, 4], B: [2, 2, 5, 5, 1, 1, 4, 4] },
    pad: { inst: 'pad', gain: 0.04 }, bass: { inst: 'bass', pattern: 'walk', gain: 0.17 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.046 },
    lead: { inst: 'mallet', gain: 0.1, oct: 1, vary: 0.3, rest: 0.12 },
    perc: { h: [0.5, 1.5, 2.5, 3.5], b: [1, 3], gain: 0.5 },
    perc2: { k: [0, 2], s: [3.5], gain: 0.5 },
    lp: 4400, delay: 0.14, delayBeats: 0.5,
  },
  // During a mode: a faster mixolydian rag in D with brass on top and a full kit (W4-S5-04: gentle comp, brass & brush/hat stereo stage >= 0.13).
  mode: {
    bpm: 138, swing: 0.16, key: 62, scale: MIXO, sevenths: ALL7, form: 'AABA',
    sections: { A: [0, 3, 0, 4, 0, 3, 4, 0], B: [5, 5, 3, 3, 1, 4, 0, 4] },
    bass: { inst: 'bass', pattern: 'walk', gain: 0.17 }, comp: { inst: 'piano', at: [1, 3], gain: 0.05, pan: -0.25 },
    lead: { inst: 'brass', gain: 0.075, oct: 1, vary: 0.28, rest: 0.1, lift: true, pan: 0.28 },
    perc: { k: [0, 2], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], b: [1, 3], pan: { s: -0.22, h: 0.42, b: 0.35 }, gain: 0.5 }, perc2: { s: [3.5], h: [0.25, 1.25, 2.25, 3.25], pan: { s: -0.24, h: 0.44 }, gain: 0.4 },
    lp: 4600, delay: 0.1, delayBeats: 0.5,
  },
  // Multiball: E minor at 150, a plucked lead, a driving kit.
  multiball: {
    bpm: 150, swing: 0.12, key: 64, scale: MINOR, sevenths: [0, 3, 4], form: 'AABA',
    sections: { A: [0, 5, 2, 6, 0, 5, 3, 4], B: [3, 3, 0, 0, 5, 6, 4, 4] },
    pad: { inst: 'pad', gain: 0.04 }, bass: { inst: 'bass', pattern: 'two', gain: 0.18 }, comp: { inst: 'brass', at: [1, 3], gain: 0.026, len: 0.3 },
    lead: { inst: 'pluck', gain: 0.095, oct: 1, vary: 0.25, rest: 0.06, lift: true },
    perc: { k: [0, 2], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], gain: 0.55 }, perc2: { s: [3.5], h: [0.25, 1.25, 2.25, 3.25], gain: 0.4 },
    lp: 4800, delay: 0.12, delayBeats: 0.5,
  },
  // The Valley of the Vapors (wizard mode): D minor, an organ lead over a heavy two-beat bass, never settling.
  wizard: {
    bpm: 132, swing: 0.1, key: 50, scale: MINOR, sevenths: [0, 3, 5], form: 'AABA',
    sections: { A: [0, 0, 5, 4, 0, 3, 4, 4], B: [5, 5, 3, 3, 6, 6, 4, 4] },
    pad: { inst: 'pad', gain: 0.06 }, bass: { inst: 'tuba', pattern: 'two', gain: 0.1 }, comp: { inst: 'organ', at: [1, 3], gain: 0.035, len: 0.5 },
    lead: { inst: 'organ', gain: 0.08, oct: 1, vary: 0.35, rest: 0.08, lift: true },
    perc: { k: [0, 1, 2, 3], s: [1, 3], h: [0.5, 1.5, 2.5, 3.5], gain: 0.55 }, perc2: { s: [3.25, 3.5, 3.75], h: [0.25, 1.25, 2.25, 3.25], gain: 0.45 },
    lp: 4200, delay: 0.2, delayBeats: 0.75,
  },
  // Game over: a slow ballad in F, vibraphone over a pad (end-of-ball bonus softly ducks main instead; CD-WF4-08).
  results: {
    bpm: 72, swing: 0.12, key: 53, sevenths: ALL7, form: 'AABA',
    sections: { A: [0, 5, 1, 4, 0, 2], B: [3, 3, 0, 0, 1, 4] },
    pad: { inst: 'pad', gain: 0.055 }, bass: { inst: 'bass', pattern: 'two', gain: 0.12 },
    lead: { inst: 'mallet', gain: 0.085, oct: 1, vary: 0.35, rest: 0.2 },
    lp: 3600, delay: 0.26, delayBeats: 0.75,
  },
};

// W6-S1-03 (CD-WF4-04, wf-4 §4.4): compact data-only overrides over SCORES.mode so each of the six
// Hot Springs modes gets its own key, tempo, scale, swing and voice inside the lean single-piece swing kit.
const modeScore = (o) => ({
  ...SCORES.mode, ...o,
  bass: { ...SCORES.mode.bass, ...o.bass },
  comp: { ...SCORES.mode.comp, ...o.comp },
  lead: { ...SCORES.mode.lead, ...o.lead },
  perc: { ...SCORES.mode.perc, ...o.perc },
  perc2: { ...SCORES.mode.perc2, ...o.perc2 },
});
export const MODE_SCORES = {
  // Bathhouse Soak: warm C-major mallet over soft pad and brush kit
  soak: modeScore({
    bpm: 126, swing: 0.22, key: 60, scale: MAJOR,
    pad: { inst: 'pad', gain: 0.04 },
    bass: { pattern: 'walk', gain: 0.16 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.044, pan: -0.22 },
    lead: { inst: 'mallet', gain: 0.095, oct: 1, vary: 0.3, rest: 0.14, lift: true },
    perc: { k: [0, 2], s: [], b: [1, 3], h: [0.5, 1.5, 2.5, 3.5], gain: 0.46 },
    lp: 4100, delay: 0.18, delayBeats: 0.75,
  }),
  // Derby Day: bright D-Mixolydian brass rag at track tempo
  derby: modeScore({
    bpm: 142, swing: 0.15, key: 62, scale: MIXO,
    comp: { inst: 'piano', at: [1, 3], gain: 0.05, pan: -0.22 },
    lead: { inst: 'brass', gain: 0.078, oct: 1, vary: 0.28, rest: 0.09, lift: true },
    lp: 4800, delay: 0.1,
  }),
  // Raid! 1967: taut D-minor noir muted brass over two-beat bass
  raid: modeScore({
    bpm: 128, swing: 0.14, key: 62, scale: MINOR, sevenths: [0, 3, 4],
    sections: { A: [0, 0, 3, 4, 0, 5, 3, 4], B: [5, 5, 3, 3, 0, 3, 4, 4] },
    bass: { pattern: 'two', gain: 0.17 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.045, len: 0.3, pan: -0.24 },
    lead: { inst: 'brass', gain: 0.068, oct: 1, vary: 0.28, rest: 0.14, lift: true },
    lp: 3400, delay: 0.16, delayBeats: 0.75,
  }),
  // Tower Climb: rising G-major mallet over warm organ comp
  tower: modeScore({
    bpm: 134, swing: 0.16, key: 55, scale: MAJOR,
    pad: { inst: 'pad', gain: 0.036 },
    comp: { inst: 'organ', at: [1, 3], gain: 0.036, len: 0.45, pan: -0.22 },
    lead: { inst: 'mallet', gain: 0.1, oct: 1, vary: 0.3, rest: 0.1, lift: true },
    lp: 4500, delay: 0.15,
  }),
  // Tub Race: jaunty F-major ragtime piano over bouncy two-beat bass
  tub: modeScore({
    bpm: 144, swing: 0.18, key: 65, scale: MAJOR,
    bass: { pattern: 'two', gain: 0.17 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.048, len: 0.28, pan: -0.22 },
    lead: { inst: 'piano', gain: 0.095, oct: 1, vary: 0.3, rest: 0.08, lift: true },
    lp: 4700, delay: 0.08,
  }),
  // Coaster Hill: driving A-Mixolydian plucked swing at brisk coaster pace
  coaster: modeScore({
    bpm: 148, swing: 0.12, key: 57, scale: MIXO,
    bass: { pattern: 'walk', gain: 0.17 },
    comp: { inst: 'piano', at: [1, 3], gain: 0.046, len: 0.3, pan: -0.24 },
    lead: { inst: 'pluck', gain: 0.092, oct: 1, vary: 0.26, rest: 0.08, lift: true },
    lp: 4900, delay: 0.12,
  }),
};
export const scoreFor = (name, mode = null) => (
  name === 'mode' && mode && MODE_SCORES[mode] ? MODE_SCORES[mode]
    : name === 'multiball' && mode && MB_SCORES[mode] ? MB_SCORES[mode]
      : SCORES[name] || null
);

// W4-S5-02 (CD-WF4-04, wf-4 §4.4): subtle Arlington vs. Grand Soak multiball timbre contrast over SCORES.multiball.
const mbScore = (o) => ({
  ...SCORES.multiball, ...o,
  pad: { ...SCORES.multiball.pad, ...o.pad },
  bass: { ...SCORES.multiball.bass, ...o.bass },
  comp: { ...SCORES.multiball.comp, ...o.comp },
  lead: { ...SCORES.multiball.lead, ...o.lead },
  perc: { ...SCORES.multiball.perc, ...o.perc },
  perc2: { ...SCORES.multiball.perc2, ...o.perc2 },
});
export const MB_SCORES = {
  // Arlington Multiball: bright ballroom brass stabs over crisp plucked swing
  arlington: mbScore({
    comp: { inst: 'brass', at: [1, 3], gain: 0.028, len: 0.28, pan: -0.22 },
    lead: { inst: 'pluck', gain: 0.095, oct: 1, vary: 0.25, rest: 0.06, lift: true },
    lp: 4900, delay: 0.11, delayBeats: 0.5,
  }),
  // Grand Soak Multiball: warm Bathhouse Row organ comp and sparkling vibraphone lead with lush spa echo
  soak: mbScore({
    pad: { inst: 'pad', gain: 0.048 },
    comp: { inst: 'organ', at: [1, 3], gain: 0.032, len: 0.4, pan: -0.24 },
    lead: { inst: 'mallet', gain: 0.102, oct: 1, vary: 0.28, rest: 0.06, lift: true },
    lp: 4300, delay: 0.18, delayBeats: 0.75,
  }),
};

// Which ambience goes with which piece, and with which mode (a mode asks for its own).
export const AMBIENCE_FOR = {
  title: 'street', results: 'street', main: 'springs', mode: 'springs', multiball: 'springs', wizard: 'valley',
  'mode:soak': 'soak', 'mode:derby': 'derby', 'mode:raid': 'raid', 'mode:tower': 'tower', 'mode:tub': 'tub', 'mode:coaster': 'coaster',
};

// Spots written as functions: (ctx, dest, start time, random, level).
// Coins on a counter: a few short bright clinks at random gaps.
function coins(ctx, dst, t, rnd, v) {
  const n = 5 + ((rnd() * 5) | 0);
  for (let i = 0; i < n; i++) {
    const s = t + i * 0.05 + rnd() * 0.07, f = 2400 + rnd() * 2200, o = ctx.createOscillator(), e = ctx.createGain();
    o.frequency.value = f; e.gain.setValueAtTime(v * 0.35, s); e.gain.exponentialRampToValueAtTime(0.0001, s + 0.18);
    o.connect(e); e.connect(dst); o.start(s); o.stop(s + 0.2);
  }
}

// Wooden coaster chain/rail clicks: a short rhythm of damped ticks along the hill track (W1-S5-01).
function coasterClack(ctx, dst, t, rnd, v) {
  const n = 4 + ((rnd() * 3) | 0);
  for (let i = 0; i < n; i++) {
    const s = t + i * (0.1 + rnd() * 0.025), o = ctx.createOscillator(), e = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(620 + rnd() * 240, s);
    o.frequency.exponentialRampToValueAtTime(220, s + 0.045);
    e.gain.setValueAtTime(v * 0.3, s); e.gain.exponentialRampToValueAtTime(0.0001, s + 0.055);
    o.connect(e); e.connect(dst); o.start(s); o.stop(s + 0.07);
  }
}

// Water on the left of the table, where the springs are; steam air that follows the spring temperature.
const WATER = [
  { type: 'lowpass', freq: 520, gain: 0.05, pan: -0.45, lfo: { rate: 0.07, depth: 0.5 }, flfo: { rate: 0.05, depth: 140 } },
  { type: 'bandpass', freq: 1500, q: 0.6, gain: 0.014, pan: -0.3, lfo: { rate: 0.13, depth: 0.7 } },
  { type: 'highpass', freq: 3600, q: 0.6, gain: 0.0075, pan: 0.25, lfo: { rate: 0.09, depth: 0.8 }, param: 'steam', range: [0.2, 2] },
];
const DRIPS = [{ make: 'drip', every: [1.6, 5], gain: 0.04, pan: [-0.7, 0.1] }, { make: 'hiss', every: [8, 18], gain: 0.03, pan: [-0.3, 0.5] }];

export const SCENES = {
  // The title: the street at night through a wall: traffic hush, a murmur, a far bell, the odd cricket.
  street: {
    beds: [
      { type: 'lowpass', freq: 220, gain: 0.05, lfo: { rate: 0.06, depth: 0.5 } },
      { type: 'bandpass', freq: 640, q: 0.5, gain: 0.014, lfo: { rate: 0.1, depth: 0.7 }, pan: 0.2 },
    ],
    spots: [{ make: 'bell', every: [14, 28], gain: 0.016, pan: [-0.6, 0.6] }, { make: 'cricket', every: [1.5, 4], gain: 0.012, pan: [0.2, 0.8] }, { make: 'swell', every: [9, 18], gain: 0.02 }],
  },
  // In play: the springs, always there, with steam hisses that thicken as the water heats.
  springs: { beds: WATER, spots: DRIPS },
  // Bathhouse Soak (W6-S1-03): warm steam-filled marble spa hall with resonant echoing water drips.
  soak: {
    beds: [
      { type: 'lowpass', freq: 440, gain: 0.048, pan: -0.35, lfo: { rate: 0.06, depth: 0.45 }, flfo: { rate: 0.04, depth: 110 } },
      { type: 'bandpass', freq: 980, q: 0.85, gain: 0.015, pan: 0.3, lfo: { rate: 0.11, depth: 0.55 } },
      WATER[2],
    ],
    spots: [
      { make: 'drip', every: [1.1, 3.2], gain: 0.042, pan: [-0.65, 0.65] },
      { make: 'hiss', every: [6, 13], gain: 0.026, pan: [-0.4, 0.4] },
      { make: 'bell', every: [11, 20], gain: 0.014, pan: [-0.5, 0.5] },
    ],
  },
  // Derby Day: a crowd that grows with the lead horse and rival surges (opening post-call bugle fires once on Derby start; W4-S4-09).
  derby: {
    beds: [...WATER, { type: 'bandpass', freq: 720, q: 0.5, gain: 0.03, lfo: { rate: 0.13, depth: 0.5 }, param: 'crowd', range: [0.3, 1.5] }, { type: 'bandpass', freq: 1700, q: 0.7, gain: 0.011, lfo: { rate: 0.21, depth: 0.6 }, pan: -0.3, param: 'crowd', range: [0.2, 1.6] }],
    spots: [...DRIPS, { make: 'swell', every: [6, 14], gain: 0.04 }],
  },
  // Raid! 1967: the water thinned out, a low tense hum, subtle noir club murmur, and coins on a counter (accentuated in Phase 2; CD-WF4-06).
  raid: {
    beds: [
      WATER[0],
      { type: 'lowpass', freq: 110, gain: 0.04, lfo: { rate: 0.05, depth: 0.4 } },
      { type: 'bandpass', freq: 520, q: 0.85, gain: 0.009, pan: 0.22, lfo: { rate: 0.11, depth: 0.5 } },
      WATER[2],
    ],
    spots: [
      { make: coins, every: [3, 8], gain: 0.045, pan: [-0.5, 0.5] },
      { make: coins, every: [2.2, 4.8], gain: 0.048, pan: [-0.6, 0.6], param: 'raid2' },
      { make: 'drip', every: [3, 7], gain: 0.03, pan: [-0.7, 0.1] },
    ],
  },
  // Tower Climb: the springs under a mountain wind, and a bell from above.
  tower: {
    beds: [...WATER, { type: 'lowpass', freq: 320, gain: 0.03, lfo: { rate: 0.08, depth: 0.7 }, flfo: { rate: 0.04, depth: 110 }, pan: 0.3 }],
    spots: [...DRIPS, { make: 'bell', every: [5, 11], gain: 0.03, pan: [0.1, 0.7] }],
  },
  // Tub Race (W1-S5-01): splashing thermal water along Central Avenue, street swell, and a race bell.
  tub: {
    beds: [WATER[0], { type: 'bandpass', freq: 1100, q: 0.7, gain: 0.018, pan: 0.25, lfo: { rate: 0.22, depth: 0.65 }, flfo: { rate: 0.14, depth: 240 } }, WATER[2]],
    spots: [{ make: 'drip', every: [1.3, 3.8], gain: 0.034, pan: [-0.6, 0.6] }, { make: 'swell', every: [6, 13], gain: 0.032, pan: [-0.4, 0.4] }, { make: 'bell', every: [10, 18], gain: 0.022, pan: [-0.5, 0.5] }],
  },
  // Coaster Hill (W1-S5-01): airy ridge breeze over Whittington Park and wooden track clicks.
  coaster: {
    beds: [WATER[0], { type: 'bandpass', freq: 860, q: 0.6, gain: 0.02, pan: -0.2, lfo: { rate: 0.16, depth: 0.6 }, flfo: { rate: 0.09, depth: 200 } }, { type: 'highpass', freq: 3200, q: 0.6, gain: 0.008, pan: 0.3, lfo: { rate: 0.11, depth: 0.7 } }],
    spots: [{ make: coasterClack, every: [3.5, 8], gain: 0.03, pan: [-0.5, 0.5] }, { make: 'swell', every: [5, 11], gain: 0.032, pan: [-0.4, 0.4] }],
  },
  // The Valley of the Vapors: deep air and a lot of steam (W4-S5-04: high-band steam bed tracks 'steam' param).
  valley: {
    beds: [
      { type: 'lowpass', freq: 130, gain: 0.05, lfo: { rate: 0.05, depth: 0.5 } },
      { type: 'bandpass', freq: 3000, q: 0.5, gain: 0.011, lfo: { rate: 0.1, depth: 0.7 }, pan: 0.3, param: 'steam', range: [0.35, 1.5] },
      WATER[0],
    ],
    spots: [{ make: 'swell', every: [4, 9], gain: 0.04 }, { make: 'hiss', every: [3, 8], gain: 0.03, pan: [-0.6, 0.6] }],
  },
};

// Levels the game ships at (the kit's own buses; the volume slider is the master after them)
export const MUSIC_LEVEL = 0.4;   // the scores are written at the kit's usual weight; this brings the loudest piece to a peak of about 0.13
export const AMBIENCE_LEVEL = 1;

// W4-S5-01 (CD-WF4-16): canonical entry intensities and pure destination mix state, decoupled from checkGoals().
export const ENTRY_INTENSITY = { title: 0, results: 0, main: 0.2, mode: 0.6, multiball: 0.7, wizard: 1 };
export function sceneMix(s = {}) {
  const tgt = s.target || null;
  if (s.demo || s.scene === 'over' || tgt === 'title' || tgt === 'results') return { intensity: 0, steam: 0, crowd: 0, raid2: 0 };
  const f = s.f || {}, m = s.mode || null, mb = s.mb || null, t = s.t || 0;
  let intensity;
  if (mb && !mb.cooldown) intensity = mb.kind === 'valley' ? ENTRY_INTENSITY.wizard : ENTRY_INTENSITY.multiball;
  else if (s.mbRestartUntil != null && t <= s.mbRestartUntil) intensity = 1;
  else if (m) intensity = (m.id === 'raid' && m.phase === 2) || (s.modeLeft != null && s.modeLeft < 10) ? 1 : ENTRY_INTENSITY.mode;
  else intensity = Math.min(0.9, ENTRY_INTENSITY.main + 0.12 * (Array.isArray(f.modesPlayed) ? f.modesPlayed.reduce((a, b) => a + b, 0) : 0));
  if (f.boilUntil > t) intensity = Math.max(intensity, 0.75);
  const clamp01 = (v) => +Math.max(0, Math.min(1, v)).toFixed(3);
  const steam = clamp01(f.boilUntil > t ? 1 : ((f.springTemp ?? 100) - 100) / 43);
  let crowd = 0;
  if (m && m.id === 'derby' && m.data && Array.isArray(m.data.horses)) {
    const lead = Math.max(...m.data.horses) / 100;
    const dur = s.surgeSecs || 3;
    const surging = Array.isArray(m.data.surge) && m.data.surge.some((st, i) => (t >= st && t < st + dur) || (m.data.surge2 && t >= m.data.surge2[i] && t < m.data.surge2[i] + dur));
    crowd = clamp01(lead + (surging ? 0.2 : 0));
  }
  return { intensity: +intensity.toFixed(3), steam, crowd, raid2: m && m.id === 'raid' && m.phase === 2 ? 1 : 0 };
}

