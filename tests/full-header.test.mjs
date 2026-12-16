import { boxes } from './serve-clearance.test.mjs';

export const tests = [{
  name: 'W1-S1-03 warnings and the Practice badge leave the full grouped score at 11px or larger',
  viewports: ['mobile'],
  async run(t) {
    await t.waitIdle(30000);
    const p = t.page;
    await t.game('applySettings', { tipsSeen: true, motion: 'reduced', tier: '2d' });
    await t.waitIdle(30000);
    await t.game('pause');
    await t.game('newGame', { seed: 1, difficulty: 'easy', practice: true });
    await t.game('act', 'mode', 3);
    for (const [width, height, android, textScale] of [[320, 568, true, 1.3], [380, 762, false, 1], [390, 844, false, 1], [430, 860, false, 1], [320, 568, true, 1]]) {
      const pulse = android && textScale === 1;
      if (pulse) {
        const cdp = await p.context().newCDPSession(p);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 28, bottom: 22, left: 0, right: 0 } });
        await t.game('applySettings', { motion: 'full' });
      }
      await t.game('backGuard', { android });
      await t.game('applySettings', { textScale });
      await p.setViewportSize({ width, height });
      await t.waitFrames(2);
      let initial;
      for (const [score, warnings] of [[0, 0], [999999999, 1], [1234567890, 3], [1234567890, 0]]) {
        const peak = await p.evaluate(player => {
          window.__game.setState({ player });
          window.__game.step(1);
          const a = document.querySelector('#score').getAnimations().find(a => a.animationName === 'score-pop');
          if (!a) return false;
          a.pause();
          a.currentTime = 240 * 0.38;
          return true;
        }, { score, warnings });
        if (score === 999999999) t.equal(peak, pulse, 'only Full motion emphasizes large jumps');
        const { b, faults } = await p.evaluate(boxes);
        if (peak) await p.locator('#score').evaluate(e => e.getAnimations().forEach(a => a.finish()));
        initial ||= b['#table'];
        const [text, px] = await p.locator('#score').evaluate(e => [e.textContent, parseFloat(getComputedStyle(e).fontSize)]);
        t.equal(text, score.toLocaleString('en-US'), 'full points');
        t.expect(px >= 11, width + 'px, score ' + text + ' at ' + px + 'px');
        t.expect(b['#runbadge'] && (!warnings || b['#tiltwarn']), 'rules and warning still present');
        t.equal(faults, [], 'no clipping, overlap or lost targets');
        t.equal(b['#table'], initial, 'the table stays still');
      }
    }
  },
}];
