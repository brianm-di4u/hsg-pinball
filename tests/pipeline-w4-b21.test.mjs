// Pipeline wave 4, batch W4-B21: WF-6 technical_polish
// (W6-P-N04: audiokit dead[] cleanup when Music & Ambience stop, autoPause during bonus + pause() launchPtr cleanup;
//  W6-S6-02: cross-tab storage listener, live looksNewer() before every store.set() write per CD-WF0-01,
//            read-merge-write in recordGame()/earn()/applySettings(), and non-blocking QuotaExceededError notice).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audio, unlock, setVolumes, startMusic, stopMusic, pauseAudio, resumeAudio, audioNow } from '../src/js/ui/audio.js';
import { store, loadSettings, saveSettings, loadStats, saveStats, newerSave, refreshNewer, storageFailed, onSaveFailure } from '../src/js/save.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'latest');
const shot = async (t, name) => {
  const dir = path.join(SHOTS, t.viewport);
  fs.mkdirSync(dir, { recursive: true });
  await t.page.screenshot({ path: path.join(dir, name + '.png') });
};

function makeLifecycleAudioCtx() {
  const nodes = [];
  const stub = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'connect' ? (x) => x : k === Symbol.toPrimitive ? () => 0 : stub()),
    set: () => true,
    apply: () => stub(),
  });
  const param = (val = 0) => ({
    value: val,
    cancelScheduledValues() {},
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  const mkNode = (kind) => {
    const o = {
      kind, loop: false, started: 0, stopped: 0, disconnected: 0,
      gain: param(1), frequency: param(0), Q: { value: 0 }, pan: param(0), delayTime: { value: 0 }, detune: { value: 0 },
      threshold: param(0), ratio: param(1), attack: param(0), release: param(0),
      connect(x) { return x; },
      start() { o.started++; },
      stop() { o.stopped++; },
      disconnect() { o.disconnected++; },
    };
    nodes.push(o);
    return new Proxy(o, { get: (t, k) => (k in t ? t[k] : stub()), set: (t, k, v) => { t[k] = v; return true; } });
  };
  class FakeCtx {
    constructor() {
      this.currentTime = 1.0;
      this.sampleRate = 22050;
      this.state = 'running';
      this.destination = { kind: 'destination' };
      FakeCtx.last = this;
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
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
  return { FakeCtx, nodes };
}

async function waitFor(pred, maxMs = 1500) {
  const t0 = Date.now();
  while (!pred() && Date.now() - t0 < maxMs) await new Promise((r) => setTimeout(r, 15));
  return pred();
}

export const tests = [
  {
    name: 'W6-P-N04 turning off Music & Ambience (or calling stopMusic) keeps the audiokit cleanup sweep alive until all retired looping noise/LFO nodes stop & disconnect, then stops the interval',
    node: true,
    async run(t) {
      const { FakeCtx, nodes } = makeLifecycleAudioCtx();
      globalThis.window = { AudioContext: FakeCtx };
      try {
        unlock();
        const c = FakeCtx.last;
        c.currentTime = 10.0;
        setVolumes({ sound: true, music: true, ambience: true, muted: false });
        startMusic('main', null, true);

        const activeLoops = nodes.filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        const activeLfos = nodes.filter((n) => n.kind === 'osc' && n.started > 0 && n.stopped === 0);
        t.expect(activeLoops.length >= 2, 'ambience beds started looping noise sources: ' + activeLoops.length);
        t.expect(activeLfos.length >= 1, 'ambience beds started continuous LFO oscillators: ' + activeLfos.length);
        t.equal(audioNow().kitRunning, true, 'scheduler interval running while music & ambience play');

        // 1. Disable both Music & Ambience in Settings (triggers startMusic -> stop(1) / stop(1.5) -> k.stop())
        c.currentTime = 11.0;
        setVolumes({ music: false, ambience: false });
        t.equal([audioNow().music, audioNow().ambience], [null, null], 'both music and ambience are stopped');
        t.equal(audioNow().deadCount, 2, 'both retired sub-buses queued in dead[]');
        t.equal(audioNow().kitRunning, true, 'cleanup sweep stays alive while dead[] is non-empty');

        // Advance past music fade (11.0 + 0.03 + 1.0 + 0.2 = 12.23) but before ambience fade (12.73)
        c.currentTime = 12.35;
        t.expect(await waitFor(() => audioNow().deadCount === 1), 'music retired group swept after 1.2 s fade (deadCount -> 1)');
        t.equal(audioNow().kitRunning, true, 'cleanup sweep still alive while ambience group awaits fade end');

        // Advance past ambience fade (11.0 + 0.03 + 1.5 + 0.2 = 12.73)
        c.currentTime = 12.9;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'ambience retired group swept and interval auto-stopped once dead[] is empty');
        t.expect(activeLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'every retired looping AudioBufferSourceNode was stopped and disconnected');
        t.expect(activeLfos.every((n) => n.stopped > 0 && n.disconnected > 0), 'every retired continuous LFO OscillatorNode was stopped and disconnected');

        // 2. Direct stopMusic() path also drains dead[] cleanly and stops the interval
        const prevLen = nodes.length;
        c.currentTime = 20.0;
        setVolumes({ music: true, ambience: true });
        startMusic('mode', 'derby', { now: true, fade: 0.5 });
        const derbyLoops = nodes.slice(prevLen).filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        t.expect(derbyLoops.length >= 1, 'Derby ambience started looping bed');
        c.currentTime = 21.0;
        stopMusic();
        t.expect(audioNow().deadCount >= 2 && audioNow().kitRunning, 'stopMusic() keeps sweep alive until dead[] empties');
        c.currentTime = 23.0;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'stopMusic() sweeps dead[] and stops interval');
        t.expect(derbyLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'stopMusic() stopped and disconnected every retired Derby looping bed');

        // 3. Turning off Music & Ambience while paused (held === true, ctx running) also sweeps dead[] and stops interval
        const prevLen2 = nodes.length;
        c.currentTime = 30.0;
        startMusic('main', null, true);
        const pauseLoops = nodes.slice(prevLen2).filter((n) => n.kind === 'bufsrc' && n.loop && n.started > 0 && n.stopped === 0);
        pauseAudio();
        c.currentTime = 31.0;
        setVolumes({ music: false, ambience: false });
        t.expect(audioNow().deadCount >= 2 && audioNow().kitRunning, 'paused off-switch keeps sweep alive');
        c.currentTime = 33.0;
        t.expect(await waitFor(() => audioNow().deadCount === 0 && !audioNow().kitRunning), 'paused off-switch drains dead[] and stops interval');
        t.expect(pauseLoops.every((n) => n.stopped > 0 && n.disconnected > 0), 'paused off-switch stopped and disconnected all looping beds');
        resumeAudio();
      } finally {
        if (FakeCtx.last) FakeCtx.last.state = 'closed';
        stopMusic();
        audio.ctx = null; audio.hold = false; audio.paused = false; audio.muted = false; audio.music = true; audio.ambience = true;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W6-P-N04 live browser: disabling Music & Ambience drains audiokit dead[] and stops interval; window.blur & visibilitychange during bonus pause before nextBall(), and pause() clears launchPtr',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, music: true, ambience: true });
      await t.page.click('#b-play');
      await t.page.waitForFunction(() => {
        const a = window.__game.getState().audio;
        return a.state === 'running' && a.music === 'main' && a.ambience === 'springs' && a.kitRunning;
      }, null, { timeout: 10000 });

      // 1. Live audio: disable both Music & Ambience -> deadCount > 0 then drains to 0 and stops kit interval
      await t.game('applySettings', { music: false, ambience: false });
      const mid = (await t.state()).audio;
      t.expect(mid.deadCount >= 2 && mid.kitRunning, 'disabling both queues retired groups and keeps sweep alive: ' + JSON.stringify({ deadCount: mid.deadCount, kitRunning: mid.kitRunning }));
      await t.page.waitForFunction(() => {
        const a = window.__game.getState().audio;
        return a.deadCount === 0 && !a.kitRunning;
      }, null, { timeout: 5000 });
      const afterAudio = (await t.state()).audio;
      t.equal([afterAudio.deadCount, afterAudio.kitRunning], [0, false], 'live AudioContext drains dead[] to 0 and stops kit interval cleanly');
      await t.game('applySettings', { music: true, ambience: true });

      // 2. window.blur during G.scene === 'bonus' pauses cleanly and freezes bonus before nextBall()
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.page.waitForFunction(() => window.__game.getState().scene === 'bonus', null, { timeout: 5000 });
      const b0 = await t.state();
      t.equal([b0.scene, b0.player.ball, b0.paused, b0.physics.balls.length], ['bonus', 1, false, 0], 'entered bonus interlude on Ball 1 with 0 balls');

      await t.page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause' && window.__game.getState().paused, null, { timeout: 5000 });
      const bPaused = await t.state();
      t.equal([bPaused.scene, bPaused.player.ball, bPaused.screen], ['bonus', 1, 'pause'], 'window.blur during bonus opens Pause and holds Ball 1 bonus');

      // Confirm sim does NOT advance unattended into Ball 2 while paused
      const tFrozen = bPaused.t;
      await t.waitFrames(15);
      const bStill = await t.state();
      t.equal([bStill.scene, bStill.player.ball, bStill.t], ['bonus', 1, tFrozen], 'bonus stays frozen at exact sim time while unfocused/paused');

      // Resume -> bonus completes normally into Ball 2
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().screen === null && !window.__game.getState().paused, null, { timeout: 5000 });
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().player.ball === 2, null, { timeout: 6000 });

      // 3. visibilitychange (tab hidden) during bonus also pauses cleanly
      await t.game('setState', { ball: { inLane: false, launched: true, saveUntil: 0 } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.page.waitForFunction(() => window.__game.getState().scene === 'bonus', null, { timeout: 5000 });
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause' && window.__game.getState().paused, null, { timeout: 5000 });
      t.equal((await t.state()).scene, 'bonus', 'hidden tab during bonus pauses cleanly');
      await t.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await t.page.click('#b-resume');
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game' && window.__game.getState().player.ball === 3, null, { timeout: 6000 });

      // 4. pause() clears launchPtr while Launch button is held
      await t.page.evaluate(() => {
        const b = document.getElementById('b-launch');
        const r = b.getBoundingClientRect();
        b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 77, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
      });
      await t.page.waitForFunction(() => window.__game.inputInfo().launchHeld === true, null, { timeout: 3000 });
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 3000 });
      t.equal((await t.game('inputInfo')).launchHeld, false, 'pause() clears launchPtr');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S6-02
  {
    name: 'W6-S6-02 save.js re-checks looksNewer() before every store.set() write (CD-WF0-01) and surfaces QuotaExceededError write failures via return value and onSaveFailure',
    node: true,
    async run(t) {
      const mem = new Map();
      let throwQuota = false;
      const failLog = [];
      globalThis.localStorage = {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null),
        setItem: (k, v) => {
          if (throwQuota) throw Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
          mem.set(k, String(v));
        },
        removeItem: (k) => { mem.delete(k); },
      };
      onSaveFailure((key, err) => failLog.push({ key, name: err ? err.name : null }));
      try {
        // 1. Boot on v1 save -> newerSave() is false, normal writes succeed
        mem.set('hsg-pinball:settings', JSON.stringify({ v: 1, sound: true, music: true, volume: 0.8, balls: 3 }));
        t.equal(newerSave(), false, 'v1 save starts with newerSave() === false');
        t.equal(saveSettings({ v: 1, sound: true, music: true, volume: 0.7, balls: 3 }), true, 'saveSettings returns true on v1 write');
        t.equal(JSON.parse(mem.get('hsg-pinball:settings')).volume, 0.7, 'v1 write persisted');

        // 2. Another tab writes a v2 save mid-visit (no reload!) -> next store.set() MUST re-check looksNewer() and NEVER overwrite localStorage (CD-WF0-01)
        const v2Stats = JSON.stringify({ v: 2, games: 99, score: 9e6, futureField: 'keep' });
        mem.set('hsg-pinball:stats', v2Stats);
        const settingsBefore = mem.get('hsg-pinball:settings');
        t.equal(saveSettings({ v: 1, sound: false, music: false, volume: 0.2, balls: 5 }), true, 'saveSettings diverts safely to memory when v2 appears');
        t.equal(saveStats({ v: 1, games: 1, score: 500 }), true, 'saveStats diverts safely to memory when v2 appears');
        t.equal(newerSave(), true, 'newerSave() reflects mid-visit v2 save immediately');
        t.equal(mem.get('hsg-pinball:stats'), v2Stats, 'CD-WF0-01: v2 stats key is byte-for-byte untouched');
        t.equal(mem.get('hsg-pinball:settings'), settingsBefore, 'CD-WF0-01: sibling v1 settings key is also untouched once v2 is detected');
        t.equal(loadSettings().volume, 0.2, 'in-memory visit change still reads back for this visit');

        // 3. Remove v2 key -> refreshNewer() returns false and QuotaExceededError returns false + fires onSaveFailure
        mem.delete('hsg-pinball:stats');
        t.equal(refreshNewer(), false, 'refreshNewer() resets to false when v2 key is gone');
        throwQuota = true;
        t.equal(saveSettings({ v: 1, volume: 0.5 }), false, 'saveSettings returns false on QuotaExceededError');
        t.equal(storageFailed(), true, 'storageFailed() is true after QuotaExceededError');
        t.expect(failLog.length === 1 && failLog[0].key === 'settings' && failLog[0].name === 'QuotaExceededError', 'onSaveFailure fired with key and QuotaExceededError: ' + JSON.stringify(failLog));

        // 4. Subsequent successful write clears storageFailed() and notifies recovery
        throwQuota = false;
        t.equal(saveSettings({ v: 1, volume: 0.5 }), true, 'saveSettings returns true once storage is writable again');
        t.equal(storageFailed(), false, 'storageFailed() clears on successful write');
        t.expect(failLog.length === 2 && failLog[1].key === null, 'onSaveFailure notified recovery (key === null)');
      } finally {
        onSaveFailure(null);
        delete globalThis.localStorage;
        refreshNewer();
      }
    },
  },
  {
    name: 'W6-S6-02 live browser: read-merge-write in applySettings()/earn()/recordGame() preserves Tab A progress, storage event refreshes Tab B + newerSave() (CD-WF0-01), and QuotaExceededError shows accessible non-blocking notice',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);

      // 1. Concurrent two-tab read-merge-write WITHOUT a prior storage event in Tab B:
      // Simulate Tab A writing settings (volume 0.45, balls 5) and completed stats (2 games, 400k score, checkin+quarter goals, row_eight fact)
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, sound: true, music: true, ambience: true, volume: 0.45, balls: 5, difficulty: 'standard', tipsSeen: true }));
        localStorage.setItem('hsg-pinball:stats', JSON.stringify({
          v: 1, seed: 2, games: 2, matches: 0, score: 400000, skillShots: 0, baths: 8, rows: 1, boils: 0, jackpots: 0, wizards: 0, extraBalls: 0, started: 2,
          mbs: [0, 0, 0], modeWins: [0, 0, 0, 0, 0, 0],
          best: { easy: 0, standard: 250000, expert: 0 },
          earned: { checkin: '2026-11-10', quarter: '2026-11-10' },
          facts: ['rowCount'],
        }));
      });

      // Tab B changes ONLY difficulty via applySettings -> MUST preserve Tab A's volume 0.45 and balls 5
      await t.game('applySettings', { difficulty: 'expert' });
      const mergedSettings = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:settings')));
      t.equal([mergedSettings.volume, mergedSettings.balls, mergedSettings.difficulty], [0.45, 5, 'expert'], 'applySettings() read-merge-write preserves Tab A volume & balls while writing Tab B difficulty');

      // Tab B plays a ranked game (3-ball Standard), earns a mid-game goal (skill) via earn(), then finishes (recordGame()) with 120k
      await t.game('newGame', { balls: 3, difficulty: 'standard', seed: 5 });
      await t.game('pause');
      await t.game('setState', { player: { ball: 3, ballsPerGame: 3, score: 120000, skillShots: 1, extraBalls: 0 }, ball: { saveUntil: 0, inLane: false, launched: true } });
      await t.game('step', 1);   // mixState -> checkGoals() -> earn(['skill'])
      const afterEarn = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats')));
      t.equal(afterEarn.games, 2, 'earn() read-merge-write preserves Tab A completed games count (2)');
      t.equal(afterEarn.score, 400000, 'earn() read-merge-write preserves Tab A lifetime score');
      t.expect(!!afterEarn.earned.checkin && !!afterEarn.earned.quarter && !!afterEarn.earned.skill, 'earn() keeps Tab A goals and adds Tab B skill goal: ' + JSON.stringify(afterEarn.earned));
      t.expect(afterEarn.facts.includes('rowCount'), 'earn() preserves Tab A discovered facts');

      // Drain Ball 3 to trigger recordGame()
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 6 && (await t.state()).scene !== 'over'; i++) await t.game('step', 120);
      t.equal((await t.state()).scene, 'over', 'Tab B game finished');
      const afterRecord = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats')));
      t.equal(afterRecord.games, 3, 'recordGame() adds Tab B game onto Tab A games (2 + 1 = 3)');
      t.expect(afterRecord.score >= 520000, 'recordGame() adds Tab B score onto Tab A score: ' + afterRecord.score);
      t.equal(afterRecord.best.standard, 250000, 'recordGame() preserves Tab A higher Standard best (250k > 120k)');
      t.expect(!!afterRecord.earned.checkin && !!afterRecord.earned.quarter && !!afterRecord.earned.skill, 'recordGame() preserves all earned goals across both tabs');
      t.expect(afterRecord.facts.includes('rowCount'), 'recordGame() preserves Tab A facts');

      // 2. window 'storage' listener refreshes cached app.stats, app.settings, and newerSave() across tabs
      await t.game('scene', 'title');
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:stats', JSON.stringify({
          v: 1, seed: 2, games: 5, matches: 0, score: 1500000, skillShots: 2, baths: 10, rows: 1, boils: 1, jackpots: 0, wizards: 0, extraBalls: 0, started: 5,
          mbs: [0, 0, 0], modeWins: [0, 0, 0, 0, 0, 0], best: { easy: 0, standard: 600000, expert: 0 }, earned: { checkin: '2026-11-10' }, facts: [],
        }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:stats' }));
        localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, sound: true, music: true, ambience: true, volume: 0.3, balls: 3, difficulty: 'easy', textScale: 1.15, tipsSeen: true }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:settings' }));
      });
      const synced = await t.page.evaluate(() => ({ prog: window.__game.progress(), st: window.__game.getState() }));
      t.equal([synced.prog.stats.games, synced.prog.stats.score], [5, 1500000], 'storage event refreshes Tab B cached app.stats');
      t.equal([synced.st.settings.volume, synced.st.settings.difficulty, synced.st.settings.textScale], [0.3, 'easy', 1.15], 'storage event refreshes Tab B cached app.settings');

      // Mid-visit v2 save written by another tab -> storage event flips newerSave() to true, protects storage (CD-WF0-01), and shows #t-nosave
      const v2Raw = await t.page.evaluate(() => {
        const payload = JSON.stringify({ v: 2, games: 999, score: 9e7, future: true });
        localStorage.setItem('hsg-pinball:stats', payload);
        window.dispatchEvent(new StorageEvent('storage', { key: 'hsg-pinball:stats' }));
        return { stats: localStorage.getItem('hsg-pinball:stats'), settings: localStorage.getItem('hsg-pinball:settings') };
      });
      t.equal((await t.state()).newerSave, true, 'storage event updates newerSave() to true mid-visit');
      t.expect(await t.page.locator('#t-nosave').isVisible(), 'Title shows newer-version notice after cross-tab v2 write');
      await t.game('applySettings', { volume: 0.9, difficulty: 'standard' });
      const afterV2Write = await t.page.evaluate(() => ({ stats: localStorage.getItem('hsg-pinball:stats'), settings: localStorage.getItem('hsg-pinball:settings') }));
      t.equal(afterV2Write, v2Raw, 'CD-WF0-01: subsequent writes in Tab B leave v2 and sibling localStorage keys byte-for-byte untouched');

      // Clear v2 save and verify QuotaExceededError shows accessible non-blocking #save-notice
      await t.page.evaluate(() => {
        localStorage.clear();
        window.dispatchEvent(new StorageEvent('storage', { key: null }));
        window.__origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith('hsg-pinball:')) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          return window.__origSetItem.call(this, k, v);
        };
      });
      await t.game('applySettings', { volume: 0.65, textScale: 1 });
      const quotaSt = await t.game('saveStatus');
      t.equal([quotaSt.storageFailed, quotaSt.noticeShown], [true, true], 'QuotaExceededError surfaces non-blocking #save-notice');
      t.expect(/storage|save/i.test(quotaSt.noticeText), 'notice explains save failure in plain words: ' + quotaSt.noticeText);
      t.expect(await t.page.locator('#save-notice').isVisible(), '#save-notice is visible');
      const contrast = await t.contrastReport({ selector: '#save-notice' });
      t.equal(contrast.fails.length, 0, '#save-notice passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await shot(t, 'w4-b21-save-notice');
      await t.checkLayout();

      // Dismiss notice cleanly, restore setItem, confirm recovery clears storageFailed
      await t.page.click('#save-notice-close');
      t.equal(await t.page.locator('#save-notice').isVisible(), false, '#save-notice dismisses cleanly on OK');
      await t.page.evaluate(() => {
        Storage.prototype.setItem = window.__origSetItem;
        delete window.__origSetItem;
      });
      await t.game('applySettings', { volume: 0.8 });
      t.equal((await t.game('saveStatus')).storageFailed, false, 'successful write clears storageFailed');
      await t.page.evaluate(() => localStorage.clear());
    },
  },
];
