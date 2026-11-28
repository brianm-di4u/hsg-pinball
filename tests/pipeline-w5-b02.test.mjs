// Pipeline wave 5, batch W5-B02: launch and lane geometry (wf-6 CONTRACT section 5, row W5-B). W6-S3-01: the orbit returns into the left inlane.
// The lane-window floors (W6-S3-02 ramp, W6-P-N02 Reserve, W6-S2-02 houses) are W5-B01's tests in pipeline-w2-b08 ('the WF-1 shot-window floors are minimums'), and the balance gates are W5-B01's in pipeline-w5-b01.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createWorld, addBall, step, autoPlunge, TAP_STRENGTH, TICK, K } from '../src/js/sim/physics.js';

const T = compileTable(spec);
const SHOOTER = [498.5, 104];   // where rules.js serves a ball

/** A ball served to the plunger and fired at `strength` with the flippers at rest: the switches it passes, whether it came into a flipper's
 * reach (within 25 mm of its bat, below y 200) before it was lost, and when it was lost (drain or outlane), from the plunge. */
function plunge(strength, dx = 0) {
  const w = createWorld(T), b = addBall(w, SHOOTER[0] + dx, SHOOTER[1]);
  for (let i = 0; i < 30; i++) step(w);
  autoPlunge(w, strength);
  const t0 = w.time, seen = new Set(); let flipper = false, lost = null;
  for (let i = 0; i < 8 / TICK && lost == null; i++) {
    step(w);
    for (const e of w.events) {
      const n = e.sw >= 0 ? T.swName[e.sw] : null;
      if (n) seen.add(n);
      if (e.t === 'drain' || n === 'outL' || n === 'outR') lost = w.time - t0;
    }
    w.events.length = 0;
    if (b.y < 200) for (const f of w.flippers) {
      const ux = f.tipX - f.x, uy = f.tipY - f.y, u = Math.max(0, Math.min(1, ((b.x - f.x) * ux + (b.y - f.y) * uy) / (ux * ux + uy * uy)));
      if (Math.hypot(b.x - f.x - ux * u, b.y - f.y - uy * u) < f.r0 + 13.5 + 25) flipper = true;
    }
  }
  return { seen, flipper, lost, orbit: seen.has('spinner') && seen.has('orbitDown') };
}
const JITTER = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2];   // mm across the plunger tip: the ball is never served to the hundredth

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S3-01
  {
    name: 'W6-S3-01 the orbit guide: of the orbit returns from autoLaunch (0.82) and a Launch tap (0.85), at least 90% trip the left inlane and fewer than 5% are lost within 5 s with no flipper to save them; they still round the arch past the spinner (CD-WF6-06)',
    node: true,
    async run(t) {
      const runs = [0.82, TAP_STRENGTH].flatMap((s) => JITTER.map((dx) => ({ s, dx, ...plunge(s, dx) })));
      // CD-WF6-06: the plunge still goes round the arch and past the spinner (a ball served 1.5 mm off the middle at 0.82 drops into lane A, as it did before)
      t.expect(runs.filter((r) => r.dx === 0).every((r) => r.orbit) && runs.filter((r) => r.orbit).length / runs.length >= 0.9, 'relaunches and taps go round the arch, past the spinner and down the orbit: all but ' + runs.filter((r) => !r.orbit).map((r) => r.s + '/' + r.dx).join(' '));
      const ret = runs.filter((r) => r.orbit), inL = ret.filter((r) => r.seen.has('inL')).length;
      const early = ret.filter((r) => r.lost != null && r.lost < 5 && !r.flipper).length;
      t.expect(inL / ret.length >= 0.9, `orbit returns into the left inlane: ${inL} of ${ret.length}`);
      t.expect(early / ret.length < 0.05, `lost within 5 s with no flipper in reach: ${early} of ${ret.length}`);
      t.expect(ret.every((r) => !r.seen.has('outL') && !r.seen.has('outR') && !r.seen.has('slingR')), 'none is thrown across the table to the right sling or an outlane: ' + ret.filter((r) => r.seen.has('slingR') || r.seen.has('outL') || r.seen.has('outR')).map((r) => r.s + '/' + r.dx).join(' '));
    },
  },
  {
    name: 'W6-S3-01 every plunge strong enough to round the arch (a full pull too) comes back into the left inlane, and the guide is a dead rail, not the rubber blade it replaced',
    node: true,
    async run(t) {
      let n = 0, inL = 0; const miss = [];
      for (let s = 0.8; s <= 1.0001; s += 0.01) for (const dx of [-1, 0, 1]) { const r = plunge(+s.toFixed(2), dx); if (!r.orbit) continue; n++; if (r.seen.has('inL')) inL++; else miss.push(s.toFixed(2) + '/' + dx); }
      t.expect(n >= 50 && inL / n >= 0.9, `orbit returns from 0.80 to a full plunge: ${inL} of ${n} into the inlane (missed: ${miss.join(' ') || 'none'})`);
      const g = T.segs.filter((s) => s.name === 'orbitGuide');
      t.expect(g.length >= 4, 'the guide is a curve of ' + g.length + ' pieces');
      t.expect(g.every((s) => s.kind !== K.RUBBER && s.e <= 0.25), 'dead (e ' + [...new Set(g.map((s) => s.e))] + '), not rubber');
      t.expect(!T.segs.some((s) => s.name === 'orbitDeflector'), 'the rubber deflector is gone');
      const div = T.circles.find((c) => c.name === 'divPostL'), end = g.reduce((lo, s) => (s.by < lo[1] ? [s.bx, s.by] : lo), [0, 1e9]);
      t.expect(Math.hypot(end[0] - div.x, end[1] - div.y) - div.r - 4 > 27 + 40, 'the outlane stays open under it: its end is ' + (Math.hypot(end[0] - div.x, end[1] - div.y) - div.r - 4).toFixed(0) + ' mm clear of the divider post');
    },
  },
  {
    name: 'W6-S3-01 no ball rests on or behind the orbit guide: dropped all along it, still or drifting, each is off it in under 3 s',
    node: true,
    async run(t) {
      let worst = 0, n = 0;
      for (let x = 14; x <= 70; x += 3.3) for (let y = 420; y <= 600; y += 6.1) for (const vx of [0, 60, -60]) {
        if (T.segs.some((s) => { const ux = s.bx - s.ax, uy = s.by - s.ay, L2 = ux * ux + uy * uy, u = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / L2)); return Math.hypot(x - s.ax - ux * u, y - s.ay - uy * u) < s.r + 14; }) || T.circles.some((c) => Math.hypot(x - c.x, y - c.y) < c.r + 14)) continue;
        const w = createWorld(T), b = addBall(w, x, y, vx, 0); let rest = 0;
        for (let k = 0; k < 120 * 4 && b.y > 330; k++) { step(w); rest = Math.max(rest, b.still); }
        n++; worst = Math.max(worst, rest);
        t.expect(rest < 3, `at ${x.toFixed(1)}, ${y.toFixed(1)} (${vx}) the ball lay still ${rest.toFixed(2)} s`);
      }
      t.expect(n > 150, 'balls dropped: ' + n + ', longest still ' + worst.toFixed(2) + ' s');
    },
  },
];
