// Pipeline wave 2, batch W2-B02: the table's hardware is where it looks. W2-S3-01: the wire hangs from brackets on the walls, nothing stands in a
// lane. W2-S3-04: the table is drawn in its own shape beside the cabinet, a phone in landscape too, and a tip there stays off it.
// W2-S3-03: Reserve Street, the rollovers, the outlanes, the scoop, the saucer and the lane gate look like what they do.
// W2-P-N04: the ramp stands on posts, and nothing tall is seen over a label, an insert or the wire.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R, K, createWorld, addBall, step as simStep, autoPlunge } from '../src/js/sim/physics.js';
import { createGame, newGame, tick, kickbacksLeft } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, KICK } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale } from '../src/js/sim/labels.js';
import { paintPlayfield } from '../src/js/gfx/playfield.js';
import { wireBrackets, rampPosts, gateMount, gateOpen, rollovers, rolloverWires, HOOD, GATE, RESERVE_INLAY, CHEVRONS, chevronX, TOYS, pathZ, pathOf, LANE_WALL, RAIL_X } from '../src/js/gfx/hardware.js';
import { cameraFor, seenOnFloor, pitchFor, PITCH_MAX } from '../src/js/gfx/camera.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec), L = buildLamps();
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w2-b02', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };
const still = async (t, seed = 5, o = {}) => { await t.waitIdle(30000); await t.game('applySettings', { motion: 'full', tipsSeen: true }); await t.game('newGame', { seed, ...o }); await t.game('pause'); await t.game('step', 241); };

// ---- parts against the physics table
const pointsOf = ({ a, b }, n = 40) => Array.from({ length: n + 1 }, (_, i) => a.map((v, k) => v + ((b[k] - v) * i) / n));
const toSeg = (s, x, y) => { const ux = s.bx - s.ax, uy = s.by - s.ay, q = Math.max(0, Math.min(1, ((x - s.ax) * ux + (y - s.ay) * uy) / (ux * ux + uy * uy))); return Math.hypot(x - s.ax - ux * q, y - s.ay - uy * q); };
/** The worst place of a part against the balls on the playfield: how far (mm) it comes out of every wall there, or 0 if nothing that low does. */
function inLane(rods) {
  let worst = 0, at = null;
  for (const r of rods) for (const p of pointsOf(r)) {
    if (p[2] - r.r > 2 * BALL_R) continue;   // over the top of a ball
    const out = Math.min(...T.segs.filter((s) => s.mask & LAYER.FIELD && s.kind !== K.GATE).map((s) => toSeg(s, p[0], p[1]) + r.r - s.r));
    if (out > worst) { worst = out; at = p.map(Math.round); }
  }
  return { worst, at };
}
/** How deep (mm) any part reaches into a ball that follows the middle of a ramp or wire. */
function inPath(rods, path) {
  let worst = -Infinity;
  for (let i = 1; i < path.pts.length; i++) for (const c of pointsOf({ a: path.pts[i - 1], b: path.pts[i] }, 60)) for (const r of rods) for (const p of pointsOf(r, 20)) worst = Math.max(worst, BALL_R + r.r - Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2] - BALL_R));
  return worst;
}

// a stand-in for the page's canvas in a node test: it keeps every call, with the colours in force
function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = {};
    const get = (o, k) => (k in o ? o[k] : /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k === 'measureText' ? (q) => ({ width: q.length * 5 }) : (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle }); });
    return new Proxy(st, { get, set: (o, k, v) => { o[k] = v; return true; } });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, done() { delete globalThis.document; } };
}

// synthetic fingers: one touchstart/touchend event for one finger, on any element
const finger = (page, sel, type, id, x, y, others = []) => page.evaluate(([sel, type, id, x, y, others]) => {
  const el = document.querySelector(sel), mk = (i, px, py) => new Touch({ identifier: i, target: el, clientX: px, clientY: py }), ch = mk(id, x, y), all = [...others.map((o) => mk(...o)), ...(type === 'touchend' ? [] : [ch])];
  el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: all, targetTouches: all, changedTouches: [ch] }));
}, [sel, type, id, x, y, others]);
const box = (t, sel) => t.page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
const apart = (a, b) => a.r <= b.l + 0.5 || b.r <= a.l + 0.5 || a.b <= b.t + 0.5 || b.b <= a.t + 0.5;
// the table as drawn, at the bottom edge where it is widest: its width as a share of the canvas
const filled = (t) => t.page.evaluate((w) => { const a = window.__game.viewScreen(0, 0), b = window.__game.viewScreen(w, 0); return (b[0] - a[0]) / document.querySelector('#table').getBoundingClientRect().width; }, T.width);
// a fresh player's first serve, with the first tip up
async function firstTip(t) {
  await t.page.evaluate(() => { const k = 'hsg-pinball:settings', s = JSON.parse(localStorage.getItem(k) || '{}'); s.tipsSeen = false; s.v = s.v || 1; localStorage.setItem(k, JSON.stringify(s)); });
  await t.reload(); await t.waitIdle(30000);
  await t.game('newGame', { balls: 3, seed: 5 });
  await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 20000 });
}
const LANDSCAPE = [[844, 390], [932, 430], [667, 375], [568, 320]];

export const tests = [
  // ------------------------------------------------------------------------------------------------------ W2-S3-01
  {
    name: 'W2-S3-01 the wire hangs from the lane wall, the ramp block and the cabinet rail: no bracket comes out of a wall lower than a ball is tall, or into a ball on the wire or the ramp',
    node: true,
    async run(t) {
      const rods = wireBrackets(T), wire = pathOf(T, LAYER.WIRE);
      const low = inLane(rods);
      t.expect(low.worst <= 0.001, 'out of a wall by ' + low.worst.toFixed(2) + ' mm at ' + low.at);
      for (const layer of [LAYER.WIRE, LAYER.RAMP]) { const d = inPath(rods, pathOf(T, layer)); t.expect(d <= 0.01, 'into a ball on layer ' + layer + ' by ' + d.toFixed(2) + ' mm'); }
      // every part hangs together with a wall: walk from the parts that start in one
      const touch = (p, q) => pointsOf(p, 60).some((u) => pointsOf(q, 60).some((v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) <= p.r + q.r + 0.6));
      const held = rods.filter((r) => T.segs.some((s) => s.mask & LAYER.FIELD && toSeg(s, r.a[0], r.a[1]) <= s.r) && r.a[2] < 40);
      for (let n = -1; n !== held.length;) { n = held.length; for (const r of rods) if (!held.includes(r) && held.some((h) => touch(h, r))) held.push(r); }
      t.equal(held.length, rods.length, 'parts that hang from a wall');
      // and the arms reach the wire's own rails, along its whole length
      const rails = T.segs.filter((s) => s.mask === LAYER.WIRE), ends = rods.filter((r) => rails.some((s) => toSeg(s, r.b[0], r.b[1]) < 5) && Math.abs(r.b[2] - pathZ(wire, r.b[0], r.b[1])) < 6);
      for (const [y0, y1] of [[380, 430], [430, 500], [500, 560], [560, 640], [640, 720], [720, 800]]) t.expect(ends.some((r) => r.b[1] >= y0 && r.b[1] < y1), 'one carries it between y ' + y0 + ' and ' + y1);
      t.expect([LANE_WALL, RAIL_X].every((x) => rods.some((r) => r.a[0] === x)), 'on the lane wall and the cabinet rail');
      // where the poles stood: in the middle of the shooter lane and over the inlane, they would have been caught
      for (const p of [[498, 600, 58], [458, 382, 24], [414, 352, 8]]) t.expect(inLane([{ a: [p[0], p[1], 0], b: [p[0], p[1], p[2]], r: 1.4 }]).worst > 1, 'a pole at ' + p.slice(0, 2) + ' is found');
    },
  },
  {
    name: 'W2-S3-01 in the game: nothing solid stands in the shooter lane or where the poles stood over the right inlane',
    async run(t) {
      await still(t);
      t.equal((await t.state()).view, '3d', 'the view');
      t.equal(await t.game('solidPoints', [485, 150, -1], [512, 840, 26]), 0, 'solid parts in the shooter lane');
      t.equal(await t.game('solidPoints', [450, 374, -1], [466, 390, 20]), 0, 'over the right outlane');
      t.equal(await t.game('solidPoints', [408, 346, -1], [420, 358, 7]), 0, 'at the mouth of the right inlane');
      t.expect(await t.game('solidPoints', [476, 150, 0], [482, 840, 70]) > 100, 'the lane wall and its brackets are there');
      await shot(t, 'w2-s3-01-serve');
      await t.game('act', 'camera', { x: 480, y: 480, z: 20, dist: 520, pitch: 0.7, yaw: -0.35 }); await t.waitFrames(3);
      await shot(t, 'w2-s3-01-close');
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S3-04
  {
    name: 'W2-S3-04 the camera leans 0.32, and 0.36 at most in any canvas; what it sees is what the layout check works with',
    node: true,
    async run(t) {
      t.equal([pitchFor(0.48), pitchFor(0.62), pitchFor(0.72)], [0.32, 0.32, 0.32], 'the shapes the game has');
      for (let a = 0.3; a < 4; a += 0.05) t.expect(pitchFor(a) >= 0.32 && pitchFor(a) <= PITCH_MAX && PITCH_MAX <= 0.36, 'at ' + a.toFixed(2) + ': ' + pitchFor(a));
      for (const a of [0.48, 0.56, 0.62, 0.72, 1.3, 2.2]) { const c = cameraFor(a, T.width, T.height), f = seenOnFloor([400, 700, 0], c), g = seenOnFloor([400, 700, 60], c); t.equal(f, [400, 700], 'a point on the floor is where it is'); t.expect(g[0] > 400 && g[1] > 712 && g[1] < 730, 'a tall one leans away: ' + g.map((v) => v.toFixed(1))); }
    },
  },
  {
    name: 'W2-S3-04 a phone in landscape: the table is in its own shape, the whole cabinet beside it, its name on one line and every button on screen',
    viewports: ['mobile'],
    async run(t) {
      await still(t);
      for (const [w, h] of LANDSCAPE) for (const scale of [1, 1.3]) {
        await t.page.setViewportSize({ width: w, height: h }); await t.game('applySettings', { textScale: scale }); await t.waitFrames(5); await t.game('step', 1);
        const at = `${w}x${h} text ${scale}: `, tb = await box(t, '#table'), ga = await box(t, '.glass-art'), side = await box(t, '#side');
        t.expect(tb.w / h >= 0.7 && tb.w / h <= 0.78, at + 'the table is ' + (tb.w / h).toFixed(3) + ' of the height wide');
        const f = await filled(t); t.expect(f > 0.68, at + 'the table as drawn fills ' + f.toFixed(2) + ' of its canvas');
        t.expect(ga.w >= w * 0.2 && ga.r <= tb.l + 0.5 && ga.l >= 0, at + 'the backglass is there, beside it: ' + ga.w.toFixed(0) + ' px wide');
        const lines = await t.page.evaluate(() => ['.t-small', '.t-big'].map((s) => { const n = document.querySelector('.glass-title ' + s), r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return { rows: new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size, l: b.left, r: b.right, px: parseFloat(getComputedStyle(n).fontSize) }; }));
        for (const q of lines) t.expect(q.rows === 1 && q.l >= ga.l && q.r <= ga.r, at + 'a line of the name fits the panel: ' + JSON.stringify(q));
        t.expect(lines[1].px >= 20, at + 'and the name is ' + lines[1].px.toFixed(1) + ' px');
        for (const s of ['#b-menu', '#b-mute', '#b-launch', '.dmd-frame', '#ballno', '#modeline', '#modegrid']) { const b = await box(t, s); t.expect(b.l >= side.l - 0.5 && b.r <= w + 0.5 && b.t >= 0 && b.b <= h + 0.5, at + s + ' is inside the side column: ' + JSON.stringify(b)); if (s[1] === 'b' && s[2] === '-') t.expect(b.w >= 44 && b.h >= 44, at + s + ' is a 44 px target: ' + b.w + 'x' + b.h); }
        if (scale === 1) await shot(t, `w2-s3-04-${w}`);
      }
      await t.game('applySettings', { textScale: 1 }); await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
  {
    name: 'W2-S3-04 a phone in landscape: the first-game tip is in the side column, off the table, the display, the ball number and Launch, at every size; in portrait it is where it was',
    viewports: ['mobile'],
    async run(t) {
      await firstTip(t);
      await t.waitForAnimations();
      const portrait = await box(t, '#coach'), at0 = await t.page.evaluate(() => document.querySelector('#coach').parentNode.id);
      t.equal(at0, 'table', 'portrait: the tip is mounted inside #table (W5-S3-02)');
      for (const [w, h] of LANDSCAPE) for (const scale of [1, 1.3]) {
        await t.page.setViewportSize({ width: w, height: h }); await t.game('applySettings', { textScale: scale }); await t.waitFrames(5);
        t.expect((await t.game('coach')).shown, 'the tip is up');
        const longest = await t.page.evaluate(() => { const el = document.querySelector('#coach-text'), was = el.textContent; el.textContent = 'Light all eight bathhouses for Grand Soak.'; return was; });   // the longest of the four
        const at = `${w}x${h} text ${scale}: `, c = await box(t, '#coach'), side = await box(t, '#side'), skip = await box(t, '#coach-skip');
        t.expect(c.l >= side.l - 0.5 && c.r <= w + 0.5 && c.t >= side.t && c.b <= h + 0.5, at + 'inside the side column and the screen: ' + JSON.stringify(c));
        for (const s of ['#table', '.dmd-frame', '#ballno', '#b-launch', '#b-menu', '#b-mute']) t.expect(apart(c, await box(t, s)), at + 'clear of ' + s);
        t.expect(skip.h >= 43.99 && skip.b <= h + 0.5, at + 'Skip is a 44 px target: ' + skip.h);
        t.expect((await t.page.locator('#b-launch').evaluate((n) => n.classList.contains('ready'))), at + 'Launch is up with it');
        await t.page.evaluate((x) => { document.querySelector('#coach-text').textContent = x; }, longest);
        if (scale === 1) await shot(t, `w2-s3-04-tip-${w}`);
      }
      await t.game('applySettings', { textScale: 1 }); await t.page.setViewportSize({ width: 390, height: 844 }); await t.waitFrames(5); await t.waitForAnimations();
      const again = await box(t, '#coach');
      t.expect(Math.abs(again.t - portrait.t) < 1 && Math.abs(again.l - portrait.l) < 1, 'back in portrait it is where it was: ' + JSON.stringify(again));
      await t.page.locator('#coach-skip').click();
      t.expect(!(await t.game('coach')).shown && !(await t.page.evaluate(() => document.body.classList.contains('coaching'))), 'Skip ends it');
    },
  },
  {
    name: 'W2-S3-04 a phone in landscape: a thumb on the cabinet beside the table still flips, two nudge, a button is only a button; in portrait the header does nothing',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000); await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 200);
      const press = async (sel, x, y) => {
        const read = () => t.page.evaluate(() => window.__game.drawnFlippers(1));
        const rest = await read();
        await finger(t.page, sel, 'touchstart', 1, x, y); await t.game('step', 12);
        const on = await read();
        await finger(t.page, sel, 'touchend', 1, x, y); await t.game('step', 60);
        const off = await read();
        return { moved: on.map((a, i) => Math.abs(a - rest[i]) > 0.2), back: off.every((a, i) => Math.abs(a - rest[i]) < 0.01) };
      };
      await t.page.setViewportSize({ width: 844, height: 390 }); await t.waitFrames(5);
      t.equal(await press('#glass', 60, 300), { moved: [true, false], back: true }, 'the backglass side: the left flipper');
      t.equal(await press('#side', 790, 370), { moved: [false, true], back: true }, 'the side column: the right flipper');
      t.equal(await press('#table', 330, 300), { moved: [true, false], back: true }, 'the table, left half');
      t.equal(await press('#b-menu', 600, 250), { moved: [false, false], back: true }, 'a button does not flip');
      const bob = (await t.state()).player.bob;
      await finger(t.page, '#glass', 'touchstart', 1, 60, 300); await finger(t.page, '#glass', 'touchstart', 2, 90, 300, [[1, 60, 300]]);
      await finger(t.page, '#glass', 'touchend', 1, 60, 300, [[2, 90, 300]]); await finger(t.page, '#glass', 'touchend', 2, 90, 300);
      t.expect((await t.state()).player.bob > bob + 0.4, 'two fingers landing there together nudge');
      await t.game('step', 120);
      await t.page.setViewportSize({ width: 390, height: 844 }); await t.waitFrames(5);
      t.equal(await press('#side', 300, 40), { moved: [false, false], back: true }, 'portrait: the header does nothing');
    },
  },
  {
    name: 'W2-S3-04 on a desktop the table is drawn in 0.62 of the height, the display beside it, and the camera sees what the layout check works with',
    viewports: ['desktop'],
    async run(t) {
      await still(t);
      for (const [w, h] of [[1280, 800], [1920, 1080], [1024, 768]]) {
        await t.page.setViewportSize({ width: w, height: h }); await t.waitFrames(5); await t.game('step', 1);
        const tb = await box(t, '#table'), dmd = await box(t, '.dmd-frame'), f = await filled(t);
        t.expect(tb.w / h >= 0.6 && tb.w / h <= 0.64, `${w}x${h}: the table is ${(tb.w / h).toFixed(3)} of the height wide`);
        t.expect(f > 0.8, `${w}x${h}: it fills ${f.toFixed(2)} of its canvas`);
        t.expect(dmd.l - tb.r < 30 && dmd.w > 180, `${w}x${h}: the display is ${(dmd.l - tb.r).toFixed(0)} px from it`);
        const cam = cameraFor(tb.w / tb.h, T.width, T.height);
        for (const p of [[36, 700, 32], [458, 487, 105], [478, 857, 88], [138, 577, 35]]) {
          const [a, b] = await t.page.evaluate(([p, q]) => [window.__game.viewScreen(...p), window.__game.viewScreen(...q)], [p, seenOnFloor(p, cam)]);
          t.expect(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5, `${w}x${h}: ${p} is seen where camera.js says: ${a.map(Math.round)} / ${b.map(Math.round)}`);
        }
        await shot(t, `w2-s3-04-${w}`);
      }
      await t.page.setViewportSize({ width: 1280, height: 800 });
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-S3-03
  {
    name: 'W2-S3-03 a kickback lamp is lit while its side still gives the ball back: one on Standard, five on Easy, none on Expert, none on a tilted table',
    node: true,
    async run(t) {
      const start = (difficulty) => { const G = createGame(T, { seed: 3 }); newGame(G, { balls: 3, seed: 3, difficulty }); for (let i = 0; i < 60; i++) tick(G); G.ball.inLane = false; G.ball.saveUntil = 0; return G; };
      const lit = (G, reduced = false) => { const s = lampStates(G, L, 0.4, reduced); return [s.kickL, s.kickR].map((v) => (v === KICK ? 1 : v)); };
      const out = (G, sw) => { const b = G.w.balls[0] || addBall(G.w, 31, 300); G.w.events.push({ t: 'hit', sw: G.T.sw[sw], speed: 500, dir: 1, ball: b.id, x: 31 }); tick(G); G.ball.saveUntil = 0; };
      let G = start('standard');
      t.equal([lit(G), lit(G, true)], [[1, 1], [1, 1]], 'a new ball, in both motions');
      G.ball.saveUntil = G.t + 5; t.equal(lit(G), [1, 1], 'under the ball save'); G.ball.saveUntil = 0;
      out(G, 'outL');
      t.equal([lit(G), kickbacksLeft(G, 'outL'), kickbacksLeft(G, 'outR')], [[0, 1], 0, 1], 'Standard: the left one is used up by one (decision 7)');
      for (let i = 0; i < 60; i++) tick(G);
      out(G, 'outR'); t.equal(lit(G), [0, 0], 'and the right one');
      G = start('easy'); for (let i = 0; i < 4; i++) { out(G, 'outR'); for (let k = 0; k < 130; k++) tick(G); G.ball.saveUntil = 0; } t.equal(lit(G), [1, 1], 'Easy: still lit after four'); out(G, 'outR'); t.equal(lit(G), [1, 0], 'dark after five');
      G = start('expert'); t.equal(lit(G), [0, 0], 'Expert has none');
      G = start('standard'); G.player.tilted = true; t.equal(lit(G), [0, 0], 'a tilted table gives nothing back');
      for (const n of ['kickL', 'kickR']) { const l = L.find((q) => q.name === n); t.equal(l.shape, 'star', n + ' has a shape of its own in the lane'); const free = Math.min(...T.segs.filter((s) => s.mask & LAYER.FIELD).map((s) => toSeg(s, l.x, l.y) - s.r)); t.expect(free > l.size && free < 20, n + ' lies in its lane, ' + free.toFixed(1) + ' mm from a wall'); }
    },
  },
  {
    name: 'W2-S3-03 the floor: a switch slot with its wire at every rollover, three chevrons down each outlane, and stone in Reserve Street, none of them over a wall or under a label it would hide',
    node: true,
    async run(t) {
      const roll = rollovers(T);
      t.equal([...new Set(roll.map((q) => q[0]))], ['outL', 'inL', 'outR', 'inR', 'laneS', 'laneP', 'laneA', 'reserve'], 'which switches');
      for (const [n, x, y, len] of roll) {
        const tr = T.triggers.find((q) => q.name === n);
        t.expect(toSeg(tr, x, y) < 2, n + ' lies on its switch');
        for (const yy of [y - len / 2 - 1, y, y + len / 2 + 1]) t.expect(T.segs.every((s) => !(s.mask & LAYER.FIELD) || toSeg(s, x, yy) > s.r + 2.6), n + ' is clear of the walls');
        for (const l of L) t.expect(Math.abs(l.x - x) > l.size * 0.6 + 2.6 || Math.abs(l.y - y) > l.size * 0.5 + len / 2 + 1, n + ' is clear of insert ' + l.name);
      }
      for (const r of rolloverWires(T)) t.expect(r.a[2] + r.r <= 2 && r.r <= 1, 'a wire lies on the floor');
      const lanes = chevronX(T);
      t.equal(lanes, [31, 454], 'the outlanes');
      for (const x of lanes) for (const y of CHEVRONS.y) { for (const dx of [-CHEVRONS.w / 2, 0, CHEVRONS.w / 2]) t.expect(T.segs.every((s) => !(s.mask & LAYER.FIELD) || toSeg(s, x + dx, y) > s.r), 'a chevron at ' + x + ',' + y + ' is inside its lane'); for (const l of L) t.expect(Math.hypot(l.x - x, l.y - y) > l.size + CHEVRONS.w / 2 || Math.abs(l.y - y) > l.size + CHEVRONS.h / 2, 'and clear of ' + l.name); }
      const R = RESERVE_INLAY, tr = T.triggers.find((q) => q.name === 'reserve');
      t.expect(R.x0 <= tr.ax && R.x1 >= tr.bx && R.y0 < tr.ay && R.y1 > tr.ay, 'the stone is under Reserve Street\'s switch');
      const f = fakeCanvas();
      try {
        paintPlayfield(T, L, {}, 2);
        const X = (x) => x * 2, Y = (y) => (T.height - y) * 2;
        const apexes = CHEVRONS.colors.map((c) => f.calls.filter((q) => q.stroke === c && (q.k === 'moveTo' || q.k === 'lineTo')));
        apexes.forEach((cs, i) => { t.equal(cs.length, 6, 'two chevrons of ' + CHEVRONS.colors[i]); for (const j of [0, 3]) t.expect(cs[j + 1] && cs[j + 1].a[1] > cs[j].a[1] + 8 && cs[j + 1].a[1] > cs[j + 2].a[1] + 8 && lanes.some((x) => X(x) === cs[j + 1].a[0]), 'it points down its outlane'); });
        const slots = f.calls.filter((q) => q.k === 'roundRect' && q.fill === '#07060b');
        t.equal(slots.length, roll.length, 'the slots');
        for (const [n, x, y] of roll) t.expect(slots.some((q) => Math.abs(q.a[0] + q.a[2] / 2 - X(x)) < 0.01 && Math.abs(q.a[1] + q.a[3] / 2 - Y(y)) < 0.01), n + ' is painted at its switch');
        const stones = f.calls.filter((q) => q.k === 'roundRect' && /^#(8a8176|7a7268|978d80|6f685f|85796a)$/.test(q.fill));
        t.expect(stones.length >= 18 && stones.every((q) => q.a[1] >= Y(R.y1) - 1 && q.a[1] + q.a[3] <= Y(R.y0) + 1), stones.length + ' stones, inside the lane');
      } finally { f.done(); }
      // Reserve Street's own name, as large as it gets, is clear of the wires
      const lab = allLabels(L).find((l) => l.text === 'RESERVE ST'), b = labelBox(lab, labelScale(0.55, lab.size, lab.cap));
      t.expect(roll.filter((q) => q[0] === 'reserve').every(([, x]) => x + 2.6 < b.x - b.hh), 'RESERVE ST does not lie over the wires');
    },
  },
  {
    name: 'W2-S3-03 the scoop\'s hood stands in the walls of the Vapors lane and a ball rolls under it',
    node: true,
    async run(t) {
      const w = spec.walls.find((q) => q.name === 'vaporsLane'), half = Math.hypot(w.pts[0][0] - w.pts[4][0], w.pts[0][1] - w.pts[4][1]) / 2;
      t.expect(HOOD.half >= half - w.r && HOOD.half + HOOD.wall <= half + w.r, `its legs, ${HOOD.half} to ${HOOD.half + HOOD.wall} mm out, are inside the walls (${half - w.r} to ${half + w.r})`);
      let room = Infinity;
      const side = half - w.r - BALL_R;   // how far off the middle a ball can be
      for (const off of [-side, 0, side]) for (let a = 0; a < 360; a += 3) { const x = off + BALL_R * Math.cos((a * Math.PI) / 180), z = BALL_R + BALL_R * Math.sin((a * Math.PI) / 180); room = Math.min(room, z <= HOOD.leg ? HOOD.half - Math.abs(x) : HOOD.half - Math.hypot(x, z - HOOD.leg)); }
      t.expect(room > 0.5, 'a ball has ' + room.toFixed(2) + ' mm to spare all round');
    },
  },
  {
    name: 'W2-S3-03 the lane gate hangs over a ball\'s height from the lane wall to the rail, opens for a ball going out, whatever the pull, and for no other',
    node: true,
    async run(t) {
      const low = inLane(gateMount());
      t.expect(low.worst <= 0.001, 'the mount is out of a wall by ' + low.worst.toFixed(2) + ' mm at ' + low.at);
      t.expect(GATE.bar - 1.3 > 2 * BALL_R, 'the bar is over a ball');
      const wall = T.segs.find((s) => s.kind === K.GATE), mid = [(wall.ax + wall.bx) / 2, (wall.ay + wall.by) / 2], n = [wall.nx, wall.ny];
      t.expect(toSeg({ ax: GATE.a[0], ay: GATE.a[1], bx: GATE.b[0], by: GATE.b[1] }, ...mid) < 2, 'it is the physics gate');
      const ball = (off, v, layer = LAYER.FIELD) => ({ x: mid[0] + n[0] * off, y: mid[1] + n[1] * off, vx: n[0] * v, vy: n[1] * v, layer });
      t.equal([gateOpen([ball(-10, 900)]), gateOpen([ball(10, 900)]), gateOpen([ball(-40, 900)]), gateOpen([ball(40, 900)])], [true, true, false, false], 'going out: at the gate, past it, before, beyond');
      t.equal([gateOpen([ball(14, -600)]), gateOpen([ball(0, 900, LAYER.RAMP)]), gateOpen([]), gateOpen([{ x: 242, y: 500, vx: 0, vy: 900, layer: LAYER.FIELD }])], [false, false, false, false], 'a ball coming back, one on the ramp over it, none, one elsewhere');
      for (const pull of [0.72, 0.85, 1]) {
        const W = createWorld(T), b = addBall(W, 498, 110); let through = 0, met = 0, after = null;
        for (let i = 0; i < 200; i++) simStep(W);
        autoPlunge(W, pull);
        for (let i = 0; i < 500; i++) {
          simStep(W);
          const off = (b.x - GATE.a[0]) * n[0] + (b.y - GATE.a[1]) * n[1];
          if (b.layer === LAYER.FIELD && Math.abs(off) < BALL_R && b.x > 480 && b.vx * n[0] + b.vy * n[1] > 0) { met++; if (gateOpen([b])) through++; }
          if (off > 60) { after = gateOpen([b]); break; }
        }
        t.expect(met > 0 && through === met, `pull ${pull}: open for all ${met} ticks the ball is in it`);
        t.equal(after, false, `pull ${pull}: shut behind it`);
      }
    },
  },
  {
    name: 'W2-S3-03 in the game: the scoop has its hood and glow, the saucer its cup; the gate opens for the launch and shuts; a used kickback goes dark, in 3D and in 2D',
    async run(t) {
      await still(t);
      const hw = await t.game('hardwareInfo');
      t.equal([hw.parts, hw.cups, hw.gate], [['hole-scoop', 'scoop-hood', 'scoop-glow', 'hole-saucer'], [false, true], 0], 'the parts, which hole is a cup, and the gate at rest');
      await shot(t, 'w2-s3-03-rest');
      const lvl = async () => [await t.game('act', 'lampLevel', 'kickL'), await t.game('act', 'lampLevel', 'kickR')];
      let k = await lvl(); t.expect(k.every((v) => v > 0.9 && v < 2), 'both kickback lamps are drawn lit: ' + k);
      await t.game('act', 'plunge', 0.8);
      const gate = await t.page.evaluate(() => { const g = window.__game, out = []; for (let i = 0; i < 400; i++) { g.step(1); out.push(g.hardwareInfo().gate); } return out; });
      const first = gate.findIndex((v) => v > 1.2), last = gate.length - 1 - [...gate].reverse().findIndex((v) => v > 1.2);
      t.expect(first > 5 && last - first < 40, 'the gate is open from step ' + first + ' to ' + last);
      await t.page.waitForFunction(() => { window.__game.step(0); return window.__game.hardwareInfo().gate === 0; }, null, { timeout: 15000 });
      // a ball down the left outlane with the save over: its kickback is spent
      await still(t, 6);
      await t.game('act', 'plunge', 0.8); await t.game('step', 300);
      await t.game('act', 'placeBall', 31, 320, 0, -400); await t.game('setState', { ball: { saveUntil: 0, skillUntil: 0 } }); await t.game('step', 40);
      k = await lvl(); t.expect(k[0] < 0.4 && k[1] > 0.9, 'the left one is dark, the right one lit: ' + k);
      const s = await t.state(); t.equal([s.lamps.kickL, s.lamps.kickR], [0, KICK], 'as the rules have it');
      await shot(t, 'w2-s3-03-kicked');
      for (const [name, cam] of [['reserve', { x: 405, y: 750, dist: 330, pitch: 0.6, yaw: 0 }], ['scoop', { x: 150, y: 560, dist: 300, pitch: 0.7, yaw: -0.2 }], ['lock', { x: 242, y: 725, dist: 260, pitch: 0.6, yaw: 0 }], ['gate', { x: 490, y: 850, dist: 300, pitch: 0.8, yaw: -0.2 }], ['outlane', { x: 60, y: 260, dist: 360, pitch: 0.5, yaw: 0 }], ['spa', { x: 396, y: 925, dist: 320, pitch: 0.5, yaw: 0 }]]) { await t.game('act', 'camera', cam); await t.waitFrames(3); await shot(t, 'w2-s3-03-close-' + name); }
      await t.game('act', 'camera', 'full'); await t.game('act', 'tier', '2d'); await t.waitFrames(4); await t.game('step', 1);
      t.equal((await t.state()).view, '2d', 'the 2D table'); await shot(t, 'w2-s3-03-2d');
    },
  },
  // ------------------------------------------------------------------------------------------------------ W2-P-N04
  {
    name: 'W2-P-N04 the ramp stands on posts on the ramp block, the lane wall and the cabinet rail: none comes out of a wall or into a ball on the ramp or the wire, and each reaches the ramp\'s edge',
    node: true,
    async run(t) {
      const rods = rampPosts(T), ramp = pathOf(T, LAYER.RAMP);
      const low = inLane(rods); t.expect(low.worst <= 0.001, 'out of a wall by ' + low.worst.toFixed(2) + ' mm at ' + low.at);
      for (const layer of [LAYER.RAMP, LAYER.WIRE]) { const d = inPath(rods, pathOf(T, layer)); t.expect(d <= 0.01, 'into a ball on layer ' + layer + ' by ' + d.toFixed(2) + ' mm'); }
      const posts = rods.filter((r) => r.b[2] - r.a[2] > 4);
      t.expect(posts.length >= 8, posts.length + ' posts');
      for (const p of posts) { const gap = pathZ(ramp, p.b[0], p.b[1]) - p.b[2]; t.expect(gap >= 0 && gap < 2.5, 'a post at ' + p.b.slice(0, 2) + ' comes up to the ramp: ' + gap.toFixed(2)); }
      // along the climb, no more than a hand's width of it is unheld on either side; the turnaround is held at both feet and on the rail
      const on = (x) => posts.filter((p) => Math.abs(p.a[0] - x) < 1).map((p) => p.a[1]).sort((a, b) => a - b);
      for (const [x, y0, y1, most] of [[441, 610, 832, 80], [LANE_WALL, 610, 845, 125]]) { const ys = [y0, ...on(x), y1]; t.expect(ys.every((y, i) => !i || y - ys[i - 1] <= most), 'x ' + x + ': at ' + on(x)); }
      t.expect(on(RAIL_X).length >= 2 && on(RAIL_X).every((y) => y > 775 && y < 830), 'the rail: ' + on(RAIL_X));
      t.expect(!posts.some((p) => p.a[0] > 484 && p.a[0] < 513), 'none in the shooter lane or under the turnaround\'s mouth');
    },
  },
  {
    name: 'W2-P-N04 the layout check passes, and finds a label under the spinner, a tower over the wire and an insert under the turnaround',
    node: true,
    async run(t) {
      const run = (dir) => { try { return { ok: true, out: execFileSync(process.execPath, ['tools/check-layout.mjs'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: (e.stdout || '') + (e.stderr || '') }; } };
      const now = run(GAME); t.expect(now.ok && /from the play camera/.test(now.out), now.out);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2-b02-layout-'));
      try {
        fs.cpSync(path.join(GAME, 'src', 'js'), path.join(dir, 'src', 'js'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'tools')); fs.copyFileSync(path.join(GAME, 'tools', 'check-layout.mjs'), path.join(dir, 'tools', 'check-layout.mjs'));
        fs.mkdirSync(path.join(dir, 'art-src', 'models'), { recursive: true }); for (const m of ['spinner', 'tower', 'vapors']) fs.copyFileSync(path.join(GAME, 'art-src', 'models', m + '.glb'), path.join(dir, 'art-src', 'models', m + '.glb'));
        fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
        t.expect(run(dir).ok, 'the copy passes as it is');
        for (const [file, from, to, says] of [
          ['src/js/sim/labels.js', "'CENTRAL AVENUE', 40, 800", "'CENTRAL AVENUE', 40, 772", /CENTRAL AVENUE \(grown\) ↔ the spinner/],
          ['src/js/gfx/hardware.js', 'scale: [1000, 1000, 1000], sections', 'scale: [1000, 1800, 1000], sections', /the tower is seen over the wire/],
          ['src/js/gfx/hardware.js', 'scale: [1000, 1000, 1000], sections', 'scale: [1333, 1000, 1333], sections', /the tower is seen over the wire/],
          ['src/js/sim/lamps.js', "['laneA', 436]].forEach(([n, x]) => add(n, x, 935", "['laneA', 470]].forEach(([n, x]) => add(n, x, 893", /the turnaround covers insert laneA/],
          ['src/js/sim/labels.js', "['EXTRA BALL', VAP.x + 30, VAP.y - 140", "['EXTRA BALL', VAP.x - 30, VAP.y + 22", /EXTRA BALL.* ↔ the Vapors/],
        ]) {
          const p = path.join(dir, file), was = fs.readFileSync(p, 'utf8');
          t.expect(was.includes(from), file + ' holds ' + from);
          fs.writeFileSync(p, was.replace(from, to)); const r = run(dir); fs.writeFileSync(p, was);
          t.expect(!r.ok && says.test(r.out), to + ' is found: ' + r.out.slice(0, 200));
        }
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    },
  },
  {
    name: 'W2-P-N04 in the game: the ramp\'s posts are there, the Mountain Tower at level 3 is no taller than 106 mm with its deck out to 14 mm, and the wire beside it is clear',
    async run(t) {
      await still(t);
      await t.game('setState', { features: { towerLevel: 3 } });
      await t.page.waitForFunction(() => Math.abs(window.__game.modeInfo().tower.level - 3) < 0.002, null, { timeout: 15000 });
      t.equal(await t.game('solidPoints', [440, 465, 107], [476, 510, 260]), 0, 'nothing of the tower is taller');
      t.expect(await t.game('solidPoints', [470.5, 480, 70], [473, 494, 98]) > 0 && await t.game('solidPoints', [473, 465, 70], [478, 510, 106]) === 0, 'its deck reaches 14 mm out, and no further');
      for (const y of [620, 690, 760]) t.expect(await t.game('solidPoints', [439, y - 2, 25], [443, y + 2, 66]) > 8, 'a post under the ramp at ' + y);
      await shot(t, 'w2-p-n04-tower-3');
      await t.game('act', 'camera', { x: 455, y: 700, z: 30, dist: 620, pitch: 0.95, yaw: -0.5 }); await t.waitFrames(3); await shot(t, 'w2-p-n04-close-ramp');
      await t.game('act', 'camera', { x: 460, y: 500, z: 40, dist: 420, pitch: 0.6, yaw: -0.3 }); await t.waitFrames(3); await shot(t, 'w2-p-n04-close-tower');
    },
  },
];
