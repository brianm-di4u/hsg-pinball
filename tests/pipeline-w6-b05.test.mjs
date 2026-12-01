// Pipeline wave 6, batch W6-B05 (W6-A): the springs' heat ramp (W6-S1-05), the climax HUD order (W6-S1-04), the arch chip (W6-S4-02), the
// bathhouse name tags (W6-S4-03) and the flat table's inserts (W6-S4-04). Locked specifics: wf-6/CONTRACT.md section 6.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { THERMAL, thermal, buildLamps, IDLE_ARROW, rowLiveMask } from '../src/js/sim/lamps.js';
import { LAMP_2D, lampAlpha2D, PLASTIC_2D, plasticShade, litAlpha2D, compositeRGB } from '../src/js/gfx/view2d.js';
import { LAMP_GAIN, NAME_FLASH } from '../src/js/gfx/view3d.js';
import { NAME_TAG, TAG_BANDS, nameTagLayout, nameFlashAt, allLabels, LABEL_MIN_PX, BATH_MAX_SCALE } from '../src/js/sim/labels.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES, CX } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, api, MODES } from '../src/js/sim/rules.js';

const read = (...p) => fs.readFileSync(new URL('../' + p.join('/'), import.meta.url), 'utf8');

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hue = (h) => { const [r, g, b] = rgb(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
const lum = (h) => { const [r, g, b] = rgb(h).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const contrastL = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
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
        t.expect(/^VALLEY \d+s · 1X · 0\/6$|^DERBY PAUSED · /.test(s.dmd.line || ''), 'the display keeps its own lines, taking turns as before (W1-S2-02): ' + s.dmd.line);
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
      await t.game('act', 'multiball', 'arlington'); await t.game('step', 240);
      // every ball held still where it is, so the multiball runs the whole 30 s and nothing drains
      await t.page.evaluate(() => { const g = window.__game, p = g.getState().physics; g.setState({ physics: { ...p, balls: p.balls.map((b) => ({ ...b, vx: 0, vy: 0, held: b.held || { sw: -2, since: 0 } })) } }); g.step(1); });
      let quiet = 0, shown = 0, n = 0, wrong = [];
      const texts = {};
      for (let k = 0; k < 120; k++) {   // 30 s in quarter seconds, the sim and the display's clock together
        if (k === 40 || k === 80) await t.game('act', 'switch', k === 40 ? 'rampMade' : 'orbitTop');   // a jackpot, then an orbit: callouts come and go
        clock += 250; await t.game('act', 'clock', clock); await t.game('step', 30);
        const b = await bannerNow(t);
        if (!b.mode0 && !b.mb) break;
        n++; texts[b.dmd || '-'] = (texts[b.dmd || '-'] || 0) + 1;
        t.expect(/Tower/.test(b.line), `${(k / 4).toFixed(2)} s: the mode is on #modeline: ${b.line}`);
        if (routine(b.dmd)) { quiet++; if (!b.hidden) wrong.push(`${(k / 4).toFixed(2)} s: banner "${b.title}" / "${b.mode}" with no callout on the display`); }
        else if (!b.hidden) { shown++; if (b.title !== b.dmd) wrong.push(`${(k / 4).toFixed(2)} s: banner "${b.title}" while the display says "${b.dmd}"`); }
      }
      t.log(`${t.viewport}: ${n} quarter seconds read, ${quiet} with no callout on the display, ${shown} with one on the banner; the display's callouts: ${JSON.stringify(texts)}`);
      t.expect(n === 120, 'the mode and the multiball ran the whole 30 s: ' + n / 4 + ' s');
      t.expect(quiet >= 40, 'much of the 30 s has no callout up: ' + quiet);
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
    name: "W6-S4-04 an unlit insert's plastic on the flat table keeps the 3D floor's 0.28 where it already stands 1.6:1 from its surround, else the least change, darker on a light floor and lighter on a dark one, the Row no lighter than 0.42",
    node: true,
    async run(t) {
      const lumOf = (hex, f) => { const [r, g, b] = rgb(hex).map((c) => { c = (c * f) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      t.equal(plasticShade('#4fc3ff', 0.2), PLASTIC_2D.base, 'a blue arrow on a light floor, already 3:1 apart, keeps 0.28');
      const onLight = plasticShade('#c48cff', 0.06), onDark = plasticShade('#4fc3ff', 0.03);
      t.expect(onLight < PLASTIC_2D.base && contrastL(lumOf('#c48cff', onLight), 0.06) >= PLASTIC_2D.want, 'a mode insert 1.4:1 from a lighter floor is made darker, to 1.6:1: ' + onLight.toFixed(3));
      t.expect(onDark > PLASTIC_2D.base && contrastL(lumOf('#4fc3ff', onDark), 0.03) >= PLASTIC_2D.want, 'an arrow on a floor as dark as it is made lighter, to 1.6:1: ' + onDark.toFixed(3));
      t.expect(onDark - PLASTIC_2D.base < 0.25 && contrastL(lumOf('#4fc3ff', onDark - 0.02), 0.03) < PLASTIC_2D.want, 'and no lighter than it needs: ' + onDark.toFixed(3));
      t.expect(plasticShade('#ffcf8a', 0.09, PLASTIC_2D.row) <= PLASTIC_2D.row, 'a Row house is never lighter than ' + PLASTIC_2D.row);
    },
  },
  {
    name: 'W6-S4-04 (wave-6 follow-up) the strength of a lit insert inside its own range of too little contrast is drawn at the passing strength over it, or under it only where full strength does not pass; outside the range, or with none, it is unchanged',
    node: true,
    async run(t) {
      t.equal(litAlpha2D(0.254, null), 0.254, 'no range: unchanged');
      t.equal(litAlpha2D(0.9, [0.24, 0.84]), 0.9, 'above the range: unchanged');
      t.equal(litAlpha2D(0.2, [0.24, 0.84]), 0.2, 'under it: unchanged');
      t.equal(litAlpha2D(0.24, [0.24, 0.84]), 0.24, 'at its passing edge: unchanged');
      t.equal(litAlpha2D(0.3, [0.24, 0.84]), 0.84, 'the low of a slow blink inside it goes up to the passing strength over it, never under its level');
      t.equal(litAlpha2D(0.6, [0.1, 0.76]), 0.76, 'a level held inside it goes up to the passing strength over it');
      t.equal(litAlpha2D(0.3, [0, 0.62]), 0.62, 'with only unlit under it, it goes up');
      t.equal(litAlpha2D(0.9, [0.28, 2]), 0.28, 'with no passing strength over it, it goes down');
      t.equal(litAlpha2D(0.5, [0, 2]), 0.5, 'with neither, unchanged');
      t.equal(litAlpha2D(0, [0, 0.62]), 0, 'unlit stays unlit');
    },
  },
  {
    name: 'post-wave-6 H1 (ruling 94) a lit range is worked out, not drawn and read back: compositeRGB lays a colour over the floor at its strength, then the layer over it at its alpha, each rounded to 8 bits as the canvas stores it',
    node: true,
    async run(t) {
      const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const ov = new Uint8ClampedArray([255, 255, 255, 0, 250, 240, 200, 128]);
      t.expect(Math.abs(compositeRGB([100, 120, 140], null, 0, [255, 0, 0], 0) - lum([100, 120, 140])) < 1e-12, 'nothing laid over: the floor');
      t.expect(Math.abs(compositeRGB([100, 120, 140], null, 0, [255, 0, 0], 0.5) - lum([178, 60, 70])) < 1e-12, 'red at 0.5 over (100, 120, 140): (178, 60, 70)');
      t.expect(Math.abs(compositeRGB([100, 120, 140], ov, 0, [255, 0, 0], 0.5) - lum([178, 60, 70])) < 1e-12, 'a clear layer changes nothing');
      const k = 128 / 255, lamp = [Math.round(255 * 0.25 + 30 * 0.75), Math.round(30 * 0.75), Math.round(30 * 0.75)], mixed = [250, 240, 200].map((o, i) => Math.round(o * k + lamp[i] * (1 - k)));
      t.expect(Math.abs(compositeRGB([30, 30, 30], ov, 4, [255, 0, 0], 0.25) - lum(mixed)) < 1e-12, 'the layer goes over the lamp at its own alpha: ' + mixed);
    },
  },
  {
    name: 'W6-S4-04 in a flat-table capture (the capture of m5 AC31: seed 3) every insert, lit or unlit, differs from a ring 6 mm round it by 1.5:1 or more, at every 50 ms of a second of the blinks, in open play and in Raid, Tower and Derby',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, ballGlow: false });
      await toFlat(t);
      // post-wave-6 H1 (ruling 94): every 50 ms from 32 s to 33 s (it read 32 s and 32.5 s only, and mode0 read 1.48:1 at 32.1 s on a phone), in open play
      // and in three modes (tower0 read 1.49:1 in a mode, the idle Vapors arrow 1.43:1 on a phone). The 1.5:1 bar and the 6 mm reading are unchanged.
      // The multiballs' darkened lower field is the owner's question (ruling 94) and is not held here.
      for (const [label, mode] of [['open', null], ['raid', 2], ['tower', 3], ['derby', 1]]) {
        await t.game('newGame', { balls: 3, seed: 3 }); await t.game('pause'); await t.game('step', 241);
        await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 30000 });
        if (mode !== null) { await t.game('act', 'mode', mode); await t.game('step', 30); }
        else t.log(t.viewport + ': the plastics set lighter or darker than 0.28: ' + JSON.stringify(Object.fromEntries(Object.entries(await t.game('plasticInfo') || {}).filter(([, f]) => f !== 0.28).map(([n, f]) => [n, +f.toFixed(3)]))));
        const low = new Map(), lit = new Map();
        let worst = 9;
        for (let ms = 32000; ms < 33000; ms += 50) {
          await t.game('act', 'clock', ms);
          // wave-6 follow-up (verifier 2, item 4): every lamp is held, lit or not, as before f2aab92 (CONTRACT section 6: "Every lamp reaches at least 1.5:1")
          const rows = await lampLuma(t, 6), lv = (await t.state()).lamps;
          for (const r of rows) {
            const v = lv[r.name] || 0, q = ratioL(r.core, r.ring);
            worst = Math.min(worst, q);
            if (q < 1.5 && !(low.get(r.name)?.q <= q)) low.set(r.name, { q, v, ms });
            if (v > 0 && !(lit.get(r.name)?.q <= q)) lit.set(r.name, { q, v, ms });
          }
        }
        const fmt = (m) => [...m].map(([n, r]) => `${n} (${r.v.toFixed(2)} at ${r.ms} ms) ${r.q.toFixed(2)}:1`);
        t.log(`${t.viewport}, ${label}: each lit insert at its worst phase: ` + fmt(lit).join(', '));
        t.equal(fmt(low), [], `${label}: every insert's middle is 1.5:1 or more against a ring 6 mm round it at every phase (worst ${worst.toFixed(2)}:1)`);
        if (label === 'open') { await t.game('act', 'clock', 32000); await t.shot('w6-s4-04-flat-open'); }
      }
      // the hardware the 3D floor has: a chevron's amber at the left outlane, the thermometer's brass, Reserve Street's flagstones
      const px = await t.page.evaluate(() => { const g = window.__game, cv = document.getElementById('c2d'), k = cv.width / cv.getBoundingClientRect().width, c = cv.getContext('2d'); const at = (x, y) => { const [sx, sy] = g.viewScreen(x, y); return Array.from(c.getImageData(Math.round(sx * k), Math.round(sy * k), 1, 1).data.slice(0, 3)); }; return { reserve: at(410, 700) }; });
      t.log('Reserve Street\'s inlay at (410, 700): ' + px.reserve);
      await t.game('act', 'clock', null);
    },
  },
);

// ------------------------------------------------------------------------------------------------------ W6-S4-03
const T5 = compileTable(spec);
const MODE5 = Object.fromEntries(MODES.map((m, i) => [m.id, i]));
function inPlay5(seed) {
  const G = createGame(T5, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  return G;
}
const bits = (m) => BATHHOUSES.map((_, i) => i).filter((i) => (m >> i) & 1);
// a tag's [width, height] in mm as check-layout takes it, at k CSS px per mm (W7-B02, W6-S4-01: the tag's own plaque, NAME_TAG.k type sizes tall;
// it was the flash's 128/84)
const tagSize = (k) => (i) => [((BATHHOUSES[i].length * 0.75 + (2 * Math.round(NAME_TAG.pad * 84) + 12) / 84) * NAME_TAG.px) / k, (NAME_TAG.px * NAME_TAG.k) / k];
tests.push(
  {
    name: 'W6-S4-03 the name tags and the hit flash share their banks\' places (labels.js TAG_BANDS, W6-S4-01) and the tags\' type is LABEL_MIN_PX or more; the printed micro-plates are unchanged',
    node: true,
    async run(t) {
      // W7-B02 (ruling 39): this held NAME_TAG's at/clear/edge/lift equal to NAME_FLASH's. W6-S4-01 moved both off the anchor that put them in the
      // orbit lane: the tags and the flash now take one band per bank (TAG_BANDS), so the flash is held inside its tags' band for every house
      for (let i = 0; i < 8; i++) for (const w of [40, 120, 400]) {
        const B = TAG_BANDS[i < 4 ? 0 : 1], at = nameFlashAt(i, w), [x0, x1] = B.flashX || B.x;
        t.expect(at.y === B.flash && at.x - (w * at.s) / 2 >= x0 - 1e-9 && at.x + (w * at.s) / 2 <= x1 + 1e-9 && x0 >= B.x[0] && (i < 4 ? x1 <= CX - 30 : x1 <= B.x[1]), `${BATHHOUSES[i]}, ${w} mm: the flash stands inside its bank's band, clear of the middle (${JSON.stringify(at)})`);
      }
      t.equal(NAME_FLASH.lift >= NAME_TAG.lift, true, 'the flash floats over the tags');
      t.expect(NAME_TAG.px >= LABEL_MIN_PX, `type ${NAME_TAG.px} px, ${LABEL_MIN_PX} at least`);
      const plates = allLabels(buildLamps()).filter((l) => BATHHOUSES.map((b) => b.toUpperCase()).includes(l.text));
      t.equal(plates.map((l) => [l.text, l.size, l.maxW, l.cap, l.plate, l.color]), BATHHOUSES.map((b) => [b.toUpperCase(), 4.6, 22.5, BATH_MAX_SCALE, true, '#f4ecd8']), 'the eight printed name plates are as they were (OQ-WF7-W2-02 leaves retiring them to the owner)');
      t.equal(BATH_MAX_SCALE, 1.2, 'and they grow no more than before (CD-WF6-12: the bank is not enlarged)');
    },
  },
  {
    name: 'W6-S4-03 rowLiveMask names the live Row targets: Soak\'s pair, the Raid\'s lit targets in Phase 1, a Grand Soak\'s houses not yet had and the Valley\'s houses not yet hit; none in open play, in a paused mode or off the table',
    node: true,
    async run(t) {
      let G = inPlay5(4);
      t.equal(rowLiveMask(G), 0, 'none in open play');
      api.startMode(G, MODE5.raid); const lit = [...G.mode.lit].sort((a, b) => a - b);
      t.equal(bits(rowLiveMask(G)), lit, 'the Raid\'s lit targets: ' + lit);
      G = inPlay5(5); api.startMode(G, MODE5.soak);
      t.equal(bits(rowLiveMask(G)), [...G.mode.lit].sort((a, b) => a - b), 'Soak\'s pair');
      G = inPlay5(6); G.f.row = [1, 0, 0, 1, 0, 0, 0, 0]; api.startGrandSoak(G); G.mb.hit[2] = 1;
      t.equal(bits(rowLiveMask(G)), [0, 1, 3, 4, 5, 6, 7], 'Grand Soak: every house it has not had');
      G = inPlay5(7); api.startMode(G, MODE5.derby); G.f.row = [1, 0, 0, 1, 0, 0, 1, 0]; api.startValley(G);
      t.equal(bits(rowLiveMask(G)), [1, 2, 4, 5, 7], 'the Valley over a paused Derby: the houses not yet hit');
      G.scene = 'attract';
      t.equal(rowLiveMask(G), 0, 'nothing off the table');
    },
  },
  {
    name: 'W6-S4-03 nameTagLayout puts a bank\'s live tags in Row order inside its band, clear of the middle, rows from the top of the band down (W6-S4-01, W6-S4-08: top to bottom, left to right reads the bank\'s order); all eight fit and never overlap',
    node: true,
    async run(t) {
      // W7-B02 (ruling 39): 'inside its side' was NAME_TAG.edge/clear and the rows ran from the flash's line away from the bank (up the table on the
      // left, which read MAURICE FORDYCE over SUPERIOR HALE); now each tag is held inside its bank's band, clear of the middle as before, and in
      // reading order: a later house of a bank is never on a higher row, and on the same row it is further right
      for (const k of [0.6, 0.72]) {
        const L = nameTagLayout(0xff, tagSize(k));
        t.equal(L.map((q) => q.i), [0, 1, 2, 3, 4, 5, 6, 7], `${k} px/mm: all eight, in Row order`);
        for (const q of L) {
          const left = q.i < 4, B = TAG_BANDS[left ? 0 : 1], x0 = q.x - q.w / 2, x1 = q.x + q.w / 2, y0 = q.y - q.h / 2, y1 = q.y + q.h / 2;
          t.expect(x0 >= (B.hot && y1 > B.hot[0] ? B.hot[1] : B.x[0]) - 1e-6 && x1 <= B.x[1] + 1e-6 && y0 >= B.y[0] - 1e-6 && y1 <= B.y[1] + 1e-6, `${k}: ${BATHHOUSES[q.i]} inside its band (${x0.toFixed(1)}-${x1.toFixed(1)}, ${y0.toFixed(1)}-${y1.toFixed(1)})`);
          t.expect(left ? x1 <= CX - 42.5 : x0 >= CX + 50, `${k}: ${BATHHOUSES[q.i]} clear of the middle (left of the Arlington's model, seen from x 211; ${x0.toFixed(1)}-${x1.toFixed(1)})`);
          t.expect(q.px >= LABEL_MIN_PX, `${k}: ${BATHHOUSES[q.i]} type ${q.px} px`);
        }
        for (const a of L) for (const b of L) if (a.i < b.i && (a.i < 4) === (b.i < 4)) t.expect(b.y < a.y - 1e-6 || (Math.abs(b.y - a.y) < 1e-6 && b.x > a.x), `${k}: ${BATHHOUSES[b.i]} reads after ${BATHHOUSES[a.i]}`);
        for (const a of L) for (const b of L) if (a.i < b.i) t.expect(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 1e-6 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 1e-6, `${k}: ${BATHHOUSES[a.i]} and ${BATHHOUSES[b.i]} apart`);
        t.log(`${k} px/mm: ` + L.map((q) => `${BATHHOUSES[q.i]} (${q.x.toFixed(0)}, ${q.y.toFixed(0)}) ${q.w.toFixed(0)}x${q.h.toFixed(0)} mm`).join(', '));
      }
      const one = nameTagLayout(1 << 6, tagSize(0.7));
      t.equal([one.length, +(one[0].y + one[0].h / 2).toFixed(6)], [1, TAG_BANDS[1].y[1]], 'a single live house stands at the top of its band (W7-B02: on the flash\'s line before)');
    },
  },
  {
    name: 'W6-S4-03 check-layout holds the name tags at 9 px or more on a 390x844 phone and a 1280x800 desktop, 3D and flat, clear of the Arlington, its lock and Reserve Street',
    node: true,
    async run(t) {
      const r = spawnSync(process.execPath, ['tools/check-layout.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
      t.equal(r.status, 0, 'check-layout passes: ' + (r.stdout || '').trim().split('\n').slice(-3).join(' | '));
      t.expect(/name tags on a phone and a desktop, 3D and flat, at 9 px or more/.test(r.stdout), 'and checks the tags');
    },
  },
);

// the tags in the page, and the boxes they keep off (CSS px): on the 3D table nameInfo's, on the flat table the same table-mm boxes on its canvas
const tagsNow = (t) => t.page.evaluate(() => {
  const g = window.__game; g.step(0);
  const info = g.tagInfo(), s = g.getState();
  let clear = info && info.clear;
  if (info && !clear) { const box = (x0, y0, x1, y1) => { const a = g.viewScreen(x0, y1), b = g.viewScreen(x1, y0); return [a[0], a[1], b[0], b[1]]; }; clear = { arlington: box(213, 746, 272, 800), lock: box(224, 600, 262, 662), reserve: box(383, 683, 428, 762) }; }
  return { ...info, clear, view: s.view, mode: s.mode, mb: s.mb && s.mb.kind };
});
const meets = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const checkTags = (t, tag, info, want) => {
  t.equal(info.tags.map((q) => q.i), want, `${tag}: a tag for each live house (${want.map((i) => BATHHOUSES[i]).join(', ') || 'none'})`);
  for (const q of info.tags) {
    t.expect(q.visible && q.px >= 9, `${tag}: ${q.name} is drawn with ${q.px} px type (9 at least)`);
    for (const [what, b] of Object.entries(info.clear)) if (b) t.expect(!meets(q.rect, b), `${tag}: ${q.name} keeps off ${what}`);
  }
  for (const a of info.tags) for (const b of info.tags) if (a.i < b.i) t.expect(!meets(a.rect, b.rect), `${tag}: ${a.name} and ${b.name} do not overlap`);
};
tests.push(
  {
    name: 'W6-S4-03 in 3D and on the flat table the live houses carry name tags of 9 px or more, clear of the Arlington, its lock, Reserve Street and each other, steady while they stay live and under reduced motion: the Raid, Soak, Grand Soak and the Valley; none in open play',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });
      const screens = JSON.parse(read('tools/check-layout.mjs').match(/TAG_SCREENS = (\{[^}]+\})/)[1].replace(/'/g, '"'));
      for (const tier of ['3d', '2d']) {
        if (tier === '2d') await toFlat(t);
        else if ((await t.state()).view !== '3d') { t.log('no 3D view here'); continue; }
        await fresh(t, 4);
        let info = await tagsNow(t);
        t.equal(info.tags, [], tier + ': no tag in open play');
        const cv = info.canvas, want = screens[t.viewport === 'mobile' ? 'phone 390x844' : 'desktop 1280x800'];
        t.expect(Math.abs(cv[0] - want[0]) <= 12 && Math.abs(cv[1] - want[1]) <= 12, `${tier}: the table canvas is ${cv.map(Math.round)} CSS px, as check-layout takes it (${want})`);
        // the Raid's lit targets, at two moments of the blink and under reduced motion: the tags do not move
        await t.game('act', 'mode', 2); await t.game('step', 300); await t.game('act', 'dmdClear');
        await t.game('act', 'clock', 32000);
        let s = await t.state(); info = await tagsNow(t);
        checkTags(t, tier + ' Raid', info, [...s.mode.lit].sort((a, b) => a - b));
        t.log(`${t.viewport} ${tier}: ` + info.tags.map((q) => `${q.name} ${q.px} px at (${q.x}, ${q.y}) ${q.rect.map(Math.round)}`).join('; '));
        await t.game('act', 'clock', 32167); const later = await tagsNow(t);
        await t.game('applySettings', { motion: 'reduced' }); await t.waitFrames(2); const calm = await tagsNow(t);
        await t.game('applySettings', { motion: 'full' }); await t.waitFrames(2);
        t.equal([later.tags.map((q) => q.rect), calm.tags.map((q) => q.rect)], [info.tags.map((q) => q.rect), info.tags.map((q) => q.rect)], tier + ': steady through the blink and the same under reduced motion');
        await t.shot('w6-s4-03-tags-raid-' + tier);
        // a target made loses its tag at once
        await t.game('act', 'switch', 'bh' + BATHHOUSES[s.mode.lit[0]]); await t.game('step', 2);
        s = await t.state(); info = await tagsNow(t);
        t.equal(info.tags.map((q) => q.i), [...s.mode.lit].sort((a, b) => a - b), tier + ': a made target loses its tag');
        await t.game('act', 'endMode', false); await t.game('step', 2);
        t.equal((await tagsNow(t)).tags, [], tier + ': none once the mode ends');
        // W7-B02 (ruling 39): the made target's hit flash is still up while the clock is held at 32167 ms, and since W6-S4-01 a house's tag hides
        // while its own flash is up; the held clock moves on past the flash (1.03 s) so the houses below are judged with their tags shown
        await t.game('act', 'clock', 34000);
        // Soak's pair, then all eight at the start of Grand Soak, then one fewer
        await t.game('act', 'mode', 0); await t.game('step', 300); s = await t.state();
        checkTags(t, tier + ' Soak', await tagsNow(t), [...s.mode.lit].sort((a, b) => a - b));
        await t.game('act', 'endMode', false); await t.game('step', 2);
        await t.game('act', 'multiball', 'soak'); await t.game('step', 30); await t.game('act', 'dmdClear');
        info = await tagsNow(t);
        checkTags(t, tier + ' Grand Soak', info, [0, 1, 2, 3, 4, 5, 6, 7]);
        t.log(`${t.viewport} ${tier} Grand Soak: ` + info.tags.map((q) => `${q.name} ${q.px} px ${q.rect.map(Math.round)}`).join('; '));
        await t.shot('w6-s4-03-tags-grand-soak-' + tier);
        await t.game('act', 'switch', 'bhQuapaw'); await t.game('step', 2);
        checkTags(t, tier + ' Grand Soak after Quapaw', await tagsNow(t), [0, 1, 2, 3, 5, 6, 7]);
        // the Valley: the houses not yet hit
        await fresh(t, 7);
        await t.game('setState', { features: { row: [1, 0, 0, 1, 0, 0, 1, 0] } });
        await t.game('act', 'multiball', 'valley'); await t.game('step', 2); await t.game('act', 'dmdClear');
        checkTags(t, tier + ' Valley', await tagsNow(t), [1, 2, 4, 5, 7]);
        await t.game('act', 'clock', null);
      }
    },
  },
  {
    name: 'W6-S4-03 the attract demo draws no name tag',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('scene', 'title'); await t.waitFrames(20);
      const info = await t.page.evaluate(() => window.__game.tagInfo());
      t.equal(info ? info.tags : [], [], 'no tag over the demo');
    },
  },
);
