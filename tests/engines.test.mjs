// W6-S6-06: a short boot-and-play smoke for every engine. `npm run test:engines` runs it in Playwright's Firefox and WebKit
// (node shared/test-harness/run.mjs . --engine firefox|webkit --milestone engines); `npm test` runs it in Chromium with the rest.
// It covers the engine-sensitive surfaces: WebGL2 and the three.js table, WebAudio unlock and state, CSS (:has, dvh), document.fonts,
// pointer-coarse tiering on the phone viewport, keyboard play, pause and resume, and a file:// boot; any console error fails it.
// Extra coverage only: Playwright's WebKit on Windows is not iOS Safari, and the owner's real-iPhone check stays the release gate (CD-WF6-11).
const ENGINES = ['chromium', 'firefox', 'webkit'];
const until = async (t, pred, label, ms = 15000) => {
  const end = Date.now() + ms;
  for (;;) {
    const s = await t.state();
    if (pred(s)) return s;
    if (Date.now() > end) { t.fail(`${t.engine}: timed out waiting for ${label}`); return s; }
    await t.page.waitForTimeout(50);
  }
};

export const tests = [
  {
    name: 'W6-S6-06 engines: the game boots to the title with its table drawn, plays a ball from the keyboard, pauses and resumes',
    engines: ENGINES,
    async run(t) {
      await t.waitIdle(30000);
      await t.game('applySettings', { tipsSeen: true });   // the first-game tips are not what this checks
      let s = await t.state();
      t.equal(s.screen, 'title', `${t.engine}: boots to the title`);
      t.expect(s.demo && (s.view === '3d' || s.view === '2d'), `${t.engine}: the attract demo plays on a drawn table (${s.view} ${s.tier || ''})`);
      t.log(`${t.engine}: view ${s.view}, tier ${s.tier}, fonts ${await t.page.evaluate(() => document.fonts ? document.fonts.status : 'none')}`);
      await t.shot('engines-title-' + t.engine);
      await t.game('newGame', { balls: 3, seed: 5 });
      s = await until(t, (q) => q.scene === 'game' && !q.demo && q.screen !== 'title', 'a new game');
      t.expect(s.ball.inLane, `${t.engine}: the ball is served to the plunger`);
      // the plunger from the keyboard: held, then let go
      await t.page.locator('#table').focus().catch(() => {});
      await t.page.keyboard.down('Space'); await t.page.waitForTimeout(400); await t.page.keyboard.up('Space');
      s = await until(t, (q) => q.ball.launched || !q.ball.inLane, 'the plunge');
      t.expect(s.ball.launched || !s.ball.inLane, `${t.engine}: the plunge launched the ball`);
      // a flip from the keyboard
      await t.page.keyboard.down('KeyZ');
      s = await until(t, (q) => q.physics.flippers.find((f) => f.side === 'L').held, 'the left flipper up');
      await t.page.keyboard.up('KeyZ');
      s = await until(t, (q) => !q.physics.flippers.find((f) => f.side === 'L').held, 'the left flipper down');
      // pause and resume
      const t0 = (await t.state()).t;
      await t.page.keyboard.press('Escape');
      s = await until(t, (q) => q.paused && q.screen === 'pause', 'the pause menu');
      const held = s.t;
      await t.page.waitForTimeout(400);
      t.expect((await t.state()).t === held, `${t.engine}: the table stands still while paused`);
      await t.page.keyboard.press('Escape');
      s = await until(t, (q) => !q.paused && q.t > held, 'play to resume');
      t.expect(s.t > t0, `${t.engine}: play resumed`);
      await t.shot('engines-play-' + t.engine);
    },
  },
  {
    name: 'W6-S6-06 engines: a first press unlocks the sound and the audio context runs',
    engines: ENGINES,
    async run(t) {
      await t.waitIdle(30000);
      t.expect(!(await t.state()).audio.ctx, `${t.engine}: no audio context before any input`);
      const webAudio = await t.page.evaluate(() => !!(window.AudioContext || window.webkitAudioContext));
      await t.page.mouse.click(20, 400);
      if (!webAudio) {   // Playwright's WebKit on Windows is built without Web Audio: the game must stay silent and play on, with no error
        await t.waitFrames(10);
        const s = await t.state();
        t.expect(!s.audio.ctx && s.screen === 'title', `${t.engine}: no Web Audio in this build; the game stays silent and on the title (${s.screen})`);
        t.log(`${t.engine}: this build has no Web Audio; the press was taken and nothing failed`);
        return;
      }
      const s = await until(t, (q) => q.audio.ctx && q.audio.state === 'running', 'a running audio context');
      t.log(`${t.engine}: audio context ${s.audio.state}`);
    },
  },
  {
    name: 'W6-S6-06 engines: opened from disk (file://) the game boots to the title and starts a game',
    engines: ENGINES,
    fileUrl: true,
    async run(t) {
      await t.waitIdle(30000);
      t.equal((await t.state()).screen, 'title', `${t.engine}: boots to the title from file://`);
      await t.game('newGame', { balls: 3, seed: 5 });
      await until(t, (q) => q.scene === 'game' && !q.demo, 'a new game from file://');
    },
  },
];
