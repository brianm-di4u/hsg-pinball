// Headless balance runs: the autoplay bot plays full games on the real rules and physics, and the tool reports ball times,
// scores, drains, how often each mode and multiball is reached and each mode won, the 143 F Boil, the Grand Soak Super Jackpot and the Valley.
// Targets (S3-03, Standard, skill-0.8 bot, 30+ games): an average ball of 35 to 90 s, side drains under 35 percent of drains, and every mode and
// the Arlington reached in at least 20 percent of games. W6-S6-04 (wf-6 CONTRACT sections 4 and 5, WF-1 sections 5 and 7): the gate runs (GATES)
// also play 100 games at skill 0.95 and 100 on raw Expert, keep side drains under 35% on each, count a mode as won from its end cue (not its
// start), and gate the Boil, the Grand Soak Super and the Valley. A target the table misses stays red until the table meets it or the owner
// records it (CD-WF6-10); the one owner-tracked target (OWNER_TRACKED, the Valley at skill 0.95, ruling 71) is listed but does not fail --check.
//   node tools/balance.mjs [--games 30] [--skill 0.8] [--seed 1] [--difficulty standard] [--ladder] [--check] [--targets] [--json]
//   --tune kickbacks=0,saveSecs=10   override a number of the Standard tuning (rules.js STANDARD) for this run
//   --fixed    every game starts its mode ladder at Soak (the game before CL-02); by default the start rotates, as it does for a player
//   --ladder   the skill ladder 0.4, 0.6, 0.8, 0.95 in one table
//   --check    play the GATES runs (their own sizes and skills; --seed, --tune and --fixed apply) and exit 1 if a target is missed, owner-tracked ones aside
//   --targets  the same runs, and exit 1 if any target is missed, the owner-tracked ones too (it is not part of npm run verify)
//   npm run balance  is  node tools/balance.mjs --ladder;  npm run balance:check  is  node tools/balance.mjs --check (npm run sim and npm run verify run it too);  npm run balance:targets  is  node tools/balance.mjs --targets
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, MODES, STANDARD } from '../src/js/sim/rules.js';
import { createBot } from '../src/js/sim/bot.js';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { TICK } from '../src/js/sim/physics.js';

export const TARGETS = { ballMin: 35, ballMax: 90, sideMax: 0.35, reachMin: 0.2, rotatedReachMin: 0.1,
  winMin: 0.25, boilsMin: 0.5, superMin: 0.2, valleyMin: 0.1 };   // W6-S6-04 / W6-S3-05: each mode won in 25% of its starts, 0.5 Boils a game, a Super in 20% of Grand Soaks, the Valley played in 10% of games (wf-6 CONTRACT section 4)   // rotatedReachMin (CL-02): with the ladder starting at a different mode each game, every mode is reached in at least this share of games   // ballMin was 40, was lowered to 30 when C4-03 cut the kickbacks from three to one a side (the ball is shorter by design: 40.7 s measured), and is 35 from K-02 so a real drop is noticed
// the sound the rules play when each aimed shot is made (rules.js major(), vapors(), lockHole(), bathhouse()); tests/pipeline-w5-b01 drives each shot's switch and checks it
// (W6-P-N01: Reserve was keyed to 'orbit' from f2cbcd3 on, so a coincidental orbit counted as a Reserve make and no real one did). The Vapors and the lock share 'saucer'.
export const SHOT_SOUND = { vapors: 'saucer', lock: 'saucer', ramp: 'rampMade', orbit: 'orbit', reserve: 'reserve', bh: 'target' };
const BH = new Set(BATHHOUSES);
export const LADDER = [0.4, 0.6, 0.8, 0.95];
const T = compileTable(spec);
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
  const agg = { skill, games, difficulty: difficulty || 'standard', drains: { outL: 0, outR: 0, center: 0, other: 0 }, scores: [], ballTimes: [], gameTimes: [], cues: {}, mbs: {}, aim: {}, saves: 0, kickbacks: 0, outlaneHits: 0, tilts: 0, searches: 0, capped: 0,
    reach: Object.fromEntries([...MODES.map((m) => m.id), 'arlington', 'soak multiball', 'valley'].map((k) => [k, 0])), ...emptyTally(), winsPerGame: [], boilGames: 0 };
  for (let g = 0; g < games; g++) {
    const G = createGame(T, { seed: seed + g });
    if (difficulty) G.settings.difficulty = difficulty;
    newGame(G, { balls, seed: seed + g, firstMode: rotate ? g % 6 : null });   // the game starts its ladder at a different mode each time (CL-02, rotate); without it every game starts at Soak
    const aimed = [];
    const bot = createBot(G, { skill, seed: 99 + g, onFlip: (f) => aimed.push({ ...f, t: G.t, hit: false }) });
    const gt = gameTally(), seen = gt.seen;
    let ballStart = 0, ticks = 0;
    while (G.scene !== 'over' && ticks < 60 * 60 / TICK) {
      bot(); tick(G); ticks++;
      for (const c of G.cues) {
        if (c.k === 'dmd') { agg.cues[c.text] = (agg.cues[c.text] || 0) + 1; if (c.text === 'BALL SAVED') agg.saves++; if (c.text === 'TILT') agg.tilts++; }
        tallyCue(agg, gt, c);
        if (c.k === 'mb' && c.on) { agg.mbs[c.kind] = (agg.mbs[c.kind] || 0) + 1; seen.add(c.kind === 'soak' ? 'soak multiball' : c.kind); }
        if (c.k === 'sound') for (const a of aimed) if (!a.hit && G.t - a.t < 1.6 && G.t >= a.t && c.name === SHOT_SOUND[a.shot.startsWith('bh') || BH.has(a.shot) ? 'bh' : a.shot]) { a.hit = true; }
        if (c.k === 'search') agg.searches++;
        if (c.k === 'kickback') { agg.kickbacks++; agg.outlaneHits++; }
        if (c.k === 'sound' && c.name === 'outlane') agg.outlaneHits++;
        if (c.k === 'sound' && c.name === 'drain') { const x = G.lastDrainX; agg.drains[x == null ? 'other' : x < 60 ? 'outL' : x > 425 ? 'outR' : x > 180 && x < 305 ? 'center' : 'other']++; }
        if (c.k === 'bonus') { agg.ballTimes.push(G.t - ballStart); ballStart = c.until; }
      }
      G.cues.length = 0;
    }
    if (ticks >= 60 * 60 / TICK) agg.capped++;
    for (const a of aimed) { const k = (BH.has(a.shot) ? 'bathhouse' : a.shot) + '/' + a.from + (a.speed < 400 ? '' : '+fast'); const e = (agg.aim[k] ||= { tried: 0, made: 0 }); e.tried++; if (a.hit) e.made++; }
    agg.scores.push(G.player.score); agg.gameTimes.push(G.t); agg.winsPerGame.push(gt.wins); if (gt.boils) agg.boilGames++;
    for (const k of seen) agg.reach[k]++;
  }
  const d = agg.drains, total = d.outL + d.outR + d.center + d.other;
  return { ...agg, rotate, drainTotal: total, sideShare: total ? (d.outL + d.outR) / total : 0, ballAvg: avg(agg.ballTimes), ballMedian: pct(agg.ballTimes, 0.5), ballP10: pct(agg.ballTimes, 0.1), ballP90: pct(agg.ballTimes, 0.9),
    scoreAvg: avg(agg.scores), scoreMedian: pct(agg.scores, 0.5), scoreP90: pct(agg.scores, 0.9), gameAvg: avg(agg.gameTimes), reachShare: Object.fromEntries(Object.entries(agg.reach).map(([k, v]) => [k, v / games])),
    winShare: Object.fromEntries(Object.entries(agg.ends).map(([k, e]) => [k, agg.modes[k] ? e.wins / agg.modes[k] : 0])), winsAvg: avg(agg.winsPerGame), boilsPerGame: agg.boils / games,
    superShare: agg.soaks ? agg.soakSupers / agg.soaks : 0, valleyShare: agg.reach.valley / games };
}

// W6-S6-04: the gate runs. Each lists the targets it is held to: the wf-6 CONTRACT section 4 numbers name skill 0.95 for the Super and the Valley and
// raw Expert for side drains only; on a run a target is not listed for, its number is printed and not gated. A run's own size is its `games`.
export const GATES = [
  { id: 'standard-0.8', label: 'Standard, skill 0.8', games: 30, skill: 0.8, checks: ['ball', 'side', 'reach', 'wins', 'boil'] },
  { id: 'standard-0.95', label: 'Standard, skill 0.95', games: 100, skill: 0.95, checks: ['side', 'wins', 'boil', 'super', 'valley'] },
  { id: 'expert-0.8', label: 'raw Expert, skill 0.8', games: 100, skill: 0.8, difficulty: 'expert', checks: ['side'] },
];
// targets the table is known to miss for a reason outside the gates' reach, tracked by the owner: npm run balance:targets lists them, --check does not fail on them.
// The Valley: the WF-1 retrofit owns its throughput (wf-6 CONTRACT section 6, owner decision OQ-WF6-R2-01, ruling 71); a miss reads 'owner-tracked: ...'.
export const OWNER_TRACKED = ['valley'];
const pc = (v) => (v * 100).toFixed(0) + '%';
const CHECKS = {
  ball: (r) => (r.ballAvg < TARGETS.ballMin || r.ballAvg > TARGETS.ballMax ? [`ball time ${r.ballAvg.toFixed(1)} s is outside ${TARGETS.ballMin}-${TARGETS.ballMax} s`] : []),
  side: (r) => (r.sideShare >= TARGETS.sideMax ? [`side drains ${pc(r.sideShare)} are not under ${TARGETS.sideMax * 100}%`] : []),
  reach: (r) => [...MODES.map((m) => m.id), 'arlington'].flatMap((k) => { const min = r.rotate && k !== 'arlington' ? TARGETS.rotatedReachMin : TARGETS.reachMin; return r.reachShare[k] < min ? [`${k} reached in ${pc(r.reachShare[k])} of games, under ${min * 100}%`] : []; }),
  wins: (r) => MODES.flatMap((m) => (r.winShare[m.id] < TARGETS.winMin ? [`${m.id} won in ${pc(r.winShare[m.id])} of its starts (${r.ends[m.id].wins} of ${r.modes[m.id] || 0}), under ${TARGETS.winMin * 100}%`] : [])),
  boil: (r) => (r.boilsPerGame < TARGETS.boilsMin ? [`the Boil ${r.boilsPerGame.toFixed(2)} times a game, under ${TARGETS.boilsMin}`] : []),
  super: (r) => (r.superShare < TARGETS.superMin ? [`a Super Jackpot in ${pc(r.superShare)} of Grand Soaks (${r.soakSupers} of ${r.soaks}), under ${TARGETS.superMin * 100}%`] : []),
  valley: (r) => (r.valleyShare < TARGETS.valleyMin ? [`Valley of the Vapors played in ${pc(r.valleyShare)} of games, under ${TARGETS.valleyMin * 100}%`] : []),
};
const S3_03 = ['ball', 'side', 'reach'];

/** What a run says against the targets: a list of the misses, empty when it meets them all. `checks` names the targets (by default S3-03's:
 * ball time, side drains, reach); a miss of an owner-tracked target starts 'owner-tracked: '. */
export function verdict(r, checks = S3_03) {
  return checks.flatMap((c) => CHECKS[c](r).map((m) => (OWNER_TRACKED.includes(c) ? 'owner-tracked: ' + m : m)));
}
export const ownerTracked = (m) => m.startsWith('owner-tracked: ');

/** Play every gate run and judge it: [{ gate, r, misses }]. */
export function runGates({ seed = 1, rotate = true } = {}) {
  return GATES.map((gate) => { const r = simulate({ games: gate.games, skill: gate.skill, difficulty: gate.difficulty, seed, rotate }); return { gate, r, misses: verdict(r, gate.checks) }; });
}

export function report(r) {
  const out = [];
  out.push(`games ${r.games}, skill ${r.skill}, ${r.capped} hit the 60-minute cap`);
  out.push(`ball time avg ${r.ballAvg.toFixed(1)} s, median ${r.ballMedian.toFixed(1)}, p10 ${r.ballP10.toFixed(1)}, p90 ${r.ballP90.toFixed(1)}; game length avg ${(r.gameAvg / 60).toFixed(1)} min`);
  out.push(`score avg ${Math.round(r.scoreAvg).toLocaleString()}, median ${Math.round(r.scoreMedian).toLocaleString()}, p90 ${Math.round(r.scoreP90).toLocaleString()}`);
  out.push(`drains ${JSON.stringify(r.drains)}: side ${(r.sideShare * 100).toFixed(0)}% of ${r.drainTotal}; outlane entries ${r.outlaneHits} (${r.kickbacks} returned by a kickback); ball saves ${r.saves}; tilts ${r.tilts}`);
  out.push('aimed shots made: ' + Object.entries(r.aim).map(([k, v]) => `${k} ${v.made}/${v.tried}`).join(', '));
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
  if (has('check') || has('targets')) {
    const all = has('targets'), res = runGates({ seed, rotate });
    if (has('json')) console.log(JSON.stringify(res.map(({ gate, r, misses }) => ({ gate: gate.id, misses, ballAvg: r.ballAvg, sideShare: r.sideShare, winShare: r.winShare, winsAvg: r.winsAvg, boilsPerGame: r.boilsPerGame, superShare: r.superShare, valleyShare: r.valleyShare, reachShare: r.reachShare, aim: r.aim }))));
    else for (const { gate, r, misses } of res) console.log(`\n== ${gate.label}, ${gate.games} games (held to: ${gate.checks.join(', ')})\n` + report(r) + (misses.length ? '\n  missed: ' + misses.join('\n  missed: ') : '\n  meets its targets'));
    const fail = res.flatMap(({ gate, misses }) => misses.filter((m) => all || !ownerTracked(m)).map((m) => gate.label + ': ' + m));
    const owned = res.flatMap(({ gate, misses }) => misses.filter(ownerTracked).map((m) => gate.label + ': ' + m));
    if (!all && owned.length) console.log('\nexpected red, tracked by the owner (npm run balance:targets fails on it, --check does not):\n  ' + owned.join('\n  '));
    console.log(fail.length ? '\nMISSES the targets:\n  ' + fail.join('\n  ') : '\nmeets the targets');
    process.exitCode = fail.length ? 1 : 0;
  } else if (has('ladder')) {
    const rows = LADDER.map((skill) => simulate({ games, skill, seed, difficulty, rotate }));
    if (has('json')) console.log(JSON.stringify(rows.map((r) => ({ skill: r.skill, ballAvg: r.ballAvg, sideShare: r.sideShare, scoreMedian: r.scoreMedian, reachShare: r.reachShare, winsAvg: r.winsAvg, boilsPerGame: r.boilsPerGame, valleyShare: r.valleyShare }))));
    else {
      console.log('skill  ball avg  median   side drains  score median   modes reached (' + MODES.map((m) => m.short.toLowerCase()).join(' ') + ')  arlington  wins/game  boils/game  valley');
      for (const r of rows) console.log(`${r.skill.toFixed(2)}   ${r.ballAvg.toFixed(1).padStart(6)} s ${r.ballMedian.toFixed(1).padStart(6)}   ${(r.sideShare * 100).toFixed(0).padStart(5)}%     ${Math.round(r.scoreMedian).toLocaleString().padStart(10)}   ${MODES.map((m) => (r.reachShare[m.id] * 100).toFixed(0).padStart(3) + '%').join(' ')}   ${((r.reachShare.arlington * 100).toFixed(0) + '%').padStart(9)}  ${r.winsAvg.toFixed(2).padStart(9)}  ${r.boilsPerGame.toFixed(2).padStart(10)}  ${pc(r.valleyShare).padStart(6)}`);
    }
  } else {
    const r = simulate({ games, skill: +arg('skill', 0.8), seed, difficulty, rotate });
    if (has('json')) console.log(JSON.stringify(r));
    else { console.log(report(r)); const top = Object.entries(r.cues).sort((a, b) => b[1] - a[1]); console.log('callouts: ' + top.slice(0, 30).map(([k, v]) => `${k}x${v}`).join(' | ')); }
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
