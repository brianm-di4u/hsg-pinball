// Wave 2, Batch W2-B02: W1-S3-14 (merged W6-S6-02) — serialized, idempotent Daily & career completion
// coordinated by stable finish runId across real tabs, mixed/absent/denied locks, forced interleaving,
// partial storage failures, retries, stale Continue expiry, W1-P-N03 connected bridges, and newer saves.
import { createGame, newGame } from '../src/js/sim/rules.js';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { gameTally } from '../src/js/progress.js';

const T = compileTable(spec);
const readKey = (p, k) => p.evaluate((key) => {
  const raw = localStorage.getItem('hsg-pinball:' + key);
  return raw == null ? null : JSON.parse(raw);
}, k);

const drainDaily = (p, score, finishDay) => p.evaluate(({ sc, day }) => {
  const g = window.__game;
  if (day) g.setToday(day);
  g.setState({ player: { ball: 3, score: sc }, ball: { saveUntil: 0 } });
  g.act('placeBall', 242, 60, 0, -1500);
  g.step(400);
}, { sc: score, day: finishDay });

const startDailyAt = (p, dealtDay) => p.evaluate((day) => {
  const g = window.__game;
  g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
  g.setToday(day);
  g.startDaily();
  g.pause();
  g.step(20);
  g.overDelay = 0;
}, dealtDay);

export const tests = [
  // ---------------------------------------------------------------------------------------------- 1. Node unit & interleaving tests
  {
    name: 'W1-S3-14 node: commitFinish serializes by runId, preserves higher best & distinct plays (incl. equal scores), deduplicates retries & partial failures, honors W1-P-N03 bridge, protects legacy/v>1 saves, and reconciles lockless reentrant writes',
    node: true,
    async run(t) {
      const mem = new Map();
      let failKeys = new Set();
      let onSetItem = null;
      const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          get length() { return mem.size; },
          key(i) { return [...mem.keys()][i] ?? null; },
          getItem: (k) => (mem.has(k) ? mem.get(k) : null),
          setItem(k, v) {
            if (onSetItem) onSetItem(k, v);
            if (failKeys.has(k)) throw Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
            mem.set(k, String(v));
          },
          removeItem: (k) => { mem.delete(k); },
          clear: () => { mem.clear(); },
        },
      });
      try {
        const save = await import('../src/js/save.js');
        t.equal(typeof save.commitFinish, 'function', 'save.js exports commitFinish');
        t.equal(typeof save.reconcileFinishes, 'function', 'save.js exports reconcileFinishes');
        if (typeof save.commitFinish !== 'function') return;

        const mkEntry = (score, dealt, today, runId = save.newId(), extra = {}) => {
          const G = createGame(T, { seed: 1 });
          newGame(G, { balls: 3, difficulty: 'standard', seed: 1 });
          G.player.score = score;
          return {
            runId,
            t: Date.now(),
            today,
            dealt,
            score,
            diff: 'standard',
            matched: false,
            tally: gameTally(G),
            bestWins: 0,
            earnedNow: [],
            ...extra,
          };
        };

        // (a) High-then-low and low-then-high orders preserve maximum, count both distinct plays, award daily once
        save.refreshNewer();
        const idA = save.newId(), idB = save.newId();
        const rA = save.commitFinish(mkEntry(150000, '2026-12-12', '2026-12-13', idA));
        const rB = save.commitFinish(mkEntry(40000, '2026-12-12', '2026-12-13', idB));
        t.equal([rA.saved, rB.saved], [true, true], 'both finishes commit');
        t.expect(rA.added.includes('daily') && rA.added.includes('checkin'), 'first finish earns daily & checkin');
        t.equal(rB.added, [], 'second finish earns no duplicate goals');
        const d1 = save.loadDaily('2026-12-13'), s1 = save.loadStats();
        t.equal(d1.days['2026-12-12'], { best: 150000, plays: 2 }, 'high-then-low keeps higher best and 2 plays');
        t.equal(d1.days['2026-12-13'], undefined, 'no finish-date entry created');
        t.equal([s1.games, s1.score, s1.best.standard], [2, 190000, 150000], 'career tallies merge both runs');
        t.equal([d1.runs, s1.runs], [[idA, idB], [idA, idB]], 'both receipts stored in daily and stats');

        // Replaying an already committed runId is a pure no-op
        const replay = save.commitFinish(mkEntry(150000, '2026-12-12', '2026-12-13', idA));
        t.equal([replay.saved, replay.duplicate, replay.added], [true, true, []], 'replayed runId is idempotent');
        t.equal(save.loadDaily('2026-12-13').days['2026-12-12'], { best: 150000, plays: 2 }, 'replay does not increment plays');
        t.equal(save.loadStats().games, 2, 'replay does not increment games');

        // Equal-score independent finish with a fresh runId counts distinctly
        const idC = save.newId();
        const rC = save.commitFinish(mkEntry(150000, '2026-12-12', '2026-12-13', idC));
        t.equal([rC.saved, rC.duplicate], [true, false], 'equal-score independent finish commits distinctly');
        t.equal(save.loadDaily('2026-12-13').days['2026-12-12'], { best: 150000, plays: 3 }, 'equal-score independent play increments plays to 3');

        // (b) Reverse order (low then high) + late W1-P-N03 connected bridge
        mem.clear(); save.refreshNewer();
        mem.set('hsg-pinball:daily', JSON.stringify({
          v: 1, longest: 1,
          days: { '2026-12-08': { best: 30000, plays: 1 }, '2026-12-10': { best: 50000, plays: 1 } },
        }));
        const b1 = save.commitFinish(mkEntry(45000, '2026-12-09', '2026-12-12'));
        const b2 = save.commitFinish(mkEntry(180000, '2026-12-09', '2026-12-12'));
        t.equal([b1.daily.streak, b1.daily.span], [2, 3], 'late bridge keeps backward streak=2 and connected span=3');
        t.expect(b1.added.includes('streak3') && b1.added.includes('daily'), 'first late bridge finish unlocks streak3 once');
        t.equal(b2.added, [], 'second late bridge finish does not duplicate streak3 or daily');
        t.equal(b2.daily.newBest, true, 'higher second finish reports newBest');
        const db = save.loadDaily('2026-12-12');
        t.equal([db.days['2026-12-09'], db.days['2026-12-12'], db.longest], [{ best: 180000, plays: 2 }, undefined, 3], 'reversed bridge preserves best, plays=2, longest=3, no Dec 12 entry');

        // (c) Partial save failure: daily succeeds, stats fails -> no false award; retry with SAME runId finishes stats once without double-counting daily
        mem.clear(); save.refreshNewer();
        const idP = save.newId();
        failKeys = new Set(['hsg-pinball:stats']);
        const partFail = save.commitFinish(mkEntry(120000, '2026-12-12', '2026-12-12', idP));
        t.equal([partFail.saved, partFail.dailyOk, partFail.statsOk, partFail.added], [false, true, false, []], 'partial stats failure reports saved=false and zero awards');
        t.equal(save.loadDaily('2026-12-12').days['2026-12-12'], { best: 120000, plays: 1 }, 'daily wrote once with receipt');
        t.equal(save.loadStats().games, 0, 'stats remained uncommitted');
        failKeys = new Set();
        const partRetry = save.commitFinish(mkEntry(120000, '2026-12-12', '2026-12-12', idP));
        t.equal([partRetry.saved, partRetry.dailyOk, partRetry.statsOk], [true, true, true], 'retry with same runId succeeds');
        t.expect(partRetry.added.includes('daily') && partRetry.added.includes('checkin'), 'retry awards daily & checkin once');
        t.equal(save.loadDaily('2026-12-12').days['2026-12-12'], { best: 120000, plays: 1 }, 'retry did NOT double-count daily plays');
        t.equal(save.loadStats().games, 1, 'retry committed stats exactly once');

        // (d) Partial save failure: daily fails -> stats MUST NOT commit daily goal or games ahead of daily
        mem.clear(); save.refreshNewer();
        const idQ = save.newId();
        failKeys = new Set(['hsg-pinball:daily']);
        const dailyFail = save.commitFinish(mkEntry(95000, '2026-12-12', '2026-12-12', idQ));
        t.equal([dailyFail.saved, dailyFail.dailyOk, dailyFail.added], [false, false, []], 'daily write failure aborts commit with no award');
        t.equal(save.loadStats().games, 0, 'stats not written when daily failed');
        failKeys = new Set();
        const dailyRetry = save.commitFinish(mkEntry(95000, '2026-12-12', '2026-12-12', idQ));
        t.equal([dailyRetry.saved, save.loadDaily('2026-12-12').days['2026-12-12'].plays, save.loadStats().games], [true, 1, 1], 'retry commits both daily and stats once');

        // (e) Forced synchronous reentrant interleaving (simulating lockless race inside setItem)
        mem.clear(); save.refreshNewer();
        const idR1 = save.newId(), idR2 = save.newId();
        let resR2 = null;
        onSetItem = (k) => {
          if (k === 'hsg-pinball:daily') {
            onSetItem = null;
            resR2 = save.commitFinish(mkEntry(42000, '2026-12-12', '2026-12-13', idR2), { deferCleanup: true });
          }
        };
        const resR1 = save.commitFinish(mkEntry(175000, '2026-12-12', '2026-12-13', idR1), { deferCleanup: true });
        save.reconcileFinishes();
        t.equal([resR1.saved, resR2.saved], [true, true], 'both interleaved lockless finishes succeed');
        const dr = save.loadDaily('2026-12-13'), sr = save.loadStats();
        t.equal(dr.days['2026-12-12'], { best: 175000, plays: 2 }, 'lockless reentrant race preserves higher best and both plays');
        t.equal([sr.games, sr.score], [2, 217000], 'lockless reentrant race preserves both career tallies');
        const dailyAwards = [resR1.added.includes('daily'), resR2.added.includes('daily')].filter(Boolean).length;
        t.equal(dailyAwards, 1, 'exactly one tab earns Daily Soak under lockless reentrant interleaving');
        t.equal([...mem.keys()].filter((k) => k.startsWith('hsg-pinball:fin:')).length, 0, 'staged fin:* keys cleaned up after reconciliation');

        // (f) Newer-version save (CD-WF0-01) stays byte-for-byte untouched
        mem.clear();
        const v2Daily = JSON.stringify({ v: 2, days: { '2026-12-12': { best: 999999, plays: 9 } }, longest: 9 });
        const v2Stats = JSON.stringify({ v: 2, games: 99, future: true });
        mem.set('hsg-pinball:daily', v2Daily);
        mem.set('hsg-pinball:stats', v2Stats);
        save.refreshNewer();
        const nv = save.commitFinish(mkEntry(88000, '2026-12-12', '2026-12-12'));
        t.equal(nv.saved, true, 'newer-save visit succeeds in memory');
        t.equal([mem.get('hsg-pinball:daily'), mem.get('hsg-pinball:stats')], [v2Daily, v2Stats], 'CD-WF0-01: v2 keys untouched byte-for-byte');
        t.equal([...mem.keys()].filter((k) => k.startsWith('hsg-pinball:fin:')).length, 0, 'CD-WF0-01: zero fin:* keys written over newer save');
      } finally {
        onSetItem = null;
        failKeys = new Set();
        if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage);
        else delete globalThis.localStorage;
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- 2. Ruling 108 two-tab & forced interleaving across lock modes
  {
    name: 'W1-S3-14 two real tabs & forced interleaving across midnight (mixed, denied, absent locks + no-IDB), both orders, equal qualifying scores, Records, stale Continue, and new Daily',
    url: 'index.html?tier=2d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const a = t.page;
      await t.waitIdle(30000);

      // Part A: Two real tabs — mixed lock support (Tab A normal, Tab B navigator.locks undefined + storage events suppressed)
      // Run BOTH serial/overlapping orders: (1) high-first then stale low, (2) low-first then stale high
      const b = await a.context().newPage();
      try {
        await b.goto(a.url());
        await b.waitForFunction(() => window.__game?.isIdle());

        for (const [label, scA, scB] of [['high-first', 165000, 48000], ['low-first', 48000, 165000]]) {
          await a.evaluate(() => localStorage.clear());
          await a.reload(); await t.waitIdle(30000);
          await b.reload(); await b.waitForFunction(() => window.__game?.isIdle());
          // Suppress storage events in Tab B so its in-memory state stays stale; disable navigator.locks in Tab B (mixed locks!)
          await b.evaluate(() => {
            Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
            window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true);
          });
          await startDailyAt(a, '2026-12-12');
          await startDailyAt(b, '2026-12-12');

          // Finish both after midnight (2026-12-13) overlapping via Promise.all
          await Promise.all([drainDaily(a, scA, '2026-12-13'), drainDaily(b, scB, '2026-12-13')]);
          await Promise.all([a.waitForSelector('#o-h', { timeout: 10000 }), b.waitForSelector('#o-h', { timeout: 10000 })]);

          const obsA = await a.evaluate(() => ({
            daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
            stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
            card: document.querySelector('#screens').textContent,
          }));
          const obsB = await b.evaluate(() => ({
            daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
            card: document.querySelector('#screens').textContent,
          }));
          t.log(`${label}: daily=${JSON.stringify(obsA.daily)} games=${obsA.stats.games}`);
          t.equal(obsA.daily.days['2026-12-12'], { best: 165000, plays: 2 }, `${label}: dealt day keeps higher best and 2 plays`);
          t.equal(obsA.daily.days['2026-12-13'], undefined, `${label}: tomorrow gains no play`);
          t.equal(obsA.daily.longest, 1, `${label}: repeat play on same dealt day keeps longest=1`);
          t.equal(obsA.daily.runs?.length, 2, `${label}: observing tab reads 2 distinct surviving runIds in daily`);
          t.equal(obsA.stats.runs?.length, 2, `${label}: observing tab reads 2 distinct surviving runIds in stats`);
          t.equal(obsA.daily.runs.slice().sort(), obsA.stats.runs.slice().sort(), `${label}: daily and stats receipts match`);
          t.equal(obsB.daily.runs.slice().sort(), obsA.daily.runs.slice().sort(), `${label}: second tab observes exact same surviving receipts`);
          t.equal([obsA.stats.games, obsA.stats.score], [2, 213000], `${label}: career totals count both finishes`);
          const dailyGoalCards = [obsA.card.includes('Daily Soak'), obsB.card.includes('Daily Soak')].filter(Boolean).length;
          t.equal(dailyGoalCards, 1, `${label}: Daily Soak awarded & announced on exactly one tab (got ${dailyGoalCards})`);
        }

        // Verify Records reflects dealt day (Dec 12: 2 games, best 165,000) and tomorrow (Dec 13) starts fresh
        await a.reload(); await t.waitIdle(30000);
        await a.evaluate(() => window.__game.setToday('2026-12-13'));
        await a.evaluate(() => window.__game.scene('records'));
        await a.waitForSelector('.cal-btn[data-day="2026-12-12"]');
        await a.click('.cal-btn[data-day="2026-12-12"]');
        t.equal((await a.textContent('#r-cal-detail')).trim(), 'Dec 12: 2 games · best 165,000', 'Records shows both plays and higher best on Dec 12');
        t.equal(await a.locator('.cal-btn[data-day="2026-12-13"]').count(), 0, 'Records has no play on Dec 13 yet');

        // Stale Daily Continue from Dec 12 rendered before midnight cannot resume or regain rank after midnight (CD-WF6-02)
        await a.evaluate(() => {
          localStorage.setItem('hsg-pinball:resume', JSON.stringify({
            v: 1, owner: 'stale-owner', daily: '2026-12-12', practice: false, difficulty: 'standard',
            player: { ball: 2, score: 210000, ballsPerGame: 3 }, features: {},
          }));
          window.__origDate = Date;
          window.__fakeNow = new window.__origDate(2026, 11, 12, 23, 59, 58).getTime();
          window.Date = class extends window.__origDate {
            constructor(...args) { super(...(args.length ? args : [window.__fakeNow])); }
            static now() { return window.__fakeNow; }
          };
          window.__game.setToday(null);
          window.__game.scene('title');
        });
        await a.waitForSelector('#b-continue');
        // Roll local clock past midnight while Title still displays the pre-midnight #b-continue button
        await a.evaluate(() => { window.__fakeNow = new window.__origDate(2026, 11, 13, 0, 0, 5).getTime(); });
        await a.click('#b-continue');
        await a.waitForFunction(() => window.__game.saveStatus().noticeShown || !window.__game.getState().demo);
        t.equal((await t.state()).demo, true, 'expired Daily Continue is refused after midnight');
        t.equal(await a.locator('#b-continue').count(), 0, 'stale Continue removed from Title');
        await a.evaluate(() => { window.Date = window.__origDate; delete window.__origDate; delete window.__fakeNow; window.__game.setToday('2026-12-13'); });

        // Finishing a new Daily on Dec 13 uses Dec 13 and advances streak to 2
        await startDailyAt(a, '2026-12-13');
        await drainDaily(a, 77000, '2026-12-13');
        await a.waitForSelector('#o-h', { timeout: 10000 });
        const afterNew = await readKey(a, 'daily');
        t.equal(afterNew.days['2026-12-12'], { best: 165000, plays: 2 }, 'Dec 12 untouched when Dec 13 finishes');
        t.equal(afterNew.days['2026-12-13'], { best: 77000, plays: 1 }, 'new Daily uses Dec 13');
        t.equal(afterNew.longest, 2, 'Dec 12 + Dec 13 yields longest=2');

        // Part B: Equal-score qualifying Daily finishes in two real tabs with denied Web Locks on Tab B
        // Verify BOTH distinct runIds survive in daily, stats, pending, and final High Scores rows after reload!
        await a.evaluate(() => localStorage.clear());
        await a.reload(); await t.waitIdle(30000);
        await b.reload(); await b.waitForFunction(() => window.__game?.isIdle());
        await b.evaluate(() => {
          Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => Promise.reject(new DOMException('denied', 'SecurityError')) } });
        });
        await startDailyAt(a, '2026-12-12');
        await startDailyAt(b, '2026-12-12');
        await Promise.all([drainDaily(a, 3500000, '2026-12-13'), drainDaily(b, 3500000, '2026-12-13')]);
        await Promise.all([a.waitForSelector('#b-ok', { timeout: 10000 }), b.waitForSelector('#b-ok', { timeout: 10000 })]);

        const eqDaily = await readKey(a, 'daily');
        const eqStats = await readKey(a, 'stats');
        const eqPend = await readKey(a, 'pending');
        t.equal(eqDaily.days['2026-12-12'], { best: 3500000, plays: 2 }, 'equal-score qualifying Daily finishes both count once on Dec 12');
        t.expect(eqPend && eqPend.more?.length === 1 && eqPend.runId !== eqPend.more[0].runId, 'both equal qualifying finishes hold distinct pending offers');
        const pendIds = [eqPend.runId, eqPend.more[0].runId].sort();
        t.equal(eqDaily.runs.slice().sort(), pendIds, 'daily receipts match exact pending finish runIds');
        t.equal(eqStats.runs.slice().sort(), pendIds, 'stats receipts match exact pending finish runIds');

        // Confirm both initials -> verify both final high-score rows carry those exact receipts and survive reload
        await b.click('[data-up="0"]');
        await a.click('#b-ok'); await a.waitForSelector('#hs-h', { timeout: 10000 });
        await b.click('#b-ok'); await b.waitForSelector('#hs-h', { timeout: 10000 });
        await a.reload(); await t.waitIdle(30000);
        const rows = (await readKey(a, 'scores')).table.filter((r) => r.score === 3500000);
        t.equal(rows.length, 2, 'two final high-score rows survive reload');
        t.equal(rows.map((r) => r.runId).sort(), pendIds, 'final rows preserve exact finish runId receipts');
        t.equal((await readKey(a, 'daily')).days['2026-12-12'], { best: 3500000, plays: 2 }, 'confirming initials does not double-count Daily plays');
      } finally {
        if (!b.isClosed()) await b.close();
      }

      // Part C: Forced synchronous reentrant interleaving inside Storage.prototype.setItem
      // with BOTH navigator.locks AND indexedDB unavailable/denied across window + same-origin iframe!
      if (t.viewport === 'desktop') {
        await a.evaluate(() => localStorage.clear());
        await a.reload(); await t.waitIdle(30000);
        await a.evaluate(async () => {
          const f = document.createElement('iframe');
          f.src = location.href;
          document.body.appendChild(f);
          await new Promise((ok) => { f.onload = ok; });
        });
        await a.waitForFunction(() => frames[0].__game?.isIdle());
        await a.evaluate(() => {
          // Tab 1 (window): navigator.locks undefined + indexedDB throws SecurityError
          // Tab 2 (iframe): navigator.locks throws SecurityError + indexedDB throws SecurityError
          Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
          Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
          Object.defineProperty(frames[0].navigator, 'locks', { configurable: true, value: { request() { throw new DOMException('denied', 'SecurityError'); } } });
          Object.defineProperty(frames[0], 'indexedDB', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });

          const setup = (w) => {
            const g = w.__game;
            g.applySettings({ tier: '2d', tipsSeen: true, sound: false });
            g.setToday('2026-12-12'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
          };
          setup(window);
          setup(frames[0]);

          const finish = (w, score) => {
            const g = w.__game;
            g.setToday('2026-12-13');
            g.setState({ player: { ball: 3, score }, ball: { saveUntil: 0 } });
            g.act('placeBall', 242, 60, 0, -1500);
            g.step(400);
          };

          // Force synchronous reentrant overlap inside window's setItem('hsg-pinball:daily')!
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function (k, v) {
            if (k === 'hsg-pinball:daily') {
              Storage.prototype.setItem = write;
              window.forcedOverlap = true;
              finish(frames[0], 38000);
            }
            return write.call(this, k, v);
          };
          finish(window, 192000);
        });
        await a.waitForFunction(() => window.forcedOverlap && document.querySelector('#o-h') && frames[0].document.querySelector('#o-h'), null, { timeout: 10000 });
        await a.waitForFunction(() => Object.keys(localStorage).every((k) => !k.startsWith('hsg-pinball:fin:')), null, { timeout: 5000 });

        const lockless = await a.evaluate(() => ({
          daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
          stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
          cardA: document.querySelector('#screens').textContent,
          cardB: frames[0].document.querySelector('#screens').textContent,
        }));
        t.log('lockless-interleaved: ' + JSON.stringify({ daily: lockless.daily, games: lockless.stats.games }));
        t.equal(lockless.daily.days['2026-12-12'], { best: 192000, plays: 2 }, 'lockless forced interleaving preserves higher best and 2 plays');
        t.equal(lockless.daily.days['2026-12-13'], undefined, 'lockless forced interleaving invents no finish-date day');
        t.equal([lockless.stats.games, lockless.stats.score], [2, 230000], 'lockless forced interleaving preserves both career tallies');
        t.equal(lockless.daily.runs.length, 2, 'lockless forced interleaving records both distinct runIds');
        const awardCount = [lockless.cardA.includes('Daily Soak'), lockless.cardB.includes('Daily Soak')].filter(Boolean).length;
        t.equal(awardCount, 1, 'lockless forced interleaving announces Daily Soak on strictly one tab');
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- 3. Late bridge + legacy history + hosted share retry + newer save
  {
    name: 'W1-S3-14 two-tab late bridge preserves legacy history, connected streak3 once in either order, hosted Share Score retry leaves local totals intact, and v>1 save stays untouched',
    url: 'index.html?tier=2d',
    viewports: ['desktop'],
    async run(t) {
      const a = t.page;
      await t.waitIdle(30000);
      const b = await a.context().newPage();
      try {
        await b.goto(a.url());
        await b.waitForFunction(() => window.__game?.isIdle());

        // Seed legacy v1 daily (Dec 8 & Dec 10, no runs) + legacy v1 scores (no difficulty field)
        await a.evaluate(() => {
          localStorage.clear();
          localStorage.setItem('hsg-pinball:daily', JSON.stringify({
            v: 1, longest: 1,
            days: { '2026-12-08': { best: 31000, plays: 1 }, '2026-12-10': { best: 52000, plays: 1 } },
          }));
          localStorage.setItem('hsg-pinball:scores', JSON.stringify({
            v: 1, table: [{ initials: 'LEG', score: 420000, date: '2026-10-15' }],
          }));
        });
        await a.reload(); await t.waitIdle(30000);
        await b.reload(); await b.waitForFunction(() => window.__game?.isIdle());

        await startDailyAt(a, '2026-12-09');
        await startDailyAt(b, '2026-12-09');
        // Finish low first in Tab B and high in Tab A, simultaneously across midnight (Dec 12)
        await Promise.all([drainDaily(b, 41000, '2026-12-12'), drainDaily(a, 172000, '2026-12-12')]);
        await Promise.all([a.waitForSelector('#o-h, #b-ok', { timeout: 10000 }), b.waitForSelector('#o-h, #b-ok', { timeout: 10000 })]);

        const bridge = await a.evaluate(() => ({
          daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
          stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
          scores: JSON.parse(localStorage.getItem('hsg-pinball:scores')),
          cardA: document.querySelector('#screens').textContent,
        }));
        const cardB = await b.evaluate(() => document.querySelector('#screens').textContent);
        t.equal(bridge.daily.days['2026-12-09'], { best: 172000, plays: 2 }, 'late bridge Dec 9 keeps best 172,000 and 2 plays');
        t.equal(bridge.daily.days['2026-12-12'], undefined, 'no Dec 12 entry invented');
        t.equal(bridge.daily.longest, 3, 'connected streak reaches 3 across Dec 8-9-10');
        t.expect(!!bridge.stats.earned.streak3, 'Three Days Running stored once');
        const streakCards = [bridge.cardA.includes('Three Days Running'), cardB.includes('Three Days Running')].filter(Boolean).length;
        t.equal(streakCards, 1, 'Three Days Running shown on strictly one tab');
        t.equal(bridge.scores.table[0], { initials: 'LEG', score: 420000, date: '2026-10-15' }, 'legacy v1 high-score row preserved');

        // Hosted Share Score retry leaves local Daily & career tallies completely untouched and reuses exact runId
        if (!a.url().startsWith('file:')) {
          await a.evaluate(() => {
            localStorage.removeItem('hsg-pinball:pending');
            window.shareLog = [];
            const f = document.createElement('iframe');
            f.style.cssText = 'position:fixed;inset:0;border:0;width:100%;height:100%;z-index:9999';
            window.addEventListener('message', (e) => {
              if (e.source === f.contentWindow && e.origin === location.origin) window.shareLog.push(e.data);
            });
            f.src = location.href;
            document.body.appendChild(f);
          });
          const frame = await (await a.waitForSelector('iframe')).contentFrame();
          await frame.waitForFunction(() => window.__game?.isIdle());
          await a.evaluate(() => frames[0].postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type: 'ready' }, location.origin));
          await startDailyAt(frame, '2026-12-12');
          await drainDaily(frame, 88000, '2026-12-13');
          await frame.waitForSelector('#b-share-score', { timeout: 10000 });
          const beforeShare = await readKey(a, 'daily');
          const beforeStats = await readKey(a, 'stats');
          for (let n = 1; n <= 2; n++) {
            await frame.click('#b-share-score');
            await a.waitForFunction((k) => window.shareLog.filter((m) => m.type === 'share').length === k, n);
            await a.evaluate(() => frames[0].postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type: 'closed' }, location.origin));
            await frame.waitForFunction(() => document.activeElement?.id === 'b-share-score');
          }
          const shares = await a.evaluate(() => window.shareLog.filter((m) => m.type === 'share'));
          t.equal(shares.length, 2, 'retried Share Score emitted twice');
          t.equal(shares[0], shares[1], 'retried Share Score reuses exact runId and dealt date');
          t.equal(shares[0].dimensions, { date: '2026-12-12' }, 'Share Score sends dealt date');
          t.expect(beforeShare.runs.includes(shares[0].runId), 'Share Score runId matches persisted daily receipt');
          t.equal(await readKey(a, 'daily'), beforeShare, 'sharing and retrying leave local daily totals intact');
          t.equal(await readKey(a, 'stats'), beforeStats, 'sharing and retrying leave local stats totals intact');
        }

        // Newer-version save (v: 2) stays untouched byte-for-byte after a completed Daily
        await a.reload(); await t.waitIdle(30000);
        const v2 = await a.evaluate(() => {
          localStorage.clear();
          const d = JSON.stringify({ v: 2, days: { '2026-12-12': { best: 999, plays: 4 } }, longest: 4 });
          const s = JSON.stringify({ v: 2, games: 55, future: true });
          localStorage.setItem('hsg-pinball:daily', d);
          localStorage.setItem('hsg-pinball:stats', s);
          return { d, s };
        });
        await a.reload(); await t.waitIdle(30000);
        await startDailyAt(a, '2026-12-12');
        await drainDaily(a, 65000, '2026-12-12');
        await a.waitForSelector('#o-h', { timeout: 10000 });
        const afterV2 = await a.evaluate(() => ({
          d: localStorage.getItem('hsg-pinball:daily'),
          s: localStorage.getItem('hsg-pinball:stats'),
          fin: Object.keys(localStorage).filter((k) => k.startsWith('hsg-pinball:fin:')),
        }));
        t.equal([afterV2.d, afterV2.s, afterV2.fin], [v2.d, v2.s, []], 'CD-WF0-01: newer save untouched after Daily finish');
      } finally {
        if (!b.isClosed()) await b.close();
      }
    },
  },

  // ---------------------------------------------------------------------------------------------- 4. Partial storage failure, retry, and blocked storage usability
  {
    name: 'W1-S3-14 partial storage failure at finish boundary suppresses false award/success, retries cleanly with same runId without double-count, and keeps local play usable under blocked storage',
    url: 'index.html?tier=2d',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      await p.evaluate(() => localStorage.clear());
      await p.reload(); await t.waitIdle(30000);

      // Part A: Inject QuotaExceededError on hsg-pinball:stats ONLY (partial finish: daily succeeds, stats fails)
      await startDailyAt(p, '2026-12-12');
      await p.evaluate(() => {
        window.failStats = true;
        window.origSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (window.failStats && k === 'hsg-pinball:stats') throw new DOMException('full', 'QuotaExceededError');
          return window.origSetItem.call(this, k, v);
        };
      });
      await drainDaily(p, 140000, '2026-12-12');
      await p.waitForSelector('#o-h', { timeout: 10000 });

      const partial = await p.evaluate(() => ({
        daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
        stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
        card: document.querySelector('#screens').textContent,
        warn: document.querySelector('#o-save-warn')?.textContent || '',
        retryBtn: !!document.querySelector('#b-retry-save'),
        saveStatus: window.__game.saveStatus(),
      }));
      t.equal(partial.daily.days['2026-12-12'], { best: 140000, plays: 1 }, 'daily wrote once with receipt before stats failed');
      t.equal(partial.daily.runs?.length, 1, 'daily holds the exact finish runId');
      t.equal(partial.stats, null, 'stats remained uncommitted');
      t.expect(!partial.card.includes('Goal reached'), 'no false Goal reached indicator on uncommitted write: ' + partial.card);
      t.expect(!partial.card.includes('Daily table: best'), 'no false committed Daily success line on uncommitted write');
      t.expect(partial.warn.length > 0 && partial.retryBtn, 'accessible save warning and Try saving again button shown');
      t.equal(partial.saveStatus.noticeShown, true, 'non-blocking save notice shown');

      // Clear quota fault and retry saving via real button activation -> stats commits once, daily plays stays 1!
      await p.evaluate(() => { window.failStats = false; });
      await p.click('#b-retry-save');
      await p.waitForFunction(() => !document.querySelector('#b-retry-save') && document.querySelector('#screens').textContent.includes('Daily Soak'), null, { timeout: 8000 });

      const recovered = await p.evaluate(() => ({
        daily: JSON.parse(localStorage.getItem('hsg-pinball:daily')),
        stats: JSON.parse(localStorage.getItem('hsg-pinball:stats')),
        card: document.querySelector('#screens').textContent,
        saveStatus: window.__game.saveStatus(),
      }));
      t.equal(recovered.daily.days['2026-12-12'], { best: 140000, plays: 1 }, 'retry did NOT double-count daily plays');
      t.equal([recovered.stats.games, recovered.stats.score], [1, 140000], 'retry committed stats once');
      t.equal(recovered.stats.runs, recovered.daily.runs, 'stats receipt matches exact daily runId');
      t.expect(!!recovered.stats.earned.daily && !!recovered.stats.earned.checkin, 'goals earned once on confirmed commit');
      t.expect(recovered.card.includes('Daily Soak') && recovered.card.includes('Daily table: best 140,000'), 'card updates with committed Daily and goal summary');
      t.equal(recovered.saveStatus.storageFailed, false, 'storageFailed cleared after recovery');

      // Reload confirms persisted single play and single goal
      await p.reload(); await t.waitIdle(30000);
      const persisted = await readKey(p, 'daily');
      t.equal(persisted.days['2026-12-12'], { best: 140000, plays: 1 }, 'persisted daily play count stays 1 after reload');

      // Part B: Persistent blocked storage — finish fails cleanly with accessible notice, and Play again stays usable
      await startDailyAt(p, '2026-12-13');
      await p.evaluate(() => {
        window.origSetItem2 = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith('hsg-pinball:')) throw new DOMException('blocked', 'QuotaExceededError');
          return window.origSetItem2.call(this, k, v);
        };
      });
      await drainDaily(p, 55000, '2026-12-13');
      await p.waitForSelector('#o-h', { timeout: 10000 });
      t.expect(await p.locator('#o-save-warn').isVisible(), 'blocked storage shows accessible #o-save-warn');
      t.expect(!(await p.locator('#screens').textContent()).includes('Goal reached'), 'blocked storage suppresses false Goal reached');
      await p.click('#b-again');
      await p.waitForFunction(() => !window.__game.getState().demo && window.__game.getState().scene === 'game', null, { timeout: 8000 });
      t.equal((await t.state()).scene, 'game', 'local play remains usable with blocked storage');
    },
  },
];
