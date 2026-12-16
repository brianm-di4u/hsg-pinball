// W1-S5-09. Freeze simulation time only. The real buttons, keys and touch
// events still go through the same handlers as during an ordinary game.
import { createCoach, tipText, contextTipText } from '../src/js/ui/coach.js';

const sizes = [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 860], [568, 320], [863, 256]];

export function boxes() {
  const g = window.__game, s = g.getState(), $ = q => document.querySelector(q);
  const faults = [], b = {};
  for (const q of ['#table', '#b-menu', '#b-mute', '#b-launch', '#coach', '#coach-skip', '#gauge', '#toast', '#modegrid', '#modeline', '#score', '#tiltwarn', '#runbadge', '#ballno', '.dmd-frame']) {
    const e = $(q);
    if (!e || !e.offsetWidth || getComputedStyle(e).visibility === 'hidden') continue;
    const r = e.getBoundingClientRect();
    b[q] = [r.left, r.top, r.right, r.bottom];
  }
  const [x, y] = b['#table'];
  const hit = (a, z) => a && z && a[2] > z[0] + 0.1 && z[2] > a[0] + 0.1 && a[3] > z[1] + 0.1 && z[3] > a[1] + 0.1;
  const edge = document.documentElement.classList.contains('android') ? 32 : 0;
  const keys = Object.keys(b).filter(k => k !== '#coach-skip');
  for (const [i, k] of keys.entries()) {
    const [l, t, r, d] = b[k];
    if (l < -0.1 || t < -0.1 || r > innerWidth + 0.1 || d > innerHeight + 0.1) faults.push(k + ' outside');
    for (const q of keys.slice(i + 1)) if (hit(b[k], b[q])) faults.push(k + ' meets ' + q);
  }
  for (const k of ['#b-menu', '#b-mute', '#b-launch', '#coach-skip']) {
    if (!b[k]) continue;
    const [l, t, r, d] = b[k];
    const touch = document.elementFromPoint((l + r) / 2, (t + d) / 2);
    if (r - l < 43.99 || d - t < 43.99 || l < edge || r > innerWidth - edge || !touch?.closest(k)) faults.push(k + ' target');
  }
  const p = $('#coach-text'), tip = b['#coach'];
  if (tip) {
    const range = new Range(); range.selectNodeContents(p);
    const r = range.getBoundingClientRect();
    if (r.top < tip[1] || r.bottom > tip[3] || r.left < tip[0] || r.right > tip[2]) faults.push('lesson overflow');
  }
  if (b['#b-launch'] && !b['#gauge']) faults.push('no external meter');
  if (!b['#modeline'] || [...document.querySelectorAll('#modegrid li')].filter(e => e.offsetHeight).length !== 6) faults.push('lost status');
  if (b['#score'] && $('#score').scrollWidth > $('#score').clientWidth) faults.push('clipped score');
  const discs = s.physics.balls.map(a => {
    const [u, v] = g.viewScreen(a.x, a.y, 13.5), rad = g.viewScale(a.x, a.y) * 13.5;
    const disc = [x + u - rad, y + v - rad, x + u + rad, y + v + rad];
    for (const k of keys.slice(1)) if (hit(disc, b[k])) faults.push('steel under ' + k);
    return disc;
  });
  if (discs.some(d => d[2] - d[0] < 4)) faults.push('unfitted disc');
  return { b, faults, discs, view: s.view, lane: s.ball.skillLane, letter: $('#skill i.lit')?.textContent, mark: $('#gauge i.lit')?.textContent, dmd: s.dmd.text };
}

export const tests = [
  {
    name: 'W1-S5-09 a late pull still teaches the current control, release and lower flips',
    node: true,
    async run(t) {
      const c = createCoach({ show() {}, say() {}, done() {}, hide() {} });
      c.start(0);
      for (const [kind, verb] of [['key', 'Space'], ['touch', 'Launch'], ['pad', 'A']]) {
        c.setKind(kind);
        c.poll({ t: 61, lane: true, balls: 1, ball: 1 });
        t.equal(c.stepId, 'plunge', kind + ' waits for departure');
        t.expect(c.text.includes(verb) && /release/i.test(c.text) && /gold mark/i.test(c.text), c.text);
      }
      for (const text of [tipText(1, 'touch'), contextTipText('lane', 'touch')]) t.expect(/lower left or right/i.test(text), text);
      t.expect(/lit targets/.test(contextTipText('mode', 'touch')), 'steady cue works without flashing');
    },
  },
  {
    name: 'W1-S5-09 guarded serve and stroke leave the entire field clear in both views',
    async run(t) {
      await t.waitIdle(30000);
      const page = t.page, mobile = t.viewport === 'mobile', initial = page.viewportSize();
      const cdp = await page.context().newCDPSession(page);
      await t.game('backGuard', { android: mobile });
      await t.game('applySettings', { tipsSeen: false, difficulty: 'expert', textScale: 1.3, sound: false, motion: 'reduced' });
      await t.game('pause');
      await t.game('act', 'clock', 10000);
      if (mobile) await page.tap('#b-play'); else await page.keyboard.press('Enter');
      await t.game('step', 1);
      await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      const bad = [];
      for (const tier of ['high', '2d']) {
        await t.game('act', 'tier', tier);
        await t.waitIdle(30000);
        for (const [width, height] of mobile ? sizes : [[1280, 800], [640, 768]]) {
          await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 0, right: 0, top: mobile && width < height ? 28 : 0, bottom: mobile && width < height ? 22 : 0 } });
          await page.setViewportSize({ width, height });
          await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
          await page.waitForFunction(() => {
            const c = document.querySelector('#c2d'), r = document.querySelector('#table').getBoundingClientRect();
            return Math.abs((c.height / c.width) / (r.height / r.width) - 1) < 0.01 && window.__game.viewScale(500, 100) > 0;
          });
          await t.game('step', 1);
          const row = await page.evaluate(boxes);
          t.equal(row.view, tier === '2d' ? '2d' : '3d', 'requested view');
          if (row.faults.length) bad.push([tier, width, row.faults]);
          if (width === 320 || width === 1280 || row.faults.length) t.log(tier, width, JSON.stringify(row));
        }
      }
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      await page.setViewportSize(initial);
      await t.waitFrames(2);
      const start = await page.evaluate(boxes);
      await page.keyboard.press('z');
      await t.game('step', 2);
      const flipped = await page.evaluate(boxes);
      t.expect(start.lane !== flipped.lane, 'an early flip rotates the target');
      t.expect(bad.length === 0, JSON.stringify(bad));
      t.equal(flipped.mark, 'SPA'[flipped.lane], 'external mark matches target');
      t.equal(flipped.letter, flipped.mark, 'both scales agree');
      t.equal(flipped.dmd, 'BALL 1 · LANE ' + flipped.mark, 'initial display follows the early flip');
      await page.keyboard.down('Space');
      await t.game('step', 160);
      const drawn = await page.evaluate(boxes);
      await page.keyboard.up('Space');
      await t.game('step', 90);
      await t.waitFrames(2);
      t.equal(drawn.faults, [], 'full draw clears steel');
      t.equal((await page.evaluate(boxes)).b['#table'], start.b['#table'], 'no refit on release');
      t.expect(!(await t.state()).ball.inLane, 'deliberate release leaves the lane');
    },
  },
];
