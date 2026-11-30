// Pipeline wave 7, batch W7-B01 (R4-A, the Valley climax): the Valley of the Vapors' light (W6-S4-02) and an ordered award ladder (W6-S5-04).
// Locked specifics: wf-6/CONTRACT.md sections 3.1-3.2 and 5 (R4-A), CD-WF6-09, CD-WF6-10, CD-WF6-18, CD-WF6-22.
import { LIGHTING_SPEC, MODE_ART, BLOOM } from '../src/js/gfx/view3d.js';
import { SCORES } from '../src/js/ui/music.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { BATHHOUSES } from '../src/js/sim/table-spa-city.js';

// the shot arrows and the Row's inserts (table mm, lamps.js), for the page
const ARROWS = buildLamps().filter((l) => l.shape === 'arrow').map(({ name, x, y, size, angle }) => ({ name, x, y, size, angle }));
const ROW = buildLamps().filter((l) => l.group === 'row').map(({ name, x, y, size, angle }) => ({ name, x, y, size, angle }));

// Read right after a frame is drawn at render time `ms` (the clock held there): the median relative luminance (linear, WCAG weights) of the
// playfield on a 6 mm grid (`field`) and of its lower third (`lower`, the flippers' end), the mean of the pixels inside each shot arrow, and the mean
// inside each Row insert. Lamp values are the ones the frame drew.
const readFrame = (t, ms) => t.page.evaluate(([at, arrows, row]) => {
  const g = window.__game; g.act('clock', at); g.step(0);
  const st = g.getState(), cv = document.getElementById('gl'), rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
  const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height; const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
  const img = c2.getImageData(0, 0, tmp.width, tmp.height).data;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (x, y, h = 0) => { const [sx, sy] = g.viewScreen(x, y, h), i = (Math.round(sy * k) * tmp.width + Math.round(sx * k)) * 4; return 0.2126 * lin(img[i]) + 0.7152 * lin(img[i + 1]) + 0.0722 * lin(img[i + 2]); };
  const mean = (pts) => pts.reduce((a, [x, y]) => a + lum(x, y, 0.35), 0) / pts.length;
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const field = [], lower = [];
  for (let y = 20; y <= 980; y += 6) for (let x = 20; x <= 465; x += 6) { const v = lum(x, y); field.push(v); if (y < 330) lower.push(v); }
  // an arrow insert (view3d.js shapeOf 'arrow', r = size): tip (r, 0), barbs (-0.6r, +-0.65r), notch (-0.25r, 0); sampled inside 0.85 of it
  const inArrow = (u, v, r) => { const P = [[r, 0], [-0.6 * r, 0.65 * r], [-0.25 * r, 0], [-0.6 * r, -0.65 * r]]; let c = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const inside = (l, test) => { const ca = Math.cos(l.angle), sa = Math.sin(l.angle), r = l.size, pts = []; for (let u = -r; u <= r; u += r / 8) for (let v = -r; v <= r; v += r / 8) if (test(u, v, r)) pts.push([l.x + ca * u - sa * v, l.y + sa * u + ca * v]); return pts; };
  const arrow = Object.fromEntries(arrows.map((l) => [l.name, { v: st.lamps[l.name], core: mean(inside(l, (u, v, r) => inArrow(u, v, r * 0.85))) }]));
  const rows = Object.fromEntries(row.map((l) => [l.name, { v: st.lamps[l.name], core: mean(inside(l, (u, v, r) => Math.abs(u) <= 0.6 * r && Math.abs(v) <= 0.2 * r)) }]));
  const vis = g.timingInfo().visual;
  return { field: med(field), lower: med(lower), arrow, rows, mood: vis.moodKey, lights: vis.lights, tier: st.tier };
}, [ms, ARROWS, ROW]);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);   // WCAG contrast of two luminances, as tests/pipeline-w6-b04 reads the Row
// a seeded game in open play, the ball out of the lane, paused, so every frame is drawn at a held clock
async function openPlay(t) {
  await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 60);
  await t.game('setState', { ball: { inLane: false, saveUntil: 0 } }); await t.game('step', 240);
}
const ON = 20500;   // a render time where a fast (6 Hz) and a slow (2.5 Hz) blink are both up
const DOWN = 20000;   // a render time where a slow blink is down (lamps.js: Math.floor(t * 2.5) % 2 === 0)

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S4-02 the Valley's light
  {
    name: 'W6-S4-02 (CD-WF6-09, CD-WF6-18) the Valley\'s mood is the climax\'s, not the darkest: its violet sky stays, its key turns toward the WF-2 gold, its share is over every mode\'s and multiball\'s but under the 0.85 of room light alone, its lit arrows ride a Valley-only gain; the 0.22 medallion floor, the 1.25 bloom threshold and the 132 BPM wizard piece are unchanged',
    node: true,
    async run(t) {
      const L = LIGHTING_SPEC, [sky, share, keyCol = ''] = L.mood.mb.valley;
      const others = [...Object.entries(L.mood.mb).filter(([k]) => k !== 'valley'), ...Object.entries(L.mood.mode)].map(([k, m]) => [k, m[1]]);
      t.equal(sky, '#b48cff', 'the Valley keeps its violet sky');
      t.expect(others.every(([, s]) => share > s), `its share ${share} is over every other mood's (${others.map(([k, s]) => k + ' ' + s).join(', ')}): the climax is not the dimmest state`);
      t.expect(share < 0.85, `CD-WF6-18: the room light alone does not carry it (share ${share} under 0.85)`);
      t.expect(/^#[0-9a-f]{6}$/i.test(keyCol), 'the Valley names a key colour of its own: ' + (keyCol || 'none'));
      const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
      const [kr, kg, kb] = rgb(keyCol), [br, bg, bb] = rgb(L.key.color), [ar, ag, ab] = rgb('#ffd877');
      t.expect(kr === ar && kr === br && kg >= ag && kg <= bg && kb >= ab && kb < bb, `its key ${keyCol} sits between the key's steam white ${L.key.color} and WF-2's #FFD877 gold`);
      t.expect(L.lamp.valleyArrow > 1, 'a Valley-only arrow gain: ' + L.lamp.valleyArrow);
      t.equal([MODE_ART.multi, BLOOM.threshold, SCORES.wizard.bpm], [0.22, 1.25, 132], 'the multiball medallion floor, the bloom threshold and the wizard piece\'s tempo (CD-WF6-09)');
      t.expect(Object.values(L.mood.mode).every((m) => m.length === 2) && ['soak', 'arlington'].every((k) => L.mood.mb[k].length === 2), 'no other mood changes the key\'s colour');
    },
  },
  {
    name: 'W6-S4-02 in the page, desktop High and phone Medium: the Valley\'s playfield median is at least open play\'s, at the probe\'s moment (0.95 s in, under the wizard\'s show) and settled, and each lit shot arrow stands at least as far over its field as the lit arrows of open play (the Row\'s made and blinking houses are measured and logged)',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('no 3D view here (' + s0.view + ')'); return; }
      await openPlay(t);
      const open = await readFrame(t, ON);
      const litOpen = Object.entries(open.arrow).filter(([, a]) => a.v >= 0.99);
      const openRatio = Object.fromEntries(litOpen.map(([n, a]) => [n, a.core / open.field]));
      t.log(`${open.tier} open play: field ${open.field.toFixed(4)}, lower ${open.lower.toFixed(4)}, lit arrows ${litOpen.map(([n, a]) => `${n} ${a.core.toFixed(3)} (${openRatio[n].toFixed(1)}x)`).join(', ')}`);
      t.expect(litOpen.length >= 2, 'open play has lit arrows to measure against: ' + litOpen.map(([n]) => n));
      const least = Math.min(...Object.values(openRatio));
      await t.game('act', 'multiball', 'valley'); await t.game('step', 1);
      for (const [label, steps] of [['0.95 s in (the play probe\'s play-wizard)', 113], ['settled, after the show', 600]]) {
        await t.game('step', steps);
        const v = await readFrame(t, ON);
        t.equal(v.mood, 'mb:valley', 'the Valley\'s mood is on');
        const lit = Object.entries(v.arrow).filter(([, a]) => a.v >= 0.99);
        t.log(`${v.tier} Valley ${label}: field ${v.field.toFixed(4)}, lower ${v.lower.toFixed(4)}, lit arrows ${lit.map(([n, a]) => `${n} ${a.core.toFixed(3)} (${(a.core / v.field).toFixed(1)}x)`).join(', ')}; key ${v.lights.key}, sky #${v.lights.sky}`);
        t.equal(lit.length, 5, `${label}: all five shots lit`);
        t.expect(v.field >= open.field, `${label}: the Valley's field median ${v.field.toFixed(4)} is at least open play's ${open.field.toFixed(4)}`);
        for (const [n, a] of lit) {
          const r = a.core / v.field, want = openRatio[n] != null ? openRatio[n] : least;
          t.expect(r >= want, `${label}: ${n} stands ${r.toFixed(2)}x over the field, at least ${openRatio[n] != null ? 'its own' : 'the least lit arrow\'s'} ${want.toFixed(2)}x in open play`);
        }
      }
      // the Row in the Valley (logged for the report, not a gate): two houses made stay lit (1) while the rest blink between 1 and 0.2 (W1-S4-04).
      // The 3:1 Row contrast of W6-S4-01 is for the houses a mode or Grand Soak wants (tests/pipeline-w6-b04, whose moods this item leaves alone)
      for (const h of ['Maurice', 'Fordyce']) { await t.game('act', 'switch', 'bh' + h); await t.game('step', 2); }
      const r = await readFrame(t, DOWN), rows = Object.entries(r.rows);
      const up = rows.filter(([, a]) => a.v >= 0.99), down = rows.filter(([, a]) => a.v > 0 && a.v <= 0.25);
      t.expect(up.length === 2 && down.length === 6, `two houses lit, six blinking down (${up.length}, ${down.length})`);
      const worst = Math.min(...up.flatMap(([, a]) => down.map(([, b]) => (a.core > b.core ? ratio(a.core, b.core) : 0))));
      t.log(`${r.tier} Valley Row at a blink's bottom: ` + BATHHOUSES.map((h) => `${h} ${r.rows['bh' + h].v} ${r.rows['bh' + h].core.toFixed(3)}`).join(', ') + `; a made house over one blinking down, worst ${worst.toFixed(2)}:1`);
      await t.game('act', 'clock', null);
    },
  },
];
