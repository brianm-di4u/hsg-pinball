// Pipeline wave 7, batch W7-B04 (R4-C, round 4): feel and UI minors. W6-S5-03: a ready beat when a game resumes with a ball loose on the table.
// W6-S5-05: the phone's mode pips grow with Text size. W6-S5-06: Settings says Vibration is off while Motion is Reduced.
// W6-S1-05: Help states the mode ladder in three short steps. W6-S2-04: the phone's status line keeps the next mode during the ball save.
// W6-S2-05: Derby Day's side line says the race place.
// Locked specifics: wf-6/CONTRACT.md section 5 (R4-C), CD-WF5-05 (the menu closes at once), CD-WF4-01 (not a mid-rally hit-stop).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DMD } from '../src/js/ui/dmd.js';
import { GOAL_LINE } from '../src/js/ui/coach.js';
import { LADDER } from '../src/js/sim/rules.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  const d = path.resolve(GAME, 'screenshots', 'w7-b04', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};
// the display's dots as the hook gives them: 32 rows of 0-3 levels
const dotsOf = (d) => Array.from({ length: 32 }, (_, y) => Array.from(d.buf.slice(y * 128, y * 128 + 128)).join(''));
const READY_DOTS = (() => { const d = new DMD(); d.center('READY', 9, 2); return dotsOf(d); })();

// a live game, the clock held by the test hook, with one ball loose high on the table (it falls as soon as the table runs)
async function loose(t, seed = 5) {
  await t.game('applySettings', { tipsSeen: true });
  await t.game('newGame', { balls: 3, seed });
  await t.page.evaluate(() => { const g = window.__game; g.pause(); g.act('placeBall', 250, 500, 0, 0); g.setState({ ball: { inLane: false, launched: true, saveUntil: 0 } }); g.step(1); g.act('dmdClear'); });
}
const ballOf = (s) => s.physics.balls.filter((b) => !b.held).map((b) => [+b.x.toFixed(3), +b.y.toFixed(3)]);
// a page with the real clock stopped, and one live ball held still where it touches nothing (as pipeline-w1-b02)
const still = (t, seed = 5) => t.page.evaluate((n) => { const g = window.__game; g.newGame({ seed: n }); g.pause(); g.act('placeBall', 250, 500, 0, 0); g.setState({ ball: { inLane: false, launched: true, saveUntil: 0 } }); g.step(1); }, seed);
// the phone header as it is drawn (as pipeline-w1-b02)
const header = (t) => t.page.evaluate(() => {
  const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const line = (q) => { const e = document.querySelector(q), c = getComputedStyle(e), range = document.createRange(); range.selectNodeContents(e); const w = range.getBoundingClientRect(); return { text: e.textContent, cut: e.scrollWidth > e.clientWidth || w.width > e.getBoundingClientRect().width + 0.5, px: parseFloat(c.fontSize), shown: c.display !== 'none' && c.visibility === 'visible' && e.getBoundingClientRect().width > 0, lines: range.getClientRects().length }; };
  return { score: line('#score'), pill: line('#modeline'), rs: r('#score'), rp: r('#modeline'), dmd: r('.dmd-frame'), menu: r('#b-menu'), mute: r('#b-mute'), grid: r('#modegrid'), vw: innerWidth };
});
const overlap = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

export const tests = [
  {
    name: 'W6-S5-03 Resume with a ball loose holds the table still under READY (display and callout) until the first flip, which starts it and is applied; the menu closes and the sound comes back at once',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await loose(t);
      // the player's pause (Esc), then the test hook lets go of the clock: the menu alone holds the game now
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      await t.page.evaluate(() => { window.__game.readyMs = 60000; window.__game.resume(); });
      await t.page.keyboard.press('Escape');
      let s = await t.state();
      t.equal(s.screen, null, 'the menu closed with the press (CD-WF5-05: no slow transition)');
      t.expect(!s.paused && !s.audio.paused, 'the game and its sound are back at once: ' + JSON.stringify({ paused: s.paused, audio: s.audio.paused }));
      t.expect(s.ready > 0, 'and the ready beat runs: ' + s.ready);
      const tick0 = s.physics.tick, at0 = ballOf(s), frame0 = s.frame;
      await t.page.waitForFunction((f) => window.__game.getState().frame >= f + 20, frame0, { timeout: 10000 });
      s = await t.state();
      t.equal(s.physics.tick, tick0, 'twenty frames later the table has not run a tick');
      t.equal(ballOf(s), at0, 'and the loose ball has not moved');
      t.equal(await t.game('dmdRows'), READY_DOTS, 'the display says READY');
      if (t.viewport === 'desktop') t.equal(await t.page.textContent('#co-t'), 'READY', 'and so does the callout on the table');
      await shot(t, 'w6-s5-03-ready');
      // the first flip: the beat ends and the flip lands
      await t.page.keyboard.down('KeyZ');
      await t.page.waitForFunction((k) => { const g = window.__game.getState(); return g.physics.tick > k + 3 && g.physics.flippers.find((f) => f.side === 'L').held; }, tick0, { timeout: 5000 }).catch(() => {});
      s = await t.state();
      t.equal(s.ready, 0, 'the flip ended the beat');
      t.expect(s.physics.tick > tick0 + 3 && s.physics.flippers.find((f) => f.side === 'L').held, 'and was applied: the left flipper is up: ' + JSON.stringify([tick0, s.physics.tick, s.physics.flippers]));
      t.expect(JSON.stringify(ballOf(s)) !== JSON.stringify(at0), 'the ball is moving again: ' + JSON.stringify([at0, ballOf(s)]));
      await t.page.keyboard.up('KeyZ');
      t.expect((await t.game('dmdRows')).join('') !== READY_DOTS.join(''), 'READY is gone from the display');
      await t.page.evaluate(() => { window.__game.readyMs = null; });
    },
  },
  {
    name: 'W6-S5-03 the beat ends by itself after 0.8 s; a pause on blur ends the same way; no beat for a ball in the shooter lane',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await loose(t, 7);
      // the window loses focus with the ball loose: the game pauses itself, and Resume brings the beat
      await t.page.evaluate(() => { window.__game.resume(); window.dispatchEvent(new Event('blur')); });
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      const tick0 = (await t.state()).physics.tick;
      await t.page.click('#b-resume');
      await t.page.evaluate(() => { window.__w7b04 = performance.now(); });
      let s = await t.state();
      t.expect(s.screen === null && s.ready > 0.5, 'Resume after a pause on blur starts the beat: ' + s.ready);
      t.expect(s.physics.tick <= tick0 + 1, 'with the table still: ' + [tick0, s.physics.tick]);
      // it ends by itself (waited for as a state), never before 0.8 s of frames, and the table runs
      // the last tick seen while the beat was still on: the frame that ends the beat may step the table at once (on a slow machine
      // by more than one tick), so the tick read after it says nothing about the beat itself
      await t.page.waitForFunction(() => { const g = window.__game.getState(); if (g.ready > 0) window.__w7b04tick = g.physics.tick; return g.ready === 0; }, null, { timeout: 10000, polling: 'raf' });
      const held = await t.page.evaluate(() => performance.now() - window.__w7b04);
      const end = await t.page.evaluate(() => window.__w7b04tick);
      await t.page.waitForFunction((k) => window.__game.getState().physics.tick > k + 30, end, { timeout: 10000 });
      t.expect(held >= 750, 'the beat lasted its 0.8 s: ' + Math.round(held) + ' ms');
      t.expect(end <= tick0 + 1, 'and nothing ran during it: ' + [tick0, end]);
      // a served ball waiting in the lane: no beat
      await t.game('newGame', { balls: 3, seed: 7 });
      await t.page.waitForFunction(() => { const g = window.__game.getState(); return g.ball.inLane; }, null, { timeout: 10000 });
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => window.__game.getState().screen === 'pause', null, { timeout: 5000 });
      await t.page.keyboard.press('Escape');
      s = await t.state();
      t.expect(s.screen === null && s.ready === 0, 'a ball in the shooter lane resumes with no beat: ' + s.ready);
    },
  },
  {
    name: 'W6-S5-05 on a phone in portrait the mode pips grow with Text size (20 px or more, initials 10 px or more, marks 8 px or more, both inside the pip), stay on screen and clear of the score plate and Menu, and leave a ten-digit score at 11 px or more; 320x568 and 390x844 at 100% and 130%',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const sizes = {};
      for (const [w, h] of [[320, 568], [390, 844]]) {
        await t.page.setViewportSize({ width: w, height: h });
        for (const scale of [1, 1.3]) {
          const at = `${w}x${h} ${scale * 100}%`;
          await t.game('applySettings', { textScale: scale, tipsSeen: true, motion: 'full' });
          await t.waitFrames(3);
          await still(t);
          await t.page.evaluate(() => { const g = window.__game; g.setState({ player: { score: 1234567890 }, features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 0, 0, 0, 0], nextMode: 5 } }); g.act('mode', 3); g.step(1); });
          await t.waitFrames(2);
          const v = await header(t), pips = await t.page.evaluate(() => [...document.querySelectorAll('#modegrid li')].map((li) => {
            const b = li.getBoundingClientRect(), a = getComputedStyle(li, '::after'), be = getComputedStyle(li, '::before');
            return { cls: li.className, w: b.width, h: b.height, l: b.left, r: b.right, ini: parseFloat(a.fontSize), mark: be.content === 'none' ? null : parseFloat(be.fontSize), over: li.scrollWidth > li.clientWidth + 1 || li.scrollHeight > li.clientHeight + 1 };
          }));
          t.log(at + ': ' + JSON.stringify({ pip: pips[0].w, ini: pips[0].ini, marks: pips.map((p) => p.mark), score: v.score.px }));
          t.equal(pips.map((p) => p.cls), ['won', 'played', '', 'on', '', ''], at + ': won, played, a running mode and two unplayed');
          t.expect(pips.every((p) => p.w >= 20 && Math.abs(p.w - p.h) < 0.5 && !p.over), at + ': round pips of 20 px or more, holding mark and initial: ' + JSON.stringify(pips.map((p) => [p.w, p.over])));
          t.expect(pips.every((p) => p.ini >= 10) && pips.every((p) => p.mark === null || p.mark >= 8), at + ': initials 10 px or more, marks 8 px or more');
          t.expect(pips.every((p) => p.l >= 0 && p.r <= v.vw), at + ': inside the screen');
          t.expect(!overlap(v.grid, v.rs) && !overlap(v.grid, v.menu) && !overlap(v.grid, v.mute) && !overlap(v.grid, v.rp), at + ': clear of the score plate, Menu, the speaker and the status line');
          t.expect(v.score.shown && !v.score.cut && v.score.px >= 11, at + ': a ten-digit score keeps 11 px or more: ' + v.score.px);
          sizes[at] = pips[0].w;
          await shot(t, `w6-s5-05-pips-${w}-${scale * 100}`);
        }
      }
      t.expect(sizes['390x844 130%'] >= 25 && sizes['390x844 130%'] > sizes['390x844 100%'] + 4, 'at 130% text the pips grow with it, where there is room: ' + JSON.stringify(sizes));
      t.expect(sizes['320x568 130%'] >= sizes['320x568 100%'], 'and never shrink below their 100% size: ' + JSON.stringify(sizes));
      await t.game('applySettings', { textScale: 1 });
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
  {
    name: 'W6-S5-06 Settings says Vibration is off while Motion is Reduced (chosen, or asked for by the system), keeps the player\'s choice, and says nothing when Motion is Full',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const read = () => t.page.evaluate(() => {
        const s = document.querySelector('#s-haptics'), h = document.querySelector('#s-haptics-hint');
        return s ? { val: s.value, desc: s.getAttribute('aria-describedby'), hint: h ? h.textContent : null, live: h ? h.getAttribute('aria-live') : null, shown: !!h && h.getBoundingClientRect().height > 0 } : null;
      });
      const OFF = 'Off while Motion is Reduced.';
      for (const from of ['title', 'pause']) {
        await t.game('applySettings', { motion: 'reduced', haptics: true, tipsSeen: true });
        if (from === 'title') await t.game('scene', 'settings');
        else { await t.game('newGame', { balls: 3, seed: 5 }); await t.game('scene', 'pause'); await t.page.click('#b-settings'); }
        let v = await read();
        t.expect(!!v, from + ': the Vibration row is there');
        if (!v) return;
        t.equal(v, { val: '1', desc: 's-haptics-hint', hint: OFF, live: 'polite', shown: true }, from + ': Motion Reduced: the row still reads On (the player\'s choice) and its hint, tied to it, says it is off');
        await t.page.selectOption('#s-motion', 'full');
        v = await read();
        t.equal([v.val, v.hint], ['1', ''], from + ': Motion Full: no hint');
        t.equal((await t.state()).settings.haptics, true, from + ': the choice is kept');
        await t.page.selectOption('#s-motion', 'reduced');
        t.equal((await read()).hint, OFF, from + ': Reduced again: the hint is back at once');
        await t.page.selectOption('#s-motion', 'auto');
        t.equal((await read()).hint, '', from + ': Follow system, and the system asks for nothing: no hint');
        await t.page.emulateMedia({ reducedMotion: 'reduce' });
        await t.page.waitForFunction((o) => (document.querySelector('#s-haptics-hint') || {}).textContent === o, OFF, { timeout: 5000 }).catch(() => {});
        t.equal((await read()).hint, OFF, from + ': Follow system, and the system asks for reduced motion: the hint follows');
        if (from === 'title') await shot(t, 'w6-s5-06-settings-vibration');
        await t.page.emulateMedia({ reducedMotion: 'no-preference' });
        await t.page.waitForFunction(() => (document.querySelector('#s-haptics-hint') || {}).textContent === '', null, { timeout: 5000 }).catch(() => {});
        t.equal((await read()).hint, '', from + ': and goes when the system stops asking');
        await t.page.click('#b-back');
      }
      await t.game('applySettings', { motion: 'auto' });
      await t.game('scene', 'title');
    },
  },
  {
    name: 'W6-S1-05 Help states the mode ladder as three short steps and lists what happens when a mode slips away, in the same words as before; the goal line is unchanged (CD-WF6-05)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('scene', 'help');
      if (t.viewport === 'mobile') await t.page.click('#ht-b');
      await t.waitFrames(2);
      const v = await t.page.evaluate(() => {
        const box = (q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent.replace(/\s+/g, ' ').trim(), h: r.height, w: r.width }; };
        return { ladder: box('#help-ladder'), slips: [...document.querySelectorAll('#help-slips li')].map((li) => li.textContent.trim()), head: box('.hp-b-modes .slips-head'), modes: box('.hp-b-modes'), goal: box('#screens .goal-line') };
      });
      t.equal(v.ladder && v.ladder.text, 'Win 2: light the Extra Ball · Win 4: light the Valley of the Vapors · Finish it: next Round', 'the ladder in three steps');
      t.expect(v.ladder && v.ladder.h > 0, 'and it is on screen');
      t.equal(v.head && v.head.text, 'If a mode slips away', 'the safety nets have their own heading');
      t.equal(v.slips, ['A mode you lose pays a smaller bonus.', 'Timing out one shot shy pays a near-miss bonus.', 'A lost mode keeps part of its progress when it comes round again.', 'If the ball drains in a mode you have made a start on, it waits: the Vapors serves it next, with what you made.'], 'four short rules');
      // the words the paragraph said before are all still there (no rule changed)
      for (const said of ['the wizard mode: all lanes, Lock and Bathhouse Row feed the pot; cash the pot at the Vapors before the balls drain to one; finishing a Row lights a 2× Super Collect', 'pays a smaller bonus', 'one shot shy pays a near-miss bonus', 'keeps part of its progress when it comes round again', 'it waits: the Vapors serves it next, with what you made', 'Finish the Valley and the round goes up with higher goals, values and mechanical remixes (shifting Raid targets, boil boosts, reversing Soak)', 'The bar under the modes counts your wins, and its notch is the extra ball']) {
        t.expect(v.modes.text.includes(said), 'Help still says: ' + said);
      }
      t.equal(v.goal && v.goal.text, 'Goal. ' + GOAL_LINE, 'the goal line above is as it was');
      t.equal(GOAL_LINE, 'Score big: light the Row, win four modes, reach the Valley of the Vapors.', 'GOAL_LINE is unchanged (CD-WF6-05)');
      t.equal([LADDER.ebWins, LADDER.wizardWins], [2, 4], 'the steps are the rules\' own numbers');
      await t.checkLayout({ allowScrollY: true });
      await t.page.evaluate(() => { const e = document.querySelector('#help-ladder'); if (e) e.scrollIntoView({ block: 'start' }); });
      await shot(t, 'w6-s1-05-help-ladder');
      await t.game('scene', 'title');
    },
  },
  {
    name: 'W6-S2-04 on a phone the status line keeps what the Vapors serves next while the ball save runs (the tower count makes way and comes back after it); beside the table the line is as it was',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, textScale: 1 });
      await still(t);
      // the display clears its text on its own clock, so a slow machine steps the table many more times before it does: the ball is put
      // back at rest each time, so it has not drained (scene 'game', not 'bonus') when the line is read, however many steps that took
      await t.page.waitForFunction(() => { const g = window.__game; g.act('placeBall', 250, 500, 0, 0); g.step(30); return !g.getState().dmd.text; }, null, { timeout: 20000 });
      await t.page.evaluate(() => { const g = window.__game; g.act('placeBall', 250, 500, 0, 0); g.step(1); });
      t.equal((await t.state()).scene, 'game', 'the ball is still in play when the line is read');
      const line = async (f, save) => {
        await t.page.evaluate(([x, sv]) => { const g = window.__game; g.setState({ features: x, ball: { saveUntil: sv ? g.getState().t + 12 : 0 } }); g.step(1); }, [f, save]);
        return t.page.textContent('#modeline');
      };
      const base = { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 0, 0, 0, 0, 0], nextMode: 1, towerLevel: 2, ebLit: false, grandSoakLit: false, wizardLit: false };
      if (t.viewport === 'mobile') {
        t.equal(await line(base, true), 'SAVE 12s · Wins 1/4 · Next Derby', 'during the save: the save, the wins and the next mode');
        t.equal(await line(base, false), 'Wins 1/4 · Mountain Tower 2/3 · Next Derby', 'after it the tower count is back');
        for (const [f, want] of [[{ ebLit: true }, 'Extra Ball'], [{ grandSoakLit: true }, 'Grand Soak'], [{ wizardLit: true }, 'Valley']]) t.equal(await line({ ...base, ...f }, true), 'SAVE 12s · Wins 1/4 · Next ' + want, 'during the save, what the Vapors serves: ' + want);
      } else {
        t.equal(await line(base, true), 'Wins 1/4 · Mountain Tower 2/3 · SAVE 12s', 'beside the table the line has room for all of it, as before');
        t.equal(await line(base, false), 'Wins 1/4 · Mountain Tower 2/3', 'and without the save');
      }
      // the longest save line on the narrowest phone at 130% text: whole, one line, 11 px or more, clear of the display, the pips and the buttons
      if (t.viewport === 'mobile') {
        for (const [w, h] of [[320, 568], [390, 844]]) {
          await t.page.setViewportSize({ width: w, height: h });
          for (const scale of [1, 1.3]) {
            await t.game('applySettings', { textScale: scale });
            await t.waitFrames(3);
            await line({ ...base, modesWon: [1, 1, 1, 0, 0, 0], ebLit: true }, true);
            await t.waitFrames(2);
            const v = await header(t), at = `${w}x${h} ${scale * 100}%`;
            t.equal(v.pill.text, 'SAVE 12s · Wins 3/4 · Next Extra Ball', at + ': the line');
            t.expect(v.pill.shown && !v.pill.cut && v.pill.lines === 1 && v.pill.px >= 11, at + ': whole, on one line, at 11 px or more: ' + JSON.stringify(v.pill));
            for (const k of ['dmd', 'menu', 'mute', 'rs', 'grid']) t.expect(!overlap(v.rp, v[k]), `${at}: clear of ${k}`);
            if (w === 320 && scale > 1) await shot(t, 'w6-s2-04-save-next-320-130');
          }
        }
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
    },
  },
  {
    name: 'W6-S2-05 Derby Day\'s side line and phone line say the race place beside the progress and the clock, the same place the display shows; whole on a 320 px phone at 130% text',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true, textScale: 1 });
      const derby = async (horses) => {
        await still(t);
        await t.page.evaluate((h) => { const g = window.__game; g.setState({ features: { held: { i: 1, progress: h[0], phase: 1, horses: h, want: '', spins: 0 } }, ball: { saveUntil: 0 } }); g.act('mode', 1); g.step(1); }, horses);
        const s = await t.state();
        return { line: await t.page.textContent('#modeline'), dmd: s.dmd.line, horses: s.mode && s.mode.data.horses, id: s.mode && s.mode.id };
      };
      for (const [horses, place, PLACE] of [[[40, 55, 30, 20], '2nd', '2ND'], [[40, 20, 30, 10], '1st', '1ST'], [[10, 55, 30, 20], '4th', '4TH']]) {
        const v = await derby(horses);
        t.equal(v.id, 'derby', 'Derby Day runs');
        t.expect(new RegExp(`^Derby · ${horses[0]}% · ${place} · \\d+s$`).test(v.line), `the line says the place: ${v.line} (horses ${v.horses})`);
        t.expect(v.dmd.endsWith('· ' + PLACE), 'and it is the display\'s place: ' + v.dmd);
      }
      await shot(t, 'w6-s2-05-derby-place');
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('applySettings', { textScale: 1.3 });
        await t.waitFrames(3);
        await derby([40, 55, 30, 20]);
        await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 20 } }); g.act('multiball', 'arlington'); g.step(1); });
        await t.waitFrames(2);
        const v = await header(t);
        t.expect(/^SAVE \d+s · Derby · 40% · 2nd · \d+s · Arlington$/.test(v.pill.text), '320 px, 130%: save, the Derby with its place, and the multiball: ' + v.pill.text);
        t.expect(v.pill.shown && !v.pill.cut && v.pill.lines === 1 && v.pill.px >= 11, 'whole, on one line, at 11 px or more: ' + JSON.stringify(v.pill));
        await shot(t, 'w6-s2-05-derby-320-130');
        await t.game('applySettings', { textScale: 1 });
        await t.page.setViewportSize({ width: 390, height: 844 });
      }
    },
  },
];
