// Pipeline wave 6, batch W6-B02 (W6-A): Game Over, High Score, Daily and best-game record.
// W6-S6-04 a qualifying High Score survives a reload during the game-over card or the entry; W6-P-N02 a Daily game that ends after
// midnight is recorded on the day it was dealt; W6-S2-04 the best game (modes won in one game) is kept and shown. (W6-P-N01's test is in pipeline-w4-b05.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dailySeed } from '../src/js/progress.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shot = async (t, name) => {
  await t.waitForAnimations();
  const d = path.resolve(GAME, 'screenshots', 'w6-b02', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};
const read = (t, key) => t.page.evaluate((k) => { const v = localStorage.getItem('hsg-pinball:' + k); return v == null ? null : JSON.parse(v); }, key);
const put = (t, key, value) => t.page.evaluate(([k, v]) => localStorage.setItem('hsg-pinball:' + k, JSON.stringify(v)), [key, value]);
const screenIs = (t, name) => t.page.waitForFunction((n) => window.__game.getState().screen === n, name, { timeout: 15000 });
const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};
// the last ball of a started game drains with this score (and these game tallies)
async function drainLastBall(t, { score = 42000, features = {}, player = {} } = {}) {
  await t.game('pause');
  await t.game('step', 20);
  await t.game('setState', { player: { ball: 3, score, ...player }, features, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
}
const rowsOf = (t) => t.page.evaluate(() => { const s = JSON.parse(localStorage.getItem('hsg-pinball:scores') || 'null'); return s && s.table ? s.table.map((r) => [r.initials, r.score]) : []; });

export const tests = [
  // ---------------------------------------------------------------------------------------------- W6-S6-04
  {
    name: 'W6-S6-04 a qualifying High Score is kept as a pending entry from the moment the game ends: a reload during the game-over card, or at the initials, offers the entry again on the next visit; confirming it adds the row once and clears the pending entry',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });
      // 1. a reload while the card is still on its timer (the 2.6 s wait, here held open)
      await t.page.evaluate(() => { window.__game.overDelay = 600000; });
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 900000 });
      const s = await t.state();
      t.equal([s.scene, await t.game('overPending')], ['over', true], 'the game is over and its card is pending');
      const score = s.player.score;
      t.expect(score > 250000, 'the score qualifies on a fresh profile (#10 is 250,000): ' + score);
      const pend = await read(t, 'pending');
      t.equal(pend && [pend.v, pend.score, pend.difficulty, pend.balls, /^\d{4}-\d{2}-\d{2}$/.test(pend.date)], [1, score, 'standard', 3, true], 'the pending entry is saved at game over: ' + JSON.stringify(pend));
      t.equal((await rowsOf(t)).length, 0, 'no row is written before the initials');
      await t.reload();
      await screenIs(t, 'entry');
      t.equal((await t.page.textContent('#screens .big-score')).trim(), score.toLocaleString('en-US'), 'the next visit opens Initials Entry for that score');
      t.equal(await t.page.evaluate(() => document.activeElement && document.activeElement.id), 'b-ok', 'OK is focused');
      await t.checkLayout();
      await shot(t, 'w6-s6-04-entry-offered-again');
      // 2. a reload at the initials themselves: offered again, still once
      await t.reload();
      await screenIs(t, 'entry');
      t.equal((await t.page.textContent('#screens .big-score')).trim(), score.toLocaleString('en-US'), 'a reload at the entry offers it again');
      await t.page.keyboard.type('ZED');
      await t.page.keyboard.press('Enter');
      await screenIs(t, 'scores');
      t.equal(await t.page.locator('.scores tr.hl').count(), 1, 'the High Scores card highlights the new row');
      t.expect(/ZED/.test(await t.page.locator('.scores tr.hl').textContent()), 'with the initials typed');
      t.equal(await read(t, 'pending'), null, 'the pending entry is cleared once the row is added');
      t.equal((await rowsOf(t)).filter(([i, sc]) => i === 'ZED' && sc === score).length, 1, 'the row is saved once');
      await shot(t, 'w6-s6-04-row-added');
      await t.page.click('#b-back');
      await screenIs(t, 'title');
      // 3. the next visit opens on the title, and the row is still there
      await t.reload();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'title');
      t.equal((await t.state()).screen, 'title', 'with nothing pending, a visit opens on the title');
      t.equal((await t.game('scores', 3, 'standard')).filter((r) => r.initials === 'ZED' && r.score === score).length, 1, 'the row survives the reload, once');
      // 4. an entry the table no longer takes (beaten since, in another tab) is dropped, not offered
      await put(t, 'pending', { v: 1, score: 1000, difficulty: 'standard', balls: 3, date: '2026-11-14' });
      await t.reload();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'title');
      t.equal([(await t.state()).screen, await read(t, 'pending')], ['title', null], 'a pending score under #10 is dropped on the next visit');
      // 5. the usual path, no reload: initials entered in the game that earned them clear the pending entry too
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 1900000 });
      await screenIs(t, 'entry');
      t.expect(!!(await read(t, 'pending')), 'pending while the initials are open');
      await t.page.click('#b-ok');
      await screenIs(t, 'scores');
      t.equal(await read(t, 'pending'), null, 'confirmed in the game: the pending entry is cleared');
      await t.reload();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'title');
      t.equal((await t.state()).screen, 'title', 'and the next visit opens on the title');
    },
  },
  {
    name: 'W6-S6-04 (S6-05 kept) leaving a finished game in the app before its initials, for the title or a new game, abandons the entry: nothing is offered on the next visit',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });
      await t.page.evaluate(() => { window.__game.overDelay = 600000; });
      for (const leave of ['title', 'new game']) {
        await t.game('newGame', { balls: 3 });
        await drainLastBall(t, { score: 900000 });
        t.equal(await t.game('overPending'), true, leave + ': the card is pending');
        t.expect(!!(await read(t, 'pending')), leave + ': and so is the entry');
        if (leave === 'title') await t.game('scene', 'title'); else await t.game('newGame', { balls: 3 });
        t.equal([await t.game('overPending'), await read(t, 'pending')], [false, null], leave + ': leaving cancels the card and abandons the entry');
      }
      await t.game('scene', 'title');
      await t.reload();
      await t.page.waitForFunction(() => window.__game.getState().screen === 'title');
      t.equal((await t.state()).screen, 'title', 'the next visit opens on the title, no entry');
      t.equal((await rowsOf(t)).length, 0, 'and no row was written');
      await t.page.evaluate(() => { window.__game.overDelay = null; });
    },
  },
  {
    name: 'W6-S6-04 the pending entry is read defensively, its row keeps the day its game ended, and it is not written over a newer save (CD-WF0-01)',
    node: true,
    async run(t) {
      const mem = {};
      globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
      try {
        const { loadPending, savePending, clearPending, refreshNewer, addScore, loadScores } = await import('../src/js/save.js');
        refreshNewer();
        t.equal(loadPending(), null, 'no key: nothing pending');
        savePending(900000, 'expert', 5);
        const p = loadPending();
        t.equal([p.v, p.score, p.difficulty, p.balls, /^\d{4}-\d{2}-\d{2}$/.test(p.date)], [1, 900000, 'expert', 5, true], 'a saved entry reads back');
        for (const bad of [{ v: 2, score: 9, balls: 3 }, { v: 1, score: -5, balls: 3 }, { v: 1, score: 'x', balls: 3 }, { v: 1, score: 9, balls: 4 }, [1, 2], 'junk']) {
          mem['hsg-pinball:pending'] = JSON.stringify(bad);
          t.equal(loadPending(), null, 'a damaged or unknown entry is ignored: ' + JSON.stringify(bad));
        }
        mem['hsg-pinball:pending'] = JSON.stringify({ v: 1, score: 5e5, balls: 3, difficulty: 'nope', date: 'yesterday' });
        const q = loadPending();
        t.equal([q.difficulty, /^\d{4}-\d{2}-\d{2}$/.test(q.date)], ['standard', true], 'an unknown table is Standard, a bad date is today');
        clearPending();
        t.equal(mem['hsg-pinball:pending'], 'null', 'clearing leaves no entry');
        // the row keeps the day the game ended
        const i = addScore('OLD', 3000000, 'standard', 3, '2026-11-02');
        t.equal(loadScores(3, 'standard')[i].date, '2026-11-02', 'a pending row is dated the day its game ended');
        // a newer save in the browser: the visit writes nothing to storage, the pending entry included
        mem['hsg-pinball:stats'] = JSON.stringify({ v: 2, games: 99 });
        delete mem['hsg-pinball:pending'];
        refreshNewer();
        savePending(900000, 'standard', 3);
        t.equal(mem['hsg-pinball:pending'], undefined, 'CD-WF0-01: nothing is written over a newer save');
        mem['hsg-pinball:pending'] = JSON.stringify({ v: 2, score: 1, balls: 3, future: true });
        refreshNewer();
        t.expect(refreshNewer(), 'a newer pending entry marks the save as newer');
        t.equal(mem['hsg-pinball:pending'], JSON.stringify({ v: 2, score: 1, balls: 3, future: true }), 'and is left byte for byte');
      } finally { delete globalThis.localStorage; }
    },
  },

  // ---------------------------------------------------------------------------------------------- W6-P-N02
  {
    name: 'W6-P-N02 a Daily table dealt before midnight and finished after it is recorded on the day it was dealt: its play and best, the streak counted from that day, Daily Soak; Play again says it deals today\'s table; a dealt day past the kept history is not written',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t, '2026-11-14');
      await t.game('applySettings', { tipsSeen: true });
      await put(t, 'daily', { v: 1, longest: 1, days: { '2026-11-13': { best: 50000, plays: 1 } } });
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', '2026-11-14');
      t.equal(await t.game('startDaily'), '2026-11-14', 'the Daily is dealt on 2026-11-14');
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', { player: { ball: 3, score: 150000 }, ball: { saveUntil: 0 } });
      await t.game('setToday', '2026-11-15');   // the clock passes midnight before the last ball drains
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => window.__game.getState().screen === 'over', null, { timeout: 15000 });
      const d = await read(t, 'daily');
      const day = d && d.days['2026-11-14'];
      t.expect(!!day && day.plays === 1 && day.best >= 150000, 'the play and its best are on 2026-11-14, the dealt day: ' + JSON.stringify(d && d.days));
      t.equal(d && d.days['2026-11-15'], undefined, 'nothing is written for 2026-11-15, which nobody played');
      t.equal(d && d.longest, 2, 'the streak counts back from the dealt day: Nov 13 and 14');
      const p = await t.game('progress');
      t.equal([p.today, p.streak], ['2026-11-15', 2], 'on Nov 15, today unplayed, the run of two days still stands');
      t.expect(!!p.stats.earned.daily, 'Daily Soak is earned');
      const text = (await t.page.locator('#screens').textContent()).replace(/\s+/g, ' ');
      t.expect(/Daily table: best [\d,]+ · 2 days running/.test(text), 'the game-over card shows the Daily best and the streak: ' + text.slice(0, 300));
      t.equal((await t.page.textContent('#b-again')).trim(), "Play today's Daily table", 'Play again names what it deals: today\'s table, not the one just played');
      await t.checkLayout();
      await shot(t, 'w6-p-n02-over-after-midnight');
      await t.page.click('#b-again');
      await t.waitFrames(4);
      const s = await t.state();
      t.equal([s.screen, s.seed], [null, dailySeed('2026-11-15')], 'and it deals today\'s (Nov 15) table');
      // a Daily dealt more than DAYS_KEPT days before the clock (a tab left open for weeks) is not written
      await t.game('setToday', '2026-11-14');
      await t.game('startDaily');
      await t.game('pause');
      await t.game('setState', { player: { ball: 3, score: 70000 }, ball: { saveUntil: 0 } });
      await t.game('setToday', '2026-12-31');
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      await t.page.waitForFunction(() => window.__game.getState().screen === 'over', null, { timeout: 15000 });
      const d2 = await read(t, 'daily');
      t.equal(d2.days['2026-11-14'].plays, 1, 'a dealt day past the kept history (47 days back) gets no second play');
      t.equal(d2.days['2026-12-31'], undefined, 'nor is the clock day written');
      t.equal((await t.game('progress')).stats.games, 2, 'the game still counts in the lifetime records (2 finished games)');
    },
  },

  // ---------------------------------------------------------------------------------------------- W6-S2-04
  {
    name: 'W6-S2-04 the best game is how many of the four modes one game won (all four once the Valley was lit or played); stats.bestWins is validated, and a record from before it starts at what its tallies prove, with v still 1',
    node: true,
    async run(t) {
      const { bestWinsOf } = await import('../src/js/progress.js');
      const { LADDER } = await import('../src/js/sim/rules.js');
      t.equal(LADDER.wizardWins, 4, 'the Valley takes four wins');
      t.equal([bestWinsOf(null), bestWinsOf({ modesWon: [0, 0, 0, 0, 0, 0] }), bestWinsOf({ modesWon: [1, 0, 1, 0, 0, 0] }), bestWinsOf({ modesWon: [1, 1, 1, 1, 1, 0] })], [0, 0, 2, 4], 'modes won this game, capped at four');
      t.equal([bestWinsOf({ modesWon: [0, 0, 0, 0, 0, 0], wizardLit: true }), bestWinsOf({ modesWon: [0, 0, 0, 0, 0, 0], wizards: 1 }), bestWinsOf({ modesWon: [1, 0, 0, 0, 0, 0], mbs: [0, 0, 1] })], [4, 4, 4], 'a game that lit, played or finished the Valley made all four (its wins restart after it)');
      t.equal(bestWinsOf({ modesWon: ['x', 7, -1, null, 1, 0] }), 2, 'saved values: only positive wins count');
      const mem = {};
      globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
      try {
        const { loadStats, saveStats, refreshNewer } = await import('../src/js/save.js');
        refreshNewer();
        t.equal(loadStats().bestWins, 0, 'a new profile: 0');
        const pre = { v: 1, seed: 2, games: 12, matches: 1, score: 3456000, skillShots: 9, baths: 140, rows: 2, boils: 3, jackpots: 4, wizards: 0, extraBalls: 2, started: 13, mbs: [2, 1, 0], modeWins: [0, 0, 0, 0, 0, 0], best: { easy: 0, standard: 1234500, expert: 777000 }, earned: { checkin: '2026-11-20' }, facts: ['temp'] };
        const as = (o) => { mem['hsg-pinball:stats'] = JSON.stringify(o); return loadStats().bestWins; };
        t.equal([as(pre), as({ ...pre, modeWins: [1, 2, 0, 1, 0, 0] }), as({ ...pre, mbs: [2, 1, 1] }), as({ ...pre, wizards: 1 })], [0, 1, 4, 4], 'a pre-wave record (no bestWins) starts at what it proves: no mode won 0, a mode won 1, the Valley reached 4');
        t.equal([as({ ...pre, bestWins: 3 }), as({ ...pre, bestWins: 99 }), as({ ...pre, bestWins: 'x' }), as({ ...pre, bestWins: -2 }), as({ ...pre, modeWins: [1, 0, 0, 0, 0, 0], bestWins: 2.7 })], [3, 4, 0, 0, 2], 'a saved bestWins is whole, 0 to 4, and never under what the tallies prove');
        mem['hsg-pinball:stats'] = JSON.stringify(pre);
        const s = loadStats();
        for (const k of Object.keys(pre)) t.equal(s[k], pre[k], 'pre-wave field ' + k + ' reads back unchanged');
        saveStats(s);
        const back = JSON.parse(mem['hsg-pinball:stats']);
        t.equal(back.v, 1, 'the record is still version 1 (CD-WF0-01: an older build reads it)');
        for (const k of Object.keys(pre)) t.equal(back[k], pre[k], 'pre-wave field ' + k + ' is written back unchanged');
        t.equal(back.bestWins, 0, 'with bestWins beside them');
      } finally { delete globalThis.localStorage; }
    },
  },
  {
    name: 'W6-S2-04 the best game is kept across games and shown: on Game Over (and the initials card) when a game sets it, beside Modes won on Records, and on the title rank line',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      await t.game('applySettings', { tipsSeen: true });
      t.expect(!/Best game/.test(await t.page.textContent('#t-rank')), 'a new player\'s title has no best game yet');
      // 1. two modes won: a new best, said on Game Over
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 60000, features: { modesWon: [1, 1, 0, 0, 0, 0], modeWins: [1, 1, 0, 0, 0, 0] } });
      await screenIs(t, 'over');
      t.equal(await t.page.locator('#o-bestwins').count(), 1, 'Game Over says the game set a best');
      t.equal((await t.page.textContent('#o-bestwins')).replace(/\s+/g, ' ').trim(), 'Best game: 2 of 4 modes', 'in those words');
      t.equal((await t.game('progress')).stats.bestWins, 2, 'and it is saved');
      await t.checkLayout();
      await shot(t, 'w6-s2-04-over-best-game');
      // 2. one mode won: no new best, nothing said, the best stays
      await t.page.click('#b-again');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 50000, features: { modesWon: [0, 0, 1, 0, 0, 0], modeWins: [0, 0, 1, 0, 0, 0] } });
      await screenIs(t, 'over');
      t.equal(await t.page.locator('#o-bestwins').count(), 0, 'a game under the best says nothing');
      t.equal((await t.game('progress')).stats.bestWins, 2, 'and the best stays 2');
      // 3. the title rank line and Records
      await t.page.click('#b-title');
      await screenIs(t, 'title');
      t.expect(/Best game: 2 of 4 modes/.test(await t.page.textContent('#t-rank')), 'the title rank line shows it: ' + (await t.page.textContent('#t-rank')));
      await t.checkLayout();
      await shot(t, 'w6-s2-04-title-rank');
      await t.page.click('#b-records');
      await screenIs(t, 'records');
      t.equal((await t.page.textContent('#r-bestwins')).trim(), '2 of 4 modes', 'Records shows it');
      const row = await t.page.evaluate(() => { const td = document.querySelector('#r-bestwins'); const tr = td && td.closest('tr'); const prev = tr && tr.previousElementSibling; return [tr && tr.querySelector('th').textContent, prev && prev.querySelector('th').textContent, prev && prev.querySelector('td').textContent]; });
      t.equal(row, ['Best game', 'Modes won', '3'], 'beside Modes won (3, the lifetime count)');
      await t.checkLayout();
      await shot(t, 'w6-s2-04-records');
      await t.page.click('#b-back');
      await screenIs(t, 'title');
      // 4. a qualifying game that lit the Valley: the initials card says it, and the best is 4
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 900000, features: { modesWon: [1, 1, 1, 1, 0, 0], modeWins: [1, 1, 1, 1, 0, 0], wizardLit: true } });
      await screenIs(t, 'entry');
      t.equal((await t.page.textContent('#o-bestwins')).replace(/\s+/g, ' ').trim(), 'Best game: 4 of 4 modes', 'the initials card says the new best');
      await t.checkLayout();
      await shot(t, 'w6-s2-04-entry-best-game');
      t.equal((await t.game('progress')).stats.bestWins, 4, 'saved: 4');
      await t.reload();
      await screenIs(t, 'entry');   // the row is still pending (W6-S6-04)
      await t.page.click('#b-ok');
      await screenIs(t, 'scores');
      await t.page.click('#b-back');
      await screenIs(t, 'title');
      t.expect(/Best game: 4 of 4 modes/.test(await t.page.textContent('#t-rank')), 'it survives a reload');
    },
  },
  {
    name: 'W6-A1 a save written by the pre-wave build loads with nothing lost: settings, both score tables, records, the daily calendar and a saved game; the best game starts at what the records prove; a finished game adds to every old total',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await clearSave(t);
      // every key the pre-wave build (571c225) writes, in its shapes (no bestWins, no pending)
      const PRE = {
        settings: { v: 1, sound: true, music: false, volume: 0.6, sfxVol: 0.9, musicVol: 0.5, ambienceVol: 0.7, motion: 'auto', balls: 3, tier: 'auto', practice: false, textScale: 1, ambience: true, difficulty: 'standard', tipsSeen: true, ballGlow: false, haptics: true, callouts: true, litRim: true },
        scores: { v: 1, table: [{ initials: 'BRN', score: 1234500, date: '2026-11-10', difficulty: 'standard' }, { initials: 'EXP', score: 777000, date: '2026-11-11', difficulty: 'expert' }] },
        scores5: { v: 1, table: [{ initials: 'FIV', score: 2222200, date: '2026-11-12', difficulty: 'standard' }] },
        stats: { v: 1, seed: 2, games: 12, matches: 1, score: 3456000, skillShots: 9, baths: 140, rows: 2, boils: 3, jackpots: 4, wizards: 0, extraBalls: 2, started: 13, mbs: [2, 1, 0], modeWins: [1, 2, 0, 1, 0, 0], best: { easy: 0, standard: 1234500, expert: 777000 }, earned: { checkin: '2026-11-10', win: '2026-11-11' }, facts: ['temp'] },
        daily: { v: 1, longest: 2, days: { '2026-11-13': { best: 90000, plays: 1 }, '2026-11-14': { best: 120000, plays: 2 } } },
        resume: { v: 1, practice: false, difficulty: 'standard', daily: null, rng: 12345, skillLane: 1,
          player: { score: 45000, ball: 2, ballsPerGame: 3, extraBalls: 0, bonusX: 1, tilted: false, warnings: 0, bob: 0, match: null, skillShots: 0, eb: 0 },
          features: { spa: [0, 0, 0], springTemp: 100, boilUntil: 0, row: [0, 0, 0, 0, 0, 0, 0, 0], rowsDone: 0, grandSoakLit: false, grandSoakMult: 1, ramps: 0, towerLevel: 0, locksLit: 1, lockRamps: 0, locks: 0, fifth: 0, spins: 0, ebsLit: 0, mysteryLit: false, modesPlayed: [1, 0, 0, 0, 0, 0], modesWon: [1, 0, 0, 0, 0, 0], nextMode: 1, wizardLit: false, ebLitByModes: false, bathsTotal: 0, orbits: 0, round: 0, boils: 0, reserves: 0, bathHits: 0, jackpots: 0, wizards: 0, mbs: [0, 0, 0], modeWins: [1, 0, 0, 0, 0, 0], held: null, modeCarry: [0, 0, 0, 0, 0, 0], roundModeBonus: 0 } },
      };
      for (const [k, v] of Object.entries(PRE)) await put(t, k, v);
      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', '2026-11-14');
      const s = await t.state();
      for (const k of Object.keys(PRE.settings)) t.equal(s.settings[k], PRE.settings[k], 'setting ' + k + ' is kept');
      t.equal((await t.game('scores', 3, 'standard')).filter((r) => r.initials === 'BRN' && r.score === 1234500).length, 1, 'the 3-ball Standard row is kept');
      t.equal((await t.game('scores', 3, 'expert')).filter((r) => r.initials === 'EXP' && r.score === 777000).length, 1, 'the 3-ball Expert row is kept');
      t.equal((await t.game('scores', 5, 'standard')).filter((r) => r.initials === 'FIV' && r.score === 2222200).length, 1, 'the 5-ball row is kept');
      let p = await t.game('progress');
      for (const k of Object.keys(PRE.stats)) t.equal(p.stats[k], PRE.stats[k], 'record ' + k + ' is kept');
      t.equal(p.stats.bestWins, 1, 'the best game starts at what the records prove (a mode won: 1)');
      t.equal([p.daily.days['2026-11-13'], p.daily.days['2026-11-14'], p.daily.longest, p.streak], [PRE.daily.days['2026-11-13'], PRE.daily.days['2026-11-14'], 2, 2], 'the daily calendar and streak are kept');
      t.equal(await t.page.locator('#b-continue').count(), 1, 'the saved game is offered');
      t.expect(/Best game: 1 of 4 modes/.test(await t.page.textContent('#t-rank')), 'the title shows the best game');
      // the saved game continues and finishes: every old total grows by this game, nothing is lost
      await t.page.click('#b-continue');
      await t.waitFrames(4);
      s.player = (await t.state()).player;
      t.equal([s.player.ball, s.player.score >= 45000], [2, true], 'Continue resumes Ball 2 with its score');
      await drainLastBall(t, { score: 80000, features: { modesWon: [1, 0, 0, 0, 0, 0], modeWins: [1, 0, 0, 0, 0, 0] } });
      await t.page.waitForFunction(() => ['over', 'entry'].includes(window.__game.getState().screen), null, { timeout: 15000 });   // two real Standard rows: any score makes the table
      const fin = (await t.state()).player.score;
      p = await t.game('progress');
      t.equal([p.stats.games, p.stats.started, p.stats.best.standard, p.stats.best.expert, p.stats.facts.includes('temp'), p.stats.earned.checkin, p.stats.earned.win], [13, 13, 1234500, 777000, true, '2026-11-10', '2026-11-11'], 'one more game; the bests, facts and goals as they were');
      t.equal(p.stats.score, PRE.stats.score + fin, 'the lifetime score grows by the game (' + fin + ')');
      t.equal(p.stats.modeWins, [2, 2, 0, 1, 0, 0], 'the mode wins grow by the game');
      t.equal(p.stats.bestWins, 1, 'one mode won: the best game stays 1');
      const raw = await read(t, 'stats');
      t.equal([raw.v, raw.bestWins], [1, 1], 'the saved record is still version 1, with bestWins');
      t.equal((await t.game('scores', 3, 'standard')).filter((r) => r.initials === 'BRN').length, 1, 'and the old rows are still on the table');
    },
  },
];
