// Pipeline wave 2, batch W2-B09: opposition and pacing (W1-P-N03 the Raid's hurry-up clock; W1-S2-06 fair modes;
// W1-S3-01 the live state of modes and multiballs on the display and the side line; W1-S3-03 tilt warnings and the outlanes).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, modeLeft, RAID_HURRY_SECS } from '../src/js/sim/rules.js';

const T = compileTable(spec);
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b09', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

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
];
