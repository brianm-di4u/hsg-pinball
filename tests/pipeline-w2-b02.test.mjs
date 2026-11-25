// Pipeline wave 2, batch W2-B02: the table's hardware is where it looks. W2-S3-01: the wire hangs from brackets on the walls, nothing stands in a
// lane. W2-S3-04: the table is drawn in its own shape beside the cabinet, a phone in landscape too, and a tip there stays off it.
// W2-S3-03: Reserve Street, the rollovers, the outlanes, the scoop, the saucer and the lane gate look like what they do.
// W2-P-N04: the ramp stands on posts, and nothing tall is seen over a label, an insert or the wire.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R, K } from '../src/js/sim/physics.js';
import { wireBrackets, pathZ, pathOf, LANE_WALL, RAIL_X } from '../src/js/gfx/hardware.js';
import { cameraFor, seenOnFloor, pitchFor, PITCH_MAX } from '../src/js/gfx/camera.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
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
      const portrait = await box(t, '#coach'), at0 = await t.page.evaluate(() => document.querySelector('#coach').parentNode.tagName);
      t.equal(at0, 'BODY', 'portrait: the tip is the page\'s own');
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
];
