// Pipeline wave 3, batch W3-B08: sonic information gameplay audio hooks & dynamic ducking (W4-S4-03).
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, flipper, nudge, mystery, MODES } from '../src/js/sim/rules.js';
import { TICK, SKILL_LANES } from '../src/js/sim/physics.js';
import { audio, unlock, sfx, setCharge, stopMusic } from '../src/js/ui/audio.js';

const T = compileTable(spec);
const W = spec.width;
const panOf = (x) => Math.max(-0.7, Math.min(0.7, (x / W) * 2 - 1));
const fresh = (seed = 7) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };
const run = (G, secs) => { for (let i = 0; i < Math.round(secs / TICK); i++) tick(G); };
const hit = (G, name, x, t = 'hit') => { G.w.events.push({ t, sw: T.sw[name], speed: 1000, dir: 1, ball: G.w.balls[0] ? G.w.balls[0].id : 0, x }); tick(G); };
const sounds = (G, name) => G.cues.filter((c) => c.k === 'sound' && (!name || c.name === name));

function makeAudioSpy() {
  const nodes = [];
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  const param = (calls, val = 0) => ({
    value: val,
    cancelScheduledValues: (t) => calls.push(['cancel', t]),
    setValueAtTime: (v, t) => calls.push(['set', v, t]),
    exponentialRampToValueAtTime: (v, t) => calls.push(['exp', v, t]),
    linearRampToValueAtTime: (v, t) => calls.push(['lin', v, t]),
    setTargetAtTime: (v, t, tc) => calls.push(['target', v, t, tc]),
  });
  const mkNode = (kind) => {
    const gCalls = [], fCalls = [], outs = [];
    const o = {
      id: nodes.length, kind, outs, gCalls, fCalls, type: '',
      gain: param(gCalls, 1), frequency: param(fCalls, 0), Q: { value: 0 }, pan: param([], 0),
      buffer: null, curve: null, oversample: 'none',
      connect(x) { outs.push(x && x._raw ? x._raw : x); return x; },
      start() {}, stop() {}, disconnect() {},
    };
    o._raw = o;
    nodes.push(o);
    return new Proxy(o, { get: (_, k) => (k in o ? o[k] : stub()), set: (_, k, v) => { o[k] = v; return true; } });
  };
  class Ctx {
    constructor() {
      this.currentTime = 10; this.sampleRate = 22050; this.state = 'running';
      this.destination = { kind: 'destination' }; Ctx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) { const chs = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, getChannelData: (i) => chs[i] }; }
    createGain() { return mkNode('gain'); }
    createOscillator() { return mkNode('osc'); }
    createBiquadFilter() { return mkNode('biquad'); }
    createBufferSource() { return mkNode('bufsrc'); }
    createDynamicsCompressor() { return mkNode('comp'); }
    createWaveShaper() { return mkNode('shaper'); }
    createConvolver() { return mkNode('conv'); }
    createDelay() { return mkNode('delay'); }
    createStereoPanner() { return mkNode('panner'); }
  }
  return { Ctx, nodes };
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- (1) Valley shots, ready, countdown
  {
    name: 'W4-S4-03 Valley of the Vapors emits escalating valleyHit ladder, 6-shot valleyReady chime, and final-5s countTick',
    node: true,
    async run(t) {
      const G = fresh(11);
      G.ball.inLane = false;
      api.startValley(G);
      G.cues.length = 0;

      const shots = [
        ['rampMade', 450], ['orbitTop', 45], ['reserve', 410],
        ['bhSuperior', 180], ['lock', 240], ['rampMade', 450], ['orbitTop', 45],
      ];
      const hitNs = [], hitXs = [], readyAt = [];
      shots.forEach(([sw, x], idx) => {
        G.cues.length = 0;
        hit(G, sw, x, sw === 'lock' ? 'hole' : 'hit');
        const vh = sounds(G, 'valleyHit');
        t.equal(vh.length, 1, `shot ${idx + 1} (${sw}) emits one valleyHit`);
        hitNs.push(vh[0].n);
        hitXs.push(vh[0].x);
        if (sounds(G, 'valleyReady').length) readyAt.push(idx + 1);
      });
      t.equal(hitNs, [1, 2, 3, 4, 5, 6, 7], 'valleyHit climbs steps 1..7');
      t.expect(hitXs.every((x) => x != null), 'valleyHit cues carry positional x');
      t.equal(readyAt, [6], 'valleyReady chimes exactly once on the 6th shot');

      // Final 5 seconds countdown in tickMultiball()
      G.mb.end = G.t + 5.4;
      G.cues.length = 0;
      run(G, 5.8);
      t.equal(sounds(G, 'countTick').map((c) => c.n), [5, 4, 3, 2, 1], 'Valley final 5 s emits countTick 5..1');

      // Verify valleyHit frequencies climb monotonically across steps 1..6 in WebAudio
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const peakFreqs = [];
        for (let step = 1; step <= 6; step++) {
          Ctx.last.currentTime += 1;
          const b0 = nodes.length;
          sfx('valleyHit', 1, 0, { n: step });
          const tri = nodes.slice(b0).find((n) => n.kind === 'osc' && n.type === 'triangle');
          peakFreqs.push(tri.fCalls[0][1]);
        }
        for (let i = 1; i < peakFreqs.length; i++) {
          t.expect(peakFreqs[i] > peakFreqs[i - 1], `valleyHit pitch step ${i + 1} > step ${i}: ${peakFreqs[i - 1].toFixed(1)} -> ${peakFreqs[i].toFixed(1)}`);
        }
      } finally {
        stopMusic(); audio.ctx = null; audio.hold = false; delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- (2) Jackpot-Lit cues
  {
    name: 'W4-S4-03 Arlington orbit/reserve and Grand Soak 8th bathhouse emit dedicated jpLit cues',
    node: true,
    async run(t) {
      // Arlington Multiball: orbitTop lights JP -> jpLit (n=0); second orbit while lit does not duplicate; reserve lights JP -> jpLit (n=0)
      const G = fresh(12);
      G.ball.inLane = false;
      api.startArlington(G);
      G.mb.jackpotLit = false; G.cues.length = 0;
      hit(G, 'orbitTop', 45);
      t.equal(sounds(G, 'jpLit').map((c) => c.n), [0], 'Arlington orbitTop emits jpLit n=0');
      G.cues.length = 0;
      hit(G, 'orbitTop', 45);
      t.equal(sounds(G, 'jpLit').length, 0, 'already-lit Arlington JP does not re-emit jpLit');

      G.mb.jackpotLit = false; G.cues.length = 0;
      hit(G, 'reserve', 410);
      t.equal(sounds(G, 'jpLit').map((c) => c.n), [0], 'Arlington reserve emits jpLit n=0');

      // Grand Soak Multiball: hitting the final unhit bathhouse lights Super Jackpot -> jpLit (n=1)
      const H = fresh(13);
      H.ball.inLane = false;
      api.startGrandSoak(H);
      H.mb.hit = [1, 1, 1, 1, 1, 1, 1, 0];
      H.cues.length = 0;
      hit(H, 'bh' + BATHHOUSES[7], 360);
      t.equal(H.mb.superLit, true, 'Grand Soak Super Jackpot lit');
      t.equal(sounds(H, 'jpLit').map((c) => c.n), [1], 'Grand Soak Super Jackpot Lit emits jpLit n=1');
    },
  },

  // ---------------------------------------------------------------------------------------------- (3) Dedicated gameplay cues
  {
    name: 'W4-S4-03 dedicated cues: wrongSide buzz, tiltClick, ballSearch, boilCool, panned kickback, L/R nudge, soakStep, Match knocker',
    node: true,
    async run(t) {
      // 1. Tub Race WRONG SIDE -> wrongSide (descending), never neutral switch
      const G = fresh(14);
      G.ball.inLane = false;
      api.startMode(G, MODES.findIndex((m) => m.id === 'tub'));
      run(G, 3);
      hit(G, 'rampMade', 450);   // right side -> now wants L
      G.cues.length = 0;
      hit(G, 'rampMade', 450);   // wrong side
      t.equal(sounds(G, 'wrongSide').length, 1, 'Tub Race wrong side emits wrongSide');
      t.equal(sounds(G, 'switch').length, 0, 'Tub Race wrong side no longer aliases switch');

      // 2. Bathhouse Soak step tick
      const S = fresh(15);
      S.ball.inLane = false;
      api.startMode(S, MODES.findIndex((m) => m.id === 'soak'));
      run(S, 2.5);
      S.cues.length = 0;
      run(S, 5.0);
      const steps = sounds(S, 'soakStep');
      t.expect(steps.length >= 1 && steps[0].n === 1, 'Bathhouse Soak step emits soakStep with new pair index: ' + JSON.stringify(steps));

      // 3. Boil cool-down sigh
      const B = fresh(16);
      B.ball.inLane = false;
      B.f.springTemp = 143; B.f.boilUntil = B.t + 0.1; B.cues.length = 0;
      run(B, 0.25);
      t.equal(sounds(B, 'boilCool').length, 1, 'Boil cool-down emits boilCool');

      // 4. Distinct panned solenoid kickback (not soft save)
      const K = fresh(17);
      K.ball.inLane = false; K.ball.launched = true; K.ball.saveUntil = 0;
      K.w.balls[0].x = 40; K.w.balls[0].y = 260; K.cues.length = 0;
      hit(K, 'outL', 40);
      const kbL = sounds(K, 'kickback');
      t.expect(kbL.length === 1 && panOf(kbL[0].x) < -0.5, `left kickback emits panned kickback (${kbL[0] && panOf(kbL[0].x).toFixed(2)})`);
      t.equal(sounds(K, 'save').length, 0, 'kickback no longer reuses soft save');
      K.w.balls[0].x = 460; K.w.balls[0].y = 260; K.ball.saveUntil = 0; K.cues.length = 0;
      hit(K, 'outR', 460);
      const kbR = sounds(K, 'kickback');
      t.expect(kbR.length === 1 && panOf(kbR[0].x) > 0.5, `right kickback emits panned kickback (${kbR[0] && panOf(kbR[0].x).toFixed(2)})`);

      // 5. L/R-panned nudge (up stays centered)
      const N = fresh(18);
      N.ball.inLane = false; N.cues.length = 0;
      nudge(N, 'left');
      N.player.bob = 0; nudge(N, 'right');
      N.player.bob = 0; nudge(N, 'up');
      const ns = sounds(N, 'nudge');
      t.equal(ns.length, 3, 'three nudges emitted');
      t.expect(panOf(ns[0].x) <= -0.5, 'left nudge pans left: ' + panOf(ns[0].x).toFixed(2));
      t.expect(panOf(ns[1].x) >= 0.5, 'right nudge pans right: ' + panOf(ns[1].x).toFixed(2));
      t.equal(ns[2].x, null, 'up nudge stays centered');

      // 6. Muted tiltClick on tilted flipper presses (panned by side, never flip)
      api.tilt(N); N.cues.length = 0;
      flipper(N, 'L', true); flipper(N, 'R', true);
      const tc = sounds(N, 'tiltClick');
      t.equal(tc.length, 2, 'tilted L/R flipper presses emit tiltClick');
      t.equal(sounds(N, 'flip').length, 0, 'tilted flipper presses never emit flip');
      t.expect(panOf(tc[0].x) < -0.4 && panOf(tc[1].x) > 0.4, 'tiltClick pans by flipper side');

      // 7. Ball search emits ballSearch solenoid ticks panned to ball x
      const BS = fresh(19);
      BS.ball.inLane = false; BS.ball.searchAt = 0;
      BS.w.balls[0].x = 120; BS.w.balls[0].y = 500; BS.w.balls[0].vx = 0; BS.w.balls[0].vy = 0; BS.w.balls[0].still = 5.1;
      BS.cues.length = 0;
      tick(BS);
      const bss = sounds(BS, 'ballSearch');
      t.expect(bss.length === 1 && panOf(bss[0].x) < -0.3, 'ballSearch emits panned solenoid cue at ball x');

      // 8. Match win emits EM cabinet knocker; Match loss does not
      const SEED = 4242;
      const M = createGame(T, { seed: SEED }).rng.int(10) * 10;
      const runOver = (score) => {
        const R = fresh(20);
        R.player.ball = R.player.ballsPerGame;
        R.ball.inLane = false; R.ball.saveUntil = 0;
        R.w.events.push({ t: 'drain', ball: R.w.balls[0].id, x: 240 });
        tick(R);
        R.player.score = score;
        R.rng = createGame(T, { seed: SEED }).rng;
        R.cues.length = 0;
        run(R, 3.0);
        return R;
      };
      const winGame = runOver(150000 + M);
      t.equal(winGame.scene, 'over', 'match-win game reached over');
      t.equal(sounds(winGame, 'knocker').length, 1, 'Match win emits EM cabinet knocker');
      const loseGame = runOver(150000 + ((M + 10) % 100));
      t.equal(loseGame.scene, 'over', 'match-loss game reached over');
      t.equal(sounds(loseGame, 'knocker').length, 0, 'Match loss emits zero knocker');

      // Verify wrongSide descends in WebAudio and ballSearch schedules 3 staggered ticks
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const w0 = nodes.length;
        sfx('wrongSide');
        const wsOscs = nodes.slice(w0).filter((n) => n.kind === 'osc');
        t.expect(wsOscs.length >= 2 && wsOscs.every((o) => o.fCalls[1][1] < o.fCalls[0][1]), 'wrongSide oscillators descend in pitch');

        const s0 = nodes.length;
        sfx('ballSearch');
        const bsOscs = nodes.slice(s0).filter((n) => n.kind === 'osc');
        t.equal(bsOscs.length, 3, 'ballSearch fires 3 staggered solenoid ticks');
      } finally {
        stopMusic(); audio.ctx = null; audio.hold = false; delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- (4) Per-second saveEnd cancels on drain/save
  {
    name: 'W4-S4-03 saveEnd ticks per second from perTick(), cancels immediately on ball save or drain, and synthesizes one pip per cue',
    node: true,
    async run(t) {
      // Full countdown without drain: 3, 2, 1
      const G = fresh(21);
      hit(G, 'shooterLane', 498);
      run(G, 10.5);
      t.equal(sounds(G, 'saveEnd').map((c) => c.n), [3, 2, 1], 'full 10 s ball save ticks saveEnd 3, 2, 1');

      // Ball saved at 7.4 s (after pip 3): cancels pips 2 and 1 immediately
      const S = fresh(22);
      hit(S, 'shooterLane', 498);
      run(S, 7.4);
      t.equal(sounds(S, 'saveEnd').map((c) => c.n), [3], 'pip 3 fired before save');
      S.cues.length = 0;
      S.w.events.push({ t: 'drain', ball: S.w.balls[0].id, x: 240 });
      tick(S);
      t.equal(sounds(S, 'save').length, 1, 'ball save triggered');
      run(S, 3.0);
      t.equal(sounds(S, 'saveEnd').length, 0, 'remaining saveEnd pips cancelled after ball save');

      // Unsaved drain (tilted at 7.4 s): cancels pips 2 and 1 immediately
      const D = fresh(23);
      hit(D, 'shooterLane', 498);
      run(D, 7.4);
      t.equal(sounds(D, 'saveEnd').map((c) => c.n), [3], 'pip 3 fired before tilted drain');
      api.tilt(D);
      D.cues.length = 0;
      D.w.events.push({ t: 'drain', ball: D.w.balls[0].id, x: 240 });
      tick(D);
      run(D, 3.0);
      t.equal(sounds(D, 'saveEnd').length, 0, 'remaining saveEnd pips cancelled after drain/tilt');

      // WebAudio check: single saveEnd call creates exactly 1 oscillator (not 3 pre-scheduled uncancelled beeps)
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const b0 = nodes.length;
        sfx('saveEnd', 1, 0, { n: 2 });
        const oscs = nodes.slice(b0).filter((n) => n.kind === 'osc');
        t.equal(oscs.length, 1, 'each saveEnd cue synthesizes a single pip (zero pre-scheduled uncancelled future beeps)');
      } finally {
        stopMusic(); audio.ctx = null; audio.hold = false; delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- (3+5) setCharge bandTick & scaled ducking
  {
    name: 'W4-S4-03 setCharge emits subtle brass bandTick entering SKILL_LANES[skillLane] and BIG cues scale duck(db, ms) 400-1600 ms incl. tilt/modeStart/hurry',
    node: true,
    async run(t) {
      const { Ctx } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        // 1. Plunger band detent tick on entering SKILL_LANES[1] (the P mark; W6-S3-06 narrowed it from [0.30, 0.43] to its stable core, so the
        //    pulls inside it are taken from the mark, not written as 0.35 and 0.40)
        audio.played.length = 0;
        const bandP = SKILL_LANES[1], inP = bandP[0] + (bandP[1] - bandP[0]) * 0.4, inP2 = bandP[0] + (bandP[1] - bandP[0]) * 0.8;
        setCharge(0.10, true, bandP);
        setCharge(0.25, true, bandP);
        t.equal(audio.played.filter((n) => n === 'bandTick').length, 0, 'below skill band emits no bandTick');
        setCharge(inP, true, bandP);
        t.equal(audio.played.filter((n) => n === 'bandTick').length, 1, 'entering skill band emits bandTick once');
        t.equal(audio.charge.inBand, true, 'audio.charge.inBand reflects inside band');
        t.equal(audio.pans.bandTick, 0.7, 'bandTick pans to shooter lane (0.7)');
        Ctx.last.currentTime += 0.2;
        setCharge(inP2, true, bandP);
        t.equal(audio.played.filter((n) => n === 'bandTick').length, 1, 'staying inside band does not re-trigger');
        setCharge(0.55, true, bandP);
        t.equal(audio.charge.inBand, false, 'leaving band clears inBand');
        Ctx.last.currentTime += 0.2;
        setCharge(inP, true, bandP);
        t.equal(audio.played.filter((n) => n === 'bandTick').length, 2, 're-entering band triggers again');
        setCharge(inP, false, bandP);
        t.equal(audio.charge.inBand, false, 'releasing plunger clears inBand without extra tick');

        // 2. Dynamic duck(db, ms) scaling per BIG cue (400-1600 ms) including tilt, modeStart, hurry
        const ducks = [];
        const origDuck = audio.kit.music.duck;
        audio.kit.music.duck = (db, ms) => { ducks.push({ db, ms }); origDuck(db, ms); };
        const cues = ['jpLit', 'knocker', 'valleyReady', 'hurry', 'modeStart', 'jackpot', 'multiball', 'tilt', 'complete', 'superJackpot', 'wizard'];
        for (const name of cues) {
          Ctx.last.currentTime += 1;
          sfx(name);
        }
        t.equal(ducks.length, cues.length, 'every listed BIG/warning cue ducks music');
        const byName = Object.fromEntries(cues.map((n, i) => [n, ducks[i]]));
        t.expect(ducks.every((d) => d.ms >= 400 && d.ms <= 1600 && d.db >= 5 && d.db <= 8), 'all duck durations in 400-1600 ms: ' + JSON.stringify(byName));
        t.expect(byName.wizard.ms >= 1400 && byName.superJackpot.ms >= 1200 && byName.complete.ms >= 1100, 'long fanfares hold longer ducks');
        t.expect(byName.wizard.ms > byName.jackpot.ms && byName.jackpot.ms > byName.jpLit.ms, 'duck duration scales with fanfare length');
        t.expect(byName.tilt.ms >= 1000 && byName.modeStart.ms >= 650 && byName.hurry.ms >= 600, 'tilt, modeStart, and hurry all duck appropriately');
        t.equal(audio.lastDuck.name, 'wizard', 'audio.lastDuck records latest duck');
      } finally {
        stopMusic(); audio.ctx = null; audio.hold = false; delete globalThis.window;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- (6) Live browser cueRender & integration
  {
    name: 'W4-S4-03 live browser: new cues sit cleanly in 4-tier hierarchy (vol 0.8), 0 clips at vol 1.0, kickback differs from save, and live plunger bandTick/nudge pan/ducking fire',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      const med = async (name, opts = {}, reps = 5) => {
        const ps = [];
        for (let i = 0; i < reps; i++) ps.push((await t.page.evaluate(([n, o]) => window.__game.cueRender(n, o), [name, { seconds: 2.5, ...opts }])).peak);
        ps.sort((a, b) => a - b);
        return ps[Math.floor(ps.length / 2)];
      };

      const cues = ['valleyHit', 'valleyReady', 'jpLit', 'wrongSide', 'tiltClick', 'ballSearch', 'boilCool', 'kickback', 'soakStep', 'bandTick', 'knocker', 'saveEnd'];
      const peaks = {};
      for (const n of cues) peaks[n] = await med(n, n === 'valleyHit' ? { n: 3 } : n === 'jpLit' ? { n: 1 } : {});
      t.log('W4-S4-03 median peaks (vol 0.8): ' + JSON.stringify(peaks));

      t.expect(peaks.kickback >= 0.26 && peaks.kickback <= 0.36, `Tier-2 kickback in [0.26, 0.36]: ${peaks.kickback}`);
      t.expect(peaks.knocker >= 0.28 && peaks.knocker <= 0.44, `Match knocker punchy in [0.28, 0.44]: ${peaks.knocker}`);
      t.expect(peaks.valleyReady >= 0.24 && peaks.valleyReady <= 0.38, `valleyReady chime in [0.24, 0.38]: ${peaks.valleyReady}`);
      t.expect(peaks.valleyHit >= 0.18 && peaks.valleyHit <= 0.30, `valleyHit in [0.18, 0.30]: ${peaks.valleyHit}`);
      t.expect(peaks.jpLit >= 0.18 && peaks.jpLit <= 0.32, `jpLit in [0.18, 0.32]: ${peaks.jpLit}`);
      t.expect(peaks.ballSearch >= 0.16 && peaks.ballSearch <= 0.30, `ballSearch in [0.16, 0.30]: ${peaks.ballSearch}`);
      t.expect(peaks.wrongSide >= 0.16 && peaks.wrongSide <= 0.28, `wrongSide in [0.16, 0.28]: ${peaks.wrongSide}`);
      t.expect(peaks.boilCool >= 0.10 && peaks.boilCool <= 0.26, `boilCool sigh in [0.10, 0.26]: ${peaks.boilCool}`);
      t.expect(peaks.soakStep >= 0.06 && peaks.soakStep <= 0.20, `soakStep subtle in [0.06, 0.20]: ${peaks.soakStep}`);
      t.expect(peaks.bandTick >= 0.06 && peaks.bandTick <= 0.20, `bandTick subtle in [0.06, 0.20]: ${peaks.bandTick}`);
      t.expect(peaks.tiltClick >= 0.06 && peaks.tiltClick <= 0.20, `tiltClick muted in [0.06, 0.20]: ${peaks.tiltClick}`);
      t.expect(peaks.saveEnd >= 0.20 && peaks.saveEnd <= 0.26, `single-pip saveEnd preserved near 0.24: ${peaks.saveEnd}`);

      // Full-volume (vol 1.0) single cues and heavy pile-ups stay <= 0.851 with 0 clips
      let worstSingle = 0;
      for (const n of cues) {
        const r = await t.page.evaluate((name) => window.__game.cueRender(name, { seconds: 2.5, vol: 1 }), n);
        if (r.peak > worstSingle) worstSingle = r.peak;
      }
      const heavyWiz = await t.page.evaluate(() => window.__game.cueRender('wizard', { seconds: 4.5, vol: 1, under: 'wizard', with: ['valleyHit', 'valleyReady', 'kickback', 'jpLit'] }));
      const matchOver = await t.page.evaluate(() => window.__game.cueRender('knocker', { seconds: 3.5, vol: 1, under: 'results', with: ['gameOver'] }));
      t.log(`W4-S4-03 vol=1.0 peaks: worstSingle=${worstSingle}, heavyWiz=${heavyWiz.peak}, matchOver=${matchOver.peak}`);
      t.expect(worstSingle < 0.70, `every new cue alone at vol=1.0 stays < 0.70: ${worstSingle}`);
      t.expect(heavyWiz.peak <= 0.851, `heavy wizard + new cues pile-up at vol=1.0 stays <= 0.851: ${heavyWiz.peak}`);
      t.expect(matchOver.peak <= 0.851, `gameOver + knocker at vol=1.0 stays <= 0.851: ${matchOver.peak}`);

      // Live browser wiring: unlock audio, hold plunger through SKILL_LANES[skillLane] -> bandTick fires, nudge pans L/R, modeStart/tilt duck
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.waitFrames(3);
      await t.page.keyboard.down('Space');
      await t.page.waitForFunction(() => window.__game.getState().audio.played.includes('bandTick'), null, { timeout: 8000 });
      const afterPull = (await t.state()).audio;
      t.equal(afterPull.pans.bandTick, 0.7, 'live plunger pull fired bandTick panned at shooter lane (0.7)');
      await t.page.keyboard.up('Space');
      await t.waitFrames(3);

      // Live L/R/U nudge panning + modeStart ducking
      await t.game('pause');
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 }, player: { bob: 0, warnings: 0, tilted: false } });
      await t.game('act', 'nudge', 'left'); await t.game('step', 1);
      t.expect((await t.state()).audio.pans.nudge <= -0.5, 'live left nudge pans left: ' + (await t.state()).audio.pans.nudge);
      await t.game('setState', { player: { bob: 0, warnings: 0 } });
      await t.game('act', 'nudge', 'right'); await t.game('step', 1);
      t.expect((await t.state()).audio.pans.nudge >= 0.5, 'live right nudge pans right: ' + (await t.state()).audio.pans.nudge);
      await t.game('setState', { player: { bob: 0, warnings: 0 } });
      await t.game('act', 'nudge', 'up'); await t.game('step', 1);
      t.equal((await t.state()).audio.pans.nudge, 0, 'live up nudge stays centered');

      await t.game('act', 'mode', 0); await t.game('step', 1);
      const dk = (await t.state()).audio.lastDuck;
      t.expect(dk && dk.name === 'modeStart' && dk.ms >= 650, 'live modeStart ducks music with scaled ms: ' + JSON.stringify(dk));
    },
  },
];
