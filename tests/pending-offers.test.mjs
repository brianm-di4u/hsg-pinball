// W1-S2-02. Finishes are seeded and drained through the simulation. Entry
// and dismissal go through actual button, keyboard and touch handlers.
export const tests = [
  {
    name: 'W1-S2-02 a delayed initial write settles before the entry opens or warns',
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      await p.evaluate(() => {
        const g = window.__game;
        g.applySettings({ tipsSeen: true, sound: false });
        g.pause();
        void navigator.locks.request('hsg-pinball:pending', () => new Promise(resolve => { window.letPost = resolve; }));
      });
      await p.waitForFunction(() => !!window.letPost);
      const finish = () => p.evaluate(() => {
        const g = window.__game;
        g.newGame({ balls: 5, difficulty: 'expert', seed: 1 }); g.pause(); g.step(20);
        g.overDelay = 0;
        g.setState({ player: { ball: 5, score: 3500000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      });
      try {
        await finish();
        await p.waitForFunction(async () => (await navigator.locks.query()).pending.some(q => q.name === 'hsg-pinball:pending'));
        await p.keyboard.press('z');
        t.equal(await p.locator('#b-ok').count(), 0, 'the game is still securing the offer');
      } finally { await p.evaluate(() => window.letPost()); }
      await p.waitForSelector('#b-ok');
      const pending = () => p.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:pending')));
      const first = await pending();
      t.expect(first?.runId && first.score === 3500000, 'entry now owns a recoverable offer');
      await p.reload();
      await p.waitForSelector('#b-ok');
      t.equal(await pending(), first, 'same result at reload');
      await p.locator('#b-skip-entry').click();
      await p.waitForSelector('#hs-h');
      await p.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === 'hsg-pinball:pending') throw new DOMException('full', 'QuotaExceededError');
          return write.call(this, k, v);
        };
      });
      await finish();
      await p.waitForSelector('#b-ok');
      t.expect(await p.locator('#e-retry').isVisible(), 'warning on unpersisted offer');
      t.equal(await pending(), null, 'no fabricated persisted offer');
      await p.locator('#b-ok').click();
      await p.waitForSelector('.scores tr.hl');
      const rows = await p.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:scores5')).table);
      t.equal(rows.filter(r => r.score === 3500000 && r.difficulty === 'expert').length, 1, 'unsaved offer still has an exit and one local row');
    },
  },
  {
    name: 'W1-S2-02 equal local scores in two tabs have distinct owners across reload, save, dismissal and stale confirmation',
    async run(t) {
      const a = t.page, b = await a.context().newPage();
      const read = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem('hsg-pinball:' + k)), k);
      const activate = (p, id) => t.viewport === 'mobile' ? p.tap(id) : p.focus(id).then(() => p.keyboard.press('Enter'));
      const entry = p => p.waitForSelector('#b-ok');
      const finish = (p, balls) => p.evaluate(balls => {
        const g = window.__game;
        g.newGame({ balls, difficulty: 'expert', seed: 1 }); g.pause(); g.step(20);
        g.setState({ player: { ball: balls, score: 3500000 }, ball: { saveUntil: 0 } });
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
      }, balls);
      try {
        await t.waitIdle(30000);
        await b.goto(a.url());
        await b.waitForFunction(() => window.__game && document.querySelector('#boot').hidden);
        await Promise.all([finish(a, 5), finish(b, 5)]);
        await Promise.all([entry(a), entry(b)]);
        const p = await read(a, 'pending');
        t.expect(p?.runId && p?.more?.length === 1 && p.runId !== p.more[0].runId, 'two distinct offers');
        t.log(JSON.stringify(p));
        await a.reload(); await entry(a);
        await b.reload(); await entry(b);
        await activate(b, '[data-up="0"]'); await activate(b, '#b-ok');
        await b.waitForSelector('.scores tr.hl');
        const other = await read(a, 'pending');
        t.expect(other && !other.more, 'the other offer remains');
        await a.reload(); await entry(a);
        await b.reload(); await entry(b);   // B can see A’s offer after finishing its own
        await activate(a, '#b-ok'); await a.waitForSelector('.scores tr.hl');
        await activate(b, '#b-ok'); await b.waitForSelector('#hs-h');
        const rows = (await read(a, 'scores5')).table.filter(r => r.score === 3500000);
        t.equal(rows.map(r => r.initials).sort(), ['AAA', 'BAA'], 'both confirmed once');
        t.equal(rows.map(r => r.runId).sort(), [p.runId, p.more[0].runId].sort(), 'exact identities');
        t.equal(await read(a, 'pending'), null, 'both done');
        await finish(a, 5); await entry(a);
        const keep = (await read(a, 'pending')).runId;
        await finish(b, 3); await entry(b);
        await activate(b, '#b-skip-entry'); await b.waitForSelector('#hs-h');
        t.equal((await read(a, 'pending')).runId, keep, 'dismiss the right division only');
        await a.reload(); await entry(a);
        await t.shot('retained', { wait: false });
        await activate(a, '#b-ok'); await a.waitForSelector('.scores tr.hl');
        t.equal((await read(a, 'scores5')).table.filter(r => r.runId === keep).length, 1, 'kept finish');
        t.equal(await read(a, 'scores'), null, 'skipped finish was not recorded');
      } finally { await b.close(); }
    },
  },
];
