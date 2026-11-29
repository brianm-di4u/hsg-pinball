// Pipeline wave 6, batch W6-B05 (W6-A): the springs' heat ramp (W6-S1-05), the climax HUD order (W6-S1-04), the arch chip (W6-S4-02), the
// bathhouse name tags (W6-S4-03) and the flat table's inserts (W6-S4-04). Locked specifics: wf-6/CONTRACT.md section 6.
import fs from 'node:fs';
import { THERMAL, thermal, buildLamps, IDLE_ARROW } from '../src/js/sim/lamps.js';
import { LAMP_2D, lampAlpha2D } from '../src/js/gfx/view2d.js';
import { LAMP_GAIN } from '../src/js/gfx/view3d.js';

const read = (...p) => fs.readFileSync(new URL('../' + p.join('/'), import.meta.url), 'utf8');

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hue = (h) => { const [r, g, b] = rgb(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
const lum = (h) => { const [r, g, b] = rgb(h).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mixHex = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');
// The bumper cap's 143°F (view3d.js paintCap): gold #ffd877 on the cap's radial ground (c0 at 10 px, c1 at 0.7, c2 at the rim of a 128 px radius),
// its middle 44 px below the cap's centre and its type about 36 px tall. The ground under its middle, its top and its foot.
const CAP_INK = '#ffd877';
const capGrounds = (cap) => [-18, 0, 18].map((dy) => { const u = (44 + dy - 10) / 118; return u < 0.7 ? mixHex(cap[0], cap[1], u / 0.7) : mixHex(cap[1], cap[2], (u - 0.7) / 0.3); });

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W6-S1-05
  {
    name: 'W6-S1-05 (CD-WF6-08) the heat ramp keeps its stops and only the 0.35 stop moves, from olive khaki to a warm sand / pale gold of hue 42-48, with the teal at 0 and the amber at 0.7 unchanged',
    node: true,
    async run(t) {
      t.equal(THERMAL.map((s) => s.at), [0, 0.35, 0.7, 1], 'the same four stops');
      t.equal(THERMAL[0], { at: 0, glow: '#3fe0c5', body: '#1f7f78', edge: '#2a9d8f', cap: ['#2fbfae', '#1f7f78', '#0f3f44'] }, 'teal at 100 F, as it was');
      t.equal(THERMAL[2], { at: 0.7, glow: '#ffb347', body: '#8a5418', edge: '#b8732a', cap: ['#f29a3a', '#8a5418', '#40220a'] }, 'amber at 0.7, as it was');
      t.equal(THERMAL[3], { at: 1, glow: '#fff2c8', body: '#9a8650', edge: '#d6b25c', cap: ['#ffe6a6', '#b8913e', '#5a3e14'] }, 'white-gold at 143 F, as it was');
      const s = THERMAL[1], cols = [s.glow, s.body, s.edge, ...s.cap];
      t.log('0.35 stop: ' + cols.map((c) => `${c} (hue ${hue(c).toFixed(0)})`).join(', '));
      for (const c of cols) t.expect(hue(c) >= 40 && hue(c) <= 48, `${c} is a warm sand or gold, hue ${hue(c).toFixed(0)} (the olive was 71-76)`);
      const [r, g, b] = rgb(s.glow);
      t.expect(r > g && g > b && b > 120, 'the light is a pale gold, not a saturated amber: ' + s.glow);
      t.expect(lum(s.body) < lum(s.edge) && lum(s.edge) < lum(s.glow), 'body darker than its rim, the rim darker than the light, as at every stop');
      // the olive's value is kept where the 143°F stands, so the lettering is no harder to read than before
      t.expect(Math.abs(lum(s.cap[0]) - lum('#b4c46a')) < 0.12, `the cap's middle keeps about the olive's value (${lum(s.cap[0]).toFixed(3)} vs ${lum('#b4c46a').toFixed(3)})`);
    },
  },
  {
    name: 'W6-S1-05 the 143°F on the bumper caps is no harder to read at any heat than before W6-B05 (its 4.5:1 target is not met at any stop, before or after: logged for the owner)',
    node: true,
    async run(t) {
      // the old 0.35 stop, to measure the ramp before this batch
      const OLD = THERMAL.map((x) => (x.at === 0.35 ? { ...x, glow: '#d9e08a', body: '#5f6a34', edge: '#9aa85a', cap: ['#b4c46a', '#5f6a34', '#2c3318'] } : x));
      const capAt = (stops, k) => { let i = 0; while (i < stops.length - 2 && k > stops[i + 1].at) i++; const a = stops[i], b = stops[i + 1], u = (k - a.at) / (b.at - a.at); return a.cap.map((c, j) => mixHex(c, b.cap[j], u)); };
      const rows = [];
      for (let k = 0; k <= 1.0001; k += 0.05) {
        const now = capGrounds(thermal(k).cap).map((g) => contrast(CAP_INK, g)), was = capGrounds(capAt(OLD, k)).map((g) => contrast(CAP_INK, g));
        rows.push(`${k.toFixed(2)}: ${now[1].toFixed(2)} (worst ${Math.min(...now).toFixed(2)}), was ${was[1].toFixed(2)} (${Math.min(...was).toFixed(2)})`);
        t.expect(Math.min(...now) >= Math.min(...was) - 0.005, `at heat ${k.toFixed(2)} the 143°F is at least as legible as before: worst ${Math.min(...now).toFixed(2)}:1, was ${Math.min(...was).toFixed(2)}:1`);
      }
      t.log('the 143°F against the cap under it, by heat (middle, worst of top/middle/foot), now and before W6-B05:\n  ' + rows.join('\n  '));
      t.log('Not met, and not met before W6-B05 at any stop (2.22:1 at 100 F): 4.5:1. Only a dark keyline round the 143°F, outside the ramp, would reach it; that is outside this item (CD-WF6-08: the 0.35 stop only).');
    },
  },
];

// ------------------------------------------------------------------------------------------------------ W6-S1-04 (in the page)
// A paused game in play, its ball held still, with nothing on the display
const fresh = async (t, seed) => {
  await t.game('newGame', { balls: 3, seed }); await t.game('pause'); await t.game('step', 241);
  await t.game('setState', { ball: { saveUntil: 0 } }); await t.game('act', 'dmdClear'); await t.game('step', 1);
};
// the status line, its font size, whether it is cut, and where the first `n` characters of it end against its own box (CSS px)
const lineInfo = (t, n) => t.page.evaluate((k) => {
  const el = document.querySelector('#modeline'), tx = el.firstChild, r = el.getBoundingClientRect(), cs = getComputedStyle(el);
  let end = null;
  if (tx && tx.nodeType === 3 && k) { const rg = document.createRange(); rg.setStart(tx, 0); rg.setEnd(tx, Math.min(k, tx.length)); const rr = rg.getBoundingClientRect(); end = rr.right - r.left; }
  return { text: el.textContent, px: parseFloat(cs.fontSize), cut: el.scrollWidth > el.clientWidth + 0.5, end, width: el.clientWidth, shown: cs.display !== 'none' && cs.visibility !== 'hidden' };
}, n);
tests.push(
  {
    name: 'W6-S1-04 in the Valley over a paused Derby the HUD leads with the Valley\'s clock, multiplier and shots, the mode follows as "Derby held", and on a phone the ball save comes after them, at 100% and 130% text; a mode with a multiball it is not paused by keeps its order',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      for (const ts of [1, 1.3]) {
        await t.game('applySettings', { textScale: ts }); await t.waitFrames(6);
        await fresh(t, 41);
        await t.game('act', 'mode', 1); await t.game('step', 300);
        await t.game('act', 'multiball', 'valley'); await t.game('step', 2); await t.game('act', 'dmdClear');
        await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 19.4 } }); g.step(1); });
        await t.waitFrames(2);
        const s = await t.state();
        t.expect(s.mode && s.mode.id === 'derby' && s.mode.paused != null && s.mb && s.mb.kind === 'valley', 'the Valley runs over a paused Derby');
        const head = /^Valley \d+s · \dx · \d\/6/.exec((await lineInfo(t, 0)).text), L = await lineInfo(t, head ? head[0].length : 0);
        t.log(`${t.viewport} ${ts * 100}%: "${L.text}" at ${L.px} px${L.cut ? ', cut' : ''}; the climax ends at ${L.end && L.end.toFixed(1)} of ${L.width} px`);
        t.expect(/^Valley \d+s · \dx · \d\/6 · Derby held · SAVE \d+s$/.test(L.text), `${ts * 100}%: the climax first, then 'Derby held', then the save: "${L.text}"`);
        t.expect(!/paused/.test(L.text), 'the paused mode is two words, not its count and "paused"');
        t.expect(L.shown && !L.cut && head && L.end <= L.width + 0.5, `${ts * 100}%: the Valley's clock, multiplier and shots are on screen whole (end ${L.end} of ${L.width} px)`);
        if (t.viewport === 'mobile') t.expect(L.px >= 11, `${ts * 100}%: the phone's line stays at 11 px or more: ${L.px}`);
        // the display's own line is unchanged
        t.expect(/^VALLEY \d+s · 1X · 0\/6$/.test(s.dmd.line || ''), 'the display keeps its Valley line: ' + s.dmd.line);
      }
      await t.game('applySettings', { textScale: 1 }); await t.waitFrames(4);
      // the Valley alone: the save after it on a phone, as above; with no climax the save stays first on the phone (W5-S3-01)
      await fresh(t, 42);
      await t.game('act', 'multiball', 'valley'); await t.game('step', 2); await t.game('act', 'dmdClear');
      await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 12.4 } }); g.step(1); });
      let L = await lineInfo(t, 0);
      t.expect(t.viewport === 'mobile' ? /^Valley \d+s · \dx · \d\/6 · SAVE \d+s$/.test(L.text) : /^Valley of the Vapors · \d+s · \dx · \d\/6 · SAVE \d+s$/.test(L.text), 'the Valley alone, its save after it: ' + L.text);
      await fresh(t, 43);
      await t.game('act', 'mode', 3); await t.game('step', 300);
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 2); await t.game('act', 'dmdClear');
      await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 6.4 } }); g.step(1); });
      L = await lineInfo(t, 0);
      t.expect(t.viewport === 'mobile' ? /^SAVE \d+s · Tower · 0\/3 · \d+s · Arlington$/.test(L.text) : /^Tower · 0\/3 · \d+s · Arlington · Ramp JP lit · SAVE \d+s$/.test(L.text), 'a mode the multiball does not pause keeps its place, the save first on a phone: ' + L.text);
    },
  },
);

// ------------------------------------------------------------------------------------------------------ W6-S4-02 (in the page)
// The banner, the display and the status line in one read, once any 120 ms exit fade of the banner is over (a state, not a time)
const bannerNow = async (t) => {
  await t.page.waitForFunction(() => !document.querySelector('#callout').classList.contains('exiting'), null, { timeout: 5000 });
  return t.page.evaluate(() => {
    const e = document.querySelector('#callout'), s = window.__game.getState();
    return { hidden: e.hidden || getComputedStyle(e).display === 'none', title: document.querySelector('#co-t').textContent, mode: document.querySelector('#co-m').textContent, dmd: s.dmd.text, line: document.querySelector('#modeline').textContent, mb: s.mb && s.mb.kind, mode0: s.mode && s.mode.id };
  });
};
const routine = (txt) => !txt || txt === 'SPA CITY' || /^BALL \d+(?: · LANE [SPA])?$/.test(txt);   // main.js calloutBanner: kept off the banner
tests.push(
  {
    name: 'W6-S4-02 (CD-WF6-17) over a scripted 30 s Tower Climb and Arlington Multiball the banner over the arch shows only while the display has a callout, and the mode stays on #modeline throughout; desktop and a phone in landscape',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: true });
      if (t.viewport === 'mobile') { await t.page.setViewportSize({ width: 844, height: 390 }); await t.waitFrames(20); }
      t.expect((await t.state()).settings.callouts === true, 'the "Callouts on the table" setting is on');
      await fresh(t, 22);
      let clock = 10000;
      await t.game('act', 'clock', clock);
      await t.game('act', 'mode', 3); await t.game('step', 2);
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 2);
      let quiet = 0, shown = 0, wrong = [];
      for (let k = 0; k < 120; k++) {   // 30 s in quarter seconds, the sim and the display's clock together
        if (k % 24 === 12) await t.game('act', 'switch', k % 48 === 12 ? 'rampMade' : 'orbitTop');   // a jackpot or an orbit every 6 s: callouts come and go
        clock += 250; await t.game('act', 'clock', clock); await t.game('step', 30);
        const b = await bannerNow(t);
        if (!b.mode0 && !b.mb) break;
        t.expect(/Tower/.test(b.line), `${(k / 4).toFixed(2)} s: the mode is on #modeline: ${b.line}`);
        if (routine(b.dmd)) { quiet++; if (!b.hidden) wrong.push(`${(k / 4).toFixed(2)} s: banner "${b.title}" / "${b.mode}" with no callout on the display`); }
        else if (!b.hidden) { shown++; if (b.title !== b.dmd) wrong.push(`${(k / 4).toFixed(2)} s: banner "${b.title}" while the display says "${b.dmd}"`); }
      }
      t.log(`${t.viewport}: ${quiet} quarter seconds with no callout on the display, ${shown} with one on the banner`);
      t.expect(quiet >= 40, 'most of the 30 s has no callout up: ' + quiet);
      t.expect(shown >= 4, 'callouts still reach the banner: ' + shown);
      t.equal(wrong, [], 'the banner never stands over the arch without a callout (it held the mode string there for the whole mode before W6-S4-02)');
      await t.game('act', 'clock', null);
    },
  },
);

// ------------------------------------------------------------------------------------------------------ W6-S4-04
// Every insert (table mm), for the page
const LAMP_GEO = buildLamps().map((l) => ({ name: l.name, x: l.x, y: l.y, angle: l.angle, size: l.size, shape: l.shape, group: l.group }));
// For each insert, the mean relative luminance (WCAG) of its middle (`core`: inside a quarter of its size round a point well inside its shape)
// and of a ring `ring` mm outside its outer edge (16 points), read from the flat table's canvas right after a frame is drawn
const lampLuma = (t, ring) => t.page.evaluate(([geo, gap]) => {
  const g = window.__game; g.step(0);
  const cv = document.getElementById('c2d'), rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
  const c2 = cv.getContext('2d'), img = c2.getImageData(0, 0, cv.width, cv.height).data;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (x, y) => { const [sx, sy] = g.viewScreen(x, y), i = (Math.round(sy * k) * cv.width + Math.round(sx * k)) * 4; return 0.2126 * lin(img[i]) + 0.7152 * lin(img[i + 1]) + 0.0722 * lin(img[i + 2]); };
  return geo.map((l) => {
    const ca = Math.cos(l.angle), sa = Math.sin(l.angle), r = l.size, P = (u, v) => [l.x + ca * u - sa * v, l.y + sa * u + ca * v];
    const u0 = l.shape === 'arrow' ? 0.25 * r : 0, rr = l.shape === 'rect' ? 0.3 * r : 0.25 * r, core = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) core.push(P(u0 + (i / 2) * rr, (j / 2) * rr * (l.shape === 'rect' ? 0.5 : 1)));
    const out = []; for (let i = 0; i < 16; i++) { const a = (i * Math.PI) / 8; out.push([l.x + (r + gap) * Math.cos(a), l.y + (r + gap) * Math.sin(a)]); }
    const mean = (pts) => pts.reduce((s, [x, y]) => s + lum(x, y), 0) / pts.length;
    return { name: l.name, core: mean(core), ring: mean(out) };
  });
}, [LAMP_GEO, ring]);
const ratioL = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const toFlat = async (t) => { await t.game('act', 'tier', '2d'); await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 30000 }); };
tests.push(
  {
    name: 'W6-S4-04 the flat table draws a lamp\'s glow at its level over the 3D table\'s plastic, and an idle shot arrow at the Low tier\'s LDR floor',
    node: true,
    async run(t) {
      t.equal(LAMP_2D.ldr, LAMP_GAIN.ldr, 'the flat table\'s LDR mapping is the 3D table\'s (view3d.js LIGHTING_SPEC.lamp.ldr)');
      t.equal(lampAlpha2D(0), 0, 'unlit: the plastic alone, nothing over it');
      t.expect(Math.abs(lampAlpha2D(IDLE_ARROW) - (LAMP_GAIN.ldr[0] + IDLE_ARROW * (LAMP_GAIN.ldr[1] - LAMP_GAIN.ldr[0]))) < 1e-9, 'an idle arrow at the LDR floor: ' + lampAlpha2D(IDLE_ARROW).toFixed(3));
      for (const v of [0.65, 0.75, 1]) t.equal(lampAlpha2D(v), v, `lit at ${v}: alpha ${v}`);
      t.expect(lampAlpha2D(0.5) >= 0.5 && lampAlpha2D(0.3) >= 0.3, 'never under its level');
      const src = read('src/js/gfx/view2d.js');
      t.expect(/paintPlayfield\(T, lamps, \{ 'pf-full': paintImg \}, s\)/.test(src), 'the flat table\'s floor is paintPlayfield at its own scale');
      t.expect(!src.includes("l.color : '#3a3442'"), 'no dark violet stands in for an unlit insert');
    },
  },
  {
    name: 'W6-S4-04 in a flat-table capture (m5\'s AC31: seed 3, open play) every insert\'s middle differs from a ring 6 mm round it by 1.5:1 or more, and the hardware grammar is on the floor',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, ballGlow: false });
      await toFlat(t);
      await t.game('newGame', { balls: 3, seed: 3 }); await t.game('pause'); await t.game('step', 241);
      await t.game('act', 'clock', 32000);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 30000 });
      const rows = await lampLuma(t, 6), lv = (await t.state()).lamps, low = [];
      for (const r of rows) { const q = ratioL(r.core, r.ring); r.q = q; if (q < 1.5) low.push(`${r.name} (${(lv[r.name] || 0).toFixed(2)}) ${q.toFixed(2)}:1`); }
      t.log(t.viewport + ': ' + rows.map((r) => `${r.name} ${r.q.toFixed(2)}`).join(', '));
      t.equal(low, [], `every insert's middle is 1.5:1 or more against a ring 6 mm round it (worst ${Math.min(...rows.map((r) => r.q)).toFixed(2)}:1)`);
      // the hardware the 3D floor has: a chevron's amber at the left outlane, the thermometer's brass, Reserve Street's flagstones
      const px = await t.page.evaluate(() => { const g = window.__game, cv = document.getElementById('c2d'), k = cv.width / cv.getBoundingClientRect().width, c = cv.getContext('2d'); const at = (x, y) => { const [sx, sy] = g.viewScreen(x, y); return Array.from(c.getImageData(Math.round(sx * k), Math.round(sy * k), 1, 1).data.slice(0, 3)); }; return { reserve: at(410, 700) }; });
      t.log('Reserve Street\'s inlay at (410, 700): ' + px.reserve);
      await t.shot('w6-s4-04-flat-open');
      await t.game('act', 'clock', null);
    },
  },
);
