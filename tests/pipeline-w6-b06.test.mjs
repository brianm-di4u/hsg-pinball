// Pipeline wave 6, batch W6-B06 (W6-A): the mode-start cue (W6-S5-02), the climax cue peaks (W6-S6-10) and the Title's difficulty label
// (W6-S5-03). Locked specifics: wf-6/CONTRACT.md section 6 ("Audio tiers", "Title difficulty pill").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audio, unlock, sfx, stopMusic } from '../src/js/ui/audio.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w6-b06', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

// a WebAudio context that only records what is built (as tests/pipeline-w4-b14's spy)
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
    cancelAndHoldAtTime: (t) => calls.push(['hold', t]),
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
    constructor() { this.currentTime = 10; this.sampleRate = 22050; this.state = 'running'; this.destination = { kind: 'destination' }; Ctx.last = this; }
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
    createConstantSource() { return mkNode('const'); }
  }
  return { Ctx, nodes };
}
// the oscillators one cue builds: wave, start time, start pitch and the peak of its envelope (the gain stage its filter chain ends in)
function oscsOf(nodes, from) {
  return nodes.slice(from).filter((n) => n.kind === 'osc').map((n) => {
    let g = n.outs[0];
    while (g && g.kind !== 'gain' && g.outs) g = g.outs[0];
    const pk = g && g.gCalls ? g.gCalls.find((c) => c[0] === 'exp') : null;
    return { type: n.type, f: n.fCalls[0][1], at: n.fCalls[0][2], peak: pk ? pk[1] : null };
  });
}
const pcOf = (f) => ((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12;

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W6-S5-02
  {
    name: 'W6-S5-02 the mode start is a Tier-2 milestone: its four key-locked sawtooth brass notes (G C E G over C major, 0.12 s apart) peak at 0.11-0.12 (they were 0.07), the thunk stays under the first, and a short sine sub on the tonic sounds under the last, at t + 0.36',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      try {
        unlock();
        audio.hold = false;
        stopMusic();
        const t0 = (Ctx.last.currentTime += 1), b0 = nodes.length;
        sfx('modeStart', 1, 0, {});
        const os = oscsOf(nodes, b0);
        const saws = os.filter((o) => o.type === 'sawtooth');
        t.equal(saws.length, 4, 'four brass notes');
        t.equal(saws.map((o) => pcOf(o.f)), [7, 0, 4, 7], 'on degrees -3, 0, 2, 4 of C major (no music: the fallback key)');
        t.equal(saws.map((o) => +(o.at - t0).toFixed(3)), [0, 0.12, 0.24, 0.36], 'struck 0.12 s apart');
        // G(0.4) spreads each gain by at most +/-0.4 dB (x 0.955 to 1.047)
        for (const o of saws) t.expect(o.peak >= 0.11 * 0.95 && o.peak <= 0.12 * 1.05, `each note peaks at 0.11-0.12 (+/- its 0.4 dB jitter), not 0.07: ${o.peak}`);
        const subs = os.filter((o) => o.type === 'sine' && o.f < 100);
        t.expect(subs.some((o) => Math.abs(o.at - t0) < 1e-6 && Math.abs(o.f - 60) < 1), 'the 60 Hz thunk under the first note: ' + JSON.stringify(subs));
        const sub = subs.find((o) => Math.abs(o.at - (t0 + 0.36)) < 1e-6);
        t.expect(!!sub, 'a sub under the last note, at t + 0.36: ' + JSON.stringify(subs));
        if (sub) {
          t.equal(pcOf(sub.f), 0, `the sub is on the tonic (C): ${sub.f.toFixed(1)} Hz`);
          t.expect(sub.f > 40 && sub.f < 100, `and it is a sub (40-100 Hz): ${sub.f.toFixed(1)} Hz`);
          t.expect(sub.peak >= 0.3 * 0.95 && sub.peak <= 0.3 * 1.05, `at 0.3 (+/- 0.4 dB): ${sub.peak}`);
        }
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  // ------------------------------------------------------------------------------------------------------ W6-S6-10
  {
    name: 'W6-S6-10 the wizard and goal (achieve) cues are trimmed as a whole, 1 dB each: every layer of the wizard and every note of achieve is built at its old gain x 10^(-1/20), so the shape of each cue is unchanged',
    node: true,
    async run(t) {
      const { Ctx, nodes } = makeAudioSpy();
      globalThis.window = { AudioContext: Ctx };
      const TRIM = 10 ** (-1 / 20);
      try {
        unlock();
        audio.hold = false;
        stopMusic();
        let b0 = nodes.length;
        Ctx.last.currentTime += 1;
        sfx('achieve', 1, 0, {});
        const ach = oscsOf(nodes, b0);
        // achieve has no gain jitter: three triangle notes at 0.45 x 0.46, their octave sines at 0.45 x 0.17, a 392 Hz sine at 0.45 x 0.29
        const want = [...[0, 1, 2].flatMap(() => [0.45 * 0.46, 0.45 * 0.17]), 0.45 * 0.29].map((g) => +(g * TRIM).toFixed(5));
        t.equal(ach.map((o) => +o.peak.toFixed(5)), want, 'achieve: every note at its old gain, 1 dB down');
        b0 = nodes.length;
        Ctx.last.currentTime += 3;
        sfx('wizard', 1, 0, {});
        const wiz = oscsOf(nodes, b0);
        const saws = wiz.filter((o) => o.type === 'sawtooth');
        t.equal(saws.length, 6, 'the wizard chord: three voices, each doubled');
        for (const o of saws) t.expect(Math.abs(o.peak - 0.068 * TRIM) < 1e-9, `each chord voice at 0.068, 1 dB down: ${o.peak}`);
        const sub = wiz.find((o) => o.type === 'sine' && o.f < 60 && Math.abs(o.peak - 0.23 * TRIM) <= 0.23 * TRIM * 0.05);
        t.expect(!!sub, 'the 49 Hz swell at 0.23, 1 dB down (+/- its 0.4 dB jitter): ' + JSON.stringify(wiz.filter((o) => o.f < 60)));
        const bells = wiz.filter((o) => o.type === 'sine' && o.f > 500 && o.f < 800).map((o) => +o.peak.toFixed(5));
        t.equal(bells, [0.15, 0.13].map((g) => +(g * TRIM).toFixed(5)), 'the two bells at 0.15 and 0.13, 1 dB down');
      } finally {
        stopMusic();
        audio.ctx = null;
        audio.hold = false;
        delete globalThis.window;
      }
    },
  },
  {
    name: 'W6-S6-10 at the shipped volume (0.8) five renders of the wizard cue each peak at 0.44 or under (WF-4 Tier 1) and five of the goal cue (achieve) at 0.26 or under (Tier 4), with their medians still in their tiers',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const five = async (n) => { const ps = []; for (let i = 0; i < 5; i++) ps.push((await t.page.evaluate((x) => window.__game.cueRender(x, { seconds: 2.5 }), n)).peak); return ps.sort((a, b) => a - b); };
      const w = await five('wizard'), a = await five('achieve');
      t.log(`W6-S6-10 peaks at vol 0.8: wizard ${w.join(', ')}; achieve ${a.join(', ')}`);
      t.expect(w[4] <= 0.44, `the wizard's loudest of five renders is 0.44 or under: ${w[4]}`);
      t.expect(w[2] >= 0.34, `and its median is still Tier 1 (0.34 or over): ${w[2]}`);
      t.expect(a[4] <= 0.26, `achieve's loudest of five renders is 0.26 or under: ${a[4]}`);
      t.expect(a[2] >= 0.22, `and its median is still Tier 4 (0.22 or over): ${a[2]}`);
    },
  },
  // ------------------------------------------------------------------------------------------------------ W6-S5-03
  {
    name: 'W6-S5-03 the Title\'s difficulty pill is a setting of Play: it sits in the menu right under Play and Daily, one row (CD-WF5-01), with a visible "Table:" caption in the hint style on its left and its name still "Table difficulty"; the pill, Credits and the rank line stay above the fold and every button stays 44 px, desktop and phones, 100% and 130% text on phones',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.evaluate(() => ['settings', 'resume', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload();
      await t.waitIdle(30000);
      await t.game('scene', 'title');
      // the sizes the older Title tests hold (pipeline-w2-b15 W2-S4-03, pipeline-w3-b10 W5-S3-03); 390 x 844 at 130% scrolled before this change too (848 > 808)
      const sizes = t.viewport === 'desktop' ? [[1280, 800, 1], [1024, 600, 1]] : [[390, 844, 1], ...[[320, 568], [360, 640], [844, 390], [568, 320]].flatMap(([w, h]) => [[w, h, 1], [w, h, 1.3]])];
      for (const [w, h, scale] of sizes) {
        await t.page.setViewportSize({ width: w, height: h });
        await t.game('applySettings', { textScale: scale });
        await t.waitFrames(4);
        const at = `${w}x${h} ${Math.round(scale * 100)}%: `;
        const m = await t.page.evaluate(() => {
          const q = (s) => document.querySelector(s);
          const rb = (n) => { if (!n) return null; const r = n.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
          const row = q('#t-diff-row'), cap = q('#t-diff-cap'), diff = q('#t-diff'), card = q('.screen.title'), hint = q('.screen.title p.hint');
          const cs = (n) => (n ? getComputedStyle(n) : null);
          return {
            inMenu: !!row && row.parentElement === q('.screen.title .menu'),
            after: row && row.previousElementSibling ? row.previousElementSibling.id : null,
            capText: cap && cap.textContent, capHidden: cap && cap.getAttribute('aria-hidden'), capVisible: !!cap && cs(cap).visibility === 'visible' && cs(cap).display !== 'none',
            capColor: cap && cs(cap).color, hintColor: hint && cs(hint).color, capPx: cap && parseFloat(cs(cap).fontSize), hintPx: hint && parseFloat(cs(hint).fontSize),
            capClipped: !!cap && cap.scrollWidth > cap.clientWidth + 1,
            label: diff && diff.getAttribute('aria-label'),
            cap: rb(cap), diff: rb(diff), play: rb(q('#b-play')), daily: rb(q('#b-daily')), scores: rb(q('#b-scores')), credits: rb(q('#b-credits')), rank: rb(q('#t-rank')),
            pill: diff ? [...diff.querySelectorAll('[data-tdiff]')].map((b) => ({ ...rb(b), over: b.scrollWidth > b.clientWidth + 1 })) : [],
            small: [...card.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9; }).map((b) => b.id || b.dataset.tdiff),
            scrollH: card.scrollHeight, clientH: card.clientHeight, over: document.documentElement.scrollWidth - innerWidth,
          };
        });
        t.expect(m.inMenu && m.after === 'b-daily', at + `the pill's row is in the menu, right after Daily (after: ${m.after})`);
        t.equal([m.capText, m.capHidden, m.capVisible, m.capClipped], ['Table:', 'true', true, false], at + 'a visible, unclipped "Table:" caption (aria-hidden: the group keeps its own name)');
        t.equal(m.label, 'Table difficulty', at + 'the group is still named "Table difficulty"');
        t.expect(m.capColor === m.hintColor && m.capPx <= m.hintPx + 0.5, at + `the caption is in the muted hint style (${m.capColor} ${m.capPx}px; hint ${m.hintColor} ${m.hintPx}px)`);
        t.equal(m.pill.length, 3, at + 'Easy, Standard and Expert');
        t.expect(m.pill.every((b) => Math.abs(b.t - m.pill[0].t) <= 1), at + 'the pill is one row: ' + JSON.stringify(m.pill.map((b) => Math.round(b.t))));
        t.expect(m.pill.every((b) => !b.over), at + 'no difficulty name overflows its button');
        t.expect(m.cap.r <= m.diff.l + 0.5 && m.cap.t + m.cap.h / 2 > m.diff.t && m.cap.t + m.cap.h / 2 < m.diff.b, at + 'the caption is inline-left of the pill, on its row: ' + JSON.stringify([m.cap, m.diff]));
        const above = Math.max(m.play.b, m.daily.b);
        t.expect(m.diff.t >= above - 0.5 && m.diff.t - above <= 12, at + `the pill sits directly under Play and Daily (gap ${(m.diff.t - above).toFixed(1)} px)`);
        t.expect(m.diff.b <= m.scores.t + 0.5 && m.diff.b <= m.credits.t + 0.5, at + 'and above the rest of the menu, so it no longer sits flush under Credits');
        t.expect(m.over <= 0, at + 'no horizontal overflow');
        t.expect(m.scrollH <= m.clientH + 1, at + `the Title fits without scrolling (${m.scrollH} <= ${m.clientH})`);
        t.expect(m.diff.b <= h + 0.5 && m.credits.b <= h + 0.5 && m.rank.b <= h + 0.5, at + `the pill, Credits and the rank line are above the fold (${m.diff.b.toFixed(0)}, ${m.credits.b.toFixed(0)}, ${m.rank.b.toFixed(0)} <= ${h})`);
        t.equal(m.small, [], at + 'every Title button is 44 x 44 px or more');
        if (scale === 1 && (w === 1280 || w === 390 || w === 844 || w === 320)) await shot(t, `w6-s5-03-title-${w}x${h}`);
      }
      await t.game('applySettings', { textScale: 1 });
      await t.page.setViewportSize({ width: t.vp.width, height: t.vp.height });
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'the Title with its caption passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
    },
  },
];
