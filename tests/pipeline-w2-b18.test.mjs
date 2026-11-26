// Pipeline wave 2, batch W2-B18: environment, storytelling and scale. W3-S3-02: the hero toys stand in pieces of their own places instead of on
// bare floor: the Mountain Tower on a mossy rock with the Peak Trail round its foot, the Arlington on a stone terrace, each Thermal Springs bumper
// in a low tufa terrace; none of it where a ball can touch it.
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER, BALL_R } from '../src/js/sim/physics.js';
import { TOWER_ROCK, ARL_TERRACE, BUMPER_COLLAR, collarEdge, trailOutline, seatReach, SEAT_BALL, TOYS } from '../src/js/gfx/hardware.js';

const T = compileTable(spec);
const toSeg = (s, x, y) => { const dx = s.bx - s.ax, dy = s.by - s.ay, q = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - s.ax - q * dx, y - s.ay - q * dy); };
// how far inside the room a ball leaves a seat `h` high, at (x, y): a ball never comes into a wall's or post's capsule, and at h its side is
// seatReach(h) from its middle, so a point within r + (ball - seatReach(h)) of a wall is out of every ball's way, whichever side the ball is on
const slack = (x, y, h) => {
  const m = SEAT_BALL - seatReach(h);
  let best = -Infinity;
  for (const s of T.segs) if (s.mask & LAYER.FIELD) best = Math.max(best, s.r + m - toSeg(s, x, y));
  for (const c of T.circles) if (c.mask & LAYER.FIELD) best = Math.max(best, c.r + m - Math.hypot(x - c.x, y - c.y));
  return best;
};
const edges = (pts, n = 10) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length]; return Array.from({ length: n }, (_, k) => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]); });
const inPoly = (pts, x, y) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const seg = (n) => T.segs.find((s) => s.name === n);

const seatTests = [
  {
    name: 'W3-S3-02 the seats are out of every ball\'s way: the Arlington\'s terrace and the bumpers\' collars come out of the walls no further than a ball leaves room at their height, the tower\'s rock lies in the corner the ramp\'s mouth closes',
    node: true,
    async run(t) {
      t.equal(SEAT_BALL, BALL_R, 'the ball the seats are measured against');
      // the Arlington's terrace: every point of its edge, at its height
      const worst = Math.min(...edges(ARL_TERRACE.pts).map((p) => slack(...p, ARL_TERRACE.h)));
      t.expect(worst > 1, `the terrace: ${worst.toFixed(2)} mm to spare at its nearest`);
      t.expect(ARL_TERRACE.h < 2.5, 'lower than the hotel\'s own plinth, which stands on it');
      // the bumpers' collars: the outer, lobed step at its height, the inner one at its own
      const bumpers = T.circles.filter((c) => /^bumper/.test(c.name || ''));
      t.equal(bumpers.length, 3, 'three bumpers');
      bumpers.forEach((b, k) => {
        let w = Infinity;
        for (let i = 0; i < 360; i++) {
          const a = (i * Math.PI) / 180, r = collarEdge(a, k);
          w = Math.min(w, slack(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, BUMPER_COLLAR.low), slack(b.x + Math.cos(a) * BUMPER_COLLAR.step, b.y + Math.sin(a) * BUMPER_COLLAR.step, BUMPER_COLLAR.h));
        }
        t.expect(w > 1, `${b.name}: its collar has ${w.toFixed(2)} mm to spare`);
      });
      t.expect(BUMPER_COLLAR.inner < 26 && BUMPER_COLLAR.inner > 23.5, 'the collar starts under the bumper\'s base (26 mm round), outside its skirt (23 mm), which a hit pulls down');
      // the tower's rock, its trail and boulders: right of the ramp's mouth, over the block's lower wall, left of the lane wall's middle and below
      // the top of the mouth's right rail. On the playfield no ball comes there: the mouth's switch takes every ball onto the ramp
      const mouth = seg('rampMouthR'), low = seg('rampBlockLow'), lane = seg('laneWall');
      const right = (x, y) => ((mouth.bx - mouth.ax) * (y - mouth.ay) - (mouth.by - mouth.ay) * (x - mouth.ax)) / Math.hypot(mouth.bx - mouth.ax, mouth.by - mouth.ay);   // < 0: right of it
      const pts = [...TOWER_ROCK.tiers.flatMap((q) => edges(q.pts)), ...edges(trailOutline()), ...TOWER_ROCK.boulders.flatMap(([x, y, r]) => Array.from({ length: 12 }, (_, i) => [x + r * Math.cos(i * 0.52), y + r * Math.sin(i * 0.52)]))];
      const bad = pts.filter(([x, y]) => !(right(x, y) < -(mouth.r + 1) && y > low.ay + low.r && x < lane.ax && y < mouth.by));
      t.equal(bad.length, 0, `the rock is in the corner (${pts.length} points; out: ${JSON.stringify(bad.slice(0, 3))})`);
      t.expect(Math.min(...pts.map((p) => -right(...p) - mouth.r)) > 2, 'and clear of the mouth\'s rail by ' + Math.min(...pts.map((p) => -right(...p) - mouth.r)).toFixed(2) + ' mm');
    },
  },
  {
    name: 'W3-S3-02 the tower stands on its summit: its legs come out of the rock, the Peak Trail lies on the lowest step where it shows, and the toys are where they were',
    node: true,
    async run(t) {
      const [t0, t1, top] = TOWER_ROCK.tiers, { x, y } = TOYS.tower;
      t.expect(t0.h < t1.h && t1.h < top.h, 'three steps up to the summit');
      for (let i = 1; i < TOWER_ROCK.tiers.length; i++) t.expect(TOWER_ROCK.tiers[i].pts.every((p) => inPoly(TOWER_ROCK.tiers[i - 1].pts, ...p)), 'step ' + i + ' stands on the one below');
      t.expect(inPoly(top.pts, x, y), 'the summit is under the tower');
      // toys.py: the legs stand 15.3 mm out from the middle at 2.6 mm up and 14.1 at 5 mm (11.5 mm drawn, 1.35 times as wide), the footings 17.6
      for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        t.expect(inPoly(t0.pts, x + sx * 17.6, y + sy * 17.6), 'a footing under the first step');
        t.expect(inPoly(t1.pts, x + sx * 14.1, y + sy * 14.1), 'a leg comes out of the second');
        t.expect(!inPoly(top.pts, x + sx * 13.0, y + sy * 13.0), 'and the summit is inside the legs (13 mm out at 7.5 mm up)');
      }
      const tr = trailOutline();
      t.expect(tr.every((p) => inPoly(t0.pts, ...p) && !inPoly(t1.pts, ...p)), 'the trail is on the first step, below the second');
      t.expect(TOWER_ROCK.trail.pts.length >= 4 && TOWER_ROCK.trail.w < 2, 'a narrow path along the foot');
    },
  },
  {
    name: 'W3-S3-02 in the game: the tower on its rock, the Arlington on its terrace, each bumper in its collar; the toys unmoved and the bumpers\' flare over the collars',
    async run(t) {
      await t.waitIdle(30000);
      const s0 = await t.state(); if (s0.view !== '3d') { t.log('3D view not active here'); return; }
      const L = (await t.game('landmarkInfo')).plinths;
      t.expect(L && L.tower && L.arlington && L.collars.length === 3, 'three kinds of seat: ' + JSON.stringify(L));
      const [x0, y0, x1, y1, lo, hi] = L.tower, tw = L.toys.tower;
      t.expect(x0 >= 429.9 && x1 <= 476.1 && y0 >= 462.4 && y1 <= 517.1 && Math.abs(lo) < 0.01 && hi <= TOWER_ROCK.tiers[2].h + 0.01 && hi > 7, 'the rock: ' + L.tower.join(', '));
      t.expect(tw && Math.abs(tw[4]) < 0.01 && x0 < TOYS.tower.x - 17 && x1 > TOYS.tower.x + 17 && y0 < TOYS.tower.y - 17 && y1 > TOYS.tower.y + 17, 'under the tower, which stands where it did: ' + JSON.stringify(tw));
      const [a0, b0, a1, b1, alo, ahi] = L.arlington, ar = L.toys.arlington;
      t.expect(Math.abs(alo) < 0.01 && Math.abs(ahi - ARL_TERRACE.h) < 0.01, 'the terrace ' + ARL_TERRACE.h + ' mm high: ' + L.arlington.join(', '));
      t.expect(ar && Math.abs(ar[4]) < 0.01 && a0 < ar[0] - 2 && a1 > ar[2] + 2 && b1 > ar[3] + 7 && b0 < ar[1], 'round the hotel, which stands where it did, and 8 mm behind it: ' + JSON.stringify(ar));
      L.collars.forEach((c, i) => {
        const b = L.toys.bumpers[i], mid = [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2], bm = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        t.expect(Math.hypot(mid[0] - bm[0], mid[1] - bm[1]) < 0.6 && (c[2] - c[0]) / 2 <= BUMPER_COLLAR.out[1] + 0.01 && (c[2] - c[0]) / 2 > b[2] - bm[0] + 3, `bumper ${i + 1}: its collar round it (${c.join(', ')}), out of its base (${b.join(', ')})`);
        t.expect(Math.abs(c[4]) < 0.01 && Math.abs(c[5] - BUMPER_COLLAR.h) < 0.01 && Math.abs(b[4]) < 0.01, 'low, and the bumper on the floor as it was');
      });
      // a hit's flare lies over the collar, not under it
      await t.game('newGame', { balls: 3, seed: 2 }); await t.game('pause'); await t.game('step', 60);
      const f = await t.page.evaluate(() => { const g = window.__game; g.act('clock', 600000); g.step(0); const rest = g.bumperInfo().map((b) => b.flare); g.act('switch', 'bumper2'); g.step(2); g.step(0); const hit = g.bumperInfo().map((b) => b.flare); g.act('clock', null); return { rest, hit }; });
      t.expect(f.hit[1][1] > 0.1 && f.hit[1][0] > BUMPER_COLLAR.h, 'a hit on bumper 2 flares over its collar: ' + JSON.stringify(f));
    },
  },
];

export const tests = [...seatTests];
