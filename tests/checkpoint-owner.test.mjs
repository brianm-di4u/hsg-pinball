// W1-P-N02. Drive the real title and inject only the boundary and store fault.
const key = 'hsg-pinball:resume';
const take = p => p.evaluate(k => localStorage.getItem(k), key);
export const tests = [
  {
    name: 'W1-P-N02 one ranked continuation under mixed or unavailable locks and a reentrant claim',
    url: 'index.html?tier=2d', viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      const item = { v: 1, daily: '2026-12-12', player: { ball: 2, score: 250000, ballsPerGame: 3 }, features: {}, skillLane: 2, rng: 124 };
      await p.evaluate(async () => {
        const f = document.createElement('iframe');
        f.src = location.href; document.body.appendChild(f);
        await new Promise(ok => { f.onload = ok; });
      });
      await p.waitForFunction(() => frames[0].__game?.isIdle());
      await p.evaluate(([key, item]) => {
        localStorage.setItem(key, JSON.stringify(item));
        for (const w of [window, frames[0]]) { w.__game.pause(); w.__game.setToday(item.daily); }
        Object.defineProperty(frames[0].navigator, 'locks', { value: undefined });
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === key) {
            Storage.prototype.setItem = write;
            frames[0].document.querySelector('#b-continue').click();
            window.contested = true;
          }
          return write.call(this, k, v);
        };
        document.querySelector('#b-continue').click();
      }, [key, item]);
      await p.waitForFunction(() => window.contested && (!frames[0].__game.getState().demo || frames[0].__game.saveStatus().noticeShown));
      const states = await p.evaluate(() => [window, frames[0]].map(w => {
        const s = w.__game.getState();
        return [s.demo, s.player.ball, s.player.score, s.ball.skillLane, w.__game.saveStatus().noticeText];
      }));
      t.log(JSON.stringify(states));
      t.equal(states[0].slice(0, 4), [false, 2, 250000, 2], 'first claimant resumes once');
      t.expect(states[1][0] && /changed/.test(states[1][4]), 'nested claimant sees consumption');
      t.equal(await take(p), 'null', 'one consume');
    },
  },
  {
    name: 'W1-P-N02 denied common transaction leaves a legacy save intact and permits retry',
    url: 'index.html?tier=2d', viewports: ['desktop'],
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      const item = { v: 1, player: { ball: 2, score: 250000, ballsPerGame: 3 }, features: {} };
      await p.evaluate(([key, item]) => {
        localStorage.setItem(key, JSON.stringify(item));
        __game.setToday('2026-12-12');
        Object.defineProperty(navigator, 'locks', { value: { request: () => Promise.reject(new DOMException('locked', 'SecurityError')) } });
        window.savedIDB = window.indexedDB;
        Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new DOMException('locked', 'SecurityError'); } });
        document.querySelector('#b-continue').click();
      }, [key, item]);
      await p.waitForFunction(() => __game.saveStatus().noticeShown || !__game.getState().demo);
      t.expect((await t.state()).demo && /Continue/.test((await t.game('saveStatus')).noticeText), 'retry guidance');
      t.equal(await take(p), JSON.stringify(item), 'no unlocked consume');
      if (await take(p) !== JSON.stringify(item)) return;
      await p.evaluate(() => {
        Object.defineProperty(window, 'indexedDB', { configurable: true, value: window.savedIDB });
        document.querySelector('#b-continue').click();
      });
      await p.waitForFunction(() => !__game.getState().demo);
      t.equal([(await t.state()).player.score, await take(p)], [250000, 'null'], 'recovered once');
    },
  },
  {
    name: 'W1-P-N02 a locked serve settles the awaited step and updates a title opened during the write',
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      await t.game('newGame', { seed: 1 }); await t.game('pause');
      const tick = await p.evaluate(() => {
        const g = window.__game;
        const value = g.step(20);
        g.setState({ player: { score: 250000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500);
        void navigator.locks.request('hsg-pinball:resume', () => new Promise(resolve => { window.letWrite = resolve; }));
        return [typeof value, value];
      });
      t.equal(tick[0], 'number', 'synchronous tick');
      await p.waitForFunction(() => !!window.letWrite);
      let captured;
      const stepped = t.game('step', 400);
      try {
        await p.waitForFunction(async () => (await navigator.locks.query()).pending.some(q => q.name === 'hsg-pinball:resume'));
        t.expect(await p.evaluate(() => !!window.__game.boundaryPending), 'uncommitted save remains observable');
        t.equal(JSON.parse(await take(p)), null, 'queued write did not bypass another tab');
        captured = await p.evaluate(() => window.__game.step(0));
        t.expect(Number.isInteger(captured), 'raw step stays synchronous during the lock');
        await t.game('scene', 'title');
        t.equal(await p.locator('#b-continue').count(), 0, 'no false promise before saving');
      } finally { await p.evaluate(() => window.letWrite()); }
      t.equal(await stepped, captured, 'exact original tick after save');
      t.equal(JSON.parse(await take(p))?.player.score, 250000, 'the serve was saved before returning');
      t.expect(await p.locator('#b-continue').isVisible(), 'the title picked up the saved game');
    },
  },
  {
    name: 'W1-P-N02 a rejected consume leaves Continue retryable, and a stale title cannot claim replacement data',
    async run(t) {
      const p = t.page, mobile = t.viewport === 'mobile';
      const item = { v: 1, daily: '2026-12-12', player: { ball: 2, score: 250000, ballsPerGame: 3 }, features: {} };
      await t.waitIdle(30000);
      await p.evaluate(([key, item]) => {
        const g = window.__game; g.applySettings({ tipsSeen: true }); g.pause();
        localStorage.setItem(key, JSON.stringify(item)); g.setToday(item.daily);
        window.rejectClaim = true;
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (window.rejectClaim && k === key && v === 'null') throw new DOMException('quota', 'QuotaExceededError');
          return write.call(this, k, v);
        };
      }, [key, item]);
      const activate = async () => {
        if (mobile) await p.tap('#b-continue');
        else { await p.focus('#b-continue'); await p.keyboard.press('Enter'); }
      };
      await activate();
      await p.waitForFunction(() => window.__game.saveStatus().noticeShown || !window.__game.getState().demo);
      t.expect((await t.state()).demo, 'no ranked start if the claim write fails');
      t.equal(await take(p), JSON.stringify(item), 'still recoverable');
      t.expect(/Continue/.test((await t.game('saveStatus')).noticeText), 'how to recover');
      await t.shot('denied', { wait: false });
      await p.evaluate(() => { window.rejectClaim = false; });
      await activate();
      await p.waitForFunction(() => !window.__game.getState().demo);
      await t.game('step', 2);
      const s = await t.state();
      t.equal([s.player.ball, s.player.score, await take(p)], [2, 250000, 'null'], 'one claim without serve rewrite');
      await t.shot('consumed', { wait: false });
      await t.reload(); await t.waitIdle(30000);
      t.equal(await p.locator('#b-continue').count(), 0, 'no duplicate');
      await p.evaluate(([k, v]) => {
        localStorage.setItem(k, JSON.stringify(v)); window.__game.setToday(v.daily);
        localStorage.setItem(k, JSON.stringify({ ...v, player: { ...v.player, score: 333000 } }));
      }, [key, item]);
      await activate();
      await p.waitForFunction(() => window.__game.saveStatus().noticeShown || !window.__game.getState().demo);
      t.expect((await t.state()).demo && JSON.parse(await take(p)).player.score === 333000, 'old title does not claim a newer boundary');
    },
  },
  {
    name: 'W1-P-N02 another game ending does not discard a valid Daily boundary',
    async run(t) {
      const a = t.page, b = await a.context().newPage();
      try {
        await t.waitIdle(30000);
        await t.game('setToday', '2026-12-12');
        await t.game('newGame', { seed: 1, practice: true }); await t.game('pause'); await t.game('step', 20);
        await b.goto(a.url());
        await b.waitForFunction(() => window.__game && document.querySelector('#boot').hidden);
        await b.evaluate(() => {
          const g = window.__game; g.setToday('2026-12-12'); g.startDaily(); g.pause(); g.step(20);
          g.setState({ player: { score: 250000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
          return g.boundaryPending;
        });
        const before = await take(b), r = JSON.parse(before);
        t.equal([r.daily, r.player.score, r.player.ball], ['2026-12-12', 250000, 2], 'Daily served');
        await b.close();
        await t.game('setState', { player: { ball: 3, tilted: true }, ball: { saveUntil: 0 } });
        await t.game('act', 'placeBall', 242, 60, 0, -1500);
        await t.game('step', 400);
        t.equal((await t.state()).scene, 'over', 'the practice game ended');
        t.equal(await take(a), before, 'the other tab keeps its full snapshot');
      } finally { if (!b.isClosed()) await b.close(); }
    },
  },
];
