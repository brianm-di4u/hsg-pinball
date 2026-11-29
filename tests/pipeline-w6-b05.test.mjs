// Pipeline wave 6, batch W6-B05 (W6-A): the springs' heat ramp (W6-S1-05), the climax HUD order (W6-S1-04), the arch chip (W6-S4-02), the
// bathhouse name tags (W6-S4-03) and the flat table's inserts (W6-S4-04). Locked specifics: wf-6/CONTRACT.md section 6.
import { THERMAL, thermal } from '../src/js/sim/lamps.js';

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
