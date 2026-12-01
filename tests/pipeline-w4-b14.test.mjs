// Pipeline wave 4, batch W4-B14: sonic world & music polish (W4-S4-09, W4-S5-01, W4-S5-04, W4-S5-03).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCORES, MODE_SCORES, SCENES } from '../src/js/ui/music.js';
import { makeAudioKit } from '../src/js/ui/audiokit.js';
import { audio, unlock, sfx, startMusic, stopMusic, setVolumes, duckMusic, unduckMusic } from '../src/js/ui/audio.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

  // ---------------------------------------------------------------------------------------------- W4-S5-01
  {
    name: 'W4-S5-01 Bathhouse Brass-Detent & Glass-Chime UI family (ui, uiBack, uiStep, uiFocus, uiWarn) routes through room reverb with J(15) variation, and music.js fixes stale bonus comment',
    node: true,
    async run(t) {
      const msrc = fs.readFileSync(path.join(GAME, 'src', 'js', 'ui', 'music.js'), 'utf8');
      t.equal(/Game over and the bonus/.test(msrc), false, 'music.js no longer carries stale "Game over and the bonus" comment (CD-WF4-08)');

      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        const verbHp = nodes.find((n) => n.kind === 'biquad' && n.type === 'highpass' && n.frequency.value === 180);
        t.expect(!!verbHp, 'reverb HPF present');
        for (const name of ['ui', 'uiBack', 'uiStep', 'uiFocus', 'uiWarn']) {
          const freqs = new Set();
          let sawVerb = false, sawNoise = false, oscCount = 0;
          for (let i = 0; i < 6; i++) {
            Ctx.last.currentTime += 0.2;
            const b0 = nodes.length;
            sfx(name);
            const made = nodes.slice(b0);
            const oscs = made.filter((n) => n.kind === 'osc');
            oscCount = oscs.length;
            if (made.some((n) => n.kind === 'bufsrc')) sawNoise = true;
            if (made.some((n) => n.kind === 'gain' && n.outs.includes(verbHp))) sawVerb = true;
            if (oscs[0] && oscs[0].fCalls[0]) freqs.add(oscs[0].fCalls[0][1].toFixed(3));
          }
          t.expect(sawNoise, `${name} layers a brass detent noise transient`);
          t.expect(sawVerb, `${name} sends subtle room reverb`);
          t.expect(oscCount >= (name === 'uiFocus' ? 1 : 2), `${name} synthesizes chime/detent layers (${oscCount} oscs)`);
          t.expect(freqs.size >= 4, `${name} applies J(15) pitch jitter across repeats (${freqs.size}/6 distinct)`);
        }

        // duckMusic / unduckMusic softly duck without changing score
        const ducks = [];
        const origDuck = audio.kit.music.duck;
        audio.kit.music.duck = (db, ms) => { ducks.push({ db, ms }); origDuck(db, ms); };
        duckMusic(6, 2600, 'bonus');
        t.equal(ducks[0], { db: 6, ms: 2600 }, 'duckMusic ducks music bus for bonus duration');
        t.equal(audio.lastDuck.name, 'bonus', 'audio.lastDuck tracks bonus duck');
        unduckMusic('bonus');
        t.equal(ducks[1], { db: 0, ms: 50 }, 'unduckMusic releases bonus duck smoothly');
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S5-01 live browser: UI family levels & variation, uiStep on Settings select/slider & Initials, uiFocus on gamepad nav, uiWarn on confirm arm, and bonus softly ducks main without swapping to results',
    viewports: ['desktop'],
    initScript: () => {
      window.__pad = { id: 'test pad', connected: true, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] };
      navigator.getGamepads = () => [window.__pad];
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });

      // 1. Offline UI family levels, whisper-quiet uiFocus, repeat variation, and vol=1.0 headroom
      const peaks = {};
      for (const name of ['ui', 'uiBack', 'uiStep', 'uiFocus', 'uiWarn']) {
        const ps = [];
        for (let i = 0; i < 6; i++) ps.push((await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 0.6 }), name)).peak);
        const sorted = [...ps].sort((a, b) => a - b);
        peaks[name] = sorted[Math.floor(sorted.length / 2)];
        t.expect(new Set(ps).size >= 3, `${name} varies across repeats (${new Set(ps).size}/6 distinct: ${ps.join(', ')})`);
        const full = (await t.page.evaluate((n) => window.__game.cueRender(n, { seconds: 0.6, vol: 1 }), name)).peak;
        t.expect(full < 0.5, `${name} at vol=1.0 stays well below 0.5: ${full}`);
      }
      t.log('W4-S5-01 UI family peaks (vol 0.8): ' + JSON.stringify(peaks));
      t.expect(peaks.uiFocus > 0.01 && peaks.uiFocus < peaks.ui * 0.75, `uiFocus (${peaks.uiFocus}) is audible yet whisper-quiet vs ui (${peaks.ui})`);
      t.expect(peaks.ui >= 0.04 && peaks.ui <= 0.22 && peaks.uiBack >= 0.04 && peaks.uiBack <= 0.22, `ui (${peaks.ui}) & uiBack (${peaks.uiBack}) sit in tasteful UI band`);
      t.expect(peaks.uiStep >= 0.03 && peaks.uiStep <= 0.18 && peaks.uiWarn >= 0.06 && peaks.uiWarn <= 0.26, `uiStep (${peaks.uiStep}) & uiWarn (${peaks.uiWarn}) sit in expected bands`);

      // 2. Gamepad menu nav plays uiFocus
      await t.game('scene', 'title');
      const padPress = async (i) => {
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = true; }, i);
        await t.waitFrames(3);
        await t.page.evaluate((k) => { window.__pad.buttons[k].pressed = false; }, i);
        await t.waitFrames(3);
      };
      const focusBefore = (await t.state()).audio.played.filter((x) => x === 'uiFocus').length;
      await padPress(13);   // D-pad Down
      t.expect((await t.state()).audio.played.filter((x) => x === 'uiFocus').length > focusBefore, 'gamepad menu navigation plays uiFocus');

      // 3. Settings <select> & range slider play uiStep
      await t.game('scene', 'settings');
      await t.page.waitForSelector('#s-balls');
      await t.page.selectOption('#s-balls', '5');
      let lastCue = (await t.state()).audio.played.slice(-1)[0];
      t.equal(lastCue, 'uiStep', 'Settings <select> change fires uiStep');
      await t.page.selectOption('#s-balls', '3');
      await t.page.waitForTimeout(220);
      await t.page.evaluate(() => { const inp = document.getElementById('s-sfxvol'); inp.value = '0.7'; inp.dispatchEvent(new Event('input', { bubbles: true })); });
      lastCue = (await t.state()).audio.played.slice(-1)[0];
      t.equal(lastCue, 'uiStep', 'Settings range slider drag fires uiStep');
      await t.game('applySettings', { sfxVol: 1 });

      // 4. Pause destructive confirm arm fires uiWarn (confirm tap fires uiBack)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.page.evaluate(() => document.querySelector('#b-menu').click());
      await t.page.waitForSelector('#b-quit');
      await t.page.click('#b-quit');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiWarn', 'first tap on destructive Quit fires uiWarn');
      await t.page.click('#b-quit');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiBack', 'confirming Quit fires uiBack');

      // 5. Initials entry typing, arrow cycling, and slot move play uiStep (Backspace plays uiBack)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', { player: { ball: 3, score: 9999990, tilted: true }, ball: { saveUntil: 0, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 80 && (await t.state()).screen !== 'entry'; i++) await t.game('step', 20);
      await t.page.waitForSelector('#b-ok');
      await t.page.keyboard.press('KeyH');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiStep', 'Initials typing fires uiStep');
      await t.page.keyboard.press('ArrowUp');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiStep', 'Initials ArrowUp cycling fires uiStep');
      await t.page.keyboard.press('ArrowRight');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiStep', 'Initials slot move fires uiStep');
      await t.page.keyboard.press('Backspace');
      t.equal((await t.state()).audio.played.slice(-1)[0], 'uiBack', 'Initials Backspace fires uiBack');
      await t.page.click('#b-ok');

      // 6. End-of-ball bonus softly ducks SCORES.main without swapping to SCORES.results (CD-WF4-08)
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', { player: { ball: 1, bonusX: 2 }, ball: { saveUntil: 0, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 40 && (await t.state()).scene !== 'bonus'; i++) await t.game('step', 20);
      const sBonus = await t.state();
      t.equal(sBonus.scene, 'bonus', 'entered bonus scene');
      t.equal(sBonus.audio.music, 'main', 'CD-WF4-08: bonus keeps SCORES.main (never swaps to results)');
      t.expect(sBonus.audio.lastDuck && sBonus.audio.lastDuck.name === 'bonus' && sBonus.audio.lastDuck.db >= 4 && sBonus.audio.lastDuck.ms >= 1500, 'bonus softly ducks main music: ' + JSON.stringify(sBonus.audio.lastDuck));
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S5-04
  {
    name: 'W4-S5-04 WATER[2] bed LFO never phase-inverts at 100 F, SCENES.valley wires param:steam, SCORES.mode adds comp/perc stereo panning, SCORES.wizard stays protected (CD-WF4-05), and audiokit clears/refreshes motifs',
    node: true,
    async run(t) {
      // 1. SCORES.mode comp/perc panning & protected SCORES.wizard (CD-WF4-05)
      t.equal(SCORES.mode.comp.pan, -0.25, 'SCORES.mode pans comp piano to -0.25');
      t.expect(SCORES.mode.perc.pan && Math.abs(SCORES.mode.perc.pan.h) >= 0.2, 'SCORES.mode pans hi-hat off center');
      t.equal(SCORES.wizard.bpm, 132, 'CD-WF4-05: SCORES.wizard remains at heavy 132 BPM');
      t.equal(SCORES.wizard.bass.inst, 'tuba', 'CD-WF4-05: SCORES.wizard retains tuba bass');
      t.equal(SCORES.wizard.perc.k, [0, 1, 2, 3], 'CD-WF4-05: SCORES.wizard retains four-on-the-floor kick');

      // 2. SCENES.valley high-band steam bed carries param:'steam'
      const valleySteam = SCENES.valley.beds.find((b) => b.freq === 3000 && b.param === 'steam');
      t.expect(!!valleySteam, 'SCENES.valley 3000 Hz steam bed carries param:"steam"');

      // 3. WATER[2] bed LFO amplitude scales with parameterized gain (never crosses 0 at steam=0 / 100 F)
      const { Ctx, nodes } = makeAudioSpy();
      const ctx = new Ctx();
      const kit = makeAudioKit(ctx, ctx.destination, { seed: 7, music: 0.4, ambience: 1 });
      kit.amb.set('steam', 0);   // 100 F -> WATER[2] range[0]=0.2 -> base gain 0.0015
      const b0 = nodes.length;
      kit.amb.play(SCENES.springs, { at: 10, fade: 0.02 });
      const created = nodes.slice(b0);
      // Find WATER[2] highpass 3600 Hz filter -> its output gain g -> LFO gain connected to g.gain
      const hp = created.find((n) => n.kind === 'biquad' && n.type === 'highpass' && n.frequency.value === 3600);
      t.expect(!!hp, 'WATER[2] highpass 3600 Hz bed constructed');
      const bedG = hp.outs[0];
      const baseAt100 = 0.0075 * 0.2;
      t.expect(Math.abs(bedG.gain.value - baseAt100) < 1e-6, `WATER[2] initial gain at 100 F is ${baseAt100} (got ${bedG.gain.value})`);
      const lfoG = created.find((n) => n.kind === 'gain' && n.outs.includes(bedG.gain));
      t.expect(!!lfoG, 'WATER[2] LFO gain node feeds bedG.gain');
      t.expect(lfoG.gain.value > 0 && lfoG.gain.value < baseAt100, `WATER[2] LFO amplitude at 100 F (${lfoG.gain.value}) is strictly < base (${baseAt100}) so gain never crosses 0`);

      // Raising steam to 1.0 (143 F Boil) scales both base and LFO upward; lowering back to 0 scales LFO back under base
      kit.amb.set('steam', 1, 0.05);
      const hiTarget = lfoG.gCalls.slice(-1)[0];
      const baseAt143 = 0.0075 * 2;
      t.expect(hiTarget && hiTarget[0] === 'target' && hiTarget[1] > lfoG.gain.value && hiTarget[1] < baseAt143, `at 143 F LFO scales cleanly under ${baseAt143}: ${JSON.stringify(hiTarget)}`);
      kit.amb.set('steam', 0, 0.05);
      const loTarget = lfoG.gCalls.slice(-1)[0];
      t.expect(loTarget && loTarget[0] === 'target' && loTarget[1] < baseAt100 && loTarget[1] > 0, `returning to 100 F clamps LFO below ${baseAt100}: ${JSON.stringify(loTarget)}`);

      // 4. clearMem() clears cached motifs & B-section refreshes every 2 AABA choruses
      kit.music.play(SCORES.main, { at: 10, fade: 0.02 });
      kit.scheduleUntil(45);
      t.expect(kit.music.info().memKeys >= 8, 'playing bars populates lead motif cache: ' + kit.music.info().memKeys);
      const resetsBefore = kit.music.info().memResets;
      kit.music.clearMem();
      t.equal(kit.music.info().memKeys, 0, 'clearMem() empties cached motifs');
      t.equal(kit.music.info().memResets, resetsBefore + 1, 'clearMem() increments memResets');

      // Run past 2 full AABA choruses (64 bars @ 120 BPM = 128 s -> 190 s hits chorus 2 B-section) -> more distinct bars than 1 chorus
      const kit2 = makeAudioKit(new Ctx(), ctx.destination, { seed: 9, music: 0.4, ambience: 1 });
      kit2.music.play(SCORES.main, { at: 0, fade: 0.02 });
      kit2.scheduleUntil(128);
      const distinct1 = kit2.music.info().distinctBars;
      kit2.scheduleUntil(196);
      const distinct2 = kit2.music.info().distinctBars;
      t.expect(distinct2 > distinct1, `B-section refresh on chorus 2 grows distinct lead bars (${distinct1} -> ${distinct2})`);
    },
  },
  {
    name: 'W4-S5-04 live browser: SCORES.mode stereo >= 0.13 inside mix limits, SCENES.valley responds to steam param, SCORES.wizard protected (CD-WF4-05), and newGame clears motif cache',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.mouse.click(20, 400);
      await t.page.waitForFunction(() => window.__game.getState().audio.ctx, null, { timeout: 10000 });
      const render = (name, secs, inten = 0) => t.page.evaluate(([n, s, i]) => window.__game.audioRender(n, s, false, i), [name, secs, inten]);

      // 1. SCORES.mode stereo width restored to >= 0.13 (was 0.076) while staying within mix limits
      const modeR = await render('mode', 60, 0);
      t.log(`W4-S5-04 SCORES.mode: peak=${modeR.peak}, rms=${modeR.rmsDb} dB, stereo=${modeR.stereo}`);
      t.expect(modeR.stereo >= 0.13, `SCORES.mode stereo width >= 0.13 (was 0.076): got ${modeR.stereo}`);
      t.expect(modeR.peak >= 0.06 && modeR.peak <= 0.16 && modeR.rmsDb >= -40 && modeR.rmsDb <= -28, `SCORES.mode remains within mix limits`);

      // 2. CD-WF4-05: SCORES.wizard keeps heavier RMS than SCORES.multiball
      const wizR = await render('wizard', 60, 0);
      const mbR = await render('multiball', 60, 0);
      t.log(`CD-WF4-05 wizard rms=${wizR.rmsDb} dB vs multiball rms=${mbR.rmsDb} dB`);
      t.expect(wizR.rmsDb > mbR.rmsDb + 2.5, `CD-WF4-05: wizard (${wizR.rmsDb} dB) retains heavier climax over multiball (${mbR.rmsDb} dB)`);

      // 3. SCENES.valley responds to steam parameter (steam=1 louder than steam=0) and stays within mix limits at 0.6
      const valCold = await render('valley', 20, 0);
      const valHot = await render('valley', 20, 1);
      const valMid = await render('valley', 30, 0.6);
      t.log(`W4-S5-04 valley steam: cold=${valCold.rms} (${valCold.rmsDb} dB), mid=${valMid.rms} (${valMid.rmsDb} dB, peak ${valMid.peak}), hot=${valHot.rms} (${valHot.rmsDb} dB)`);
      t.expect(valHot.rms > valCold.rms * 1.05, `valley ambience rises with steam param (0 -> 1): ${valCold.rms} -> ${valHot.rms}`);
      t.expect(valMid.peak < 0.07 && valMid.rmsDb >= -52 && valMid.rmsDb <= -38, `valley ambience stays in mix limits`);

      // 4. Live newGame() clears audiokit motif cache between games in one tab
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.page.waitForFunction(() => window.__game.getState().audio.bars >= 1, null, { timeout: 10000 });
      const a1 = (await t.state()).audio;
      t.expect(a1.memResets >= 1, 'first fresh game called resetMusic(): ' + a1.memResets);
      await t.game('newGame', { balls: 3, seed: 6 });
      const a2 = (await t.state()).audio;
      t.expect(a2.memResets > a1.memResets, `second newGame() cleared motif cache (${a1.memResets} -> ${a2.memResets})`);
    },
  },

  // ---------------------------------------------------------------------------------------------- W4-S5-03
  {
    name: 'W4-S5-03 modeStart, modeHit, modeWon, multiball, jackpot, superJackpot, combo, target, and gameOver lock harmonically to the active piece key/scale (C major fallback when music is off) with no diminished-7th superJackpot steps',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      const freqToPc = (f) => ((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12;
      const scalePcs = (piece) => {
        const sc = piece.scale || [0, 2, 4, 5, 7, 9, 11];
        return new Set(sc.map((d) => (((piece.key + d) % 12) + 12) % 12));
      };
      const captureFreqs = (name, o = {}) => {
        Ctx.last.currentTime += 1;
        const b0 = nodes.length;
        sfx(name, 1, 0, o);
        // Melodic tones (180..2400 Hz: skips sub-bass/thunk transients and struck-bell 2.76x/5.4x inharmonic metal overtones)
        return nodes.slice(b0).filter((n) => n.kind === 'osc' && n.fCalls[0] && n.fCalls[0][1] > 180 && (name !== 'superJackpot' || n.type !== 'sine' || n.fCalls[0][1] < 2400)).map((n) => n.fCalls[0][1]);
      };
      try {
        unlock();
        // 1. E-minor multiball: multiball, jackpot, superJackpot, combo, target all lock 100% to E minor [E,F#,G,A,B,C,D] (zero Eb=3 / F#=6 diminished clash!)
        startMusic('multiball', null, true);
        const emPcs = scalePcs(SCORES.multiball);
        for (const [name, o] of [['multiball', {}], ['jackpot', {}], ['superJackpot', {}], ['combo', { n: 2 }], ['target', { n: 1 }]]) {
          const fs = captureFreqs(name, o);
          t.expect(fs.length >= 1, `${name} over E-minor emitted melodic oscillators (${fs.length})`);
          for (const f of fs) {
            const pc = freqToPc(f);
            t.expect(emPcs.has(pc), `${name} over E-minor pitch ${f.toFixed(1)} Hz (pc ${pc}) belongs to E minor ${JSON.stringify([...emPcs])}`);
          }
        }
        // Confirm superJackpot has zero diminished-7th Eb (pc 3) or F# (pc 6) in E minor pentatonic [4,7,9,11,2]
        const sjEm = captureFreqs('superJackpot');
        const sjEmPcs = new Set(sjEm.map(freqToPc));
        t.expect(!sjEmPcs.has(3) && !sjEmPcs.has(6), 'superJackpot over E-minor uses E-minor pentatonic (zero diminished Eb/F#): ' + JSON.stringify([...sjEmPcs]));

        // 2. D-minor wizard: superJackpot & jackpot lock to D minor [D,E,F,G,A,Bb,C] (zero C-diminished Eb/F#)
        startMusic('wizard', null, true);
        const dmPcs = scalePcs(SCORES.wizard);
        for (const name of ['superJackpot', 'jackpot', 'combo', 'target']) {
          const fs = captureFreqs(name, { n: 2 });
          for (const f of fs) t.expect(dmPcs.has(freqToPc(f)), `${name} over D-minor wizard (${f.toFixed(1)} Hz, pc ${freqToPc(f)}) belongs to D minor`);
        }

        // 3. Mode scores: Derby (D Mixolydian), Raid (D minor), Coaster (A Mixolydian) -> modeStart, modeHit, modeWon lock 100% to each mode's key/scale
        for (const [id, mIdx] of [['derby', 1], ['raid', 2], ['coaster', 5]]) {
          startMusic('mode', id, true);
          const pcs = scalePcs(MODE_SCORES[id]);
          for (const [name, o] of [['modeStart', {}], ['modeHit', { m: mIdx, n: 2 }], ['modeHit', { m: mIdx, n: 4 }], ['modeWon', {}]]) {
            const fs = captureFreqs(name, o);
            t.expect(fs.length >= 2, `${name} in ${id} emitted melodic voices`);
            for (const f of fs) t.expect(pcs.has(freqToPc(f)), `${name} in ${id} (${f.toFixed(1)} Hz, pc ${freqToPc(f)}) locks to ${id} scale ${JSON.stringify([...pcs])}`);
          }
        }

        // 4. F-major results: gameOver locks to F major [F,G,A,Bb,C,D,E]
        startMusic('results', null, true);
        const fmPcs = scalePcs(SCORES.results);
        for (const f of captureFreqs('gameOver')) {
          t.expect(fmPcs.has(freqToPc(f)), `gameOver over F-major results (${f.toFixed(1)} Hz, pc ${freqToPc(f)}) locks to F major`);
        }

        // 5. Music Off fallback -> C major [C,D,E,F,G,A,B] (and target step 0 sits on A5 ~ 880 Hz)
        setVolumes({ music: false });
        const cmPcs = scalePcs({ key: 60, scale: [0, 2, 4, 5, 7, 9, 11] });
        for (const [name, o] of [['modeStart', {}], ['modeHit', { m: 5, n: 1 }], ['modeWon', {}], ['multiball', {}], ['jackpot', {}], ['superJackpot', {}], ['combo', { n: 1 }], ['target', { n: 0 }]]) {
          const fs = captureFreqs(name, o);
          for (const f of fs) t.expect(cmPcs.has(freqToPc(f)), `${name} with Music Off (${f.toFixed(1)} Hz, pc ${freqToPc(f)}) falls back to C major`);
        }
        const t0 = captureFreqs('target', { n: 0 })[0];
        t.expect(t0 >= 880 * 0.97 && t0 <= 880 * 1.03, `target step 0 with Music Off stays within 3% of 880 Hz: ${t0.toFixed(1)}`);

        // 6. BIG cues scale music ducking duration to 800-1600 ms
        setVolumes({ music: true });
        startMusic('main', null, true);
        const ducks = {};
        const origDuck = audio.kit.music.duck;
        audio.kit.music.duck = (db, ms) => { ducks.last = { db, ms }; origDuck(db, ms); };
        for (const [name, lo, hi] of [['jackpot', 800, 1000], ['modeWon', 850, 1100], ['multiball', 950, 1300], ['complete', 1100, 1500], ['superJackpot', 1200, 1550], ['wizard', 1400, 1650]]) {
          ducks.last = null;
          Ctx.last.currentTime += 1;
          sfx(name);
          t.expect(ducks.last && ducks.last.ms >= lo && ducks.last.ms <= hi, `${name} duck duration in [${lo}, ${hi}] ms: ${JSON.stringify(ducks.last)}`);
        }
      } finally {
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false; audio.music = true;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W4-S5-03 live browser: harmonized fanfares & ladders keep Tier-1/3 loudness hierarchy (vol 0.8) and 0 clips at vol 1.0 under modulated pieces',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      const med = async (name, opts = {}, reps = 5) => {
        const ps = [];
        for (let i = 0; i < reps; i++) ps.push((await t.page.evaluate(([n, o]) => window.__game.cueRender(n, o), [name, { seconds: 2.5, ...opts }])).peak);
        ps.sort((a, b) => a - b);
        return ps[Math.floor(ps.length / 2)];
      };
      const peaks = {
        jackpot: await med('jackpot'),
        superJackpot: await med('superJackpot'),
        multiball: await med('multiball'),
        modeWon: await med('modeWon'),
        combo: await med('combo', { n: 2 }),
        target: await med('target', { n: 2 }),
        modeHit: await med('modeHit', { m: 5, n: 3 }),
      };
      const pileEm = (await t.page.evaluate(() => window.__game.cueRender('superJackpot', { seconds: 4.5, vol: 1, under: 'multiball', with: ['bumper', 'sling', 'kick', 'flipHit', 'wall'] }))).peak;
      const pileDm = (await t.page.evaluate(() => window.__game.cueRender('superJackpot', { seconds: 4.5, vol: 1, under: 'wizard', with: ['bumper', 'sling', 'kick', 'flipHit', 'wall'] }))).peak;
      t.log(`W4-S5-03 harmonized peaks (vol 0.8): ${JSON.stringify(peaks)}; vol=1.0 piles: Em=${pileEm}, Dm=${pileDm}`);
      for (const n of ['jackpot', 'superJackpot', 'multiball']) t.expect(peaks[n] >= 0.34 && peaks[n] <= 0.44, `Tier-1 ${n} in [0.34, 0.44]: ${peaks[n]}`);
      for (const n of ['combo', 'target']) t.expect(peaks[n] >= 0.18 && peaks[n] <= 0.28, `Tier-3 ${n} in [0.18, 0.28]: ${peaks[n]}`);
      t.expect(peaks.modeWon >= 0.20 && peaks.modeWon <= 0.45 && peaks.modeHit >= 0.15 && peaks.modeHit <= 0.45, `modeWon (${peaks.modeWon}) & modeHit (${peaks.modeHit}) in cue band`);
      t.expect(pileEm <= 0.851 && pileDm <= 0.851, `vol=1.0 modulated pile-ups stay <= 0.851: Em=${pileEm}, Dm=${pileDm}`);
    },
  },
];
