// Pipeline wave 4, batch W4-B17: WF-5 ux_architecture (W5-S1-05 resume-snapshot Records merge, Game Over ruleset badge / High Score proximity / compact Match footnote, and mode failure progress-delta sub-lines; W5-S1-06 already_done in 7c72a56).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec, BATHHOUSES } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, api, MODES } from '../src/js/sim/rules.js';
import { textWidth, DW } from '../src/js/ui/dmd.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = compileTable(spec);
const MODE = Object.fromEntries(MODES.map((m, i) => [m.id, i]));

const shot = async (t, name) => {
  await t.waitForAnimations();
  const d = path.resolve(GAME, 'screenshots', 'w4-b17', t.viewport);
  fs.mkdirSync(d, { recursive: true });
  await t.page.screenshot({ path: path.join(d, name + '.png') });
};

const clearSave = async (t, day = '2026-11-14') => {
  await t.page.evaluate(() => localStorage.clear());
  await t.reload();
  await t.waitIdle(30000);
  await t.game('setToday', day);
};

async function drainLastBall(t, { score = 48000, ball = 3, features = {}, player = {} } = {}) {
  await t.game('pause');
  await t.game('step', 20);
  await t.game('setState', { player: { ball, score, ...player }, features, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
}

function inPlay(seed = 51) {
  const G = createGame(T, { seed });
  newGame(G, { balls: 3, seed });
  Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: 0 } });
  Object.assign(G.ball, { inLane: false, launched: true, saveUntil: 0 });
  G.cues.length = 0;
  return G;
}
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
function hit(G, name) {
  const b = G.w.balls[0];
  G.w.events.push({ t: 'hit', sw: T.sw[name], speed: 1200, dir: 1, ball: b && b.id, x: 240, y: 500 });
  tick(G);
}

export const tests = [
  // ---------------------------------------------------------------------------------------------- W5-S1-05 (node)
  {
    name: 'W5-S1-05 Derby BEATEN AT THE WIRE and timed mode OVER callouts include m.progress/m.need progress-delta sub-lines that fit on the 128 px DMD without scrolling',
    node: true,
    async run(t) {
      // 1. Derby Day BEATEN AT THE WIRE (3rd & 4th place) reports place + progress/100%
      {
        const G = inPlay(101);
        api.startMode(G, MODE.derby);
        run(G, 2.4);
        hit(G, 'rampMade'); hit(G, 'rampMade');   // 36%
        G.cues.length = 0;
        G.mode.data.horses[1] = 100; G.mode.data.horses[2] = 60; G.mode.data.horses[3] = 20;
        tick(G);
        const c = G.cues.find((q) => q.k === 'dmd' && q.text === 'BEATEN AT THE WIRE');
        t.expect(!!c, 'BEATEN AT THE WIRE callout emitted');
        t.equal(c && c.sub, '3RD · 36/100%', 'BEATEN AT THE WIRE includes rank and progress/need: ' + (c && c.sub));
        t.expect(c && textWidth(c.sub) <= DW - 2, 'sub-line fits 128 px DMD without scrolling: ' + (c && textWidth(c.sub)));
      }

      // 2. Non-near-miss timed expirations across all 6 modes include non-empty progress/need sub-lines
      const cases = [
        ['soak', (G) => { hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]); hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]); }, 'BATHHOUSE SOAK OVER', '2/5 · 3 SHORT'],
        ['derby', (G) => { hit(G, 'rampMade'); hit(G, 'rampMade'); G.mode.data.horses[1] = 70; G.mode.data.horses[2] = 55; G.mode.data.horses[3] = 20; }, 'DERBY DAY OVER', '3RD · 36/100%'],
        ['raid', (G) => { hit(G, 'bh' + BATHHOUSES[G.mode.lit[0]]); }, 'RAID! 1967 OVER', '1/3 · 2 SHORT'],
        ['tower', () => {}, 'TOWER CLIMB OVER', '0/3 · 3 SHORT'],
        ['tub', (G) => { hit(G, 'orbitTop'); hit(G, 'rampMade'); }, 'TUB RACE OVER', '2/5 · 3 SHORT'],
        ['coaster', (G) => { hit(G, 'orbitTop'); }, 'COASTER HILL OVER', '1/4 · 3 SHORT'],
      ];
      for (const [id, setup, wantTitle, wantSub] of cases) {
        const G = inPlay(120 + MODE[id]);
        api.startMode(G, MODE[id]);
        run(G, 2.4);
        setup(G);
        G.cues.length = 0;
        G.mode.end = G.t + 0.05;
        run(G, 0.2);
        const c = G.cues.find((q) => q.k === 'dmd' && q.text === wantTitle);
        t.expect(!!c, id + ' emitted ' + wantTitle);
        t.equal(c && c.sub, wantSub, id + ' timeout sub-line includes progress/need: ' + (c && c.sub));
        t.expect(c && textWidth(c.sub) <= DW - 2, id + ' sub-line fits 128 px DMD without scrolling: ' + (c && textWidth(c.sub)));
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- W5-S1-05 (browser)
  {
    name: 'W5-S1-05 Records merges active ranked game and saved ranked resume tallies (never practice), and Game Over foregrounds run ruleset badge, High Score/Rank proximity, and next mode above compact Match footnote',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const DAY = '2026-11-14';
      await clearSave(t, DAY);
      await t.game('applySettings', { tipsSeen: true });
      await t.page.evaluate(() => { window.__game.ladder = true; });

      // 1. Mid-game ranked run -> earn The Whole Row & Locked In at the Arlington -> drain Ball 1 to save resume -> reload to Title
      await t.page.click('#b-play');
      await t.waitFrames(4);
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', {
        player: { ball: 1, score: 142500, skillShots: 1 },
        features: { bathHits: 8, rowsDone: 1, mbs: [1, 0, 0], jackpots: 2 },
        ball: { saveUntil: 0 },
      });
      await t.game('step', 2);
      // Active mid-game Records includes #r-live-note and merged tallies
      await t.game('scene', 'records');
      await t.waitFrames(2);
      t.equal((await t.page.textContent('#r-live-note')).trim(), 'Includes your game in progress.', 'active-game Records labels live merge');
      await t.page.click('#b-back');
      await t.waitFrames(2);

      // Drain Ball 1 -> Ball 2 resume written -> reload to Title (demo=true, Continue visible)
      await t.game('newGame', { balls: 3, seed: 11, difficulty: 'standard' });
      await t.game('pause');
      await t.game('step', 20);
      await t.game('setState', {
        player: { ball: 1, score: 142500, skillShots: 1 },
        features: { bathHits: 8, rowsDone: 1, mbs: [1, 0, 0], jackpots: 2 },
        ball: { saveUntil: 0 },
      });
      await t.game('step', 2);
      await t.game('act', 'placeBall', 242, 60, 0, -1500);
      await t.game('step', 400);
      const savedBall2 = await t.state();
      t.equal(savedBall2.player.ball, 2, 'Ball 2 served and resume saved');
      const savedScore = savedBall2.player.score;

      await t.reload();
      await t.waitIdle(30000);
      await t.game('setToday', DAY);
      await t.page.waitForSelector('#b-continue');
      // Title progress() stays saved-only (preserving council-w2-d legacy semantics)
      t.equal((await t.game('progress')).stats.score, 0, 'Title progress() keeps saved-only score before resume is finished');
      // Opening Records from Title with a ranked Continue merges the saved resume tally right beside earned Goals!
      await t.page.click('#b-records');
      await t.waitFrames(2);
      t.equal((await t.page.textContent('#r-live-note')).trim(), 'Includes your saved game in progress.', 'Title Records with ranked resume labels saved-game merge');
      const ovResume = await t.page.textContent('#rp-a');
      t.expect(ovResume.includes(`${savedScore.toLocaleString('en-US')} points in all`), 'resume-merged Records shows score alongside earned Goals: ' + ovResume.slice(0, 140));
      t.expect(/Bathhouse Rows completed\s*1/.test(ovResume) && /Arlington Multiballs\s*1/.test(ovResume) && /Jackpots\s*2/.test(ovResume) && /Skill shots\s*1/.test(ovResume), 'resume-merged Records shows live Rows/Arlington/Jackpots/Skill counts (not 0s)');
      const savedStillZero = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:stats')));
      t.equal([savedStillZero.score, savedStillZero.rows, savedStillZero.mbs[0]], [0, 0, 0], 'resume merge never mutates stored stats');
      await t.checkLayout({ allowScrollY: true });
      await shot(t, 'w5-s1-05-records-resume');
      await t.page.click('#b-back');
      await t.page.waitForSelector('#b-continue');

      // 2. Continue and finish the game (non-qualifying 180,000 on Standard 3-ball) -> verify Game Over ruleset badge, High Score gap, Rank gap, next mode, and compact Match footnote below
      await t.page.evaluate(() => { window.__game.ladder = true; });
      await t.page.click('#b-continue');
      await t.waitFrames(6);
      await drainLastBall(t, { score: 180000, ball: 3, features: { rowsDone: 1, mbs: [1, 0, 0] } });
      await t.page.waitForSelector('#b-again');
      t.equal((await t.state()).screen, 'over', 'non-qualifying score opens Game Over');
      const finalScore = (await t.state()).player.score;
      const expectedGap = 250000 - finalScore;

      // Single commit without double-counting
      const afterOver = await t.game('progress');
      t.equal([afterOver.stats.games, afterOver.stats.score, afterOver.stats.rows, afterOver.stats.mbs[0]], [1, finalScore, 1, 1], 'finishing resumed game commits tallies exactly once');

      const metaTxt = (await t.page.textContent('#o-meta')).replace(/\s+/g, ' ').trim();
      t.expect(/STANDARD/.test(metaTxt) && /3-ball table/.test(metaTxt), 'Game Over #o-meta shows STANDARD + 3-ball table: ' + metaTxt);
      const gapTxt = (await t.page.textContent('#o-hs-gap')).trim();
      t.equal(gapTxt, `${expectedGap.toLocaleString('en-US')} points below #10 on the Standard table (250,000)`, 'Game Over #o-hs-gap names exact points to #10 cutoff: ' + gapTxt);
      const summaryTxt = (await t.page.textContent('.summary')).trim();
      t.expect(/Rank: Bellhop · [0-9,]+ points to Towel Runner/.test(summaryTxt), 'Game Over summary shows points to next Rank: ' + summaryTxt);
      const nextTxt = (await t.page.textContent('#o-next')).trim();
      t.expect(/Next run opens with /.test(nextTxt), 'Game Over #o-next names next rotating start mode: ' + nextTxt);
      const matchTxt = (await t.page.textContent('#o-match')).trim();
      t.expect(/^Match: a score that ends in [0-9][0-9] is a match, and is stamped in your records\.$/.test(matchTxt), 'Game Over #o-match keeps plain S2-04 line: ' + matchTxt);
      // Redundant <p>Match <b>XX</b></p> removed; #o-match sits below #o-meta, #o-hs-gap, and #o-next
      const order = await t.page.evaluate(() => {
        const top = (s) => document.querySelector(s).getBoundingClientRect().top;
        const redundantMatch = [...document.querySelectorAll('.screen > p')].some((p) => p.id !== 'o-match' && /^Match\s+\d{2}$/.test(p.textContent.trim()));
        return { redundantMatch, meta: top('#o-meta'), gap: top('#o-hs-gap'), next: top('#o-next'), match: top('#o-match') };
      });
      t.equal(order.redundantMatch, false, 'redundant standalone Match XX paragraph removed');
      t.expect(order.meta < order.gap && order.gap < order.next && order.next < order.match, 'Game Over orders ruleset, High Score gap, and next mode above compact Match footnote: ' + JSON.stringify(order));
      const contrast = await t.contrastReport({ selector: '#screens' });
      t.equal(contrast.fails.length, 0, 'Game Over passes WCAG contrast: ' + JSON.stringify(contrast.fails.slice(0, 3)));
      await t.checkLayout();
      await shot(t, 'w5-s1-05-over-standard');

      // 3. Daily Table Game Over -> #o-meta shows DAILY + 3-ball · Standard
      await t.page.click('#b-daily');
      await t.waitFrames(4);
      await drainLastBall(t, { score: 62000, ball: 3 });
      await t.page.waitForSelector('#b-again');
      const dailyMeta = (await t.page.textContent('#o-meta')).replace(/\s+/g, ' ').trim();
      t.expect(/DAILY/.test(dailyMeta) && /3-ball · Standard/.test(dailyMeta), 'Daily Game Over #o-meta shows DAILY + 3-ball · Standard: ' + dailyMeta);
      t.expect(/points below #10 on the Standard table \(250,000\)/.test(await t.page.textContent('#o-hs-gap')), 'Daily Game Over shows Standard #10 proximity');
      await t.checkLayout();
      await shot(t, 'w5-s1-05-over-daily');

      // 4. Expert 5-ball Game Over -> #o-meta shows EXPERT + 5-ball table, #o-hs-gap names Expert table
      await t.game('newGame', { balls: 5, seed: 13, difficulty: 'expert' });
      await drainLastBall(t, { score: 88000, ball: 5 });
      await t.page.waitForSelector('#b-again');
      const expMeta = (await t.page.textContent('#o-meta')).replace(/\s+/g, ' ').trim();
      t.expect(/EXPERT/.test(expMeta) && /5-ball table/.test(expMeta), 'Expert 5-ball Game Over #o-meta shows EXPERT + 5-ball table: ' + expMeta);
      t.expect(/points below #10 on the Expert table \(250,000\)/.test(await t.page.textContent('#o-hs-gap')), 'Expert Game Over shows Expert #10 proximity');
      await t.checkLayout();

      // 5. Practice Game Over -> #o-meta shows PRACTICE · UNRANKED, no #o-hs-gap, keeps Practice game: not ranked; Practice resume never merges into Records
      await t.game('newGame', { balls: 3, seed: 15, practice: true, difficulty: 'standard' });
      await drainLastBall(t, { score: 90000, ball: 3, player: { tilted: true } });
      await t.page.waitForSelector('#b-again');
      const pracMeta = (await t.page.textContent('#o-meta')).replace(/\s+/g, ' ').trim();
      t.expect(/PRACTICE · UNRANKED/.test(pracMeta), 'Practice Game Over #o-meta shows PRACTICE · UNRANKED: ' + pracMeta);
      t.equal(await t.page.locator('#o-hs-gap').count(), 0, 'Practice Game Over omits High Score proximity');
      t.expect(/Practice game: not ranked/.test(await t.page.textContent('.screen')), 'Practice Game Over keeps unranked notice');

      // Practice resume snapshot on Title must NOT merge into Records
      await t.page.evaluate(() => {
        localStorage.setItem('hsg-pinball:resume', JSON.stringify({
          v: 1, practice: true, difficulty: 'standard', daily: null,
          player: { score: 500000, ball: 2, ballsPerGame: 3, skillShots: 4, eb: 1 },
          features: { bathHits: 9, rowsDone: 3, boils: 2, jackpots: 5, wizards: 0, mbs: [2, 1, 0], modeWins: [1, 1, 0, 0, 0, 0] },
        }));
      });
      await t.reload();
      await t.waitIdle(30000);
      await t.page.click('#b-records');
      await t.waitFrames(2);
      t.equal(await t.page.locator('#r-live-note').count(), 0, 'Practice resume does not trigger Records live-merge note');
      const ovPrac = await t.page.textContent('#rp-a');
      t.expect(!/500,000/.test(ovPrac) && /Bathhouse Rows completed\s*1/.test(ovPrac), 'Practice resume tallies are never merged into Records');

      await t.page.evaluate(() => { window.__game.ladder = false; localStorage.clear(); });
    },
  },
];
