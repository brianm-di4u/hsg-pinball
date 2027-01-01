// localStorage wrapper (pattern from hsg-property-game main.js `store`): every access in try/catch so the game runs
// with storage blocked, in private windows and in previews.
import { DIFFICULTIES, LADDER, HEAT } from './sim/rules.js';
import { FACTS } from './sim/facts.js';
import { REBIND, RESERVED, KEYS } from './ui/input.js';
import { addTally, emptyTally, GOALS, newlyEarned, pruneDays, rankOf, streakOf, streakSpan, todayKey } from './progress.js';

const FACT_SET = new Set(Object.keys(FACTS));

const PREFIX = 'hsg-pinball:';
const FIN_PREFIX = PREFIX + 'fin:';
const RUN_ID = /^[0-9a-f]{32}$/;
const MAX_RUNS = 64;

// A save written by a newer version of the game (a release rolled back, a stale copy of the page) is left alone: its keys carry a version
// number above 1. When any does, nothing is written to storage for the whole visit; the game plays from defaults and what the player does
// in this visit lives in memory only, so the newer build finds everything as it was.
const SAVE_KEYS = ['settings', 'scores', 'scores5', 'stats', 'daily', 'resume', 'pending'];
const memory = new Map();   // this visit's writes while the stored save is a newer one: key -> JSON text
let newer = null;           // refreshed on storage events, newerSave() and before every store.set() write (W6-S6-02 / CD-WF0-01)
let writeFailed = false;
let onWriteFail = null;
const looksNewer = () => SAVE_KEYS.some((k) => {
  try { const v = JSON.parse(localStorage.getItem(PREFIX + k)); return !!v && typeof v === 'object' && typeof v.v === 'number' && v.v > 1; } catch { return false; }
});
export const refreshNewer = () => {
  const was = newer;
  newer = looksNewer();
  if (was === true && !newer) memory.clear();
  return newer;
};
export const newerSave = () => refreshNewer();
export const storageFailed = () => writeFailed;
export function onSaveFailure(fn) { onWriteFail = typeof fn === 'function' ? fn : null; }
export const isFinKey = (k) => typeof k === 'string' && k.startsWith(FIN_PREFIX);
export const isSaveKey = (k) => k === null || (typeof k === 'string' && k !== PREFIX + 'probe' && k.startsWith(PREFIX));

export const store = {
  get(key, fallback) {
    try {
      if (newerSave()) { if (memory.has(key)) return JSON.parse(memory.get(key)); if (key === 'pending' || key === 'resume') return fallback; }
      const v = localStorage.getItem(PREFIX + key); return v == null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try {
      if (refreshNewer()) { memory.set(key, JSON.stringify(value)); return true; }
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      if (writeFailed) { writeFailed = false; if (onWriteFail) onWriteFail(null, null); }
      return true;
    } catch (e) {
      writeFailed = true;
      if (onWriteFail) onWriteFail(key, e);
      return false;
    }
  },
};

// can this browser keep anything? (private windows and blocked site data cannot): the settings and title say so
export function storageWritable() {
  try { const k = PREFIX + 'probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}

export const DEFAULT_SETTINGS = { v: 1, sound: true, music: true, volume: 0.8, sfxVol: 1, musicVol: 1, ambienceVol: 1, motion: 'auto', balls: 3, tier: 'auto', practice: false, textScale: 1, ambience: true, difficulty: 'standard', tipsSeen: false, ballGlow: true, haptics: true, callouts: true, litRim: false, tierLearned: '' };

// saved values come from storage anyone can edit: keep only what the settings screen could have written
const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
const bool = (v, dflt) => (typeof v === 'boolean' ? v : dflt);
const unit = (v, dflt) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : dflt);
// the keys the player chose (settings.keys: action -> KeyboardEvent.code): a code for an action Settings can rebind, a plain key name, not Escape or Tab,
// not used twice and not one of the fixed keys (pause, mute, tips). Anything else is dropped; none left means the record has no `keys` at all.
const FIXED = ['pause', 'mute', 'tips'].flatMap((a) => KEYS[a]);
function cleanKeys(k) {
  const out = {}, used = new Set([...RESERVED, ...FIXED]);
  if (k && typeof k === 'object' && !Array.isArray(k)) for (const a of REBIND) { const c = k[a]; if (typeof c === 'string' && /^[A-Za-z0-9]{1,16}$/.test(c) && !used.has(c)) { out[a] = c; used.add(c); } }
  return out;
}
function cleanSettings(s) {
  const d = DEFAULT_SETTINGS;
  const keys = cleanKeys(s.keys), out = {
    ...s, v: 1,
    sound: bool(s.sound, d.sound), music: bool(s.music, d.music),
    ambience: bool(s.ambience, bool(s.sound, d.ambience)),   // a save from before the Ambience switch gets it where its Sound effects switch is, so effects off means no new sound
    practice: bool(s.practice, d.practice), ballGlow: bool(s.ballGlow, d.ballGlow), haptics: bool(s.haptics, d.haptics), callouts: bool(s.callouts, d.callouts), litRim: bool(s.litRim, d.litRim),
    volume: unit(s.volume, d.volume),
    sfxVol: unit(s.sfxVol, d.sfxVol), musicVol: unit(s.musicVol, d.musicVol), ambienceVol: unit(s.ambienceVol, d.ambienceVol),   // older saves default missing sliders to full, so nothing sounds different
    motion: pick(s.motion, ['auto', 'full', 'reduced'], d.motion),
    balls: pick(s.balls, [3, 5], d.balls),
    tier: pick(s.tier, ['auto', 'high', 'medium', 'low', '2d'], d.tier),
    textScale: pick(s.textScale, [1, 1.15, 1.3], d.textScale),
    tierLearned: pick(s.tierLearned, ['high', 'medium', 'low'], ''),   // the tier the quality governor last settled on (S6-08); none until it has stepped
    tierCap: pick(s.tierCap, ['high', 'medium', 'low'], ''),   // the most Automatic climbs to after the governor gave a tier up (W6-S6-01); none until it has
    difficulty: pick(s.difficulty, DIFFICULTIES, d.difficulty),   // a save from before the setting has none: Standard
    tipsSeen: bool(s.tipsSeen, true),   // a settings record from before the tips is a returning player's: no first-game tips unless asked
  };
  delete out.keys;
  if (!out.tierLearned) delete out.tierLearned;   // absent until the governor has stepped, like keys
  if (!out.tierCap) delete out.tierCap;
  if (Object.keys(keys).length) out.keys = keys;
  return out;
}
export function loadSettings() {
  const s = store.get('settings', null);
  if (s && typeof s === 'object' && s.v === 1) return cleanSettings(s);
  // no settings yet: a newcomer, unless the browser already holds this game's scores, stats or a saved game (a returning player who never opened Settings)
  const returning = ['scores', 'stats', 'daily', 'resume'].some((k) => store.get(k, null) != null);
  return { ...DEFAULT_SETTINGS, tipsSeen: returning };
}
export function saveSettings(s) { return store.set('settings', s); }

// fictional default high scores (initials only). A profile made before S3-11 keeps the first table (its lowest was 100,000, which almost every first game beat);
// a new profile gets the second, whose lowest is 250,000: about where the autoplay bot's games land on today's Standard table (median 216,580, average 329,502,
// tools/balance.mjs, 30 games). Which one a profile has is its stats record's `seed`: 2 for a new one, 1 for one that already had stats.
const seedRows = (rows, difficulty = 'standard') => rows.map(([initials, score]) => ({ initials, score, date: '2026-11-01', difficulty }));
const DEFAULT_ROWS = [
  ['SPA', 2500000], ['ROW', 2000000], ['TUB', 1500000], ['HOT', 1200000], ['FDY', 1000000],
  ['QPW', 800000], ['OZK', 600000], ['LMR', 400000], ['HLE', 250000], ['SUP', 100000],
];
const DEFAULT_ROWS_2 = [
  ['SPA', 2500000], ['ROW', 2000000], ['TUB', 1500000], ['HOT', 1200000], ['FDY', 1000000],
  ['QPW', 850000], ['OZK', 650000], ['LMR', 450000], ['HLE', 350000], ['SUP', 250000],
];
const seedKind = () => { const s = store.get('stats', null); return !s || typeof s !== 'object' || Array.isArray(s) || s.v !== 1 || s.seed === 2 ? 2 : 1; };

// One storage key per length of game ('scores' for 3-ball, 'scores5' for 5-ball), partitioned inside by table difficulty
// (Easy, Standard, Expert: up to 10 rows each, W1-P-N05 / OQ-WF1-01). Older v1 saves hold rows in `table` (rows without
// a difficulty, or with an unknown one, count as Standard), so no saved score is lost and older builds still read `table`.
const scoreKey = (balls) => (balls === 5 ? 'scores5' : 'scores');
function cleanScoreRows(balls = 3) {
  const s = store.get(scoreKey(balls), null);
  if (!s || s.v !== 1 || !Array.isArray(s.table)) return [];
  return s.table
    .filter((r) => r && typeof r.initials === 'string' && typeof r.score === 'number' && Number.isFinite(r.score))
    .map((r) => ({ ...r, initials: r.initials.slice(0, 3), difficulty: pick(r.difficulty, DIFFICULTIES, 'standard') }));
}
export function loadScores(balls = 3, difficulty = 'standard') {
  const diff = pick(difficulty, DIFFICULTIES, 'standard');
  const rows = cleanScoreRows(balls).filter((r) => r.difficulty === diff).sort((a, b) => b.score - a.score).slice(0, 10);
  if (rows.length) return rows;
  return seedRows(seedKind() === 2 ? DEFAULT_ROWS_2 : DEFAULT_ROWS, diff);
}
/** Whether the player has recorded a personal score (saved High Score row or non-zero lifetime best), rather than only seeded defaults (W1-S1-13). */
export function hasPersonalScore(stats = null) {
  if (cleanScoreRows(3).length > 0 || cleanScoreRows(5).length > 0) return true;
  const st = stats || loadStats();
  if (!st || !st.best) return false;
  return DIFFICULTIES.some((d) => (st.best[d] || 0) > 0);
}
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export function qualifies(score, table = loadScores(3)) { return score > 0 && (table.length < 10 || score > table[table.length - 1].score); }
export function addScore(initials, score, difficulty = 'standard', balls = 3, date = null, runId = null) {
  const diff = pick(difficulty, DIFFICULTIES, 'standard');
  const existing = cleanScoreRows(balls);
  const mine = loadScores(balls, diff);
  const entry = { initials, score, date: isDate(date) ? date : new Date().toISOString().slice(0, 10), difficulty: diff };   // a pending entry keeps the day its game ended (W6-S6-04)
  if (runId) entry.runId = runId;
  mine.push(entry);
  mine.sort((a, b) => b.score - a.score);
  const out = mine.slice(0, 10);
  const others = DIFFICULTIES.filter((d) => d !== diff).flatMap((d) => existing.filter((r) => r.difficulty === d).sort((a, b) => b.score - a.score).slice(0, 10));
  const combined = [...out, ...others].sort((a, b) => b.score - a.score);
  const i = out.indexOf(entry);
  if (i < 0) return -1;
  return store.set(scoreKey(balls), { v: 1, table: combined }) ? i : -2;
}
// Keep the receipt with the local row. A retry can then finish a failed
// pending cleanup without inserting another row, even after a reload.
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
// Every participating tab must use the same gate, even when just one tab
// can use Web Locks. An empty readwrite transaction gives us that gate.
// No player data in IndexedDB. Run the entire synchronous localStorage
// operation inside request success, while the transaction owns the store.
function exclusiveSave(act, unavailable) {
  return new Promise((resolve, reject) => {
    let done = false;
    function finish(fn) {
      if (done) return;
      done = true;
      try { resolve(fn()); } catch (e) { reject(e); }
    }
    const fail = () => finish(unavailable);
    try {
      const open = indexedDB.open(PREFIX + 'guard', 1);
      open.onblocked = open.onerror = fail;
      open.onupgradeneeded = () => open.result.createObjectStore('guard');
      open.onsuccess = () => {
        const db = open.result;
        try {
          if (done) return;
          const tx = db.transaction('guard', 'readwrite');
          tx.onabort = fail;
          tx.objectStore('guard').get(0).onsuccess = () => finish(act);
        } catch { fail(); } finally { db.close(); }
      };
    } catch { fail(); }
  });
}
export function saveLock(key, act, unavailable) {
  // Keep the named Web Lock for compatibility and existing queued writers.
  let entered = false;
  const run = () => { entered = true; return unavailable ? exclusiveSave(act, unavailable) : act(); };
  const denied = e => { if (entered) throw e; return run(); };
  try {
    if (navigator.locks) return navigator.locks.request(PREFIX + key, run).catch(denied);
  } catch (e) { return denied(e); }
  return run();
}
export function finishRecord(score, difficulty, balls, daily) {
  return { v: 1, score, difficulty, balls, date: new Date().toISOString().slice(0, 10), runId: newId(), daily };
}
function readOffer(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || p.v !== 1) return null;
  if (typeof p.score !== 'number' || !Number.isFinite(p.score) || p.score <= 0 || ![3, 5].includes(p.balls)) return null;
  const runId = typeof p.runId === 'string' && /^[0-9a-f]{32}$/.test(p.runId) ? p.runId : null;
  const legacy = !runId || p.legacy || !DIFFICULTIES.includes(p.difficulty) || !Number.isInteger(p.score) ||
    !(p.daily === null || (isDate(p.daily) && p.balls === 3 && p.difficulty === 'standard'));
  return { v: 1, score: Math.floor(p.score), balls: p.balls, difficulty: pick(p.difficulty, DIFFICULTIES, 'standard'),
    date: isDate(p.date) ? p.date : new Date().toISOString().slice(0, 10), runId, daily: legacy ? null : p.daily, legacy: !!legacy };
}
// One v1 head remains readable by earlier builds. The remaining offers
// travel with it. A tab remembers only which card to reopen, never a score.
function offers() {
  const root = store.get('pending', null);
  if (!root || root.v !== 1) return [];
  return [root, ...(Array.isArray(root.more) ? root.more : [])].map(readOffer).filter(Boolean);
}
function putOffers([head, ...more]) {
  return store.set('pending', more.length ? { ...head, more } : head || null);
}
function preferred(id) {
  try {
    if (id) sessionStorage.setItem(PREFIX + 'entry', id);
    return sessionStorage.getItem(PREFIX + 'entry');
  } catch { return null; }
}
export function loadPending() {
  const all = offers(), id = preferred();
  return all.find(p => p.runId === id) || all[0] || null;
}
export function savePending(score, difficulty = 'standard', balls = 3, p = finishRecord(score, difficulty, balls, null)) {
  const all = offers();
  if (all.some(q => q.runId === p.runId)) return true;
  preferred(p.runId);
  return putOffers([...all, p]);
}
export function clearPending(p = loadPending()) {
  if (!p) return true;
  const all = offers(), rest = all.filter(q => q.runId !== p.runId);
  return rest.length === all.length || putOffers(rest);
}
function rankOfOffer(p) {
  return p.runId ? loadScores(p.balls, p.difficulty).findIndex(r => r.runId === p.runId) : -1;
}
export function recoverPending() {
  const all = offers();
  const valid = all.filter(p => rankOfOffer(p) < 0 && qualifies(p.score, loadScores(p.balls, p.difficulty)));
  if (all.length !== valid.length) putOffers(valid);
  const id = preferred();
  return valid.find(p => p.runId === id) || valid[0] || null;
}
// -2 is a failed write. -1 means the offer was handled elsewhere or
// displaced from this division's top ten. Neither is a new high score.
export function commitPending(p, initials) {
  const all = offers(), index = all.findIndex(q => q.runId === p.runId);
  if (!p.unsaved && index < 0) return rankOfOffer(p);
  if (!p.runId) {
    const identified = { ...p, runId: newId() };
    all[index] = identified;
    if (!putOffers(all)) return -2;
    p.runId = identified.runId;
  }
  let rank = rankOfOffer(p);
  if (rank < 0 && qualifies(p.score, loadScores(p.balls, p.difficulty))) {
    rank = addScore(initials, p.score, p.difficulty, p.balls, p.date, p.runId);
    if (rank === -2 || rankOfOffer(p) !== rank) return -2;
  }
  clearPending(p);
  return rank;
}

// the game in progress, written at each ball start so a reload or crash can offer Continue
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function loadResume(today = todayKey()) {
  const r = store.get('resume', null);
  if (!isObj(r) || r.v !== 1 || !isObj(r.player) || !isObj(r.features)) return null;
  const p = r.player;
  if (![3, 5].includes(p.ballsPerGame) || !Number.isInteger(p.ball) || p.ball < 1 || p.ball > p.ballsPerGame) return null;
  if (typeof p.score !== 'number' || !Number.isFinite(p.score) || p.score < 0) return null;
  const daily = typeof r.daily === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.daily) ? r.daily : null;
  if (daily && daily !== today) return null;   // CD-WF6-02: expire stale daily resume from an earlier date
  const rng = Number.isInteger(r.rng) && r.rng >= 0 && r.rng <= 0xffffffff ? r.rng : null;
  const skillLane = [0, 1, 2].includes(r.skillLane) ? r.skillLane : null;
  const boilLeft = typeof r.boilLeft === 'number' && Number.isFinite(r.boilLeft) && r.boilLeft >= 0 ? Math.min(HEAT.boilSecs, r.boilLeft) : null;
  return { v: 1, owner: typeof r.owner === 'string' ? r.owner : null, practice: r.practice === true, difficulty: pick(r.difficulty, DIFFICULTIES, 'standard'), daily, rng, skillLane, boilLeft, player: p, features: r.features };
}
export function saveResume(player, features, practice, difficulty = 'standard', daily = null, rng = null, skillLane = null, owner = null, boilLeft = null) {
  const rec = { v: 1, owner, practice: !!practice, difficulty, daily, player, features };
  if (Number.isInteger(rng) && rng >= 0 && rng <= 0xffffffff) rec.rng = rng;
  if ([0, 1, 2].includes(skillLane)) rec.skillLane = skillLane;
  if (typeof boilLeft === 'number' && Number.isFinite(boilLeft) && boilLeft >= 0) rec.boilLeft = Math.min(HEAT.boilSecs, boilLeft);
  return store.set('resume', rec);
}
// Compare the whole displayed boundary, including legacy snapshots without
// an owner. A ranked recovery is allowed only after a confirmed consume.
export function claimResume(expected) {
  const current = loadResume();
  if (!current || JSON.stringify(expected) !== JSON.stringify(current)) return false;
  return store.set('resume', null) && store.get('resume', false) === null;
}

// ------------------------------------------------------------------------------------------------- records (S3-01)
// `stats`: lifetime tallies, the best score on each table difficulty and the goals earned (id -> the date). `daily`: the
// daily table's scores by date, the last DAYS_KEPT days only. Both read what anyone could have edited: every number is
// forced to a whole, finite, non-negative value and a damaged key falls back to nothing earned, never to an error. A save
// from before this version has neither key and starts at zero; nothing else in it is touched.
const MAXN = 1e12;
const cnt = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(MAXN, Math.max(0, Math.floor(v))) : 0);
const cntArr = (v, len) => Array.from({ length: len }, (_, i) => (Array.isArray(v) ? cnt(v[i]) : 0));
const dateKey = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const cleanRuns = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && RUN_ID.test(x)))].slice(-MAX_RUNS) : []);
const cleanFacts = (v) => (Array.isArray(v) ? [...new Set(v.filter((k) => typeof k === 'string' && FACT_SET.has(k)))] : []);
export function loadStats() {
  const s = store.get('stats', null), d = emptyTally();
  if (!isObj(s) || s.v !== 1) return { v: 1, ...d, seed: 2, started: 0, best: { easy: 0, standard: 0, expert: 0 }, bestWins: 0, earned: {}, facts: [] };
  const earned = {};
  if (isObj(s.earned)) for (const g of GOALS) { const when = dateKey(s.earned[g.id]); if (when) earned[g.id] = when; }
  const facts = cleanFacts(s.facts);
  const factsNew = cleanFacts(s.factsNew).filter((k) => facts.includes(k));
  const b = isObj(s.best) ? s.best : {};
  const mbs = cntArr(s.mbs, 3), modeWins = cntArr(s.modeWins, 6), wizards = cnt(s.wizards);
  // W6-S2-04: the most modes won in one game (0..LADDER.wizardWins). A record from before it has none: it starts at what the lifetime tallies prove
  // (the Valley reached means a game won them all; any mode won means at least one), never lower than a player has shown; v stays 1 (CD-WF0-01)
  const proven = mbs[2] > 0 || wizards > 0 ? LADDER.wizardWins : modeWins.some((v) => v > 0) ? 1 : 0;
  const bestWins = Math.max(proven, Math.min(LADDER.wizardWins, cnt(s.bestWins)));
  const runs = cleanRuns(s.runs);
  return { v: 1, seed: s.seed === 2 ? 2 : 1, games: cnt(s.games), matches: cnt(s.matches), score: cnt(s.score), skillShots: cnt(s.skillShots), baths: cnt(s.baths), rows: cnt(s.rows), boils: cnt(s.boils), jackpots: cnt(s.jackpots), wizards,
    extraBalls: cnt(s.extraBalls), started: cnt(s.started), mbs, modeWins, best: { easy: cnt(b.easy), standard: cnt(b.standard), expert: cnt(b.expert) }, bestWins, earned, facts, ...(factsNew.length ? { factsNew } : {}), ...(runs.length ? { runs } : {}) };
}
export function saveStats(s) { return store.set('stats', s); }

export function loadDaily(today = todayKey()) {
  const s = store.get('daily', null), days = {};
  let longest = 0, runs = [];
  if (isObj(s) && s.v === 1) {
    if (isObj(s.days)) for (const k of Object.keys(s.days)) { const r = s.days[k]; if (dateKey(k) && isObj(r) && cnt(r.plays) > 0) days[k] = { best: cnt(r.best), plays: cnt(r.plays) }; }
    longest = cnt(s.longest);
    runs = cleanRuns(s.runs);
  }
  const kept = pruneDays(days, today);
  return { v: 1, days: kept, longest: Math.max(longest, streakOf(kept, today)), ...(runs.length ? { runs } : {}) };
}
export function saveDaily(d) {
  const rec = { v: 1, days: d.days, longest: d.longest };
  const runs = cleanRuns(d.runs);
  if (runs.length) rec.runs = runs;
  return store.set('daily', rec);
}

// W1-S3-14 / W6-S6-02: coordinate Daily and career completion by stable finish runId, reconciling
// concurrent writers, retries, partial storage failures, and lockless browsers without losing maxima
// or duplicating plays/awards. Never writes staging keys over a newer save (CD-WF0-01).
const TALLY_FIELDS = ['matches', 'score', 'skillShots', 'baths', 'rows', 'boils', 'jackpots', 'wizards', 'extraBalls'];
const hasValidDaily = (e) => !!(e && e.dealt && e.dealt <= e.today && pruneDays({ [e.dealt]: 1 }, e.today)[e.dealt]);
const cmpFinish = (a, b) => (a.seq - b.seq) || (a.t - b.t) || (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0);
function cleanFinish(e) {
  if (!isObj(e) || !RUN_ID.test(e.runId || '') || !dateKey(e.today) || !isObj(e.tally)) return null;
  const tally = { games: 0, mbs: cntArr(e.tally.mbs, 3), modeWins: cntArr(e.tally.modeWins, 6) };
  for (const k of TALLY_FIELDS) tally[k] = cnt(e.tally[k]);
  return {
    runId: e.runId, seq: cnt(e.seq), t: typeof e.t === 'number' && Number.isFinite(e.t) ? e.t : 0,
    today: e.today, dealt: e.dealt ? dateKey(e.dealt) : null, score: cnt(e.score),
    diff: pick(e.diff, DIFFICULTIES, 'standard'), matched: !!e.matched, tally,
    bestWins: Math.min(LADDER.wizardWins, cnt(e.bestWins)),
    earnedNow: Array.isArray(e.earnedNow) ? e.earnedNow.filter((x) => typeof x === 'string') : [],
  };
}
function readStagedFinishes() {
  if (refreshNewer()) return [];
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!isFinKey(k)) continue;
      try { const f = cleanFinish(JSON.parse(localStorage.getItem(k))); if (f) out.push(f); } catch { /* ignore damaged staged entry */ }
    }
  } catch { return []; }
  return out.sort(cmpFinish);
}
function stageFinish(entry) {
  if (refreshNewer() || !entry || !RUN_ID.test(entry.runId || '')) return false;
  try {
    const prev = readStagedFinishes(), existing = prev.find((x) => x.runId === entry.runId);
    if (existing) { entry.seq = existing.seq; return true; }
    entry.seq = prev.reduce((m, x) => Math.max(m, x.seq || 0), 0) + 1;
    localStorage.setItem(FIN_PREFIX + entry.runId, JSON.stringify(entry));
    return true;
  } catch { return false; }
}
const dropStagedFinish = (runId) => { try { localStorage.removeItem(FIN_PREFIX + runId); } catch { /* ignore */ } };
const mkOut = (st, diff, o) => ({
  saved: false, dailyOk: true, statsOk: true, duplicate: false, daily: null, added: [],
  prevBest: st.best[diff] || 0, before: rankOf(st.score), prevWins: st.bestWins || 0,
  best: st.best[diff] || 0, bestWins: st.bestWins || 0, rank: rankOf(st.score), stats: st, ...o,
});
export function commitFinish(entry = null, { deferCleanup = false } = {}) {
  const isNewer = refreshNewer(), cleanOwn = entry ? cleanFinish(entry) : null, ownId = cleanOwn ? cleanOwn.runId : null;
  if (cleanOwn && !isNewer) stageFinish(cleanOwn);

  let ownOutcome = null, finalDailyOk = true, finalStatsOk = true;
  for (let pass = 0; pass < 4; pass++) {
    const staged = isNewer ? [] : readStagedFinishes(), map = new Map();
    for (const e of staged) map.set(e.runId, e);
    if (cleanOwn && !map.has(ownId)) map.set(ownId, { ...cleanOwn, seq: cleanOwn.seq || (staged.length + 1) });
    const queue = [...map.values()].sort(cmpFinish);
    if (!queue.length) break;

    const latestToday = queue.reduce((m, e) => (e.today > m ? e.today : m), cleanOwn ? cleanOwn.today : todayKey());
    const d = loadDaily(latestToday), dRuns = cleanRuns(d.runs), st = loadStats(), stRuns = cleanRuns(st.runs);
    let dailyDirty = false, statsDirty = false;
    const dailyInfo = new Map();

    // 1. Merge Daily entries first so a Daily write failure never records uncommitted Daily goals in stats.
    for (const e of queue) {
      if (!hasValidDaily(e)) continue;
      if (!dRuns.includes(e.runId)) {
        const r = d.days[e.dealt] || { best: 0, plays: 0 }, prev = r.best;
        r.plays++; r.best = Math.max(prev, e.score);
        d.days[e.dealt] = r;
        d.days = pruneDays(d.days, latestToday);
        const streak = streakOf(d.days, e.dealt), span = streakSpan(d.days, e.dealt);
        d.longest = Math.max(d.longest, span, streakOf(d.days, latestToday));
        dRuns.push(e.runId);
        dailyDirty = true;
        dailyInfo.set(e.runId, { key: e.dealt, best: r.best, newBest: prev > 0 && e.score > prev, plays: r.plays, streak, span });
      } else {
        const r = d.days[e.dealt] || { best: e.score, plays: 1 };
        dailyInfo.set(e.runId, { key: e.dealt, best: r.best, newBest: false, plays: r.plays, streak: streakOf(d.days, e.dealt), span: streakSpan(d.days, e.dealt) });
      }
    }

    let dailyOk = true;
    if (dailyDirty) {
      d.runs = dRuns.slice(-MAX_RUNS);
      dailyOk = saveDaily(d);
      if (dailyOk && !isNewer && ownId && dailyInfo.has(ownId) && !cleanRuns(loadDaily(latestToday).runs).includes(ownId)) dailyOk = false;
    }
    finalDailyOk = dailyOk;
    if (!dailyOk) {
      finalStatsOk = false;
      if (ownId && !isNewer) dropStagedFinish(ownId);
      if (cleanOwn && !ownOutcome) ownOutcome = mkOut(st, cleanOwn.diff, { dailyOk: false, statsOk: false });
      break;
    }

    // 2. Merge career stats and one-time goals.
    for (const e of queue) {
      const eDaily = dailyInfo.get(e.runId) || null;
      if (!stRuns.includes(e.runId)) {
        const prevBest = st.best[e.diff] || 0, before = rankOf(st.score), prevWins = st.bestWins || 0;
        Object.assign(st, addTally(st, { ...e.tally, games: 1 }));
        st.best[e.diff] = Math.max(prevBest, e.score);
        st.bestWins = Math.max(prevWins, e.bestWins);
        const added = [];
        for (const id of newlyEarned(st.earned, st, e.tally, { difficulty: e.diff, streak: eDaily ? eDaily.span : 0, daily: !!eDaily, finished: true })) {
          if (!st.earned[id]) { st.earned[id] = e.today; added.push(id); }
        }
        stRuns.push(e.runId);
        statsDirty = true;
        if (e.runId === ownId && !ownOutcome) ownOutcome = mkOut(st, e.diff, { saved: true, daily: eDaily ? { ...eDaily } : null, added, prevBest, before, prevWins });
      } else if (e.runId === ownId && !ownOutcome) {
        ownOutcome = mkOut(st, e.diff, { saved: true, duplicate: true, daily: eDaily ? { ...eDaily } : null });
      }
    }

    let statsOk = true;
    if (statsDirty) {
      st.runs = stRuns.slice(-MAX_RUNS);
      statsOk = saveStats(st);
      if (statsOk && !isNewer && ownId && !cleanRuns(loadStats().runs).includes(ownId)) statsOk = false;
    }
    finalStatsOk = statsOk;
    if (!statsOk) {
      if (ownId && !isNewer) dropStagedFinish(ownId);
      if (cleanOwn) ownOutcome = mkOut(loadStats(), cleanOwn.diff, { dailyOk, statsOk: false });
      break;
    }

    if (isNewer) break;
    // 3. Re-check staged finishes in case a lockless concurrent writer arrived or clobbered during setItem.
    const afterStaged = readStagedFinishes(), checkD = loadDaily(latestToday), checkSt = loadStats();
    const cdRuns = cleanRuns(checkD.runs), csRuns = cleanRuns(checkSt.runs);
    if (!afterStaged.some((e) => !csRuns.includes(e.runId) || (hasValidDaily(e) && !cdRuns.includes(e.runId)))) {
      if (!deferCleanup) for (const e of afterStaged) dropStagedFinish(e.runId);
      if (ownOutcome && ownOutcome.daily && checkD.days[ownOutcome.daily.key]) {
        const cur = checkD.days[ownOutcome.daily.key];
        ownOutcome.daily.best = cur.best;
        ownOutcome.daily.plays = cur.plays;
        ownOutcome.stats = checkSt;
      }
      break;
    }
  }
  if (!ownOutcome && cleanOwn) ownOutcome = mkOut(loadStats(), cleanOwn.diff, { saved: finalDailyOk && finalStatsOk, dailyOk: finalDailyOk, statsOk: finalStatsOk });
  return ownOutcome;
}
export function reconcileFinishes() {
  if (refreshNewer() || !readStagedFinishes().length) return false;
  commitFinish(null, { deferCleanup: false });
  return true;
}
