// Pipeline wave 1, batch W1-B05. W6-S5-01: what W1-B01 and W1-B03 left of reduced motion is the 3D table's: the steam and the lit windows
// stand still, and with the inserts (W1-B01) the whole table is one still picture, in both views.
// W6-S5-02: what W1-B02 left of the Launch button is a thumb's slop around it, and a phone-portrait button that grows with the text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'w1-b05');
const shot = async (t, name) => { fs.mkdirSync(path.join(SHOTS, t.viewport), { recursive: true }); await t.page.screenshot({ path: path.join(SHOTS, t.viewport, name + '.png') }); };
const system = (t, v) => t.page.emulateMedia({ reducedMotion: v });
const count = (list) => new Set(list).size;
const steam = async (t) => { const g = await t.game('glowInfo'); return { at: g.at, uploads: g.uploads, ...(await t.state()).gfx.steam }; };

// a game held still: one ball served, nothing moving but what the render clock moves; the clock starts past every effect of the game so far
const START = 500000;
async function stillGame(t, tier) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full' });
  await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 240);
  await t.game('act', 'tier', tier); await t.waitFrames(4);
  await t.game('act', 'clock', START);
  await t.waitFrames(2);
}
// what the table's own canvas shows at each moment, drawn and read in one go, so no frame of the page's comes between. The first drawing settles and is not kept.
const pictures = (t, sel, times) => t.page.evaluate(([q, ts]) => {
  const g = window.__game, out = [];
  for (const ms of [ts[0], ...ts]) { g.act('clock', ms); g.step(0); out.push(document.querySelector(q).toDataURL()); }
  return out.slice(1);
}, [sel, times]);
// the steam and the windows as they stand at each moment
const readings = (t, times) => t.page.evaluate((ts) => ts.map((ms) => { const g = window.__game; g.act('clock', ms); g.step(0); const s = g.glowInfo(); return { ...s, at: s.at.join() }; }), times);
const moments = (from) => [0, 70, 160, 290, 450, 700, 1100, 1900, 2600].map((ms) => from + ms);
const WINDOWS = ['row', 'tower', 'arlington'];

export const tests = [
  {
    name: 'W6-S5-01 the 3D table: steam and lit windows move in full motion; with Motion: Reduced or the system setting the whole table is one still picture',
    async run(t) {
      await stillGame(t, 'medium');
      await t.game('setState', { features: { springTemp: 143, boilUntil: 1e9, locks: 1, lockLit: true, towerLevel: 2 } });
      t.equal((await t.state()).view, '3d', 'the view');
      t.expect(count(await pictures(t, '#gl', moments(START + 10000))) >= 8, 'full motion: the picture changes from moment to moment');
      await t.game('applySettings', { motion: 'reduced' });
      t.equal(count(await pictures(t, '#gl', moments(START + 20000))), 1, 'Motion: Reduced: distinct pictures over 2.6 s');
      await t.game('act', 'lamps', 'multiball', 600);
      t.equal(count(await pictures(t, '#gl', moments(START + 30000))), 1, 'with a light show asked for');
      await t.game('act', 'mode', 3);
      t.equal(count(await pictures(t, '#gl', moments(START + 40000))), 1, 'in a mode');
      await t.game('applySettings', { motion: 'auto' }); await system(t, 'reduce');
      t.equal(count(await pictures(t, '#gl', moments(START + 50000))), 1, 'the system setting: the same');
      await shot(t, 'w6-s5-01-veil');
      await system(t, 'no-preference');
      t.expect(count(await pictures(t, '#gl', moments(START + 60000))) >= 8, 'and full motion again');
    },
  },
  {
    name: 'W6-S5-01 the 2D table: lamps move in full motion, and under reduced motion it is one still picture',
    async run(t) {
      await stillGame(t, '2d');
      t.equal((await t.state()).view, '2d', 'the view');
      await t.game('act', 'mode', 0); await t.game('act', 'lamps', 'multiball', 600);
      await t.waitFrames(4);
      t.expect(count(await pictures(t, '#c2d', moments(START + 10000))) > 1, 'full motion: the light show moves');
      await t.game('applySettings', { motion: 'reduced' });
      t.equal(count(await pictures(t, '#c2d', moments(START + 20000))), 1, 'Motion: Reduced: distinct pictures over 2.6 s');
    },
  },
  {
    name: 'W6-S5-01 under reduced motion the steam is laid out once and never sent to the GPU again; the windows hold their middle level; both start moving again',
    async run(t) {
      for (const tier of ['high', 'low']) {
        await stillGame(t, tier);
        await t.game('setState', { features: { springTemp: 120, boilUntil: 0, locks: 1, towerLevel: 1 } });
        const full = await readings(t, moments(START + 10000));
        t.expect(count(full.map((r) => r.at)) === full.length && full.every((r, i) => !i || r.uploads > full[i - 1].uploads), tier + ': full motion: the steam drifts and is sent every frame');
        for (const k of WINDOWS) {
          t.expect(full[0].windows[k].length > 0, tier + ': there are lit windows: ' + k);
          t.expect(count(full.map((r) => r.windows[k].join())) > 3, tier + ': full motion: they shimmer: ' + k);
        }
        await t.game('applySettings', { motion: 'reduced' });
        const calm = await readings(t, moments(START + 20000));
        t.equal([count(calm.map((r) => r.at)), count(calm.map((r) => r.uploads))], [1, 1], tier + ': reduced: places the steam took, and times it was sent');
        for (const k of WINDOWS) t.equal(count(calm.map((r) => r.windows[k].join())), 1, tier + ': reduced: levels the windows took: ' + k);
        // steady means at the middle of the shimmer, not at whatever it happened to be
        t.expect(calm[0].windows.row.every((v) => [1.5, 0.85, 0.9].some((b) => Math.abs(v - b * 0.88) < 1e-6)), tier + ': at their middle level: ' + calm[0].windows.row.join(' '));
        // and nothing the game does moves it: a bumper's puff, real frames going by, the springs warming
        await t.page.evaluate((ms) => { const g = window.__game; g.act('clock', ms); for (let i = 1; i < 4; i++) g.act('switch', 'bumper' + i); g.step(2); g.step(0); }, START + 30000);
        await t.waitFrames(12);
        let s = await steam(t);
        t.equal([s.at.join() === calm[0].at, s.uploads], [true, calm[0].uploads], tier + ': still after bumper hits and a dozen frames');
        const shown = s.shown;
        await t.game('setState', { features: { springTemp: 143, boilUntil: 1e9 } });
        await t.game('step', 0);
        s = await steam(t);
        t.expect(s.shown > shown && s.opacity > 0.1, tier + ': a boil still shows as more and thicker steam: ' + s.shown + ' after ' + shown);
        t.equal([s.at.join() === calm[0].at, s.uploads], [true, calm[0].uploads], tier + ': in the same places');
        await t.game('applySettings', { motion: 'full' });
        const again = await readings(t, moments(START + 40000));
        t.expect(count(again.map((r) => r.at)) === again.length && count(again.map((r) => r.windows.row.join())) > 3, tier + ': full motion again: both move');
        await t.game('applySettings', { motion: 'reduced' });
        const back = await readings(t, moments(START + 50000));
        t.expect(back.every((r) => r.at === calm[0].at) && count(back.map((r) => r.uploads)) === 1, tier + ': reduced again: the same veil');
      }
    },
  },
  {
    name: 'W6-S5-01 a page opened under the system setting has its veil from the first picture, spread over every spring',
    reducedMotion: true,
    async run(t) {
      await t.waitIdle(30000);
      await t.waitFrames(4);
      const s = await t.state();
      t.expect(s.reduced && s.resting && s.view === '3d', 'the title, its demo at rest, in 3D: ' + [s.reduced, s.resting, s.view].join());
      const first = await steam(t), springs = new Map();
      for (let i = 0; i < first.shown; i++) { const k = i % 5; springs.set(k, (springs.get(k) || []).concat([first.at.slice(i * 3, i * 3 + 3)])); }
      t.expect(first.uploads >= 1, 'the steam has been laid out and sent');
      const middle = [...springs.values()].map((c) => [0, 2].map((k) => c.reduce((n, p) => n + p[k], 0) / c.length));
      const apart = middle.flatMap((p, i) => middle.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
      t.expect(middle.length === 5 && Math.min(...apart) > 25, 'at five springs, apart (mm): ' + apart.map(Math.round).join(' '));
      for (const c of springs.values()) {
        const y = c.map((p) => p[1]);
        t.expect(Math.max(...y) - Math.min(...y) >= 20, 'each spring has steam lower and higher: ' + y.join(' '));
      }
      await t.game('newGame', { seed: 5 }); await t.waitFrames(20);
      const then = await steam(t);
      t.equal([then.at.join() === first.at.join(), then.uploads], [true, first.uploads], 'and in a game it is the same veil, not sent again');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S5-02
  {
    name: 'W6-S5-02 a thumb that drifts up to 20 px past any edge of Launch still holds the pull, and further lets it go without firing',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const cdp = await t.page.context().newCDPSession(t.page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 34, left: 0 } });   // a home indicator: room under the button for a thumb to drift into
      await t.page.evaluate(() => { window.addEventListener('pointermove', (e) => { window.__at = [Math.round(e.clientX), Math.round(e.clientY)].join(); }, true); });
      const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1], id: 5 }] : [] });
      const move = async (p) => { await touch('touchMove', p); await t.page.waitForFunction((want) => window.__at === want, p.join(), { timeout: 5000 }); };
      const plunger = () => t.page.evaluate(() => { const g = window.__game; g.step(6); const s = g.getState(); return { holding: s.physics.plunger.holding, pull: s.physics.plunger.pull, lane: s.physics.balls.some((b) => !b.held && b.x > 480 && b.y < 150) }; });
      const drift = (b, d) => ({ left: [b.l - d, b.cy], right: [b.r + d, b.cy], top: [b.cx, b.t - d], bottom: [b.cx, b.b + d] });
      for (const side of ['left', 'right', 'top', 'bottom']) {
        await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 60);
        await t.waitFrames(3);
        const b = await t.page.evaluate(() => { const r = document.querySelector('#b-launch').getBoundingClientRect(); return { l: Math.ceil(r.left), r: Math.floor(r.right), t: Math.ceil(r.top), b: Math.floor(r.bottom), cx: Math.round((r.left + r.right) / 2), cy: Math.round((r.top + r.bottom) / 2), vw: innerWidth, vh: innerHeight }; });
        const far = drift(b, 24)[side];
        t.expect(far[0] > 0 && far[0] < b.vw && far[1] > 0 && far[1] < b.vh, side + ': 24 px past it is still on the screen: ' + far.join());
        await touch('touchStart', [b.cx, b.cy]);
        const p0 = await plunger();
        t.expect(p0.holding, side + ': the thumb pulls');
        await move(drift(b, 17)[side]);
        const p1 = await plunger();
        t.expect(p1.holding && p1.pull > p0.pull, side + ': 17 px past the edge it still pulls: ' + JSON.stringify(p1));
        await move(far);
        const p2 = await plunger();
        t.expect(!p2.holding && p2.lane, side + ': 24 px past the edge it has let go: ' + JSON.stringify(p2));
        await touch('touchEnd');
        await t.game('step', 120);
        t.expect((await plunger()).lane, side + ': and lifting there does not fire the ball');
      }
      // lifted while it has drifted, it fires
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 60);
      const b = await t.page.evaluate(() => { const r = document.querySelector('#b-launch').getBoundingClientRect(); return { l: Math.ceil(r.left), cx: Math.round((r.left + r.right) / 2), cy: Math.round((r.top + r.bottom) / 2) }; });
      await touch('touchStart', [b.cx, b.cy]);
      await t.game('step', 60);
      await move([b.l - 15, b.cy]);
      t.expect((await plunger()).holding, 'held 15 px past the edge');
      await touch('touchEnd');
      await t.page.waitForFunction(() => !window.__game.getState().physics.plunger.holding, null, { timeout: 5000 });
      await t.game('step', 60);
      t.expect(!(await plunger()).lane, 'lifting there fires the ball out of the lane');
    },
  },
  {
    name: 'W6-S5-02 a held mouse keeps its pull up to 20 px past Launch too',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 60);
      await t.waitFrames(3);
      const b = await t.page.evaluate(() => { const r = document.querySelector('#b-launch').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
      const holding = () => t.page.evaluate(() => { window.__game.step(4); return window.__game.getState().physics.plunger.holding; });
      await t.page.mouse.move((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); await t.page.mouse.down();
      t.expect(await holding(), 'the press pulls');
      await t.page.mouse.move((b[0] + b[2]) / 2, b[1] - 16);
      t.expect(await holding(), '16 px above the button it still pulls');
      await t.page.mouse.move((b[0] + b[2]) / 2, b[1] - 25);
      t.expect(!(await holding()), '25 px above it has let go');
      await t.page.mouse.up();
    },
  },
  {
    name: 'W6-S5-02 on a phone in portrait Launch grows with the text: its label, skill marks and pull stay whole and apart at 100, 115 and 130%',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 60);
      const sizes = [];
      for (const [w, h] of [[320, 568], [390, 844], [820, 1180]]) {
        await t.page.setViewportSize({ width: w, height: h });
        const high = [];
        for (const scale of [1, 1.15, 1.3]) {
          await t.game('applySettings', { textScale: scale });
          await t.waitFrames(4);
          const at = w + 'x' + h + ' at ' + Math.round(scale * 100) + '%: ';
          const m = await t.page.evaluate(() => {
            const e = document.querySelector('#b-launch'), q = (n) => { const b = n.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
            const text = (n) => { const g = document.createRange(); g.selectNodeContents(n); return q(g); };
            document.querySelector('#power').style.setProperty('--p', 1);
            const g = window.__game, tb = document.querySelector('#table').getBoundingClientRect(), lane = g.getState().physics.balls[0];
            const out = { btn: q(e), vis: getComputedStyle(e).visibility, lbl: text(e.querySelector('.lbl')), lblPx: parseFloat(getComputedStyle(e.querySelector('.lbl')).fontSize), power: q(e.querySelector('#power')), marks: [...e.querySelectorAll('#skill i')].map((n) => ({ ...q(n), text: text(n), px: parseFloat(getComputedStyle(n).fontSize) })), over: [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight], ball: tb.left + g.viewScreen(lane.x - 13.5, lane.y)[0], vw: innerWidth, vh: innerHeight };
            document.querySelector('#power').style.setProperty('--p', 0);
            return out;
          });
          const b = m.btn, row = m.marks[0];
          t.equal(m.vis, 'visible', at + 'Launch');
          t.expect(m.lblPx >= 16 * scale - 0.1 && m.marks.every((k) => k.px >= 9 * scale - 0.1), at + 'the label and the marks follow the text size: ' + m.lblPx + ', ' + row.px);
          t.expect(m.lbl.l >= b.l + 4 && m.lbl.r <= b.r - 4 && m.lbl.t >= b.t && m.over.every((v) => v <= 1), at + 'the label is whole: ' + JSON.stringify([m.lbl, b, m.over]));
          t.expect(Math.abs((m.lbl.l + m.lbl.r) / 2 - (b.l + b.r) / 2) <= 1, at + 'and centred');
          t.expect(m.lbl.b <= row.t + 0.5, at + 'and above the marks: ' + m.lbl.b + ' and ' + row.t);
          t.expect(m.marks.every((k) => k.text.l >= k.l - 0.5 && k.text.r <= k.r + 0.5 && k.text.t >= k.t - 2 && k.b <= m.power.t + 0.5), at + 'each mark has its letter, above the pull: ' + JSON.stringify([m.marks, m.power]));
          t.expect(m.power.b <= b.b && m.power.h >= 4, at + 'the pull shows along the bottom');
          // the marks stand at their place along the full pull (W4-S2-04 shifted lane A from [0.12, 0.26] to [0.14, 0.28] clear of 4 mm TAP_PULL)
          [[0.46, 0.6], [0.3, 0.43], [0.14, 0.28]].forEach(([lo, hi], i) => { const k = m.marks[i], x = (v) => m.power.l + v * m.power.w; t.expect(Math.abs(k.l - x(lo)) <= 1 && Math.abs(k.r - x(hi)) <= 1, at + 'mark ' + i + ' stands where that pull reaches: ' + [k.l, k.r, x(lo), x(hi)].join(' ')); });
          t.expect(b.w >= 44 && b.h >= 44 && b.l >= 0 && b.r <= m.vw && b.b <= m.vh - 5, at + 'the button is a full target on the screen');
          if (w === 390) t.expect(b.r < m.ball, at + 'clear of the ball in the shooter lane: ' + b.r + ' and ' + m.ball);
          t.expect(b.l > m.vw * 0.45 && b.t > m.vh * 0.8, at + 'and in its corner');
          high.push(+b.h.toFixed(1));
          if (w < 800) await shot(t, 'w6-s5-02-launch-' + w + '-' + Math.round(scale * 100));
        }
        t.expect(Math.abs(high[0] - 46) <= 1 && high[2] > high[0] + 3 && high[2] <= 54, w + 'x' + h + ': 46 px high as it was, and as much taller as the text needs: ' + high.join(', '));
        sizes.push(w + ': ' + high.join('/'));
      }
      t.log('height of Launch at 100/115/130%: ' + sizes.join(' · '));
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
];
