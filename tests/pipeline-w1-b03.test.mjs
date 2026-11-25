// Pipeline wave 1, batch W1-B03 (W5-S4-01): what W1-B01 left of the display and the page under reduced motion. PRESS START is steady, the
// system's reduced-motion setting is followed while the page is open, and the stylesheet guards animations from that setting alone.
import { ATTRACT_FACTS } from '../src/js/sim/facts.js';

// the attract display turns a page every 4 s and starts over after its facts: BASE is a moment the PRESS START page begins
const BASE = 4000 * (ATTRACT_FACTS.length + 2) * 30;
const system = (t, v) => t.page.emulateMedia({ reducedMotion: v });
const classes = (t) => t.page.evaluate(() => ['reduced', 'motion-full'].map((c) => document.body.classList.contains(c)));
const follows = (t, want) => t.page.waitForFunction((w) => document.body.classList.contains('reduced') === w, want, { timeout: 5000 }).then(() => true, () => false);
// the demo held still (its ball stopped, so no new callout) and any callout already up run out
async function attract(t) {
  await t.waitIdle(30000);
  const clear = await t.page.evaluate((base) => {
    const g = window.__game; g.pause();
    for (let i = 0; i < 9; i++) { g.act('clock', base - 400000 + i * 30000); g.step(0); }
    return g.getState().demo && g.getState().dmd.text === null;
  }, BASE);
  t.expect(clear, 'the attract display is up with no callout over it');
}
// the display's dots as the player sees them at each of these moments: the #dmd canvas, drawn synchronously at a frozen render clock
const pictures = (t, times) => t.page.evaluate((ts) => ts.map((ms) => { window.__game.act('clock', ms); window.__game.step(0); return document.querySelector('#dmd').toDataURL(); }), times);
const PAGE = Array.from({ length: 39 }, (_, i) => BASE + i * 100);   // all 3.9 s of the PRESS START page, ten pictures a second
const count = (list) => new Set(list).size;
// a stylesheet animation and transition on an element and both its pseudo-elements: does each play
const plays = (t) => t.page.evaluate(() => {
  if (!document.getElementById('probe-css')) { const s = document.createElement('style'); s.id = 'probe-css'; s.textContent = '@keyframes probe { to { opacity: 0.5; } } #b-menu, #b-menu::before, #b-menu::after { animation: probe 1s infinite; transition: opacity 1s; } #b-menu::before, #b-menu::after { content: ""; }'; document.head.appendChild(s); }
  return [null, '::before', '::after'].map((p) => { const c = getComputedStyle(document.getElementById('b-menu'), p); return c.animationName === 'probe' && c.transitionDuration === '1s' ? 'plays' : c.animationName === 'none' && c.transitionDuration === '0s' ? 'still' : c.animationName + ' ' + c.transitionDuration; });
});
const ALL = (s) => [s, s, s];

export const tests = [
  {
    name: 'W5-S4-01 PRESS START blinks in full motion, and is steady and bright with Motion: Reduced or the system setting',
    async run(t) {
      await attract(t);
      const full = await pictures(t, PAGE);
      t.equal(count(full), 2, 'full motion: PRESS START is drawn bright and dim');
      const bright = full[7], dim = full[2];   // the second half of each second is the bright one
      t.expect(bright !== dim && full.every((p, i) => p === (i % 10 >= 5 ? bright : dim)), 'full motion: one blink a second, as before');
      await t.game('applySettings', { motion: 'reduced' });
      let calm = await pictures(t, PAGE);
      t.equal([count(calm), calm[0] === bright], [1, true], 'Motion: Reduced: distinct pictures over the page, and it is the bright one');
      await t.game('applySettings', { motion: 'auto' });
      await system(t, 'reduce');
      calm = await pictures(t, PAGE);
      t.equal([count(calm), calm[0] === bright], [1, true], 'the system setting: the same');
      await t.page.evaluate((at) => { window.__game.act('clock', at); window.__game.step(0); }, BASE);
      await t.shot('w5-s4-01-press-start-reduced', { wait: false });
      await t.game('applySettings', { motion: 'full' });
      t.equal(count(await pictures(t, PAGE)), 2, 'Motion: Full blinks whatever the system says');
    },
  },
  {
    name: 'W5-S4-01 the system setting is followed while the page is open, in both directions; Motion: Full and Reduced keep their own',
    async run(t) {
      await t.waitIdle(30000);
      t.equal([await classes(t), await plays(t)], [[false, false], ALL('plays')], 'Follow system, full motion');
      await system(t, 'reduce');
      t.expect(await follows(t, true), 'turned on mid-visit: the page is marked reduced, with no reload and no setting touched');
      t.equal([(await t.state()).reduced, await plays(t)], [true, ALL('still')], 'and its animations stop');
      t.expect((await t.state()).resting, 'the demo rests');
      await system(t, 'no-preference');
      t.expect(await follows(t, false), 'turned off again: the mark goes');
      t.equal([(await t.state()).reduced, await plays(t)], [false, ALL('plays')], 'and they play again');
      await t.game('applySettings', { motion: 'full' });
      await system(t, 'reduce');
      t.equal([await classes(t), (await t.state()).reduced, await plays(t)], [[false, true], false, ALL('plays')], 'Motion: Full stays full');
      await t.game('applySettings', { motion: 'reduced' });
      await system(t, 'no-preference');
      t.equal([await classes(t), (await t.state()).reduced, await plays(t)], [[true, false], true, ALL('still')], 'Motion: Reduced stays reduced');
      await t.game('applySettings', { motion: 'auto' });
      t.equal([await classes(t), await plays(t)], [[false, false], ALL('plays')], 'back to Follow system');
    },
  },
  {
    name: 'W5-S4-01 a callout on the display and the inserts stop and start with the system setting, mid-game',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 4 }); await t.game('pause'); await t.game('step', 30);
      await t.game('act', 'clock', 220000); await t.game('act', 'award', 'bonusx'); await t.game('step', 1); await t.game('act', 'lamps', 'jackpot', 60);
      t.equal((await t.state()).dmd.text, 'THE VAPORS', 'the Mystery callout is up');
      const at = [0, 70, 140, 260, 400, 530].map((ms) => 220000 + ms);
      const lamps = async () => { const s = new Set(); for (const ms of at) { await t.game('act', 'clock', ms); s.add(JSON.stringify((await t.state()).lamps)); } return s.size; };
      t.expect(count(await pictures(t, at)) > 1 && await lamps() > 1, 'full motion: the reels spin and the light show moves');
      await system(t, 'reduce');
      t.equal([count(await pictures(t, at)), await lamps()], [1, 1], 'turned on under way: distinct display and insert pictures');
      await system(t, 'no-preference');
      t.expect(count(await pictures(t, at)) > 1 && await lamps() > 1, 'and off again');
    },
  },
  {
    name: 'W5-S4-01 the system setting alone stops the page\'s animations, before the script marks the page; a saved Motion: Full still plays them',
    viewports: ['desktop'],
    reducedMotion: true,
    async run(t) {
      t.equal([await classes(t), await plays(t)], [[true, false], ALL('still')], 'the script has marked the page');
      await t.page.evaluate(() => document.body.classList.remove('reduced'));
      t.equal(await plays(t), ALL('still'), 'without the mark, the stylesheet alone');
      await t.game('applySettings', { motion: 'full' });
      t.equal(await plays(t), ALL('plays'), 'Motion: Full is the player\'s choice');
      await t.page.reload(); await t.page.waitForFunction(() => !!window.__game && document.getElementById('boot').hidden);
      t.equal([await classes(t), await plays(t)], [[false, true], ALL('plays')], 'and the next visit keeps it');
    },
  },
];
