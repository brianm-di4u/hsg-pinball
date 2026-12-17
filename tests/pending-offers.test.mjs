// W1-S2-02. Finishes are seeded and drained through the simulation. Entry
// and dismissal go through actual button, keyboard and touch handlers.
export const tests = [
  {
    name: 'W1-S2-02 a recovered finish asks the local player with the same ID after failed writes',
    url: 'index.html?tier=2d',
    async run(t) {
      const p = t.page;
      await t.waitIdle(30000);
      const original = await p.evaluate(() => {
        const g = __game;
        g.setToday('2026-12-12'); g.startDaily(); g.pause(); g.step(20); g.overDelay = 0;
        g.setState({ player: { ball: 3, score: 3500000 }, ball: { saveUntil: 0 } });
        g.setToday('2026-12-13');
        g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        return location.href;
      });
      await p.waitForSelector('#b-ok');
      const item = await p.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:pending')));
      t.equal(item.daily, '2026-12-12', 'original dealt day');
      t.equal(await p.locator('#b-share-score').count(), 0, 'standalone stays local');
      if (original.startsWith('file:')) return;
      await p.evaluate(() => {
        window.log = [];
        document.querySelector('#screens').inert = true;
        const frame = document.createElement('iframe');
        frame.style.cssText = 'position:fixed;inset:0;border:0;width:100%;height:100%;z-index:9999';
        addEventListener('message', e => {
          if (e.source === frame.contentWindow && e.origin === location.origin) log.push(e.data);
        });
        frame.src = location.href;
        document.body.appendChild(frame);
      });
      const frame = await (await p.waitForSelector('iframe')).contentFrame();
      await frame.waitForSelector('#b-ok');
      const reply = type => p.evaluate(type => frames[0].postMessage({ channel: 'hsg-scores-v1', game: 'pinball', type }, location.origin), type);
      await frame.evaluate(() => {
        addEventListener('message', e => { if (e.data?.type === 'ready') window.playerReady = true; });
      });
      await reply('ready');
      await frame.waitForFunction(() => window.playerReady);
      const available = await frame.locator('#b-share-score').count();
      t.expect(available, 'explicit Share Score on the recovered card');
      if (!available) return;
      const share = async n => {
        await frame.locator('#b-share-score').click();
        await p.waitForFunction(n => log.filter(m => m.type === 'share').length === n, n);
        const messages = await p.evaluate(() => log.filter(m => m.type === 'share'));
        t.log(JSON.stringify(messages.at(-1)));
        t.equal(messages.at(-1), { channel: 'hsg-scores-v1', game: 'pinball', type: 'share', board: 'daily', dimensions: { date: item.daily }, value: item.score, runId: item.runId }, 'one exact consent request');
        await reply('closed');
        await frame.waitForFunction(() => document.activeElement?.id === 'b-share-score');
      };
      t.equal(await p.evaluate(() => log.filter(m => m.type === 'share').length), 0, 'no implicit sharing');
      await share(1);
      await frame.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === 'hsg-pinball:scores') { Storage.prototype.setItem = write; throw new DOMException('full', 'QuotaExceededError'); }
          return write.call(this, k, v);
        };
      });
      await frame.click('#b-ok');
      await frame.waitForFunction(() => document.querySelector('#b-ok')?.textContent === 'Try again');
      await t.shot('recovered-retry', { wait: false });
      await share(2);
      await frame.click('#b-ok'); await frame.waitForSelector('#hs-h');
      await frame.click('[data-balls="5"]');
      await share(3);
      t.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:scores')).table[0].runId), item.runId, 'the local receipt matches');
    },
  },
  {
    name: 'W1-S2-02 unavailable locks preserve nested finishes and simultaneous rows',
    url: 'index.html?tier=2d', viewports: ['desktop'],
    async run(t) {
      const a = t.page;
      await t.waitIdle(30000);
      await a.evaluate(async () => {
        const f = document.createElement('iframe');
        f.src = location.href; document.body.appendChild(f);
        await new Promise(ok => { f.onload = ok; });
      });
      await a.waitForFunction(() => frames[0].__game?.isIdle());
      await a.evaluate(() => {
        const finish = w => {
          const g = w.__game;
          g.newGame({ balls: 5, difficulty: 'expert', seed: 1 }); g.pause(); g.step(20);
          g.overDelay = 0;
          g.setState({ player: { ball: 5, score: 3500000 }, ball: { saveUntil: 0 } });
          g.act('placeBall', 242, 60, 0, -1500); g.step(400);
        };
        Object.defineProperty(navigator, 'locks', { value: undefined });
        Object.defineProperty(frames[0].navigator, 'locks', { value: { request() { throw new DOMException('denied', 'SecurityError'); } } });
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, v) {
          if (k === 'hsg-pinball:pending') {
            Storage.prototype.setItem = write;
            finish(frames[0]);
          }
          return write.call(this, k, v);
        };
        finish(window);
      });
      await a.waitForFunction(() => [window, frames[0]].every(w => w.document.querySelector('#b-ok')));
      const pair = await a.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:pending')));
      t.log(JSON.stringify(pair));
      t.expect(pair?.more?.length === 1 && pair.runId !== pair.more[0].runId, 'both nested offers');
      await a.evaluate(() => [window, frames[0]].forEach(w => w.document.querySelector('#b-ok').click()));
      await a.waitForFunction(() => [window, frames[0]].every(w => w.document.querySelector('#hs-h')));
      const rows = await a.evaluate(() => JSON.parse(localStorage.getItem('hsg-pinball:scores5')).table.filter(r => r.score === 3500000));
      t.log(JSON.stringify(rows));
      t.equal(rows.length, 2, 'two rows');
      t.equal(rows.map(r => r.runId).sort(), [pair.runId, pair.more?.[0].runId].sort(), 'same pair of IDs');
      t.equal(await a.evaluate(() => localStorage.getItem('hsg-pinball:pending')), 'null', 'both done');
    },
  },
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
        const id = p => p.evaluate(() => sessionStorage.getItem('hsg-pinball:entry'));
        const [mine, theirs] = await Promise.all([id(a), id(b)]);
        await a.waitForFunction(() => JSON.parse(localStorage.getItem('hsg-pinball:pending'))?.more?.length === 1);
        const p = await read(a, 'pending');
        t.equal([p.runId, p.more[0].runId].sort(), [mine, theirs].sort(), 'both observed owner IDs');
        t.expect(p?.runId && p?.more?.length === 1 && p.runId !== p.more[0].runId, 'two distinct offers');
        t.log(JSON.stringify(p));
        await a.reload(); await entry(a);
        await b.reload(); await entry(b);
        await activate(b, '[data-up="0"]'); await activate(b, '#b-ok');
        await b.waitForSelector('.scores tr.hl');
        // B's UI can settle before this tab receives the storage update.
        await a.waitForFunction(mine => {
          const left = JSON.parse(localStorage.getItem('hsg-pinball:pending'));
          return left?.runId === mine && !left.more;
        }, mine);
        const other = await read(a, 'pending');
        t.log(JSON.stringify({ mine, theirs, other }));
        t.expect(other && !other.more, 'the other offer remains');
        t.equal(other.runId, mine, 'exact remaining ID');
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
