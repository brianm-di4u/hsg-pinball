// Headless balance runs: the autoplay bot plays full games on the real rules and physics, and the tool reports ball times,
// scores, drains, how often each mode and multiball is reached and each mode won, the 143 F Boil, the Grand Soak Super Jackpot and the Valley.
// Targets (S3-03, Standard, skill-0.8 bot, 30+ games): an average ball of 35 to 90 s, side drains under 35 percent of drains, and every mode and
// the Arlington reached in at least 20 percent of games. W6-S6-04 (wf-6 CONTRACT sections 4 and 5, WF-1 sections 5 and 7): the gate runs (GATES)
// also play 100 games at skill 0.95 and 100 on raw Expert at 0.8 and at 0.95 (W6-S3-06), keep side drains under 35% on each, count a mode as won from its end cue (not its
// start), and gate the Boil, the Grand Soak Super and the Valley. A target the table misses stays red until the table meets it or the owner
// records it (CD-WF6-10); the owner-tracked lines (OWNER_TRACKED, each with its owner decision, rulings 71 and 79) are listed but do not fail --check.
//   node tools/balance.mjs [--games 30] [--skill 0.8] [--seed 1] [--difficulty standard] [--ladder] [--check] [--targets] [--json]
//   --tune kickbacks=0,saveSecs=10   override a number of the Standard tuning (rules.js STANDARD) for this run
//   --fixed    every game starts its mode ladder at Soak (the game before CL-02); by default the start rotates, as it does for a player
//   --ladder   the skill ladder 0.4, 0.6, 0.8, 0.95 in one table
//   --check    play the GATES runs (their own sizes and skills; --seed, --tune and --fixed apply), measure the shot-window floors, and exit 1 if a target is
//              missed, the lines on OWNER_TRACKED aside (each printed with its decision id)
//   --targets  the same runs, and exit 1 if any target is missed, the owner-tracked lines too (it is not part of npm run verify)
// W6-S3-09 (CD-WF6-15): every run reports each aimed shot's in-play made rate beside its static window (shot-map --aim) and the rate that window predicts
// for the bot's aim, and flags a shot made under half its prediction; validateMakes() drives each shot from its window on a headless trace of the real
// rules and checks the make rule hears it. The bot (sim/bot.js) aims only at a ball rolling slowly on its bat (AIM_SPEED), as the windows are measured.
//   node tools/balance.mjs --makes   the make-rule check alone (every window, both flippers, roll and cradle)
//   npm run balance  is  node tools/balance.mjs --ladder;  npm run balance:check  is  node tools/balance.mjs --check (npm run sim and npm run verify run it too);  npm run balance:targets  is  node tools/balance.mjs --targets
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, flipper, MODES, STANDARD } from '../src/js/sim/rules.js';
import { createBot, AIM } from '../src/js/sim/bot.js';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { TICK, LAYER, setFlipper } from '../src/js/sim/physics.js';
import { aimWindows, rollShot } from './shot-map.mjs';

export const TARGETS = { ballMin: 35, ballMax: 90, sideMax: 0.35, reachMin: 0.2, rotatedReachMin: 0.1,
  winMin: 0.25, boilsMin: 0.5, superMin: 0.2, valleyMin: 0.1, reserveCradleMin: 0.25 };   // reserveCradleMin: W6-P-N02's acceptance, an aimed left-cradle Reserve Street shot made 25% of the time at skill 0.95 (owner-tracked, OQ-WF6-R2-05)   // W6-S6-04 / W6-S3-05: each mode won in 25% of its starts, 0.5 Boils a game, a Super in 20% of Grand Soaks, the Valley played in 10% of games (wf-6 CONTRACT section 4)   // rotatedReachMin (CL-02): with the ladder starting at a different mode each game, every mode is reached in at least this share of games   // ballMin was 40, was lowered to 30 when C4-03 cut the kickbacks from three to one a side (the ball is shorter by design: 40.7 s measured), and is 35 from K-02 so a real drop is noticed
// the sound the rules play when each aimed shot is made (rules.js major(), vapors(), lockHole(), bathhouse()); tests/pipeline-w5-b01 drives each shot's switch and checks it
// (W6-P-N01: Reserve was keyed to 'orbit' from f2cbcd3 on, so a coincidental orbit counted as a Reserve make and no real one did). The Vapors and the lock share 'saucer'.
export const SHOT_SOUND = { vapors: 'saucer', lock: 'saucer', ramp: 'rampMade', orbit: 'orbit', reserve: 'reserve', bh: 'target' };
const BH = new Set(BATHHOUSES);
export const LADDER = [0.4, 0.6, 0.8, 0.95];
const T = compileTable(spec);
// W6-S3-09: a shot counts as made when its own target answers within MAKE_SECS of the aimed flip: its SHOT_SOUND, and for the two saucers that share
// 'saucer' the one nearer the sound (the sound is placed at the ball), and for a bathhouse its own flash (every house plays 'target', so the sound
// alone counted any house as the aimed one). validateMakes() checks the rule against headless traces.
export const MAKE_SECS = 1.6;
const HOLES = Object.fromEntries(T.holes.map((h) => [h.name, h]));
export function madeBy(shot, c) {
  if (BH.has(shot)) return c.k === 'flash' && c.name === 'bh' + shot;
  if (c.k !== 'sound' || c.name !== SHOT_SOUND[shot]) return false;
  if (shot !== 'vapors' && shot !== 'lock') return true;
  const d = (h) => Math.hypot(c.x - h.x, c.y - h.y), twin = shot === 'vapors' ? 'lock' : 'vapors';
  return c.x != null && c.y != null && d(HOLES[shot]) < d(HOLES[twin]);
}
// W1-S3-04: physical switch -> aimed shot attribution bound 1-to-1 to the shooting ball (CD-WF1-15).
export function switchToShot(swName) {
  if (!swName) return null;
  if (swName === 'vapors' || swName === 'lock' || swName === 'reserve') return swName;
  if (swName === 'rampMade') return 'ramp';
  if (swName === 'orbitTop') return 'orbit';
  if (swName.startsWith('bh') && BH.has(swName.slice(2))) return swName.slice(2);
  return null;
}
const REBOUND_SW = /^(bh|bumper|sling|vapors$|lock$|rampMade$|orbitTop$|reserve$|spinner$|lane[SPA]$)/;
export function recordAttempt(aimed, flip, t) {
  if (flip.ball != null) {
    for (const a of aimed) if (!a.hit && !a.superseded && a.ball === flip.ball) a.superseded = true;
  }
  const rec = { ...flip, t, hit: false, direct: false, rebound: false, superseded: false, hitAt: null, hitVia: null, legacyHit: false, priorSwitches: [] };
  aimed.push(rec);
  return rec;
}
export function attributeSwitchEvent(aimed, swName, ballId, t) {
  if (!swName || ballId == null) return null;
  const shot = switchToShot(swName);
  let matched = null;
  for (let i = aimed.length - 1; i >= 0; i--) {
    const a = aimed[i];
    if (a.hit || a.superseded || a.ball !== ballId) continue;
    if (t < a.t || t - a.t >= MAKE_SECS) continue;
    if (shot && a.shot === shot) {
      a.hit = true; a.hitAt = t; a.hitVia = swName;
      a.rebound = a.priorSwitches.length > 0; a.direct = !a.rebound;
      matched = a;
      break;
    }
    if (REBOUND_SW.test(swName)) a.priorSwitches.push(swName);
  }
  return matched;
}
function tapWorldEvents(G, onEvent) {
  const evs = G.w.events, origPush = evs.push.bind(evs);
  evs.push = (...items) => { for (const e of items) onEvent(e); return origPush(...items); };
}
// W1-S3-02: classify last physical switch route leading into a drain, side bucket, and first intervention window
export function classifyRoute(swName) {
  if (!swName || swName === 'outL' || swName === 'outR') return null;
  if (swName === 'orbitDown' || swName === 'orbitTop' || swName === 'spinner') return 'orbit';
  if (swName === 'shooterLane') return 'launch';
  if (swName === 'slingL' || swName === 'slingR') return 'sling';
  if (swName === 'vapors' || swName === 'vaporsEnter' || swName === 'lock' || swName === 'lockEnter') return 'saucer';
  if (swName.startsWith('bumper') || /^lane[SPA]$/.test(swName)) return 'bumpers';
  if (swName.startsWith('bh')) return 'bank';
  if (swName === 'rampEnter' || swName === 'rampMade' || swName === 'wireDrop') return 'ramp';
  if (swName === 'reserve') return 'reserve';
  if (swName === 'inL' || swName === 'inR') return 'inlane';
  return 'other';
}
export function drainSide(x) {
  return x == null ? 'other' : x < 60 ? 'outL' : x > 425 ? 'outR' : x > 180 && x < 305 ? 'center' : 'other';
}
// W1-S3-03: split ball duration into mutually exclusive tick phases (live, replacement, cradle, multiball) plus regulation vs extra-ball turns
export function inShooterCorridor(b) {
  return !!(b && !b.held && b.layer === LAYER.FIELD && b.x > 479 && b.y < 872);
}
export function isCradled(G) {
  const flips = G && G.w && G.w.flippers;
  if (!flips) return false;
  for (const f of flips) {
    if (!f.held) continue;
    for (const b of G.w.balls) {
      if (!b.held && b.layer === LAYER.FIELD && Math.hypot(b.x - f.x, b.y - f.y) < f.len + 28 && Math.hypot(b.vx, b.vy) < 400) return true;
    }
  }
  return false;
}
export function classifyBallTick(G) {
  const balls = (G && G.w && G.w.balls) || [];
  if ((G && G.mb) || balls.length > 1) return 'multiball';
  if (balls.length === 0 || balls.every(inShooterCorridor)) return 'replacement';
  if (isCradled(G)) return 'cradle';
  return 'live';
}
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : 0; };

// W6-S6-04 / W6-S3-05: the gate counts. A mode counts as won from its end cue (won); a held mode (drained with something made, rules.js holdMode)
// is not an end, and its next start is a start. The Boil counts from its sound; a Grand Soak from its start (a Restart Multiball is the same Grand Soak)
// and its Super Jackpot from the SUPER JACKPOT display. `g` is the game's own count ({ seen, wins, boils, soak }).
export const emptyTally = () => ({ modes: {}, ends: Object.fromEntries(MODES.map((m) => [m.id, { ends: 0, wins: 0 }])), boils: 0, soaks: 0, soakSupers: 0, supers: 0 });
export const gameTally = () => ({ seen: new Set(), wins: 0, boils: 0, soak: null });
export function tallyCue(agg, g, c) {
  if (c.k === 'mode' && c.on) { agg.modes[c.id] = (agg.modes[c.id] || 0) + 1; g.seen.add(c.id); }
  if (c.k === 'mode' && !c.on && !c.held && agg.ends[c.id]) { agg.ends[c.id].ends++; if (c.won) { agg.ends[c.id].wins++; g.wins++; } }
  if (c.k === 'mb' && c.on && c.kind === 'soak' && !c.restarted) { agg.soaks++; g.soak = { super: false }; }
  if (c.k === 'dmd' && c.text === 'SUPER JACKPOT') { agg.supers++; if (g.soak && !g.soak.super) { g.soak.super = true; agg.soakSupers++; } }
  if (c.k === 'sound' && c.name === 'boil') { agg.boils++; g.boils++; }
}

/** Play `games` full games with a bot of this skill and return the numbers. */
export function simulate({ games = 30, skill = 0.8, seed = 1, difficulty, balls = 3, rotate = false } = {}) {
  const agg = { skill, games, difficulty: difficulty || 'standard', drains: { outL: 0, outR: 0, center: 0, other: 0 }, drainRoutes: {}, scores: [], ballTimes: [], gameTimes: [], cues: {}, mbs: {}, aim: {}, shots: {}, historicalAim: {}, historicalShots: {}, saves: 0, kickbacks: 0, autoFeeds: 0, outlaneHits: 0, tilts: 0, searches: 0, capped: 0,
    reach: Object.fromEntries([...MODES.map((m) => m.id), 'arlington', 'soak multiball', 'valley'].map((k) => [k, 0])), ...emptyTally(), winsPerGame: [], boilGames: 0 };
  const emptyPhase = () => ({ total: 0, live: 0, replacement: 0, serve: 0, refeed: 0, cradle: 0, multiball: 0 });
  const dur = { balls: 0, ...emptyPhase(), regBalls: 0, ebBalls: 0, reg: emptyPhase(), eb: emptyPhase() };
  for (let g = 0; g < games; g++) {
    const G = createGame(T, { seed: seed + g });
    if (difficulty) G.settings.difficulty = difficulty;
    newGame(G, { balls, seed: seed + g, firstMode: rotate ? g % 6 : null });   // the game starts its ladder at a different mode each time (CL-02, rotate); without it every game starts at Soak
    const aimed = [], ballTrack = new Map();
    const trackOf = (id) => { let tr = ballTrack.get(id); if (!tr) { tr = { route: 'other', routeSw: null, routeAt: G.t, firstInt: null, inlane: false }; ballTrack.set(id, tr); } return tr; };
    tapWorldEvents(G, (e) => {
      if (G.scene !== 'game' || e.ball == null) return;
      if (e.t === 'drain') {
        const tr = trackOf(e.ball), side = drainSide(e.x), key = tr.route || 'other';
        const row = (agg.drainRoutes[key] ||= { total: 0, outL: 0, outR: 0, center: 0, other: 0, saved: 0, flipperReach: 0, firstIntSum: 0, firstIntCount: 0 });
        row.total++; row[side]++;
        if (G.t < G.ball.saveUntil) row.saved++;
        if (tr.firstInt != null) { row.flipperReach++; row.firstIntSum += tr.firstInt; row.firstIntCount++; }
        ballTrack.delete(e.ball);
        return;
      }
      if (G.player.tilted || e.sw == null || e.sw < 0) return;
      const swName = T.swName[e.sw];
      attributeSwitchEvent(aimed, swName, e.ball, G.w.time);
      const r = classifyRoute(swName), tr = trackOf(e.ball);
      if (r === 'inlane') {
        tr.inlane = true;
        if (tr.firstInt == null && G.w.time >= tr.routeAt) tr.firstInt = G.w.time - tr.routeAt;
      } else if (r) {
        tr.route = r; tr.routeSw = swName; tr.routeAt = G.w.time; tr.firstInt = null; tr.inlane = false;
      }
    });
    const bot = createBot(G, { skill, seed: 99 + g, onFlip: (f) => recordAttempt(aimed, f, G.t) });
    const gt = gameTally(), seen = gt.seen;
    let ballStart = 0, ticks = 0, isExtraBall = false, cur = emptyPhase();
    while (G.scene !== 'over' && ticks < 60 * 60 / TICK) {
      bot();
      const phase = G.scene === 'game' ? classifyBallTick(G) : null;
      const subRepl = phase === 'replacement' ? (G.ball.launched ? 'refeed' : 'serve') : null;
      tick(G); ticks++;
      if (phase) {
        cur.total += TICK;
        cur[phase] += TICK;
        if (subRepl) cur[subRepl] += TICK;
      }
      for (const b of G.w.balls) {
        if (!b.held && b.layer === 1 && b.y < 200 && b.y > 70 && b.x > 110 && b.x < 375) {
          const tr = ballTrack.get(b.id);
          if (tr && tr.firstInt == null && G.t >= tr.routeAt) tr.firstInt = G.t - tr.routeAt;
        }
      }
      for (const c of G.cues) {
        if (c.k === 'dmd') { agg.cues[c.text] = (agg.cues[c.text] || 0) + 1; if (c.text === 'BALL SAVED') agg.saves++; if (c.text === 'TILT') agg.tilts++; }
        if (c.k === 'autoPull') agg.autoFeeds++;
        tallyCue(agg, gt, c);
        if (c.k === 'mb' && c.on) { agg.mbs[c.kind] = (agg.mbs[c.kind] || 0) + 1; seen.add(c.kind === 'soak' ? 'soak multiball' : c.kind); }
        // Preserve historical cue-based multi-attempt series beside attributed per-ball 1-to-1 series (W1-S3-04)
        for (const a of aimed) if (!a.legacyHit && G.t - a.t < MAKE_SECS && G.t >= a.t && madeBy(a.shot, c)) a.legacyHit = true;
        if (c.k === 'search') agg.searches++;
        if (c.k === 'kickback') { agg.kickbacks++; agg.outlaneHits++; }
        if (c.k === 'sound' && c.name === 'outlane') agg.outlaneHits++;
        if (c.k === 'sound' && c.name === 'drain') { agg.drains[drainSide(G.lastDrainX)]++; }
        if (c.k === 'sound' && c.name === 'shootAgain') isExtraBall = true;
        if (c.k === 'bonus') {
          agg.ballTimes.push(G.t - ballStart);
          ballStart = c.until;
          dur.balls++;
          const bucket = isExtraBall ? dur.eb : dur.reg;
          if (isExtraBall) dur.ebBalls++; else dur.regBalls++;
          for (const k of ['total', 'live', 'replacement', 'serve', 'refeed', 'cradle', 'multiball']) {
            dur[k] += cur[k];
            bucket[k] += cur[k];
          }
          cur = emptyPhase();
          isExtraBall = false;
        }
      }
      G.cues.length = 0;
    }
    if (ticks >= 60 * 60 / TICK) agg.capped++;
    for (const a of aimed) {
      const k = (BH.has(a.shot) ? 'bathhouse' : a.shot) + '/' + a.from + (a.speed < 400 ? '' : '+fast');
      const e = (agg.aim[k] ||= { tried: 0, made: 0, direct: 0, rebound: 0 }); e.tried++; if (a.hit) { e.made++; if (a.rebound) e.rebound++; else e.direct++; }
      const he = (agg.historicalAim[k] ||= { tried: 0, made: 0 }); he.tried++; if (a.legacyHit) he.made++;
      const sk = a.shot + ' ' + a.from + ' ' + a.side;
      const s = (agg.shots[sk] ||= { tried: 0, made: 0, direct: 0, rebound: 0 }); s.tried++; if (a.hit) { s.made++; if (a.rebound) s.rebound++; else s.direct++; }   // W1-S3-04: per shot, feed, flipper, direct/rebound
      const hs = (agg.historicalShots[sk] ||= { tried: 0, made: 0 }); hs.tried++; if (a.legacyHit) hs.made++;
    }
    agg.scores.push(G.player.score); agg.gameTimes.push(G.t); agg.winsPerGame.push(gt.wins); if (gt.boils) agg.boilGames++;
    for (const k of seen) agg.reach[k]++;
  }
  const d = agg.drains, total = d.outL + d.outR + d.center + d.other;
  const drainRoutes = Object.fromEntries(Object.entries(agg.drainRoutes).map(([k, v]) => [k, {
    total: v.total, outL: v.outL, outR: v.outR, center: v.center, other: v.other,
    sideShare: v.total ? +((v.outL + v.outR) / v.total).toFixed(3) : 0,
    saved: v.saved, flipperReach: v.flipperReach,
    firstIntAvg: v.firstIntCount ? +(v.firstIntSum / v.firstIntCount).toFixed(3) : null,
  }]));
  const bN = dur.balls || 1, tAll = dur.total || 1;
  const phaseSummary = (k) => ({ total: +dur[k].toFixed(3), avg: +(dur[k] / bN).toFixed(3), share: +(dur[k] / tAll).toFixed(4) });
  const turnSummary = (count, bucket) => ({
    count, total: +bucket.total.toFixed(3), avg: count ? +(bucket.total / count).toFixed(3) : 0,
    perGame: +(bucket.total / games).toFixed(3), share: +(bucket.total / tAll).toFixed(4),
    live: +bucket.live.toFixed(3), replacement: +bucket.replacement.toFixed(3), cradle: +bucket.cradle.toFixed(3), multiball: +bucket.multiball.toFixed(3),
  });
  const duration = {
    balls: dur.balls, total: +dur.total.toFixed(3), avg: dur.balls ? +(dur.total / dur.balls).toFixed(3) : 0,
    live: phaseSummary('live'),
    replacement: { ...phaseSummary('replacement'), serveTotal: +dur.serve.toFixed(3), serveAvg: +(dur.serve / bN).toFixed(3), refeedTotal: +dur.refeed.toFixed(3), refeedAvg: +(dur.refeed / bN).toFixed(3) },
    cradle: phaseSummary('cradle'),
    multiball: phaseSummary('multiball'),
    regulation: turnSummary(dur.regBalls, dur.reg),
    extraBall: turnSummary(dur.ebBalls, dur.eb),
  };
  return { ...agg, drainRoutes, duration, rotate, drainTotal: total, sideShare: total ? (d.outL + d.outR) / total : 0, ballAvg: avg(agg.ballTimes), ballMedian: pct(agg.ballTimes, 0.5), ballP10: pct(agg.ballTimes, 0.1), ballP90: pct(agg.ballTimes, 0.9),
    scoreAvg: avg(agg.scores), scoreMedian: pct(agg.scores, 0.5), scoreP90: pct(agg.scores, 0.9), gameAvg: avg(agg.gameTimes), reachShare: Object.fromEntries(Object.entries(agg.reach).map(([k, v]) => [k, v / games])),
    winShare: Object.fromEntries(Object.entries(agg.ends).map(([k, e]) => [k, agg.modes[k] ? e.wins / agg.modes[k] : 0])), winsAvg: avg(agg.winsPerGame), boilsPerGame: agg.boils / games,
    superShare: agg.soaks ? agg.soakSupers / agg.soaks : 0, valleyShare: agg.reach.valley / games };
}

// W6-S6-04: the gate runs. Each lists the targets it is held to: the wf-6 CONTRACT section 4 numbers name skill 0.95 for the Super and the Valley and
// raw Expert (at 0.8 and, from W6-S3-06, 0.95; CONTRACT section 5 gate 5) for side drains only; on a run a target is not listed for, its number is printed
// and not gated. A run's own size is its `games`.
export const GATES = [
  { id: 'standard-0.8', label: 'Standard, skill 0.8', games: 30, skill: 0.8, checks: ['ball', 'side', 'reach', 'wins', 'boil'] },
  { id: 'standard-0.95', label: 'Standard, skill 0.95', games: 100, skill: 0.95, checks: ['side', 'wins', 'boil', 'super', 'valley', 'reserve'] },
  { id: 'expert-0.8', label: 'raw Expert, skill 0.8', games: 100, skill: 0.8, difficulty: 'expert', checks: ['side'] },
  // W6-S3-06 (OQ-WF6-R3-03): raw Expert at skill 0.95 too, held to the side-drain ceiling only; the report gives its left:right split, which is not gated
  { id: 'expert-0.95', label: 'raw Expert, skill 0.95', games: 100, skill: 0.95, difficulty: 'expert', checks: ['side'] },
];
// W6-S6-04 (3): the WF-1 section 5 / 7.2 shot-window floors (wf-6 CONTRACT section 4), asserted as minimums, never pinned (CD-WF6-10), measured with
// tools/shot-map.mjs --aim. [shot, feed, flippers (the widest of them counts), floor, why]. tests/pipeline-w2-b08 holds the table to them; --check and --targets
// measure them too, so one report names every target.
export const WINDOW_FLOORS = [
  ['ramp', 'roll', 'L', 0.06, 'a left rolling ball, CONTRACT section 4'],
  ['ramp', 'cradle', 'L', 0.04, 'the left cradle, CONTRACT section 4'],
  ['lock', 'roll', 'LR', 0.06, 'WF-1 section 5: roll and cradle'],
  ['lock', 'cradle', 'LR', 0.06, 'WF-1 section 5: roll and cradle'],
  ['reserve', 'roll', 'L', 0.06, 'WF-1 section 5: roll and cradle, from the left flipper (W6-P-N02)'],
  ['reserve', 'cradle', 'L', 0.06, 'WF-1 section 5: roll and cradle, from the left flipper (W6-P-N02)'],
];
export const HOUSE_FLOOR = 0.03;   // each bathhouse, on at least one roll or cradle feed of either flipper (WF-1 section 5; W6-S2-02)

// OWNER-TRACKED TARGETS (STANDARDS ruling 79; the owner's decisions in OWNER-DECISIONS.json). A line here is listed, not loosened: its target keeps its number
// and is measured on every run, and a miss is printed as 'owner-tracked (<decision>): <miss>'. npm run balance:check (and so npm run verify and the CI
// check) does not fail on these lines; npm run balance:targets still exits 1 while any of them is missed. Every other target (ball time and side drains
// off the gates their lines name, reach, rotated reach, the Arlington, the Boil, the ramp and Reserve window floors, the keep list) stays strict. tests/pipeline-w5-b01 pins this list
// exactly (adding or dropping a line fails it); the release report and the release PR name every line. A line is either a gate check
// ({ gate, check }: a GATES run and a CHECKS name) or a shot-window floor ({ window }: '<shot> <feed>' of WINDOW_FLOORS, or 'bh<house>' for HOUSE_FLOOR).
export const OWNER_TRACKED = [
  // OQ-WF6-R2-04 ('Track for later'): the mode-win lines, each mode won in 25% of its starts; fixed in the WF-1 retrofit with throughput levers (W6-S3-04)
  { gate: 'standard-0.8', check: 'wins', decision: 'OQ-WF6-R2-04' },
  { gate: 'standard-0.95', check: 'wins', decision: 'OQ-WF6-R2-04' },
  // OQ-WF6-R2-05 ('Later, in WF-1'): today's geometry stays for this release; the 8-of-8 Super (CD-WF6-07) waits for the Vapors/Superior move
  { gate: 'standard-0.95', check: 'super', decision: 'OQ-WF6-R2-05' },
  // OQ-WF6-R2-01 (ruling 71): the Valley's throughput belongs to the WF-1 retrofit (wf-6 CONTRACT section 6)
  { gate: 'standard-0.95', check: 'valley', decision: 'OQ-WF6-R2-01' },
  // OQ-WF6-R2-05: Reserve Street aimed from the left cradle in play (W6-P-N02's acceptance, 25% at skill 0.95); its static windows meet their floors
  { gate: 'standard-0.95', check: 'reserve', decision: 'OQ-WF6-R2-05' },
  // OQ-WF6-R2-05 (ruling 79): the window floors only the deferred Vapors/Superior move and the WF-1 geometry can lift; the lock goes with them
  { window: 'lock roll', decision: 'OQ-WF6-R2-05' },
  { window: 'lock cradle', decision: 'OQ-WF6-R2-05' },
  { window: 'bhSuperior', decision: 'OQ-WF6-R2-05' },
  { window: 'bhHale', decision: 'OQ-WF6-R2-05' },
  { window: 'bhOzark', decision: 'OQ-WF6-R2-05' },
  { window: 'bhLamar', decision: 'OQ-WF6-R2-05' },
  // OQ-WF6-R3-03 ('Track now, fix in WF-1'): side drains on raw Expert at skill 0.95 (39% at 571c225, over the 35% ceiling) since the wave-5 orbit guide drops
  // its returns on the left sling; the guide's exit is re-aimed in the WF-1 retrofit, and the owner's Expert play check covers it by hand. On this gate only:
  // side drains stay strict on every other run
  { gate: 'expert-0.95', check: 'side', decision: 'OQ-WF6-R3-03' },
  // OQ-WF6-R3-04 ('Track both for later', STANDARDS ruling 88): two strict lines the honest bot of W6-S3-09 (9eea8d1) turned red, each on its own gate only;
  // pacing and the orbit-guide exit are re-tuned in the WF-1 retrofit. The Standard skill-0.8 ball time (107.4 s at 9eea8d1 against 35-90 s; 51.0 s with
  // the bot before W6-S3-09): ball time is held on no other gate run. Side drains on raw Expert at skill 0.8 (42% at 9eea8d1, 31% before): side drains stay
  // strict on both Standard runs.
  { gate: 'standard-0.8', check: 'ball', decision: 'OQ-WF6-R3-04' },
  { gate: 'expert-0.8', check: 'side', decision: 'OQ-WF6-R3-04' },
];
/** The owner-tracked line a gate check or a window floor is on, or null. */
export const trackedLine = ({ gate = null, check = null, window = null }) => OWNER_TRACKED.find((o) => (window ? o.window === window : o.gate === gate && o.check === check)) || null;
const tag = (o, m) => (o ? `owner-tracked (${o.decision}): ${m}` : m);
const pc = (v) => (v * 100).toFixed(0) + '%';
// W1-S3-04 (CD-WF1-15): Reserve Street aimed from the left cradle ONLY (never pooling right cradle or rolls).
// Falls back to legacy `aim['reserve/cradle*']` only for synthetic fixtures that omit `r.shots`.
export function reserveCradle(r) {
  if (r.shots && typeof r.shots === 'object') {
    const v = r.shots['reserve cradle L'];
    return v ? [v.made, v.tried] : [0, 0];
  }
  return Object.entries(r.aim || {}).filter(([k]) => /^reserve\/cradle/.test(k)).reduce((s, [, v]) => [s[0] + v.made, s[1] + v.tried], [0, 0]);
}
const CHECKS = {
  ball: (r) => (r.ballAvg < TARGETS.ballMin || r.ballAvg > TARGETS.ballMax ? [`ball time ${r.ballAvg.toFixed(1)} s is outside ${TARGETS.ballMin}-${TARGETS.ballMax} s`] : []),
  side: (r) => (r.sideShare >= TARGETS.sideMax ? [`side drains ${pc(r.sideShare)} are not under ${TARGETS.sideMax * 100}%`] : []),
  reach: (r) => [...MODES.map((m) => m.id), 'arlington'].flatMap((k) => { const min = r.rotate && k !== 'arlington' ? TARGETS.rotatedReachMin : TARGETS.reachMin; return r.reachShare[k] < min ? [`${k} reached in ${pc(r.reachShare[k])} of games, under ${min * 100}%`] : []; }),
  wins: (r) => MODES.flatMap((m) => (r.winShare[m.id] < TARGETS.winMin ? [`${m.id} won in ${pc(r.winShare[m.id])} of its starts (${r.ends[m.id].wins} of ${r.modes[m.id] || 0}), under ${TARGETS.winMin * 100}%`] : [])),
  boil: (r) => (r.boilsPerGame < TARGETS.boilsMin ? [`the Boil ${r.boilsPerGame.toFixed(2)} times a game, under ${TARGETS.boilsMin}`] : []),
  super: (r) => (r.superShare < TARGETS.superMin ? [`a Super Jackpot in ${pc(r.superShare)} of Grand Soaks (${r.soakSupers} of ${r.soaks}), under ${TARGETS.superMin * 100}%`] : []),
  valley: (r) => (r.valleyShare < TARGETS.valleyMin ? [`Valley of the Vapors played in ${pc(r.valleyShare)} of games, under ${TARGETS.valleyMin * 100}%`] : []),
  reserve: (r) => { const [made, tried] = reserveCradle(r), s = tried ? made / tried : 0; return s < TARGETS.reserveCradleMin ? [`Reserve Street aimed from the left cradle made ${made} of ${tried} (${pc(s)}), under ${TARGETS.reserveCradleMin * 100}%`] : []; },
};
const S3_03 = ['ball', 'side', 'reach'];

/** What a run says against the targets: a list of the misses, empty when it meets them all. `checks` names the targets (by default S3-03's:
 * ball time, side drains, reach); `gate` is the GATES run it is judged as: a miss of a line on OWNER_TRACKED starts 'owner-tracked (<decision>): '. */
export function verdict(r, checks = S3_03, gate = null) {
  return checks.flatMap((c) => CHECKS[c](r).map((m) => tag(trackedLine({ gate, check: c }), m)));
}
export const ownerTracked = (m) => /^owner-tracked \([^)]+\): /.test(m);
/** The misses a run fails on: --check (and so verify) on every miss but the owner-tracked lines; --targets (all) on every miss. */
export const failing = (misses, all = false) => misses.filter((m) => all || !ownerTracked(m));

/** The shot-window floors against tools/shot-map.mjs --aim's windows (A): a list of the misses, owner-tracked ones marked as in verdict(). */
export function windowVerdict(A) {
  const width = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0), out = [];
  for (const [shot, mode, sides, min, why] of WINDOW_FLOORS) {
    const best = Math.max(...[...sides].map((s) => width(A[mode][s][shot])));
    if (!(best >= min)) out.push(tag(trackedLine({ window: shot + ' ' + mode }), `${shot} ${mode} ${sides}: widest ${best} (${[...sides].map((s) => s + ' ' + JSON.stringify(A[mode][s][shot] || null)).join(', ')}), floor ${min} (${why})`));
  }
  for (const house of BATHHOUSES) {
    const feeds = ['roll', 'cradle'].flatMap((mode) => ['L', 'R'].map((s) => [mode + ' ' + s, A[mode][s]['bh' + house]])).filter(([, w]) => w);
    const best = Math.max(0, ...feeds.map(([, w]) => width(w)));
    if (!(best >= HOUSE_FLOOR)) out.push(tag(trackedLine({ window: 'bh' + house }), `${house}: widest ${best} (${feeds.map(([k, w]) => k + ' ' + JSON.stringify(w)).join(', ') || 'no window'}), floor ${HOUSE_FLOOR}`));
  }
  return out;
}

// W6-S3-09 (1), wf-6 CONTRACT section 5 gate 7: each aimed shot's in-play made rate beside its static window. The bot aims at the window's middle (sim/bot.js
// AIM) with a spread of (1 - skill) x 0.2 of the bat, so the window (each 0.01 step of it standing for +-0.005) predicts the share of that spread inside it.
// A shot tried MIN_TRIES times or more and made under half of that is flagged; a flag is reported and explained, not gated (it does not fail --check or --targets).
export const MIN_TRIES = 10;
const aimOf = (from, side, shot) => { const a = AIM[from] && AIM[from][side]; return a ? (a[shot] ?? (a.bh && a.bh[shot])) : undefined; };
/** The share of the bot's aim at `aim` (spread by skill) that lands in the window `win` ([first, last] bat positions that make the shot). */
export function predictedRate(win, aim, skill) {
  if (!win || aim == null) return 0;
  const a = win[0] - 0.005, b = win[1] + 0.005, n = (1 - skill) * 0.2;
  if (n <= 0) return aim >= a && aim <= b ? 1 : 0;
  return Math.max(0, Math.min(b, aim + n / 2) - Math.max(a, aim - n / 2)) / n;
}
/** A run's aimed shots, each with its in-play rate, its window in A (tools/shot-map.mjs --aim), endpoint span vs sample points, direct/rebound split, historical comparison, and prediction. */
export function shotTable(r, A) {
  return Object.entries(r.shots || {}).map(([k, v]) => {
    const [shot, from, side] = k.split(' ');
    const win = (A && A[from] && A[from][side] && A[from][side][BH.has(shot) ? 'bh' + shot : shot]) || null;
    const span = win ? +(win[1] - win[0]).toFixed(2) : 0;
    const points = win ? Math.round((win[1] - win[0]) / 0.01) + 1 : 0;
    const aim = aimOf(from, side, shot), predicted = predictedRate(win, aim, r.skill), rate = v.tried ? v.made / v.tried : 0;
    const direct = v.direct ?? v.made, rebound = v.rebound ?? 0;
    const hist = r.historicalShots && r.historicalShots[k];
    return { shot, from, side, tried: v.tried, made: v.made, direct, rebound, historicalMade: hist ? hist.made : null, rate, window: win, span, points, aim: aim ?? null, predicted, flag: v.tried >= MIN_TRIES && rate < predicted / 2 };
  }).sort((x, y) => y.tried - x.tried || (x.shot + x.from + x.side).localeCompare(y.shot + y.from + y.side));
}
export const shotLine = (x) => `${x.shot} ${x.from} ${x.side}: made ${x.made}/${x.tried} (${pc(x.rate)}) in play; window ${x.window ? `[${x.window.join(', ')}] (span ${x.span.toFixed(2)}, ${x.points} pts)` : 'none'}, aim ${x.aim ?? '-'}, predicts ${pc(x.predicted)}`
  + (x.rebound ? ` [${x.direct} direct, ${x.rebound} rebound]` : '')
  + (x.historicalMade != null && x.historicalMade !== x.made ? ` [historical ${x.historicalMade}/${x.tried}]` : '')
  + (x.flag ? ' - UNDER HALF its prediction' : x.tried < MIN_TRIES ? ' (too few to judge)' : '');

/** Per-house best-cradle in-play makes/attempts beside static cradle endpoint span (W1-S3-04). */
export function houseCradleTable(r, A) {
  const spanOf = (w) => (w ? +(w[1] - w[0]).toFixed(2) : 0);
  const ptsOf = (w) => (w ? Math.round((w[1] - w[0]) / 0.01) + 1 : 0);
  return BATHHOUSES.map((house) => {
    const cands = ['L', 'R'].map((side) => {
      const win = (A && A.cradle && A.cradle[side] && A.cradle[side]['bh' + house]) || null;
      const v = (r.shots && r.shots[`${house} cradle ${side}`]) || { tried: 0, made: 0, direct: 0, rebound: 0 };
      const h = (r.historicalShots && r.historicalShots[`${house} cradle ${side}`]) || null;
      return { side, win, span: spanOf(win), points: ptsOf(win), tried: v.tried, made: v.made, direct: v.direct ?? v.made, rebound: v.rebound ?? 0, historicalMade: h ? h.made : null };
    }).filter((c) => c.win);
    cands.sort((a, b) => b.span - a.span || b.tried - a.tried || a.side.localeCompare(b.side));
    const best = cands[0] || { side: null, win: null, span: 0, points: 0, tried: 0, made: 0, direct: 0, rebound: 0, historicalMade: null };
    const rate = best.tried ? best.made / best.tried : 0;
    const status = !best.win ? 'absent' : best.tried < MIN_TRIES ? 'undersampled' : 'measured';
    return { house, side: best.side, window: best.win, span: best.span, points: best.points, tried: best.tried, made: best.made, direct: best.direct, rebound: best.rebound, historicalMade: best.historicalMade, rate, status };
  });
}

// W6-S3-09 (2) + W1-S3-04: the make rule checked on headless traces, bound to the shooting ball's physical switch event.
const AIMED = ['vapors', 'lock', 'ramp', 'orbit', 'reserve', ...BATHHOUSES];
export function traceShot(side, trig, mode = 'roll', { seed = 7, secs = 2.2 + MAKE_SECS } = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  const w = G.w, f = w.flippers.find((q) => q.side === side), b = w.balls[0];
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  const put = (x, y, vx, vy) => Object.assign(b, { x, y, vx, vy, px: x, py: y, z: 0, layer: 1, held: null, still: 0 });
  const ca = Math.cos(f.rest), sa = Math.sin(f.rest);
  if (mode === 'cradle') {   // as shot-map's cradle feed: settled on the raised bat, then let go
    setFlipper(w, side, true); put(side === 'L' ? 74 : 2 * 242.5 - 74, 300, 0, -250);
    for (let i = 0; i < 180; i++) tick(G);
    setFlipper(w, side, false);
  } else put(f.x + ca * 0.02 * f.len - sa * 16 * f.dir, f.y + sa * 0.02 * f.len + ca * 16 * f.dir, 0, 0);
  G.cues.length = 0;
  let tf = null, release = 0; const heard = [], physHits = [];
  tapWorldEvents(G, (e) => {
    if (tf == null || e.sw == null || e.sw < 0 || e.ball !== b.id) return;
    const swName = T.swName[e.sw], shot = switchToShot(swName);
    if (shot) physHits.push({ shot, sw: swName, ball: e.ball, t: G.w.time });
  });
  for (let i = 0; i < secs / TICK; i++) {
    const along = ((b.x - f.x) * ca + (b.y - f.y) * sa) / f.len;
    if (tf == null && along >= trig && i < 2.2 / TICK) { flipper(G, side, true); tf = G.t; release = G.t + 0.25; }
    if (release && G.t >= release) { flipper(G, side, false); release = 0; }
    tick(G);
    if (tf != null) {
      for (const c of G.cues) for (const s of AIMED) {
        if (madeBy(s, c) && physHits.some((p) => p.shot === s && p.ball === b.id) && !heard.some((h) => h.shot === s)) {
          heard.push({ shot: s, ball: b.id, dt: +(G.t - tf).toFixed(3) });
        }
      }
    }
    G.cues.length = 0;
  }
  return { flipped: tf != null, ball: b.id, heard };
}
/** Every bat position of every roll and cradle window in A: [{ mode, side, key, shot, window, positions, heard, slowest, missed: [trig], also: [shot] }]. Sound when heard === positions. */
export function validateMakes(A = aimWindows()) {
  const out = [];
  for (const mode of ['roll', 'cradle']) for (const side of ['L', 'R']) for (const [key, win] of Object.entries(A[mode][side] || {})) {
    const shot = key.startsWith('bh') ? key.slice(2) : key, row = { mode, side, key, shot, window: win, positions: 0, heard: 0, slowest: 0, missed: [], also: [] };
    for (let t = win[0]; t <= win[1] + 1e-9; t += 0.01) {
      const trig = +t.toFixed(2);
      if (rollShot(side, trig, mode) !== key) continue;   // the physics alone: this position makes the shot
      row.positions++;
      const tr = traceShot(side, trig, mode), h = tr.heard.find((x) => x.shot === shot);
      if (h && h.dt < MAKE_SECS) { row.heard++; row.slowest = Math.max(row.slowest, h.dt); } else row.missed.push(trig);
      for (const x of tr.heard) if (x.shot !== shot && x.dt < MAKE_SECS && (!h || x.dt <= h.dt) && !row.also.includes(x.shot)) row.also.push(x.shot);
    }
    out.push(row);
  }
  return out;
}
export const makeLine = (m) => `${m.shot} ${m.mode} ${m.side} [${m.window.join(', ')}]: heard ${m.heard} of ${m.positions} made, slowest ${m.slowest.toFixed(2)} s after the flip`
  + (m.missed.length ? `; NOT HEARD at ${m.missed.join(', ')}` : '') + (m.also.length ? `; also heard first or with it: ${m.also.join(', ')}` : '');

/** Play every gate run and judge it: [{ gate, r, misses }]. */
export function runGates({ seed = 1, rotate = true } = {}) {
  return GATES.map((gate) => { const r = simulate({ games: gate.games, skill: gate.skill, difficulty: gate.difficulty, seed, rotate }); return { gate, r, misses: verdict(r, gate.checks, gate.id) }; });
}

export function report(r, A = null) {
  const out = [];
  out.push(`games ${r.games}, skill ${r.skill}, ${r.capped} hit the 60-minute cap`);
  out.push(`ball time avg ${r.ballAvg.toFixed(1)} s, median ${r.ballMedian.toFixed(1)}, p10 ${r.ballP10.toFixed(1)}, p90 ${r.ballP90.toFixed(1)}; game length avg ${(r.gameAvg / 60).toFixed(1)} min`);
  if (r.duration && r.duration.balls > 0) {
    const u = r.duration;
    out.push(`ball time breakdown (W1-S3-03): live ${u.live.avg.toFixed(1)} s (${pc(u.live.share)}), replacement ${u.replacement.avg.toFixed(1)} s (serve ${u.replacement.serveAvg.toFixed(1)} s, refeed ${u.replacement.refeedAvg.toFixed(1)} s; ${pc(u.replacement.share)}), cradle ${u.cradle.avg.toFixed(1)} s (${pc(u.cradle.share)}), multiball ${u.multiball.avg.toFixed(1)} s (${pc(u.multiball.share)}); extra balls ${u.extraBall.count}/${u.balls} (${u.extraBall.avg.toFixed(1)} s/EB vs ${u.regulation.avg.toFixed(1)} s/reg, ${u.extraBall.perGame.toFixed(1)} s/game, ${pc(u.extraBall.share)} of play)`);
  }
  out.push(`score avg ${Math.round(r.scoreAvg).toLocaleString()}, median ${Math.round(r.scoreMedian).toLocaleString()}, p90 ${Math.round(r.scoreP90).toLocaleString()}`);
  out.push(`drains ${JSON.stringify(r.drains)}: side ${(r.sideShare * 100).toFixed(0)}% of ${r.drainTotal} (left:right ${r.drains.outL}:${r.drains.outR}${r.drains.outR ? ', ' + (r.drains.outL / r.drains.outR).toFixed(2) + ' to 1' : ''}); outlane entries ${r.outlaneHits} (${r.kickbacks} returned by a kickback); ball saves ${r.saves}; auto-feeds ${r.autoFeeds || 0}; tilts ${r.tilts}`);
  if (r.drainRoutes && Object.keys(r.drainRoutes).length) {
    const rows = Object.entries(r.drainRoutes).sort((a, b) => (b[1].outL + b[1].outR) - (a[1].outL + a[1].outR) || b[1].total - a[1].total);
    out.push('drain routes (W1-S3-02): ' + rows.map(([k, v]) => `${k} ${v.outL}L/${v.outR}R/${v.center}C/${v.other}O (tot ${v.total}, side ${pc(v.sideShare)}, reach ${v.flipperReach}/${v.total}${v.firstIntAvg != null ? `, 1stInt ${v.firstIntAvg.toFixed(2)}s` : ''})`).join('; '));
  }
  out.push('aimed shots made: ' + Object.entries(r.aim).map(([k, v]) => `${k} ${v.made}/${v.tried}`).join(', '));
  if (r.historicalAim && Object.keys(r.historicalAim).length) {
    const diffs = Object.entries(r.aim).filter(([k, v]) => r.historicalAim[k] && r.historicalAim[k].made !== v.made);
    if (diffs.length) out.push('historical multi-attempt comparison: ' + diffs.map(([k, v]) => `${k} attr ${v.made}/${v.tried} vs hist ${r.historicalAim[k].made}/${r.historicalAim[k].tried}`).join(', '));
  }
  if (A) {
    out.push('aimed shots in play beside their static windows (W6-S3-09; tools/shot-map.mjs --aim):\n    ' + shotTable(r, A).map(shotLine).join('\n    '));
    out.push('bathhouse best-cradle in-play makes (W1-S3-04): ' + houseCradleTable(r, A).map((h) => `${h.house}(${h.side || '-'}:span ${h.span.toFixed(2)}) ${h.made}/${h.tried}${h.rebound ? `[${h.direct}d/${h.rebound}r]` : ''}${h.status === 'absent' ? '[absent]' : ''}`).join(', '));
  }
  // a mode ends when its ball drains, or is held for the next ball once something is made in it (rules.js holdMode), so a game of `balls` balls starts about this many modes:
  // the later modes in the fixed order cannot be reached by a game that starts fewer than their place in the order
  const starts = Object.values(r.modes).reduce((x, y) => x + y, 0);
  out.push(`modes started per game ${(starts / r.games).toFixed(2)} (a mode ends or is held with its ball; the sixth in the order needs five before it)`);
  out.push('games that reached: ' + Object.entries(r.reachShare).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', '));
  out.push(`modes won per game ${r.winsAvg.toFixed(2)}; won of started: ` + MODES.map((m) => `${m.id} ${r.ends[m.id].wins}/${r.modes[m.id] || 0}`).join(', '));
  out.push(`the Boil ${r.boilsPerGame.toFixed(2)} a game (in ${r.boilGames} of ${r.games} games); Grand Soaks ${r.soaks}, ${r.soakSupers} with a Super Jackpot (${pc(r.superShare)}); Valley of the Vapors in ${pc(r.valleyShare)} of games`);
  return out.join('\n');
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/balance.mjs');
if (isMain) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
  const has = (k) => process.argv.includes('--' + k);
  const games = +arg('games', 30), seed = +arg('seed', 1), difficulty = arg('difficulty', undefined), rotate = !has('fixed');
  for (const kv of arg('tune', '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (!(k in STANDARD)) throw new Error('no such tuning number: ' + k); STANDARD[k] = +v; }
  const t0 = Date.now();
  if (has('makes')) {
    const makes = validateMakes();
    if (has('json')) console.log(JSON.stringify(makes)); else console.log(makes.map(makeLine).join('\n'));
    process.exitCode = makes.every((m) => m.heard === m.positions) ? 0 : 1;
  } else if (has('check') || has('targets')) {
    const all = has('targets'), res = runGates({ seed, rotate });
    const A = aimWindows(), win = windowVerdict(A);   // the shot-window floors (tools/shot-map.mjs --aim) on the table as it is; --tune and --seed do not apply to them
    const makes = validateMakes(A), flagged = res.flatMap(({ gate, r }) => shotTable(r, A).filter((x) => x.flag).map((x) => `${gate.label}: ${shotLine(x)}`));
    if (has('json')) console.log(JSON.stringify({ gates: res.map(({ gate, r, misses }) => ({ gate: gate.id, misses, ballAvg: r.ballAvg, duration: r.duration, sideShare: r.sideShare, drains: r.drains, drainRoutes: r.drainRoutes, winShare: r.winShare, winsAvg: r.winsAvg, boilsPerGame: r.boilsPerGame, superShare: r.superShare, valleyShare: r.valleyShare, reachShare: r.reachShare, aim: r.aim, shots: shotTable(r, A) })), windows: win, makes }));
    else {
      for (const { gate, r, misses } of res) console.log(`\n== ${gate.label}, ${gate.games} games (held to: ${gate.checks.join(', ')})\n` + report(r, A) + (misses.length ? '\n  missed: ' + misses.join('\n  missed: ') : '\n  meets its targets'));
      console.log(`\n== shot-window floors (tools/shot-map.mjs --aim: ${WINDOW_FLOORS.map(([s, f, sides, min]) => `${s} ${f} ${sides} ${min}`).join(', ')}; every bathhouse ${HOUSE_FLOOR})` + (win.length ? '\n  missed: ' + win.join('\n  missed: ') : '\n  meets its floors'));
      console.log(`\n== the make rule on headless traces (W6-S3-09: each window's every position shot on the real rules, heard within ${MAKE_SECS} s)\n  ` + makes.map(makeLine).join('\n  '));
      console.log('\n== in-play made rate under half what its static window predicts (W6-S3-09; wf-6 CONTRACT section 5 gate 7: reported and explained, not gated)\n  ' + (flagged.length ? flagged.join('\n  ') : 'none'));
    }
    const where = (w) => (ms) => ms.map((m) => w + ': ' + m);
    const fail = [...res.flatMap(({ gate, misses: ms }) => where(gate.label)(failing(ms, all))), ...where('shot windows')(failing(win, all))];
    const owned = [...res.flatMap(({ gate, misses: ms }) => where(gate.label)(ms.filter(ownerTracked))), ...where('shot windows')(win.filter(ownerTracked))];
    if (owned.length) console.log(`\nowner-tracked, listed and not loosened (${all ? 'npm run balance:targets fails on them' : 'npm run balance:check and verify do not fail on them; npm run balance:targets does'}):\n  ` + owned.join('\n  '));
    console.log(fail.length ? '\nMISSES the targets:\n  ' + fail.join('\n  ') : '\nmeets the targets' + (owned.length ? ', the owner-tracked lines aside' : ''));
    process.exitCode = fail.length ? 1 : 0;
  } else if (has('ladder')) {
    const rows = LADDER.map((skill) => simulate({ games, skill, seed, difficulty, rotate }));
    if (has('json')) console.log(JSON.stringify(rows.map((r) => ({ skill: r.skill, ballAvg: r.ballAvg, duration: r.duration, sideShare: r.sideShare, scoreMedian: r.scoreMedian, reachShare: r.reachShare, winsAvg: r.winsAvg, boilsPerGame: r.boilsPerGame, valleyShare: r.valleyShare }))));
    else {
      console.log('skill  ball avg  median   side drains  score median   modes reached (' + MODES.map((m) => m.short.toLowerCase()).join(' ') + ')  arlington  wins/game  boils/game  valley');
      for (const r of rows) console.log(`${r.skill.toFixed(2)}   ${r.ballAvg.toFixed(1).padStart(6)} s ${r.ballMedian.toFixed(1).padStart(6)}   ${(r.sideShare * 100).toFixed(0).padStart(5)}%     ${Math.round(r.scoreMedian).toLocaleString().padStart(10)}   ${MODES.map((m) => (r.reachShare[m.id] * 100).toFixed(0).padStart(3) + '%').join(' ')}   ${((r.reachShare.arlington * 100).toFixed(0) + '%').padStart(9)}  ${r.winsAvg.toFixed(2).padStart(9)}  ${r.boilsPerGame.toFixed(2).padStart(10)}  ${pc(r.valleyShare).padStart(6)}`);
      console.log('\nduration split (W1-S3-03, s/ball):\nskill  ball avg    live    repl (serve/refeed)  cradle  multiball  extra balls (avg/EB, share)');
      for (const r of rows) {
        const u = r.duration;
        console.log(`${r.skill.toFixed(2)}   ${r.ballAvg.toFixed(1).padStart(6)} s  ${u.live.avg.toFixed(1).padStart(5)} s  ${u.replacement.avg.toFixed(1).padStart(4)} s (${u.replacement.serveAvg.toFixed(1)}/${u.replacement.refeedAvg.toFixed(1)})  ${u.cradle.avg.toFixed(1).padStart(5)} s   ${u.multiball.avg.toFixed(1).padStart(6)} s  ${String(u.extraBall.count).padStart(3)}/${String(u.balls).padEnd(3)} (${u.extraBall.avg.toFixed(1).padStart(5)} s, ${pc(u.extraBall.share).padStart(3)})`);
      }
    }
  } else {
    const r = simulate({ games, skill: +arg('skill', 0.8), seed, difficulty, rotate });
    if (has('json')) console.log(JSON.stringify(r));
    else { console.log(report(r, aimWindows())); const top = Object.entries(r.cues).sort((a, b) => b[1] - a[1]); console.log('callouts: ' + top.slice(0, 30).map(([k, v]) => `${k}x${v}`).join(' | ')); }
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
