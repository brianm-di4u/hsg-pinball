// Pipeline wave 1, batch W1-B01 (W4-P-N05): the display's callout border pulses at 2.5 Hz or slower, and under reduced motion the
// inserts and the display hold still (no blinks, light shows, reel flicker, boil, wipes or scrolling) without losing what they say.
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { buildLamps, lampStates, CALM } from '../src/js/sim/lamps.js';
import { FACTS } from '../src/js/sim/facts.js';
import { DMD, DW, DH, textWidth } from '../src/js/ui/dmd.js';

const T = compileTable(spec), L = buildLamps();
const game = (seed = 3) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); for (let i = 0; i < 60; i++) tick(G); G.ball.inLane = false; G.lampShow = null; return G; };
const BORDERED = ['jackpot', 'multiball', 'wizard', 'eb', 'skill', 'row'];
const none = () => {};
const makeDMD = (art = true) => { const d = new DMD(); if (art) for (const id of ['multiball', 'wizard', 'soak', ...MODES.map((m) => m.id)]) d.art[id] = new Uint8Array(40 * 32).map((_, i) => (i * 7) % 4); return d; };
// the frames of a callout, one every `step` ms from 0 to its end (the callout's own time), as strings
function frames(c, reduced, { step = 10, art = true } = {}) {
  const d = makeDMD(art), out = [];
  d.push(c);
  const ms = d.cur.ms;
  for (let a = 0; a <= ms; a += step) { d.frame(a, none, reduced); out.push(d.buf.join('')); }
  return { out, ms, distinct: new Set(out).size };
}
// the states a player can meet: the rules decide what is lit, so each is made with the rules' own calls
function situations() {
  const S = [];
  const add = (name, fn) => { const G = game(); fn(G); S.push([name, G]); };
  add('a plain ball', none);
  add('the skill shot offered', (G) => { G.ball.inLane = true; G.ball.skillLane = 1; G.f.spa = [1, 0, 1]; });
  add('ball save running', (G) => { G.ball.saveUntil = G.t + 20; });
  add('lock lit, one locked', (G) => { G.f.lockLit = true; G.f.locks = 1; G.f.ramps = 1; G.f.towerLevel = 1; });
  add('extra ball, wizard and Grand Soak lit', (G) => { G.f.ebLit = G.f.wizardLit = G.f.grandSoakLit = true; });
  add('a boil', (G) => { G.f.boilUntil = G.t + 20; G.f.springTemp = 143; });
  MODES.forEach((m, i) => add('mode ' + m.id, (G) => { G.f.row[1] = 1; G.f.modesWon[(i + 1) % 6] = 1; G.f.modesPlayed[(i + 1) % 6] = G.f.modesPlayed[(i + 2) % 6] = 1; api.startMode(G, i); G.lampShow = null; }));
  add('Arlington multiball', (G) => { api.startArlington(G); G.lampShow = null; });
  add('Arlington, jackpot lit', (G) => { api.startArlington(G); G.mb.jackpotLit = true; G.lampShow = null; });
  add('Grand Soak', (G) => { api.startGrandSoak(G); G.mb.hit[0] = true; G.lampShow = null; });
  add('Valley of the Vapors', (G) => { api.startValley(G); G.lampShow = null; });
  for (const name of ['attract', 'multiball', 'wizard', 'jackpot', 'skill', 'eb', 'mode', 'row', 'spa', 'boil']) add('light show ' + name, (G) => { G.lampShow = { name, until: G.t + 3 }; });
  add('game over', (G) => { G.scene = 'over'; });
  add('attract', (G) => { G.scene = 'attract'; });
  return S;
}
// lamps that differ between any two of 240 moments over 4 s
function moving(G, reduced) {
  const first = lampStates(G, L, 0, reduced), out = new Set();
  for (let i = 1; i < 240; i++) { const s = lampStates(G, L, i / 60, reduced); for (const k in s) if (s[k] !== first[k]) out.add(k); }
  return [...out];
}

// the display's dots as the player sees them: the #dmd canvas, drawn synchronously at a frozen render clock
const dotsAt = (t, ms) => t.page.evaluate((at) => { window.__game.act('clock', at); window.__game.step(0); return document.querySelector('#dmd').toDataURL(); }, ms);
const lampsAt = async (t, ms) => { await t.game('act', 'clock', ms); return JSON.stringify((await t.state()).lamps); };
// how bright the 3D view draws one insert, one a light show sweeps over (read back from the instance colours it uploads)
const drawnAt = (t, ms) => t.page.evaluate((at) => { window.__game.act('clock', at); window.__game.step(0); return String(window.__game.act('lampLevel', 'temp4')); }, ms);
const SAMPLES = [0, 70, 140, 260, 400, 530, 660, 900, 1200, 1500];
const distinct = async (read, t, from) => { const s = new Set(); for (const ms of SAMPLES) s.add(await read(t, from + ms)); return s.size; };
async function fresh(t) {
  await t.waitIdle(30000);   // the 3D table is up: its swap re-sizes the display, which would be a change of picture of its own
  await t.game('newGame', { balls: 3, seed: 4 }); await t.game('pause'); await t.game('step', 30);
}
const startAward = async (t, clock) => { await t.game('act', 'clock', clock); await t.game('act', 'award', 'bonusx'); await t.game('step', 1); };

export const tests = [
  // ---------------------------------------------------------------------------------------------- the 3 Hz ceiling
  {
    name: 'W4-P-N05 full motion: a callout border holds each state 200 ms or longer (2.5 Hz at most), on every kind that has one',
    node: true,
    async run(t) {
      for (const kind of BORDERED) {
        const d = makeDMD(false); d.push({ text: 'X', sub: '', ms: 2000, prio: 3, anim: kind });
        const on = []; for (let a = 0; a <= 1900; a++) { d.frame(a, none); on.push(d.buf[DW - 1] > 0 && d.buf[(DH - 1) * DW] > 0 && d.buf[0] > 0); }
        const edges = []; for (let a = 1; a < on.length; a++) if (on[a] !== on[a - 1]) edges.push(a);
        t.expect(on[0] && edges.length >= 3, kind + ': the border still pulses: ' + edges);
        const gaps = edges.map((e, i) => e - (i ? edges[i - 1] : 0));
        t.expect(Math.min(...gaps) >= 200, kind + ': shortest state ' + Math.min(...gaps) + ' ms');
        t.expect(!on[1900], kind + ': and is gone after the opening beat');
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- inserts
  {
    name: 'W4-P-N05 reduced motion: no insert changes with time in any situation, light show or scene (they do in full motion)',
    node: true,
    async run(t) {
      const still = [];
      for (const [name, G] of situations()) {
        t.equal(moving(G, true), [], name + ': lamps moving under reduced motion');
        if (!moving(G, false).length) still.push(name);
      }
      t.equal(still, [], 'every situation blinks or sweeps in full motion (so the check above can fail)');
    },
  },
  {
    name: 'W4-P-N05 reduced motion: objectives at 1.0, idle shot arrows at 0.12, and a light show gives way to the live objectives',
    node: true,
    async run(t) {
      const at = (G) => lampStates(G, L, 0, true);
      let G = game(); G.f.lockLit = true;
      let s = at(G);
      t.equal([s.arrowLock, s.arrowVapors], [1, 1], 'the lit shots');
      t.equal([s.arrowRamp, s.arrowOrbit, s.arrowReserve], [0.12, 0.12, 0.12], 'the idle shots');
      t.equal(BATHHOUSES.map((b) => s['bh' + b]), Array(8).fill(0), 'unhit Row inserts stay dark in open play (CD-WF2-07)');
      G = game(); G.f.ebLit = G.f.wizardLit = G.f.grandSoakLit = true; s = at(G);
      t.equal([s.extraBall, s.wizard, s.grandSoak, s.fifth0, s.fifth2], [1, 1, 1, 1, 1], 'lit awards');
      G = game(); G.ball.inLane = true; G.ball.skillLane = 2; s = at(G);
      t.equal([s.laneS, s.laneP, s.laneA], [0, 0, 1], 'the skill lane');
      for (const name of ['jackpot', 'multiball', 'wizard', 'mode', 'boil']) { G = game(); G.f.lockLit = true; const plain = at(G); G.lampShow = { name, until: G.t + 3 }; t.equal(at(G), plain, name + ': the objectives as they are without the show'); t.equal(at(G).extraBall, 0, name + ': no award lit that is not earned'); }
      for (const scene of ['over', 'attract']) { G = game(); G.scene = scene; G.lampShow = { name: 'jackpot', until: G.t + 3 }; t.equal([...new Set(Object.values(at(G)))], [0.12], scene + ': every insert idle'); }
      G = game(); G.player.bonusX = 3; G.f.row[2] = 1; s = at(G);
      t.equal([s.bonus2x, s.bonus3x, s.bonus4x, s.bhMaurice], [1, 1, 0, 1], 'what is simply collected reads as before');
    },
  },
  {
    name: 'W4-P-N05 reduced motion: where only a blink told "now" from "done", the levels still do',
    node: true,
    async run(t) {
      let G = game(); G.f.lockLit = true; G.f.locks = 1;
      let s = lampStates(G, L, 0, true);
      t.equal([s.lockLamp0, s.lockLamp1, s.lockLamp2], [1, CALM.next, 0], 'one ball locked, the next lock open, the third dark');
      G = game(); G.f.modesPlayed = [1, 1, 1, 0, 0, 0]; G.f.modesWon = [1, 0, 0, 0, 0, 0]; G.f.nextMode = 3;
      s = lampStates(G, L, 0, true);
      t.equal([s.mode0, s.mode1, s.mode3, s.mode4], [1, CALM.done, CALM.next, 0], 'between modes: won, played, next, not yet');
      api.startMode(G, 3); G.lampShow = null; s = lampStates(G, L, 0, true);
      t.equal([s.mode3, s.mode0, s.mode1, s.mode4], [1, CALM.won, CALM.done, 0], 'in a mode: running, won, played, not yet');
      G = game(); for (let i = 0; i < 8; i++) G.f.row[i] = 1;
      api.startMode(G, 0); G.lampShow = null; s = lampStates(G, L, 0, true);
      const lit = G.mode.lit.map((i) => 'bh' + BATHHOUSES[i]);
      t.expect(lit.length && lit.every((n) => s[n] === 1), 'Bathhouse Soak: the wanted houses lead');
      t.expect(BATHHOUSES.map((b) => 'bh' + b).filter((n) => !lit.includes(n)).every((n) => s[n] === CALM.done), 'and the collected ones step back');
      t.equal(new Set([0, CALM.idle, CALM.done, CALM.next, 1]).size, 5, 'the levels are distinct');
    },
  },
  // ---------------------------------------------------------------------------------------------- the display
  {
    name: 'W4-P-N05 reduced motion: borders, boil, tower, mode pictures and Mystery reels are one static frame (they move in full motion)',
    node: true,
    async run(t) {
      const cases = [...BORDERED.map((k) => [k, { text: 'X', sub: '', ms: 2000, prio: 3, anim: k }]),
        ['boil', { text: 'BOIL', sub: '', ms: 2200, anim: 'boil' }], ['tower', { text: 'TOWER LEVEL 1', sub: '', ms: 2000, anim: 'tower' }],
        ...MODES.map((m) => ['mode ' + m.id, { text: m.name, sub: 'GO', ms: 2200, prio: 3, anim: { kind: 'mode', id: m.id } }]),
        ['reels', { text: 'THE VAPORS', sub: 'BONUS X UP', ms: 1700, prio: 2, anim: { kind: 'reels', reels: ['BELL', 'SHOE', 'STAR'] } }]];
      for (const [name, c] of cases) {
        t.equal(frames(c, true).distinct, 1, name + ': frames under reduced motion');
        t.expect(frames(c, false).distinct > 1, name + ': moves in full motion');
      }
      // and that frame is the finished one
      const last = (c) => frames(c, false).out.pop();
      const reels = cases[cases.length - 1][1], mode = cases.find(([n]) => n === 'mode derby')[1], tower = cases.find(([n]) => n === 'tower')[1];
      for (const [name, c] of [['reels', reels], ['mode derby', mode], ['tower', tower]]) t.expect(frames(c, true).out[0] === last(c), name + ': the frame the full-motion callout ends on');
      const d = makeDMD(false); d.push({ text: 'X', ms: 2000, prio: 3, anim: 'jackpot' }); d.frame(0, none, true);
      t.expect([0, DW - 1, (DH - 1) * DW, DH * DW - 1].every((i) => d.buf[i] === 2), 'the border is on, all the way round');
    },
  },
  {
    name: 'W4-P-N05 reduced motion: text that would scroll is set out in rows or pages: every word shown, inside the display, a page held 1 s or longer',
    node: true,
    async run(t) {
      const facts = Object.entries(FACTS).map(([id, f]) => [id, { text: 'CENTRAL AVENUE', sub: f.text, ms: 1500, prio: 1 }]);
      const cases = [...facts, ...Object.entries(FACTS).map(([id, f]) => ['big ' + id, { text: 'HALE', sub: f.text, ms: 1500, prio: 1 }]),
        ['row', { text: 'BATHHOUSE ROW COMPLETE', sub: 'GRAND SOAK AT THE VAPORS', ms: 2400, prio: 3, anim: 'row' }],
        ['skill, long', { text: 'SKILL SHOT', sub: FACTS.greatSt.text, ms: 2000, prio: 3, anim: 'skill' }],
        ['boil', { text: 'THE SPRINGS BOIL', sub: FACTS.deep.text, ms: 2200, prio: 2, anim: 'boil' }],
        ['tower', { text: 'TOWER LEVEL 2', sub: FACTS.tower.text, ms: 2000, prio: 2, anim: 'tower' }],
        ['arlington', { text: 'ARLINGTON MULTIBALL', sub: 'RAMP JACKPOTS', ms: 2600, prio: 3, anim: 'multiball' }],
        ['valley', { text: 'VALLEY OF THE VAPORS', sub: 'ALL SHOTS LIT', ms: 3000, prio: 3, anim: 'wizard' }],
        ['grand soak', { text: 'GRAND SOAK', sub: 'HIT BATHHOUSES', ms: 2400, prio: 3, anim: { kind: 'multiball', id: 'soak' } }],
        ...MODES.map((m) => ['mode ' + m.id, { text: m.name, sub: m.cue, ms: 2200, prio: 3, anim: { kind: 'mode', id: m.id } }]),
        ['a longer line than any today', { text: 'CENTRAL AVENUE', sub: (FACTS.greatSt.text + ' ').repeat(3).trim(), ms: 1500, prio: 1 }]];
      let paged = 0;
      for (const [name, c] of cases) {
        for (const art of [true, false]) {
          const d = makeDMD(art), words = new Set();
          const text = d.text.bind(d);
          d.text = (s, x, y, scale = 1, v = 3) => {
            if (x < 0 || x + textWidth(String(s), scale) > DW || y < 0 || y + 7 * scale > DH) t.fail(`${name}: "${s}" is off the display at ${x},${y}`);
            for (const w of String(s).split(' ')) words.add(w);
            return text(s, x, y, scale, v);
          };
          d.push(c);
          const ms = d.cur.ms; let prev = '', since = 0, shortest = Infinity, changes = 0;
          for (let a = 0; a <= ms; a += 10) {
            d.frame(a, none, true);
            const f = d.buf.join('');
            if (a && f !== prev) { shortest = Math.min(shortest, a - since); since = a; changes++; }
            prev = f;
          }
          if (changes) { paged++; t.expect(Math.min(shortest, ms - since) >= 1000, `${name}: a page is held ${Math.min(shortest, ms - since)} ms`); }
          for (const w of `${c.text} ${c.sub}`.split(' ')) t.expect(words.has(w), `${name}${art ? '' : ' (no art)'}: "${w}" is never shown`);
        }
      }
      t.log('callouts that turn a page:', paged, 'of', cases.length * 2);
      const long = { text: 'CENTRAL AVENUE', sub: FACTS.greatSt.text, ms: 1500, prio: 1 };
      t.equal(frames(long, true).distinct, 1, 'a fact is one static frame');
      t.expect(frames(long, false).distinct > 20, 'and still scrolls in full motion');
      t.equal(frames(long, true).ms, frames(long, false).ms, 'for the same time');
    },
  },
  // ---------------------------------------------------------------------------------------------- in the page
  {
    name: 'W4-P-N05 in the game, full motion: the light show moves and the Mystery reels spin (the still pictures below can fail)',
    viewports: ['desktop'],
    async run(t) {
      await fresh(t);
      t.expect(!(await t.state()).reduced, 'full motion');
      await t.game('act', 'lamps', 'jackpot', 30);
      t.expect(await distinct(lampsAt, t, 200000) > 1, 'the light show moves');
      t.equal((await t.state()).view, '3d', 'the 3D table is up');
      t.expect(await distinct(drawnAt, t, 200000) > 1, 'and is drawn moving');
      await fresh(t); await startAward(t, 220000);
      t.expect(await distinct(dotsAt, t, 220000) > 3, 'the reels spin');
      await t.game('act', 'clock', null);
    },
  },
  ...[['Motion: Reduced', false], ['the system setting', true]].map(([how, sys]) => ({
    name: 'W4-P-N05 in the game with ' + how + ': inserts and display hold still through a light show, a multiball and a Mystery award',
    reducedMotion: sys,
    async run(t) {
      if (!sys) await t.game('applySettings', { motion: 'reduced' });
      await t.game('applySettings', { tipsSeen: true });
      await fresh(t);
      t.expect((await t.state()).reduced, 'reduced motion is on');
      await t.game('act', 'lamps', 'jackpot', 30);
      t.equal((await t.state()).lampShow, 'jackpot', 'a light show is up');
      t.equal(await distinct(lampsAt, t, 200000), 1, 'light show: distinct insert pictures');
      t.equal((await t.state()).view, '3d', 'the 3D table is up');
      t.equal(await distinct(drawnAt, t, 200000), 1, 'light show: distinct levels of an insert as drawn');
      await t.game('act', 'clock', 210000); await t.game('act', 'multiball', 'arlington'); await t.game('step', 1);
      t.expect(/ARLINGTON/.test((await t.state()).dmd.text || ''), 'the multiball callout is up');
      t.equal(await distinct(dotsAt, t, 210000), 1, 'multiball callout: distinct pictures');
      const before = await dotsAt(t, 211600), after = await t.page.evaluate(() => { window.dispatchEvent(new Event('resize')); window.__game.step(0); return document.querySelector('#dmd').toDataURL(); });
      t.expect(before === after, 'a still display is painted again after a resize (sizing a canvas clears it)');
      await t.shot('w4-p-n05-multiball-' + (sys ? 'system' : 'setting'), { wait: false });
      await fresh(t); await startAward(t, 220000);
      t.equal((await t.state()).dmd.text, 'THE VAPORS', 'the Mystery callout is up');
      t.equal(await distinct(dotsAt, t, 220000), 1, 'Mystery award: distinct pictures');
      await t.shot('w4-p-n05-mystery-' + (sys ? 'system' : 'setting'), { wait: false });
      await t.game('act', 'clock', null);
    },
  })),
  {
    name: 'W4-P-N05 reduced motion stops animations on ::after as well as ::before',
    viewports: ['desktop'],
    async run(t) {
      const anim = async (motion) => {
        await t.game('applySettings', { motion });
        return t.page.evaluate(() => {
          let s = document.getElementById('probe-css');
          if (!s) { s = document.createElement('style'); s.id = 'probe-css'; s.textContent = '@keyframes probe { to { opacity: 0.5; } } #b-menu::before, #b-menu::after { content: ""; animation: probe 1s infinite; transition: opacity 1s; }'; document.head.appendChild(s); }
          return ['::before', '::after'].map((p) => { const c = getComputedStyle(document.getElementById('b-menu'), p); return [c.animationName, c.transitionDuration]; });
        });
      };
      t.equal(await anim('full'), [['probe', '1s'], ['probe', '1s']], 'full motion: both play');
      t.equal(await anim('reduced'), [['none', '0s'], ['none', '0s']], 'reduced: neither');
    },
  },
];
