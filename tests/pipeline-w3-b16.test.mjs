// Pipeline wave 3, batch W3-B16 (WF-4 animation craft): W4-S1-01 the pop bumper's skirt held down by its solenoid then let up on a
// critically damped spring, and the shooter lane's gate falling shut and bouncing off its stop; W4-S1-02 a ball leaving the wire or a ramp
// lands with a small bounce in the picture (z 8 -> 0 -> 2.2 -> 0 mm), the simulation untouched; W4-S1-03 the bathhouse name flash and the mode
// paintings' cross-fade eased instead of ramped at a constant rate, the Derby race's horses kicking up dust and leaning into a surge, and
// the flat (2D) table's spinner turning when it is hit. Everything else these three findings ask for was already built in wave 3
// (W6-S5-07 4ddbf23, W5-S5-16 ef8c9fb, W4-S3-02 ab7d4c2) or in wave 2 (the skirt and spinner models, the tower's staged levels, 7x5 horses).
// The module namespaces are read at run time, so this file loads on the tree before the batch too (to show what it catches there).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { K, BALL_R, LAYER } from '../src/js/sim/physics.js';
import * as V3 from '../src/js/gfx/view3d.js';
import * as DM from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const TAG = process.env.W3B16_TAG || 'after';   // pictures taken on the tree before the batch are tagged 'before'
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w3-b16', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '-' + TAG + '.png') });
};
const still = async (t, seed = 5) => {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'full', tipsSeen: true });
  await t.game('newGame', { seed }); await t.game('pause'); await t.game('step', 241);
};
const fn = (name) => (typeof V3[name] === 'function' ? V3[name] : null);
const series = (f, from, to, step) => { const out = []; for (let a = from; a <= to + 1e-9; a += step) out.push(f(a)); return out; };

export const tests = [
  {
    name: 'W4-S1-01 the skirt is held down 25 ms then lets up on a critically damped spring (no overshoot); the gate falls shut and bounces off its stop',
    node: true,
    async run(t) {
      const k = fn('bumperSkirtK'), S = V3.BUMPER_SKIRT;
      t.expect(!!k, 'view3d exports bumperSkirtK');
      if (k) {
        t.equal([k(0), k(S.snap)], [1, 1], 'down at the hit and held for the solenoid\'s ' + S.snap * 1000 + ' ms');
        t.expect(Math.abs(S.snap - 0.025) < 1e-9 && Math.abs(S.settle - 0.13) < 1e-9, 'snap 25 ms, spring 130 ms: ' + JSON.stringify(S));
        const v = series(k, S.snap, S.snap + S.settle + 0.02, 0.0025);
        t.expect(v.every((x, i) => x >= 0 && x <= 1 && (i === 0 || x <= v[i - 1] + 1e-12)), 'then it only rises, never past its rest: ' + v.map((x) => x.toFixed(3)).join(' '));
        const half = S.snap + v.findIndex((x) => x < 0.5) * 0.0025;
        t.expect(half - S.snap < S.settle * 0.4, 'an ease-out: half way up in the first 40% of the spring (' + ((half - S.snap) * 1000).toFixed(0) + ' ms)');
        t.expect(k(0.13) > 0 && k(S.snap + S.settle) === 0 && k(1) === 0 && k(-0.01) === 0, 'still a little down at 130 ms, up by 155 ms');
      }
      const g = fn('gateCloseAngle'), B = V3.GATE_BOUNCE;
      t.expect(!!g, 'view3d exports gateCloseAngle');
      if (g) {
        const from = 1.25, v = series((a) => g(from, a), 0, B.end + 0.05, 0.002);
        t.equal(v[0], from, 'it starts from where the ball left it');
        t.expect(v.every((x) => x >= 0 && x <= from), 'never past shut, never further open');
        const firstShut = v.findIndex((x) => x < 0.02), rebound = Math.max(...v.slice(firstShut, firstShut + 120));
        t.expect(firstShut > 0 && firstShut * 0.002 <= B.first + 0.004, 'it meets its stop ' + (firstShut * 2) + ' ms after the ball has gone');
        t.expect(rebound > 0.12 && rebound < 0.5, 'and bounces back off it: ' + rebound.toFixed(3) + ' rad');
        t.equal(g(from, B.end), 0, 'and lies still after ' + B.end * 1000 + ' ms');
      }
    },
  },
  {
    name: 'W4-S1-02 a ball off the end of the wire falls the last 8 mm, hops 2.2 mm and is down in 140 ms; a ball rolling off at the floor does not hop',
    node: true,
    async run(t) {
      const f = fn('ballLandZ'), L = V3.BALL_LAND;
      t.expect(!!f, 'view3d exports ballLandZ');
      if (!f) return;
      t.equal(f(0, 8), 8, 'it starts at the wire\'s height');
      t.expect(f(L.fall, 8) < 0.01, 'down in ' + L.fall * 1000 + ' ms');
      const v = series((a) => f(a, 8), 0, L.dur + 0.02, 0.001), hop = Math.max(...v.slice(Math.round(L.fall * 1000) + 1));
      t.expect(Math.abs(hop - 2.2) < 0.05, 'hops 2.2 mm: ' + hop.toFixed(2));
      t.expect(v.every((x) => x >= 0), 'never under the floor');
      t.equal([f(L.dur, 8), f(1, 8)], [0, 0], 'down at ' + L.dur * 1000 + ' ms');
      t.expect(Math.abs(Math.max(...series((a) => f(a, 4), L.fall, L.dur, 0.001)) - 1.1) < 0.05, 'a drop of 4 mm hops half as high');
      t.expect(series((a) => f(a, 0.5), 0, L.dur, 0.005).every((x) => x === 0), 'and a ball leaving a ramp at the floor does not hop at all');
    },
  },
  {
    name: 'W4-S1-03 the name flash eases in, holds and eases out; the mode paintings cross-fade on a smoothstep; Derby horses kick up dust and lean into a surge, all still under reduced motion',
    node: true,
    async run(t) {
      const nf = fn('nameFlashAlpha'), nr = fn('nameFlashRise'), N = V3.NAME_FLASH;
      t.expect(!!nf && !!nr, 'view3d exports nameFlashAlpha and nameFlashRise');
      if (nf && nr) {
        t.expect(nf(N.inS / 2) > 0.8, 'half way through its 80 ms entrance it is mostly in (cubic ease-out): ' + nf(N.inS / 2).toFixed(3));
        t.equal([nf(N.inS), nf(N.inS + N.holdS - 0.001)], [1, 1], 'full for its hold');
        t.expect(nf(N.inS + N.holdS + N.outS / 4) > 0.8 && Math.abs(nf(N.inS + N.holdS + N.outS / 2) - 0.5) < 1e-9 && nf(N.inS + N.holdS + N.outS) === 0, 'and leaves on a smoothstep');
        t.expect(nr(0.25) > N.rise * 0.8 && nr(0.5) === N.rise, 'it rises on an ease-out: ' + nr(0.25).toFixed(2) + ' mm at 0.25 s');
        t.expect(nr(0.25, true) === 0, 'and not at all under reduced motion');
      }
      const sm = fn('smooth01');
      t.expect(!!sm && sm(0.25) < 0.16 && sm(0.5) === 0.5 && sm(1) === 1 && sm(0) === 0, 'the paintings\' cross-fade is a smoothstep');
      // the Derby race on the display
      const horses = [40, 63, 20, 0], c = { text: 'DERBY DAY', sub: 'YOU 2ND · 40%', ms: 900, prio: 2, anim: { kind: 'derby', horses } };
      const at = (stillOn, age) => { const d = new DM.DMD(); d.push(c); d.frame(0, () => {}, stillOn); d.frame(age, () => {}, stillOn); return d.buf; };
      const W = DM.DW;
      const lane = (buf, i, lvl) => { const y = 1 + i * 8, pts = []; for (let r = y + 1; r <= y + 5; r++) for (let x = 18; x < 125; x++) if (lvl(buf[r * W + x])) pts.push([x, r]); return pts; };
      const nose = (i) => Math.max(18 + 6, 22 + Math.round(horses[i]));
      for (const i of [0, 1, 2]) {
        const dust = lane(at(false, 60), i, (v) => v === 1).filter(([x]) => x < nose(i) - 6);
        t.expect(dust.length >= 1 && dust.length <= 4, `horse ${i + 1} kicks up dust behind it in full motion: ${JSON.stringify(dust)}`);
        t.equal(lane(at(true, 60), i, (v) => v === 1).length, 0, `horse ${i + 1}: no dust under reduced motion`);
      }
      t.equal(lane(at(false, 60), 3, (v) => v === 1).length, 0, 'a horse still at the gate raises none');
      const top = (buf, i) => lane(buf, i, (v) => v >= 2).filter(([, r]) => r <= 1 + i * 8 + 2);
      const lean = top(at(false, 60), 0), upright = top(at(false, 480), 0);
      t.expect(lean.length && lean.length === upright.length && lean.every(([x, r], j) => x === upright[j][0] + 1 && r === upright[j][1]), 'your horse leans a dot forward as the surge starts and stands up after: ' + JSON.stringify({ lean, upright }));
      t.equal(top(at(false, 60), 1), top(at(false, 480), 1), 'the others run upright');
      t.equal(Array.from(at(true, 60)).join(''), Array.from(at(true, 480)).join(''), 'and under reduced motion the race stands still');
    },
  },
  // ------------------------------------------------------------------------------------------------ Browser
  {
    name: 'W4-S1-01 3D: a hit holds the skirt down then lets it up without passing its rest; the gate swings open for the launch, falls shut and bounces, and simply shuts under reduced motion',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const scale = T.circles.find((c) => c.kind === K.BUMPER).r / 25, D = V3.BUMPER_SKIRT.drop * scale;
      await t.game('act', 'camera', { x: 150, y: 890, dist: 330, pitch: 0.9, yaw: 0 });
      const sk = await t.page.evaluate(() => {
        const g = window.__game, at = (ms) => { g.act('clock', ms); g.step(0); return g.bumperInfo()[1].skirt; };
        at(900000); g.act('switch', 'bumper2'); g.step(2);
        const out = {};
        for (const ms of [0, 20, 40, 60, 90, 120, 140, 160, 300]) out[ms] = at(900000 + ms);
        return out;
      });
      t.log('skirt (mm) by ms: ' + JSON.stringify(sk));
      t.expect(Math.abs(sk[0] + D) < 0.01 && Math.abs(sk[20] + D) < 0.01, 'down its full ' + D.toFixed(2) + ' mm at the hit and still at 20 ms: ' + [sk[0], sk[20]]);
      t.expect(sk[40] > -D && sk[60] > sk[40] && sk[90] > sk[60] && sk[120] >= sk[90], 'then it comes up, all the way rising');
      t.expect(Object.values(sk).every((v) => v <= 0) && sk[160] === 0 && sk[300] === 0, 'never above its rest, and up by 160 ms');
      await t.page.evaluate(() => { const g = window.__game; g.act('clock', 910000); g.step(0); g.act('switch', 'bumper2'); g.step(2); g.act('clock', 910045); g.step(0); });
      await shot(t, 'skirt-45ms');
      // the gate: sampled at the game's own 120 Hz with the render clock following
      await t.game('act', 'camera', { x: 490, y: 850, dist: 300, pitch: 0.8, yaw: -0.2 });
      const run = (reduced) => t.page.evaluate(async (red) => {
        const g = window.__game;
        g.applySettings({ motion: red ? 'reduced' : 'full' });
        g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(241);
        let ms = red ? 960000 : 950000; g.act('clock', ms); g.step(0);
        g.act('plunge', 0.8);
        const out = [];
        for (let i = 0; i < 160; i++) { ms += 1000 / 120; g.act('clock', Math.round(ms)); g.step(1); out.push(+g.hardwareInfo().gate.toFixed(4)); }
        return out;
      }, reduced);
      const gate = await run(false);
      const open = gate.findIndex((v) => v > 1.2), shut = open < 0 ? -1 : gate.findIndex((v, i) => i > open && v < 0.03);
      const rebound = shut < 0 ? 0 : Math.max(...gate.slice(shut, shut + 40));
      t.log('gate (rad) by step: ' + gate.join(' '));
      t.expect(open > 0, 'it swings open for the launch: step ' + open);
      t.expect(shut > open && rebound > 0.1, 'falls to its stop at step ' + shut + ' and bounces back ' + rebound.toFixed(3) + ' rad');
      t.expect(gate.every((v) => v >= 0) && gate.slice(-10).every((v) => v === 0), 'and then lies shut (exactly 0)');
      // a picture in the bounce
      const peak = shut + gate.slice(shut, shut + 40).indexOf(rebound);
      await t.page.evaluate((n) => { const g = window.__game; g.applySettings({ motion: 'full' }); g.newGame({ balls: 3, seed: 5 }); g.pause(); g.step(241); let ms = 970000; g.act('clock', ms); g.step(0); g.act('plunge', 0.8); for (let i = 0; i <= n; i++) { ms += 1000 / 120; g.act('clock', Math.round(ms)); g.step(1); } }, peak);
      await shot(t, 'gate-bounce');
      const red = await run(true);
      const rOpen = red.findIndex((v) => v > 1.2), rAfter = red.slice(rOpen).find((v) => v < 1.2);
      t.expect(rOpen > 0 && rAfter === 0 && red.slice(rOpen).every((v) => v === 0 || v > 1.2), 'under reduced motion it is open, then shut, with nothing between');
      await t.game('applySettings', { motion: 'full' });
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W4-S1-02 3D: a ball off the end of the wire lands with a small bounce in the picture and none under reduced motion; the simulation does not see it',
    async run(t) {
      await still(t);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      await t.game('act', 'camera', { x: 400, y: 330, dist: 260, pitch: 0.5, yaw: 0 });
      const ride = (reduced, upTo = 999) => t.page.evaluate(([red, wire, up]) => {
        const g = window.__game;
        g.applySettings({ motion: red ? 'reduced' : 'full' });
        let ms = red ? 990000 : 980000; g.act('clock', ms); g.step(0);
        g.act('placeBall', 458, 382, -440, -300, wire); g.step(0);
        const out = [];
        for (let i = 0; i < 40 && i <= up; i++) {
          ms += 1000 / 120; g.act('clock', Math.round(ms)); g.step(1);
          const s = g.getState(), b = s.physics.balls[0], v = g.timingInfo().visual.balls[0];
          out.push({ layer: b.layer, drawn: v.z, x: v.x, y: v.y });
        }
        return out;
      }, [reduced, LAYER.WIRE, upTo]);
      const a = await ride(false);
      const land = a.findIndex((q, i) => i > 0 && q.layer === LAYER.FIELD && a[i - 1].layer !== LAYER.FIELD);
      t.log('landing: ' + JSON.stringify(a.slice(Math.max(0, land - 2), land + 20).map((q) => [q.layer, q.drawn])));
      t.expect(land > 0 && a[land - 1].drawn - BALL_R >= 7, 'the ball rides the wire to its end, 8 mm up, and drops off it: step ' + land);
      const after = a.slice(land, land + 20).map((q) => q.drawn - BALL_R);
      const low = after.findIndex((v) => v < 0.6), hop = low < 0 ? 0 : Math.max(...after.slice(low));
      t.expect(after[0] > 2, 'in the picture it is still falling the frame the simulation puts it down: ' + after[0].toFixed(2) + ' mm up');
      t.expect(low > 0 && hop > 1.6 && hop < 2.4, 'it reaches the floor and hops ' + hop.toFixed(2) + ' mm');
      t.expect(a.slice(land).every((q) => q.layer === LAYER.FIELD) && after.slice(-3).every((v) => Math.abs(v) < 0.01), 'the simulation has it on the floor throughout, and so does the picture after 140 ms');
      const peak = low + after.slice(low).indexOf(hop);
      const at = a[land + peak] || a[land];   // the picture: a camera low over the table, on the ball at the top of its hop
      await t.game('act', 'camera', { x: at.x, y: at.y, dist: 200, pitch: 1.2, yaw: 0 });
      await ride(false, land + peak); await shot(t, 'wire-landing-hop');
      const r = await ride(true), rl = r.findIndex((q, i) => i > 0 && q.layer === LAYER.FIELD && r[i - 1].layer !== LAYER.FIELD);
      t.expect(rl > 0 && r.slice(rl).every((q) => Math.abs(q.drawn - BALL_R) < 0.01), 'under reduced motion it is simply on the floor');
      await t.game('applySettings', { motion: 'full' });
      await t.game('act', 'clock', null);
    },
  },
  {
    name: 'W4-S1-03 3D and 2D: the name flash eases in and out, a mode painting\'s ring follows its smoothstep, and the flat table\'s spinner turns when it is hit and settles upright',
    async run(t) {
      await still(t);
      const s0 = await t.state();
      if (s0.view === '3d') {
        const N = V3.NAME_FLASH;
        const nm = await t.page.evaluate((n) => {
          const g = window.__game, at = (ms) => { g.act('clock', ms); g.step(0); return +g.nameInfo().opacity.toFixed(3); };
          at(1000000); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bhHale'); g.step(2);
          return { in: at(1000000 + 1000 * n.inS / 2), out: at(1000000 + 1000 * (n.inS + n.holdS + n.outS / 4)), mid: at(1000000 + 1000 * (n.inS + n.holdS + n.outS / 2)) };
        }, N);
        t.expect(nm.in > 0.8, 'half way into its entrance the name is mostly in: ' + nm.in);
        t.expect(nm.out > 0.8 && Math.abs(nm.mid - 0.5) < 0.02, 'a quarter into its exit it is still mostly there, half at half: ' + JSON.stringify(nm));
        await t.page.evaluate(() => { const g = window.__game; g.act('clock', 1010000); g.step(0); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bhOzark'); g.step(2); g.act('clock', 1010040); g.step(0); });
        await shot(t, 'name-flash-40ms');
        const fade = await t.page.evaluate(() => {
          const g = window.__game, out = []; let ms = 1020000;
          g.act('clock', ms); g.step(0); g.act('mode', 1); g.step(0);
          for (let i = 0; i < 14; i++) { ms += 50; g.act('clock', ms); g.step(0); const m = g.modeInfo(); out.push([m.art.derby, m.ring]); }
          g.act('endMode', false);
          return out;
        });
        const sm = fn('smooth01') || ((u) => u), mid = fade.filter(([a]) => a > 0.15 && a < 0.85);
        t.log('art, ring: ' + JSON.stringify(fade));
        t.expect(mid.length >= 3 && mid.every(([a, r]) => Math.abs(r - sm(a) * V3.MODE_ART.frame) < 0.01), 'the ring and the painting follow a smoothstep of the fade');
        t.expect(mid.some(([a, r]) => r < a * V3.MODE_ART.frame - 0.03), 'which starts slower than a straight ramp');
      }
      // the flat table's spinner
      await t.game('act', 'tier', '2d'); await t.waitFrames(3);
      const sp = await t.page.evaluate(() => {
        const g = window.__game, at = (ms) => { g.act('clock', ms); g.step(0); const v = g.vfxInfo(); return v && v.spin ? { ...v.spin } : null; };
        const rest = at(1100000); g.act('switch', 'spinner', 'spinner', 36); g.step(1);
        const fast = at(1100030);
        let flips = 0, prev = fast ? fast.vel : 0, last = null;
        for (let k = 1; k <= 160; k++) { last = at(1100030 + k * 25); if (last && prev && last.vel && Math.sign(last.vel) !== Math.sign(prev)) flips++; if (last) prev = last.vel; }
        g.applySettings({ motion: 'reduced' });
        at(1200000); g.act('switch', 'spinner', 'spinner', 36); g.step(1);
        const red = at(1200030);
        g.applySettings({ motion: 'full' });
        return { rest, fast, last, flips, red };
      });
      t.expect(sp.rest && sp.rest.angle === 0, 'the 2D view reports its spinner, upright at rest: ' + JSON.stringify(sp.rest));
      t.expect(sp.fast && Math.abs(sp.fast.vel) > 2 && sp.fast.angle !== 0, 'a hit sets it turning: ' + JSON.stringify(sp.fast));
      t.expect(sp.last && sp.last.angle === 0 && sp.last.vel === 0, 'and it settles upright: ' + JSON.stringify(sp.last));
      t.expect(sp.red && sp.red.angle === 0, 'under reduced motion it stays upright');
      await t.page.evaluate(() => { const g = window.__game; g.act('clock', 1300000); g.step(0); g.act('switch', 'spinner', 'spinner', 36); g.step(1); g.act('clock', 1300045); g.step(0); });
      await shot(t, 'spinner-2d');
      await t.game('act', 'tier', s0.tier || 'high'); await t.waitFrames(3);
      await t.game('act', 'clock', null);
    },
  },
];
