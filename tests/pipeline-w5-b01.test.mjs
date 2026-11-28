// Pipeline wave 5, batch W5-B01: gate honesty. The repo's own gates assert the locked WF-1/WF-4 numbers (wf-6 CONTRACT sections 4 and 5),
// not the build as it is. W6-P-N01: the balance tool counts a shot as made by the sound the rules really play for it. Gates that miss a target
// land red here and are fixed by the geometry orders (W5-B02) or recorded by the owner; they are never re-pinned (CD-WF6-10).
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, MODES } from '../src/js/sim/rules.js';
import { SHOT_SOUND, GATES, TARGETS, OWNER_TRACKED, verdict, ownerTracked, runGates, emptyTally, gameTally, tallyCue } from '../tools/balance.mjs';

const T = compileTable(spec);
const pkg = () => JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// a run's numbers that meet every target, for the verdict to be judged against one number at a time
const passing = () => ({ rotate: true, ballAvg: 60, sideShare: 0.2, reachShare: Object.fromEntries([...MODES.map((m) => m.id), 'arlington'].map((k) => [k, 0.5])),
  modes: Object.fromEntries(MODES.map((m) => [m.id, 10])), ends: Object.fromEntries(MODES.map((m) => [m.id, { ends: 10, wins: 5 }])), winShare: Object.fromEntries(MODES.map((m) => [m.id, 0.5])),
  boilsPerGame: 1, soaks: 10, soakSupers: 5, superShare: 0.5, valleyShare: 0.5 });

// a seeded game in play with its one ball held still mid-table, so nothing drains while a shot's switch is made by hand
function inPlay(seed) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
// the switch that makes each shot the bot aims at (tools/shot-map.mjs SHOTS): a ball through a lane switch, or a ball sinking into a saucer
const SHOT_SWITCH = { vapors: [['hole', 'vapors']], lock: [['hole', 'lock']], ramp: [['hit', 'rampMade']], orbit: [['hit', 'orbitTop']], reserve: [['hit', 'reserve']],
  bh: BATHHOUSES.map((n) => ['hit', 'bh' + n]) };
// the shots that share one sound, so the tool cannot tell them apart by ear (both saucers play 'saucer')
const TWINS = [['vapors', 'lock']];
/** The sound names the rules play on the tick a shot's switch is made, in a fresh seeded game. */
function soundsOf(kind, sw, seed = 7) {
  const G = inPlay(seed), b = G.w.balls[0];
  if (kind === 'hole') {
    const h = T.holes.find((q) => q.name === sw);
    Object.assign(b, { x: h.x, y: h.y, held: { sw: h.sw, since: G.t } });
    G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  } else G.w.events.push({ t: 'hit', sw: T.sw[sw], speed: 1200, dir: 1, ball: b.id, x: 240, y: 500 });
  tick(G);
  return G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-P-N01
  {
    name: 'W6-P-N01 the balance tool hears a made shot by the sound the rules play for it: every SHOT_SOUND key is played when its shot is made, and by no other shot but its saucer twin',
    node: true,
    async run(t) {
      t.equal(Object.keys(SHOT_SOUND).sort(), Object.keys(SHOT_SWITCH).sort(), 'a key for every shot the bot aims at');
      const heard = {};
      for (const [k, sws] of Object.entries(SHOT_SWITCH)) {
        const each = sws.map(([kind, sw]) => [sw, soundsOf(kind, sw)]);
        for (const [sw, names] of each) t.expect(names.includes(SHOT_SOUND[k]), `${k} (${sw}) made: the rules play ${names.join(', ') || 'nothing'}; the tool listens for '${SHOT_SOUND[k]}'`);
        heard[k] = new Set(each.flatMap(([, names]) => names));
      }
      for (const [k, want] of Object.entries(SHOT_SOUND)) {
        const twin = new Set(TWINS.filter((p) => p.includes(k)).flat());
        const also = Object.keys(SHOT_SWITCH).filter((o) => o !== k && !twin.has(o) && heard[o].has(want));
        t.expect(also.length === 0, `'${want}' (${k}) is played by no other shot: ${also.join(', ') || 'none'}`);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-04 (2) the balance gates
  {
    name: 'W6-S6-04 the balance tool counts a mode won from its end cue, not its start; a held mode is not an end; a Grand Soak once however often it restarts, with a Super if one lands in it; the Boil from its sound',
    node: true,
    async run(t) {
      const agg = emptyTally(), g = gameTally();
      const feed = (...cs) => cs.forEach((c) => tallyCue(agg, g, c));
      feed({ k: 'mode', id: 'tower', on: true }, { k: 'mode', id: 'tower', on: false, won: false, held: true },   // drained with a ramp made: held for the next ball
        { k: 'mode', id: 'tower', on: true }, { k: 'mode', id: 'tower', on: false, won: true },                      // back, and won
        { k: 'mode', id: 'raid', on: true }, { k: 'mode', id: 'raid', on: false, won: false });                      // started and lost
      t.equal([agg.modes.tower, agg.ends.tower.ends, agg.ends.tower.wins, g.wins], [2, 1, 1, 1], 'Tower: two starts, one end, won once');
      t.equal([agg.modes.raid, agg.ends.raid.ends, agg.ends.raid.wins], [1, 1, 0], 'the Raid: started and lost, no win');
      feed({ k: 'mb', kind: 'soak', on: true }, { k: 'mb', kind: 'soak', on: false }, { k: 'mb', kind: 'soak', on: true, restarted: true },
        { k: 'dmd', text: 'SUPER JACKPOT LIT' }, { k: 'dmd', text: 'SUPER JACKPOT' }, { k: 'dmd', text: 'SUPER JACKPOT' },
        { k: 'mb', kind: 'soak', on: true }, { k: 'dmd', text: 'VALLEY SUPER COLLECT' });
      t.equal([agg.soaks, agg.soakSupers, agg.supers], [2, 1, 2], 'two Grand Soaks (the restart is the first one), one of them with a Super (two collected), the Valley\'s collect is not one');
      feed({ k: 'sound', name: 'boil' }, { k: 'sound', name: 'boilCool' }, { k: 'dmd', text: 'THE SPRINGS BOIL' });
      t.equal([agg.boils, g.boils], [1, 1], 'one Boil, counted from its sound once');
    },
  },
  {
    name: 'W6-S6-04 the balance gates hold the contract: Standard at skill 0.8 and 0.95 (100 games) and raw Expert, side drains under 35% on each, mode wins, the Boil, the Grand Soak Super and the Valley at skill 0.95 (owner-tracked, not in verify)',
    node: true,
    async run(t) {
      const by = Object.fromEntries(GATES.map((g) => [g.id, g]));
      const s80 = by['standard-0.8'], s95 = by['standard-0.95'], x80 = by['expert-0.8'];
      t.expect(s80 && s80.skill === 0.8 && !s80.difficulty && s80.games >= 30, 'Standard, skill 0.8, 30 games or more (S3-03): ' + JSON.stringify(s80));
      t.expect(s95 && s95.skill === 0.95 && !s95.difficulty && s95.games >= 100, 'Standard, skill 0.95, 100 games or more: ' + JSON.stringify(s95));
      t.expect(x80 && x80.difficulty === 'expert' && x80.games >= 100, 'raw Expert, 100 games or more: ' + JSON.stringify(x80));
      for (const g of GATES) t.expect(g.checks.includes('side'), g.id + ' holds side drains');
      for (const c of ['ball', 'reach', 'wins', 'boil']) t.expect(s80.checks.includes(c), 'skill 0.8 holds ' + c);
      for (const c of ['wins', 'boil', 'super', 'valley']) t.expect(s95.checks.includes(c), 'skill 0.95 holds ' + c);
      // the numbers are the contract's (wf-6 CONTRACT section 4; W6-S3-05) or stricter
      t.expect(TARGETS.sideMax <= 0.35 && TARGETS.winMin >= 0.25 && TARGETS.boilsMin >= 0.5 && TARGETS.superMin >= 0.2 && TARGETS.valleyMin >= 0.1, 'targets: ' + JSON.stringify(TARGETS));
      t.equal(OWNER_TRACKED, ['valley'], 'only the Valley is owner-tracked (ruling 71)');
      // each target fails a run that misses it, and only that one
      const one = (check, change) => verdict({ ...passing(), ...change }, [check]);
      t.equal(verdict(passing(), GATES.flatMap((g) => g.checks)), [], 'a run that meets every target misses none');
      t.expect(one('side', { sideShare: 0.35 }).length === 1, 'side drains at 35% are a miss');
      const w = one('wins', { winShare: { ...passing().winShare, tower: 0.24 } });
      t.expect(w.length === 1 && /^tower won in 24%/.test(w[0]), 'Tower won in 24% of its starts is a miss: ' + w);
      t.expect(one('boil', { boilsPerGame: 0.49 }).length === 1, '0.49 Boils a game is a miss');
      t.expect(one('super', { superShare: 0.19 }).length === 1 && one('super', { soaks: 0, soakSupers: 0, superShare: 0 }).length === 1, 'a Super in 19% of Grand Soaks, or no Grand Soak at all, is a miss');
      const v = one('valley', { valleyShare: 0.09 });
      t.expect(v.length === 1 && ownerTracked(v[0]) && !one('super', { superShare: 0.19 }).some(ownerTracked), 'the Valley in 9% of games is an owner-tracked miss, the others are not: ' + v);
      // npm run verify runs --check, which fails on every miss but the owner-tracked; npm run balance:targets fails on those too and is not in verify
      const s = pkg().scripts;
      t.equal(s['balance:targets'], 'node tools/balance.mjs --targets', 'npm run balance:targets');
      t.expect(s.verify.split(' && ').includes('node tools/balance.mjs --check') && !/--targets/.test(s.verify), 'verify runs --check and not --targets: ' + s.verify);
    },
  },
  {
    name: 'W6-S6-04 on this table every balance gate run meets its targets (the Valley at skill 0.95 is reported, owner-tracked); a miss here is fixed by the geometry orders or recorded by the owner, never re-pinned (CD-WF6-10)',
    node: true,
    async run(t) {
      for (const { gate, r, misses } of runGates()) {
        t.log(`${gate.label}, ${gate.games} games: ball ${r.ballAvg.toFixed(1)} s, side ${(r.sideShare * 100).toFixed(1)}%, won of started ${MODES.map((m) => `${m.id} ${r.ends[m.id].wins}/${r.modes[m.id] || 0}`).join(' ')}, wins ${r.winsAvg.toFixed(2)}/game, Boil ${r.boilsPerGame.toFixed(2)}/game, Super ${r.soakSupers}/${r.soaks} Grand Soaks, Valley ${(r.valleyShare * 100).toFixed(0)}%`);
        for (const m of misses.filter(ownerTracked)) t.log(`${gate.label}: expected red, tracked by the owner: ${m}`);
        for (const m of misses.filter((x) => !ownerTracked(x))) t.fail(`${gate.label}: ${m}`);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-04 (4) the full-volume gate
  {
    name: 'W6-S6-04 at the shipped volume every Valley of the Vapors mix stays under 0.75 (WF-4 section 4.1), each mix rendered three times and the loudest judged; full volume is held to 0.90 elsewhere',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      // what lands at once while the wizard piece and the valley bed play (seat 5's and the standing evidence's mixes): the start, a jackpot on it,
      // a Valley shot in the bumpers and slings, the evidence pile-up, and the Valley's collect (it plays superJackpot)
      const MIXES = [['wizard', []], ['wizard', ['jackpot']], ['valleyHit', ['bumper', 'sling']], ['wizard', ['bumper', 'sling', 'jackpot']], ['superJackpot', ['bumper', 'sling']]];
      for (const [name, also] of MIXES) {
        const peaks = [];
        for (let k = 0; k < 3; k++) peaks.push((await t.page.evaluate(([n, w]) => window.__game.cueRender(n, { v: 1, seconds: 5, under: 'wizard', with: w }), [name, also])).peak);
        const p = Math.max(...peaks), label = [name, ...also].join('+') + ' over the wizard piece and valley bed';
        t.log(`${label}: ${peaks.join(', ')}`);
        t.expect(p < 0.75, `${label} peaks at ${p} at the shipped volume, not under 0.75`);
      }
    },
  },
];
