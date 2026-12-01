// Pipeline wave 2, hotfix batch W2-B23 (owner decisions OQ-WF7-W2-01 and 02, rulings 38 to 41).
// OQ-WF7-W2-01 (ruling 30's Arlington reach, W1-S2-01): lock 1 is lit when a game starts and again when an Arlington multiball ends, on top
// of the one-ramp-a-lock ladder; nothing else lights it, and it never stacks onto a lock already lit or banked.
// OQ-WF7-W2-02 (W3-P-N02, W3-S3-02 part 5): the Vapors stands 15 mm behind its scoop, a stone wedge inside its lane's V (CD-WF3-07), its rear and
// sides dressed in stone courses over a hedge line and its forecourt in terrazzo; the SUPERIOR name stands at the foot of its own target.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BANK } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, LOCK_RAMPS } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, COACH_SPOT } from '../src/js/sim/lamps.js';
import { allLabels, BATH_MAX_SCALE } from '../src/js/sim/labels.js';
import { TOYS } from '../src/js/gfx/hardware.js';

const T = compileTable(spec), LAMPS = buildLamps();
const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// a model in art-src/models, part by part: its material, its points [x, y, z] in model mm (z up, y back from its front), its triangles and their normals
function glb(name) {
  const b = fs.readFileSync(path.join(GAME, 'art-src', 'models', name + '.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const read = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }[a.componentType];
    return Array.from({ length: a.count }, (_, q) => Array.from({ length: k }, (_, c) => bin[get]((v.byteOffset || 0) + (a.byteOffset || 0) + q * (v.byteStride || k * size) + c * size)));
  };
  return j.nodes.filter((q) => q.mesh != null).flatMap((q) => j.meshes[q.mesh].primitives.map((p) => {
    const tr = q.translation || [0, 0, 0], pts = read(p.attributes.POSITION).map(([x, y, z]) => [(x + tr[0]) * 1000, -(z + tr[2]) * 1000, (y + tr[1]) * 1000]), ids = read(p.indices).map((r) => r[0]), tris = [];
    const ca = p.attributes.COLOR_0 != null ? j.accessors[p.attributes.COLOR_0] : null, one = ca && ca.normalized ? { 5121: 255, 5123: 65535 }[ca.componentType] || 1 : 1;
    const cols = ca ? read(p.attributes.COLOR_0).map((c) => c.slice(0, 3).map((x) => x / one)) : null;
    for (let i = 0; i < ids.length; i += 3) {
      const P = [pts[ids[i]], pts[ids[i + 1]], pts[ids[i + 2]]], u = P[1].map((c, k) => c - P[0][k]), v = P[2].map((c, k) => c - P[0][k]);
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c);
      const col = cols ? [0, 1, 2].map((k) => (cols[ids[i]][k] + cols[ids[i + 1]][k] + cols[ids[i + 2]][k]) / 3) : [1, 1, 1];
      if (l > 1e-9) tris.push({ p: P, n: c.map((q) => q / l), col });
    }
    return { mat: j.materials[p.material].name, pts, tris };
  }));
}

// one ball in play, held still mid-table
function inPlay(seed = 7, o = {}) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, ...o });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const lockState = (G) => [G.f.locks, G.f.locksLit, G.f.lockRamps];
const lockLamps = (G) => [0, 1, 2].map((i) => lampStates(G, LAMPS, G.t, false)['lockLamp' + i] > 0);
function sink(G, hole) {
  const h = T.holes.find((q) => q.name === hole);
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; b.vx = b.vy = 0;
  G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 });
  tick(G);
}

export const tests = [
  {
    name: 'OQ-WF7-W2-01 a game starts with lock 1 lit, its lamp too, on every difficulty and in practice; the attract table has none, and the ramps still light the next locks one a ramp',
    node: true,
    async run(t) {
      t.equal(LOCK_RAMPS, [1, 1, 1], 'the ladder under it is W2-B22\'s one ramp a lock');
      const A = createGame(T, { seed: 3 });
      t.equal(lockState(A), [0, 0, 0], 'the attract table (no game) has no lock lit');
      for (const o of [{ difficulty: 'easy' }, { difficulty: 'standard' }, { difficulty: 'expert' }, { practice: true }, { firstMode: 4 }]) {
        const G = inPlay(11, o), say = JSON.stringify(o) + ': ';
        t.equal(lockState(G), [0, 1, 0], say + 'lock 1 lit at the start, none banked, no ramp toward the next');
        t.equal(lockLamps(G), [true, false, false], say + 'the first lock lamp shows it, the other two are dark');
        sink(G, 'lock');
        t.equal([G.f.locks, G.f.locksLit, G.mb], [1, 0, null], say + 'shot at the Arlington, it locks ball 1');
      }
      // a second game on the same table starts the same way, whatever the first left
      const G = inPlay(12);
      G.f.locks = 2; G.f.locksLit = 1;
      newGame(G, { seed: 13 });
      t.equal(lockState(G), [0, 1, 0], 'the next game starts with lock 1 lit again, not with the last game\'s locks');
    },
  },
  {
    name: 'OQ-WF7-W2-01 after each Arlington multiball lock 1 is lit again: ended by the drain to one ball (the restart offer), by endMultiball, after a restart; never stacked, and Grand Soak and the Valley light none',
    node: true,
    async run(t) {
      // three locks start it: the locks go to 0 and none is lit while it runs
      const G = inPlay(21);
      G.f.locks = 2; G.f.locksLit = 1;
      sink(G, 'lock');
      t.equal([G.mb && G.mb.kind, G.f.locks, G.f.locksLit], ['arlington', 0, 0], 'the third lock starts the Arlington, locks reset');
      t.equal(lockLamps(G), [false, false, false], 'no lock lamp is lit while the multiball runs');
      run(G, 4); G.ball.saveUntil = 0;   // its balls fed, past its ball save: drain them one by one
      for (let k = 0; k < 6 && G.mb; k++) { const b = G.w.balls.find((q) => !(q.held && q.held.drained)); b.held = { sw: -1, drained: true, since: G.t }; G.w.events.push({ t: 'drain', ball: b.id, x: 240 }); tick(G); }
      t.expect(G.mb === null && G.ball.mbRestart && G.ball.mbRestart.kind === 'arlington', 'down to one ball, it ends with the restart offer');
      t.equal(lockState(G), [0, 1, 0], 'and lock 1 is lit again');
      t.equal(lockLamps(G), [true, false, false], 'its lamp with it');
      // shot inside the window, the restart comes first; when the restarted one ends, still one lock lit
      sink(G, 'lock');
      t.expect(G.mb && G.mb.kind === 'arlington' && G.mb.restarted, 'the Arlington shot inside the window restarts the multiball, it does not lock');
      api.endMultiball(G);
      t.equal(lockState(G), [0, 1, 0], 'the restarted Arlington ends: lock 1 lit, not two');
      // ended any other way (endMultiball: a tilt, the last ball)
      const H = inPlay(22);
      H.f.locksLit = 0;
      api.startArlington(H); api.endMultiball(H);
      t.equal(lockState(H), [0, 1, 0], 'an Arlington ended by endMultiball lights lock 1');
      // the other multiballs light none
      for (const [kind, start] of [['soak', api.startGrandSoak], ['valley', api.startValley]]) {
        const K = inPlay(23);
        K.f.locksLit = 0;
        start(K); t.equal(K.mb && K.mb.kind, kind, kind + ' runs');
        api.endMultiball(K);
        t.equal(lockState(K), [0, 0, 0], kind + ': ending it lights no lock');
      }
      // and one already lit or banked is left as it is
      const M = inPlay(24);
      M.f.locks = 1; M.f.locksLit = 0;
      api.startArlington(M); api.endMultiball(M);
      t.equal(lockState(M), [1, 0, 0], 'with a ball already locked, nothing is added');
    },
  },
  {
    name: 'OQ-WF7-W2-01 the first-game tips with lock 1 lit from the first serve: the opening runs plunge, flip, goal and vapors as before, the lock lamp lit through it, and the lock tip comes once, after it',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => ['settings', 'stats', 'resume', 'scores', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload(); await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.game('pause'); await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().shown && window.__game.coach().stepId === 'plunge', null, { timeout: 6000 });
      let s = await t.state();
      t.expect(s.features.lockLit && s.lamps.lockLamp0 > 0, 'lock 1 is lit on the first serve, and its lamp: ' + s.lamps.lockLamp0);
      const seen = [];
      const until = async (id) => { await t.page.waitForFunction((q) => window.__game.coach().stepId === q, id, { timeout: 6000 }); seen.push(id); };
      await t.game('act', 'plunge', 0.9); await t.game('step', 100);
      await until('flip');
      await t.game('act', 'clearBalls'); await t.waitFrames(2);
      if (t.viewport === 'mobile') await t.tap([100, 600]); else await t.page.keyboard.press('z');
      await t.game('step', 100);
      await until('goal');
      await t.game('step', 100); await t.game('act', 'switch', 'bhSuperior'); await t.game('step', 4);
      await until('vapors');
      s = await t.state();
      t.expect(s.lamps.arrowLock > COACH_SPOT.dimArrow, 'a lit lock is a shot to make: the spotlight does not dim its arrow (' + s.lamps.arrowLock + ')');
      let c = await t.game('coach');
      t.expect(!c.shownIds.includes('lock'), 'the opening was not broken off for the lock tip: ' + seen.join(' > '));
      await t.game('act', 'clearBalls'); await t.game('step', 760);   // the vapors tip runs out (6 s); no ball on the table, so nothing more yet
      await t.page.waitForFunction(() => { const q = window.__game.coach(); return !q.active && q.armed; }, null, { timeout: 6000 });
      c = await t.game('coach');
      t.equal([c.active, c.armed, c.shownIds.includes('lock')], [false, true, false], 'the opening is over, the tips still armed, the lock tip still to come');
      await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('step', 2);
      await until('lock');
      c = await t.game('coach');
      t.expect(/Arlington/.test(c.text) && c.shown, 'then the lock tip: ' + c.text);
      await t.game('act', 'clearBalls'); await t.game('step', 700);   // it runs out (5 s)
      await t.page.waitForFunction(() => !window.__game.coach().active, null, { timeout: 6000 });
      await t.game('act', 'placeBall', 250, 500, 0, 0); await t.game('step', 2); await t.waitFrames(2);
      c = await t.game('coach');
      t.expect(c.stepId !== 'lock' && c.shownIds.filter((q) => q === 'lock').length === 1, 'and only once: ' + JSON.stringify([c.stepId, c.shownIds]));
    },
  },
  // ---------------------------------------------------------------------------------------------- OQ-WF7-W2-02 (W3-P-N02, W3-S3-02 part 5)
  {
    name: 'OQ-WF7-W2-02 the Vapors stands 15 mm behind its scoop, 1 mm or more clear of its lane\'s guides and over none of its hole, and the SUPERIOR name, at the foot of its own target, is seen clear of it (check-layout)',
    node: true,
    async run(t) {
      t.equal(TOYS.vapors.back, 15, 'it stands 15 mm behind the scoop\'s middle (8 before)');
      const r = spawnSync(process.execPath, ['tools/check-layout.mjs', '--vapors'], { cwd: GAME, encoding: 'utf8' });
      const m = /the Vapors: (-?[\d.]+) mm from its lane's guides, (\d+) points over its hole/.exec(r.stdout);
      t.expect(!!m, 'check-layout measures it: ' + r.stdout.slice(0, 300));
      if (m) { t.expect(+m[1] >= 0.99, 'clear of the guides by ' + m[1] + ' mm (1 mm)'); t.equal(+m[2], 0, 'nothing of it over the hole'); }
      t.equal(r.status, 0, 'and check-layout passes: ' + r.stdout.trim().split('\n').slice(-3).join(' | '));
      const sup = allLabels(LAMPS).find((l) => l.text === 'SUPERIOR'), { a, b } = BANK, L = Math.hypot(b[0] - a[0], b[1] - a[1]);   // the left bank as built (W6-S2-02 re-angled it from (117,650)-(203,694))
      const along = ((sup.x - a[0]) * (b[0] - a[0]) + (sup.y - a[1]) * (b[1] - a[1])) / L / L, out = Math.abs(((sup.x - a[0]) * (b[1] - a[1]) - (sup.y - a[1]) * (b[0] - a[0])) / L);
      t.expect(Math.abs(along - 0.125) < 0.01 && out < 12, `SUPERIOR stands under its own target, at its foot: ${(along * 100).toFixed(1)}% along the bank (12.5), ${out.toFixed(1)} mm out`);
      t.equal(sup.cap, BATH_MAX_SCALE, 'and keeps its phone enlargement, as the other names');
    },
  },
  {
    name: 'OQ-WF7-W2-02 the Vapors is a stone wedge inside its lane\'s V: its rear and sides in stone courses over a hedge line and its forecourt in terrazzo, all colour bands (in the vertex colour: no footprint, material or draw part of their own); the sign as big and as high as before',
    node: true,
    async run(t) {
      const m = glb('vapors'), S = TOYS.vapors.scale[0] / 1000, side = (y) => 10.7 - 0.875 * y, REAR = 11.2;   // toys.py VAP_SIDE and the wedge's rear (model mm)
      const low = m.flatMap((p) => p.pts).filter(([, , z]) => z < 11.0 - 0.01), wide = low.filter(([x, y]) => Math.abs(x) > side(y) + 0.02);
      t.equal(wide.length, 0, 'under the guides\' rolled tops (11 model mm, 13.75 on the table) nothing stands out of the V: ' + JSON.stringify(wide.slice(0, 3)));
      t.equal(m.map((p) => p.mat).sort(), ['brass', 'canopy_white', 'glass_lit', 'neon_coral', 'neon_turquoise', 'sign_body', 'sign_panel', 'starburst_gold', 'vapors_stone'], 'its parts: the bands are no materials or draw parts of their own (W3-S4-03: 50 materials at most)');
      const tris = (k) => m.filter((p) => p.mat === k).flatMap((p) => p.tris), onWall = (q) => q.p.every(([x, y]) => Math.abs(Math.abs(x) - side(y)) < 0.02 || Math.abs(y - REAR) < 0.02);
      const walls = tris('vapors_stone').filter((q) => onWall(q) && q.n[1] > -0.5 && Math.abs(q.n[2]) < 0.1), between = (q, z0, z1) => q.p.every((v) => v[2] >= z0 - 0.01 && v[2] <= z1 + 0.01);
      const green = (c) => c[1] > 1.8 * c[0] && c[1] > 1.8 * c[2], warm = (c) => c[2] < 0.9 * c[0], plain = (c) => Math.abs(c[2] - c[0]) < 0.03 && Math.abs(c[1] - c[0]) < 0.03;
      const foot = walls.filter((q) => between(q, 0.4, 2.2)), up = walls.filter((q) => between(q, 2.2, 11.0));
      t.expect(foot.length > 0 && foot.every((q) => green(q.col)), 'its rear and sides are hedge green at their foot (0.4 to 2.2 mm): ' + JSON.stringify(foot.slice(0, 2).map((q) => q.col.map((x) => +x.toFixed(2)))));
      const dark = up.filter((q) => warm(q.col)), light = up.filter((q) => plain(q.col)), levels = new Set(dark.map((q) => Math.min(...q.p.map((v) => v[2])).toFixed(1)));
      t.expect(dark.length > 0 && light.length > 0 && dark.length + light.length === up.length, 'over it, stone courses in two tones and nothing else: ' + [dark.length, light.length, up.length].join(' / '));
      t.expect(levels.size >= 4, 'the darker courses are four or more, between lighter ones: ' + [...levels].sort().join(', '));
      const front = tris('vapors_stone').filter((q) => q.n[1] < -0.9);
      t.expect(front.length > 0 && front.every((q) => !green(q.col) && !warm(q.col)), 'its front stays plain stone round the lobby');
      const court = tris('canopy_white').filter((q) => q.p.every((v) => v[2] <= 0.41) && q.n[2] > 0.9 && q.p.some((v) => v[1] < 0.01));   // its top, from the front edge (the lobby's sill is white)
      t.expect(court.length > 0 && court.every((q) => warm(q.col)), 'the forecourt is terrazzo, warmer than the canopy\'s white: ' + JSON.stringify(court.slice(0, 1).map((q) => q.col.map((x) => +x.toFixed(2)))));
      const canopy = tris('canopy_white').filter((q) => q.p.every((v) => v[2] >= 7.2 - 0.01 && v[2] <= 7.8 + 0.01));
      t.expect(canopy.length > 0 && canopy.every((q) => !warm(q.col)), 'and the canopy stays white');
      const sign = m.filter((p) => p.mat === 'sign_panel').flatMap((p) => p.pts), span = (k) => Math.max(...sign.map((v) => v[k])) - Math.min(...sign.map((v) => v[k]));
      t.expect(span(0) >= 34.4 - 0.01, 'the sign is as wide as before (34.4 mm): ' + span(0).toFixed(2));
      t.expect(Math.hypot(span(1), span(2)) >= 10.2 - 0.01, 'and as tall (10.2 mm, leaning): ' + Math.hypot(span(1), span(2)).toFixed(2));
      t.expect(Math.min(...sign.map((v) => v[2])) * S >= 16, 'and starts 16 mm or more over the table: ' + (Math.min(...sign.map((v) => v[2])) * S).toFixed(1));
    },
  },
];
