// Pipeline wave 4, batch W4-B29: WF-2 discovery_sightlines. W2-S3-13: a painted spring path (pale tufa stepping stones) leads the eye up the
// alley left of the Row into the Thermal Springs bumpers, flat paint only, no new switch (CD-WF2-06). W2-S5-04 (the rest of it): the backglass
// panel (#glass) takes a subtle halo for the 143 F Boil, a multiball and the Valley of the Vapors; a border and glow round the panel only, the
// painting itself untouched and undimmed (CD-WF2-01), and no transition under Reduced Motion. (W2-S5-01, W2-S5-03 and the Scrapbook half of
// W2-S5-04 were already on the branch: see the batch report.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { LAYER } from '../src/js/sim/physics.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { allLabels, labelBox, labelScale } from '../src/js/sim/labels.js';
import { paintPlayfield, SPRING_TONES } from '../src/js/gfx/playfield.js';
import { SPRING_PATH, springStones, BUMPER_COLLAR } from '../src/js/gfx/hardware.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec), L = buildLamps(T), S = springStones();
const toSeg = (s, x, y) => { const dx = s.bx - s.ax, dy = s.by - s.ay, q = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - s.ax - q * dx, y - s.ay - q * dy); };
// a stone's box (table mm), as large as its turned ellipse reaches
const stoneBox = (s) => { const a = s.len / 2, b = s.wid / 2, ex = Math.hypot(a * Math.cos(s.a), b * Math.sin(s.a)), ey = Math.hypot(a * Math.sin(s.a), b * Math.cos(s.a)); return [s.x - ex, s.y - ey, s.x + ex, s.y + ey]; };
const apart = (p, q, gap = 0) => p[2] + gap <= q[0] || q[2] + gap <= p[0] || p[3] + gap <= q[1] || q[3] + gap <= p[1];
const labelAt = (text) => { const l = allLabels(L).find((q) => q.text === text), b = labelBox(l, labelScale(0.01, l.size, l.cap)), up = Math.abs(Math.sin(b.angle)) > 0.5, [a, c] = up ? [b.hh, b.hw] : [b.hw, b.hh]; return [b.x - a, b.y - c, b.x + a, b.y + c]; };
const shot = async (t, name) => { const d = path.resolve(GAME, 'screenshots', 'w4-b29', t.viewport); fs.mkdirSync(d, { recursive: true }); await t.page.screenshot({ path: path.join(d, name + '.png') }); };

// a canvas that records what is drawn, with the fill and the alpha of each call
function fakeCanvas() {
  const calls = [];
  const ctx = () => {
    const st = { globalAlpha: 1 };
    const get = (o, k) => (k in o ? o[k] : /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k === 'measureText' ? (q) => ({ width: q.length * 5 }) : (...a) => { calls.push({ k, a, fill: st.fillStyle, stroke: st.strokeStyle, alpha: st.globalAlpha }); });
    return new Proxy(st, { get, set: (o, k, v) => { o[k] = v; return true; } });
  };
  globalThis.document = { createElement: () => { const c = ctx(); return { width: 0, height: 0, getContext: () => c }; } };
  return { calls, done() { delete globalThis.document; } };
}

export const tests = [
  {
    name: 'W2-S3-13 node: the spring path climbs the alley between Central Avenue\'s wall and the Superior end of the Row into the Thermal Springs bumpers, growing toward them, clear of every wall, post, bumper collar, insert, the thermometer and the lettering',
    node: true,
    async run(t) {
      t.equal(S.length, SPRING_PATH.n, SPRING_PATH.n + ' stones');
      t.expect(S.length >= 10, 'enough stones to read as a path');
      const orbit = T.segs.find((s) => s.name === 'orbitWall'), sup = T.segs.find((s) => s.name === 'bhSuperior');
      const [b1, b3] = ['bumper1', 'bumper3'].map((n) => T.circles.find((c) => c.name === n));
      // it starts in the alley's mouth, between the wall and the Row's left end, and ends at the springs
      const first = S[0], last = S[S.length - 1];
      t.expect(first.x > orbit.ax + orbit.r + 8 && first.x < Math.min(sup.ax, sup.bx) - 8 && first.y < 680, 'it starts in the alley mouth: ' + first.x.toFixed(1) + ', ' + first.y.toFixed(1));
      const toSprings = (s) => Math.min(...[b1, b3].map((c) => Math.hypot(s.x - c.x, s.y - c.y)));
      t.expect(toSprings(last) < 50 && toSprings(first) > 150, `it leads into the springs: ${toSprings(first).toFixed(0)} mm from the nearest bumper at the mouth, ${toSprings(last).toFixed(0)} mm at its end`);
      for (let i = 1; i < S.length; i++) {
        t.expect(toSprings(S[i]) < toSprings(S[i - 1]) + 0.01, 'stone ' + i + ' is no further from the springs than the one before');
        t.expect(S[i].len > S[i - 1].len && S[i].wid > S[i - 1].wid, 'stone ' + i + ' is a little larger than the one before');
        const gap = Math.hypot(S[i].x - S[i - 1].x, S[i].y - S[i - 1].y);
        t.expect(gap > (S[i].len + S[i - 1].len) / 2 + 2 && gap < 20, `stone ${i}: stepping stones, apart but close (${gap.toFixed(1)} mm)`);
      }
      // nothing a ball touches stands on it, and it lies off every solid part, so the 3D hardware does not hide it
      for (const [i, s] of S.entries()) {
        const r = s.len / 2 + 1;
        for (const q of T.segs) if (q.mask & LAYER.FIELD) t.expect(toSeg(q, s.x, s.y) > q.r + r, `stone ${i} is off ${q.name || 'a wall'}: ${(toSeg(q, s.x, s.y) - q.r).toFixed(1)} mm`);
        for (const c of T.circles) if (c.mask & LAYER.FIELD) t.expect(Math.hypot(s.x - c.x, s.y - c.y) > (c.kind === 7 || /bumper/.test(c.name || '') ? BUMPER_COLLAR.out[1] : c.r) + r, `stone ${i} is off ${c.name || 'a post'} and its collar`);
        const box = stoneBox(s);
        for (const l of L) t.expect(apart([l.x - l.size, l.y - l.size, l.x + l.size, l.y + l.size], box, 1), `stone ${i} is clear of insert ${l.name}`);
        t.expect(apart([81.4, 767.6, 102.6, 889.6], box, 1), `stone ${i} is clear of the painted thermometer`);
        for (const tx of ['THERMAL SPRINGS', '143°F BOIL', 'SUPERIOR', 'CENTRAL AVENUE', 'HALE']) t.expect(apart(labelAt(tx), box, 0.5), `stone ${i} is clear of ${tx} as large as it grows`);
      }
      // CD-WF2-06: no switch, trigger, hole or target came with it
      t.expect(!T.triggers.some((q) => /spring|feed|path/i.test(q.name || '')) && !Object.keys(T.sw).some((n) => /spring|feed|path/i.test(n)), 'no Spring Feed switch: ' + Object.keys(T.sw).join(' '));
      t.equal(spec.triggers.length, 17, 'the table\'s triggers are the 17 it had');
    },
  },
  {
    name: 'W2-S3-13 node: the painting draws each stone where springStones() puts it, under the keylines, a little brighter up the path',
    node: true,
    async run(t) {
      const f = fakeCanvas();
      try {
        paintPlayfield(T, L, {}, 2);
        const X = (x) => x * 2, Y = (y) => (T.height - y) * 2;
        const stones = f.calls.filter((q) => q.k === 'ellipse' && SPRING_TONES.includes(q.fill));
        t.equal(stones.length, S.length, 'one painted stone per stone');
        const ok = stones.every((q, i) => Math.abs(q.a[0] - X(S[i].x)) < 0.01 && Math.abs(q.a[1] - Y(S[i].y)) < 0.01 && Math.abs(q.a[2] - S[i].len) < 0.01 && Math.abs(q.a[3] - S[i].wid) < 0.01 && Math.abs(q.a[4] + S[i].a) < 1e-9);
        t.expect(ok, 'each where and as big as springStones() says, turned along the path');
        const fills = f.calls.filter((q) => q.k === 'fill' && SPRING_TONES.includes(q.fill)).map((q) => q.alpha);
        t.expect(fills.length === S.length && fills.every((a, i) => i === 0 || a > fills[i - 1]) && fills[0] >= 0.4 && fills[fills.length - 1] <= 0.75, 'subtle, and brighter toward the springs: ' + fills.map((a) => a.toFixed(2)).join(' '));
        const firstStone = f.calls.indexOf(stones[0]), firstKeyline = f.calls.findIndex((q) => q.k === 'stroke' && q.stroke === 'rgba(212,175,55,0.55)');
        t.expect(firstStone >= 0 && firstKeyline > firstStone, 'painted before the gold keylines (under them)');
      } finally { f.done(); }
    },
  },
  {
    name: 'W2-S3-13 browser: the 3D table\'s painting and the flat table\'s both show the path: every stone is lighter than the floor beside it',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      await t.game('newGame', { seed: 5 }); await t.game('pause'); await t.game('step', 241);
      t.equal((await t.state()).view, '3d', '3D view active');
      const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const check = async (where) => {
        let lighter = 0;
        for (const [i, s] of S.entries()) {
          const nx = -Math.sin(s.a), ny = Math.cos(s.a), off = s.wid / 2 + 4.5;
          const at = await t.game('floorAt', s.x, s.y), side = [await t.game('floorAt', s.x + nx * off, s.y + ny * off), await t.game('floorAt', s.x - nx * off, s.y - ny * off)];
          const d = lum(at) - Math.max(...side.map(lum));
          if (d >= 20) lighter++; else t.log(`${where} stone ${i}: ${lum(at).toFixed(0)} vs beside ${side.map(lum).map((v) => v.toFixed(0)).join('/')}`);
        }
        t.equal(lighter, S.length, where + ': every stone reads lighter than the floor on both sides of it (by 20 or more)');
      };
      await check('3D');
      await t.waitFrames(3);
      await shot(t, 'spring-path-3d');
      await t.game('act', 'tier', '2d');
      await t.game('step', 1);
      await t.page.waitForFunction(() => window.__game.getState().view === '2d' && window.__game.art2d(), null, { timeout: 15000 });
      await check('2D');
      await t.waitFrames(3);
      await shot(t, 'spring-path-2d');
      await t.game('act', 'tier', 'high');
    },
  },
  {
    name: 'W2-S5-04 browser: the backglass panel takes a warm halo for the 143 F Boil, a gold one for a multiball and a vapour one for the Valley of the Vapors, round the panel only (the painting undimmed and uncovered, CD-WF2-01), the cabinet never moves, and under Reduced Motion the change is instant',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const look = () => t.page.evaluate(() => {
        const g = document.getElementById('glass'), a = g.querySelector('.glass-art'), cs = getComputedStyle(a), r = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round).join(','); };
        return { cls: [...g.classList].filter((c) => c.startsWith('st-')).sort().join(' '), shadow: cs.boxShadow, filter: cs.filter, opacity: cs.opacity, bg: cs.backgroundImage.slice(0, 40), mix: cs.mixBlendMode, after: getComputedStyle(a, '::after').content, before: getComputedStyle(a, '::before').content, dur: cs.transitionDuration, prop: cs.transitionProperty, boxes: [r(g), r(document.getElementById('side')), r(document.getElementById('table'))].join(' | ') };
      });
      // the halo eases over 0.6 s with full motion: read it once the panel's own transition has finished (a state, not a time)
      const settle = async () => { await t.game('step', 1); await t.waitFrames(3); await t.page.waitForFunction(() => document.querySelector('#glass .glass-art').getAnimations().length === 0, null, { timeout: 5000 }); };
      // the attract demo is never haloed
      await t.game('scene', 'title'); await t.waitFrames(3);
      t.equal((await look()).cls, '', 'the title\'s attract demo: no halo');
      await t.game('newGame', { seed: 7 }); await t.game('pause'); await settle();
      const base = await look();
      t.equal(base.cls, '', 'open play: no state class on #glass');
      t.expect(/0\.6s/.test(base.dur) && /box-shadow/.test(base.prop), 'with full motion the halo eases in (box-shadow over 0.6 s): ' + base.prop + ' ' + base.dur);
      const states = [];
      await t.game('setState', { features: { springTemp: 143, boilUntil: 1e9 } }); await settle();
      states.push(['boil', await look()]);
      await t.game('act', 'multiball', 'arlington'); await settle();
      states.push(['boil+multiball', await look()]);
      await t.game('setState', { features: { boilUntil: 0, springTemp: 100 } }); await settle();
      states.push(['multiball', await look()]);
      await t.game('newGame', { seed: 7 }); await t.game('pause'); await settle();
      t.equal((await look()).cls, '', 'a new game starts without a halo');
      await t.game('act', 'multiball', 'valley'); await settle();
      states.push(['valley', await look()]);
      const want = { boil: 'st-boil', 'boil+multiball': 'st-boil st-mb', multiball: 'st-mb', valley: 'st-valley' };
      const ring = { boil: 'rgb(232, 154, 74)', 'boil+multiball': 'rgb(255, 216, 119)', multiball: 'rgb(255, 216, 119)', valley: 'rgb(183, 240, 234)' };
      for (const [name, s] of states) {
        t.equal(s.cls, want[name], name + ': the class on #glass');
        t.expect(s.shadow !== base.shadow && s.shadow.includes(ring[name]), `${name}: the panel's border and glow change (${s.shadow})`);
        t.expect(!/inset/.test(s.shadow), name + ': nothing is shadowed over the painting (no inset shadow)');
        t.expect(s.filter === 'none' && s.opacity === '1' && s.mix === 'normal' && s.bg === base.bg && s.before === 'none' && s.after === 'none', `${name}: the painting is the same, undimmed and uncovered (CD-WF2-01): filter ${s.filter}, opacity ${s.opacity}`);
        t.equal(s.boxes, base.boxes, name + ': the backglass, side column and table do not move or resize');
      }
      const boilOnly = states[0][1].shadow, both = states[1][1].shadow;
      t.expect(both.includes('255, 118, 52') && !states[2][1].shadow.includes('255, 118, 52') && boilOnly.includes('255, 118, 52'), 'the Boil\'s warm glow stays beside a multiball\'s and goes when the springs cool');
      if (t.viewport === 'desktop') await shot(t, 'glass-halo-valley');
      // Reduced Motion: the same halo, with no transition
      await t.game('applySettings', { motion: 'reduced' }); await settle();
      const red = await look();
      t.equal(red.cls, 'st-valley', 'Reduced Motion keeps the halo');
      t.expect(red.dur.split(',').every((d) => parseFloat(d) === 0), 'and changes it at once, with no transition: ' + red.dur);
      await t.game('applySettings', { motion: 'full' });
    },
  },
];
