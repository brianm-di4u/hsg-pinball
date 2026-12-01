// Pipeline wave 5, batch W5-B01: gate honesty. The repo's own gates assert the locked WF-1/WF-4 numbers (wf-6 CONTRACT sections 4 and 5),
// not the build as it is. W6-P-N01: the balance tool counts a shot as made by the sound the rules really play for it. Gates that miss a target
// land red here and are fixed by the geometry orders (W5-B02) or recorded by the owner; they are never re-pinned (CD-WF6-10).
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, MODES } from '../src/js/sim/rules.js';
import { SHOT_SOUND, GATES, TARGETS, OWNER_TRACKED, WINDOW_FLOORS, HOUSE_FLOOR, verdict, windowVerdict, ownerTracked, failing, trackedLine, runGates, emptyTally, gameTally, tallyCue } from '../tools/balance.mjs';

const T = compileTable(spec);
const pkg = () => JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// a run's numbers that meet every target, for the verdict to be judged against one number at a time
const passing = () => ({ rotate: true, ballAvg: 60, sideShare: 0.2, reachShare: Object.fromEntries([...MODES.map((m) => m.id), 'arlington'].map((k) => [k, 0.5])),
  modes: Object.fromEntries(MODES.map((m) => [m.id, 10])), ends: Object.fromEntries(MODES.map((m) => [m.id, { ends: 10, wins: 5 }])), winShare: Object.fromEntries(MODES.map((m) => [m.id, 0.5])),
  boilsPerGame: 1, soaks: 10, soakSupers: 5, superShare: 0.5, valleyShare: 0.5, aim: { 'reserve/cradle': { made: 5, tried: 10 }, 'reserve/cradle+fast': { made: 5, tried: 10 } } });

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
    name: 'W6-S6-04 the balance gates hold the contract: Standard at skill 0.8 and 0.95 (100 games) and raw Expert, side drains under 35% on each, mode wins, the Boil, the Grand Soak Super, the Valley and Reserve Street in play at skill 0.95; a miss of an owner-tracked line is marked with its decision id on its own gate only',
    node: true,
    async run(t) {
      const by = Object.fromEntries(GATES.map((g) => [g.id, g]));
      const s80 = by['standard-0.8'], s95 = by['standard-0.95'], x80 = by['expert-0.8'], x95 = by['expert-0.95'];
      t.expect(s80 && s80.skill === 0.8 && !s80.difficulty && s80.games >= 30, 'Standard, skill 0.8, 30 games or more (S3-03): ' + JSON.stringify(s80));
      t.expect(s95 && s95.skill === 0.95 && !s95.difficulty && s95.games >= 100, 'Standard, skill 0.95, 100 games or more: ' + JSON.stringify(s95));
      t.expect(x80 && x80.difficulty === 'expert' && x80.games >= 100, 'raw Expert, 100 games or more: ' + JSON.stringify(x80));
      t.expect(x95 && x95.difficulty === 'expert' && x95.skill === 0.95 && x95.games >= 100 && x95.checks.join() === 'side', 'raw Expert at skill 0.95, 100 games or more, side drains only (W6-S3-06, OQ-WF6-R3-03): ' + JSON.stringify(x95));
      for (const g of GATES) t.expect(g.checks.includes('side'), g.id + ' holds side drains');
      for (const c of ['ball', 'reach', 'wins', 'boil']) t.expect(s80.checks.includes(c), 'skill 0.8 holds ' + c);
      for (const c of ['wins', 'boil', 'super', 'valley', 'reserve']) t.expect(s95.checks.includes(c), 'skill 0.95 holds ' + c);
      // the numbers are the contract's (wf-6 CONTRACT section 4; W6-S3-05; W6-P-N02) or stricter
      t.expect(TARGETS.sideMax <= 0.35 && TARGETS.winMin >= 0.25 && TARGETS.boilsMin >= 0.5 && TARGETS.superMin >= 0.2 && TARGETS.valleyMin >= 0.1 && TARGETS.reserveCradleMin >= 0.25, 'targets: ' + JSON.stringify(TARGETS));
      // each target fails a run that misses it, and only that one
      const one = (check, change, gate = null) => verdict({ ...passing(), ...change }, [check], gate);
      t.equal(verdict(passing(), GATES.flatMap((g) => g.checks)), [], 'a run that meets every target misses none');
      for (const g of GATES) t.equal(verdict(passing(), g.checks, g.id), [], g.id + ': a run that meets every target misses none');
      t.expect(one('side', { sideShare: 0.35 }).length === 1, 'side drains at 35% are a miss');
      const w = one('wins', { winShare: { ...passing().winShare, tower: 0.24 } });
      t.expect(w.length === 1 && /^tower won in 24%/.test(w[0]), 'Tower won in 24% of its starts is a miss: ' + w);
      t.expect(one('boil', { boilsPerGame: 0.49 }).length === 1, '0.49 Boils a game is a miss');
      t.expect(one('super', { superShare: 0.19 }).length === 1 && one('super', { soaks: 0, soakSupers: 0, superShare: 0 }).length === 1, 'a Super in 19% of Grand Soaks, or no Grand Soak at all, is a miss');
      const rv = one('reserve', { aim: { 'reserve/cradle': { made: 3, tried: 24 }, 'reserve/cradle+fast': { made: 8, tried: 24 }, 'reserve/roll': { made: 9, tried: 9 } } });
      t.expect(rv.length === 1 && /made 11 of 48 \(23%\), under 25%/.test(rv[0]), 'Reserve aimed from the left cradle 11 of 48 (rolls aside) is a miss: ' + rv);
      t.expect(one('reserve', { aim: { 'reserve/cradle': { made: 12, tried: 48 } } }).length === 0 && one('reserve', { aim: {} }).length === 1, 'Reserve 12 of 48 (25%) meets it; no aimed cradle shot is a miss');
      // ruling 79: a miss is owner-tracked only on the gate its line names, and is printed with its decision id
      const v = one('valley', { valleyShare: 0.09 }, 'standard-0.95');
      t.expect(v.length === 1 && v[0] === 'owner-tracked (OQ-WF6-R2-01): Valley of the Vapors played in 9% of games, under 10%', 'the Valley in 9% of games at skill 0.95 is owner-tracked (OQ-WF6-R2-01): ' + v);
      t.expect(one('valley', { valleyShare: 0.09 }).every((m) => !ownerTracked(m)) && one('super', { superShare: 0.19 }, 'expert-0.8').every((m) => !ownerTracked(m)), 'off its gate the same miss is not owner-tracked');
      const lose = { winShare: { ...passing().winShare, tower: 0.24 }, superShare: 0.19, valleyShare: 0.09, aim: {} };
      for (const g of ['standard-0.8', 'standard-0.95']) t.expect(one('wins', lose, g).every((m) => m.startsWith('owner-tracked (OQ-WF6-R2-04): tower won in 24%')), g + ': a mode-win miss is owner-tracked (OQ-WF6-R2-04): ' + one('wins', lose, g));
      t.expect(one('super', lose, 'standard-0.95')[0].startsWith('owner-tracked (OQ-WF6-R2-05): a Super Jackpot in 19%') && one('reserve', lose, 'standard-0.95')[0].startsWith('owner-tracked (OQ-WF6-R2-05): Reserve Street'), 'the Super and Reserve in play at skill 0.95 are owner-tracked (OQ-WF6-R2-05)');
      // W6-S3-06 (OQ-WF6-R3-03): side drains are owner-tracked on raw Expert at skill 0.95 only, and strict on every other gate
      const xs = one('side', { sideShare: 0.39 }, 'expert-0.95');
      t.expect(xs.length === 1 && xs[0] === 'owner-tracked (OQ-WF6-R3-03): side drains 39% are not under 35%' && failing(xs).length === 0 && failing(xs, true).length === 1, 'Expert 0.95 side drains at 39% are owner-tracked (OQ-WF6-R3-03), off --check, on --targets: ' + xs);
      // ruling 88 (OQ-WF6-R3-04): the Standard skill-0.8 ball time and side drains on raw Expert at skill 0.8 are owner-tracked, each on its own gate only
      const sb = [...one('ball', { ballAvg: 107.4 }, 'standard-0.8'), ...one('ball', { ballAvg: 34.9 }, 'standard-0.8')], x8 = one('side', { sideShare: 0.42 }, 'expert-0.8');
      t.equal(sb, ['owner-tracked (OQ-WF6-R3-04): ball time 107.4 s is outside 35-90 s', 'owner-tracked (OQ-WF6-R3-04): ball time 34.9 s is outside 35-90 s'], 'Standard 0.8 ball time out of 35-90 s either way is owner-tracked (OQ-WF6-R3-04)');
      t.expect(x8.length === 1 && x8[0] === 'owner-tracked (OQ-WF6-R3-04): side drains 42% are not under 35%', 'raw Expert 0.8 side drains at 42% are owner-tracked (OQ-WF6-R3-04): ' + x8);
      t.expect(failing([...sb, ...x8]).length === 0 && failing([...sb, ...x8], true).length === 3, 'both off --check, on --targets');
      // every other target stays strict on every gate: ball time, side drains, reach (rotated and the Arlington), the Boil
      const strict = [['ball', { ballAvg: 34.9 }], ['ball', { ballAvg: 90.1 }], ['side', { sideShare: 0.35 }], ['reach', { reachShare: { ...passing().reachShare, raid: 0.09 } }],
        ['reach', { reachShare: { ...passing().reachShare, arlington: 0.19 } }], ['boil', { boilsPerGame: 0.49 }]];
      for (const g of [null, ...GATES.map((x) => x.id)]) for (const [c, change] of strict) {
        if (g === 'expert-0.95' && c === 'side') continue;   // the one owner-tracked side-drain line (OQ-WF6-R3-03), checked above
        if ((g === 'standard-0.8' && c === 'ball') || (g === 'expert-0.8' && c === 'side')) continue;   // the two OQ-WF6-R3-04 lines (ruling 88), checked above
        const m = one(c, change, g);
        t.expect(m.length === 1 && !ownerTracked(m[0]) && failing(m).length === 1, `${c} ${JSON.stringify(change)} on ${g || 'no gate'} is a miss that fails --check: ${m}`);
      }
      // --check (verify) fails on every miss but the owner-tracked ones; --targets on every miss
      const mixed = [...one('wins', lose, 'standard-0.95'), ...one('valley', lose, 'standard-0.95'), ...one('side', { sideShare: 0.4 }, 'standard-0.95')];
      t.equal(failing(mixed).length, 1, '--check fails on the side drains only: ' + failing(mixed));
      t.equal(failing(mixed, true).length, mixed.length, '--targets fails on every miss');
      // npm run verify runs --check, which fails on every miss but the owner-tracked; npm run balance:targets fails on those too and is not in verify
      const s = pkg().scripts;
      t.equal(s['balance:targets'], 'node tools/balance.mjs --targets', 'npm run balance:targets');
      t.expect(s.verify.split(' && ').includes('node tools/balance.mjs --check') && !/--targets/.test(s.verify), 'verify runs --check and not --targets: ' + s.verify);
    },
  },
  {
    name: 'W5-B04 (ruling 79, OQ-WF6-R2-01/04/05, OQ-WF6-R3-03/04) the owner-tracked list holds exactly these lines, each with its decision id: the mode wins at skill 0.8 and 0.95, the 8-of-8 Super, the Valley and Reserve Street in play at 0.95, the lock, Superior, Hale, Ozark and Lamar window floors, side drains on raw Expert at 0.95 and at 0.8, and the Standard skill-0.8 ball time; nothing else leaves verify',
    node: true,
    async run(t) {
      // adding or dropping a line, or changing its decision, fails this test: the owner decides what is on the list (STANDARDS ruling 79)
      const lines = OWNER_TRACKED.map((o) => (o.window ? `window ${o.window}` : `${o.gate} ${o.check}`) + ' ' + o.decision);
      t.equal(lines, [
        'standard-0.8 wins OQ-WF6-R2-04',
        'standard-0.95 wins OQ-WF6-R2-04',
        'standard-0.95 super OQ-WF6-R2-05',
        'standard-0.95 valley OQ-WF6-R2-01',
        'standard-0.95 reserve OQ-WF6-R2-05',
        'window lock roll OQ-WF6-R2-05',
        'window lock cradle OQ-WF6-R2-05',
        'window bhSuperior OQ-WF6-R2-05',
        'window bhHale OQ-WF6-R2-05',
        'window bhOzark OQ-WF6-R2-05',
        'window bhLamar OQ-WF6-R2-05',
        'expert-0.95 side OQ-WF6-R3-03',
        'standard-0.8 ball OQ-WF6-R3-04',
        'expert-0.8 side OQ-WF6-R3-04',
      ], 'the owner-tracked lines');
      for (const o of OWNER_TRACKED) t.expect(Object.keys(o).sort().join() === (o.window ? 'decision,window' : 'check,decision,gate'), 'a line names a gate check or a window floor, and its decision: ' + JSON.stringify(o));
      // each line names something that exists: a gate that holds the check, or a window floor
      for (const o of OWNER_TRACKED.filter((x) => x.gate)) t.expect(GATES.some((g) => g.id === o.gate && g.checks.includes(o.check)), `${o.gate} holds ${o.check}`);
      const windows = [...WINDOW_FLOORS.map(([s, f]) => s + ' ' + f), ...BATHHOUSES.map((h) => 'bh' + h)];
      for (const o of OWNER_TRACKED.filter((x) => x.window)) t.expect(windows.includes(o.window), o.window + ' is a window floor');
      // the strict window floors stay strict: the ramp, Reserve and the other four houses
      t.equal(windows.filter((w) => !trackedLine({ window: w })), ['ramp roll', 'ramp cradle', 'reserve roll', 'reserve cradle', 'bhMaurice', 'bhFordyce', 'bhQuapaw', 'bhBuckstaff'], 'the window floors that stay strict');
      t.equal([WINDOW_FLOORS.map(([s, f, sides, min]) => `${s} ${f} ${sides} ${min}`), HOUSE_FLOOR], [['ramp roll L 0.06', 'ramp cradle L 0.04', 'lock roll LR 0.06', 'lock cradle LR 0.06', 'reserve roll L 0.06', 'reserve cradle L 0.06'], 0.03], 'the floors keep their numbers (W5-B01, 7da877a)');
      t.equal(TARGETS, { ballMin: 35, ballMax: 90, sideMax: 0.35, reachMin: 0.2, rotatedReachMin: 0.1, winMin: 0.25, boilsMin: 0.5, superMin: 0.2, valleyMin: 0.1, reserveCradleMin: 0.25 }, 'the targets keep their numbers');
      // a window floor miss: owner-tracked on the list, strict off it (a synthetic aim table with every window shut)
      const shut = { roll: { L: {}, R: {} }, cradle: { L: {}, R: {} }, drop: { L: {}, R: {} } }, w = windowVerdict(shut);
      t.equal(w.length, WINDOW_FLOORS.length + BATHHOUSES.length, 'every floor misses on a table with no windows');
      t.equal(failing(w).map((m) => m.split(':')[0]), ['ramp roll L', 'ramp cradle L', 'reserve roll L', 'reserve cradle L', 'Maurice', 'Fordyce', 'Quapaw', 'Buckstaff'], '--check fails on the strict floors');
      t.expect(w.filter(ownerTracked).every((m) => m.startsWith('owner-tracked (OQ-WF6-R2-05): ')) && w.filter(ownerTracked).length === 6, 'the six tracked floors are marked OQ-WF6-R2-05: ' + w.filter(ownerTracked).join('; '));
      t.equal(failing(w, true).length, w.length, '--targets fails on every floor');
    },
  },
  {
    name: 'W6-S6-04 on this table every balance gate run meets its targets, the owner-tracked lines aside (each reported with its decision id, ruling 79); a miss here is fixed by the geometry orders or recorded by the owner, never re-pinned (CD-WF6-10)',
    node: true,
    async run(t) {
      for (const { gate, r, misses } of runGates()) {
        t.log(`${gate.label}, ${gate.games} games: ball ${r.ballAvg.toFixed(1)} s, side ${(r.sideShare * 100).toFixed(1)}%, won of started ${MODES.map((m) => `${m.id} ${r.ends[m.id].wins}/${r.modes[m.id] || 0}`).join(' ')}, wins ${r.winsAvg.toFixed(2)}/game, Boil ${r.boilsPerGame.toFixed(2)}/game, Super ${r.soakSupers}/${r.soaks} Grand Soaks, Valley ${(r.valleyShare * 100).toFixed(0)}%`);
        for (const m of misses.filter(ownerTracked)) t.log(`${gate.label}: ${m}`);
        for (const m of failing(misses)) t.fail(`${gate.label}: ${m}`);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-04 (4) the full-volume gate
  {
    name: 'W6-S6-04 at the shipped volume every Valley of the Vapors mix stays under 0.75 (WF-4 section 4.1) in every order its cues can be struck in the same instant (ceremony first, contacts first, interleaved: every permutation, rulings 80 and 81), each order rendered three times and the loudest judged; full volume is held to 0.90 elsewhere; the start of the Valley (saucer + combo + wizard) is rendered as play starts it, the wizard piece coming in at the strike under the duck of the wizard cue (ruling 91b)',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      // what lands at once while the wizard piece and the valley bed play (seat 5's and the standing evidence's mixes): the start, a jackpot on it,
      // a Valley shot in the bumpers and slings, the evidence pile-up, and the Valley's collect (it plays superJackpot)
      const MIXES = [['wizard', []], ['wizard', ['jackpot']], ['valleyHit', ['bumper', 'sling']], ['wizard', ['bumper', 'sling', 'jackpot']], ['superJackpot', ['bumper', 'sling']]];
      // in play the physics' contact cues and the rules' ceremonies of one frame are struck at one audio time in either order (a bumper hit by
      // another multiball ball sounds before the shot's ceremony): every distinct order of each mix is rendered
      const perms = (a) => (a.length < 2 ? [a] : [...new Map(a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])).map((o) => [o.join('+'), o])).values()]);
      const CONTACT = new Set(['bumper', 'sling', 'flipHit', 'wall', 'clack']);
      let orders = 0;
      for (const [name, also] of MIXES) {
        let worst = 0, worstOrder = '';
        const all = perms([name, ...also]);
        t.expect(all.length === [1, 1, 2, 6, 24, 120][also.length + 1], `${[name, ...also].join('+')}: every order (${all.length})`);
        for (const order of all) {
          const peaks = [];
          for (let k = 0; k < 3; k++) peaks.push((await t.page.evaluate(([n, w]) => window.__game.cueRender(n, { v: 1, seconds: 5, under: 'wizard', with: w }), [order[0], order.slice(1)])).peak);
          const nc = order.filter((c) => CONTACT.has(c)).length, firstC = order.slice(0, nc).every((c) => CONTACT.has(c)), firstT = order.slice(order.length - nc).every((c) => CONTACT.has(c));
          const p = Math.max(...peaks), kind = !nc || nc === order.length ? '' : firstC ? ' (contacts first)' : firstT ? ' (ceremonies first)' : ' (interleaved)';
          const label = order.join('+') + kind + ' over the wizard piece and valley bed';
          t.log(`${label}: ${peaks.join(', ')}`);
          t.expect(p < 0.75, `${label} peaks at ${p} at the shipped volume, not under 0.75`);
          if (p > worst) { worst = p; worstOrder = order.join('+'); }
          orders++;
        }
        t.log(`${[name, ...also].join('+')}: loudest order ${worstOrder} at ${worst}`);
      }
      t.equal(orders, 1 + 2 + 6 + 24 + 6, 'every order of every mix was rendered');
      // ruling 91b (wave 6): the Valley's start. The Vapors shot (saucer, and the combo it makes) and startValley's wizard land in one instant, over
      // the piece that was playing (the main piece, or the running mode's, which startValley pauses). As play does it: the wizard's DUCK lowers the
      // music bus 8 dB for 1.6 s, and its 'mb' cue starts the wizard piece at the strike with a 0.6 s fade (startMusic(..., { now: true, fade: 0.6 })),
      // the old piece fading out over the same 0.6 s and the valley bed coming in; every order, every piece it can start over, the loudest of 3 judged
      const START = ['saucer', 'combo', 'wizard'], FROM = ['main', 'mode:soak', 'mode:derby', 'mode:raid', 'mode:tower', 'mode:tub', 'mode:coaster'];
      let starts = 0, loudest = 0, loudestAt = '';
      for (const from of FROM) for (const order of perms(START)) {
        const peaks = [];
        for (let k = 0; k < 3; k++) peaks.push((await t.page.evaluate(([n, w, u]) => window.__game.cueRender(n, { v: 1, seconds: 5, under: u, with: w, starts: 'wizard', fade: 0.6 }), [order[0], order.slice(1), from])).peak);
        const p = Math.max(...peaks), label = `the Valley's start ${order.join('+')} over ${from}, the wizard piece starting at the strike under the wizard's 8 dB duck`;
        t.log(`${label}: ${peaks.join(', ')}`);
        t.expect(p < 0.75, `${label} peaks at ${p} at the shipped volume, not under 0.75`);
        if (p > loudest) { loudest = p; loudestAt = `${order.join('+')} over ${from}`; }
        starts++;
      }
      t.log(`the Valley's start: loudest ${loudestAt} at ${loudest}`);
      t.equal(starts, 6 * FROM.length, "every order of the Valley's start over every piece was rendered");
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S1-01 the contact ride (W5-B04, ruling 80)
  {
    name: 'W6-S1-01 the contact ride does not depend on strike order and never clicks: contacts already sounding are ridden down 4 dB over a 10 ms ramp while a Tier-1 ceremony sounds and let go over 0.4 s after it; contacts struck in the ceremony\'s instant sit ridden from their first sample whichever came first; contacts alone are untouched; the Valley sits 4 dB lower and rides 8 dB more',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.rideRender, null, { timeout: 60000 });
      const R = (ev, o = {}) => t.page.evaluate(([e, opts]) => window.__game.rideRender(e, opts), [ev, o]);
      const RIDE = 0.63, near = (a, b, tol = 0.003) => Math.abs(a - b) <= tol;
      // contacts alone: the ride stays at 1, exactly (a cue alone and the table outside a ceremony are unchanged)
      const alone = await R([['bumper', 0.2], ['sling', 0.25], ['flipHit', 0.6], ['wall', 0.9], ['clack', 1.2]], { seconds: 1.5 });
      t.expect(alone.ms.every((x) => x === 1), 'contacts alone: the ride sits at 1: ' + [...new Set(alone.ms)].join(','));
      // a jackpot (DUCK 0.85 s) over a bumper struck 0.2 s before it: a 10 ms ramp, no step, held, then a 0.4 s release
      const a = await R([['bumper', 0.3], ['jackpot', 0.5]], { seconds: 2.5, windows: [[0.49, 0.52], [1.3, 1.8], [0, 2.5]] });
      t.expect(near(a.ms[499], 1) && a.ms[505] < 0.9 && a.ms[505] > 0.7 && near(a.ms[511], RIDE), `ridden down over 10 ms, not stepped: ${a.ms[499]} -> ${a.ms[505]} -> ${a.ms[511]}`);
      t.expect(a.steps[0] < 0.002 && a.steps[2] < 0.002, 'no sample-to-sample jump anywhere (largest ' + a.steps[2] + ', a step to 0.63 would be 0.37)');
      t.expect(near(a.ms[1300], RIDE) && a.ms[1500] > RIDE + 0.3 * (1 - RIDE) && a.ms[1500] < 1 && near(a.ms[1760], 1), `held for the jackpot's 0.85 s, then let go over 0.4 s: ${a.ms[1300]}, ${a.ms[1500]}, ${a.ms[1760]}`);
      // the same instant, every order: contacts first, ceremony first, interleaved all ride the same, from the first sample
      const same = [];
      for (const ev of [[['bumper', 0.5], ['sling', 0.5], ['jackpot', 0.5]], [['jackpot', 0.5], ['bumper', 0.5], ['sling', 0.5]], [['sling', 0.5], ['jackpot', 0.5], ['bumper', 0.5]]]) same.push(await R(ev, { seconds: 1.8 }));
      t.expect(same.every((r) => JSON.stringify(r.ms) === JSON.stringify(same[0].ms)), 'the same envelope in every strike order');
      t.expect(near(same[0].ms[500], RIDE) && near(same[0].ms[499], 1), 'struck in the ceremony\'s instant, the contacts sit ridden from their first sample: ' + same[0].ms[500]);
      // a ceremony landing while the ride lets go, with a contact sounding: it rides down again from where it is, with no jump
      const b = await R([['bumper', 0.2], ['jackpot', 0.25], ['bumper', 1.3], ['multiball', 1.35]], { seconds: 3, windows: [[0, 3]] });
      t.expect(b.steps[0] < 0.002 && near(b.ms[1360], RIDE) && near(b.ms[2450], RIDE) && near(b.ms[2900], 1, 0.01), `a ride over a ride: no jump (${b.steps[0]}), down at 1.36 s, held to 2.45 s (the multiball's 1.1 s), back at 2.9 s: ${b.ms[1360]}, ${b.ms[2450]}, ${b.ms[2900]}`);
      // the Valley: the contacts sit RIDE lower, eased in and out as the scene changes; under a ceremony RIDE x RIDE more
      const v = await R([['@valley', 0.2], ['bumper', 0.6], ['jackpot', 0.8], ['@open', 2.4]], { seconds: 3, windows: [[0, 3]] });
      t.expect(near(v.ms[100], 1) && near(v.ms[600], RIDE) && near(v.ms[900], RIDE * RIDE * RIDE) && near(v.ms[2900], 1, 0.01) && v.steps[0] < 0.004, `Valley: ${v.ms[100]} -> ${v.ms[600]} -> ${v.ms[900]} -> ${v.ms[2900]}, largest jump ${v.steps[0]}`);
      // C1 (verifier 1b, wave 5): a Valley ride letting go, the Valley ends during the release, then a ceremony lands with a contact sounding; the
      // new level (RIDE, above where the release has got to) is ramped up to, not stepped (25913dc stepped 0.423 -> 0.571 in one sample)
      const c1 = await R([['@valley', 0.1], ['bumper', 0.3], ['jackpot', 0.4], ['@open', 1.26], ['bumper', 1.27], ['jackpot', 1.3]], { seconds: 2.5, windows: [[1.25, 1.35], [0, 2.5]] });
      t.log(`C1: largest jump ${c1.steps[0]} at the jackpot, ${c1.steps[1]} anywhere; level ${c1.ms[1299]} -> ${c1.ms[1305]} -> ${c1.ms[1320]}`);
      t.expect(c1.steps[0] < 0.002 && c1.steps[1] < 0.002,`the Valley ended in a release, then a jackpot over a sounding bumper: no sample jump over 0.002 (${c1.steps[0]} at the jackpot, ${c1.steps[1]} anywhere): ${c1.ms[1299]} -> ${c1.ms[1305]} -> ${c1.ms[1320]}`);
    },
  },
];
