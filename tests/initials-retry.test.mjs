// W1-P-N01. Key-specific failures keep unrelated smaller writes working.
const key = 'hsg-pinball:';
export const tests = [
  {
    name: 'W1-P-N01 an unavailable lock falls back once and a failing action is never repeated',
    node: true,
    async run(t) {
      const { saveLock } = await import('../src/js/save.js');
      const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
      const denied = () => { throw new DOMException('not allowed', 'SecurityError'); };
      for (const request of [denied, async () => denied(), async (key, fn) => fn()]) {
        let writes = 0, error;
        try {
          Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request } } });
          await saveLock('pending', () => { writes++; denied(); });
        } catch (e) { error = e.name; }
        finally { if (old) Object.defineProperty(globalThis, 'navigator', old); else delete globalThis.navigator; }
        t.equal([writes, error], [1, 'SecurityError'], 'one attempt, then propagate the error');
      }
    },
  },
  {
    name: 'W1-P-N01 denied score writes are failures, and retry after cleanup failure uses the same receipt',
    node: true,
    async run(t) {
      const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), values = new Map();
      let reject;
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: k => values.get(k) ?? null,
        setItem(k, v) { if (k === reject) throw new Error('quota'); values.set(k, v); },
      } });
      const s = await import('../src/js/save.js');
      try {
        for (const balls of [3, 5]) {
          const table = balls === 3 ? 'scores' : 'scores5';
          s.savePending(3500000, 'expert', balls);
          const p = s.loadPending();
          reject = key + table;
          t.expect(s.addScore('AAA', p.score, p.difficulty, balls) < 0, 'no rank on failed write');
          t.equal(s.commitPending(p, 'AAA'), -2, 'retryable failure');
          t.equal(s.loadPending().runId, p.runId, 'offer intact');
          reject = key + 'pending';
          t.equal(s.commitPending(p, 'AAA'), 0, 'saved, cleanup rejected');
          t.equal(s.commitPending(p, 'BAD'), 0, 'same receipt');
          t.equal(s.recoverPending(), null, 'no second offer');
          t.equal(s.loadScores(balls, 'expert').filter(r => r.score === p.score).map(r => r.initials), ['AAA'], 'one row');
          reject = '';
          s.recoverPending();
          t.equal(s.loadPending(), null, 'cleanup retried');
        }
      } finally {
        s.refreshNewer();
        if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage;
      }
    },
  },
  {
    name: 'W1-P-N01 initials remain editable when storage rejects their row, including after a reload',
    async run(t) {
      const page = t.page, touch = t.viewport === 'mobile';
      const submit = () => touch ? page.tap('#b-ok') : page.keyboard.press('Enter');
      const read = k => page.evaluate(k => JSON.parse(localStorage.getItem('hsg-pinball:' + k)), k);
      await t.waitIdle(30000);
      await page.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tipsSeen: true, sound: false });
        g.newGame({ balls: 5, difficulty: 'expert' }); g.pause(); g.step(20);
        g.setState({ player: { score: 3500000, ball: 5 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      });
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.waitForSelector('#b-ok');
        const before = await read('pending');
        await page.evaluate(() => {
          window.rejectRow = true;
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function(k, v) {
            if (window.rejectRow && k === 'hsg-pinball:scores5') throw new DOMException('full', 'QuotaExceededError');
            return write.call(this, k, v);
          };
        });
        if (touch) { await page.tap('[data-up="0"]'); await page.tap('#b-ok'); }
        else { await page.keyboard.type('BEE'); await submit(); }
        await page.waitForFunction(() => !!document.querySelector('#hs-h') || document.querySelector('#b-ok')?.textContent === 'Try again');
        t.equal(await read('pending'), before, 'the only copy of the finish survives');
        t.equal(await read('scores5'), null, 'no fabricated row');
        t.equal((await t.state()).screen, 'entry', 'entry stays open');
        t.expect(await page.locator('#e-retry').isVisible(), 'inline warning');
        t.equal(await page.getByRole('button', { name: 'Try again', exact: true }).count(), 1, 'retry has the visible name');
        if (touch) t.equal(await page.locator('#e-hint').textContent(), 'Tap ▲ or ▼ to edit · tap Try again to save', 'hint names the retry button');
        t.equal(await page.evaluate(() => document.activeElement?.id), 'b-ok', 'retry has focus');
        if (!attempt) { await t.shot('retry',{wait:false}); await t.reload(); }
      }
      await page.evaluate(() => { window.rejectRow = false; });
      await submit();
      await page.waitForSelector('.scores tr.hl');
      t.equal((await read('scores5')).table.filter(r => r.score === 3500000).map(r => [r.initials, r.difficulty]), [[touch ? 'BAA' : 'BEE', 'expert']], 'one real saved row in the right division');
      t.equal(await read('pending'), null, 'committed and removed');
      await t.shot('confirmed',{wait:false});
      await t.reload(); await page.waitForSelector('#b-play');
      t.equal((await read('scores5')).table.filter(r => r.score === 3500000).length, 1, 'still one row');
    },
  },
];
