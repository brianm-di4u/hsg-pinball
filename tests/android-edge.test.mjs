// Android: a swipe in from either side edge is Back there (24 dp by default, ~32 dp at high sensitivity; a CSS px is a dp), and a press on
// Menu, the speaker or Launch that drifted inside that strip, or a flip that started there, left the game (REPORT 2026-12-10). On Android no
// button starts inside the strip, the site player's short landscape frame keeps Launch on screen on every platform, and one stray Back while
// a game is on pauses the table and says how to leave instead of leaving.
const GUARD = 32;   // CSS px each button keeps clear of both side edges on Android
const SIZES = [[412, 915], [915, 412], [863, 256]];   // a phone upright, on its side, and the site's player frame on its side

async function sizeTo(t, w, h) {
  await t.page.setViewportSize({ width: w, height: h });
  await t.waitFrames(4);
}
// every button, select and input on screen: its distance to each edge, and whether it lives in a card that scrolls (the pause card does at 256 px)
const controls = (t) => t.page.evaluate(() => [...document.querySelectorAll('button, select, input')].filter((e) => {
  if (!e.getClientRects().length || e.closest('[hidden]')) return false;
  const q = e.getBoundingClientRect(), cs = getComputedStyle(e);
  return q.width > 0 && q.height > 0 && cs.visibility !== 'hidden' && !e.closest('.sr-only');
}).map((e) => {
  const q = e.getBoundingClientRect();
  return { id: e.id || e.className || e.textContent.trim().slice(0, 16), w: q.width, l: q.left, r: innerWidth - q.right, t: q.top, b: innerHeight - q.bottom, inCard: !!e.closest('.screen') };
}));
async function checkInsets(t, tag) {
  const vw = await t.page.evaluate(() => innerWidth);
  const list = await controls(t);
  t.expect(list.length > 0, `${tag}: controls found`);
  for (const c of list) {
    const need = c.w > vw * 0.6 ? 12 : GUARD;   // a menu button across most of the screen only has to stay off the very edge
    t.expect(c.l >= need - 0.5 && c.r >= need - 0.5, `${tag}: ${c.id} (${c.w.toFixed(0)} px wide) clears both strips (left ${c.l.toFixed(0)}, right ${c.r.toFixed(0)}, need ${need})`);
    if (!c.inCard) t.expect(c.t >= -0.5 && c.b >= -0.5, `${tag}: ${c.id} inside the viewport (top ${c.t.toFixed(0)}, bottom ${c.b.toFixed(0)})`);
  }
  const m = await t.page.evaluate(() => {
    const card = document.querySelector('#screens:not([hidden]) .screen'), r = card && card.getBoundingClientRect();
    return { over: document.documentElement.scrollWidth - innerWidth, card: r ? [r.top, innerHeight - r.bottom] : null };
  });
  t.expect(m.over <= 0, `${tag}: no horizontal overflow (${m.over})`);
  if (m.card) t.expect(m.card[0] >= -0.5 && m.card[1] >= -0.5, `${tag}: the card fits the viewport (${m.card.map((v) => v.toFixed(0))})`);
}
const bg = (t, o) => t.game('backGuard', o);
const settle = (t, ms = 150) => t.page.waitForTimeout(ms);
// an Esc or a Back that is not caught must find somewhere to go: open the game from a blank first page
async function openFromBlank(t) {
  const url = t.page.url();
  await t.page.goto('about:blank');
  await t.page.goto(url, { waitUntil: 'load' });
  await t.page.waitForFunction(() => !!window.__game, null, { timeout: 10000 });
}
// the last ball drains with the sim frozen (tests' pause), as pipeline-w3-b01 does
async function drainLastBall(t) {
  await t.page.evaluate(() => { window.__game.overDelay = 600000; });
  await t.game('pause');
  await t.game('step', 20);
  await t.game('setState', { player: { ball: 3, score: 12000 }, ball: { saveUntil: 0 } });
  await t.game('act', 'placeBall', 242, 60, 0, -1500);
  await t.game('step', 400);
}
const backNote = (t) => t.page.evaluate(() => { const e = document.getElementById('p-back'); return e ? e.textContent : null; });

export const tests = [
  {
    name: 'android-01 on Android every button clears the Back-gesture strips on the title, in play, with the tips and paused',
    viewports: ['mobile'],
    async run(t) {
      await bg(t, { android: true });
      t.expect(await t.page.evaluate(() => document.documentElement.classList.contains('android')), 'html.android set');
      for (const [w, h] of SIZES) {
        const at = `${w}x${h}`;
        await sizeTo(t, w, h);
        await t.game('scene', 'title');
        await t.waitFrames(4);
        await checkInsets(t, at + ' title');
        if (w !== 915) await t.shot(`android-title-${at}`);

        await t.game('applySettings', { tipsSeen: false });
        await t.game('newGame', { balls: 3 });
        await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 5000 }).catch(() => {});
        t.expect((await t.game('coach')).shown, `${at}: the first-game tip shows`);
        await checkInsets(t, at + ' tips');
        if (w === 412) await t.shot(`android-tips-${at}`);

        await t.game('applySettings', { tipsSeen: true });
        await t.game('newGame', { balls: 3 });
        await t.waitFrames(6);
        t.expect(await t.page.evaluate(() => document.getElementById('b-launch').classList.contains('ready')), `${at}: Launch is up for the serve`);
        await checkInsets(t, at + ' play');
        const side = await t.page.evaluate(() => innerHeight - document.getElementById('side').getBoundingClientRect().bottom);
        t.expect(side >= -0.5, `${at}: the side panel ends inside the viewport (${side.toFixed(0)})`);
        await t.shot(`android-play-${at}`);

        await t.game('scene', 'pause');
        await t.waitFrames(4);
        await checkInsets(t, at + ' paused');
      }
      await bg(t, { android: false });
    },
  },
  {
    name: 'android-02 the short landscape player frame keeps Menu, the speaker and Launch on screen on every platform',
    viewports: ['mobile'],
    async run(t) {
      await t.game('applySettings', { tipsSeen: true });
      t.expect(!(await bg(t)).android, 'off Android (the test browser)');
      for (const [w, h] of [...SIZES, [700, 300], [568, 320]]) {
        for (const textScale of [1, 1.3]) {
          const at = `${w}x${h} at ${Math.round(textScale * 100)}% text`;
          await sizeTo(t, w, h);
          await t.game('applySettings', { textScale });
          await t.game('newGame', { balls: 3 });
          await t.waitFrames(6);
          const m = await t.page.evaluate(() => Object.fromEntries(['b-menu', 'b-mute', 'b-launch', 'side'].map((id) => {
            const q = document.getElementById(id).getBoundingClientRect();
            return [id, { t: q.top, b: innerHeight - q.bottom, r: innerWidth - q.right, h: q.height }];
          })));
          for (const id of ['b-menu', 'b-mute', 'b-launch']) {
            t.expect(m[id].t >= -0.5 && m[id].b >= -0.5, `${at}: #${id} inside the viewport (top ${m[id].t.toFixed(0)}, bottom ${m[id].b.toFixed(0)})`);
            t.expect(m[id].h >= 43.5, `${at}: #${id} keeps its 44 px height (${m[id].h.toFixed(0)})`);
          }
          t.expect(m.side.b >= -0.5, `${at}: the side panel ends inside the viewport (${m.side.b.toFixed(0)})`);
          // off Android the buttons keep their places at the edge (no layout change outside html.android)
          if (w === 915 && textScale === 1) t.expect(Math.abs(m['b-launch'].r - 8) < 1, `${at}: Launch keeps its 8 px edge off Android (${m['b-launch'].r.toFixed(0)})`);
          if (w === 412 && textScale === 1) t.expect(Math.abs(m['b-menu'].r - 10) < 1, `${at}: Menu keeps its 10 px edge off Android (${m['b-menu'].r.toFixed(0)})`);
          if (w === 863) await t.shot(`player-frame-${w}x${h}-${Math.round(textScale * 100)}`);
        }
      }
      await t.game('applySettings', { textScale: 1 });
    },
  },
  {
    name: 'android-03 one stray Back while a game is on pauses the table, closes an open dialog, and the next Back leaves',
    viewports: ['desktop'],
    async run(t) {
      await openFromBlank(t);
      await t.game('applySettings', { tipsSeen: true });
      await t.waitForStable();

      // off Android nothing changes: a press adds no history entry
      await t.page.click('#b-play');
      await settle(t);
      let g = await bg(t);
      t.expect(!g.android && !g.armed && !g.onEntry && g.arms === 0, `off Android the guard never arms ${JSON.stringify(g)}`);
      await t.game('scene', 'title');
      await settle(t);

      await bg(t, { android: true });
      g = await bg(t);
      t.expect(!g.armed && !g.live, `on the title the guard is not armed ${JSON.stringify(g)}`);
      await t.page.click('#b-play');   // the press that starts the game arms it
      await settle(t);
      g = await bg(t);
      t.expect(g.armed && g.onEntry && g.live && g.arms === 1, `Play arms the guard ${JSON.stringify(g)}`);

      // a flip held when Back comes: the table pauses and lets go of it
      await t.game('pause');   // freeze the sim so the state can be compared
      await t.game('act', 'placeBall', 200, 700, 0, 0);
      const box = await t.page.evaluate(() => { const r = document.getElementById('table').getBoundingClientRect(); return { x: r.left + r.width * 0.25, y: r.top + r.height * 0.85 }; });
      await t.page.mouse.move(box.x, box.y);
      await t.page.mouse.down();
      await t.waitFrames(2);
      t.equal((await t.game('inputInfo')).mice, 1, 'the left flipper is held');
      const before = await t.state();
      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      g = await bg(t);
      let s = await t.state();
      t.expect(g.caught === 1 && !g.armed && !g.onEntry, `the first Back is caught ${JSON.stringify(g)}`);
      t.equal([s.demo, s.scene, s.screen], [false, 'game', 'pause'], 'still on the table, with the pause card open');
      t.expect(/again to leave the table/.test(await backNote(t) || ''), 'the pause card says how to leave');
      t.equal((await t.game('inputInfo')).mice, 0, 'the held flip was let go');
      t.equal([s.player.score, s.player.ball, s.ballsInPlay], [before.player.score, before.player.ball, before.ballsInPlay], 'the game is untouched');
      t.expect(/again to leave/.test((await t.game('liveState')).text + JSON.stringify((await t.game('liveState')).pending)), 'the line is announced');
      await t.shot('back-caught');
      t.expect(!(await bg(t)).armed, 'not armed again until the next press');
      await t.page.mouse.up();   // the finger leaving the glass is the next press
      await settle(t);
      g = await bg(t);
      t.expect(g.armed && g.arms === 2, `the next press re-arms the guard ${JSON.stringify(g)}`);

      // Back closes a dialog opened from the pause card, as Esc does, and shows no line
      await t.page.click('#b-settings');
      await settle(t);
      t.equal((await t.state()).screen, 'settings', 'Settings open');
      await t.page.evaluate(() => history.back());
      await settle(t, 300);
      s = await t.state();
      g = await bg(t);
      t.equal([s.screen, s.demo, g.caught, g.armed], ['pause', false, 2, false], 'Back took Settings back to the pause card');
      t.equal(await backNote(t), null, 'no line when Back only closed a dialog');

      // unarmed, Back leaves as usual
      await t.page.evaluate(() => { setTimeout(() => history.back(), 0); });   // the page goes away under the call, so let it return first
      await t.page.waitForURL('about:blank', { timeout: 5000 });
      t.equal(t.page.url(), 'about:blank', 'the next Back leaves the page');
    },
  },
  {
    name: 'android-04 the guard steps aside on the title and at game over',
    viewports: ['desktop'],
    async run(t) {
      await t.game('applySettings', { tipsSeen: true });
      await t.waitForStable();
      await bg(t, { android: true });
      const len0 = await t.page.evaluate(() => history.length);
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg(t)).armed, 'a press on the title does not arm');
      t.equal(await t.page.evaluate(() => history.length), len0, 'no history entry from the title');

      await t.page.click('#b-play');
      await settle(t);
      t.expect((await bg(t)).armed, 'armed in a game');
      const len = await t.page.evaluate(() => history.length);
      await t.game('scene', 'title');   // Quit to title (startDemo)
      await settle(t, 300);
      let g = await bg(t);
      t.expect(!g.armed && !g.onEntry && !g.live && g.caught === 0, `back on the title the guard steps off its entry, uncounted ${JSON.stringify(g)}`);
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg(t)).armed, 'a press on the title still does not arm');
      t.equal(await t.page.evaluate(() => history.length), len, 'no extra history entries');

      await t.page.click('#b-play');
      await settle(t);
      t.expect((await bg(t)).armed, 'armed in the next game');
      await drainLastBall(t);
      await settle(t, 300);
      const s = await t.state();
      g = await bg(t);
      t.equal(s.scene, 'over', 'the last ball drained');
      t.expect(!g.armed && !g.onEntry && !g.live && g.caught === 0, `game over disarms ${JSON.stringify(g)}`);
      await t.page.mouse.click(5, 5);
      await settle(t);
      t.expect(!(await bg(t)).armed, 'a press after game over does not arm');
      await bg(t, { android: false });
      t.expect(!(await t.page.evaluate(() => document.documentElement.classList.contains('android'))), 'html.android cleared');
    },
  },
];
