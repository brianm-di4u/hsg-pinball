// Pipeline wave 2, batch W2-B09: opposition and pacing (W1-P-N03 the Raid's hurry-up clock; W1-S2-06 fair modes;
// W1-S3-01 the live state of modes and multiballs on the display and the side line; W1-S3-03 tilt warnings and the outlanes).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, modeLeft, RAID_HURRY_SECS, SOAK, DERBY, nextModeIndex, heldFrom, ROUND, DIFFICULTY } from '../src/js/sim/rules.js';
import { createWorld, addBall, step as simStep } from '../src/js/sim/physics.js';
import { simulate, TARGETS, trackedLine } from '../tools/balance.mjs';
import { buildLamps, lampStates, CALM, ROW_WANT } from '../src/js/sim/lamps.js';

const T = compileTable(spec);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b09', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
const L = buildLamps();
const TIMES = Array.from({ length: 240 }, (_, i) => i / 120);   // 2 s of render time
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const least = (G, n, reduced = false) => Math.min(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));

// a game in play with its one ball held still mid-table, so nothing drains while the rules are driven by hand
function inPlay(seed = 11) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function hit(G, name) {
  const b = G.w.balls[0];
  G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text);
const subs = (G, text) => G.cues.filter((c) => c.k === 'dmd' && c.text === text).map((c) => c.sub);
// the last ball drains with no save: the end-of-ball count, then the next ball in the shooter lane
function drainLast(G) {
  G.ball.saveUntil = 0;
  G.w.events.push({ t: 'drain', ball: G.w.balls[0].id, x: 240 }); tick(G);
}
function nextBallUp(G) { while (G.scene === 'bonus') tick(G); G.ball.inLane = false; G.cues.length = 0; }
// a Raid past its opening, its lit targets hit one by one; `left` seconds on its clock when the last one is hit
function raidToPhase2(seed, left) {
  const G = inPlay(seed);
  api.startMode(G, MODE.raid); run(G, 2.4);
  const m = G.mode;
  for (const i of [...m.lit]) { if (m.lit.length === 1) m.end = G.t + left; hit(G, 'bh' + BATHHOUSES[i]); }
  return G;
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W1-P-N03
  {
    name: 'W1-P-N03 the Raid\'s third target leaves at least 12 s for the hurry-up, so a late one can still be cashed at the Vapors',
    node: true,
    async run(t) {
      t.equal(RAID_HURRY_SECS, 12, 'the floor is 12 s');
      // the third target with 1.5 s left (the finding's case)
      let G = raidToPhase2(51, 1.5);
      t.equal([G.mode && G.mode.id, G.mode && G.mode.phase], ['raid', 2], 'Phase 2 has started');
      t.expect(modeLeft(G) >= RAID_HURRY_SECS - 0.02, 'the clock has at least 12 s on it (it had 1.5): ' + modeLeft(G).toFixed(2));
      run(G, 11.5);
      t.equal([G.mode && G.mode.id, G.mode && G.mode.phase], ['raid', 2], 'after 11.5 s the hurry-up is still running');
      t.expect(G.mode.data.value > 0, 'with its value: ' + Math.round(G.mode.data.value));
      G.cues.length = 0;
      sink(G, 'vapors');
      t.expect(dmds(G).includes('RAID COMPLETE') && !G.mode && G.f.modesWon[MODE.raid] === 1, 'the Vapors collects it and the Raid is won: ' + dmds(G));
      // left alone, it ends when the 12 s run out
      G = raidToPhase2(52, 0.5);
      const end = G.mode.end;
      run(G, RAID_HURRY_SECS - 0.2);
      t.equal(G.mode && G.mode.phase, 2, 'still running just before the 12 s are up');
      run(G, 0.5);
      t.expect(!G.mode && G.f.modesPlayed[MODE.raid] === 1 && !G.f.modesWon[MODE.raid], 'and lost just after (end ' + end.toFixed(2) + ')');
      // with more than 12 s left the clock is not touched
      G = raidToPhase2(53, 30);
      t.expect(Math.abs(modeLeft(G) - 30) < 0.05, 'a third target with 30 s left keeps its 30 s: ' + modeLeft(G).toFixed(2));
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S2-06
  {
    name: 'W1-S2-06 Bathhouse Soak lights two neighbouring houses that step north to south every 4.75 s, on past each bath, with no random jumps; 5 baths in round 0',
    node: true,
    async run(t) {
      t.equal([SOAK.lit, SOAK.dwell, SOAK.warn, SOAK.goal], [2, 4.75, 1, 5], 'two houses, 4.75 s a step, a 1 s warning, 5 baths');
      const seq = (seed) => {
        const G = inPlay(seed); api.startMode(G, MODE.soak); G.mode.end = Infinity;   // past its 40 s, to see the whole sweep
        const out = [G.mode.lit.join('')];
        run(G, 2.2 + SOAK.dwell / 2);   // read each step in the middle of its dwell
        for (let k = 0; k < 8; k++) { run(G, SOAK.dwell); out.push(G.mode.lit.join('')); }
        return { G, out };
      };
      const a = seq(61), b = seq(62);
      // OQ-WF6-R3-02 (interim until the WF-1 geometry move lifts every house over 0.03, W6-B04): the pair steps past Superior + Hale, the one pair
      // with no house at the aim floor, so the sweep runs Hale + Maurice to Buckstaff + Lamar and back (it was '01' first and after Lamar)
      t.equal(a.out, ['12', '23', '34', '45', '56', '67', '12', '23', '34'], 'Hale and Maurice first, one house south a step, back to the north end after Lamar, past Superior + Hale');
      t.equal(b.out, a.out, 'and the same in every game: no random jump');
      t.equal(a.G.mode.need, 5, 'round 0 asks 5 baths');
      // a bath moves the pair on past the house hit
      const G = inPlay(63); api.startMode(G, MODE.soak); run(G, 2.4); run(G, SOAK.dwell);
      t.equal(G.mode.lit, [2, 3], 'the pair is at Maurice and Fordyce');   // one step in from Hale + Maurice (OQ-WF6-R3-02 interim; it was two steps from Superior + Hale)
      hit(G, 'bhFordyce');
      t.equal([G.mode.progress, G.mode.lit], [1, [4, 5]], 'a bath at Fordyce: 1 made, the pair moves on to Quapaw and Ozark');
      t.expect(Math.abs(G.mode.data.nextMove - (G.t + SOAK.dwell)) < 0.01, 'with a fresh 4.75 s');
      hit(G, 'bhSuperior');
      t.equal(G.mode.progress, 1, 'a house that is not lit is no bath');
      hit(G, 'bhOzark'); t.equal(G.mode.lit, [6, 7], 'Ozark moves it to Buckstaff and Lamar');
      hit(G, 'bhLamar'); t.equal(G.mode.lit, [1, 2], 'and a bath at Lamar starts it again at the north end, past Superior + Hale (OQ-WF6-R3-02 interim; it was [0, 1])');
      hit(G, 'bhHale'); t.equal(G.mode.lit, [2, 3], 'a bath at Hale moves it on to Maurice and Fordyce'); hit(G, 'bhFordyce');
      t.expect(!G.mode && G.f.modesWon[MODE.soak] === 1, 'five baths win it');
      // round 2 asks two more, up to the cap
      const R = inPlay(64); R.f.round = 2; api.startMode(R, MODE.soak);
      t.equal(R.mode.need, Math.min(ROUND.goalMax.soak, SOAK.goal + 2), 'round 2 asks 7');
    },
  },
  {
    name: 'W1-S2-06 the Soak pair is steady while it stays and blinks only in its last second (under reduced motion it steps back instead)',
    node: true,
    async run(t) {
      const G = inPlay(65); G.f.row = new Array(8).fill(1);
      api.startMode(G, MODE.soak); run(G, 2.4); G.lampShow = null;
      const lit = G.mode.lit.map((i) => 'bh' + BATHHOUSES[i]);
      t.equal(lit.map((n) => [peak(G, n), least(G, n)]), [[1, 1], [1, 1]], 'steady at full while it stays');
      run(G, SOAK.dwell - SOAK.warn - 0.2 + 0.2); G.lampShow = null;   // into the last second
      t.expect(G.t >= G.mode.data.nextMove - SOAK.warn && G.mode.lit.map((i) => 'bh' + BATHHOUSES[i]).join() === lit.join(), 'the same pair, in its last second');
      // W6-S4-01 (W6-B04): a wanted Row house blinks 1 to ROW_WANT.lo (0.55), never into the dark (it blinked 1 to 0.15, asserted here as under 0.5),
      // and under reduced motion holds at ROW_WANT.lo (it stepped down to CALM.next, 0.5); the blink and the step down are kept, at the new trough
      t.expect(lit.every((n) => peak(G, n) === 1 && least(G, n) === ROW_WANT.lo), 'blinks 1 to ' + ROW_WANT.lo + ': ' + lit.map((n) => least(G, n)).join());
      t.equal(lit.map((n) => [peak(G, n, true), least(G, n, true)]), [[ROW_WANT.lo, ROW_WANT.lo], [ROW_WANT.lo, ROW_WANT.lo]], 'reduced motion: steady, a step down to ' + ROW_WANT.lo);
    },
  },
  {
    name: 'W1-S2-06 Derby Day: each rival\'s pace is within 0.19 of 1 (it was 0.4), the surges and the 2nd-place pay stay',
    node: true,
    async run(t) {
      t.equal(DERBY.paceVar, 0.19, 'paceVar 0.19');
      t.expect(DERBY.surgeRate > 0 && DERBY.surgeSecs > 0, 'the surges stay');
      const paces = [];
      let passes = 0, placed = 0;
      const count = (G) => { passes += G.cues.filter((c) => c.k === 'sound' && c.name === 'rivalPass').length; placed += dmds(G).filter((x) => x === 'YOU PLACED 2ND').length; G.cues.length = 0; };
      for (let seed = 1; seed <= 60; seed++) {
        const G = inPlay(seed); api.startMode(G, MODE.derby); paces.push(...G.mode.data.pace); G.mode.end = Infinity;   // run until a horse is home
        run(G, 2.4); count(G);
        // the player makes five shots, 7 s apart (90%), and the race runs on until a rival is home
        for (let k = 0; k < 5 && G.mode; k++) { hit(G, ['rampMade', 'orbitTop', 'reserve'][k % 3]); count(G); run(G, 7); count(G); }
        run(G, 40); count(G);
      }
      t.expect(Math.min(...paces) >= 1 - DERBY.paceVar && Math.max(...paces) <= 1 + DERBY.paceVar, 'paces ' + Math.min(...paces).toFixed(3) + ' to ' + Math.max(...paces).toFixed(3));
      t.expect(passes > 0 && placed > 0, 'rivals still pass the player (' + passes + ') and a 2nd place still pays (' + placed + ' of 60)');
    },
  },
  {
    name: 'W1-S2-06 a mode the ball drains out of with something made is held: not played, served next, and back with its count and a full clock',
    node: true,
    async run(t) {
      // Tower Climb, one ramp made, then the ball drains
      let G = inPlay(71); api.startMode(G, MODE.tower); run(G, 2.4);
      hit(G, 'rampMade'); t.equal(G.mode.progress, 1, 'one ramp made');
      drainLast(G);
      t.equal([G.mode, G.f.held && G.f.held.i, G.f.held && G.f.held.progress, G.f.modesPlayed[MODE.tower]], [null, MODE.tower, 1, 0], 'held with its 1, not counted as played');
      t.equal(G.bonus.parts.find((p) => p[0] === 'MODES')[1], 5000, 'the bonus pays it as a mode played, as before');
      t.equal(nextModeIndex(G.f), MODE.tower, 'it is the mode the Vapors serves next');
      nextBallUp(G);
      sink(G, 'vapors');
      t.equal([G.mode && G.mode.id, G.mode && G.mode.progress, G.f.held], ['tower', 1, null], 'the next ball\'s Vapors brings it back at 1 of 3');
      t.equal(subs(G, 'TOWER CLIMB'), ['BACK AT 1 OF 3'], 'and the display says so');
      t.expect(Math.abs(G.mode.end - G.mode.t0 - MODES[MODE.tower].dur) < 0.01, 'with a full clock');
      t.equal(G.f.nextMode, (MODE.tower + 1) % 6, 'the ladder goes on after it as before');
      // Derby: every horse where it was
      G = inPlay(72); api.startMode(G, MODE.derby); run(G, 2.4); hit(G, 'rampMade'); run(G, 3);
      const horses = [...G.mode.data.horses];
      drainLast(G); nextBallUp(G); sink(G, 'vapors');
      t.equal(G.mode && G.mode.data.horses.map((v) => +v.toFixed(6)), horses.map((v) => +v.toFixed(6)), 'Derby Day comes back with all four horses where they were');
      // the Raid with its targets made comes back in its hurry-up
      G = inPlay(73); api.startMode(G, MODE.raid); run(G, 2.4);
      for (const i of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[i]);
      t.equal(G.mode.phase, 2, 'Raid in its hurry-up');
      drainLast(G); nextBallUp(G); sink(G, 'vapors');
      t.equal([G.mode && G.mode.id, G.mode && G.mode.phase, G.mode && G.mode.lit.length], ['raid', 2, 0], 'comes back in its hurry-up');
      G = inPlay(74); api.startMode(G, MODE.raid); run(G, 2.4); hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]);
      drainLast(G); nextBallUp(G); sink(G, 'vapors');
      t.equal([G.mode.progress, G.mode.lit.length, G.mode.need], [1, 2, 3], 'a Raid with 1 made comes back with 2 targets lit');
      // nothing made: ended and played, as before; a tilt ends it uncounted; the wizard clears a held mode
      G = inPlay(75); api.startMode(G, MODE.coaster); run(G, 2.4); drainLast(G);
      t.equal([G.f.held, G.f.modesPlayed[MODE.coaster]], [null, 1], 'a mode with nothing made ends with its ball and is played');
      G = inPlay(76); api.startMode(G, MODE.tower); run(G, 2.4); hit(G, 'rampMade'); api.tilt(G); run(G, 1); drainLast(G);
      t.equal([G.f.held, G.f.modesPlayed[MODE.tower]], [null, 0], 'a tilt ends it, held or counted neither');
      G = inPlay(77); api.startMode(G, MODE.tower); run(G, 2.4); hit(G, 'rampMade'); drainLast(G); nextBallUp(G);
      api.startValley(G); api.endMultiball(G);
      t.equal(G.f.held, null, 'a new round after the wizard starts with nothing held');
      // a held mode read back from a save
      t.equal(heldFrom({ i: 1, progress: 54, phase: 1, horses: [54, 60, 20, 33], want: '', spins: 0 }), { i: 1, progress: 54, phase: 1, horses: [54, 60, 20, 33], want: '', spins: 0 }, 'a saved held mode reads back');
      t.equal([heldFrom(null), heldFrom({ i: 9, progress: 1 }), heldFrom({ i: 2, progress: 0 }), heldFrom({ i: 2, progress: 'x' }), heldFrom('raid')], [null, null, null, null, null], 'and anything else is none');
    },
  },
  {
    name: 'W1-S2-06 in the game: a held mode is saved with the ball, and Continue brings it back',
    viewports: ['desktop'],
    async run(t) {
      const readRes = () => t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:resume')));
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 81 }); await t.game('pause'); await t.game('step', 241);
      await t.game('act', 'mode', MODE.tower); await t.game('step', 300);
      await t.game('act', 'switch', 'rampMade'); await t.game('step', 2);
      t.equal((await t.state()).mode.progress, 1, 'one ramp made in Tower Climb');
      await t.game('setState', { ball: { saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const s = await t.state();
      t.equal([s.scene, s.player.ball, s.features.held && s.features.held.i, s.features.held && s.features.held.progress], ['game', 2, MODE.tower, 1], 'Ball 2 is served with Tower Climb held at 1');
      const saved = await readRes();
      t.equal(saved && saved.features.held && [saved.features.held.i, saved.features.held.progress], [MODE.tower, 1], 'and the saved game holds it');
      await t.reload();
      await t.page.click('#b-continue');
      await t.waitFrames(6); await t.game('pause'); await t.game('step', 10);
      const r = await t.state();
      t.equal([r.player.ball, r.features.held && r.features.held.i, r.features.held && r.features.held.progress], [2, MODE.tower, 1], 'Continue brings back Ball 2 with the held mode');
      await t.game('act', 'switch', 'vapors', 'hole'); await t.game('step', 2);
      const m = (await t.state()).mode;
      t.equal(m && [m.id, m.progress], ['tower', 1], 'and the Vapors serves it at 1 of 3');
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S3-03
  {
    name: 'W1-S3-03 an outlane guard off each outer rail turns a ball hugging the rail toward the inlane; it touches the rail, and no ball rests on or behind it',
    node: true,
    async run(t) {
      const L = T.segs.find((q) => q.name === 'outGuardL'), R = T.segs.find((q) => q.name === 'outGuardR');
      t.expect(L && R, 'a guard on each side');
      t.equal([R.ax + L.bx, R.bx + L.ax, R.ay, R.by].map((v) => +v.toFixed(3)), [485, 485, L.by, L.ay].map((v) => +v.toFixed(3)), 'mirrored about the middle');
      t.expect(Math.min(L.ax, L.bx) - L.r <= 14 + 0.01 && Math.max(L.ay, L.by) < 432 && Math.min(L.ay, L.by) > 330, 'its top meets the rail, between the orbit deflector and the divider post: ' + JSON.stringify([L.ax, L.ay, L.bx, L.by]));
      let worst = 0, n = 0;
      for (let x = 14; x <= 70; x += 3.3) for (let y = 335; y <= 430; y += 6.1) for (const vx of [0, 60, -60]) {
        if (T.segs.some((s2) => { const ux = s2.bx - s2.ax, uy = s2.by - s2.ay, L2 = ux * ux + uy * uy, u = Math.max(0, Math.min(1, ((x - s2.ax) * ux + (y - s2.ay) * uy) / L2)); return Math.hypot(x - s2.ax - ux * u, y - s2.ay - uy * u) < s2.r + 14; }) || T.circles.some((c) => Math.hypot(x - c.x, y - c.y) < c.r + 14)) continue;
        const w = createWorld(T), b = addBall(w, x, y, vx, 0); let rest = 0;
        for (let k = 0; k < 120 * 4 && b.y > 300; k++) { simStep(w); rest = Math.max(rest, b.still); }
        n++; worst = Math.max(worst, rest);
        t.expect(rest < 3, `at ${x.toFixed(1)}, ${y.toFixed(1)} (${vx}) the ball lay still ${rest.toFixed(2)} s`);
      }
      t.expect(n > 150, 'balls dropped: ' + n + ', longest still ' + worst.toFixed(2) + ' s');
    },
  },
  {
    name: 'W1-S3-03 side drains are under 35% for the skill-0.95 bot on Standard and the skill-0.8 bot on Expert; Standard keeps one kickback a side, Expert none and no save',
    node: true,
    async run(t) {
      t.equal([DIFFICULTY.standard.kickbacks, DIFFICULTY.expert.kickbacks, DIFFICULTY.expert.saveSecs], [1, 0, 0], 'CD-WF0-05 and CD-WF1-05 as they were');
      const s95 = simulate({ games: 100, skill: 0.95, seed: 9001, rotate: true }), x80 = simulate({ games: 100, skill: 0.8, seed: 9001, rotate: true, difficulty: 'expert' });
      t.log(`Standard 0.95: side ${(s95.sideShare * 100).toFixed(1)}% of ${s95.drainTotal}, ball ${s95.ballAvg.toFixed(1)} s; Expert 0.8: side ${(x80.sideShare * 100).toFixed(1)}% of ${x80.drainTotal}, ball ${x80.ballAvg.toFixed(1)} s`);
      t.expect(s95.sideShare < TARGETS.sideMax, 'Standard, skill 0.95: side drains ' + (s95.sideShare * 100).toFixed(1) + '% (48% before)');
      // ruling 88 (OQ-WF6-R3-04): side drains on raw Expert at skill 0.8 are owner-tracked (tools/balance.mjs OWNER_TRACKED): while the line is on the
      // list a miss is logged with its decision id, not failed. Standard at skill 0.95 and the kickbacks and save stay strict.
      const x80Line = trackedLine({ gate: 'expert-0.8', check: 'side' });
      if (x80Line && !(x80.sideShare < TARGETS.sideMax)) t.log(`owner-tracked (${x80Line.decision}): Expert, skill 0.8: side drains ${(x80.sideShare * 100).toFixed(1)}% are not under ${TARGETS.sideMax * 100}%`);
      else t.expect(x80.sideShare < TARGETS.sideMax, 'Expert, skill 0.8: side drains ' + (x80.sideShare * 100).toFixed(1) + '% (59% before)');
    },
  },
  {
    name: 'W1-S3-03 in the game: the tilt warnings of the ball stay beside the ball number, a dot for each and an open one for each left, and go with the ball',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, difficulty: 'standard' });
      await t.game('newGame', { balls: 3, seed: 98, difficulty: 'standard' }); await t.game('pause'); await t.game('step', 241);
      const read = () => t.page.evaluate(() => { const e = document.querySelector('#tiltwarn'), r = e.getBoundingClientRect(); return { hidden: e.hidden || r.width === 0, text: e.textContent, label: e.getAttribute('aria-label'), last: e.classList.contains('last'), w: getComputedStyle(e).color }; });
      t.expect((await read()).hidden, 'none before a warning');
      const warn = async () => { const w0 = (await t.state()).player.warnings; for (let i = 0; i < 6 && (await t.state()).player.warnings === w0; i++) await t.game('act', 'nudge', 'up'); await t.game('step', 1); };
      await warn();
      let r = await read();
      t.equal([r.hidden, r.text, r.last], [false, 'Tilt ●○', false], 'one warning of two: ' + r.text);
      t.equal(r.label, 'Tilt warnings: 1 of 2', 'and it is said: ' + r.label);
      await shot(t, 'w1-s3-03-tilt-1');
      await warn();
      r = await read();
      t.equal([r.text, r.last], ['Tilt ●●', true], 'the last one: ' + r.text);
      t.expect(/the next one tilts/.test(r.label), r.label);
      await t.game('step', 600); r = await read();
      t.equal(r.text, 'Tilt ●●', 'it stays while the ball is in play (the callout is gone)');
      await t.game('setState', { ball: { saveUntil: 0 } }); await t.game('act', 'placeBall', 242, 60, 0, -1500); await t.game('step', 400);
      t.equal([(await t.state()).player.ball, (await read()).hidden], [2, true], 'a new ball starts with none');
      await t.checkLayout();
      await t.game('applySettings', { difficulty: 'expert' });
      await t.game('newGame', { balls: 3, seed: 99, difficulty: 'expert' }); await t.game('pause'); await t.game('step', 241);
      await warn(); r = await read();
      t.equal([r.text, r.last], ['Tilt ●', true], 'Expert has one warning, and it is the last: ' + r.text);
      await t.game('applySettings', { difficulty: 'standard' });
    },
  },
  // ---------------------------------------------------------------------------------------------- W1-S3-01
  {
    name: 'W1-S3-01 the last five seconds of the Valley of the Vapors are counted down once a second, as a mode\'s are',
    node: true,
    async run(t) {
      const G = inPlay(91); api.startValley(G); run(G, 1); G.cues.length = 0;
      G.mb.end = G.t + 5.5; run(G, 6);
      t.equal(G.cues.filter((c) => c.k === 'sound' && c.name === 'countTick').map((c) => c.n).join(), '5,4,3,2,1', 'five ticks, five to one');
      t.expect(G.cues.some((c) => c.k === 'sound' && c.name === 'vaporsClear'), 'then the Vapors clear');
      const H = inPlay(92); api.startValley(H); run(H, 1); H.cues.length = 0; run(H, 20);
      t.equal(H.cues.filter((c) => c.k === 'sound' && c.name === 'countTick').length, 0, 'and none before the last five seconds');
    },
  },
  {
    name: 'W1-S3-01 in the game: the display and the side line show what a mode and a multiball are worth now (Valley, Raid hurry-up, Derby place, Arlington jackpot, Grand Soak)',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      const line = async () => { await t.game('step', 1); return (await t.state()).dmd.line; };
      const side = () => t.page.evaluate(() => document.querySelector('#modeline').textContent);
      const fresh = async (seed) => { await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241); await t.game('act', 'dmdClear'); };
      // the Valley: clock, multiplier and shots, then VAPORS! and the pot
      await fresh(93);
      await t.game('act', 'multiball', 'valley'); await t.game('step', 2);
      let l = await line();
      t.expect(/^VALLEY \d+s · 1X · 0\/6$/.test(l), 'Valley: ' + l);
      if (t.viewport === 'desktop') t.expect(/^Valley of the Vapors · \d+s · 1x · 0\/6( · SAVE \d+s)?$/.test(await side()), 'side line: ' + await side());
      else t.expect(/^Valley \d+s · 1x · 0\/6( · SAVE \d+s)?$/.test(await side()), 'the pill: ' + await side());   // W6-S1-04: in the Valley the phone's ball save comes after the climax (it led)
      for (let k = 0; k < 6; k++) { await t.game('act', 'switch', 'rampMade'); await t.game('step', 2); }
      l = await line();
      t.expect(/^VALLEY \d+s · VAPORS!$/.test(l), 'six shots: ' + l);
      if (t.viewport === 'desktop') t.expect(/^Valley of the Vapors · \d+s · 1x · Vapors! · pot 300,000( · SAVE \d+s)?$/.test(await side()), 'side line with the pot: ' + await side());
      await t.game('act', 'dmdClear'); await t.game('step', 1);
      const rows = await t.game('dmdRows');
      t.expect(rows.slice(0, 7).some((r) => /[1-3]/.test(r)) && rows.slice(11, 18).some((r) => /[1-3]/.test(r)) && rows.slice(22, 29).some((r) => /[1-3]/.test(r)), 'the display has three lines: score, clock, VAPORS! and pot');
      await shot(t, 'w1-s3-01-valley');
      // the Raid's hurry-up, falling
      await fresh(94);
      await t.game('act', 'mode', MODE.raid); await t.game('step', 300);
      for (const i of (await t.state()).mode.lit) { await t.game('act', 'switch', 'bh' + BATHHOUSES[i]); await t.game('step', 2); }
      const a = await line(); await t.game('step', 240); const b = await line();
      const val = (x) => +x.replace(/[^0-9]/g, '');
      t.expect(/^HURRY UP [\d,]+$/.test(a) && /^HURRY UP [\d,]+$/.test(b) && val(b) < val(a) && val(a) <= 200000, 'the hurry-up value falls: ' + a + ' then ' + b);
      t.expect(/^Raid! 1967 · Hurry up [\d,]+ · \d+s$/.test(await side()), 'side line: ' + await side());
      // Derby Day: the place, and the race on the display between callouts
      await fresh(95);
      await t.game('act', 'mode', MODE.derby); await t.game('step', 400); await t.game('act', 'dmdClear');
      l = await line();
      t.expect(/^DERBY \d+s · \d+% · (1ST|2ND|3RD|4TH)$/.test(l), 'Derby: ' + l);
      await t.game('act', 'switch', 'rampMade'); await t.game('step', 900); await t.game('act', 'switch', 'orbitTop'); await t.game('step', 600); await t.game('act', 'dmdClear'); await t.game('step', 1);
      const dr = await t.game('dmdRows');
      const lanes = [8, 12, 16, 20].map((y) => dr[y].split('').findIndex((c) => c === '3' || c === '2'));
      t.expect(lanes.every((x) => x >= 0) && dr[0].includes('3'), 'four horses on their track under the score and place: ' + lanes);
      await shot(t, 'w1-s3-01-derby');
      // the Arlington jackpot and the Grand Soak count
      await fresh(96);
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 2);
      t.equal(await line(), 'RAMP JP LIT', 'Arlington: the ramp jackpot is lit');
      await t.game('act', 'switch', 'rampMade'); await t.game('step', 2);
      t.equal(await line(), 'ORBIT LIGHTS JP', 'collected: the orbit lights it again');
      await fresh(97);
      await t.game('act', 'multiball', 'soak'); await t.game('step', 2);
      t.equal(await line(), 'GRAND SOAK 0/8', 'Grand Soak: none of 8');
      await t.game('act', 'switch', 'bhHale', 'target'); await t.game('step', 2);
      t.equal(await line(), 'GRAND SOAK 1/8', 'one of 8');
      t.expect(/^(SAVE \d+s · )?Grand Soak Multiball · 1\/8/.test(await side()), 'side line: ' + await side());
      await t.checkLayout();
    },
  },
];
