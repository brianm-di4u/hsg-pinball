// Pipeline wave 7, batch W7-B01 (R4-A, the Valley climax): the Valley of the Vapors' light (W6-S4-02) and an ordered award ladder (W6-S5-04).
// Locked specifics: wf-6/CONTRACT.md sections 3.1-3.2 and 5 (R4-A), CD-WF6-09, CD-WF6-10, CD-WF6-18, CD-WF6-22.
import { LIGHTING_SPEC, MODE_ART, BLOOM } from '../src/js/gfx/view3d.js';
import { SCORES } from '../src/js/ui/music.js';
import { buildLamps } from '../src/js/sim/lamps.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { compileTable } from '../src/js/sim/table.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';

// the shot arrows and the Row's inserts (table mm, lamps.js), for the page
const ARROWS = buildLamps().filter((l) => l.shape === 'arrow').map(({ name, x, y, size, angle }) => ({ name, x, y, size, angle }));
const ROW = buildLamps().filter((l) => l.group === 'row').map(({ name, x, y, size, angle }) => ({ name, x, y, size, angle }));

// Read right after a frame is drawn at render time `ms` (the clock held there): the median relative luminance (linear, WCAG weights) of the
// playfield on a 6 mm grid (`field`) and of its lower third (`lower`, the flippers' end), the mean of the pixels inside each shot arrow, and the mean
// inside each Row insert. Lamp values are the ones the frame drew.
const readFrame = (t, ms) => t.page.evaluate(([at, arrows, row]) => {
  const g = window.__game; g.act('clock', at); g.step(0);
  const st = g.getState(), cv = document.getElementById('gl'), rc = cv.getBoundingClientRect(), k = cv.width / rc.width;
  const tmp = document.createElement('canvas'); tmp.width = cv.width; tmp.height = cv.height; const c2 = tmp.getContext('2d'); c2.drawImage(cv, 0, 0);
  const img = c2.getImageData(0, 0, tmp.width, tmp.height).data;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (x, y, h = 0) => { const [sx, sy] = g.viewScreen(x, y, h), i = (Math.round(sy * k) * tmp.width + Math.round(sx * k)) * 4; return 0.2126 * lin(img[i]) + 0.7152 * lin(img[i + 1]) + 0.0722 * lin(img[i + 2]); };
  const mean = (pts) => pts.reduce((a, [x, y]) => a + lum(x, y, 0.35), 0) / pts.length;
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const field = [], lower = [];
  for (let y = 20; y <= 980; y += 6) for (let x = 20; x <= 465; x += 6) { const v = lum(x, y); field.push(v); if (y < 330) lower.push(v); }
  // an arrow insert (view3d.js shapeOf 'arrow', r = size): tip (r, 0), barbs (-0.6r, +-0.65r), notch (-0.25r, 0); sampled inside 0.85 of it
  const inArrow = (u, v, r) => { const P = [[r, 0], [-0.6 * r, 0.65 * r], [-0.25 * r, 0], [-0.6 * r, -0.65 * r]]; let c = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const inside = (l, test) => { const ca = Math.cos(l.angle), sa = Math.sin(l.angle), r = l.size, pts = []; for (let u = -r; u <= r; u += r / 8) for (let v = -r; v <= r; v += r / 8) if (test(u, v, r)) pts.push([l.x + ca * u - sa * v, l.y + sa * u + ca * v]); return pts; };
  const arrow = Object.fromEntries(arrows.map((l) => [l.name, { v: st.lamps[l.name], core: mean(inside(l, (u, v, r) => inArrow(u, v, r * 0.85))) }]));
  const rows = Object.fromEntries(row.map((l) => [l.name, { v: st.lamps[l.name], core: mean(inside(l, (u, v, r) => Math.abs(u) <= 0.6 * r && Math.abs(v) <= 0.2 * r)) }]));
  const vis = g.timingInfo().visual;
  return { field: med(field), lower: med(lower), arrow, rows, mood: vis.moodKey, lights: vis.lights, tier: st.tier };
}, [ms, ARROWS, ROW]);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);   // WCAG contrast of two luminances, as tests/pipeline-w6-b04 reads the Row
// a seeded game in open play, the ball out of the lane, paused, so every frame is drawn at a held clock
async function openPlay(t) {
  await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await t.game('step', 60);
  await t.game('setState', { ball: { inLane: false, saveUntil: 0 } }); await t.game('step', 240);
}
const ON = 20500;   // a render time where a fast (6 Hz) and a slow (2.5 Hz) blink are both up
const DOWN = 20000;   // a render time where a slow blink is down (lamps.js: Math.floor(t * 2.5) % 2 === 0)

// ---- the sim, for the rules side of the award ladder (as tests/pipeline-w2-b20 drives the Valley)
const T = compileTable(spec);
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function inPlay(seed) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0, skillUntil: 0 });
  G.cues.length = 0;
  return G;
}
const holdAll = (G) => { for (const b of G.w.balls) Object.assign(b, { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); };
function hit(G, name, kind = 'hit') { const b = G.w.balls[0]; G.w.events.push({ t: kind, sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 }); tick(G); }
function sink(G, hole) { const h = T.holes.find((q) => q.name === hole), b = G.w.balls[0]; b.held = { sw: h.sw, since: G.t }; b.x = h.x; b.y = h.y; G.w.events.push({ t: 'hole', sw: h.sw, ball: b.id, speed: 300 }); tick(G); }
const dmds = (G) => G.cues.filter((c) => c.k === 'dmd').map((c) => c.text);
const sounds = (G) => G.cues.filter((c) => c.k === 'sound').map((c) => c.name);

// ---- the award ladder (audio.js RANK) and the Tier-1 cues WF-4 section 4.2 bands (tests/pipeline-w3-b07 W4-S4-01's list, and the two new rungs)
const LADDER = ['jackpot', 'complete', 'superJackpot', 'valleyCollect', 'valleySuperCollect'];
const TIER1 = [...LADDER, 'wizard', 'multiball', 'extraBall', 'boil'];
// Twenty renders of a cue at the shipped volume (0.8), each built with Math.random replaced by mulberry32(seed), seeds 1 to 20, as
// tests/pipeline-w6-b06 renders the wizard (ruling 91a): the same renders on every run. For each: its peak, its length (first to last sample at
// -20 dB of its peak or over) and its layers (the oscillators and noise sources it builds).
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const seeded = (t, name, opts, seeds = SEEDS) => t.page.evaluate(async ([x, o, list]) => {
  const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let q = Math.imul(a ^ (a >>> 15), 1 | a); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
  const P = (window.OfflineAudioContext || window.webkitOfflineAudioContext).prototype, out = [];
  for (const seed of list) {
    const keep = Math.random, r = rng(seed), kO = P.createOscillator, kB = P.createBufferSource;
    let layers = 0, draws = 0;
    Math.random = () => { draws++; return r(); };
    P.createOscillator = function () { layers++; return kO.call(this); }; P.createBufferSource = function () { layers++; return kB.call(this); };
    let p; try { p = window.__game.cueRender(x, { seconds: 4, wav: true, ...o }); } finally { Math.random = keep; P.createOscillator = kO; P.createBufferSource = kB; }
    const res = await p, bin = atob(res.wav), n = (bin.length - 44) / 4, th = res.peak * 0.1 * 32767, s16 = (a) => ((bin.charCodeAt(a) | (bin.charCodeAt(a + 1) << 8)) << 16) >> 16;
    let first = -1, last = 0;
    for (let i = 0; i < n; i++) { const a = 44 + i * 4; if (Math.max(Math.abs(s16(a)), Math.abs(s16(a + 2))) >= th) { if (first < 0) first = i; last = i; } }
    out.push({ seed, peak: res.peak, len: +((last - first) / 22050).toFixed(3), layers, draws });
  }
  return out;
}, [name, opts, seeds]);
const stats = (r) => { const ps = r.map((x) => x.peak), s = [...ps].sort((a, b) => a - b); return { peaks: ps, max: s[s.length - 1], med: s[9], min: s[0], len: Math.max(...r.map((x) => x.len)), layers: Math.max(...r.map((x) => x.layers)) }; };

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S4-02 the Valley's light
  {
    name: 'W6-S4-02 (CD-WF6-09, CD-WF6-18) the Valley\'s mood is the climax\'s, not the darkest: its violet sky stays, its key turns toward the WF-2 gold, its share is over every mode\'s and multiball\'s (lifted while its painting opens), and its lit arrows ride a Valley-only gain; the 0.22 medallion floor, the 1.25 bloom threshold and the 132 BPM wizard piece are unchanged',
    node: true,
    async run(t) {
      const L = LIGHTING_SPEC, [sky, share, keyCol = '', lift = 0] = L.mood.mb.valley;
      const others = [...Object.entries(L.mood.mb).filter(([k]) => k !== 'valley'), ...Object.entries(L.mood.mode)].map(([k, m]) => [k, m[1]]);
      t.equal(sky, '#b48cff', 'the Valley keeps its violet sky');
      t.expect(others.every(([, s]) => share > s), `its share ${share} is over every other mood's (${others.map(([k, s]) => k + ' ' + s).join(', ')}): the climax is not the dimmest state`);
      t.expect(share + lift <= 1.05 + 1e-9 && lift >= 0, `its share ${share}, ${share + lift} while its painting opens, stays near open play\'s light (1): the arrows carry the rest`);
      t.expect(/^#[0-9a-f]{6}$/i.test(keyCol), 'the Valley names a key colour of its own: ' + (keyCol || 'none'));
      const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
      const [kr, kg, kb] = rgb(keyCol), [br, bg, bb] = rgb(L.key.color), [ar, ag, ab] = rgb('#ffd877');
      t.expect(kr === ar && kr === br && kg >= ag && kg <= bg && kb >= ab && kb < bb, `its key ${keyCol} sits between the key's steam white ${L.key.color} and WF-2's #FFD877 gold`);
      t.expect(L.lamp.valleyArrow > 1, 'CD-WF6-18: not room light alone, a Valley-only arrow gain comes with it: ' + L.lamp.valleyArrow);
      t.equal([MODE_ART.multi, BLOOM.threshold, SCORES.wizard.bpm], [0.22, 1.25, 132], 'the multiball medallion floor, the bloom threshold and the wizard piece\'s tempo (CD-WF6-09)');
      t.expect(Object.values(L.mood.mode).every((m) => m.length === 2) && ['soak', 'arlington'].every((k) => L.mood.mb[k].length === 2), 'no other mood changes the key\'s colour');
    },
  },
  {
    name: 'W6-S4-02 in the page, desktop High and phone Medium, along the play probe\'s path (Derby, then Arlington Multiball, then the Valley) with frames drawn as play draws them: over the Valley\'s first six seconds, its painting opening and settling, the playfield median never falls under open play\'s and every lit shot arrow stands at least as far over the field as the lit arrows of open play (the Row\'s made and blinking houses are measured and logged)',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { motion: 'full', tipsSeen: true });
      const s0 = await t.state();
      if (s0.view !== '3d') { t.log('no 3D view here (' + s0.view + ')'); return; }
      let clock = 10000;
      // the game advances `secs`, a frame drawn every tick at a clock that moves with it, so what fades on frame time (the paintings) fades as in play
      const adv = async (secs) => { clock = await t.page.evaluate(([n, c0]) => { const g = window.__game; let c = c0; for (let i = 0; i < n; i++) { c += 1000 / 120; g.act('clock', c); g.step(1); } return c; }, [Math.round(secs * 120), clock]); };
      // a frame at the next clock where every blink is up (lamps.js: 6 Hz and 2.5 Hz), a few ms on
      const read = async () => { let c = clock; while (!(Math.floor((c / 1000) * 6) % 2 && Math.floor((c / 1000) * 2.5) % 2)) c += 1; clock = c; return readFrame(t, c); };
      await t.game('newGame', { balls: 3, seed: 5 }); await t.game('pause'); await adv(0.5);
      await t.game('setState', { ball: { inLane: false, saveUntil: 0 } }); await adv(2);
      const open = await read();
      const litOpen = Object.entries(open.arrow).filter(([, a]) => a.v >= 0.99);
      const openRatio = Object.fromEntries(litOpen.map(([n, a]) => [n, a.core / open.field]));
      t.log(`${open.tier} open play: field ${open.field.toFixed(4)}, lower ${open.lower.toFixed(4)}, lit arrows ${litOpen.map(([n, a]) => `${n} ${a.core.toFixed(3)} (${openRatio[n].toFixed(1)}x)`).join(', ')}`);
      t.expect(litOpen.length >= 2, 'open play has lit arrows to measure against: ' + litOpen.map(([n]) => n));
      const least = Math.min(...Object.values(openRatio));
      await t.game('act', 'mode', 1); await adv(0.95);
      await t.game('act', 'multiball', 'arlington'); await adv(0.95);
      await t.game('act', 'multiball', 'valley');
      let low = Infinity, lowAt = 0, worst = Infinity, worstAt = '';
      const seen = [], keys = {};
      for (let i = 1; i <= 24; i++) {
        await adv(0.25);
        const v = await read(), lit = Object.entries(v.arrow).filter(([, a]) => a.v >= 0.99);
        t.equal([v.mood, lit.length], ['mb:valley', 5], `${(i * 0.25).toFixed(2)} s: the Valley's mood is on and all five shots are lit`);
        if (v.field < low) { low = v.field; lowAt = i * 0.25; }
        for (const [n, a] of lit) { const r = (a.core / v.field) / (openRatio[n] != null ? openRatio[n] : least); if (r < worst) { worst = r; worstAt = `${n} at ${(i * 0.25).toFixed(2)} s`; } }
        if (i === 4 || i === 24) keys[i] = v.lights.key;
        if (i === 4 || i === 24) seen.push(`${(i * 0.25).toFixed(2)} s: field ${v.field.toFixed(4)}, lower ${v.lower.toFixed(4)}, lit arrows ${lit.map(([n, a]) => `${n} ${(a.core / v.field).toFixed(1)}x`).join(', ')}, key ${v.lights.key}`);
      }
      t.log(`${open.tier} Valley ` + seen.join('; '));
      t.expect(low >= open.field, `the Valley's field median is at least open play's ${open.field.toFixed(4)} all through its first six seconds (lowest ${low.toFixed(4)} at ${lowAt} s)`);
      t.expect(keys[4] > keys[24] * 1.1, `the light is lifted while the Valley's painting opens (key ${keys[4]} at 1 s, ${keys[24]} settled at 6 s)`);
      t.expect(worst >= 1, `every lit arrow stands at least as far over the field as in open play all through them (least ${worst.toFixed(3)} of its open-play ratio, ${worstAt})`);
      // the Row in the Valley (logged for the report, not a gate): two houses made stay lit (1) while the rest blink between 1 and 0.2 (W1-S4-04).
      // The 3:1 Row contrast of W6-S4-01 is for the houses a mode or Grand Soak wants (tests/pipeline-w6-b04, whose moods this item leaves alone)
      for (const h of ['Maurice', 'Fordyce']) { await t.game('act', 'switch', 'bh' + h); await adv(0.02); }
      const r = await readFrame(t, DOWN), rows = Object.entries(r.rows);
      const up = rows.filter(([, a]) => a.v >= 0.99), down = rows.filter(([, a]) => a.v > 0 && a.v <= 0.25);
      t.expect(up.length === 2 && down.length === 6, `two houses lit, six blinking down (${up.length}, ${down.length})`);
      const wr = Math.min(...up.flatMap(([, a]) => down.map(([, b]) => (a.core > b.core ? ratio(a.core, b.core) : 0))));
      t.log(`${r.tier} Valley Row at a blink's bottom: ` + BATHHOUSES.map((h) => `${h} ${r.rows['bh' + h].v} ${r.rows['bh' + h].core.toFixed(3)}`).join(', ') + `; a made house over one blinking down, worst ${wr.toFixed(2)}:1`);
      await t.game('act', 'clock', null);
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S5-04 the award ladder
  {
    name: 'W6-S5-04 (CD-WF6-22) the Valley\'s collects play their own cues, the top of the award ladder: the collect valleyCollect, the Super Collect valleySuperCollect, and neither plays the Super Jackpot; the Grand Soak\'s Super Jackpot still does',
    node: true,
    async run(t) {
      const G = inPlay(501);
      G.f.row = [1, 1, 1, 1, 1, 1, 0, 0];
      api.startValley(G); run(G, 0.2); holdAll(G); G.lampShow = null;
      for (const sw of ['rampMade', 'orbitTop', 'rampMade', 'orbitTop', 'rampMade', 'orbitTop']) hit(G, sw, 'trigger');
      t.expect(G.mb.shots >= 6, 'six Valley shots arm the collect: ' + G.mb.shots);
      G.cues.length = 0; sink(G, 'vapors');
      t.equal(sounds(G).filter((n) => /Jackpot|Collect/.test(n)), ['valleyCollect'], 'the collect plays valleyCollect');
      t.expect(dmds(G).includes('VALLEY COLLECTED'), 'VALLEY COLLECTED');
      run(G, 1.2); holdAll(G);
      for (const h of ['Buckstaff', 'Lamar']) hit(G, 'bh' + h, 'target');
      t.expect(G.mb.superCollect, 'the Row made in the Valley lights the Super Collect');
      G.cues.length = 0; sink(G, 'vapors');
      t.equal(sounds(G).filter((n) => /Jackpot|Collect/.test(n)), ['valleySuperCollect'], 'the Super Collect plays valleySuperCollect');
      t.expect(dmds(G).includes('VALLEY SUPER COLLECT'), 'VALLEY SUPER COLLECT');
      const S = inPlay(502);
      api.startGrandSoak(S); run(S, 0.2); holdAll(S); S.mb.superLit = true; S.cues.length = 0; sink(S, 'vapors');
      t.equal(sounds(S).filter((n) => /Jackpot|Collect/.test(n)), ['superJackpot'], 'the Grand Soak\'s Super Jackpot still plays superJackpot');
    },
  },
  {
    name: 'W6-S5-04 (CD-WF6-10, CD-WF6-22, W6-S6-05) at the shipped volume, over twenty seeded renders each, Tier 1 is an award ladder: jackpot < complete < superJackpot < valleyCollect < valleySuperCollect in loudest render, in median render, in length and in layers; every Tier-1 cue\'s loudest render is 0.44 or under and its median 0.34 or over; the renders are the same on every run',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const shipped = (await t.page.evaluate(() => window.__game.audioList())).cues;
      t.expect(['valleyCollect', 'valleySuperCollect'].every((n) => shipped.includes(n)), 'the two Valley collect cues ship (audioList)');
      const S = {};
      for (const n of TIER1) S[n] = stats(await seeded(t, n, {}));
      t.log('Tier 1 at vol 0.8, seeds 1-20 (loudest / median / quietest, length to -20 dB, layers): ' + TIER1.map((n) => `${n} ${S[n].max}/${S[n].med}/${S[n].min} ${S[n].len} s ${S[n].layers}`).join('; '));
      const again = await seeded(t, 'valleySuperCollect', {}, [1, 2]);
      t.equal(again.map((x) => x.peak), S.valleySuperCollect.peaks.slice(0, 2), 'seeds 1 and 2 render the same peaks again');
      for (const n of TIER1) {
        t.expect(S[n].max <= 0.44, `${n}: its loudest render ${S[n].max} is under the 0.44 Tier-1 ceiling`);
        t.expect(S[n].med >= 0.34, `${n}: its median ${S[n].med} is still Tier 1 (0.34 or over)`);
      }
      for (let i = 1; i < LADDER.length; i++) {
        const a = S[LADDER[i - 1]], b = S[LADDER[i]], lab = `${LADDER[i - 1]} < ${LADDER[i]}`;
        t.expect(b.max > a.max, `${lab} in loudest render: ${a.max} < ${b.max}`);
        t.expect(b.med > a.med, `${lab} in median render: ${a.med} < ${b.med}`);   // W7-B06-hotfix: as play renders them, not only at the loudest
        t.expect(b.len > a.len, `${lab} in length: ${a.len} < ${b.len} s`);
        t.expect(b.layers > a.layers, `${lab} in layers: ${a.layers} < ${b.layers}`);
      }
    },
  },
  {
    name: 'W6-S5-04 at the shipped volume, over twenty seeded renders: every Valley shot (steps 1 to 8) sounds over a standup target at every step of its ladder, louder and with more layers as it climbs; a lost mode\'s end sounds over every countdown tick before it, its loudest render under a won mode\'s',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const tg = [], vh = [], tk = [];
      for (let n = 0; n < 8; n++) tg.push(stats(await seeded(t, 'target', { n })));
      for (let n = 1; n <= 8; n++) vh.push(stats(await seeded(t, 'valleyHit', { n })));
      for (let n = 1; n <= 5; n++) tk.push(stats(await seeded(t, 'countTick', { n })));
      const end = stats(await seeded(t, 'modeEnd', {})), won = stats(await seeded(t, 'modeWon', {}));
      const tMax = Math.max(...tg.map((s) => s.max)), tMed = Math.max(...tg.map((s) => s.med));
      t.log(`standup (steps 0-7) loudest ${tMax}, median up to ${tMed}; valleyHit steps 1-8: ${vh.map((s, i) => `${i + 1}: ${s.max}/${s.med}/${s.min} ${s.layers} layers`).join(', ')}`);
      vh.forEach((s, i) => {
        t.expect(s.max > tMax, `valleyHit step ${i + 1}: its loudest render ${s.max} is over a standup's ${tMax}`);
        t.expect(s.med > tMed, `valleyHit step ${i + 1}: its median ${s.med} is over a standup's ${tMed}`);
        if (i) t.expect(s.layers >= vh[i - 1].layers, `valleyHit step ${i + 1} keeps the layers of step ${i}`);
      });
      t.expect(vh[7].layers > vh[0].layers && vh[7].med > vh[0].med, `the eighth Valley shot has more layers (${vh[0].layers} -> ${vh[7].layers}) and is louder (${vh[0].med} -> ${vh[7].med}) than the first`);
      const kMax = Math.max(...tk.map((s) => s.max));
      t.log(`countdown ticks 5..1 loudest ${tk.map((s) => s.max).join(', ')}; modeEnd ${end.max}/${end.med}/${end.min} ${end.len} s ${end.layers} layers; modeWon ${won.max}/${won.med}`);
      t.expect(end.max > kMax, `a lost mode's end ${end.max} is over the loudest countdown tick ${kMax}`);
      t.expect(end.med > Math.max(...tk.map((s) => s.med)), `and its median ${end.med} over every tick's median`);
      t.expect(end.len > Math.max(...tk.map((s) => s.len)) * 3, `a gesture, not a tick: ${end.len} s`);
      t.expect(end.max < won.max, `a lost mode's loudest render sounds under a won one's (${end.max} < ${won.max}; medians ${end.med}, ${won.med})`);
    },
  },
  {
    name: 'W6-S5-04 (rulings 80, 81) the Valley\'s collects and its armed shot stay under 0.75 at the shipped volume over the wizard piece and valley bed in every order their cues can be struck in the same instant (the saucer and the combo of the collect shot, other balls\' bumpers and slings, the sixth shot\'s valleyReady), the loudest of three renders judged; at full volume every order stays 0.90 or under',
    viewports: ['desktop'],
    async run(t) {
      await t.page.waitForFunction(() => window.__game && window.__game.cueRender, null, { timeout: 60000 });
      const MIXES = [['valleyCollect', ['saucer', 'combo']], ['valleySuperCollect', ['saucer', 'combo']], ['valleyCollect', ['saucer', 'bumper', 'sling']], ['valleySuperCollect', ['saucer', 'bumper', 'sling']], ['valleyHit', ['valleyReady', 'bumper', 'sling']]];
      const perms = (a) => (a.length < 2 ? [a] : [...new Map(a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])).map((o) => [o.join('+'), o])).values()]);
      const render = (order, vol) => t.page.evaluate(([n, w, v]) => window.__game.cueRender(n, { v: 1, n: 6, seconds: 5, vol: v, under: 'wizard', with: w }), [order[0], order.slice(1), vol]);
      let orders = 0, full = 0;
      for (const [name, also] of MIXES) {
        let worst = 0, worstAt = '', worstFull = 0;
        for (const order of perms([name, ...also])) {
          const peaks = [];
          for (let k = 0; k < 3; k++) peaks.push((await render(order, 0.8)).peak);
          const p = Math.max(...peaks), f = (await render(order, 1)).peak;
          t.expect(p < 0.75, `${order.join('+')} over the wizard piece and valley bed peaks at ${p} at the shipped volume, not under 0.75`);
          t.expect(f <= 0.9, `${order.join('+')} at full volume peaks at ${f}, over 0.90`);
          if (p > worst) { worst = p; worstAt = order.join('+'); }
          worstFull = Math.max(worstFull, f); orders++;
        }
        t.log(`${[name, ...also].join('+')}: loudest order ${worstAt} at ${worst} (vol 0.8); loudest at full volume ${worstFull}`);
        full = Math.max(full, worstFull);
      }
      t.equal(orders, 6 + 6 + 24 + 24 + 24, 'every order of every mix was rendered');
    },
  },
];
