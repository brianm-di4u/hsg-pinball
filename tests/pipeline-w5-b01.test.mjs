// Pipeline wave 5, batch W5-B01: gate honesty. The repo's own gates assert the locked WF-1/WF-4 numbers (wf-6 CONTRACT sections 4 and 5),
// not the build as it is. W6-P-N01: the balance tool counts a shot as made by the sound the rules really play for it. Gates that miss a target
// land red here and are fixed by the geometry orders (W5-B02) or recorded by the owner; they are never re-pinned (CD-WF6-10).
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick } from '../src/js/sim/rules.js';
import { SHOT_SOUND } from '../tools/balance.mjs';

const T = compileTable(spec);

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
];
