// Pipeline wave 4, batch W4-B07: WF-3 character iconography.
// W3-S1-05: the plunger's spring and strike plate (7fb0b93) gain a brass housing collar round the rod at the plate, and in a multiball the
//           lowest ball's warmer rim (74e5b62) no longer comes with a dimmer rim on the other balls (3D and flat).
// W3-S1-03: the flat (2D) table draws compact top-down markers for Bathhouse Row, the Arlington, the Vapors and the Mountain Tower (the spinner
//           turns there since 3402428); the Buckstaff's roof contrast came with the Row's low-poly kit (2536a16) and is held by pipeline-w2-b06.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { K } from '../src/js/sim/physics.js';
import { spec, VAP, CX } from '../src/js/sim/table-spa-city.js';
import { PLUNGER, plungerSpan, TOYS, ROW_CURB, TOWER_ROCK, vaporsAt } from '../src/js/gfx/hardware.js';
import { HIGHLIGHT } from '../src/js/gfx/view3d.js';
import { LANDMARKS_2D, landmarks2D, RIM_2D } from '../src/js/gfx/view2d.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);

// Before and after pictures (ruling 15): the play camera on desktop and phone. B07_PICTURES=1 runs them, B07_TAG=before|after names them.
const TAG = process.env.B07_TAG || 'after';
const DIR = (t) => { const d = path.resolve(GAME, 'screenshots', 'w4-b07', t.viewport); fs.mkdirSync(d, { recursive: true }); return d; };
async function crop(t, canvas, name, [x, y, z], w, h) {
  const c = await t.page.evaluate(([id, a, b, q]) => { const r = document.getElementById(id).getBoundingClientRect(), p = window.__game.viewScreen(a, b, q); return [r.left + p[0], r.top + p[1]]; }, [canvas, x, y, z]);
  const vw = t.page.viewportSize();
  const x0 = Math.max(0, Math.min(vw.width - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(vw.height - h, c[1] - h / 2));
  await t.page.screenshot({ path: path.join(DIR(t), name + '-' + TAG + '.png'), clip: { x: x0, y: y0, width: w, height: h } });
}
// the plunger held at a full pull, the game paused there (as pipeline-w2-b17 pulls it); the caller lets Space go
async function fullPull(t) {
  await t.game('resume');
  await t.page.keyboard.down('Space');
  await t.page.waitForFunction(() => window.__game.getState().physics.plunger.pull >= 49.9, null, { timeout: 8000 });
  await t.game('pause');
}
const rowMid = (names) => { const s = T.segs.filter((q) => names.includes(q.name)); return [s.reduce((a, q) => a + (q.ax + q.bx) / 2, 0) / s.length, s.reduce((a, q) => a + (q.ay + q.by) / 2, 0) / s.length + 8]; };
const LEFT = ['bhSuperior', 'bhHale', 'bhMaurice', 'bhFordyce'], RIGHT = ['bhQuapaw', 'bhOzark', 'bhBuckstaff', 'bhLamar'];

const pictures = [
  {
    name: 'W4-B07 pictures: the plunger at rest and at a full pull, a two-ball multiball\'s rims, the Buckstaff, and the flat table\'s landmarks',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'reduced', tipsSeen: true, ballGlow: true });
      const s0 = await t.state();
      const mob = t.viewport === 'mobile', S = mob ? [150, 150] : [240, 220], R = mob ? [200, 130] : [320, 200];
      if (s0.view === '3d') {
        await t.game('act', 'tier', 'high'); await t.waitFrames(4);
        await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('step', 60); await t.waitFrames(6);
        await t.page.screenshot({ path: path.join(DIR(t), '3d-table-' + TAG + '.png') });
        await crop(t, 'gl', '3d-plunger-rest', [498, 40, 14], ...S);
        await fullPull(t); await t.waitFrames(3);
        await crop(t, 'gl', '3d-plunger-full', [498, 40, 14], ...S);
        await t.page.keyboard.up('Space');
        await crop(t, 'gl', '3d-row-right', [...rowMid(RIGHT), 12], ...R);
        await t.page.evaluate(() => {
          const g = window.__game;
          g.act('clearBalls'); g.setState({ ball: { inLane: false, saveUntil: 0 } });
          g.act('placeBall', 200, 300, 0, 0); g.step(0);
          const st = g.getState(), b0 = st.physics.balls[0];
          st.physics.balls.push({ ...b0, id: b0.id + 1, x: 285, y: 330, vx: 0, vy: 0, held: null });
                    g.setState({ physics: st.physics }); g.step(0);
        });
        await t.waitFrames(6);
        await crop(t, 'gl', '3d-multiball-rims', [242, 315, 13], ...R);
      }
      await t.game('applySettings', { tier: '2d' }); await t.waitFrames(4);
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('step', 60);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      await t.waitFrames(6);
      await t.page.screenshot({ path: path.join(DIR(t), '2d-table-' + TAG + '.png') });
      await crop(t, 'c2d', '2d-row-left', [...rowMid(LEFT), 0], ...R);
      await crop(t, 'c2d', '2d-row-right', [...rowMid(RIGHT), 0], ...R);
      await crop(t, 'c2d', '2d-arlington-vapors', [190, 690, 0], ...R);
      await crop(t, 'c2d', '2d-tower', [440, 500, 0], ...S);
      await t.game('applySettings', { tier: s0.tier }); await t.waitFrames(4);
    },
  },
];

const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const colours = (o) => (typeof o === 'string' ? (/^#[0-9a-f]{6}$/i.test(o) ? [o] : []) : o && typeof o === 'object' ? Object.values(o).flatMap(colours) : []);
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
// what the flat table's pixel tests read (pipeline-w2-b14, W2-S1-05 and ruling 59): the marks keep off them
const PROBES = { spaCity: [198, 514, 315, 542], lock: [218, 600, 267, 620], thermal: [66, 685, 86, 785], pond: [242, 787, 242, 787], wire: [481, 600, 481, 600], wall: [62, 720, 62, 720], ramp: [441, 720, 441, 720] };

// a game held still in the page, its ball in the shooter lane
async function serve(t, settings) {
  await t.waitIdle(30000);
  await t.game('applySettings', { motion: 'reduced', tipsSeen: true, ...settings });
  await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('step', 60);
}
// two balls on the field, the first lower: the rims it shows, as `g.highlight()` reads them
const twoBalls = (t) => t.page.evaluate(() => {
  const g = window.__game;
  g.act('clearBalls'); g.setState({ ball: { inLane: false, saveUntil: 0 } });
  g.act('placeBall', 200, 300, 0, 0); g.step(0);
  const one = g.highlight();
  const st = g.getState(), b0 = st.physics.balls[0];
  st.physics.balls.push({ ...b0, id: b0.id + 1, x: 285, y: 520, vx: 0, vy: 0, held: null });
  g.setState({ physics: st.physics }); g.step(0);
  return { one, two: g.highlight() };
});

export const tests = [
  // ---------------------------------------------------------------------------------------------- W3-S1-05
  {
    name: 'W3-S1-05 the plunger housing\'s brass collar is round the rod and the spring\'s first turn, inside the lane and above the floor, and the tip never reaches it',
    node: true,
    async run(t) {
      const C = PLUNGER.collar, pl = T.plunger, from = PLUNGER.plate.y + PLUNGER.plate.t;
      t.expect(C && C.len > 0 && C.r0 >= C.r1, 'a collar, wider at the plate: ' + JSON.stringify(C));
      t.expect(C.r1 > PLUNGER.spring.r + PLUNGER.spring.wire, `round the spring (its far end ${C.r1} mm, the spring ${PLUNGER.spring.r + PLUNGER.spring.wire} mm)`);
      t.expect(C.r0 < (pl.x1 - pl.x0) / 2 && C.r0 <= PLUNGER.plate.w / 2 && PLUNGER.z - C.r0 > 0 && PLUNGER.z + C.r0 < PLUNGER.plate.h, `inside the lane (${(pl.x1 - pl.x0) / 2} mm) and the plate, above the floor (${(PLUNGER.z - C.r0).toFixed(1)} mm)`);
      const full = plungerSpan(pl, pl.maxPull);
      t.expect(from + C.len < full.to - 10, `the tip's back at a full pull (y ${full.to}) stays well behind its end (y ${from + C.len})`);
      t.equal(plungerSpan(pl, 0).from, from, 'the rod and spring still start at the plate (W3-S4-09)');
    },
  },
  {
    name: 'W3-S1-05 the collar is drawn in brass on the plate\'s back at every pull; in a multiball the lowest ball is the warmer rim and no ball\'s rim is dimmed',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await serve(t, { ballGlow: true });
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      let h = (await t.game('hardwareInfo')).plunger;
      const from = PLUNGER.plate.y + PLUNGER.plate.t;
      t.expect(h.collar && Math.abs(h.collar[0] - from) < 0.05 && Math.abs(h.collar[1] - (from + PLUNGER.collar.len)) < 0.05, 'at rest the collar runs from the plate: ' + JSON.stringify(h));
      await fullPull(t); await t.waitFrames(3);
      h = (await t.game('hardwareInfo')).plunger;
      await t.page.keyboard.up('Space');
      t.expect(h.tip[0] > h.collar[1] + 10 && h.squeeze < 0.4, 'at a full pull the tip stays clear of it and the spring is squeezed: ' + JSON.stringify(h));
      const r = await twoBalls(t);
      t.equal([r.one.rimColors, r.one.rimOpacity], [[HIGHLIGHT.rimSingle], [HIGHLIGHT.rim]], 'one ball: the single rim');
      t.equal(r.two.rimColors, [HIGHLIGHT.rimThreat, HIGHLIGHT.rimUpper], 'two balls: the lower one wears the warmer threat rim (W4-S3-03)');
      t.equal(r.two.rimOpacity, [HIGHLIGHT.rim, HIGHLIGHT.rim], 'and the other ball\'s rim is as bright as before the multiball (it was dimmed to 85%)');
    },
  },
  {
    name: 'W3-S1-05 flat table: in a multiball the lowest ball is the warmer rim and no ball\'s rim is dimmed',
    viewports: ['desktop'],
    async run(t) {
      await serve(t, { ballGlow: true, tier: '2d' });
      await t.waitFrames(3);
      t.equal((await t.state()).view, '2d', 'the flat table');
      const r = await twoBalls(t);
      t.equal(r.one.rimOpacity, [RIM_2D], 'one ball');
      t.equal(r.two.rimColors, ['#ffd080', '#cfe4ff'], 'two balls: the lower one is the warmer rim');
      t.equal(r.two.rimOpacity, [RIM_2D, RIM_2D], 'and the other is not dimmed (it was 0.47)');
      t.equal(RIM_2D, HIGHLIGHT.rim, 'as bright as the 3D rim');
    },
  },
  // ---------------------------------------------------------------------------------------------- W3-S1-03
  {
    name: 'W3-S1-03 the flat table marks each landmark where the 3D table stands it, at its model\'s size, each house by its own roof, none brighter than the ball and none on a pixel the 2D tests read',
    node: true,
    async run(t) {
      const M = landmarks2D(T), by = Object.fromEntries(M.map((m) => [m.name, m]));
      t.equal(M.map((m) => m.name), ['bhSuperior', 'bhHale', 'bhMaurice', 'bhFordyce', 'bhQuapaw', 'bhOzark', 'bhBuckstaff', 'bhLamar', 'arlington', 'vapors', 'tower'], 'the eight houses, the Arlington, the Vapors and the Mountain Tower');
      for (const sg of T.segs.filter((q) => q.kind === K.TARGET && /^bh/.test(q.name || ''))) {
        const m = by[sg.name], ny = Math.sign(sg.ny) || 1, n = [sg.nx * ny, sg.ny * ny], mid = [(sg.ax + sg.bx) / 2, (sg.ay + sg.by) / 2];
        t.expect(Math.hypot(m.at[0] - mid[0] - n[0] * ROW_CURB.house, m.at[1] - mid[1] - n[1] * ROW_CURB.house) < 1e-6 && m.n[1] > 0.8, `${sg.name}: its front on the Row's curb behind its target, its depth up the table`);
        t.expect(Math.abs(m.hw - LANDMARKS_2D.row.houses[sg.name.slice(2)].hw * 0.9) < 1e-9 && m.d > 11 && m.d < 14.5, `${sg.name}: the size of its model at the Row's 900 (${(2 * m.hw).toFixed(1)} by ${m.d.toFixed(1)} mm)`);
      }
      t.equal(new Set(M.filter((m) => /^bh/.test(m.name)).map((m) => m.kind + m.style.roof + m.style.trim)).size, 8, 'no two houses look alike (CD-WF3-02)');
      const bs = by.bhBuckstaff;
      t.expect(bs.kind === 'attic' && lum(hex(bs.style.roof)) < 60 && lum(hex(bs.style.trim)) > 2 * lum(hex(bs.style.roof)) && hex(bs.style.glass)[0] > 1.2 * hex(bs.style.glass)[1] && hex(bs.style.glass)[1] > 1.8 * hex(bs.style.glass)[2], 'the Buckstaff: a dark deck between pale parapets, its attic in brass');
      const v = vaporsAt(CX, VAP), fx = 2 * CX - 177.5 - VAP.x, fy = 110 - VAP.y, L = Math.hypot(fx, fy);
      t.expect(Math.hypot(v.x - (VAP.x - (fx / L) * TOYS.vapors.back), v.y - (VAP.y - (fy / L) * TOYS.vapors.back)) < 1e-9 && Math.hypot(...by.vapors.at.map((q, i) => q - [v.x, v.y][i])) < 1e-9, 'the Vapors where view3d.js places it: ' + by.vapors.at.map((q) => q.toFixed(1)));
      t.expect(by.arlington.at[0] === CX && by.arlington.at[1] === 766 && 2 * by.arlington.hw <= 58.8 && by.arlington.d <= 20.7, 'the Arlington on its 3D footprint (58.8 by 20.7 mm at its arlSize)');
      const rock = TOWER_ROCK.tiers[0].pts;
      t.expect(by.tower.at[0] === TOYS.tower.x && by.tower.at[1] === TOYS.tower.y && by.tower.pts.every((p) => inside(p, rock)), 'the tower\'s deck over its rock');
      const all = colours(LANDMARKS_2D);
      t.expect(all.length >= 25 && all.every((c) => lum(hex(c)) < 150), 'every colour of the marks under 150 of luminance, as the flat palette is (W2-S1-05): ' + all.filter((c) => lum(hex(c)) >= 150));
      for (const m of M) for (const [k, [x0, y0, x1, y1]] of Object.entries(PROBES)) {
        const hit = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [(x0 + x1) / 2, (y0 + y1) / 2]].some((p) => inside(p, m.pts)) || m.pts.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
        t.expect(!hit, `${m.name} keeps off ${k}`);
      }
      const src = fs.readFileSync(path.join(GAME, 'src', 'js', 'gfx', 'view2d.js'), 'utf8'), draw = src.slice(src.indexOf('const drawMarks'), src.indexOf('const outlinePath'));
      t.expect(draw.length > 500 && !/fillText|strokeText|createElement|OffscreenCanvas/.test(draw), 'drawn as paths in the frame: no lettering (CD-WF0-11) and no canvas of their own (CD-WF3-03)');
    },
  },
  {
    name: 'W3-S1-03 flat table: the marks are drawn, each landmark showing its own colours on the canvas, and none in the 3D view',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await serve(t, { ballGlow: false, tier: '2d' });
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      await t.waitFrames(4);
      t.equal((await t.state()).view, '2d', 'the flat table');
      const info = await t.game('markers2d');
      t.equal(info.drawn, 11, 'eleven marks drawn');
      const L = LANDMARKS_2D, H = L.row.houses;
      // pixels in each mark's footprint box of its own colours, read off the canvas
      const want = { bhBuckstaff: [H.Buckstaff.roof, H.Buckstaff.glass], bhQuapaw: [H.Quapaw.trim], bhHale: [H.Hale.roof], bhMaurice: [H.Maurice.roof], bhOzark: [H.Ozark.trim, H.Ozark.roof], arlington: [L.arlington.wall, L.arlington.cap], vapors: [L.vapors.stone], tower: [L.tower.rim, L.tower.floor] };
      const got = await t.page.evaluate(([marks, want]) => {
        const g = window.__game, c = document.querySelector('#c2d'), ctx = c.getContext('2d'), r = c.getBoundingClientRect(), dpr = c.width / r.width, out = {};
        const hx = (q) => { const n = parseInt(q.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
        for (const m of marks) {
          if (!want[m.name]) continue;
          const [x0, y0, x1, y1] = m.box, a = g.viewScreen(x0, y1), b = g.viewScreen(x1, y0);
          const px = Math.round(a[0] * dpr), py = Math.round(a[1] * dpr), w = Math.max(1, Math.round((b[0] - a[0]) * dpr)), h = Math.max(1, Math.round((b[1] - a[1]) * dpr));
          const d = ctx.getImageData(px, py, w, h).data, cols = want[m.name].map(hx);
          out[m.name] = cols.map((col) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - col[0]) <= 6 && Math.abs(d[i + 1] - col[1]) <= 6 && Math.abs(d[i + 2] - col[2]) <= 6) n++; return n; });
        }
        return out;
      }, [info.marks, want]);
      t.equal(Object.keys(got).sort(), Object.keys(want).sort(), 'every mark read');
      for (const [name, counts] of Object.entries(got)) t.expect(counts.every((n) => n >= 3), `${name}: its colours on the canvas (${counts.join(', ')} pixels)`);
      await t.game('applySettings', { tier: 'high' }); await t.waitFrames(4);
      if ((await t.state()).view === '3d') t.equal(await t.game('markers2d'), null, 'the 3D view has no flat marks');
    },
  },
  ...(process.env.B07_PICTURES ? pictures : []),
];
