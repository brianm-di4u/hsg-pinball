// Spa City Pinball rules: turns physics events into scores, modes, multiballs and presentation cues. Deterministic
// (seeded rng, sim time only), no DOM, so Node tools and tests drive full games headless. PRD.md §4 is the spec.
import { createWorld, addBall, removeBall, step, setFlipper, setPlunger, cancelPlunger, autoPlunge, nudge as physNudge, kickOut,
  queueInput, snapshot, restore, TICK, LAYER, plungerSeat } from './physics.js';
import { BATHHOUSES, ROW_AIM } from './table-spa-city.js';
import { makeRng } from './rng.js';
import { FACTS, fact } from './facts.js';

export const MODES = [
  { id: 'soak', name: 'BATHHOUSE SOAK', short: 'SOAK', goal: 'HIT 5 LIT BATHHOUSES', cue: 'HIT 5 BATHS', dur: 40 },
  { id: 'derby', name: 'DERBY DAY', short: 'DERBY', goal: 'RAMP, ORBIT, RESERVE: WIN THE RACE', cue: 'RAMP, ORBIT, RESERVE', dur: 45 },   // W6-S2-05: its three arrows (the Arlington, double, is in Help)
  { id: 'raid', name: 'RAID! 1967', short: 'RAID', goal: 'HIT 3 LIT TARGETS, THEN THE VAPORS', cue: 'HIT 3 LIT TARGETS', dur: 45 }, // fact: raid, slots (S2-08: it said FIND 3 SLOTS, and nobody knew the slots were the lit bathhouse targets)
  { id: 'tower', name: 'TOWER CLIMB', short: 'TOWER', goal: 'SHOOT THE RAMP 3 TIMES', cue: 'RAMP 3 TIMES', dur: 40 },
  { id: 'tub', name: 'TUB RACE', short: 'TUBS', goal: 'ALTERNATE LEFT AND RIGHT', cue: 'LEFT, RIGHT...', dur: 40 },
  { id: 'coaster', name: 'COASTER HILL', short: 'COASTER', goal: 'RIDE THE ORBIT 4 LAPS OR RAMP FOR BONUS DROPS', cue: 'ORBIT 4 LAPS', dur: 40 },
];
// W6-S2-05 / W1-S4-02 (CD-WF1-11): the modes whose goal the Arlington lock currently advances (one assist at a time, recharged by a qualifying native shot).
// lamps.js lights arrowLock, bot.js wantedShots and Help all read this same eligibility.
export const lockCounts = (m) => !!m && m.paused == null && !(m.data && m.data.lockAssist === false) && (m.id === 'raid' ? m.phase === 1 && m.lit.length > 0 : true);
// The table's tuning, in one place (S3-03, S1-17). STANDARD is the game as tuned with tools/balance.mjs; to reverse a retune
// put the old value back (the number in the comment) and run `npm run balance` to see what it does. Easy and Expert are
// the other two table settings; the player picks one in Settings and each score is stored with it.
export const STANDARD = {
  saveSecs: 10,         // ball save after a launch, seconds (unchanged)
  saveSecsMulti: 15,    // ... after a multiball starts (unchanged)
  kickbacks: 1,         // outlane kickbacks per side per ball; the ball is returned instead of draining (was 3 after S3-03, which nearly doubled the bot's score; 0 before it: no kickback)
  nudge: 260,           // sideways nudge, mm/s added to every ball (unchanged)
  bobDecay: 0.9,        // how fast the nudge meter falls, per second (was 1.2, S1-19: a nudge every 0.9 s never tilted; now it tilts after about 30. Easy is 1.6, Expert 0.8)
  tiltAfter: 2,         // warnings given before the next one tilts the table: the third is a tilt (unchanged)
};
export const DIFFICULTY = {
  easy: { saveSecs: 20, saveSecsMulti: 20, kickbacks: 5, nudge: 260, bobDecay: 1.6, tiltAfter: 3 },
  standard: STANDARD,
  expert: { saveSecs: 0, saveSecsMulti: 0, kickbacks: 0, nudge: 380, bobDecay: 0.8, tiltAfter: 1 },
};
export const DIFFICULTIES = Object.keys(DIFFICULTY);
const tune = (G) => DIFFICULTY[G.difficulty] || STANDARD;
/** How many kickbacks an outlane ('outL' or 'outR') has left on this ball. */
export const kickbacksLeft = (G, name) => tune(G).kickbacks - G.ball.kb[name];
// Escalation (S3-04): each time the wizard mode ends the round goes up by one, and the modes ask a little more and pay
// a little more. Round 0 (the first time through) is exactly the game as it was. Every number is here: set `value`, `goal`,
// `time` and `rivals` to 0 to take the escalation out.
export const ROUND = {
  max: 4,          // the last round that changes anything
  value: 0.25,     // every score a mode pays (and the Raid hurry-up) is x (1 + value x round)
  goal: 1,         // counted goals (baths, slots, ramps, tub legs, laps) grow by this many a round ...
  goalMax: { soak: 8, raid: 5, tower: 5, tub: 8, coaster: 6 },   // ... up to these
  time: 5,         // seconds added to a mode's clock per round, so the longer goal can still be made
  rivals: 0.15,    // Derby rivals run this much faster per round
};
// W1-S4-04: distinct mechanical remixes for Rounds 1-4 (player-facing Rounds 2-5) so late-game loops recombine systems rather than only adding +1 shot.
export const ROUND_REMIX = {
  1: { label: 'MOVING RAID · BOIL+', raidShift: 7, boilSlow: 0.5, boilExtend: 2 },
  2: { label: 'FLIP SOAK · 2X SURGE', raidShift: 5.5, soakReverse: true, soakDwell: 4.2, derbyDoubleSurge: true, derbyBoilBoost: 24, boilSlow: 0.5, boilExtend: 2 },
  3: { label: 'HOT TOWER · BOIL+2', raidShift: 5, soakReverse: true, soakDwell: 4.2, derbyDoubleSurge: true, derbyBoilBoost: 24, towerHeat: 6, coasterBoilDouble: true, boilSlow: 0.5, boilExtend: 2 },
  4: { label: 'MASTER REMIX ACTIVE', raidShift: 4.5, soakReverse: true, soakDwell: 4.2, derbyDoubleSurge: true, derbyBoilBoost: 24, towerHeat: 6, coasterBoilDouble: true, tubBoilBonus: 0.5, boilSlow: 0.5, boilExtend: 2 },
};
const roundOf = (G) => Math.min(ROUND.max, G.f.round || 0);
export const roundRemix = (G) => ROUND_REMIX[roundOf(G)] || null;
const worth = (G, n) => Math.round(n * (1 + ROUND.value * roundOf(G)));   // a mode's score for round 0 is n itself
const goalFor = (G, id, base) => Math.min(Math.max(base, ROUND.goalMax[id] || base), base + ROUND.goal * roundOf(G));
// The Raid's hurry-up (W1-P-N03): the mode's clock has at least this many seconds left when its third target starts Phase 2 (the
// value falls from 200,000 to its 50,000 floor in 9.4 s). Before, a target made with 1.5 s left gave a hurry-up the ball could not reach.
export const RAID_HURRY_SECS = 12;
// Derby Day's rivals (S3-07). Each runs at base + spread x a fresh random number, in percent a second, and each has one
// surge of surgeRate more for surgeSecs, starting somewhere in surgeFrom to surgeTo seconds after the flag drops, and runs
// the whole race at its own pace: its speed is multiplied by 1 plus or minus paceVar, drawn once when the flag drops.
// W1-S2-06: paceVar was 0.4 (a rival anywhere from 0.6x to 1.4x, a finish time spread of 15 s and more that nothing on the table told);
// at 0.19 the race is decided by the shots and the surges, which the display shows.
export const DERBY = { base: 1.5, spread: 1.2, surgeRate: 4, surgeSecs: 3, surgeFrom: 6, surgeTo: 34, paceVar: 0.19 };   // base 1.25, surgeRate 0 and paceVar 0 were the values before S3-07
/** W1-S3-07: single predicate for whether Derby rival k (0..2, or any rival when k == null) is in an active surge window (surge or surge2) at time t. */
export function derbySurging(m, t, k = null, dur = DERBY.surgeSecs) {
  if (!m || m.id !== 'derby' || m.paused != null || !m.data) return false;
  if (m.t0 != null && t < m.t0) return false;
  const s1 = Array.isArray(m.data.surge) ? m.data.surge : null, s2 = Array.isArray(m.data.surge2) ? m.data.surge2 : null;
  if (!s1 && !s2) return false;
  const hit = (a, i) => a != null && a[i] != null && t >= a[i] && t < a[i] + dur;
  if (k != null) return hit(s1, k) || hit(s2, k);
  const n = Math.max(s1 ? s1.length : 0, s2 ? s2.length : 0);
  for (let i = 0; i < n; i++) if (hit(s1, i) || hit(s2, i)) return true;
  return false;
}
// Bathhouse Soak (W1-S2-06): two neighbouring houses are lit and the pair steps one house along the Row, north to south (Superior to
// Lamar, then back to Superior), every `dwell` seconds; for the last `warn` seconds before a step the pair blinks. A bath moves the pair on
// to the houses south of the one hit. It used to light one house picked at random every 3 s, with 6 baths to make.
export const SOAK = { lit: 2, dwell: 4.75, warn: 1, goal: 5 };
const soakPair = (at) => Array.from({ length: SOAK.lit }, (_, k) => at + k);
const soakNext = (at, dir = 1) => { const max = 8 - SOAK.lit; const n = at + dir; return n > max ? 0 : n < 0 ? max : n; };
// INTERIM (OQ-WF6-R3-02, STANDARDS ruling 87): interim until the WF-1 geometry move lifts every house over 0.03; then remove ROW_WEIGHT, pickRow,
// rowAimedFrom and soakAimed and go back to a uniform draw. Four houses sit under the WF-1 aim floor on today's geometry (table-spa-city.js ROW_AIM),
// so a Raid that lit them, or a Soak pair of them, could hardly be won (W6-S3-02). Each house's weight is its widest aim window over the floor,
// capped at 1: the Raid draws its targets by these weights (a house no flipper can aim at is never drawn, and the Round 1+ shift steps past it),
// and Bathhouse Soak steps past a pair with no house at the floor. With every house at the floor every weight is 1 and nothing is skipped.
export const ROW_AIM_FLOOR = 0.03;   // the WF-1 section 5 house floor (tools/balance.mjs HOUSE_FLOOR)
export const ROW_WEIGHT = BATHHOUSES.map((h) => Math.min(1, Math.max(0, ROW_AIM[h] || 0) / ROW_AIM_FLOOR));
const soakAimed = (at, dir = 1) => { for (let k = 0; k < 8 && !soakPair(at).some((i) => ROW_WEIGHT[i] >= 1); k++) at = soakNext(at, dir); return at; };
// The wizard (S3-09): modes WON light things, not modes started. Two wins light the extra ball and four light the Valley of
// the Vapors (it was three modes played and all six played, so a mode lost at once counted). The end-of-ball bonus pays a
// won mode 15,000 and a mode that was only played 5,000 (it was 15,000 for every one played); a tilt does not count a mode.
export const LADDER = { ebWins: 2, wizardWins: 4, bonusWon: 15000, bonusPlayed: 5000 };
const winsOf = (f) => f.modesWon.reduce((a, b) => a + b, 0);
// W1-S2-04: count each mode slot at most once (union of modesPlayed and held index) so a held retry never pays as a 7th mode
const modeBonusOf = (f) => f.modesPlayed.reduce((s, p, i) => s + (f.modesWon[i] ? LADDER.bonusWon : p || (f.held && f.held.i === i) ? LADDER.bonusPlayed : 0), 0);
export const COMBO_MAX = 5;   // the most a combo pays: 20,000 x 5 = 100,000 (a 6-way); another major shot inside the 3 s window keeps paying that
export const COMBO_CROSS_BONUS = 10000;   // W1-S2-05: cross-table bonus when side !== last.side (still capped at 20,000 x COMBO_MAX unboiled; 2x during Boil)
export const BONUS_STEP = 0.45;   // S5-16: the display shows one part of the end-of-ball bonus every 0.45 s, and the count is sounded on the same beat
const STAND_GAP = 2, STAND_STEPS = 7;   // S5-15: a standup hit within 2 s of the last climbs one step of the pitch ladder, up to 7 steps
const BONUS_SECS = 2.6, BONUS_TILTED_SECS = 1.2, BONUS_SKIP_AFTER = 0.8;   // the end-of-ball count: 2.6 s for every ball and not skippable before S1-06; a tilted ball says NO BONUS for 1.2 s
// The Valley of the Vapors (S3-02): it lasts `secs` seconds and then ends (it used to run until the balls drained). Each shot pays `shot`
// times a multiplier that doubles every `doubleEvery` seconds up to 2 to the `maxDoublings`. maxDoublings was 5 (32x, 1.6M a shot);
// at 3 the top is 8x (W1-S4-01: Boil doubles Valley shots up to this same `maxMult` cap). Put 5 back to take the retune out.
export const WIZARD = { secs: 62, shot: 50000, doubleEvery: 10, maxDoublings: 3, maxMult: 8 };
// W1-S4-01: Hot Springs synergy web — reachable 143 F Boil (+3 F/bumper, +2 F/S-P-A rollover, +5 F/3-way+ combo, +10 F/Mystery or 5x S-P-A)
// promoting Boil (30 s) to a 2x playfield multiplier, plus mode+multiball stacking (+50% mode steps) and duplicate-Row Grand Soak upgrade (1.5x).
export const HEAT = { bumper: 3, spa: 2, combo: 5, mystery: 10, spaOverflow: 10, boilSecs: 30 };
export const isBoiling = (G) => !!(G && G.f && G.f.boilUntil > G.t);
const boilMult = (G) => (isBoiling(G) ? 2 : 1);
const stackMult = (G) => (G.mb && !G.mb.cooldown ? 1.5 : 1);
const modeWorth = (G, base, isStep = false) => Math.round(worth(G, base) * (isStep ? stackMult(G) : 1) * boilMult(G));
// W1-S4-07: recovery windows and near-miss consolation instead of flat binary cutoffs.
export const MB_RESTART_SECS = 10;   // once-per-multiball hurry-up window at Arlington or The Vapors on dropping to 1 ball
export const GRACE_SECS = 2.5;       // brief grace window when a timed mode expires one shot short with a ball on the ramp or orbit
export const NEAR_MISS = {
  soak:    { title: 'ONE BATH SHY',        bonus: 25000 },
  derby:   { title: 'ALMOST AT THE WIRE',  bonus: 50000 },
  raid:    { title: 'THE TRAIL WENT COLD', bonus: 35000 },
  tower:   { title: 'SHY OF THE SUMMIT',   bonus: 40000 },
  tub:     { title: 'ONE LEG SHY',         bonus: 30000 },
  coaster: { title: 'ONE LAP SHY',         bonus: 35000 },
};
/** Whether a running mode is one shot shy of winning (used for grace window and near-miss consolation). */
export function isNearMiss(m) {
  if (!m) return false;
  if (m.id === 'raid') return m.phase === 2;
  if (m.id === 'derby') return m.progress >= 82 && m.progress < 100;
  return m.need > 1 && m.progress === m.need - 1;
}
/** Partial progress retained when a lost mode cycles back around in the same round. */
export function carryFor(m) {
  if (!m || !(m.progress > 0)) return 0;
  if (m.id === 'derby') return Math.min(50, Math.round(m.progress / 2));
  return Math.max(0, Math.min(m.need - 1, Math.ceil(m.progress / 2)));
}
function ballInShotFlight(G) {
  return G.w.balls.some((b) => {
    if (b.held) return false;
    if (b.layer === LAYER.RAMP) return true;   // climbing Mountain Tower ramp toward rampMade
    if (b.layer === LAYER.FIELD && b.x < 64 && b.y >= 540 && b.y < 835 && b.vy > 80) return true;   // climbing Central Ave orbit toward orbitTop
    return false;
  });
}
/** Whether the active mode clock pauses because every live ball is held in a saucer or riding LAYER.RAMP / LAYER.WIRE (W6-S3-04). */
export function modeClockPaused(G) {
  if (!G || !G.w || !G.w.balls.length) return false;
  let live = 0;
  for (const b of G.w.balls) {
    if (b.held && b.held.drained) continue;
    live++;
    const inSaucer = !!(b.held && b.held.sw >= 0);
    const onElevated = !b.held && (b.layer === LAYER.RAMP || b.layer === LAYER.WIRE);
    if (!inSaucer && !onElevated) return false;
  }
  return live > 0;
}
export const EB_CAP = 2;   // extra balls a game can pay out, from the Fifth Season meter, the Vapors reel and the mode count together (S3-06: there was no limit)
export const FIFTH_BONUS = 50000;   // W1-S4-06: repeatable Fifth Season overflow reward every 300 spins once EB_CAP is reached (2x during Boil)
export const LOCK_RAMPS = [1, 1, 1];   // ramps to light Lock 1, 2, 3: each ramp lights a lock, banked up to 3 (W2-B22 retune, ruling 30; W1-S2-01's 1/2/3 left the Arlington at 10% of games, 1/1/1 is 17%)
// W4-S4-01: per-earning opportunity tokens bind delayed/queued LOCK IS LIT, EXTRA BALL IS LIT, and VALLEY IS LIT calls
// to the exact entitlement earned, so spending an opportunity retires its announcement while preserving stacked earnings and fresh relights.
const oppCount = (G, kind) => (kind === 'lock' ? Math.max(0, G.f.locksLit | 0) : kind === 'eb' ? Math.max(0, G.f.ebsLit | 0) : G.f.wizardLit ? 1 : 0);
function syncOpp(G, kind, count = oppCount(G, kind)) {
  const q = ((G.opps ||= { lock: [], eb: [], wizard: [] })[kind] ||= []);
  const want = Math.max(0, count | 0);
  while (q.length < want) q.unshift(0);
  while (q.length > want) q.shift();
  return q;
}
function earnOpp(G, kind, prevCount) {
  const q = syncOpp(G, kind, prevCount);
  const id = (G.oppSeq = (G.oppSeq || 0) + 1);
  q.push(id);
  return id;
}
function consumeOpp(G, kind, prevCount) {
  const q = syncOpp(G, kind, prevCount);
  if (q.length) q.shift();
}
function clearOpp(G, kind) {
  if (G.opps && G.opps[kind]) G.opps[kind].length = 0;
}
export function isOppLive(G, kind, id) {
  if (!G || !G.f || G.player.tilted) return false;
  const count = oppCount(G, kind);
  if (count <= 0) return false;
  if (!id) return true;
  return syncOpp(G, kind, count).includes(id);
}
// OQ-WF7-W2-01 (owner, option a): lock 1 is lit when a game starts and when an Arlington multiball ends, on top of LOCK_RAMPS (1/1/1 alone left the Arlington at 17% of balance games)
function lightFirstLock(G) { const f = G.f; if (f.locks === 0 && f.locksLit === 0) { f.locksLit = 1; earnOpp(G, 'lock', 0); } }
export const rampsForLock = (f) => LOCK_RAMPS[Math.min(LOCK_RAMPS.length - 1, (f.locks || 0) + (f.locksLit || 0))];
const ebOpen = (G) => G.player.eb < EB_CAP;
const ebCapLeft = (G) => Math.max(0, EB_CAP - G.player.eb - (G.f.ebsLit || 0));
function addEbLit(G) {
  if (ebCapLeft(G) <= 0) return 0;
  const prev = G.f.ebsLit;
  G.f.ebsLit++;
  return earnOpp(G, 'eb', prev);
}
export const SPRINGS = ['DISPLAY SPRING', 'SPRING NO. 46', 'HOT WATER CASCADE'];
const ARLINGTON_FACTS = ['three', 'arlington', 'capone'];   // W6-S2-04: sourced Arlington facts for unlit saucer check-in (CD-WF0-10)
// W6-S2-03: every fact the Scrapbook counts is shown in play (CD-WF6-16; tools/check-facts.mjs checks each key has a fact() site here).
// These cues take turns through their facts, starting each game at a place set by its seed, so a fact a cue reaches rarely in one game
// still comes round over a player's games. No random number is drawn for it: the same seed is the same game.
const HEAT_FACTS = ['hottest', 'age', 'springs', 'flow'];   // a bumper takes the springs into the 130s
const ROW_FACTS = ['rowCount', 'landmark', 'fordyceCost'];   // after Bathhouse Row is completed
const VAPORS_FACTS = ['vapors', 'vapors1959', 'madden', 'casinos'];   // a mode starts at The Vapors (the Raid names its clubs instead)
const TOWN_FACTS = ['reserved', 'older', 'park', 'baden', 'spa', 'valley'];   // the Mystery reels pick one once they stop
const factTurn = (G, keys, n) => fact(keys[((G.seedValue >>> 0) + n) % keys.length]);
const SHOOTER = { x: 498.5, y: 104 };
export const MAJOR = { rampMade: 'R', orbitTop: 'L', reserve: 'R', vapors: 'L', lock: 'C' };
const MYSTERY = [
  { id: 'pts10', w: 24, label: '10,000 POINTS' },
  { id: 'pts25', w: 16, label: '25,000 POINTS' },
  { id: 'lock', w: 12, label: 'LOCK IS LIT' },
  { id: 'heat', w: 14, label: 'SPRINGS +10°F' },
  { id: 'tower', w: 10, label: 'TOWER +1 RAMP' },
  { id: 'save', w: 10, label: 'BALL SAVE 15 SEC' },
  { id: 'bonusx', w: 10, label: 'BONUS +1X' },
  { id: 'eb', w: 4, label: 'EXTRA BALL LIT' },
];
export const REEL = ['CHERRY', 'BELL', 'SHOE', 'STEAM', 'STAR'];

const fmt = (n) => n.toLocaleString('en-US');

export function createGame(table, { seed = 1 } = {}) {
  const G = { T: table, w: createWorld(table), rng: makeRng(seed), seedValue: seed, t: 0, scene: 'attract',
    cues: [], callouts: [], lampShow: null, timers: [], difficulty: 'standard', settings: { balls: 3, practice: false, difficulty: 'standard' } };
  resetPlayer(G);
  return G;
}

function resetPlayer(G) {
  G.player = { score: 0, ball: 1, ballsPerGame: G.settings.balls, extraBalls: 0, bonusX: 1, tilted: false, warnings: 0,
    bob: 0, match: null, skillShots: 0, eb: 0 };
  G.f = { spa: [0, 0, 0], springTemp: 100, boilUntil: 0, row: new Array(8).fill(0), rowsDone: 0, grandSoakLit: false, grandSoakMult: 1,
    ramps: 0, towerLevel: 0, locksLit: 0, lockRamps: 0, locks: 0, fifth: 0, spins: 0, ebsLit: 0, mysteryLit: false, modesPlayed: [0, 0, 0, 0, 0, 0],
    modesWon: [0, 0, 0, 0, 0, 0], nextMode: 0, wizardLit: false, ebLitByModes: false, bathsTotal: 0, orbits: 0, round: 0,
    boils: 0, reserves: 0, arlingtonChecks: 0, bathHits: 0, jackpots: 0, wizards: 0, mbs: [0, 0, 0], modeWins: [0, 0, 0, 0, 0, 0], held: null, modeCarry: [0, 0, 0, 0, 0, 0], roundModeBonus: 0 };   // this game's tallies, for the records and goals (progress.js)
  // lockLit mirrors locksLit > 0 as an enumerable boolean so older saves, hooks and tests stay compatible with stackable locksLit (W1-S2-01)
  Object.defineProperty(G.f, 'lockLit', { enumerable: true, configurable: true, get() { return this.locksLit > 0; }, set(v) { this.locksLit = v ? Math.max(1, this.locksLit) : 0; } });
  // ebLit mirrors ebsLit > 0 as an enumerable boolean so older saves, hooks and tests stay compatible with stackable ebsLit (W6-S3-02)
  Object.defineProperty(G.f, 'ebLit', { enumerable: true, configurable: true, get() { return this.ebsLit > 0; }, set(v) { this.ebsLit = v ? Math.max(1, this.ebsLit) : 0; } });
  G.ball = { saveUntil: 0, saving: false, saveWarned: 0, saveTickSec: 0, launched: false, skillLane: -1, skillUntil: 0, inLane: false, fed: false, serveId: null, plungeCommitted: null, kicks: [],
    lastMajor: { t: -10, side: '' }, combo: 0, switches: 0, searchAt: 0, kb: { outL: 0, outR: 0 }, mbRestart: null };
  G.mode = null;
  G.mb = null;
  G.bonus = null;
  G.lockChase = null;   // when a ramp last lit the lock: only the lamps read it
  G.oppSeq = 0;
  G.opps = { lock: [], eb: [], wizard: [] };
}

// ------------------------------------------------------------------------------------------------- cues
let evCause = null;
function cue(G, c) { G.cues.push(evCause ? { t: G.t, cause: evCause, ...c } : { t: G.t, ...c }); }
function dmd(G, text, sub = '', ms = 1600, prio = 1, anim = null, extra = null) { cue(G, { k: 'dmd', text, sub, ms, prio, anim, ...extra }); G.callouts.push(text); if (G.callouts.length > 8) G.callouts.shift(); }
// A sound cue. x/y is where it happened on the table (panned by x, subtle depth attenuation by y); the cues of things
// the ball does take the event's x/y (evX, evY) unless given one. o: { n, m } the step of a ladder or countdown and the mode.
let evX = null, evY = null;
const POSITIONAL = new Set(['bumper', 'sling', 'wall', 'clack', 'rollover', 'target', 'spinner', 'switch', 'outlane', 'rampEnter', 'rampMade', 'wireDrop', 'orbit', 'reserve', 'saucer', 'kick', 'lock', 'drain', 'flipHit', 'modeHit', 'valleyHit', 'wrongSide', 'kickback', 'ballSearch', 'tiltClick', 'laneTick', 'plungerRelax']);
function sound(G, name, v = 1, x, o) {
  let y = o && o.y !== undefined ? o.y : undefined;
  if (x === undefined) {
    x = POSITIONAL.has(name) ? evX : null;
    if (y === undefined && POSITIONAL.has(name)) y = evY;
  }
  cue(G, y != null ? { k: 'sound', name, v, x, ...o, y } : { k: 'sound', name, v, x, ...o });
}
const ballX = (G, id) => { const b = G.w.balls.find((q) => q.id === id); return b ? b.x : null; };
const ballY = (G, id) => { const b = G.w.balls.find((q) => q.id === id); return b ? b.y : null; };
export const SHOW_SECS = 0.7;   // the longest a light show runs (W2-P-N05): the inserts' own news comes first. The calls below ask for 0.9 to 3 s, which is what they ran
function show(G, name, ms = 1500) { ms = Math.min(ms, SHOW_SECS * 1000); G.lampShow = { name, until: G.t + ms / 1000 }; cue(G, { k: 'show', name, ms }); }
function score(G, n, where) {
  if (G.player.tilted || G.scene !== 'game') return 0;
  G.player.score += n;
  cue(G, { k: 'score', n, where });
  return n;
}
// something to do later. tag: { bonus } part of the end-of-ball count, { kick } a saucer throwing its ball back; anything else belongs to
// the ball in play and goes with it (W6-P-N01): a ball that ends, or a tilt, leaves no launch, call-out or sound waiting for the next one
function after(G, secs, fn, tag) { G.timers.push({ at: G.t + secs, fn, ...tag }); }
function dropTimers(G, keep = () => false) { G.timers = G.timers.filter(keep); }

// ------------------------------------------------------------------------------------------------- game flow
// firstMode (CL-02): the place on the ladder the Vapors starts at (0 to 5); the order after it is unchanged. Left out, the ladder starts at
// Soak and the display does not announce it; the page rotates it from the player's game count, and a daily table takes it from the date.
export function newGame(G, { balls = G.settings.balls, practice = G.settings.practice, difficulty = G.settings.difficulty, seed, firstMode = null } = {}) {
  if (seed != null) { G.rng = makeRng(seed); G.seedValue = seed; }
  G.settings.balls = balls; G.settings.practice = practice;
  G.difficulty = DIFFICULTIES.includes(difficulty) ? difficulty : 'standard';   // fixed for the whole game, whatever Settings says later
  G.w = createWorld(G.T);
  G.timers = []; G.cues.length = 0;
  resetPlayer(G);
  lightFirstLock(G);   // OQ-WF7-W2-01: a game starts with lock 1 lit
  G.scene = 'game';
  if (firstMode != null) G.f.nextMode = ((Math.floor(firstMode) % 6) + 6) % 6;
  sound(G, 'start');
  serve(G);
  // W2-S4-03: one immediate 1.4 s Ball-1 cue naming both the lit skill lane and (when rotating) the first mode,
  // replacing the old 3.6 s two-banner intro that hid SKILL SHOT: LANE on Ball-1 serve.
  const lane = 'SPA'[G.ball.skillLane];
  dmd(G, 'BALL 1 · LANE ' + lane, firstMode != null ? 'FIRST: ' + MODES[G.f.nextMode].name : 'SKILL SHOT', 1400, 2, null, { openLane: true });
}

function serve(G) {
  G.w.dead = false;
  G.player.tilted = false; G.player.warnings = 0; G.player.bob = 0;
  const b = addBall(G.w, SHOOTER.x, SHOOTER.y);
  G.ball.serveId = b.id; G.ball.plungeCommitted = null;
  G.ball.inLane = true; G.ball.launched = false; G.ball.fed = false; G.ball.switches = 0;   // fed: the table has put a ball in the lane since this serve
  G.ball.skillLane = G.rng.int(3);
  G.ball.lastMajor = { t: -10, side: '' }; G.ball.combo = 0;   // S3-10: a new ball starts with no combo window open
  G.ball.saveUntil = 0; G.ball.saving = false; G.ball.saveWarned = 0; G.ball.saveTickSec = 0; G.ball.kb = { outL: 0, outR: 0 }; G.ball.mbRestart = null;
  cue(G, { k: 'serve', ball: b.id });
  return b;
}

function ballsInPlay(G) { return G.w.balls.filter((b) => !(b.held && b.held.drained)).length; }
const singleBall = (G) => !G.mb && ballsInPlay(G) <= 1;   // no multiball or post-wizard cooldown, and at most one ball live (W1-P-N01)

// the cue follows after a moment (delay, in seconds) so it does not land on top of the launch or a fanfare; null for none
function startBallSave(G, secs, delay = 0.2) {
  if (secs <= 0) return;
  const next = Math.max(G.ball.saveUntil, G.t + secs);
  if (next > G.ball.saveUntil) { G.ball.saveUntil = next; G.ball.saveTickSec = 0; }
  if (delay != null) after(G, delay, () => sound(G, 'saveOn'));
}

const inShooter = (b) => !b.held && b.x > 480 && b.y < 160;
const FED_REST = 1.5;   // a ball the table fed that rests in the lane this long fell back, and is plunged again: longer than the longest wait for a feed's own launch (1.2 s, after a lock)
function autoLaunch(G, delay = 0.7, strength = 0.82, tag) {
  // a new ball into the shooter lane, plunged for the player (saves, locks, multiball); waits while the lane is busy
  if (G.scene !== 'game' || G.player.tilted) return null;   // never into the bonus count, a finished game or a tilted table
  if (G.w.balls.some(inShooter)) {
    // the lane is busy: plunge whatever is resting there, then feed this ball (a multiball's feed keeps its tag while it waits, W2-B22)
    if (G.w.plunger.vel === 0 && !G.w.plunger.holding && G.w.balls.some((b) => inShooter(b) && b.still > 0.3)) autoPlunge(G.w, strength);
    after(G, 0.8, () => autoLaunch(G, delay, strength, tag), tag);
    return null;
  }
  const b = addBall(G.w, SHOOTER.x, SHOOTER.y);
  G.ball.fed = true;
  const pullDur = Math.min(0.18, Math.max(0, delay));
  if (pullDur > 0.02) after(G, Math.max(0, delay - pullDur), () => cue(G, { k: 'autoPull', dur: pullDur, strength, ball: b.id }));
  after(G, delay, () => { autoPlunge(G.w, strength); sound(G, 'plunger', 1, SHOOTER.x, { y: SHOOTER.y }); });
  return b;
}

const inOrbitLane = (b) => !!(b && !b.held && b.layer === LAYER.FIELD && b.x < 68 && b.y >= 595 && b.y <= 885);

function onDrain(G, ballId) {
  if (G.mode && G.mode.data && G.mode.data.pass) delete G.mode.data.pass[ballId];
  const b = G.w.balls.find((q) => q.id === ballId);
  if (b) removeBall(G.w, b);
  const left = ballsInPlay(G);
  if (!G.player.tilted && (G.t < G.ball.saveUntil || (G.settings.practice && left === 0))) {
    G.ball.saveWarned = G.ball.saveUntil;   // W4-S4-03: cancel any remaining per-second saveEnd pips once the save triggers
    dmd(G, 'BALL SAVED', '', 1400, 3); sound(G, 'save'); cue(G, { k: 'slowmo', ms: 500, others: left });   // a saved ball gets only the relief cue, not the drain under it
    autoLaunch(G, 0.9);
    return;
  }
  sound(G, 'drain');
  if (left >= 2) return;
  if (left === 1) {
    if (G.mb) {
      if (!G.player.tilted && G.mb.kind !== 'valley' && !G.mb.restarted) offerMultiballRestart(G);
      else endMultiball(G);
    }
    return;
  }
  // last ball gone
  G.ball.mbRestart = null;
  if (G.mb) endMultiball(G, true);
  endBall(G);
}

function endBall(G) {
  dropTimers(G, (q) => q.bonus);
  G.ball.mbRestart = null;
  if (G.mode) { if (!holdMode(G)) endMode(G, false); }
  const f = G.f, p = G.player;
  const parts = [
    ['BATHHOUSES', f.row.reduce((a, b) => a + b, 0) * 2000 + f.rowsDone * 16000],
    ['TOWER', f.towerLevel * 10000],
    ['MODES', (f.roundModeBonus || 0) + modeBonusOf(f)],   // a held mode pays as one played, as it did when the drain ended it; W6-P-N02 includes completed-round mode bonus banked before Valley reset
    ['SPINS', f.spins * 10],
  ];
  const sub = parts.reduce((a, [, v]) => a + v, 0);
  const total = p.tilted ? 0 : sub * p.bonusX;
  const len = p.tilted ? BONUS_TILTED_SECS : BONUS_SECS;
  G.bonus = { parts, x: p.bonusX, total, t0: G.t, until: G.t + len, tilted: p.tilted };
  G.scene = 'bonus';
  if (!p.tilted) p.score += total;
  cue(G, { k: 'bonus', ...G.bonus });
  if (p.tilted) sound(G, 'noBonus');
  else {
    // one tick for each part as the display shows it, rising, and a hit when the multiplier is applied (the same beat as main.js's bonus lines)
    const b = G.bonus;
    parts.forEach((_, k) => { if (k === 0) sound(G, 'bonusTick', 1, undefined, { n: 0 }); else G.timers.push({ at: b.t0 + k * BONUS_STEP, bonus: true, fn: () => { if (G.bonus === b) sound(G, 'bonusTick', 1, undefined, { n: k }); } }); });
    if (b.x >= 2) G.timers.push({ at: b.t0 + parts.length * BONUS_STEP, bonus: true, fn: () => { if (G.bonus === b) sound(G, 'bonusX', 1, undefined, { n: b.x }); } });   // the multiplier hit only where something is multiplied (K-03)
  }
  f.spins = 0; f.roundModeBonus = 0;
  G.timers.push({ at: G.t + len, bonus: true, fn: () => nextBall(G) });
}

// A flipper press ends the bonus count early once it has run BONUS_SKIP_AFTER seconds, and goes straight to the next ball.
export function skipBonus(G) {
  if (G.scene !== 'bonus' || !G.bonus || G.t - G.bonus.t0 < BONUS_SKIP_AFTER) return false;
  G.timers = G.timers.filter((q) => !q.bonus);
  nextBall(G);
  return true;
}

function nextBall(G) {
  dropTimers(G);
  G.bonus = null;
  G.f.roundModeBonus = 0;
  const p = G.player;
  p.bonusX = 1;
  if (p.extraBalls > 0) {
    p.extraBalls--;
    G.scene = 'game';
    dmd(G, 'SHOOT AGAIN', 'SAME PLAYER', 1800, 3); sound(G, 'shootAgain');
    serve(G);
    return;
  }
  if (p.ball >= p.ballsPerGame) { gameOver(G); return; }
  p.ball++;
  G.scene = 'game';
  dmd(G, 'BALL ' + p.ball, fmt(p.score), 1600, 2);
  serve(G);
}

function gameOver(G) {
  dropTimers(G);
  G.scene = 'over';
  const p = G.player;
  p.match = G.rng.int(10) * 10;
  const won = (p.score % 100) === p.match;
  cue(G, { k: 'over', score: p.score, match: p.match, won, difficulty: G.difficulty, balls: p.ballsPerGame });
  dmd(G, 'GAME OVER', fmt(p.score), 2500, 3);
  sound(G, 'gameOver');
  if (won) sound(G, 'knocker', 1, null);   // W4-S4-03: classic EM cabinet knocker on Match win
  show(G, 'attract', 3000);
}

// ------------------------------------------------------------------------------------------------- per tick
/** Advance the whole game one fixed tick: physics, then rules on its events. */
export function tick(G) {
  step(G.w);
  G.t = G.w.time;
  const evs = G.w.events.splice(0);
  for (let ei = 0; ei < evs.length; ei++) {
    evCause = `${G.w.tick}:${ei}`;
    try { handle(G, evs[ei]); } finally { evCause = null; }
  }
  // timers
  if (G.timers.length) {
    const due = G.timers.filter((q) => q.at <= G.t);
    if (due.length) { G.timers = G.timers.filter((q) => q.at > G.t); for (const q of due) q.fn(); }
  }
  if (G.lampShow && G.t > G.lampShow.until) G.lampShow = null;   // in the bonus count too: a show that was running when the ball ended stayed up for all of it
  if (G.scene === 'game') perTick(G);
}

function perTick(G) {
  const p = G.player, f = G.f;
  p.bob = Math.max(0, p.bob - tune(G).bobDecay * TICK);
  if (f.boilUntil && G.t > f.boilUntil) { f.boilUntil = 0; f.springTemp = 120; dmd(G, 'SPRINGS COOL TO 120°F', '', 1200); sound(G, 'boilCool', 1, null); }
  const sv = G.ball, saveLeft = sv.saveUntil - G.t;
  if (sv.launched && !p.tilted && saveLeft > 0 && saveLeft <= 3 && sv.saveWarned !== sv.saveUntil) {
    const sec = Math.ceil(saveLeft);   // W4-S4-03: per-second countdown driven from perTick() so drain/save/tilt cancels remaining pips
    if (sv.saveTickSec !== sec) { sv.saveTickSec = sec; sound(G, 'saveEnd', 1, null, { n: sec }); }
  } else if (sv.saveTickSec && (saveLeft <= 0 || saveLeft > 3)) sv.saveTickSec = 0;
  if (G.mode) {
    if (G.mode.id === 'coaster' && G.mode.data && G.mode.data.pass) {
      for (const id of Object.keys(G.mode.data.pass)) {
        const b = G.w.balls.find((q) => q.id === +id);
        if (!inOrbitLane(b)) delete G.mode.data.pass[id];
      }
    }
    tickMode(G);
  }
  if (G.mb) tickMultiball(G);
  if (sv.mbRestart) {
    const mr = sv.mbRestart, left = mr.until - G.t;
    if (left <= 5 && left > 0) {
      const sec = Math.ceil(left);
      if (mr.tickSec !== sec) {
        mr.tickSec = sec;
        if (!(G.mode && G.mode.paused == null && modeLeft(G) <= 5)) sound(G, 'countTick', 1, null, { n: sec });
      }
    }
    if (G.t > mr.until) {
      sv.mbRestart = null;
      dmd(G, 'MULTIBALL OVER', '', 1400, 2); sound(G, 'mbEnd', 1, null);
    }
  }
  // W4-S2-03 / W4-S1-07: a committed manual release stays disarmed through departure and re-arms only if the same served ball genuinely reseats at rest on the tip
  if (sv.plungeCommitted != null) {
    if (!sv.inLane || sv.fed) sv.plungeCommitted = null;
    else if (G.w.plunger.vel === 0 && !G.w.plunger.holding && G.w.plunger.pull === 0 && G.w.balls.length === 1) {
      const seat = plungerSeat(G.w, sv.plungeCommitted);
      if (seat && Math.abs(seat.vy) <= 1 && seat.still >= 0.08) sv.plungeCommitted = null;
    }
  }
  // a tilted table plunges any ball left resting in the shooter lane, so every ball can drain; and the table plunges again a ball it fed
  // that came back to rest there, which the player has no plunger for (a launched ball can meet another on its way out and fall back)
  const restFor = p.tilted ? 0.5 : sv.fed && !sv.inLane ? FED_REST : Infinity;
  if (G.w.plunger.vel === 0 && !G.w.plunger.holding && G.w.balls.some((b) => inShooter(b) && b.still > restFor)) autoPlunge(G.w, 0.85);
  // ball search: everything still for 5 s outside a saucer or the shooter lane
  const free = G.w.balls.filter((b) => !b.held);
  // (a held flipper means the player is cradling: never search then)
  if (free.length && !G.w.flippers.some((q) => q.held) && free.every((b) => b.still > 5 && !(b.x > 480 && b.y < 140))) {
    if (G.t > G.ball.searchAt) {
      G.ball.searchAt = G.t + 2;
      cue(G, { k: 'search', at: free.map((b) => [Math.round(b.x), Math.round(b.y), b.layer]) });
      sound(G, 'ballSearch', 1, free[0] ? free[0].x : null, free[0] ? { y: free[0].y } : undefined);
      for (const b of free) { b.vx += (G.rng.next() - 0.5) * 900; b.vy += 500 + G.rng.next() * 400; b.still = 0; }
    }
  }
}

// ------------------------------------------------------------------------------------------------- events
function handle(G, e) {
  evX = e.x != null ? e.x : ballX(G, e.ball);
  evY = e.y != null ? e.y : ballY(G, e.ball);
  try { handleEvent(G, e); } finally { evX = null; evY = null; }
}
const flipX = (G, side) => G.T.width * (side === 'L' ? 0.22 : 0.78);
const FLIP_Y = 112, LANE_Y = 905;

function handleEvent(G, e) {
  if (e.t === 'drain') {
    G.lastDrainX = e.x;
    if (G.scene === 'game') onDrain(G, e.ball);
    else { const b = G.w.balls.find((q) => q.id === e.ball); if (b) removeBall(G.w, b); }   // the ball has already ended: it only leaves the table
    return;
  }
  if (e.t === 'flipEnd') { sound(G, 'flipStop', 1, flipX(G, e.side), { y: FLIP_Y }); return; }
  if (e.t === 'plungerHit') { sound(G, 'plungerHit', 1, SHOOTER.x, { y: SHOOTER.y }); return; }
  if (e.t === 'wall') { sound(G, 'wall', Math.min(1, e.speed / 2500), undefined, { kind: e.kind }); return; }   // kind: what it hit, so a rail, a rubber and a post sound different (S1-23)
  if (e.t === 'clack') { sound(G, 'clack', Math.min(1, e.speed / 2000)); return; }
  if (e.t === 'flipHit') { sound(G, 'flipHit', Math.min(1, e.speed / 3000)); return; }
  if (e.t === 'offRamp') return;
  const name = G.T.swName[e.sw];
  if (!name) return;
  if (G.scene !== 'game') { sound(G, e.t === 'bumper' ? 'bumper' : e.t === 'sling' ? 'sling' : 'switch'); return; }
  if (name !== 'shooterLane') G.ball.switches++;
  sw(G, name, e);
}

function sw(G, name, e) {
  const f = G.f, p = G.player;
  if (p.tilted) {
    // a tilted table scores nothing, but saucers still throw the ball back so it can drain
    if (e.t === 'hole') { const h = G.T.holes.find((q) => q.sw === e.sw); holdThen(G, e.ball, 0.5, h.kickAngle, h.kickSpeed); }
    return;
  }
  // shooter lane exit starts ball save and the skill-shot window
  if (name === 'shooterLane') {
    if (e.dir > 0 && G.ball.inLane) {
      G.ball.inLane = false; G.ball.launched = true; G.ball.plungeCommitted = null;
      if (!G.ball.saveUntil || G.ball.saveUntil < G.t) startBallSave(G, G.mb ? tune(G).saveSecsMulti : tune(G).saveSecs);
      G.ball.skillUntil = G.t + 4;
      sound(G, 'launch');
      after(G, 0.3, () => { if (G.ball.skillUntil > G.t) sound(G, 'skillOn', 1, 356 + 40 * G.ball.skillLane, { y: LANE_Y }); });   // a ping from the lit lane
    }
    return;
  }
  if (name.startsWith('lane')) return lane(G, 'SPA'.indexOf(name[4]));
  if (name.startsWith('bumper')) return bumper(G, +name[6] - 1, e);
  if (name.startsWith('sling')) { score(G, 110); sound(G, 'sling'); cue(G, { k: 'flash', name: name }); return; }
  if (name === 'inL' || name === 'inR') { score(G, 1000); sound(G, 'rollover'); return; }
  if (name === 'outL' || name === 'outR') {
    score(G, 5000);
    // the kickback: the ball is returned to the shooter lane instead of draining, until this side has used its share
    const left = G.t < G.ball.saveUntil ? 0 : kickbacksLeft(G, name);   // the ball save covers the first seconds
    const b = left > 0 ? G.w.balls.find((q) => q.id === e.ball) : null;
    if (!b) { sound(G, 'outlane'); dmd(G, 'OUTLANE', '5,000', 900); return; }
    G.ball.kb[name]++;
    removeBall(G.w, b);
    dmd(G, 'KICKBACK', left > 1 ? 'ANOTHER ON THIS SIDE' : 'NONE LEFT THIS SIDE', 1400, 3); sound(G, 'kickback', 1, b.x, { y: b.y }); cue(G, { k: 'kickback', side: name === 'outL' ? 'L' : 'R' });
    autoLaunch(G, 0.9);
    return;
  }
  if (name.startsWith('bh')) return bathhouse(G, BATHHOUSES.indexOf(name.slice(2)), e);
  if (name === 'spinner') return spinner(G, e);
  if (name === 'orbitTop') return major(G, 'orbitTop', e);
  if (name === 'reserve') return major(G, 'reserve', e);
  if (name === 'rampEnter') { sound(G, 'rampEnter'); return; }
  if (name === 'rampMade') return major(G, 'rampMade', e);
  if (name === 'wireDrop') { sound(G, 'wireDrop'); return; }
  if (name === 'vapors') return vapors(G, e);
  if (name === 'lock') return lockHole(G, e);
  if (name === 'orbitDown') {
    if (G.mode && G.mode.data && G.mode.data.pass && e && e.ball != null) delete G.mode.data.pass[e.ball];
    sound(G, 'switch');
    return;
  }
  if (name === 'vaporsEnter' || name === 'lockEnter') { sound(G, 'switch'); return; }
}

function lane(G, i) {
  const f = G.f, sw = 'lane' + 'SPA'[i];
  sound(G, 'rollover');
  score(G, 1000);
  addSpringHeat(G, HEAT.spa, sw);   // W1-S4-01: S-P-A rollovers warm the Thermal Springs (+2 F)
  if (G.ball.skillUntil > G.t && i === G.ball.skillLane) {
    G.ball.skillUntil = 0;
    G.player.skillShots++;
    const v = Math.min(100000, 25000 * G.player.skillShots);
    score(G, v);
    dmd(G, 'SKILL SHOT', fmt(v), 2000, 3, 'skill'); sound(G, 'skill', 1, undefined, { sw }); show(G, 'skill', 1200);
  }
  G.ball.skillUntil = 0;
  f.spa[i] = 1;
  if (f.spa.every(Boolean)) {
    f.spa = [0, 0, 0];
    f.mysteryLit = true;   // W6-S3-02: S-P-A completion earns Mystery at The Vapors
    if (G.player.bonusX < 5) {
      G.player.bonusX++;
      dmd(G, 'S·P·A COMPLETE', 'BONUS ' + G.player.bonusX + 'X', 1600, 2);
    } else {
      const v = score(G, 25000 * boilMult(G));
      addSpringHeat(G, HEAT.spaOverflow, sw);
      dmd(G, 'S·P·A MAX BONUS', fmt(v) + ' · +' + HEAT.spaOverflow + '°F', 1600, 2);
    }
    sound(G, 'spa'); show(G, 'spa', 900);
  }
}

/** Flipper buttons rotate the lit top lanes (and the skill-shot lane while the ball is in the shooter lane). */
export function laneChange(G, dir) {
  const a = G.f.spa;
  const nextSpa = dir > 0 ? [a[2], a[0], a[1]] : [a[1], a[2], a[0]];
  const spaMoved = nextSpa[0] !== a[0] || nextSpa[1] !== a[1] || nextSpa[2] !== a[2];
  G.f.spa = nextSpa;
  if (G.ball.inLane) {
    G.ball.skillLane = (G.ball.skillLane + (dir > 0 ? 1 : 2)) % 3;
    const t = 'BALL 1 · LANE ' + 'SPA'[G.ball.skillLane];
    for (const c of G.cues) if (c.k === 'dmd' && c.openLane) c.text = t;
  }
  // W6-S5-05: crisp laneTick whenever a lit S-P-A lane or skill-shot lane rotates
  if (G.scene === 'game' && (G.ball.inLane || spaMoved)) {
    const idx = G.ball.inLane ? G.ball.skillLane : nextSpa.indexOf(1);
    sound(G, 'laneTick', 1, 356 + 40 * Math.max(0, idx), { y: LANE_Y, n: Math.max(0, idx) });
  }
}

function addSpringHeat(G, delta, sw) {
  const f = G.f;
  const wasBoiling = f.boilUntil > G.t;
  if (f.springTemp < 143) f.springTemp = Math.min(143, f.springTemp + delta);
  if (f.springTemp >= 143 && !wasBoiling) {
    f.boilUntil = G.t + HEAT.boilSecs; f.boils++;
    dmd(G, 'THE SPRINGS BOIL', fact(f.boils % 2 ? 'temp' : 'deep'), 2200, 2, 'boil');
    sound(G, 'boil', 1, undefined, sw ? { sw } : undefined); show(G, 'boil', 1500);
    return true;
  }
  return false;
}

function bumper(G, i, e) {
  const f = G.f, sw = 'bumper' + (i + 1);
  const prevTemp = f.springTemp;
  const boiled = addSpringHeat(G, HEAT.bumper, sw);
  score(G, (500 + 10 * f.springTemp) * boilMult(G));
  sound(G, 'bumper', 1); cue(G, { k: 'flash', name: sw }); cue(G, { k: 'steam', i });
  if (!boiled && Math.floor(f.springTemp / 10) > Math.floor(prevTemp / 10) && f.springTemp < 143) {
    if (Math.floor(f.springTemp / 10) === 13) dmd(G, 'SPRINGS AT ' + f.springTemp + '°F', factTurn(G, HEAT_FACTS, f.boils), 1600, 1);   // W6-S2-03: one step a heat-up says what the water is
    else dmd(G, SPRINGS[i], f.springTemp + '°F', 700, 0);
  }
}

function bathhouse(G, i, e) {
  const f = G.f, name = BATHHOUSES[i], sw = 'bh' + name;
  f.bathHits++;
  // S5-15: standup hits that come within STAND_GAP seconds of each other climb a pitch ladder (the cue carries the step); a pause starts it again
  const st = (G.ball.stand ||= { t: -10, n: 0 });
  st.n = G.t - st.t < STAND_GAP ? Math.min(STAND_STEPS, st.n + 1) : 0; st.t = G.t;
  sound(G, 'target', 1, undefined, { n: st.n }); cue(G, { k: 'flash', name: sw });
  if (G.mb && G.mb.kind === 'soak') {
    const v = score(G, Math.round(20000 * Math.max(1, ballsInPlay(G)) * (G.mb.mult || 1) * boilMult(G)));
    G.mb.hit[i] = 1; f.jackpots++;
    dmd(G, 'JACKPOT: ' + name.toUpperCase(), fmt(v), 1200, 2); sound(G, 'jackpot', 1, undefined, { sw });
    if (G.mb.hit.every(Boolean) && !G.mb.superLit) { G.mb.superLit = true; dmd(G, 'SUPER JACKPOT LIT', 'SHOOT THE VAPORS', 1800, 3); sound(G, 'jpLit', 1, null, { n: 1 }); }
    if (G.mode) modeEvent(G, 'bh', i);   // W1-S2-02: a mode running under Grand Soak (Bathhouse Soak, the Raid's lit targets) still counts the house
    return;
  }
  // W1-S4-04: Valley of the Vapors recombines Bathhouse Row — every bathhouse target feeds valleyShot, and completing the Row lights an immediate 2x Super Collect
  if (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) {
    if (!f.row[i]) f.row[i] = 1;
    valleyShot(G, sw);
    if (f.row.every(Boolean)) {
      f.rowsDone++;
      f.row = new Array(8).fill(0);
      G.mb.superCollect = true;
      G.mb.shots = Math.max(G.mb.shots, 6);
      dmd(G, 'ROW SUPER COLLECT', '2X POT AT THE VAPORS', 2200, 3, 'row'); sound(G, 'complete', 1, undefined, { sw }); show(G, 'row', 1600);
    }
    return;
  }
  if (G.mode) modeEvent(G, 'bh', i);
  if (!f.row[i]) {
    f.row[i] = 1;
    score(G, 3000 * boilMult(G));
    dmd(G, name.toUpperCase(), fact('bh' + name), 1500, 1);
    if (f.row.every(Boolean)) {
      f.rowsDone++;
      f.row = new Array(8).fill(0);
      if (f.grandSoakLit) {
        f.grandSoakMult = 1.5;   // W1-S4-01: duplicate Bathhouse Row while Grand Soak is already lit upgrades its jackpots 1.5x
        dmd(G, 'ROW SUPERCHARGED', 'GRAND SOAK 1.5X', 2400, 3, 'row');
      } else {
        f.grandSoakLit = true;
        dmd(G, 'BATHHOUSE ROW COMPLETE', 'GRAND SOAK AT THE VAPORS', 2400, 3, 'row');
      }
      sound(G, 'complete', 1, undefined, { sw }); show(G, 'row', 1600);
      const rowFact = factTurn(G, ROW_FACTS, f.rowsDone - 1);   // W6-S2-03: once the award has been read, the Row itself
      after(G, 2.6, () => { if (G.scene === 'game') dmd(G, 'BATHHOUSE ROW', rowFact, 1600, 1); });
    }
  } else { const v = score(G, 500 * boilMult(G)); if (!G.mode) dmd(G, name.toUpperCase(), fmt(v), 700, 0); }   // a house already lit: its name again, so the player knows which one it was
}

function spinner(G, e) {
  const f = G.f;
  const spins = Math.max(1, Math.min(40, Math.round(e.speed / 70)));
  f.spins += spins;
  if (!f.ebLit) f.fifth += spins;   // rests while an extra ball waits to be collected; past EB_CAP fills toward Fifth Season Bonus (W1-S4-06)
  score(G, 100 * spins);
  cue(G, { k: 'spin', n: spins, dir: e.dir });
  sound(G, 'spinner', Math.min(1, spins / 20));
  if (G.mode && G.mode.id === 'coaster') modeEvent(G, 'spin', spins, e && e.ball);
  if (f.fifth >= 300 && !f.ebLit) {
    const ebId = ebOpen(G) ? addEbLit(G) : 0;
    if (ebId) {
      f.fifth = 0;
      dmd(G, 'FIFTH SEASON', 'EXTRA BALL IS LIT', 2000, 3, null, { opp: { kind: 'eb', id: ebId } });
      sound(G, 'lit', 1, null, { n: 1 });
    } else {
      f.fifth -= 300;
      const v = score(G, FIFTH_BONUS * boilMult(G));
      dmd(G, 'FIFTH SEASON BONUS', fmt(v), 2000, 3);
      sound(G, 'lit', 1, null, { n: 1 });
    }
  }
}

function addLockLit(G, fromRamp = false) {
  const f = G.f, prev = f.locksLit;
  if (f.locks + prev >= 3) return 0;
  f.locksLit = Math.min(3 - f.locks, prev + 1);
  if (fromRamp) G.lockChase = G.t;
  return earnOpp(G, 'lock', prev);
}

function advanceLockRamps(G, fromRamp = true) {
  const f = G.f;
  if (!singleBall(G) || f.locks + f.locksLit >= 3) return 0;
  f.lockRamps++;
  if (f.lockRamps >= rampsForLock(f)) {
    f.lockRamps = 0;
    return addLockLit(G, fromRamp);
  }
  return 0;
}

// W1-S2-05: extend/cash a 3 s major-shot combo chain (including Ramp/Orbit/Reserve -> Vapors or Arlington Lock) with a cross-table bonus when side !== last.side
function comboShot(G, name, { cash = false } = {}) {
  const f = G.f, side = MAJOR[name];
  if (!side) return 0;
  const last = G.ball.lastMajor;
  let awarded = 0;
  if (G.t - last.t < 3) {
    G.ball.combo = Math.min(COMBO_MAX, G.ball.combo + 1);   // S3-10: it grew without a cap (a 10-way combo paid 200,000)
    if (G.ball.combo >= 2) { addSpringHeat(G, HEAT.combo, name); f.mysteryLit = true; }   // W1-S4-01: 3-way+ combos warm springs (+5 F); W6-S3-02: earn Mystery at The Vapors
    const cross = !!(last.side && side !== last.side);
    const base = Math.min(20000 * COMBO_MAX, 20000 * G.ball.combo + (cross ? COMBO_CROSS_BONUS : 0));
    awarded = score(G, base * boilMult(G));
    dmd(G, (cross ? 'CROSS ' : '') + (G.ball.combo + 1) + '-WAY COMBO', fmt(awarded), 1100, 2);
    sound(G, 'combo', 1, undefined, { n: G.ball.combo, sw: name });
  } else G.ball.combo = 0;
  // Saucers capture the ball, so vapors/lock cash an active chain without opening a saucer-to-saucer chain
  G.ball.lastMajor = cash ? { t: -10, side: '' } : { t: G.t, side };
  if (cash) G.ball.combo = 0;
  return awarded;
}

function major(G, name, e) {
  const f = G.f;
  comboShot(G, name);
  if (name === 'rampMade') {
    f.ramps++;
    score(G, 10000 + 5000 * f.towerLevel);
    sound(G, 'rampMade');
    const towerUp = f.towerLevel < 3 && f.ramps % 3 === 0;
    if (towerUp) f.towerLevel = Math.min(3, f.towerLevel + 1);
    if (G.mb && G.mb.kind === 'arlington' && G.mb.jackpotLit) {
      const v = score(G, G.mb.jackpot * boilMult(G)); G.mb.jackpot += 25000; G.mb.jackpotLit = false; G.f.jackpots++;
      dmd(G, 'JACKPOT', fmt(v), 1800, 3, 'jackpot'); sound(G, 'jackpot', 1, undefined, { sw: 'rampMade' }); show(G, 'jackpot', 1000);
    } else {
      const litNow = advanceLockRamps(G, true);
      if (towerUp) {
        const t = ['woolman', 'rix', 'tower'][Math.min(2, f.towerLevel - 1)];
        dmd(G, 'TOWER LEVEL ' + f.towerLevel, fact(t), 2000, 2, 'tower');
        sound(G, 'towerUp');
        if (litNow) after(G, 2.1, () => {
          if (G.scene === 'game' && isOppLive(G, 'lock', litNow)) {
            dmd(G, 'LOCK IS LIT', 'SHOOT THE ARLINGTON', 1500, 2, null, { opp: { kind: 'lock', id: litNow } });
            sound(G, 'lit', 1, null, { n: 0 });
          }
        });
      } else if (litNow) {
        dmd(G, 'LOCK IS LIT', 'SHOOT THE ARLINGTON', 1500, 2, null, { opp: { kind: 'lock', id: litNow } }); sound(G, 'lit', 1, null, { n: 0 });
      } else if (!G.mode && f.towerLevel < 3) {
        dmd(G, 'MOUNTAIN TOWER', (3 - (f.ramps % 3)) + ' MORE FOR NEXT LEVEL', 1100, 1);
      }
    }
  } else if (name === 'orbitTop') {
    f.orbits++;
    score(G, 7500); sound(G, 'orbit');
    if (G.mb && G.mb.kind === 'arlington' && !G.mb.jackpotLit) { G.mb.jackpotLit = true; dmd(G, 'JACKPOT IS LIT', 'SHOOT THE RAMP', 1200, 2); sound(G, 'jpLit', 1, null, { n: 0 }); }
    else if (!G.mode && f.orbits % 4 === 1) dmd(G, 'CENTRAL AVENUE', fact(G.rng.pick(['scotch', 'fifth', 'oaklawn', 'holiday', 'festival', 'valleySt', 'creek', 'greatSt'])), 1600, 1);
  } else if (name === 'reserve') {
    score(G, 5000); sound(G, 'reserve');
    f.mysteryLit = true;   // W6-S3-02: Reserve St earns Mystery at The Vapors
    if (G.mb && G.mb.kind === 'arlington' && !G.mb.jackpotLit) { G.mb.jackpotLit = true; dmd(G, 'JACKPOT IS LIT', 'SHOOT THE RAMP', 1200, 2); sound(G, 'jpLit', 1, null, { n: 0 }); }
    else if (!G.mode && !G.mb && f.reserves++ % 3 === 0) dmd(G, 'RESERVE STREET', fact(f.reserves % 2 ? 'jug' : 'leased'), 1400, 1);   // S4-05: the street has something to say
  }
  if (G.mode) modeEvent(G, name, e && e.ball);
  if (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) valleyShot(G, name);
}

// ------------------------------------------------------------------------------------------------- saucers
function holdThen(G, ballId, secs, angle, speed, after2) {
  const prep = Math.min(0.16, Math.max(0, secs * 0.4));
  if (prep >= 0.06) {
    after(G, Math.max(0, secs - prep), () => {
      const b = G.w.balls.find((q) => q.id === ballId);
      if (b && b.held) {
        const sw = G.T.swName[b.held.sw] || null;
        cue(G, { k: 'kickPrep', ball: ballId, sw, x: b.x, y: b.y, dur: prep });
      }
    }, { kick: true });
  }
  after(G, secs, () => {
    const b = G.w.balls.find((q) => q.id === ballId);
    if (b && b.held) {
      const hx = b.x, hy = b.y, hole = G.T.swName[b.held.sw] || null;
      kickOut(G.w, b, angle, speed);
      sound(G, 'kick', 1, hx, { y: hy });
      cue(G, { k: 'flash', name: 'kick', x: hx, y: hy, hole });
    }
    if (after2) after2();
  }, { kick: true });
}

function vapors(G, e) {
  const f = G.f, h = G.T.holes.find((q) => q.name === 'vapors');
  sound(G, 'saucer');
  score(G, 5000);
  comboShot(G, 'vapors', { cash: true });
  const kick = (secs) => holdThen(G, e.ball, secs, h.kickAngle, h.kickSpeed);
  // priorities: super jackpot, raid hurry-up, wizard, grand soak, extra ball, mode start, mystery
  if (G.mb && G.mb.kind === 'soak' && G.mb.superLit) {
    const v = score(G, Math.round(250000 * (G.mb.mult || 1) * boilMult(G))); G.mb.superLit = false; f.jackpots++; G.mb.hit = new Array(8).fill(0);
    dmd(G, 'SUPER JACKPOT', fmt(v), 2500, 3, 'jackpot'); sound(G, 'superJackpot', 1, undefined, { sw: 'vapors' }); show(G, 'jackpot', 2000);
    if (G.mode && G.mode.id === 'raid' && G.mode.phase === 2) modeEvent(G, 'vapors');   // W1-S2-02: the same shot collects the Raid's hurry-up too
    return kick(1.6);
  }
  if (G.mb && G.mb.kind === 'valley') { if (!G.mb.cooldown) valleyShot(G, 'vapors'); return kick(1.0); }
  if (G.mode && G.mode.id === 'raid' && G.mode.phase === 2) { modeEvent(G, 'vapors'); if (restartMultiball(G, e.ball, h)) return; return kick(1.6); }
  if (restartMultiball(G, e.ball, h)) return;
  if (f.wizardLit && singleBall(G)) { startValley(G); return kick(2.4); }
  if (f.grandSoakLit && singleBall(G)) { startGrandSoak(G); return kick(2.0); }
  if (f.ebsLit > 0) {
    const prevEb = f.ebsLit;
    f.ebsLit--; f.fifth = 0; G.player.extraBalls++; G.player.eb++;
    consumeOpp(G, 'eb', prevEb);
    dmd(G, 'EXTRA BALL', f.ebsLit > 0 ? 'ANOTHER LIT' : '', 2200, 3, 'eb'); sound(G, 'extraBall', 1, undefined, { sw: 'vapors' }); show(G, 'eb', 1500); return kick(2.0);
  }
  if (!G.mode && singleBall(G)) { startMode(G); return kick(2.2); }
  if (f.mysteryLit) {
    f.mysteryLit = false;
    mystery(G);
    return kick(1.8);
  }
  dmd(G, 'THE VAPORS', '5,000', 900, 0);
  kick(0.7);
}

// W1-P-N02 / W1-P-N05 (PRD AC19 & CD-WF1-05): every drawn Mystery award must apply a real effect and respect difficulty rules
function mysteryEligible(G, id) {
  const f = G.f;
  if (id === 'eb') return ebCapLeft(G) > 0;
  if (id === 'save') return tune(G).saveSecs > 0 && G.t + 15 > G.ball.saveUntil;
  if (id === 'lock') return singleBall(G) && f.locks + f.locksLit < 3;
  if (id === 'heat') return !(f.boilUntil > G.t);
  if (id === 'tower') return f.towerLevel < 3 || (singleBall(G) && f.locks + f.locksLit < 3);
  if (id === 'bonusx') return G.player.bonusX < 5;
  return true;
}

export function mystery(G, forced) {
  let m = forced ? MYSTERY.find((q) => q.id === forced) : null;
  if (!m) {
    const pool = MYSTERY.filter((q) => mysteryEligible(G, q.id));
    let r = G.rng.next() * pool.reduce((a, q) => a + q.w, 0); m = pool.find((q) => (r -= q.w) < 0) || pool[0];
  }
  const reels = [G.rng.pick(REEL), G.rng.pick(REEL), G.rng.pick(REEL)];
  const f = G.f;
  let label = m.label, applied = m.id, payId = m.id, opp = null;
  const fallback = () => { score(G, 25000); label = '25,000 POINTS'; applied = payId = 'pts25'; };
  switch (m.id) {
    case 'pts10': score(G, 10000); break;
    case 'pts25': score(G, 25000); break;
    case 'lock':
      if (singleBall(G) && f.locks + f.locksLit < 3) { const id = addLockLit(G, false); if (id) opp = { kind: 'lock', id }; }
      else fallback();
      break;
    case 'heat':
      if (!(f.boilUntil > G.t)) addSpringHeat(G, HEAT.mystery, 'vapors');
      else fallback();
      break;
    case 'tower':
      if (f.towerLevel < 3 || (singleBall(G) && f.locks + f.locksLit < 3)) {
        const capped = f.towerLevel >= 3;
        f.ramps++;
        if (!capped && f.ramps % 3 === 0) f.towerLevel = Math.min(3, f.towerLevel + 1);
        const litNow = singleBall(G) ? advanceLockRamps(G, false) : 0;
        if (capped && litNow) { label = 'LOCK IS LIT'; payId = 'lock'; opp = { kind: 'lock', id: litNow }; }
      } else fallback();
      break;
    case 'save':
      if (tune(G).saveSecs > 0 && G.t + 15 > G.ball.saveUntil) startBallSave(G, 15, null);
      else fallback();
      break;
    case 'bonusx':
      if (G.player.bonusX < 5) G.player.bonusX++;
      else fallback();
      break;
    case 'eb': {
      const id = addEbLit(G);
      if (id) opp = { kind: 'eb', id };
      else fallback();
      break;
    }
  }
  dmd(G, 'THE VAPORS', label, 1700, 2, { kind: 'reels', reels });
  sound(G, 'reels');
  const townFact = factTurn(G, TOWN_FACTS, reels.reduce((a, r) => a * REEL.length + REEL.indexOf(r), 0));   // W6-S2-03: the reels that stopped pick a town fact
  after(G, 1.8, () => { if (G.scene === 'game') dmd(G, 'HOT SPRINGS', townFact, 1600, 1); });
  // each award has its own short payoff once the reels have stopped, matching the applied reward
  after(G, 1.15, () => {
    if (opp && (G.scene !== 'game' || !isOppLive(G, opp.kind, opp.id))) return;
    const pay = { pts10: ['payPts', 0], pts25: ['payPts', 1], lock: ['lit', 0], heat: ['payHeat'], tower: ['towerUp'], save: ['saveOn'], bonusx: ['multUp', G.player.bonusX - 1], eb: ['lit', 1] }[payId];
    sound(G, pay[0], 1, null, { n: pay[1] });
  });
  return applied;
}

function lockHole(G, e) {
  const f = G.f, h = G.T.holes.find((q) => q.name === 'lock');
  sound(G, 'saucer');
  comboShot(G, 'lock', { cash: true });
  const hadMode = !!G.mode;
  const assisted = hadMode ? modeEvent(G, 'lock') : false;
  // W1-S5-02: Valley of the Vapors flashes arrowLock during ALL SHOTS LIT, so Arlington lock hole scores a wizard shot too
  if (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) {
    valleyShot(G, 'lock');
    holdThen(G, e.ball, 0.6, h.kickAngle, h.kickSpeed);
    return;
  }
  if (restartMultiball(G, e.ball, h)) return;
  if (f.locksLit > 0 && singleBall(G)) {
    const prevLit = f.locksLit;
    f.locks++; f.locksLit--;
    consumeOpp(G, 'lock', prevLit);
    const b = G.w.balls.find((q) => q.id === e.ball);
    if (f.locks >= 3) { f.locks = 0; f.locksLit = 0; f.lockRamps = 0; clearOpp(G, 'lock'); startArlington(G, e.ball); return; }
    score(G, 15000);
    dmd(G, 'BALL ' + f.locks + ' LOCKED', f.locks === 1 ? fact('arlington') : fact('capone'), 2000, 2, 'lock'); sound(G, 'lock', 1, undefined, { sw: 'lock' });
    if (b) removeBall(G.w, b);
    if (ballsInPlay(G) === 0) {
      autoLaunch(G, 1.2);
      startBallSave(G, Math.min(8, tune(G).saveSecs), 1.4);   // W6-P-N03: protect Lock 1/2 replacement ball (0 s on Expert, CD-WF1-05)
    }
    return;
  }
  score(G, 2500);
  if (!hadMode) {
    const idx = f.arlingtonChecks || 0;
    f.arlingtonChecks = idx + 1;
    dmd(G, 'ARLINGTON CHECK-IN', fact(ARLINGTON_FACTS[idx % ARLINGTON_FACTS.length]), 1600, 1);
  } else if (!assisted && G.mode && G.t >= G.mode.t0 && G.mode.paused == null) {
    dmd(G, 'THE ARLINGTON', '2,500', 900, 0);
  }
  holdThen(G, e.ball, 0.6, h.kickAngle, h.kickSpeed);
}

// ------------------------------------------------------------------------------------------------- modes
function startMode(G, forceIdx) {
  if (!singleBall(G)) return false;
  const f = G.f;
  const i = forceIdx ?? nextModeIndex(f);
  const M = MODES[i];
  G.mode = { i, id: M.id, t0: G.t + 2.2, end: G.t + 2.2 + M.dur + ROUND.time * roundOf(G), progress: 0, need: 0, phase: 1, lit: [], data: { lockAssist: true } };
  const m = G.mode, rx = roundRemix(G);
  if (M.id === 'soak') {
    const dwell = (rx && rx.soakDwell) || SOAK.dwell;
    m.need = goalFor(G, 'soak', SOAK.goal); m.data.at = soakAimed(0); m.data.dir = 1; m.data.dwell = dwell; m.lit = soakPair(m.data.at); m.data.nextMove = m.t0 + dwell;   // OQ-WF6-R3-02 interim: the first pair with an aimable house
  }
  if (M.id === 'derby') {
    m.need = 100; m.data.horses = [0, 0, 0, 0]; m.data.rank = 3;
    m.data.pace = [0, 1, 2].map(() => 1 + DERBY.paceVar * (2 * G.rng.next() - 1));
    m.data.surge = [0, 1, 2].map(() => m.t0 + DERBY.surgeFrom + G.rng.next() * (DERBY.surgeTo - DERBY.surgeFrom));
    if (rx && rx.derbyDoubleSurge) m.data.surge2 = [0, 1, 2].map((_, k) => Math.min(m.end - 4, m.data.surge[k] + 10 + G.rng.next() * 8));
    m.data.names = ['YOU', 'SODA POP', 'MISS VAPOR', 'RED TILE'];
  }
  if (M.id === 'raid') {
    m.need = goalFor(G, 'raid', 3); m.lit = pickRow(G, m.need); m.data.value = worth(G, 200000);   // OQ-WF6-R3-02 interim: weighted by aim window (it was a uniform pick of 3 of the 8)
    if (rx && rx.raidShift) { m.data.shiftEvery = rx.raidShift; m.data.nextShift = m.t0 + rx.raidShift; }
  }
  if (M.id === 'tower') m.need = goalFor(G, 'tower', 3);
  if (M.id === 'tub') { m.need = goalFor(G, 'tub', 5); m.data.want = ''; }
  if (M.id === 'coaster') { m.need = goalFor(G, 'coaster', 4); m.data.spins = 0; m.data.pass = {}; }
  const back = f.held && f.held.i === i ? takeHeld(G, m) : f.modeCarry[i] > 0 ? takeCarry(G, m) : null;   // W1-S2-06 held drain / W1-S4-07 lost-mode carryover
  f.nextMode = (i + 1) % 6;
  if (M.id === 'raid') after(G, 3.2, () => { if (G.mode && G.mode.id === 'raid' && G.mode.phase === 1) dmd(G, 'THE CLUBS', fact('ohio'), 1500, 1); });   // S4-05
  else after(G, 3.2, () => { if (G.mode && G.mode.i === i && G.mode.paused == null) dmd(G, 'THE VAPORS', factTurn(G, VAPORS_FACTS, i), 1500, 1); });   // W6-S2-03: the club the modes start in
  dmd(G, M.name, back || modeCue(M, m.need), 2200, 3, { kind: 'mode', id: M.id }); sound(G, 'modeStart'); show(G, 'mode', 1800);
  cue(G, { k: 'mode', id: M.id, on: true });
}

// W1-S2-06: a mode the ball drains out of with something made is held over, not lost: it is not counted as played, it is the next one the
// Vapors serves, and it comes back with its count (the Derby with every horse where it was, the Raid in its hurry-up once its targets are
// made) and a full clock. A mode with nothing made, a tilt and the end of the game end it as before; the wizard clears it for the new round.
function holdMode(G) {
  const m = G.mode, f = G.f;
  if (!m || G.player.tilted || !(m.progress > 0)) return false;
  f.held = { i: m.i, progress: m.progress, phase: m.phase, horses: m.data.horses ? [...m.data.horses] : null, want: m.data.want || '', spins: m.data.spins || 0 };
  if (m.data.lockAssist === false) f.held.lockAssist = false;
  f.nextMode = m.i;
  G.mode = null;
  cue(G, { k: 'mode', id: m.id, on: false, won: false, held: true });
  return true;
}
/** A held mode read back from a saved game, checked; null when there is none or it is not one. */
export function heldFrom(h) {
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
  if (!h || typeof h !== 'object' || !Number.isInteger(h.i) || h.i < 0 || h.i > 5 || !(num(h.progress, 100) > 0)) return null;
  const out = { i: h.i, progress: num(h.progress, 100), phase: h.phase === 2 ? 2 : 1, horses: Array.isArray(h.horses) && h.horses.length === 4 ? h.horses.map((v) => num(v, 99)) : null,
    want: h.want === 'L' || h.want === 'R' ? h.want : '', spins: num(h.spins, 1000) };
  if (h.lockAssist === false) out.lockAssist = false;
  return out;
}
function takeHeld(G, m) {
  const h = G.f.held;
  G.f.held = null;
  m.progress = Math.min(h.progress, m.need);
  m.data.lockAssist = h.lockAssist !== false;
  if (m.id === 'derby' && h.horses) { m.data.horses = h.horses.map((v) => Math.min(99, v)); m.progress = m.data.horses[0]; m.data.rank = m.data.horses.slice(1).filter((x) => x > m.data.horses[0]).length; }
  if (m.id === 'raid') {
    if (m.progress >= m.need) { m.phase = 2; m.lit = []; m.data.nextTick = m.t0; }
    else m.lit = m.lit.slice(0, m.need - m.progress);
  }
  if (m.id === 'tub') m.data.want = h.want;
  if (m.id === 'coaster') m.data.spins = h.spins;
  return m.id === 'derby' ? 'BACK AT ' + Math.round(m.progress) + '%' : 'BACK AT ' + m.progress + ' OF ' + m.need;
}
function takeCarry(G, m) {
  const raw = G.f.modeCarry[m.i] || 0;
  G.f.modeCarry[m.i] = 0;
  if (m.id === 'derby') {
    const p = Math.max(0, Math.min(50, Math.round(raw)));
    if (p <= 0) return null;
    m.data.horses[0] = p; m.progress = p; m.data.rank = 0;
    return 'CARRIED ' + p + '%';
  }
  const p = Math.max(0, Math.min(m.need - 1, Math.floor(raw)));
  if (p <= 0) return null;
  m.progress = p;
  if (m.id === 'raid') m.lit = m.lit.slice(0, m.need - p);
  return 'CARRIED ' + p + ' OF ' + m.need;
}

// the mode the Vapors serves next: on from nextMode past the modes already played; with all six played and the wizard not
// earned yet, past the ones won, so a lost mode comes round again
export function nextModeIndex(f) {
  for (const done of [f.modesPlayed, f.modesWon]) {
    for (let k = 0; k < 6; k++) { const i = (f.nextMode + k) % 6; if (!done[i]) return i; }
  }
  return f.nextMode;
}

// the short goal line on the display, with this round's count in it (round 0 reads as it always did)
function modeCue(M, need) {
  return { soak: 'HIT ' + need + ' BATHS', raid: 'HIT ' + need + ' LIT TARGETS', tower: 'RAMP ' + need + ' TIMES', coaster: 'ORBIT ' + need + ' LAPS' }[M.id] || M.cue;
}

// OQ-WF6-R3-02 interim (see ROW_WEIGHT): k different houses of the Row, each drawn with the chance of its weight among those left; if fewer houses than
// k have a weight, the rest come from the others, evenly. (Before, every house was as likely: pickN(G, 8, k).)
function pickRow(G, k) {
  const left = ROW_WEIGHT.map((w, i) => ({ i, w })), out = [];
  while (out.length < k && left.length) {
    const some = left.some((q) => q.w > 0), wt = (q) => (some ? q.w : 1);
    let r = G.rng.next() * left.reduce((a, q) => a + wt(q), 0), j = -1;
    for (let q = 0; q < left.length; q++) if (wt(left[q]) > 0) { j = q; if ((r -= wt(left[q])) < 0) break; }
    out.push(left.splice(j, 1)[0].i);
  }
  return out;
}
// OQ-WF6-R3-02 interim: the next house south of i (round to the north end) that a flipper can aim at
const rowAimedFrom = (i) => { for (let k = 1; k <= 8; k++) { const j = (i + k) % 8; if (ROW_WEIGHT[j] > 0) return j; } return (i + 1) % 8; };

function boilSustain(G, rx) {
  if (rx && rx.boilExtend && isBoiling(G)) G.f.boilUntil = Math.min(G.t + HEAT.boilSecs, G.f.boilUntil + rx.boilExtend);
}

function modeEvent(G, kind, arg, ballId) {
  const m = G.mode;
  if (!m || G.t < m.t0 || m.paused != null) return false;
  const M = MODES[m.i], rx = roundRemix(G), canLock = kind === 'lock' && lockCounts(m);
  let handled = false;
  if (M.id === 'soak' && ((kind === 'bh' && m.lit.includes(arg)) || canLock)) {
    const isLock = kind === 'lock';
    m.data.lockAssist = !isLock; handled = isLock;
    m.progress++; G.f.bathsTotal++;
    const v = score(G, modeWorth(G, isLock ? 25000 : 15000, true)); boilSustain(G, rx);
    dmd(G, isLock ? 'ARLINGTON SOAK' : 'BATH ' + m.progress + ' OF ' + m.need, isLock ? 'BATH ' + m.progress + ' OF ' + m.need + ' · ' + fmt(v) : BATHHOUSES[arg].toUpperCase(), 1000, 2); modeHit(G, m.progress);
    if (!isLock) {
      if (rx && rx.soakReverse) m.data.dir = -(m.data.dir || 1);
      const dir = m.data.dir || 1, max = 8 - SOAK.lit;
      m.data.at = soakAimed(dir > 0 ? (arg + 1 > max ? 0 : arg + 1) : (arg - SOAK.lit < 0 ? max : arg - SOAK.lit), dir);   // OQ-WF6-R3-02 interim: past a pair with no aimable house
      m.lit = soakPair(m.data.at); m.data.nextMove = G.t + (m.data.dwell || SOAK.dwell);
    }
  } else if (M.id === 'derby' && (kind === 'rampMade' || kind === 'orbitTop' || kind === 'reserve' || canLock)) {
    const isLock = kind === 'lock';
    m.data.lockAssist = !isLock; handled = isLock;
    const baseStep = rx && rx.derbyBoilBoost && isBoiling(G) ? rx.derbyBoilBoost : 18;
    const step = isLock ? baseStep * 2 : baseStep;   // W1-S4-06: Arlington center shot awards double race advance
    m.data.horses[0] = Math.min(100, m.data.horses[0] + step); m.progress = m.data.horses[0];
    score(G, modeWorth(G, isLock ? 45000 : 25000, true)); boilSustain(G, rx); modeHit(G, Math.round(m.progress / 12.5));
    dmd(G, isLock ? 'DERBY SURGE' : 'DERBY DAY', 'YOU ' + placeOf(m) + ' · ' + Math.round(m.progress) + '%', 900, 2, { kind: 'derby', horses: [...m.data.horses] });
  } else if (M.id === 'raid') {
    if (m.phase === 1 && ((kind === 'bh' && m.lit.includes(arg)) || canLock)) {
      const isLock = kind === 'lock';
      m.data.lockAssist = !isLock; handled = isLock;
      const target = isLock ? m.lit[0] : arg;
      m.lit = m.lit.filter((q) => q !== target); m.progress++;
      score(G, modeWorth(G, isLock ? 30000 : 20000, true)); boilSustain(G, rx); modeHit(G, m.progress);
      if (m.data.shiftEvery) m.data.nextShift = G.t + m.data.shiftEvery;
      dmd(G, isLock ? 'ARLINGTON LEAD' : 'CLUB LEAD FOUND', m.progress + ' OF ' + m.need, 1000, 2);
      if (m.progress >= m.need) {
        m.phase = 2; m.data.value = worth(G, 200000); m.data.nextTick = G.t + 1.5;
        m.end = Math.max(m.end, G.t + RAID_HURRY_SECS);   // W1-P-N03: a third target made late still leaves time to reach the Vapors
        dmd(G, 'HURRY UP', 'SHOOT THE VAPORS', 1600, 3); sound(G, 'hurry');
        after(G, 1.8, () => { if (G.mode && G.mode.id === 'raid' && G.mode.phase === 2) dmd(G, 'THE RAID', fact('raid'), 1500, 1); });   // W6-S2-03
      }
    } else if (m.phase === 2 && kind === 'lock') {
      handled = true;
      const v = score(G, modeWorth(G, 25000, true)); boilSustain(G, rx); modeHit(G, m.need);
      dmd(G, 'ARLINGTON BONUS', fmt(v), 1000, 2);
    } else if (m.phase === 2 && kind === 'vapors') {
      const base = Math.round(m.data.value / 1000) * 1000;
      const v = score(G, Math.round(base * stackMult(G) * boilMult(G)));
      dmd(G, 'RAID COMPLETE', fmt(v), 2200, 3, 'jackpot');
      const slots = fact(G.f.modeWins[2] % 2 ? 'slots111' : 'slots');   // S4-05: the two slot-machine facts take turns, and now they are shown
      cue(G, { k: 'fact', text: slots });
      after(G, 2.4, () => dmd(G, 'AFTER THE RAID', slots, 1800, 1));
      endMode(G, true);
    }
  } else if (M.id === 'tower' && (kind === 'rampMade' || canLock)) {
    const isLock = kind === 'lock';
    m.data.lockAssist = !isLock; handled = isLock;
    m.progress++;
    if (rx && rx.towerHeat) addSpringHeat(G, rx.towerHeat, isLock ? 'lock' : 'rampMade');   // W1-S4-04 / W4-S3-03 Round 3+: Hot Tower ramps/locks warm the springs anchored to contact
    const v = score(G, modeWorth(G, (isLock ? 50000 : 40000) * m.progress, true)); boilSustain(G, rx);
    dmd(G, ['WOOLMAN TOWER', 'RIX TOWER', 'MOUNTAIN TOWER'][Math.min(2, m.progress - 1)], (isLock ? 'LOCK · ' : '') + fmt(v), 1500, 2, 'tower'); sound(G, 'towerUp');
    if (m.progress >= m.need) { score(G, modeWorth(G, 100000, false)); dmd(G, 'TOP OF THE TOWER', fact('tower'), 2200, 3); endMode(G, true); }
  } else if (M.id === 'tub' && (kind === 'rampMade' || kind === 'orbitTop' || kind === 'reserve' || canLock)) {
    if (kind === 'lock') {
      m.data.lockAssist = false; handled = true;
      m.progress++;
      const extra = rx && rx.tubBoilBonus && isBoiling(G) ? 1 + rx.tubBoilBonus : 1;
      score(G, Math.round(modeWorth(G, 40000, true) * extra)); boilSustain(G, rx); modeHit(G, m.progress);
      dmd(G, 'TUB RACE LEG ' + m.progress, 'ARLINGTON WILD SHOT', 1000, 2);
      if (m.progress >= m.need) { dmd(G, 'TUB RACE WON', fact('tubs'), 2200, 3); endMode(G, true); }
    } else {
      const side = MAJOR[kind];
      if (!m.data.want || side === m.data.want) {
        m.data.lockAssist = true;
        m.progress++; m.data.want = side === 'L' ? 'R' : 'L';
        const extra = rx && rx.tubBoilBonus && isBoiling(G) ? 1 + rx.tubBoilBonus : 1;
        score(G, Math.round(modeWorth(G, 30000, true) * extra)); boilSustain(G, rx); modeHit(G, m.progress);
        dmd(G, 'TUB RACE LEG ' + m.progress, 'NOW SHOOT ' + (m.data.want === 'L' ? 'LEFT' : 'RIGHT'), 1000, 2);
        if (m.progress >= m.need) { dmd(G, 'TUB RACE WON', fact('tubs'), 2200, 3); endMode(G, true); }
      } else { dmd(G, 'WRONG SIDE', 'SHOOT ' + (m.data.want === 'L' ? 'LEFT' : 'RIGHT'), 700, 1); sound(G, 'wrongSide'); }
    }
  } else if (M.id === 'coaster' && (kind === 'orbitTop' || kind === 'spin' || kind === 'rampMade' || canLock)) {
    const bid = kind === 'spin' ? ballId : kind === 'orbitTop' ? arg : null;
    const pass = bid != null ? (m.data.pass ||= {}) : null;
    const rec = pass ? (pass[bid] ||= { paid: false }) : null;
    if (kind === 'spin') {
      if (rec && rec.paid) return false;
      m.data.spins += arg;
      if (m.data.spins < 25) return false;
      m.data.spins = 0;
    } else if (kind === 'orbitTop') {
      if (rec && rec.paid) return false;
    }
    if (rec) rec.paid = true;
    const drop = kind === 'rampMade', isLock = kind === 'lock';
    m.data.lockAssist = !isLock; handled = isLock;
    const gain = (drop || isLock) && rx && rx.coasterBoilDouble && isBoiling(G) ? 2 : 1;
    m.progress = Math.min(m.need, m.progress + gain);
    score(G, modeWorth(G, isLock ? 50000 : drop ? 45000 : 35000, true)); boilSustain(G, rx); modeHit(G, m.progress);
    dmd(G, (isLock ? 'COASTER EXPRESS ' : drop ? 'COASTER DROP ' : 'COASTER LAP ') + m.progress, (gain > 1 ? '2X BOIL · ' : isLock ? 'LOCK · ' : drop ? 'BONUS · ' : '') + 'OF ' + m.need, 900, 2);
    if (m.progress >= m.need) { dmd(G, 'COASTER HILL DONE', fact('coaster'), 2200, 3); endMode(G, true); }
  }
  if (M.id === 'soak' && m.progress >= m.need) { score(G, modeWorth(G, 50000, false)); dmd(G, 'A FULL COURSE', fact('baths21'), 2200, 3); endMode(G, true); }
  return handled;
}

// a hit that moves a mode on: the voice is the mode's own and climbs a step with each one
function modeHit(G, step) { sound(G, 'modeHit', 1, undefined, { n: Math.max(1, Math.min(8, step)), m: G.mode.i }); }
function placeOf(m) { const h = m.data.horses; const ahead = h.slice(1).filter((x) => x > h[0]).length; return ['1ST', '2ND', '3RD', '4TH'][ahead]; }
// W5-S1-05: progress-delta sub-line for timed mode expirations and Derby losses (fits 128 px DMD without scrolling)
function modeMissSub(m) {
  if (m.id === 'derby') {
    const p = Math.round(m.data && m.data.horses ? m.data.horses[0] : (m.progress || 0));
    return placeOf(m) + ' · ' + p + '/' + m.need + '%';
  }
  const p = Math.floor(m.progress || 0);
  const short = Math.max(0, m.need - p);
  return p + '/' + m.need + ' · ' + short + ' SHORT';
}

function tickMode(G) {
  const m = G.mode;
  if (G.t < m.t0 || m.paused != null) return;
  // W6-S3-04: pause mode clocks (and rival/hurry-up/sweep timers) while every live ball is saucer-held or riding LAYER.RAMP/LAYER.WIRE
  if (modeClockPaused(G) && m.data.graceUntil == null) {
    m.end += TICK;
    for (const k of ['nextMove', 'nextTick', 'nextShift']) if (m.data[k] != null) m.data[k] += TICK;
    if (m.data.surge) for (let k = 0; k < m.data.surge.length; k++) m.data.surge[k] += TICK;
    if (m.data.surge2) for (let k = 0; k < m.data.surge2.length; k++) m.data.surge2[k] += TICK;
    return;
  }
  const M = MODES[m.i], rx = roundRemix(G);
  // W1-S4-04 Round 1+: boiling springs slow the active mode clock (capped strictly under 60 s remaining)
  if (rx && rx.boilSlow && isBoiling(G) && m.end - G.t < 58) m.end += rx.boilSlow * TICK;
  if (M.id === 'soak' && G.t > m.data.nextMove) { m.data.at = soakAimed(soakNext(m.data.at, m.data.dir || 1), m.data.dir || 1); m.lit = soakPair(m.data.at); m.data.nextMove = G.t + (m.data.dwell || SOAK.dwell); sound(G, 'soakStep', 1, null, { n: m.data.at }); }
  if (M.id === 'raid' && m.phase === 1 && m.data.shiftEvery && G.t > m.data.nextShift) {
    // W1-S4-04 Round 1+: Raid targets shift south along Bathhouse Row every shiftEvery seconds (OQ-WF6-R3-02 interim: past a house no flipper can aim at)
    const moved = [];
    for (const idx of m.lit) { let j = rowAimedFrom(idx); for (let k = 0; k < 8 && moved.includes(j); k++) j = rowAimedFrom(j); moved.push(j); }
    m.lit = moved;
    m.data.nextShift = G.t + m.data.shiftEvery;
  }
  if (M.id === 'derby') {
    const h = m.data.horses;
    for (let k = 1; k < 4; k++) {
      const surging = derbySurging(m, G.t, k - 1);
      h[k] = Math.min(100, h[k] + (DERBY.base + G.rng.next() * DERBY.spread + (surging ? DERBY.surgeRate : 0)) * m.data.pace[k - 1] * (1 + ROUND.rivals * roundOf(G)) * TICK);
    }
    const rank = h.slice(1).filter((x) => x > h[0]).length;
    if (rank > (m.data.rank || 0)) sound(G, 'rivalPass', 1, null);   // a rival goes by
    m.data.rank = rank;
    if (h[0] >= 100) { const first = h.slice(1).every((x) => x < 100); score(G, modeWorth(G, first ? 150000 : 50000, false)); dmd(G, first ? 'YOU WIN THE DERBY' : 'YOU PLACED', fact('derby1936'), 2200, 3); return endMode(G, first); }
    if (h.slice(1).some((x) => x >= 100) && h[0] < 100) {
      // a rival has crossed the line first: second place (that one rival alone ahead) still pays, otherwise the race is lost
      if (rank === 1) { score(G, modeWorth(G, 50000, false)); dmd(G, 'YOU PLACED 2ND', fact('derby1936'), 2200, 3); } else dmd(G, 'BEATEN AT THE WIRE', modeMissSub(m), 1600, 2);
      return endMode(G, false);
    }
  }
  if (M.id === 'raid' && m.phase === 2) m.data.value = Math.max(worth(G, 50000), m.data.value - worth(G, 16000) * TICK);
  // the clock is heard: a tick that speeds up as the Raid hurry-up value falls, and in the last five seconds of any mode a tick a second
  const left = m.end - G.t;
  if (left <= 5 && left > 0) {
    const sec = Math.ceil(left);
    if (m.data.tickSec !== sec) { m.data.tickSec = sec; sound(G, 'countTick', 1, null, { n: sec }); }
  } else if (M.id === 'raid' && m.phase === 2 && G.t >= (m.data.nextTick || 0)) {
    const u = 1 - (m.data.value - worth(G, 50000)) / worth(G, 150000);   // 0 at the start of the hurry-up, 1 once the value has bottomed out
    sound(G, 'hurryTick', 1, null, { n: +u.toFixed(2) });
    m.data.nextTick = G.t + 0.9 - 0.55 * u;
  }
  if (G.t > m.end) {
    const near = isNearMiss(m);
    if (near && ballInShotFlight(G)) {
      if (m.data.graceUntil == null) m.data.graceUntil = G.t + GRACE_SECS;
      if (G.t <= m.data.graceUntil) return;
    }
    if (near) {
      const nm = NEAR_MISS[m.id];
      const v = score(G, modeWorth(G, nm.bonus, false));
      dmd(G, nm.title, 'NEAR MISS · ' + fmt(v), 2000, 2);
      endMode(G, false);
      return;
    }
    dmd(G, M.name + ' OVER', modeMissSub(m), 1500, 2);
    endMode(G, false);
  }
}

function endMode(G, won, tilted = false) {
  const m = G.mode, f = G.f;
  if (!m) return;
  if (!tilted) f.modesPlayed[m.i] = 1;   // a tilt ends the mode without counting it as played
  if (won) { f.modesWon[m.i] = 1; f.modeWins[m.i]++; f.modeCarry[m.i] = 0; }
  else if (!tilted) f.modeCarry[m.i] = Math.max(f.modeCarry[m.i] || 0, carryFor(m));   // W1-S4-07: keep partial progress when a lost mode cycles back around
  G.mode = null;
  cue(G, { k: 'mode', id: m.id, on: false, won });
  sound(G, won ? 'modeWon' : 'modeEnd');
  const wins = winsOf(f);
  if (wins >= LADDER.ebWins && !f.ebLitByModes) {
    f.ebLitByModes = true;
    const ebId = addEbLit(G);
    if (ebId) after(G, 2.3, () => {
      if (G.scene === 'game' && isOppLive(G, 'eb', ebId)) {
        dmd(G, 'EXTRA BALL IS LIT', 'AT THE VAPORS', 1600, 2, null, { opp: { kind: 'eb', id: ebId } });
        sound(G, 'lit', 1, null, { n: 1 });
      }
    });
  }
  if (wins >= LADDER.wizardWins && !f.wizardLit) {
    f.wizardLit = true;
    const wizId = earnOpp(G, 'wizard', 0);
    after(G, 2.3, () => {
      if (G.scene === 'game' && isOppLive(G, 'wizard', wizId)) {
        dmd(G, 'VALLEY OF THE VAPORS', 'IS LIT AT THE VAPORS', 2200, 3, null, { opp: { kind: 'wizard', id: wizId } });
        sound(G, 'lit', 1, null, { n: 2 });
      }
    });
  }
}

// ------------------------------------------------------------------------------------------------- multiballs
function addMultiballs(G, n) {
  for (let k = 0; k < n; k++) after(G, 0.5 + k * 1.1, () => autoLaunch(G, 0.4, undefined, { mb: true }), { mb: true });
}

function startArlington(G, heldBallId) {
  const h = G.T.holes.find((q) => q.name === 'lock');
  G.ball.mbRestart = null;
  clearOpp(G, 'lock');
  G.mb = { kind: 'arlington', jackpot: 75000 + 25000 * G.f.towerLevel, jackpotLit: true, t0: G.t }; G.f.mbs[0]++;
  dmd(G, 'ARLINGTON MULTIBALL', 'RAMP JACKPOTS', 2600, 3, 'multiball');
  after(G, 2.8, () => dmd(G, 'THE ARLINGTON', fact(G.f.mbs[0] % 2 ? 'arlington' : 'three'), 1800, 1)); sound(G, 'multiball', 1, undefined, { sw: 'lock' }); show(G, 'multiball', 2600);
  startBallSave(G, tune(G).saveSecsMulti, 1.4);
  holdThen(G, heldBallId, 1.6, h.kickAngle, h.kickSpeed);
  addMultiballs(G, 2);
  cue(G, { k: 'mb', kind: 'arlington', on: true });
}

function startGrandSoak(G) {
  if (!singleBall(G)) return false;
  G.ball.mbRestart = null;
  const mult = G.f.grandSoakMult > 1 ? 1.5 : 1;
  G.f.grandSoakLit = false; G.f.grandSoakMult = 1;
  G.mb = { kind: 'soak', hit: new Array(8).fill(0), superLit: false, mult, t0: G.t }; G.f.mbs[1]++;
  dmd(G, 'GRAND SOAK', mult > 1 ? '1.5X BATHHOUSES' : 'HIT BATHHOUSES', 2400, 3, { kind: 'multiball', id: 'soak' }); sound(G, 'multiball', 1, undefined, { sw: 'vapors' }); show(G, 'multiball', 2400);
  startBallSave(G, tune(G).saveSecsMulti, 1.4);
  addMultiballs(G, 1);
  cue(G, { k: 'mb', kind: 'soak', on: true });
}

function offerMultiballRestart(G) {
  const mb = G.mb;
  if (!mb) return;
  G.mb = null;
  dropTimers(G, (q) => !q.mb);   // the multiball is over: its balls still to be fed are not launched (W2-B22, W1-P-N01's single-ball rule)
  cue(G, { k: 'mb', kind: mb.kind, on: false });
  if (mb.kind === 'arlington') lightFirstLock(G);   // OQ-WF7-W2-01: lock 1 is lit again after an Arlington
  G.ball.mbRestart = { kind: mb.kind, until: G.t + MB_RESTART_SECS, jackpot: mb.jackpot || 0, hit: mb.hit ? [...mb.hit] : null, superLit: !!mb.superLit, mult: mb.mult || 1, tickSec: null };
  dmd(G, 'RESTART MULTIBALL', 'ARLINGTON OR VAPORS', 2000, 3);
  sound(G, 'hurry');
}

function restartMultiball(G, heldBallId, hole) {
  const mr = G.ball.mbRestart;
  if (!mr || G.t > mr.until || !singleBall(G)) return false;
  G.ball.mbRestart = null;
  if (mr.kind === 'arlington') {
    G.mb = { kind: 'arlington', jackpot: mr.jackpot || (75000 + 25000 * G.f.towerLevel), jackpotLit: true, t0: G.t, restarted: true };
    dmd(G, 'MULTIBALL RESTARTED', 'RAMP JACKPOTS', 2200, 3, 'multiball');
    addMultiballs(G, 2);
  } else {
    G.mb = { kind: 'soak', hit: mr.hit ? [...mr.hit] : new Array(8).fill(0), superLit: !!mr.superLit, mult: mr.mult || 1, t0: G.t, restarted: true };
    dmd(G, 'MULTIBALL RESTARTED', 'HIT BATHHOUSES', 2200, 3, { kind: 'multiball', id: 'soak' });
    addMultiballs(G, 1);
  }
  sound(G, 'multiball', 1, undefined, hole && hole.name ? { sw: hole.name } : undefined); show(G, 'multiball', 2200);
  startBallSave(G, Math.min(tune(G).saveSecsMulti, 8), 1.4);   // brief restart save (0 on Expert, CD-WF1-05)
  holdThen(G, heldBallId, 1.6, hole.kickAngle, hole.kickSpeed);
  cue(G, { k: 'mb', kind: mr.kind, on: true, restarted: true });
  return true;
}

// W1-S2-02: the wizard pauses a running mode instead of forfeiting it; the mode's clock stands still until the Valley is over
function pauseMode(G) { if (G.mode && G.mode.paused == null) G.mode.paused = G.t; }
function resumeMode(G) {
  const m = G.mode;
  if (!m || m.paused == null) return;
  const d = G.t - m.paused;
  m.t0 += d; m.end += d;
  for (const k of ['nextMove', 'nextTick', 'nextShift']) if (m.data[k] != null) m.data[k] += d;
  if (m.data.surge) m.data.surge = m.data.surge.map((s) => s + d);
  if (m.data.surge2) m.data.surge2 = m.data.surge2.map((s) => s + d);
  delete m.paused;
}
/** Seconds a mode has left: a paused mode's clock is stopped. */
export const modeLeft = (G, m = G.mode) => (m ? Math.max(0, m.end - (m.paused ?? G.t)) : 0);

function startValley(G) {
  const f = G.f;
  G.ball.mbRestart = null;
  f.wizardLit = false;
  clearOpp(G, 'wizard');
  pauseMode(G);
  G.mb = { kind: 'valley', t0: G.t, end: G.t + WIZARD.secs, mult: 1, total: 0, shots: 0, superCollect: false }; f.mbs[2]++;
  dmd(G, 'VALLEY OF THE VAPORS', 'ALL SHOTS LIT', 3000, 3, 'wizard'); sound(G, 'wizard', 1, undefined, { sw: 'vapors' }); show(G, 'wizard', 3000);
  startBallSave(G, tune(G).saveSecsMulti && tune(G).saveSecsMulti + 5, 1.6);   // the wizard's is 5 s longer
  addMultiballs(G, 2);
  cue(G, { k: 'mb', kind: 'valley', on: true });
}

/** W2-S5-02: single armed predicate for Valley of the Vapors scoop collect (6+ shots or Row Super Collect). */
export const valleyCollectArmed = (G) => !!(G && G.scene === 'game' && G.mb && G.mb.kind === 'valley' && !G.mb.cooldown && (G.mb.shots >= 6 || G.mb.superCollect));
/** W2-P-N02: single active predicate for the 10 s two-hole Multiball Restart rescue offer (Arlington or The Vapors). */
export const multiballRescueActive = (G) => !!(G && G.scene === 'game' && !G.player.tilted && !G.mb && G.ball && G.ball.mbRestart && G.t <= G.ball.mbRestart.until && singleBall(G));

function valleyShot(G, name) {
  const mb = G.mb;
  if (name === 'vapors' && valleyCollectArmed(G)) {
    const superC = !!mb.superCollect;
    const v = score(G, mb.total * (superC ? 2 : 1)); G.f.jackpots++;
    dmd(G, superC ? 'VALLEY SUPER COLLECT' : 'VALLEY COLLECTED', fmt(v), 3000, 3, 'jackpot'); sound(G, superC ? 'valleySuperCollect' : 'valleyCollect', 1, undefined, { sw: 'vapors' }); show(G, 'wizard', 2500);   // W6-S5-04: the Valley's own collect cues, the top two rungs of the award ladder (audio.js RANK)
    mb.total = 0; mb.shots = 0; mb.superCollect = false;
    return;
  }
  const effMult = Math.min(WIZARD.maxMult, mb.mult * boilMult(G));
  const v = WIZARD.shot * effMult;
  mb.total += v; mb.shots++;
  score(G, v);
  sound(G, 'valleyHit', 1, undefined, { n: Math.min(8, mb.shots) });
  if (mb.shots === 6 && !mb.superCollect) sound(G, 'valleyReady', 1, null);
  dmd(G, 'VALLEY OF THE VAPORS', fmt(mb.total) + (mb.superCollect ? ' · SUPER' : mb.shots >= 6 ? ' · VAPORS' : ''), 900, 2);
}

function tickMultiball(G) {
  const mb = G.mb;
  if (mb.kind === 'valley') {
    if (mb.cooldown) {
      if (ballsInPlay(G) <= 1) endMultiball(G);
      return;
    }
    const mult = 1 << Math.min(WIZARD.maxDoublings, Math.floor((G.t - mb.t0) / WIZARD.doubleEvery));
    if (mult > mb.mult) sound(G, 'multUp', 1, null, { n: Math.log2(mult) });   // the multiplier doubles, a step higher each time
    mb.mult = mult;
    // W1-S3-01: the last five seconds of the Valley are counted down once a second, as a mode's are
    const left = mb.end - G.t;
    if (left <= 5 && left > 0) { const sec = Math.ceil(left); if (mb.tickSec !== sec) { mb.tickSec = sec; sound(G, 'countTick', 1, null, { n: sec }); } }
    if (G.t > mb.end) {
      // W1-P-N01: wizard scoring and ball save stop at timeout, remaining pot is announced, and a cooldown holds until single-ball play resumes Round 2
      const pot = mb.total;
      mb.total = 0; mb.shots = 0;
      G.ball.saveUntil = 0;
      dropTimers(G, (q) => !q.mb);
      dmd(G, 'THE VAPORS CLEAR', pot > 0 ? 'UNCOLLECTED ' + fmt(pot) : '', 1800, 2);
      sound(G, 'vaporsClear', 1, null);
      if (ballsInPlay(G) <= 1) endMultiball(G);
      else { mb.cooldown = true; cue(G, { k: 'mb', kind: 'valley', on: false }); }
    }
  }
}

function endMultiball(G, lastBall = false) {
  const mb = G.mb;
  if (!mb) return;
  G.mb = null;
  dropTimers(G, (q) => !q.mb);   // an ended multiball feeds no more balls (W2-B22, W1-P-N01's single-ball rule)
  cue(G, { k: 'mb', kind: mb.kind, on: false });
  // W6-P-N02: a Valley that ends by draining to one ball (or its last) forfeits its pot as a timeout does, and says so the same way (W1-P-N01, wf-1
  // CONTRACT section 4: the uncollected pot on the DMD); a timeout has already said it and emptied the pot (mb.total 0, the cooldown). No rule change.
  if (mb.kind === 'valley' && !mb.cooldown && mb.total > 0) { dmd(G, 'THE VAPORS CLEAR', 'UNCOLLECTED ' + fmt(mb.total), 1800, 2); sound(G, 'vaporsClear', 1, null); }
  dmd(G, mb.kind === 'valley' ? 'WIZARD MODE OVER' : 'MULTIBALL OVER', '', 1400, 2); sound(G, 'mbEnd', 1, null);
  if (mb.kind === 'arlington') lightFirstLock(G);   // OQ-WF7-W2-01: lock 1 is lit again after an Arlington
  if (mb.kind === 'valley') {
    G.f.roundModeBonus = (G.f.roundModeBonus || 0) + modeBonusOf(G.f);   // W6-P-N02: bank completed-round mode bonus before resetting Round 2 mode arrays
    G.f.modesPlayed = [0, 0, 0, 0, 0, 0]; G.f.modesWon = [0, 0, 0, 0, 0, 0]; G.f.modeCarry = [0, 0, 0, 0, 0, 0]; G.f.nextMode = 0; G.f.held = null;
    // W6-P-N03 (CD-WF6-26): a Valley tilted out of is not a finished one. It earns no wizard credit (Records' 'Wizard rounds finished', the Round Two
    // goal), but the ladder above is reset and the round below goes up all the same, so the game cannot stall on a ladder it has already won
    if (!G.player.tilted) G.f.wizards++;
    if (roundOf(G) < ROUND.max) { G.f.round = roundOf(G) + 1; const rx = ROUND_REMIX[G.f.round]; after(G, 1.6, () => { dmd(G, 'ROUND ' + (G.f.round + 1), rx ? rx.label : 'GOALS AND VALUES UP', 2000, 3); sound(G, 'lit', 1, null, { n: 2 }); }, { bonus: lastBall }); }   // ended by the last ball draining, it is said during the bonus count
    resumeMode(G);   // W1-S2-02: a mode the wizard paused runs on with the time it had left
  }
}

// ------------------------------------------------------------------------------------------------- player input
export function flipper(G, side, down, at) {
  if (down && G.scene === 'bonus' && skipBonus(G)) return;   // before the tilt check: a tilted ball's NO BONUS can be skipped too
  if (G.player.tilted && down) { if (G.scene === 'game') sound(G, 'tiltClick', 1, flipX(G, side), { y: FLIP_Y }); return; }
  let wasHeld = false;
  if (!down) {
    const q = G.w.pending.filter((p) => p.key === side);
    if (q.length) wasHeld = !!q[q.length - 1].down;
    else { const f = G.w.flippers.find((x) => x.side === side); wasHeld = !!(f && f.held); }
  }
  if (at != null) queueInput(G.w, at, (w) => setFlipper(w, side, down), side, down);
  else setFlipper(G.w, side, down);
  if (down && G.scene === 'game') { laneChange(G, side === 'R' ? 1 : -1); sound(G, 'flip', 1, flipX(G, side), { y: FLIP_Y }); }
  if (!down && wasHeld && G.scene === 'game') sound(G, 'flipDown', 1, flipX(G, side), { y: FLIP_Y });
}

// The plunger is the player's only while an uncommitted served ball, the only one on the table, waits in the shooter lane: a saved, kicked back,
// multiball, or already-committed departing ball in the lane is not eligible for a manual draw (W5-S3-01 / W4-S2-03). The Launch button shows on the same rule.
export const launchReady = (G) => G.scene === 'game' && G.ball.inLane && !G.ball.fed && G.w.plunger.vel === 0 && G.w.balls.length === 1 &&
  G.w.balls.some((b) => G.ball.plungeCommitted !== b.id && !b.held && b.layer === LAYER.FIELD && b.x > 480 && b.y < 150);

export function plunger(G, holding) {
  if (G.scene !== 'game' || (holding && !launchReady(G))) return false;
  const was = G.w.plunger.holding;
  if (holding && was) return true;
  setPlunger(G.w, holding);
  if (!holding && was) {
    G.ball.plungeCommitted = (G.w.balls[0] ? G.w.balls[0].id : G.ball.serveId) ?? true;
    sound(G, 'plunger', 1, SHOOTER.x, { y: SHOOTER.y });
  }
  return holding ? G.w.plunger.holding : was;
}

export function plungerCancel(G) {
  const seat = G.ball.inLane && plungerSeat(G.w, G.ball.serveId);
  const pulled = cancelPlunger(G.w, seat || null);
  if (pulled > 0 && G.scene === 'game') {
    const frac = Math.min(1, pulled / (G.w.plunger.maxPull || 50));
    sound(G, 'plungerRelax', Math.max(0.25, frac), SHOOTER.x, { y: SHOOTER.y });
    cue(G, { k: 'plungerCancel', from: pulled, ball: seat ? seat.id : null });
  }
  return pulled;
}

export function nudge(G, dir) {
  if (G.scene !== 'game' || G.player.tilted) return;
  const n = tune(G).nudge, v = { left: [-n, 60], right: [n, 60], up: [0, 300] }[dir] || [0, 300];
  physNudge(G.w, v[0], v[1]);
  cue(G, { k: 'nudge', dir });
  const nx = dir === 'left' ? G.T.width * 0.2 : dir === 'right' ? G.T.width * 0.8 : null;
  sound(G, 'nudge', 1, nx);
  const p = G.player;
  p.bob += 1;
  if (p.bob > 2.0) {
    p.bob = 1;
    p.warnings++;
    if (p.warnings > tune(G).tiltAfter) tilt(G);
    else { dmd(G, p.warnings === tune(G).tiltAfter ? 'LAST WARNING' : 'DANGER', 'STOP NUDGING', 1200, 3); sound(G, 'warning'); }   // S2-04: the callout says why (it was DANGER, WARNING n)
  }
}

function tilt(G) {
  G.player.tilted = true;
  G.w.dead = true;
  G.ball.mbRestart = null;
  dropTimers(G, (q) => q.kick);   // only the saucers still have something to do
  for (const f of G.w.flippers) f.held = false;
  // release anything sitting in a saucer
  for (const b of G.w.balls) if (b.held && !b.held.drained) { const h = G.T.holes.find((q) => q.sw === b.held.sw); if (h) holdThen(G, b.id, 0.6, h.kickAngle, h.kickSpeed); }
  if (G.mode) endMode(G, false, true);
  dmd(G, 'TILT', 'NO FLIPPERS, NO BONUS', 3000, 4); sound(G, 'tilt');   // S2-04: it was a bare TILT
  cue(G, { k: 'tilt' });
}

// ------------------------------------------------------------------------------------------------- state
export function gameState(G) {
  return {
    scene: G.scene, t: +G.t.toFixed(3), seed: G.seedValue, difficulty: G.difficulty,
    player: { ...G.player },
    features: { ...G.f, spa: [...G.f.spa], row: [...G.f.row], modesPlayed: [...G.f.modesPlayed], modesWon: [...G.f.modesWon], modeCarry: [...G.f.modeCarry], mbs: [...G.f.mbs], modeWins: [...G.f.modeWins], held: G.f.held && JSON.parse(JSON.stringify(G.f.held)) },
    ball: { ...G.ball, lastMajor: { ...G.ball.lastMajor }, mbRestart: G.ball.mbRestart ? { ...G.ball.mbRestart, hit: G.ball.mbRestart.hit ? [...G.ball.mbRestart.hit] : null } : null },
    mode: G.mode ? { id: G.mode.id, progress: G.mode.progress, need: G.mode.need, phase: G.mode.phase, lit: [...G.mode.lit], left: +modeLeft(G).toFixed(1), paused: G.mode.paused != null, clockPaused: modeClockPaused(G), data: JSON.parse(JSON.stringify(G.mode.data)) } : null,
    mb: G.mb ? { ...G.mb, hit: G.mb.hit ? [...G.mb.hit] : undefined } : null,
    bonus: G.bonus,
    ballsInPlay: ballsInPlay(G),
    physics: snapshot(G.w),
    callouts: [...G.callouts],
  };
}

/** Merge a crafted state (tests): player, features, scene, and optionally physics. */
export function setGameState(G, s) {
  if (s.scene) G.scene = s.scene;
  if (s.player) Object.assign(G.player, s.player);
  if (s.features) { Object.assign(G.f, s.features); syncOpp(G, 'lock'); syncOpp(G, 'eb'); syncOpp(G, 'wizard'); }
  if (s.ball) Object.assign(G.ball, s.ball);
  if (s.physics) restore(G.w, s.physics);
  if (s.mode === null) G.mode = null;
}

export const api = { startMode, startArlington: (G) => startArlington(G, -1), startGrandSoak, startValley, endMultiball, tilt, serve, autoLaunch, endMode };
