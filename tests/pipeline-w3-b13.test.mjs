// Pipeline wave 3, batch W3-B13: W6-S3-04 mode clock pause while all live balls are saucer-held or on LAYER.RAMP/LAYER.WIRE
// (remaining unbuilt part of W6-S3-04; parts 1-3, 5-6 already landed in W2-B09/W2-B10, and W6-S3-05 already landed in W2-B02/W2-B09).
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES, modeLeft, modeClockPaused, SOAK, gameState } from '../src/js/sim/rules.js';
import { LAYER, addBall } from '../src/js/sim/physics.js';

const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

function inPlay(seed = 31) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, layer: LAYER.FIELD, held: { sw: -2, since: 0 } });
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
function holdOnRamp(G, secs, layer = LAYER.RAMP) {
  const b = G.w.balls[0];
  const x = layer === LAYER.RAMP ? 459.5 : 498, y = layer === LAYER.RAMP ? 700 : 600;
  for (let i = 0; i < Math.round(secs * 120); i++) {
    Object.assign(b, { x, y, vx: 0, vy: 0, layer, held: null });
    tick(G);
  }
}
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0];
  Object.assign(b, { x: h.x, y: h.y, vx: 0, vy: 0, layer: LAYER.FIELD, held: { sw: h.sw, since: G.t } });
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}

export const tests = [
  {
    name: 'W6-S3-04 modeClockPaused detects saucer-held and LAYER.RAMP/LAYER.WIRE states accurately across single-ball and multiball',
    node: true,
    async run(t) {
      const G = inPlay(41);
      const b = G.w.balls[0];
      t.equal(modeClockPaused(G), false, 'synthetic test pin (sw -2) does not pause the clock');

      Object.assign(b, { layer: LAYER.FIELD, held: null });
      t.equal(modeClockPaused(G), false, 'free ball on LAYER.FIELD runs the clock');

      Object.assign(b, { layer: LAYER.RAMP, held: null });
      t.equal(modeClockPaused(G), true, 'single ball on LAYER.RAMP pauses the clock');

      Object.assign(b, { layer: LAYER.WIRE, held: null });
      t.equal(modeClockPaused(G), true, 'single ball on LAYER.WIRE pauses the clock');

      const hVap = T.holes.find((q) => q.name === 'vapors');
      Object.assign(b, { layer: LAYER.FIELD, held: { sw: hVap.sw, since: G.t } });
      t.equal(modeClockPaused(G), true, 'single ball held in Vapors saucer (sw >= 0) pauses the clock');

      // Multiball: 1 ball in saucer + 1 ball live on field -> NOT paused
      const b2 = addBall(G.w, 240, 420, 0, 0, LAYER.FIELD);
      t.equal(modeClockPaused(G), false, 'multiball with a live ball on LAYER.FIELD keeps the clock running');

      // Multiball: 1 ball in saucer + 1 ball on LAYER.WIRE -> paused
      b2.layer = LAYER.WIRE;
      t.equal(modeClockPaused(G), true, 'multiball with all live balls in saucer or on ramp/wire pauses the clock');

      // Drained ball ignored when the remaining live ball is on LAYER.RAMP
      b.held = { sw: -1, drained: true, since: G.t };
      b2.layer = LAYER.RAMP;
      t.equal(modeClockPaused(G), true, 'drained ball ignored when only live ball is on LAYER.RAMP');

      // Zero live balls -> false
      b2.held = { sw: -1, drained: true, since: G.t };
      t.equal(modeClockPaused(G), false, 'zero live balls does not pause');
    },
  },
  {
    name: 'W6-S3-04 tickMode pauses mode clocks, Soak dwell, Derby rivals/surges, and Raid Phase 2 hurry-up while saucer-held or on ramp/wire without blocking mode scoring',
    node: true,
    async run(t) {
      // 1. Tower Climb: 3 s on LAYER.RAMP and 3 s on LAYER.WIRE burn 0 s of modeLeft, and rampMade still scores/wins while paused
      let G = inPlay(51);
      api.startMode(G, MODE.tower); run(G, 2.4);
      const left0 = modeLeft(G);
      holdOnRamp(G, 3, LAYER.RAMP);
      t.expect(Math.abs(modeLeft(G) - left0) < 0.02, '3 s on LAYER.RAMP burns no mode clock: ' + left0.toFixed(2) + ' -> ' + modeLeft(G).toFixed(2));
      holdOnRamp(G, 3, LAYER.WIRE);
      t.expect(Math.abs(modeLeft(G) - left0) < 0.02, '3 s on LAYER.WIRE burns no mode clock: ' + left0.toFixed(2) + ' -> ' + modeLeft(G).toFixed(2));
      // rampMade still registers while ball is on LAYER.RAMP/LAYER.WIRE
      Object.assign(G.w.balls[0], { x: 498, y: 600, vx: 0, vy: 0, layer: LAYER.WIRE, held: null });
      hit(G, 'rampMade');
      t.equal(G.mode && G.mode.progress, 1, 'rampMade still scores in Tower Climb while clock is paused on ramp/wire');
      // Return to LAYER.FIELD -> clock resumes ticking down
      Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, layer: LAYER.FIELD, held: { sw: -2, since: G.t } });
      run(G, 2);
      t.expect(Math.abs(modeLeft(G) - (left0 - 2)) < 0.05, 'clock resumes ticking on LAYER.FIELD: ' + modeLeft(G).toFixed(2));

      // 2. Bathhouse Soak: 5 s on LAYER.RAMP freezes both clock and Soak dwell so lit pair does not step away
      G = inPlay(52);
      api.startMode(G, MODE.soak); run(G, 2.4);
      const soakLit0 = [...G.mode.lit];
      const soakLeft0 = modeLeft(G);
      const dwellLeft0 = G.mode.data.nextMove - G.t;
      holdOnRamp(G, SOAK.dwell + 1, LAYER.RAMP);
      t.equal(G.mode.lit, soakLit0, 'Soak pair does not step while ball rides LAYER.RAMP');
      t.expect(Math.abs(modeLeft(G) - soakLeft0) < 0.02, 'Soak clock paused on LAYER.RAMP');
      t.expect(Math.abs((G.mode.data.nextMove - G.t) - dwellLeft0) < 0.02, 'Soak remaining dwell preserved');

      // 3. Derby Day: 4 s on LAYER.WIRE freezes rival horses, surge windows, and clock
      G = inPlay(53);
      api.startMode(G, MODE.derby); run(G, 2.4);
      const horses0 = [...G.mode.data.horses];
      const surge0 = G.mode.data.surge.map((s) => s - G.t);
      const derbyLeft0 = modeLeft(G);
      holdOnRamp(G, 4, LAYER.WIRE);
      t.equal(G.mode.data.horses, horses0, 'Derby rivals do not advance while ball rides LAYER.WIRE');
      t.expect(Math.abs(modeLeft(G) - derbyLeft0) < 0.02, 'Derby clock paused on LAYER.WIRE');
      t.expect(G.mode.data.surge.every((s, k) => Math.abs((s - G.t) - surge0[k]) < 0.02), 'Derby surge offsets shift cleanly with pause');

      // 4. Raid! 1967 Phase 2: saucer hold at Arlington (unlit lock, 0.6 s) and Vapors Mystery hold (1.8 s) freeze hurry-up clock & value; Vapors still collects win
      G = inPlay(54);
      G.f.locksLit = 0;   // unlit lock so Arlington kicks out after 0.6 s
      api.startMode(G, MODE.raid); run(G, 2.4);
      for (const i of [...G.mode.lit]) hit(G, 'bh' + BATHHOUSES[i]);
      t.equal(G.mode.phase, 2, 'Raid entered Phase 2');
      const raidLeft0 = modeLeft(G), raidVal0 = G.mode.data.value;
      // Hold in Arlington saucer for 0.5 s (before the 0.6 s kickout)
      sink(G, 'lock');
      run(G, 0.5);
      t.expect(Math.abs(modeLeft(G) - raidLeft0) < 0.02, 'Raid Phase 2 clock frozen during Arlington saucer hold: ' + raidLeft0.toFixed(2) + ' -> ' + modeLeft(G).toFixed(2));
      t.expect(Math.abs(G.mode.data.value - raidVal0) < 100, 'Raid Phase 2 hurry-up value frozen during Arlington saucer hold: ' + Math.round(raidVal0) + ' -> ' + Math.round(G.mode.data.value));
      // Shooting The Vapors still collects RAID COMPLETE immediately
      G.cues.length = 0;
      sink(G, 'vapors');
      t.expect(!G.mode && G.f.modesWon[MODE.raid] === 1, 'Vapors saucer still collects Raid Phase 2 win');

      // 5. Multiball stacking: 1 ball on LAYER.RAMP + 1 live ball on LAYER.FIELD keeps clock running; both on ramp/saucer pauses it
      G = inPlay(55);
      api.startMode(G, MODE.tower); run(G, 2.4);
      const b2 = addBall(G.w, 250, 500, 0, 0, LAYER.FIELD);
      b2.held = { sw: -2, since: G.t };
      const mbLeft0 = modeLeft(G);
      holdOnRamp(G, 2, LAYER.RAMP);   // b[0] on RAMP, b2 live on FIELD
      t.expect(Math.abs(modeLeft(G) - (mbLeft0 - 2)) < 0.05, 'with another ball live on FIELD, mode clock keeps ticking: ' + modeLeft(G).toFixed(2));
      // Now hold b2 in a real saucer while b[0] stays on RAMP -> both non-playable -> paused!
      const hLock = T.holes.find((q) => q.name === 'lock');
      b2.held = { sw: hLock.sw, since: G.t };
      const mbLeft1 = modeLeft(G);
      holdOnRamp(G, 2, LAYER.RAMP);
      t.expect(Math.abs(modeLeft(G) - mbLeft1) < 0.02, 'when all live balls are in saucer or on ramp/wire, multiball mode clock pauses: ' + mbLeft1.toFixed(2) + ' -> ' + modeLeft(G).toFixed(2));
      t.equal(gameState(G).mode.clockPaused, true, 'gameState exposes mode.clockPaused');
    },
  },
  {
    name: 'W6-S3-04 in the game: mode clock holds steady on DMD and side line while ball rides ramp or wireform and resumes on the field',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      await t.game('newGame', { balls: 3, seed: 61 });
      await t.game('pause');
      await t.game('step', 241);
      await t.game('act', 'mode', MODE.tower);
      await t.game('step', 300);
      await t.game('act', 'dmdClear');
      await t.game('step', 1);

      const s0 = await t.state();
      t.equal([s0.mode && s0.mode.id, s0.mode && s0.mode.clockPaused], ['tower', false], 'Tower Climb active with clock running on field');
      const left0 = s0.mode.left;

      // Ride LAYER.WIRE for 2 seconds -> clockPaused true, mode.left & HUD steady
      for (let k = 0; k < 4; k++) {
        await t.game('act', 'placeBall', 498, 600, 0, 0, LAYER.WIRE);
        await t.game('step', 60);
      }
      const sWire = await t.state();
      t.equal(sWire.mode && sWire.mode.clockPaused, true, 'clockPaused true on LAYER.WIRE');
      t.expect(Math.abs(sWire.mode.left - left0) < 0.2, 'mode.left held steady across 2 s on LAYER.WIRE: ' + left0 + ' -> ' + sWire.mode.left);

      // Return to LAYER.FIELD -> clockPaused false, mode.left ticks down again
      for (let k = 0; k < 4; k++) {
        await t.game('act', 'placeBall', 242, 480, 0, 0, LAYER.FIELD);
        await t.game('step', 60);
      }
      const sField = await t.state();
      t.equal(sField.mode && sField.mode.clockPaused, false, 'clockPaused false back on LAYER.FIELD');
      t.expect(sField.mode.left <= left0 - 1.5, 'mode.left resumed ticking on LAYER.FIELD: ' + left0 + ' -> ' + sField.mode.left);
    },
  },
];
