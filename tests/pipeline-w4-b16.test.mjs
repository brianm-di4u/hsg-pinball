// Pipeline wave 4, batch W4-B16: Ruling 62(b) audio context rate-limit reset + WF-5 ui_ecosystem (W5-P-N05, W5-S2-03; W5-S4-13 & W5-S5-11 verified already_done).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w4-b16', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

function makeAudioSpy(startTime = 10) {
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
      this.currentTime = startTime; this.sampleRate = 22050; this.state = 'running';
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
  // ---------------------------------------------------------------------------------------------- Ruling 62(b)
  {
    name: 'Ruling 62(b) unlock() clears stale audio.last timestamps so a new AudioContext at an earlier currentTime never suppresses rate-limited cues like target',
    node: true,
    async run(t) {
      const saved = { ctx: audio.ctx, on: audio.on, hold: audio.hold, paused: audio.paused, muted: audio.muted, last: { ...audio.last } };
      try {
        // Simulate an earlier AudioContext advancing currentTime to 25 and firing target
        const spy1 = makeAudioSpy(25);
        globalThis.window = { AudioContext: spy1.Ctx };
        audio.ctx = null; audio.on = true; audio.hold = false; audio.paused = false; audio.muted = false;
        unlock();
        sfx('target', 1, 0, { n: 0 });
        t.equal(audio.last.target, 25, 'first context recorded audio.last.target at 25');
        stopMusic();
        audio.ctx = null;

        // Fresh AudioContext starting at currentTime = 10 (< 25): unlock() must clear audio.last so target plays
        const spy2 = makeAudioSpy(10);
        globalThis.window = { AudioContext: spy2.Ctx };
        unlock();
        t.equal(audio.last.target, undefined, 'unlock() cleared stale audio.last timestamps for fresh AudioContext');
        const b0 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 1 });
        const oscs = spy2.nodes.slice(b0).filter((n) => n.kind === 'osc');
        t.expect(oscs.length >= 2, `target emitted oscillators on fresh AudioContext at earlier currentTime (${oscs.length})`);
        t.equal(audio.last.target, 10, 'fresh context recorded audio.last.target at 10');

        // Rate limit still enforces LIMIT.target (40 ms) within the same AudioContext
        spy2.Ctx.last.currentTime = 10.01;
        const b1 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 2 });
        t.equal(spy2.nodes.slice(b1).filter((n) => n.kind === 'osc').length, 0, 'repeat target within 40 ms is still rate-limited');
        spy2.Ctx.last.currentTime = 10.06;
        const b2 = spy2.nodes.length;
        sfx('target', 1, 0, { n: 2 });
        t.expect(spy2.nodes.slice(b2).filter((n) => n.kind === 'osc').length >= 2, 'target after 40 ms plays again');
      } finally {
        stopMusic();
        Object.assign(audio, saved);
        delete globalThis.window;
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-P-N05
  {
    name: 'W5-P-N05 #callout suppresses routine Ball-1/Ball-2 serve banners, surfaces actionable shots/locks/modes, prevents stale mode/MB contradictions, and el() disconnects every ResizeObserver',
    viewports: ['desktop'],
    initScript: () => {
      const OrigRO = window.ResizeObserver;
      window.__roStats = { created: 0, disconnected: 0, live: 0 };
      if (OrigRO) {
        window.ResizeObserver = class TrackedRO extends OrigRO {
          constructor(cb) {
            super(cb);
            window.__roStats.created++;
            window.__roStats.live++;
            this._done = false;
          }
          disconnect() {
            if (!this._done) { this._done = true; window.__roStats.disconnected++; window.__roStats.live--; }
            return super.disconnect();
          }
        };
      }
    },
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, callouts: true, motion: 'full' });

      const readCo = () => t.page.evaluate(() => ({
        hidden: document.getElementById('callout').hidden,
        t: document.getElementById('co-t').textContent,
        s: document.getElementById('co-s').textContent,
        m: document.getElementById('co-m').textContent,
        dmd: window.__game.getState().dmd,
      }));

      // 1. Ball-1 serve banner stays on DMD but is suppressed from #callout (no triple-redundant arch clutter)
      await t.game('act', 'clock', 100000);
      await t.game('scene', 'game');
      await t.game('pause');
      await t.game('step', 1);
      let co = await readCo();
      t.expect(/^BALL 1 · LANE [SPA]$/.test(co.dmd.text || ''), 'DMD shows Ball-1 serve banner: ' + co.dmd.text);
      t.equal([co.hidden, co.t, co.s, co.m], [true, '', '', ''], 'Ball-1 serve banner is suppressed from #callout');

      // 2. Ball-2 serve banner ('BALL 2') is also suppressed from #callout while still shown on DMD
      await t.game('act', 'dmdClear');
      await t.game('setState', { player: { ball: 1, tilted: true }, ball: { saveUntil: 0, inLane: false, launched: true } });
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      for (let i = 0; i < 40 && (await t.state()).scene !== 'bonus'; i++) await t.game('step', 20);
      for (let i = 0; i < 80 && (await t.state()).player.ball < 2; i++) await t.game('step', 20);
      await t.game('step', 1);
      co = await readCo();
      t.equal(co.dmd.text, 'BALL 2', 'DMD shows Ball-2 serve banner');
      t.equal([co.hidden, co.t, co.s], [true, '', ''], 'Ball-2 serve banner is suppressed from #callout');

      // 3. Actionable shot & lock callouts ('SUPERIOR', 'BALL 1 LOCKED') DO surface in #callout
      await t.game('act', 'dmdClear');
      await t.game('act', 'switch', 'bhSuperior', 'target');
      await t.game('step', 2);
      co = await readCo();
      t.equal([co.hidden, co.t], [false, 'SUPERIOR'], 'actionable bathhouse target surfaces in #callout');

      // 4. Live mode/MB sync: ending Derby immediately clears stale 'DERBY DAY' from #callout (no stale banner), and Valley preempts Arlington with zero contradiction
      await t.game('act', 'mode', 1);   // Derby Day
      await t.game('step', 2);
      co = await readCo();
      t.equal([co.hidden, co.t], [false, 'DERBY DAY'], 'active Derby mode intro surfaces in #callout');
      t.expect(/Derby/.test(co.m), '#co-m mirrors live Derby status: ' + co.m);
      await t.game('act', 'endMode', false);
      await t.game('step', 1);
      co = await readCo();
      t.expect(co.t !== 'DERBY DAY', 'ending Derby immediately clears stale DERBY DAY banner from #callout: ' + JSON.stringify(co));

      await t.game('act', 'multiball', 'arlington');
      await t.game('step', 2);
      co = await readCo();
      t.equal([co.hidden, co.t], [false, 'ARLINGTON MULTIBALL'], 'Arlington Multiball surfaces in #callout');
      await t.game('act', 'multiball', 'valley');
      await t.game('step', 2);
      co = await readCo();
      t.equal([co.hidden, co.t], [false, 'VALLEY OF THE VAPORS'], 'Valley of the Vapors immediately replaces Arlington in #co-t');
      t.expect(/Valley of the Vapors/.test(co.m), '#co-m matches Valley of the Vapors (zero self-contradiction): ' + co.m);
      await t.game('act', 'clock', null);

      // 5. ResizeObserver teardown across Help, Records, Settings, repeated opens, and close
      const ro = () => t.page.evaluate(() => ({ ...window.__roStats }));
      await t.game('scene', 'help');
      await t.waitFrames(2);
      let st = await ro();
      t.equal(st.live, 1, 'Help holds strictly 1 active ResizeObserver: ' + JSON.stringify(st));
      await t.game('scene', 'records');
      await t.waitFrames(2);
      st = await ro();
      t.equal(st.live, 1, 'switching Help -> Records disconnects Help observer (live stays 1): ' + JSON.stringify(st));
      await t.game('scene', 'settings');
      await t.waitFrames(2);
      st = await ro();
      t.equal(st.live, 1, 'switching Records -> Settings disconnects Records observer (live stays 1): ' + JSON.stringify(st));
      for (let i = 0; i < 3; i++) {
        await t.game('scene', 'help');
        await t.waitFrames(1);
      }
      st = await ro();
      t.equal(st.live, 1, 'reopening Help 3 times never leaks ResizeObservers (live stays 1): ' + JSON.stringify(st));
      t.expect(st.disconnected >= 5, 'previous ResizeObservers were disconnected: ' + JSON.stringify(st));
      await t.game('scene', 'title');
      await t.waitFrames(2);
      st = await ro();
      t.equal(st.live, 0, 'leaving overflowing dialog disconnects final ResizeObserver (live === 0): ' + JSON.stringify(st));
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S2-03
  {
    name: 'W5-S2-03 shared bindScrollCue hides Scroll-for-more at-end across Help, Records, and Settings, and restrained Art Deco hairline accents preserve gilded-brass cabinet frames (CD-WF5-04)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'reduced' });

      // 1. Help, Records, and Settings all share bindScrollCue: overflowing dialogs show Scroll-for-more, and scrolling to the bottom (.at-end) hides the cue & fade mask
      for (const [scene, bodySel] of [['help', '.cols'], ['records', '.cols'], ['settings', '.form']]) {
        await t.game('scene', scene);
        await t.waitFrames(3);
        const top = await t.page.evaluate((sel) => {
          const sec = document.querySelector('.screen'), body = document.querySelector(sel);
          const h2 = sec.querySelector('h2'), h2After = h2 ? getComputedStyle(h2, '::after') : null;
          const cs = getComputedStyle(sec), cue = getComputedStyle(sec.querySelector('.menu'), '::before').display;
          return {
            overflows: body.scrollHeight > body.clientHeight + 1,
            fits: sec.classList.contains('fits'),
            atEnd: sec.classList.contains('at-end'),
            cue,
            boxShadow: cs.boxShadow,
            borderColor: cs.borderTopColor,
            h2LineH: h2After ? parseFloat(h2After.height) : 0,
            h2LineBg: h2After ? h2After.backgroundImage : '',
          };
        }, bodySel);
        // Preserves double-gilded frame (outer #2b1e0a bezel + gold border, CD-WF5-04) + restrained inner hairline + h2 Deco divider
        t.expect(/inset/.test(top.boxShadow) && /rgb\(43,\s*30,\s*10\)/.test(top.boxShadow), `${scene}: .screen preserves outer #2b1e0a gilded bezel and adds inner hairline: ${top.boxShadow}`);
        t.expect(top.h2LineH >= 0.9 && top.h2LineH <= 2 && /gradient/.test(top.h2LineBg), `${scene}: h2 renders 1px Art Deco brass hairline accent: h=${top.h2LineH}`);
        if (top.overflows) {
          t.equal([top.fits, top.atEnd], [false, false], `${scene}: starts overflowing (not fits, not at-end)`);
          t.expect(top.cue !== 'none', `${scene}: Scroll for more cue visible while overflowing`);
          await t.page.evaluate((sel) => {
            const body = document.querySelector(sel);
            body.scrollTop = body.scrollHeight;
            body.dispatchEvent(new Event('scroll'));
          }, bodySel);
          await t.waitFrames(2);
          const end = await t.page.evaluate((sel) => {
            const sec = document.querySelector('.screen'), body = document.querySelector(sel);
            return {
              atEnd: sec.classList.contains('at-end'),
              cue: getComputedStyle(sec.querySelector('.menu'), '::before').display,
              mask: getComputedStyle(body).webkitMaskImage || getComputedStyle(body).maskImage,
            };
          }, bodySel);
          t.equal([end.atEnd, end.cue, end.mask], [true, 'none', 'none'], `${scene}: scrolling to bottom clears Scroll-for-more cue and fade mask`);
        } else {
          t.equal([top.fits, top.cue], [true, 'none'], `${scene}: fitting content hides Scroll-for-more cue`);
        }
        const contrast = await t.contrastReport({ selector: '#screens' });
        t.equal(contrast.fails.length, 0, `${scene}: passes WCAG >= 4.5:1 contrast: ` + JSON.stringify(contrast.fails.slice(0, 3)));
        await t.checkLayout({ allowScrollY: true });
        await shot(t, `w5-s2-03-${scene}`);
      }

      // 2. Records chips carry restrained top brass hairline without breaking contrast
      await t.game('scene', 'records');
      await t.waitFrames(2);
      const chipShadow = await t.page.evaluate(() => {
        const li = document.querySelector('.chips li');
        return li ? getComputedStyle(li).boxShadow : '';
      });
      t.expect(/inset/.test(chipShadow), 'Records .chips li carries restrained inner brass hairline: ' + chipShadow);
    },
  },
];
