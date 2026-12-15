// The incoming ball can be lower on the table than a return while still
// protected by the full shooter wall. Check both the chosen ID and the pixels.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER } from '../src/js/sim/physics.js';
import * as view from '../src/js/gfx/view2d.js';

export const tests = [{
  name: 'W1-S3-11 choose exposed steel at the interpolated pose and keep ID ties stable',
  node: true,
  run(t) {
    const exit = compileTable(spec).triggers.find(q => q.name === 'shooterLane');
    const a = { id: 1, x: 292, y: 900, layer: LAYER.FIELD, z: 0 };
    const b = { ...a, id: 2, x: 498.5 };
    const pick = (...balls) => view.exposedReturn?.(balls, exit)?.id ?? null;
    for (const y of [103.5, 200, 372, 700, exit.ay - 0.01, exit.ay + 0.01, exit.ay - 1]) {
      t.equal(pick(a, { ...b, y }), y < exit.ay ? 1 : 2, 'shooter y=' + y);
    }
    const lower = { ...b, x: 240, y: 300 };
    for (const patch of [{ held: true }, { layer: LAYER.RAMP }, { layer: LAYER.WIRE }, { z: 2 }, { y: 52 }]) {
      const protectedBall = { ...lower, ...patch };
      t.equal(pick(a, protectedBall), 1, 'protected ' + JSON.stringify(patch));
      t.equal(pick({ ...a, held: true }, protectedBall), null, 'all protected');
    }
    t.equal(pick(a), null, 'single');
    t.equal(pick(lower, { ...a, y: lower.y }), 1, 'stable at a tie in reverse order');
    t.equal(pick(a, lower, { ...lower, id: 3, x: 306, y: 197 }), 3, 'lowest of three');
  },
}, ...['3d', '2d'].map(kind => ({
  name: 'W1-S3-11 ' + kind + ' two backed arcs follow the free return without dimming its companion',
  viewports: ['desktop', 'mobile'],
  async run(t) {
    await t.waitIdle(30000);
    await t.game('pause');
    await t.game('applySettings', { tipsSeen: true, motion: 'reduced', sound: false, ballGlow: true, tier: kind === '3d' ? 'high' : '2d' });
    await t.waitIdle(30000);
    const data = await t.page.evaluate(() => {
      const g = window.__game;
      g.newGame({ seed: 1212 });
      g.pause(); g.act('clock', 1880);
      const state = g.getState(), physics = state.physics;
      const canvas = document.getElementById(state.view === '3d' ? 'gl' : 'c2d');
      const rect = canvas.getBoundingClientRect();
      const a = { ...physics.balls[0], x: 292.21, y: 372.43, vy: -844 };
      const b = { ...a, id: a.id + 1, x: 498.5, y: 103.5, vy: 0 };
      function show(...balls) {
        g.setState({ physics: { ...physics, balls } }); g.step(0);
        return g.highlight();
      }
      function sample() {
        const [x, y] = g.viewScreen(a.x, a.y, 13.5);
        const r = g.viewScreen(a.x + 13.5, a.y, 13.5)[0] - x;
        const out = document.createElement('canvas');
        out.width = out.height = 60;
        const ctx = out.getContext('2d');
        const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
        ctx.drawImage(canvas, (x - 2.5*r)*sx, (y - 2.5*r)*sy, 5*r*sx, 5*r*sy, 0, 0, 60, 60);
        const pixels = ctx.getImageData(0, 0, 60, 60).data;
        return Array.from({ length: 3600 }, (_, k) => (pixels[4*k] + 2*pixels[4*k+1] + pixels[4*k+2])/4);
      }
      const protectedFeed = show(a, b), marked = sample();
      const crossing = show(a, { ...b, x: 188, y: 266 }), plain = sample();
      // Count new lights AND darks on each side of the ball, beyond its old rim.
      const contrast = [-1, 1].map(side => {
        let light = 0, dark = 0;
        for (let k = 0; k < marked.length; k++) {
          const x = k % 60 - 29.5, y = Math.floor(k / 60) - 29.5;
          if (x*side < 13 || Math.abs(y) > 14 || Math.hypot(x,y) < 17) continue;
          const delta = marked[k] - plain[k];
          if (delta > 40) light++;
          if (delta < -40) dark++;
        }
        return [light, dark];
      });
      const single = show(a);
      g.applySettings({ ballGlow: false });
      const off = show(a, b);
      return { kind: state.view, protectedFeed, crossing, contrast, single, off, ids: [a.id, b.id] };
    });
    t.equal(data.kind, kind, 'view drawn');
    t.equal(data.protectedFeed.rimColors, ['#ffd080', '#cfe4ff'], 'warm rim belongs to the free return');
    t.equal(data.protectedFeed.rimOpacity, [0.55, 0.55], 'no dimming');
    t.equal(data.protectedFeed.ghosts, 0, 'no trail in reduced motion');
    t.equal([data.protectedFeed.returnId, data.crossing.returnId], data.ids, 'the chosen ball changes at the crossing');
    t.expect(data.contrast.flat().every(n => n >= 6), 'both arcs have light and dark pixels: ' + JSON.stringify(data.contrast));
    t.equal([data.single.returnId, data.off.returnId, data.off.rims], [null, null, 0], 'single or disabled clears the marker');
  },
}))];
