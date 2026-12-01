// Pipeline wave 6, batch W6-B03 (W6-A, discovery): W6-S2-03 every Scrapbook fact is shown in play and an undiscovered one says where;
// W6-S2-05 every shot a mode credits is lit, and the Derby's words name its shots; W6-S2-06 the HUD says Mountain Tower; W6-S2-07 the phone's mode pips carry initials.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { api, createGame, newGame, tick, mystery, MODES, lockCounts } from '../src/js/sim/rules.js';
import { buildLamps, lampStates } from '../src/js/sim/lamps.js';
import { autoPlunge } from '../src/js/sim/physics.js';
import { FACTS, FACT_WHERE } from '../src/js/sim/facts.js';
import { reachable } from '../tools/lib/fact-reach.mjs';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const fresh = (seed = 1) => { const G = createGame(T, { seed }); newGame(G, { seed }); G.cues.length = 0; return G; };
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const launched = (G) => { autoPlunge(G.w, 0.9); run(G, 3); G.ball.saveUntil = G.t + 600; G.cues.length = 0; return G; };
const hit = (G, name, type = 'hit') => { G.w.events.push({ t: type, sw: T.sw[name], speed: 1000, dir: 1, ball: G.w.balls[0].id, x: 242 }); tick(G); };
const subs = (G, title) => G.cues.filter((c) => c.k === 'dmd' && c.text === title).map((c) => c.sub);
const L = buildLamps();
const TIMES = Array.from({ length: 240 }, (_, i) => i / 60);   // 4 s, 60 moments a second
const peak = (G, n, reduced = false) => Math.max(...TIMES.map((tt) => lampStates(G, L, tt, reduced)[n]));
const KEY = new Map(Object.entries(FACTS).map(([k, f]) => [f.text, k]));
const NEW18 = ['hottest', 'age', 'springs', 'flow', 'reserved', 'older', 'park', 'baden', 'spa', 'valley', 'rowCount', 'landmark', 'fordyceCost', 'vapors', 'raid', 'vapors1959', 'madden', 'casinos'];
const shot = async (t, name) => {
  await t.waitForAnimations();
  const d = path.resolve(GAME, 'screenshots', 'w6-b03', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S2-03
  {
    name: 'W6-S2-03 check-facts: every one of the 51 facts has a fact() site in rules.js and a Scrapbook hint, and the check fails when a cue that shows facts is taken out',
    node: true,
    async run(t) {
      t.equal(Object.keys(FACTS).length, 51, 'the Scrapbook still counts 51 facts (CD-WF6-16)');
      const src = fs.readFileSync(path.join(GAME, 'src', 'js', 'sim', 'rules.js'), 'utf8');
      const reach = reachable(src);
      t.equal(Object.keys(FACTS).filter((k) => !reach.has(k)), [], 'every key is reached from rules.js');
      t.equal(Object.keys(FACTS).filter((k) => !FACT_WHERE[k]), [], 'every key has a place hint');
      let ok = true, out = '';
      try { out = execFileSync(process.execPath, [path.join(GAME, 'tools', 'check-facts.mjs')], { encoding: 'utf8' }); } catch (e) { ok = false; out = e.stdout; }
      t.expect(ok, 'check-facts passes: ' + out.trim());
      // the guard can fail: without the heat-step line, or the Mystery's, those facts are unreachable again
      const noHeat = src.replace(/^.*factTurn\(G, HEAT_FACTS.*$/m, '');
      t.equal(['hottest', 'age', 'springs', 'flow'].filter((k) => reachable(noHeat).has(k)), [], 'without the heat step the four spring facts are reported');
      const noTown = src.replace(/^.*factTurn\(G, TOWN_FACTS.*$/m, '');
      t.equal(['reserved', 'older', 'park', 'baden', 'spa', 'valley'].filter((k) => reachable(noTown).has(k)), [], 'without the Mystery line the six town facts are reported');
      t.expect(!reachable(src.replace(/fact\('raid'\)/, "fact('nothing')")).has('raid'), 'and without the Raid line, the raid fact');
    },
  },
  {
    name: 'W6-S2-03 in play the 18 facts that were never shown now are: the springs heating into the 130s, a finished Row, a mode starting at The Vapors, the Raid hurry-up and the Mystery reels; every other line is as before',
    node: true,
    async run(t) {
      const seen = new Set();
      const note = (G) => { for (const c of G.cues) if (c.k === 'dmd') for (const s of [c.text, c.sub]) if (KEY.has(s)) seen.add(KEY.get(s)); G.cues.length = 0; };
      for (let seed = 1; seed <= 8; seed++) {
        // the springs: a bumper that takes them from 128 to 131 says a spring fact; the other steps still give the temperature
        const H = launched(fresh(seed));
        H.f.springTemp = 128; hit(H, 'bumper1', 'bumper');
        const heat = H.cues.filter((c) => c.k === 'dmd');
        t.equal(heat.map((c) => [c.text, c.ms, c.prio]), [['SPRINGS AT 131°F', 1600, 1]], `seed ${seed}: the 130s step names the heat and holds for a read`);
        t.expect(['hottest', 'age', 'springs', 'flow'].includes(KEY.get(heat[0].sub)), `seed ${seed}: with a spring fact: ${heat[0].sub}`);
        note(H);
        H.f.springTemp = 118; hit(H, 'bumper2', 'bumper');
        t.equal(H.cues.filter((c) => c.k === 'dmd').map((c) => [c.text, c.sub]), [['SPRING NO. 46', '121°F']], `seed ${seed}: the 120s step is as before`);
        H.cues.length = 0;
        // the Row: the eighth house, then the Row's own line once the award has been read
        const R = launched(fresh(seed));
        R.f.row = [1, 1, 1, 1, 1, 1, 1, 0];
        hit(R, 'bh' + BATHHOUSES[7], 'hit');
        t.equal(subs(R, 'BATHHOUSE ROW COMPLETE'), ['GRAND SOAK AT THE VAPORS'], `seed ${seed}: the award line is unchanged`);
        t.equal(subs(R, 'BATHHOUSE ROW'), [], 'the fact waits');
        note(R); run(R, 2.7);
        const row = R.cues.filter((c) => c.k === 'dmd' && c.text === 'BATHHOUSE ROW');
        t.expect(row.length === 1 && ['rowCount', 'landmark', 'fordyceCost'].includes(KEY.get(row[0].sub)), `seed ${seed}: the Row fact follows: ${JSON.stringify(row.map((c) => c.sub))}`);
        note(R);
        // a mode at The Vapors (the Raid has its clubs line instead), and the Raid hurry-up
        for (let i = 0; i < MODES.length; i++) {
          const M = launched(fresh(seed));
          api.startMode(M, i); run(M, 3.4);
          const v = subs(M, 'THE VAPORS');
          if (MODES[i].id === 'raid') t.equal(v, [], `seed ${seed}: the Raid keeps THE CLUBS`);
          else t.expect(v.length === 1 && ['vapors', 'vapors1959', 'madden', 'casinos'].includes(KEY.get(v[0])), `seed ${seed} ${MODES[i].id}: a Vapors fact after the start: ${v}`);
          note(M);
        }
        const D = launched(fresh(seed));
        api.startMode(D, MODES.findIndex((m) => m.id === 'raid')); run(D, 2.4);
        D.mode.lit = [0]; D.mode.progress = D.mode.need - 1; D.cues.length = 0;
        hit(D, 'bh' + BATHHOUSES[0], 'hit');
        t.equal(subs(D, 'HURRY UP'), ['SHOOT THE VAPORS'], `seed ${seed}: the hurry-up line is unchanged`);
        run(D, 2);
        t.equal(subs(D, 'THE RAID'), [FACTS.raid.text], `seed ${seed}: then the raid itself`);
        note(D);
        // the Mystery: the reels pick a town fact, shown once the award has been read
        for (const id of ['pts10', 'pts25', 'bonusx']) {
          const Y = launched(fresh(seed * 7 + id.length));
          mystery(Y, id);
          t.equal(subs(Y, 'HOT SPRINGS'), [], 'the town fact waits for the award');
          note(Y); run(Y, 1.9);
          const y = subs(Y, 'HOT SPRINGS');
          t.expect(y.length === 1 && ['reserved', 'older', 'park', 'baden', 'spa', 'valley'].includes(KEY.get(y[0])), `a town fact after the Mystery: ${y}`);
          note(Y);
        }
      }
      t.equal(NEW18.filter((k) => !seen.has(k)), [], 'across eight seeds every one of the 18 is shown in play: ' + [...seen].filter((k) => NEW18.includes(k)).length + ' of 18');
      // a drain takes the waiting line with it: nothing of the ball is left waiting
      const W = launched(fresh(3));
      W.f.row = [1, 1, 1, 1, 1, 1, 1, 0]; hit(W, 'bh' + BATHHOUSES[7], 'hit');
      W.ball.saveUntil = 0; for (const b of W.w.balls) Object.assign(b, { x: 242, y: 30, px: 242, py: 30, vx: 0, vy: -900, held: null });
      for (let i = 0; i < 240 && W.scene === 'game'; i++) tick(W);
      t.equal([W.scene, W.timers.filter((q) => !q.bonus).length], ['bonus', 0], 'a drain before the Row line drops it');
    },
  },
  {
    name: 'W6-S2-03 a ranked game records a fact from the new cues in the Scrapbook, and an undiscovered row says where it is found',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.evaluate(() => localStorage.clear());
      await t.reload();
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('act', 'placeBall', 250, 500, 0, 0);
      await t.game('setState', { ball: { saveUntil: 1e9 } });
      await t.game('act', 'award', 'pts10');
      await t.game('step', 240);
      const prog = await t.game('progress');
      const town = ['reserved', 'older', 'park', 'baden', 'spa', 'valley'].filter((k) => prog.stats.facts.includes(k));
      t.equal(town.length, 1, 'the Mystery records one town fact: ' + JSON.stringify(prog.stats.facts));
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-records');
      await t.waitFrames(2);
      if (t.viewport === 'mobile') { await t.page.click('#rt-c'); await t.waitFrames(2); }
      const rows = await t.page.evaluate(() => [...document.querySelectorAll('#r-scrapbook li')].map((li) => ({ got: li.classList.contains('got'), text: li.textContent.trim() })));
      t.equal(rows.length, 51, 'all 51 rows');
      const keys = Object.keys(FACTS);
      const k = keys.indexOf(town[0]);
      t.expect(rows[k].got && rows[k].text === FACTS[town[0]].text, 'the found fact is shown in its place: ' + JSON.stringify(rows[k]));
      const todo = rows.map((r, i) => [r, keys[i]]).filter(([r]) => !r.got);
      t.equal(todo.filter(([r, key]) => r.text !== `Fact #${keys.indexOf(key) + 1} · not yet discovered · found ${FACT_WHERE[key]}`).map(([r]) => r.text), [], 'every undiscovered row says where it is found');
      t.expect(todo.some(([r]) => /found on Central Avenue$/.test(r.text)), 'for example, on Central Avenue');
      t.expect((await t.page.textContent('#rp-c')).includes(`Hot Springs Scrapbook (${prog.stats.facts.length} of 51)`), 'the count is what was found, of 51: ' + prog.stats.facts.length);
      await t.page.locator('#r-scrapbook').scrollIntoViewIfNeeded();
      await t.checkLayout();
      await shot(t, 'w6-s2-03-scrapbook-hints');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S2-05
  {
    name: 'W6-S2-05 every shot a mode credits (found by playing it, not from the lamps) has its arrow or target lit while the mode wants it, the Arlington included, and the check fails without the lock lamp',
    node: true,
    async run(t) {
      // each shot, how the table reports it, and the insert that marks it
      const SHOTS = [['rampMade', 'hit', 'arrowRamp'], ['orbitTop', 'hit', 'arrowOrbit'], ['reserve', 'hit', 'arrowReserve'], ['lock', 'hole', 'arrowLock'], ['vapors', 'hole', 'arrowVapors'], ['spinner', 'hit', 'arrowOrbit'],
        ...BATHHOUSES.map((b) => ['bh' + b, 'hit', 'bh' + b])];
      const situations = [];
      MODES.forEach((M, i) => situations.push({ name: M.id, make: (G) => { api.startMode(G, i); run(G, 2.4); } }));
      situations.push({ name: 'raid, the hurry-up', make: (G) => { api.startMode(G, 2); run(G, 2.4); G.mode.phase = 2; G.mode.lit = []; G.mode.data.value = 100000; } });
      const at = (G) => JSON.stringify([G.mode && G.mode.progress, G.mode && G.mode.phase, G.mode && G.mode.lit, G.mode && G.mode.data.spins, G.mode && G.mode.data.horses && G.mode.data.horses[0], G.f.modesWon]);
      const credited = {}, unlit = [];
      for (const s of situations) {
        for (const [sw, type, lamp] of SHOTS) {
          const G = launched(fresh(11)); G.f.lockLit = false; G.f.mysteryLit = false;
          s.make(G); G.lampShow = null;
          const lit = peak(G, lamp), before = at(G);
          for (let k = 0; k < (sw === 'spinner' ? 2 : 1); k++) { G.w.events.push({ t: type, sw: T.sw[sw], speed: 2000, dir: 1, ball: G.w.balls[0].id, x: 242 }); tick(G); }
          if (at(G) === before) continue;
          (credited[s.name] ||= []).push(sw);
          if (lit < 1) unlit.push(`${s.name}: ${sw} counts, but ${lamp} peaks at ${lit}`);
        }
      }
      t.log('credited: ' + JSON.stringify(credited));
      t.equal(unlit, [], 'every credited shot is lit');
      for (const id of ['soak', 'derby', 'raid', 'tower', 'tub', 'coaster']) t.expect((credited[id] || []).includes('lock'), id + ': the Arlington counts, so it is among the lit shots: ' + JSON.stringify(credited[id]));
      t.expect(!(credited['raid, the hurry-up'] || []).includes('lock'), 'the Raid hurry-up wants only the Vapors: the lock pays a bonus there and stays a plain shot');
      t.equal((credited.derby || []).filter((k) => k !== 'lock').sort(), ['orbitTop', 'rampMade', 'reserve'], 'Derby: the ramp, the orbit and Reserve Street, as its words say');
      // the guard: Derby lights the Arlington; once the mode no longer counts it (the hurry-up), it is back at the floor
      const G = launched(fresh(11)); G.f.lockLit = false; api.startMode(G, 1); run(G, 2.4); G.lampShow = null;
      t.equal([lockCounts(G.mode), peak(G, 'arrowLock')], [true, 1], 'Derby lights the Arlington');
      G.mode.id = 'raid'; G.mode.phase = 2;
      t.expect(!lockCounts(G.mode) && peak(G, 'arrowLock') < 0.2, 'a mode that does not count it leaves it at the floor: ' + peak(G, 'arrowLock'));
      // under reduced motion the lit Arlington is steady
      const R = launched(fresh(11)); R.f.lockLit = false; api.startMode(R, 1); run(R, 2.4); R.lampShow = null;
      t.equal(Math.min(...TIMES.map((tt) => lampStates(R, L, tt, true).arrowLock)), 1, 'reduced motion: the Arlington steady at 1 in Derby');
    },
  },
  {
    name: 'W6-S2-05 the Derby is announced with RAMP, ORBIT, RESERVE, Help says where the Arlington counts, and the lock arrow is drawn lit in Derby',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      t.equal([MODES[1].cue, MODES[1].goal], ['RAMP, ORBIT, RESERVE', 'RAMP, ORBIT, RESERVE: WIN THE RACE'], 'the words name the three arrows');
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, motion: 'full' });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('setState', { features: { lockLit: false }, ball: { inLane: false, saveUntil: 1e9 } });
      await t.game('step', 2);
      const level = () => t.page.evaluate(() => { const g = window.__game; let m = 0; for (const ms of [600100, 600300, 600500, 600700]) { g.act('clock', ms); g.step(0); m = Math.max(m, g.act('lampLevel', 'arrowLock')); } return m; });
      const idle = await level();
      await t.game('act', 'mode', 1);
      await t.game('step', 6);
      const s = await t.state();
      t.equal([s.dmd.text, s.dmd.sub], ['DERBY DAY', 'RAMP, ORBIT, RESERVE'], 'the start says RAMP, ORBIT, RESERVE');
      await t.game('step', 300);
      const lit = await level();
      t.expect(lit > 2 * idle && lit > 1, 'the Arlington arrow is drawn lit in Derby: ' + lit + ' (open play, lock unlit: ' + idle + ')');
      await t.game('act', 'clock', null);
      await shot(t, 'w6-s2-05-derby-lock-lit');
      await t.game('scene', 'title');
      await t.waitIdle(10000);
      await t.page.click('#b-help');
      await t.waitFrames(2);
      const help = await t.page.textContent('#screens');
      t.expect(help.includes('In a mode it counts too, and its arrow lights: double in Derby Day, a bath in Bathhouse Soak, a lead in the Raid'), 'Help says where the Arlington counts');
      t.expect(/derby day\s*:\s*ramp, orbit, reserve: win the race/i.test(help), 'and the mode list gives the Derby its three shots');
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S2-06
  {
    name: 'W6-S2-06 the HUD line says Mountain Tower n/3, not Tower n/3 beside the Tower mode, and stays whole and one line at 100% and 130% text',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const read = () => t.page.evaluate(() => {
        const m = document.querySelector('#modeline'), c = getComputedStyle(m), r = m.getBoundingClientRect();
        return { text: m.textContent, over: m.scrollWidth - m.clientWidth, font: parseFloat(c.fontSize), h: r.height, lh: parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2, w: r.width };
      });
      for (const scale of [1, 1.3]) {
        await t.waitIdle(30000);
        await t.game('applySettings', { tipsSeen: true, textScale: scale });
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('step', 1200);
        await t.page.waitForFunction(() => !window.__game.getState().dmd.text, null, { timeout: 20000 });
        const lines = [];
        for (const [features, ball] of [[{ modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 0, 0, 0, 0, 0], nextMode: 5, towerLevel: 2 }, { saveUntil: 0 }], [{ modesWon: [1, 1, 0, 0, 0, 0], modesPlayed: [1, 1, 0, 0, 0, 0], nextMode: 5, towerLevel: 3 }, { saveUntil: 1e9 }]]) {
          await t.page.evaluate(([f, b]) => { const g = window.__game; if (b.saveUntil) b.saveUntil = g.getState().t + 12; g.setState({ features: f, ball: b }); g.step(1); }, [features, ball]);
          await t.waitFrames(2);
          lines.push(await read());
        }
        t.log(scale + ': ' + JSON.stringify(lines));
        // W6-S2-04: on a phone the save line keeps the next mode and the tower count makes way for it (it is back once the save ends: lines[0])
        t.expect(/Wins 1\/4 · Mountain Tower 2\/3/.test(lines[0].text) && (t.viewport === 'mobile' ? /^SAVE 12s · Wins 2\/4 · Next Coaster$/ : /Mountain Tower 3\/3/).test(lines[1].text), `${scale}: the line names the Mountain Tower: ${lines.map((l) => l.text).join(' | ')}`);
        t.expect(lines.every((l) => !/(^|· )Tower \d\/3/.test(l.text)), 'and never the bare Tower n/3');
        t.expect(lines.every((l) => l.over <= 0), `${scale}: nothing is cut off: ${lines.map((l) => l.over)}`);
        t.expect(lines.every((l) => l.h <= l.lh * 1.5), `${scale}: one line high: ${lines.map((l) => l.h + '/' + l.lh)}`);
        if (t.viewport === 'mobile') t.expect(lines.every((l) => l.font >= 13 * (scale > 1 ? 1.05 : 1)), `${scale}: the pill keeps its text at least as large as 100% text (13.1 px): ${lines.map((l) => l.font)}`);
        if (scale > 1) await shot(t, 'w6-s2-06-mountain-tower-130');
        else await shot(t, 'w6-s2-06-mountain-tower');
      }
      if (t.viewport === 'mobile') {
        // the narrowest phone, the longest line: the pill takes 'Mt. Tower' rather than going under 11 px, and goes back to the full name when there is room
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(3);
        await t.page.evaluate(() => { const g = window.__game; g.setState({ player: { score: 123456789 }, features: { wizardLit: false, grandSoakLit: true, towerLevel: 3 }, ball: { saveUntil: 0 } }); g.step(1); });
        await t.waitFrames(2);
        const narrow = await read();
        t.expect(/^Wins \d\/4 · Mt\. Tower 3\/3 · Next Grand Soak$/.test(narrow.text) && narrow.font >= 11 && narrow.over <= 0, '320 px at 130%: the short name keeps the line whole at 11 px or more: ' + JSON.stringify(narrow));
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.waitFrames(3);
        const wide = await read();
        t.expect(/Mountain Tower 3\/3/.test(wide.text) && wide.over <= 0, 'and back at 390 px the full name returns: ' + wide.text);
      }
      await t.game('applySettings', { textScale: 1 });
    },
  },
  // ---------------------------------------------------------------------------------------------- W6-S2-07
  {
    name: 'W6-S2-07 on a phone in portrait each mode pip carries its two-letter initial beside its state mark, inside the pip (W6-S5-05: the pips grow with Text size, 20 px or more, initials 10 px or more); beside the table the chips keep their names',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      let strip100 = null;   // W6-S5-05: the strip at 100% text, to see it grow at 130%
      for (const scale of [1, 1.3]) {
        await t.game('applySettings', { tipsSeen: true, textScale: scale, motion: 'full' });
        await t.game('newGame', { balls: 3, seed: 5 });
        await t.game('pause');
        await t.game('setState', { features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 0, 0, 0, 0], nextMode: 5 }, ball: { inLane: false, saveUntil: 0 } });
        await t.game('step', 1);
        await t.waitFrames(2);
        const read = () => t.page.evaluate(() => {
          const grid = document.querySelector('#modegrid'), g = grid.getBoundingClientRect();
          return { grid: { w: g.width, h: g.height }, pips: [...grid.querySelectorAll('li')].map((li) => {
            const b = li.getBoundingClientRect(), a = getComputedStyle(li, '::after'), be = getComputedStyle(li, '::before');
            return { cls: li.className, w: Math.round(b.width), h: Math.round(b.height), ini: a.content, iniPx: parseFloat(a.fontSize), mark: be.content, over: li.scrollWidth > li.clientWidth + 1 || li.scrollHeight > li.clientHeight + 1, label: li.getAttribute('aria-label') };
          }) };
        });
        let v = await read();
        t.log(scale + ' open: ' + JSON.stringify(v));
        t.equal(v.pips.map((p) => p.label), ['Soak: won', 'Derby: played', 'Raid: unplayed', 'Tower: unplayed', 'Tubs: unplayed', 'Coaster: next'], scale + ': the pips keep their names for a screen reader');
        if (t.viewport === 'mobile') {
          t.equal(v.pips.map((p) => p.ini), ['"So"', '"De"', '"Ra"', '"To"', '"Tu"', '"Co"'], scale + ': each pip shows its initial');
          t.equal(v.pips.map((p) => p.mark), ['"✓"', '"○"', 'none', 'none', 'none', '"▸"'], scale + ': won, played and next keep their marks');
          t.expect(v.pips.every((p) => p.w >= 20 && p.w === p.h && !p.over), scale + ': every pip is round, 20 px or more, and holds both: ' + JSON.stringify(v.pips.map((p) => [p.w, p.h, p.over])));
          t.expect(v.pips.every((p) => p.iniPx >= 10), scale + ': the initials are at least 10 px: ' + v.pips.map((p) => p.iniPx));
          if (scale === 1) { t.equal([Math.round(v.grid.w), Math.round(v.grid.h)], [140, 26], '100%: the strip is six 20 px pips (140 x 26)'); strip100 = v.grid; }
          else t.expect(strip100 && v.grid.w > strip100.w + 20 && v.pips[0].w >= 25, scale + ': at 130% text the pips grow with it: ' + JSON.stringify([strip100, v.grid, v.pips[0].w]));
          await t.game('act', 'mode', 3);
          await t.game('step', 2);
          v = await read();
          t.equal([v.pips[3].cls, v.pips[3].ini, v.pips[3].mark, v.pips[3].over], ['on', '"To"', '"●"', false], scale + ': a running mode keeps its initial under its dot');
          await t.game('act', 'dmdClear');
          await t.game('step', 1);
          await t.checkLayout();
          await shot(t, 'w6-s2-07-pips-' + Math.round(scale * 100));
        } else {
          t.expect(v.pips.every((p) => p.ini === 'none' || p.ini === 'normal'), 'beside the table the chips show their names, with no initial added: ' + v.pips.map((p) => p.ini));
        }
      }
      await t.game('applySettings', { textScale: 1 });
    },
  },
];
