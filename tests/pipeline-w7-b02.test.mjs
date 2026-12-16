// Pipeline wave 7, batch W7-B02 (R4-A): the live name tags and the hit flash off the Central Avenue orbit lane, the feature labels and the balls
// (W6-S4-01, absorbing W6-S4-08 and W6-S1-04), and the Valley's two rule bugs: a Valley that drains to one ball says what it forfeits (W6-P-N02),
// and a tilted Valley earns no wizard credit (W6-P-N03, CD-WF6-26). Locked specifics: wf-6/CONTRACT.md sections 3.8 and 5 (R4-A), CD-WF6-06, CD-WF6-26.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';
import { gameTally, addTally, emptyTally, goalById } from '../src/js/progress.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import * as LBL from '../src/js/sim/labels.js';

const { allLabels, labelBox, labelScale } = LBL;

const T = compileTable(spec);
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------------------------- the Valley's rules
function inPlay(seed = 7, difficulty = 'standard') {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed, difficulty });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function hit(G, name, extra = {}) {
  const b = G.w.balls[0];
  G.w.events.push({ t: extra.t || 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500, ...extra });
  tick(G);
}
function drainOne(G) {
  const b = G.w.balls.find((q) => !(q.held && q.held.drained));
  if (!b) return;
  b.held = { sw: -1, drained: true, since: G.t };
  G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
  tick(G);
}
// a Valley in play with three balls held still, the four mode wins that lit it on the ladder, and `shots` shots made into its pot
function valley(seed, shots, difficulty = 'standard') {
  const G = inPlay(seed, difficulty);
  G.f.modesPlayed = [1, 1, 1, 1, 0, 0]; G.f.modesWon = [1, 1, 1, 1, 0, 0]; G.f.nextMode = 4;
  api.startValley(G);
  run(G, 3);
  for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } });
  for (let i = 0; i < shots; i++) hit(G, 'orbitTop', { t: 'roll' });
  G.ball.saveUntil = 0;
  return G;
}
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text + (c.sub ? ' · ' + c.sub : ''));
const round2 = (G) => goalById('round2').test(addTally(emptyTally(), gameTally(G)), gameTally(G), { difficulty: G.difficulty });
const fmt = (n) => n.toLocaleString('en-US');

export const tests = [
  {
    name: 'W6-P-N02 a Valley that drains to one ball with its pot uncollected says THE VAPORS CLEAR · UNCOLLECTED n (and sounds vaporsClear) before WIZARD MODE OVER; an empty or collected pot adds nothing; no rule changes',
    node: true,
    async run(t) {
      for (const difficulty of ['standard', 'expert']) {
        const G = valley(31, 3, difficulty), pot = G.mb.total;
        t.expect(pot > 0 && G.w.balls.length === 3, `${difficulty}: three balls up and an uncollected pot of ${pot}`);
        drainOne(G);
        t.expect(G.mb && G.mb.kind === 'valley', `${difficulty}: two balls left, the Valley runs on`);
        G.cues.length = 0;
        const score = G.player.score;
        drainOne(G);
        const said = dmds(G), clear = said.indexOf('THE VAPORS CLEAR · UNCOLLECTED ' + fmt(pot)), over = said.indexOf('WIZARD MODE OVER');
        t.equal(G.mb, null, `${difficulty}: one ball left ends the Valley`);
        t.expect(clear >= 0 && over > clear, `${difficulty}: the forfeited pot is said before WIZARD MODE OVER: ${said.join(' / ')}`);
        const snd = G.cues.filter((c) => c.k === 'sound').map((c) => c.name);
        t.expect(snd.includes('vaporsClear') && snd.indexOf('vaporsClear') < snd.indexOf('mbEnd'), `${difficulty}: vaporsClear, then mbEnd: ${snd.join(', ')}`);
        t.equal(G.player.score, score, `${difficulty}: the pot is not paid (no rule change)`);
        t.equal([G.f.wizards, G.f.round], [1, 1], `${difficulty}: the Valley ends as before: wizard counted, Round 2`);
      }
      // the last ball draining ends it the same way
      let G = valley(36, 2); const potL = G.mb.total;
      drainOne(G); drainOne(G); G.cues.length = 0;
      t.equal(G.mb, null, 'down to one ball');
      G = valley(37, 2); const potLast = G.mb.total;
      G.cues.length = 0; G.mb.cooldown = false;
      // all three drain in the same tick: endMultiball(G, true) from the last ball
      for (const b of G.w.balls) { b.held = { sw: -1, drained: true, since: G.t }; G.w.events.push({ t: 'drain', ball: b.id, x: 240 }); }
      tick(G);
      t.expect(dmds(G).includes('THE VAPORS CLEAR · UNCOLLECTED ' + fmt(potLast)), 'three balls drained at once: the pot is still said: ' + dmds(G).join(' / '));
      // nothing in the pot: no line
      G = valley(32, 0); drainOne(G); G.cues.length = 0; drainOne(G);
      t.expect(G.mb === null && !dmds(G).some((s) => /UNCOLLECTED|THE VAPORS CLEAR/.test(s)) && dmds(G).includes('WIZARD MODE OVER'), 'an empty pot: WIZARD MODE OVER alone: ' + dmds(G).join(' / '));
      // the pot cashed at the Vapors: nothing left to forfeit
      G = valley(33, 6);
      const h = T.holes.find((q) => q.name === 'vapors'), b = G.w.balls[0];
      b.held = { sw: h.sw, since: G.t }; Object.assign(b, { x: h.x, y: h.y, vx: 0, vy: 0 });
      G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 }); tick(G);
      t.expect(G.mb && G.mb.total === 0 && dmds(G).some((s) => s.startsWith('VALLEY COLLECTED')), 'six shots and the Vapors collect the pot');
      drainOne(G); G.cues.length = 0; drainOne(G);
      t.expect(!dmds(G).some((s) => /UNCOLLECTED/.test(s)), 'a collected pot: no UNCOLLECTED line: ' + dmds(G).join(' / '));
      // the timeout path is unchanged: said once, and not again when the cooldown ends
      G = valley(35, 2); const pot2 = G.mb.total; G.cues.length = 0; G.mb.end = G.t + 0.2; run(G, 0.4);
      t.equal(dmds(G).filter((s) => s.startsWith('THE VAPORS CLEAR')), ['THE VAPORS CLEAR · UNCOLLECTED ' + fmt(pot2)], 'a timeout says it once (W1-P-N01, as before)');
      drainOne(G); drainOne(G);
      t.expect(dmds(G).filter((s) => s.startsWith('THE VAPORS CLEAR')).length === 1 && dmds(G).includes('WIZARD MODE OVER'), 'and the cooldown that follows does not say it again: ' + dmds(G).join(' / '));
      t.expect(potL > 0, 'pot ' + potL);
    },
  },
  {
    name: 'W6-P-N02 Help says to cash the pot at the Vapors before the balls drain to one',
    node: true,
    async run(t) {
      const help = read('src/js/ui/screens.js');
      t.expect(/feed the pot; cash the pot at the Vapors before the balls drain to one/.test(help), 'the Help line for the Valley carries the clause');
      t.expect(/feed the pot; cash the pot at the Vapors before the balls drain to one/.test(read('index.html')), 'and the built game ships it');
    },
  },
  {
    name: 'W6-P-N02 (rulings 81, 10) the drained Valley\'s end, drain + vaporsClear + mbEnd struck in one instant, stays under the Valley gate of 0.75 at the shipped volume over the wizard piece in every order (loudest of 3 renders), as the timeout\'s vaporsClear + mbEnd does; no cue level changed',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const perms = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
      for (const set of [['drain', 'vaporsClear', 'mbEnd'], ['vaporsClear', 'mbEnd']]) {
        let worst = 0, at = '';
        for (const order of perms(set)) {
          const peaks = [];
          for (let k = 0; k < 3; k++) peaks.push((await t.page.evaluate(([n, w]) => window.__game.cueRender(n, { v: 1, seconds: 4, under: 'wizard', with: w }), [order[0], order.slice(1)])).peak);
          const p = Math.max(...peaks);
          t.log(`${order.join('+')} over the wizard piece: ${peaks.join(', ')}`);
          t.expect(p < 0.75, `${order.join('+')} over the wizard piece peaks at ${p} at the shipped volume, not under 0.75`);
          if (p > worst) { worst = p; at = order.join('+'); }
        }
        t.log(`${set.join('+')}: loudest order ${at} at ${worst}`);
      }
    },
  },
  {
    name: 'W6-P-N03 (CD-WF6-26) tilting out of the Valley earns no wizard credit and no Round Two goal, but still resets the mode ladder and advances the round; a Valley played out still counts',
    node: true,
    async run(t) {
      for (const [how, end] of [['drains to one ball', (G) => { drainOne(G); drainOne(G); }], ['drains its last ball', (G) => { drainOne(G); drainOne(G); drainOne(G); }]]) {
        const G = valley(41, 2);
        api.tilt(G);
        t.expect(G.player.tilted === true && G.mb && G.mb.kind === 'valley', `${how}: tilted in the Valley`);
        end(G);
        t.equal(G.mb, null, `${how}: the Valley is over`);
        t.equal(G.f.wizards, 0, `${how}: wizards unchanged (0)`);
        t.equal(round2(G), false, `${how}: the Round Two goal is not earned`);
        t.equal([G.f.modesPlayed, G.f.modesWon, G.f.nextMode, G.f.round], [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], 0, 1], `${how}: the ladder is reset and the round goes up (no soft-lock)`);
      }
      const G = valley(42, 2);
      drainOne(G); drainOne(G);
      t.equal([G.f.wizards, round2(G), G.f.round], [1, true, 1], 'untilted: the wizard is counted and Round Two is earned');
    },
  },
];

// the page: a fresh game, paused, its ball served and its save over (as pipeline-w6-b05); the flat table
const fresh = async (t, seed) => {
  await t.game('newGame', { balls: 3, seed }); await t.game('pause'); await t.game('step', 241);
  await t.game('setState', { ball: { saveUntil: 0 } }); await t.game('act', 'dmdClear'); await t.game('step', 1);
};
const toFlat = async (t) => { await t.game('act', 'tier', '2d'); await t.page.waitForFunction(() => document.body.dataset.view === '2d', null, { timeout: 30000 }); };

// ---------------------------------------------------------------------------------------------- W6-S4-01 the name tags and the hit flash
// What a tag or the hit flash may never cover (table mm, on the floor): the Central Avenue orbit lane and its wall (CD-WF6-06: never narrowed or
// moved), the four feature plates beside it fully grown, the thermometer's inserts, the bumpers' footprints; and, as before, the Arlington, its lock
// and Reserve Street. labels.js is read as a namespace, so that this file loads on a tree from before W7-B02 and its tests fail there.
const LAMPS = buildLamps(), LABS = allLabels(LAMPS);
const aabb = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const boxCorners = (b) => { const c = Math.cos(b.angle), s = Math.sin(b.angle); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, d]) => [b.x + a * b.hw * c - d * b.hh * s, b.y + a * b.hw * s + d * b.hh * c]); };
const plate = (text) => { const l = LABS.find((q) => q.text === text); return aabb(boxCorners(labelBox(l, labelScale(0.55, l.size, l.cap)))); };
const KEEP_OFF = {
  'the Central Avenue orbit lane': [14, 560, 62, 880],
  'the CENTRAL AVENUE plate': plate('CENTRAL AVENUE'), 'the THERMAL SPRINGS plate': plate('THERMAL SPRINGS'), 'the 143°F BOIL plate': plate('143°F BOIL'), 'the FIFTH SEASON plate': plate('FIFTH SEASON'),
  'the thermometer': aabb(LAMPS.filter((l) => /^temp\d$/.test(l.name)).flatMap((l) => [[l.x - l.size * 0.85, l.y - l.size * 0.85], [l.x + l.size * 0.85, l.y + l.size * 0.85]])),
  ...Object.fromEntries(T.circles.filter((c) => /^bumper\d$/.test(c.name || '')).map((c) => [`${c.name}'s footprint`, [c.x - c.r, c.y - c.r, c.x + c.r, c.y + c.r]])),
  'the Arlington': [213, 746, 272, 800], 'its lock': [224, 600, 262, 662], 'Reserve Street': [383, 683, 428, 762],
};
const meetsBox = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
// in the page the keep-off shapes are projected point by point (a box's corners, a bumper's rim) and a tag's or flash's box is tested against the
// convex shape they make on the canvas (separating axes), not against that shape's bounding box, which on the 3D table's perspective is far larger
const KEEP_PTS = Object.fromEntries(Object.entries(KEEP_OFF).map(([k, b]) => {
  const c = T.circles.find((q) => k.startsWith(q.name + "'"));
  return [k, c ? Array.from({ length: 24 }, (_, i) => [c.x + c.r * Math.cos((i * Math.PI) / 12), c.y + c.r * Math.sin((i * Math.PI) / 12)]) : [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]];
}));
const hull = (pts) => { const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1)); };
const meetsShape = (r, shape) => { const A = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], B = hull(shape);
  return ![A, B].some((P) => P.some((p, i) => { const q = P[(i + 1) % P.length], n = [p[1] - q[1], q[0] - p[0]], on = (S) => S.map((v) => v[0] * n[0] + v[1] * n[1]), a = on(A), b = on(B); return Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a); })); };

tests.push(
  {
    name: 'W6-S4-01 check-layout holds every live tag and every hit flash off the Central Avenue orbit lane, the CENTRAL AVENUE, THERMAL SPRINGS, 143°F BOIL and FIFTH SEASON plates, the thermometer and the bumpers (as well as the Arlington, its lock and Reserve Street), on a phone and a desktop; tags in their banks\' bands from x 86 and flashes from x 90 (>= 72 mm: the orbit wall at 62 and a ball\'s radius)',
    node: true,
    async run(t) {
      const r = spawnSync(process.execPath, ['tools/check-layout.mjs'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
      t.equal(r.status, 0, 'check-layout passes: ' + (r.stdout || '').trim().split('\n').slice(-3).join(' | '));
      t.expect(/off the orbit lane, four plates, the thermometer and the bumpers; 24 hit flashes the same/.test(r.stdout), 'and checks the tags and the flashes against them');
      const src = read('tools/check-layout.mjs');
      for (const shape of ['[390, 665]', '[390, 709]', '[496, 800]']) t.expect(src.includes(shape), 'new phone cabinet, original phone and desktop are checked: ' + shape);
      for (const k of ['the_Central_Avenue_orbit_lane: [14, 560, 62, 880]', "plate('CENTRAL AVENUE')", "plate('THERMAL SPRINGS')", "plate('143°F BOIL')", "plate('FIFTH SEASON')", 'the_thermometer', '_footprint']) t.expect(src.includes(k), 'TAG_KEEP_OFF holds ' + k);
      const B = LBL.TAG_BANDS;
      t.expect(Array.isArray(B) && B[0].x[0] >= 72 && (B[0].flashX || B[0].x)[0] >= 72, 'the left bank\'s tags and flash start 72 mm or more from the rail: ' + JSON.stringify(B && B[0]));
      // the same boxes here: all eight tags at a phone's and a desktop's scale, and every flash at its widest
      for (const k of [0.6, 0.72]) {
        const L = LBL.nameTagLayout(0xff, (i) => [((BATHHOUSES[i].length * 0.75 + (2 * Math.round(LBL.NAME_TAG.pad * 84) + 12) / 84) * LBL.NAME_TAG.px) / k, (LBL.NAME_TAG.px * (LBL.NAME_TAG.k || 128 / 84)) / k]);
        for (const q of L) for (const [what, b] of Object.entries(KEEP_OFF)) t.expect(!meetsBox([q.x - q.w / 2, q.y - q.h / 2, q.x + q.w / 2, q.y + q.h / 2], b), `${k} px/mm: the ${BATHHOUSES[q.i]} tag keeps off ${what}`);
      }
      if (LBL.nameFlashAt) for (let i = 0; i < 8; i++) for (const w of [60, 200]) {
        const at = LBL.nameFlashAt(i, w), box = [at.x - (w * at.s) / 2, at.y - (w * at.s) / 8, at.x + (w * at.s) / 2, at.y + (w * at.s) / 8];
        for (const [what, b] of Object.entries(KEEP_OFF)) t.expect(!meetsBox(box, b), `the ${BATHHOUSES[i]} flash (${w} mm) keeps off ${what}`);
      }
    },
  },
  {
    name: 'W6-S4-01 in 3D and on the flat table, with all eight houses live (Grand Soak), no tag covers the orbit lane, a feature plate, the thermometer, a bumper, the Arlington, its lock or Reserve Street; a ball under a tag is drawn over it (pixels); every hit flash keeps off the same; a house\'s tag hides while its own flash is up',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true, callouts: false });
      for (const tier of ['3d', '2d']) {
        if (tier === '2d') await toFlat(t);
        else if ((await t.state()).view !== '3d') { t.log('no 3D view here'); continue; }
        // the keep-off boxes on this canvas
        const scr = await t.page.evaluate((K) => { const g = window.__game, out = {}; for (const [k, pts] of Object.entries(K)) out[k] = pts.map(([x, y]) => g.viewScreen(x, y, 0)); return out; }, KEEP_PTS);
        await fresh(t, 4);
        await t.game('act', 'multiball', 'soak'); await t.game('step', 30); await t.game('act', 'dmdClear');
        const info = await t.page.evaluate(() => { const g = window.__game; g.step(0); return g.tagInfo(); });
        t.equal(info.tags.map((q) => q.i), [0, 1, 2, 3, 4, 5, 6, 7], `${tier}: Grand Soak: a tag for every house`);
        for (const q of info.tags) for (const [what, b] of Object.entries(scr)) t.expect(!meetsShape(q.rect, b), `${tier}: the ${q.name} tag keeps off ${what} (${q.rect.map(Math.round)})`);
        t.log(`${t.viewport} ${tier}: ` + info.tags.map((q) => `${q.name} ${q.px} px ${q.rect.map(Math.round)}`).join('; '));
        await t.shot('w7-b02-tags-grand-soak-' + tier);
        // a ball under a tag: the pixels over the ball's middle, with the ball there (F1), with no ball there (the plaque), and the same ball in open
        // play where no tag is (the ball): the frame with the ball under the tag must look like the ball, not like the plaque
        const disc = (ms, x, y, put) => t.page.evaluate(([at, x, y, put]) => {
          const g = window.__game; g.act('clearBalls'); g.act('addBall', put[0], put[1]); g.act('clock', at); g.step(0);
          const cv = document.getElementById(document.body.dataset.view === '2d' ? 'c2d' : 'gl'), rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
          const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height; const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
          const [sx, sy] = g.viewScreen(x, y, document.body.dataset.view === '2d' ? 0 : 13.5), r = 0.3 * 13.5 * g.viewScale(x, y) * k, cx = sx * k, cy = sy * k;
          const x0 = Math.floor(cx - r), y0 = Math.floor(cy - r), n = Math.ceil(2 * r) + 1, d = c2.getImageData(x0, y0, n, n).data, out = [];
          for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (Math.hypot(x0 + i - cx, y0 + j - cy) <= r) { const o = (j * n + i) * 4; out.push(d[o], d[o + 1], d[o + 2]); }
          return out;
        }, [ms, x, y, put]);
        const dist = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
        const probes = [info.tags.find((q) => q.i === 0), info.tags.find((q) => q.i === 6)];
        const seen = [];
        for (const q of probes) seen.push({ q, plaque: await disc(900000, q.x, q.y, [250, 300]), over: await disc(900000, q.x, q.y, [q.x, q.y]) });
        await t.shot('w7-b02-ball-over-tag-' + tier);
        await fresh(t, 4);
        for (const s of seen) {
          const ball = await disc(900000, s.q.x, s.q.y, [s.q.x, s.q.y]), dp = dist(s.plaque, ball), d1 = dist(s.over, ball);
          t.expect(dp > 20, `${tier}: the probe at ${s.q.name}'s tag is on its plaque (the plaque against the ball: ${dp.toFixed(1)} of 255)`);
          t.expect(d1 < 0.5 * dp, `${tier}: a ball under the ${s.q.name} tag is drawn over it: the frame there is ${d1.toFixed(1)} from the ball and ${dp.toFixed(1)} from the plaque`);
          t.log(`${t.viewport} ${tier} ${s.q.name}: ball under the tag vs the ball ${d1.toFixed(1)}, the plaque vs the ball ${dp.toFixed(1)}`);
        }
        if (tier !== '3d') continue;
        // every hit flash, at the end of its hold (risen), keeps off the same boxes
        let clock = 950000;
        for (const b of BATHHOUSES) {
          const n = await t.page.evaluate(([h, c]) => { const g = window.__game; g.act('clock', c); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bh' + h); g.step(2); g.act('clock', c + 600); g.step(0); return g.nameInfo(); }, [b, clock]);
          t.expect(n.visible && n.name === b.toUpperCase(), `${b}: its flash is up`);
          for (const [what, box] of Object.entries(scr)) t.expect(!meetsShape(n.rect, box), `${b}: its flash keeps off ${what} (${n.rect.map(Math.round)})`);
          clock += 5000;
        }
        // a house's tag hides while its own flash is up: Superior is hit in the Valley (it leaves the Row's unhit houses), then made unhit again
        // while its name flies (a crafted state: in play a hit house is no longer live, so its tag has gone anyway)
        await fresh(t, 4);
        await t.game('setState', { features: { row: [0, 0, 0, 0, 0, 0, 0, 0] } });
        await t.game('act', 'multiball', 'valley'); await t.game('step', 2); await t.game('act', 'dmdClear');
        const hid = await t.page.evaluate((c) => {
          const g = window.__game; g.act('clock', c); g.act('placeBall', 300, 400, 0, 0); g.act('switch', 'bhSuperior'); g.step(2);
          g.setState({ features: { row: [0, 0, 0, 0, 0, 0, 0, 0] } }); g.act('clock', c + 300); g.step(0);
          const a = g.tagInfo(), n = g.nameInfo();
          g.act('clock', c + 1500); g.step(0); const b = g.tagInfo();
          return { flash: n.visible && n.name, during: a.tags.map((q) => [q.i, q.visible]), after: b.tags.map((q) => [q.i, q.visible]) };
        }, 990000);
        t.equal(hid.flash, 'SUPERIOR', 'Superior\'s flash is up');
        t.equal(hid.during, [[0, false], [1, true], [2, true], [3, true], [4, true], [5, true], [6, true], [7, true]], 'its tag is hidden while its flash is up, the others shown');
        t.equal(hid.after, [[0, true], [1, true], [2, true], [3, true], [4, true], [5, true], [6, true], [7, true]], 'and shown again once the flash has gone');
        await t.game('act', 'clock', null);
      }
    },
  },
);
