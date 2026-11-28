// Pipeline wave 4, batch W4-B14: sonic world & music polish (W4-S4-09, W4-S5-01, W4-S5-04, W4-S5-03).
import { SCENES } from '../src/js/ui/music.js';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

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
      gain: param(gCalls, 1), frequency: param(fCalls, 0), Q: param([], 0), pan: param([], 0),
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
  // ---------------------------------------------------------------------------------------------- W4-S4-09
  {
    name: 'W4-S4-09 Derby ambience removes random 16-30 s bugle spot, and audio.js synthesizes derbyBugle & celebrateTag with brass/bell layers',
    node: true,
    async run(t) {
      const randBugle = SCENES.derby.spots.find((s) => typeof s.make === 'function' && s.make.name === 'bugle');
      t.equal(!!randBugle, false, 'SCENES.derby no longer fires random 16-30 s bugle ambient spot');
      t.expect(SCENES.derby.spots.length >= 2, 'SCENES.derby keeps drips and swell spots');

      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const b0 = nodes.length;
        sfx('derbyBugle');
        const bNodes = nodes.slice(b0);
        const bSaws = bNodes.filter((n) => n.kind === 'osc' && n.type === 'sawtooth');
        t.expect(bSaws.length >= 8, 'derbyBugle synthesizes multi-note brass post-call (' + bSaws.length + ' saw voices)');

        const c0 = nodes.length;
        sfx('celebrateTag');
        const cNodes = nodes.slice(c0);
        const cSaws = cNodes.filter((n) => n.kind === 'osc' && n.type === 'sawtooth');
        const cSines = cNodes.filter((n) => n.kind === 'osc' && n.type === 'sine');
        t.expect(cSaws.length >= 6 && cSines.length >= 4, `celebrateTag layers brass (${cSaws.length}) and bell partials (${cSines.length})`);
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S4-09 live browser: Derby crowd tracks lead horse +0.2 rival surge boost, Derby start fires one derbyBugle, and Match/New-Best fires celebrateTag while ordinary Game Over does not',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });

      // 1. Offline loudness & headroom for derbyBugle and celebrateTag
      const med = async (name, opts = {}, reps = 5) => {
        const ps = [];
        for (let i = 0; i < reps; i++) ps.push((await t.page.evaluate(([n, o]) => window.__game.cueRender(n, o), [name, { seconds: 2.5, ...opts }])).peak);
        ps.sort((a, b) => a - b);
        return ps[Math.floor(ps.length / 2)];
      };
      const buglePk = await med('derbyBugle');
      const celebPk = await med('celebrateTag');
      const buglePile = (await t.page.evaluate(() => window.__game.cueRender('derbyBugle', { seconds: 4, vol: 1, under: 'mode:derby', with: ['modeStart', 'bumper'] }))).peak;
      const celebPile = (await t.page.evaluate(() => window.__game.cueRender('celebrateTag', { seconds: 4, vol: 1, under: 'results', with: ['gameOver', 'knocker'] }))).peak;
      t.log(`W4-S4-09 peaks (vol 0.8): derbyBugle=${buglePk}, celebrateTag=${celebPk}; vol=1.0 piles: derby=${buglePile}, results=${celebPile}`);
      t.expect(buglePk >= 0.18 && buglePk <= 0.36, `derbyBugle peak in [0.18, 0.36]: ${buglePk}`);
      t.expect(celebPk >= 0.20 && celebPk <= 0.40, `celebrateTag peak in [0.20, 0.40]: ${celebPk}`);
      t.expect(buglePile <= 0.851 && celebPile <= 0.851, `vol=1.0 pile-ups stay <= 0.851: ${buglePile}, ${celebPile}`);

      // 2. Live Derby Day start: single derbyBugle fires, crowd follows lead rival + +0.2 surge boost
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      const beforeBugles = (await t.state()).audio.played.filter((x) => x === 'derbyBugle').length;
      await t.game('act', 'mode', 1);
      await t.game('step', 4);
      let s = await t.state();
      t.equal(s.audio.played.filter((x) => x === 'derbyBugle').length, beforeBugles + 1, 'Derby Day start fires exactly one Oaklawn post-call bugle');
      t.equal(s.audio.ambienceParams.crowd, 0, 'crowd starts at 0 before race moves');

      // Let Derby run with zero player shots so rivals pull ahead while player progress stays 0
      const minSurge = Math.min(...s.mode.data.surge);
      // Step to ~4 s after race start (well before earliest rival surge)
      const preTarget = Math.min(minSurge - 0.5, s.t + 6.5);
      while ((await t.state()).t < preTarget) await t.game('step', 30);
      s = await t.state();
      const leadPre = Math.max(...s.mode.data.horses) / 100;
      t.equal(s.mode.progress, 0, 'player progress is still 0%');
      t.expect(leadPre > 0.08, `rival horse has pulled ahead of player: lead=${leadPre.toFixed(3)}`);
      t.expect(Math.abs(s.audio.ambienceParams.crowd - leadPre) < 0.025, `crowd tracks leading rival (${leadPre.toFixed(3)}) with player at 0%: got ${s.audio.ambienceParams.crowd}`);

      // Step into earliest rival surge window -> crowd jumps by +0.2 surge boost above lead horse
      while ((await t.state()).t < minSurge + 0.5) await t.game('step', 20);
      s = await t.state();
      const leadSurge = Math.max(...s.mode.data.horses) / 100;
      const wantSurge = Math.min(1, leadSurge + 0.2);
      t.expect(Math.abs(s.audio.ambienceParams.crowd - wantSurge) < 0.025, `rival surge adds +0.2 boost (${leadSurge.toFixed(3)} + 0.2 -> ${wantSurge.toFixed(3)}): got ${s.audio.ambienceParams.crowd}`);

      // 3. Game Over celebratory tag: Match win fires celebrateTag; New Best fires celebrateTag; ordinary loss does not
      const { createGame } = await import('../src/js/sim/rules.js');
      const { compileTable } = await import('../src/js/sim/table.js');
      const { spec } = await import('../src/js/sim/table-spa-city.js');
      const SEED = 4242, M = createGame(compileTable(spec), { seed: SEED }).rng.int(10) * 10;
      const runToOver = async (score, seedBest = 0) => {
        await t.page.evaluate((best) => {
          localStorage.clear();
          if (best > 0) localStorage.setItem('hsg-pinball:stats', JSON.stringify({ v: 1, seed: 2, games: 1, best: { standard: best } }));
        }, seedBest);
        await t.reload();
        await t.waitIdle(30000);
        await t.page.mouse.click(20, 400);
        await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
        await t.game('newGame', { balls: 3, seed: 7 });
        await t.game('pause');
        await t.game('step', 20);
        await t.game('setState', { player: { ball: 3, tilted: true }, ball: { saveUntil: 0, inLane: false, launched: true } });
        await t.game('act', 'placeBall', 242, 60, 0, -1500);
        for (let i = 0; i < 40 && (await t.state()).scene !== 'bonus'; i++) await t.game('step', 20);
        await t.game('setState', { player: { score } });
        await t.game('seed', SEED);
        for (let i = 0; i < 80 && (await t.state()).scene !== 'over'; i++) await t.game('step', 20);
        return (await t.state()).audio.played;
      };

      const playedPlain = await runToOver(150000 + ((M + 10) % 100), 500000);
      t.equal(playedPlain.includes('celebrateTag'), false, 'ordinary Game Over (no Match, no New Best) omits celebrateTag');

      const playedMatch = await runToOver(150000 + M, 500000);
      t.equal(playedMatch.includes('celebrateTag'), true, 'Match-win Game Over fires celebrateTag');

      const playedNewBest = await runToOver(600000 + ((M + 10) % 100), 500000);
      t.equal(playedNewBest.includes('celebrateTag'), true, 'New-Best Game Over fires celebrateTag');
    },
  },
];
