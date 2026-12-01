// Pipeline wave 7, batch W7-B02 (R4-A): the live name tags and the hit flash off the Central Avenue orbit lane, the feature labels and the balls
// (W6-S4-01, absorbing W6-S4-08 and W6-S1-04), and the Valley's two rule bugs: a Valley that drains to one ball says what it forfeits (W6-P-N02),
// and a tilted Valley earns no wizard credit (W6-P-N03, CD-WF6-26). Locked specifics: wf-6/CONTRACT.md sections 3.8 and 5 (R4-A), CD-WF6-06, CD-WF6-26.
import fs from 'node:fs';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api } from '../src/js/sim/rules.js';
import { gameTally, addTally, emptyTally, goalById } from '../src/js/progress.js';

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
