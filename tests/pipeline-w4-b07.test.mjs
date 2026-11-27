// Pipeline wave 4, batch W4-B07: WF-3 character iconography.
// W3-S1-05: the plunger's spring and strike plate (7fb0b93) gain a brass housing collar round the rod at the plate, and in a multiball the
//           lowest ball's warmer rim (74e5b62) no longer comes with a dimmer rim on the other balls (3D and flat).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { PLUNGER, plungerSpan } from '../src/js/gfx/hardware.js';
import { HIGHLIGHT } from '../src/js/gfx/view3d.js';
import { RIM_2D } from '../src/js/gfx/view2d.js';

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
  ...(process.env.B07_PICTURES ? pictures : []),
];
