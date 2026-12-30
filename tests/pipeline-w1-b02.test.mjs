// Pipeline wave 1, batch W1-B02 (W5-S3-01): Launch and the plunger are the player's only for a served ball alone on the table, and the
// phone-portrait header keeps the score, the ball save and the mode or wins line on screen, whole, at every text size.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileTable } from '../src/js/sim/table.js';
import { spec } from '../src/js/sim/table-spa-city.js';
import { createGame, newGame, tick, plunger, launchReady, api } from '../src/js/sim/rules.js';
import { addBall, autoPlunge } from '../src/js/sim/physics.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.resolve(GAME, 'screenshots', 'w1-b02');
const shot = async (t, name) => { fs.mkdirSync(path.join(SHOTS, t.viewport), { recursive: true }); await t.page.screenshot({ path: path.join(SHOTS, t.viewport, name + '.png') }); };

const T = compileTable(spec);
const fresh = (seed = 5) => { const G = createGame(T, { seed }); newGame(G, { balls: 3, seed }); G.cues.length = 0; return G; };
const run = (G, secs) => { for (let i = 0; i < Math.round(secs * 120); i++) tick(G); };
const inLane = (G) => G.w.balls.some((b) => !b.held && b.x > 480 && b.y < 150);
// a ball launched and then put where nothing happens to it: held in a saucer it never leaves
const launched = (seed) => { const G = fresh(seed); autoPlunge(G.w, 0.9); run(G, 1); Object.assign(G.w.balls[0], { x: 250, y: 500, vx: 0, vy: 0, held: { sw: -2, since: G.t } }); G.ball.saveUntil = 0; return G; };
const drain = (G, b) => G.w.events.push({ t: 'drain', ball: b.id, x: 240 });
const hit = (G, name, b) => G.w.events.push({ t: 'hit', sw: T.sw[name], ball: b.id, x: b.x, y: b.y, speed: 900, dir: 1 });
// run on, pressing the plunger on every tick a ball is in the lane: how long one was there, and how often the press or the button took
function press(G, secs) {
  const r = { laneTicks: 0, ready: 0, held: 0, left: 0 };
  let was = false;
  for (let i = 0; i < secs * 120; i++) {
    tick(G);
    const lane = inLane(G);
    if (lane) { r.laneTicks++; if (launchReady(G)) r.ready++; plunger(G, true); if (G.w.plunger.holding) r.held++; plunger(G, false); }
    if (was && !lane) r.left++;
    was = lane;
  }
  return r;
}
// a page with the real clock stopped, and one live ball held still where it touches nothing
const still = (t, seed = 5) => t.page.evaluate((n) => { const g = window.__game; g.newGame({ seed: n }); g.pause(); g.act('placeBall', 250, 500, 0, 0); g.setState({ ball: { inLane: false, launched: true, saveUntil: 0 } }); g.step(1); }, seed);
// the header as it is drawn
const header = (t) => t.page.evaluate(() => {
  const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const line = (q) => { const e = document.querySelector(q), c = getComputedStyle(e), range = document.createRange(); range.selectNodeContents(e); const w = range.getBoundingClientRect(); return { text: e.textContent, cut: e.scrollWidth > e.clientWidth || w.width > e.getBoundingClientRect().width + 0.5, overflow: c.textOverflow, px: parseFloat(c.fontSize), shown: c.display !== 'none' && c.visibility === 'visible' && e.getBoundingClientRect().width > 0, lines: range.getClientRects().length }; };
  return { ini: Math.min(...[...document.querySelectorAll('#modegrid li')].map((li) => parseFloat(getComputedStyle(li, '::after').fontSize) || 99)), score: line('#score'), pill: line('#modeline'), rs: r('#score'), rp: r('#modeline'), dmd: r('.dmd-frame'), menu: r('#b-menu'), mute: r('#b-mute'), grid: r('#modegrid'), table: r('#table'), side: r('#side'), vw: innerWidth, vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth };
});
// where the top of the field is on screen: a ball riding under the arch, drawn in the view that is up
const archLine = (t) => t.page.evaluate(() => { const g = window.__game, b = document.querySelector('#table').getBoundingClientRect(), out = []; for (let x = 30; x <= 498; x += 6) { const p = g.viewScreen(x, 830 + Math.sqrt(254 * 254 - (x - 264) ** 2) - 4 - 13.5); out.push([b.left + p[0], b.top + p[1]]); } return out; });
// ruling 38: after a viewport change, wait until the page has refitted the flat view to it (its canvas is the table's new size), never for a time
const refitted = (t, w, h) => t.page.waitForFunction(([w, h]) => { const c = document.querySelector('#c2d'), b = document.querySelector('#table').getBoundingClientRect(), r = Math.min(window.devicePixelRatio || 1, 2); return innerWidth === w && innerHeight === h && b.width > 0 && c.width === Math.round(b.width * r) && c.height === Math.round(b.height * r); }, [w, h], { timeout: 10000 });
const covers = (r, pts, pad = 2) => pts.some(([x, y]) => x > r.l - pad && x < r.r + pad && y > r.t - pad && y < r.b + pad);
const overlap = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

export const tests = [
  // ---------------------------------------------------------------------------------------------- the plunger
  {
    name: 'W5-S3-01 a served ball alone in the lane is the player\'s to launch, on every ball of the game',
    node: true,
    async run(t) {
      const G = fresh();
      for (let ball = 1; ball <= 3; ball++) {
        t.equal(G.player.ball, ball, 'ball');
        t.expect(launchReady(G), `ball ${ball}: Launch is ready on the serve`);
        run(G, 8);
        t.expect(launchReady(G) && inLane(G), `ball ${ball}: and still, however long the player waits`);
        plunger(G, true); t.expect(G.w.plunger.holding, `ball ${ball}: the press pulls the plunger`);
        run(G, 0.9);
        t.expect(launchReady(G), `ball ${ball}: the button stays up through the pull`);
        plunger(G, false); run(G, 1.5);
        t.expect(!inLane(G) && !launchReady(G) && G.ball.launched, `ball ${ball}: the release fires it, and Launch goes`);
        if (ball === 3) break;
        G.ball.saveUntil = 0; drain(G, G.w.balls[0]); run(G, 5);
      }
      const E = fresh(8);   // an extra ball is a serve too
      autoPlunge(E.w, 0.9); run(E, 1.5); E.player.extraBalls = 1; E.ball.saveUntil = 0; drain(E, E.w.balls[0]); run(E, 5);
      t.expect(E.player.ball === 1 && launchReady(E), 'the extra ball waits for the player');
    },
  },
  {
    name: 'W5-S3-01 a saved, kicked back, locked or multiball ball in the lane is the table\'s: Launch is never ready and a press does nothing',
    node: true,
    async run(t) {
      const cases = {
        'ball save': (G) => { G.ball.saveUntil = G.t + 60; G.w.balls[0].held = null; drain(G, G.w.balls[0]); return [4, 1]; },
        'ball save in a multiball': (G) => { G.ball.saveUntil = G.t + 60; const b = addBall(G.w, 200, 400); drain(G, b); return [4, 1]; },
        'left kickback': (G) => { G.w.balls[0].held = null; hit(G, 'outL', G.w.balls[0]); return [4, 1]; },
        'right kickback': (G) => { G.w.balls[0].held = null; hit(G, 'outR', G.w.balls[0]); return [4, 1]; },
        'a locked ball replaced': (G) => { G.f.lockLit = true; const b = G.w.balls[0]; b.held = null; hit(G, 'lock', b); G.w.events[G.w.events.length - 1].t = 'hole'; return [4, 1]; },
        'Arlington Multiball': (G) => { api.startArlington(G); return [6, 2]; },
        'Grand Soak': (G) => { api.startGrandSoak(G); return [6, 2]; },
        'Valley of the Vapors': (G) => { api.startValley(G); return [6, 2]; },
      };
      for (const [name, make] of Object.entries(cases)) {
        const G = launched(9), [secs, feeds] = make(G);
        const r = press(G, secs);
        t.expect(r.laneTicks > 30, `${name}: a ball came to the lane (${r.laneTicks} ticks)`);
        t.equal(r.ready, 0, `${name}: ticks Launch was ready`);
        t.equal(r.held, 0, `${name}: presses the plunger took`);
        t.expect(r.left >= feeds, `${name}: the table launched what it fed (${r.left} of at least ${feeds})`);
      }
    },
  },
  {
    name: 'W5-S3-01 a ball the table fed that comes back to rest in the lane is plunged again after a while; a served one never is',
    node: true,
    async run(t) {
      const G = launched(4);
      api.autoLaunch(G, 0.9); run(G, 2);
      t.expect(!inLane(G), 'a fed ball leaves the lane');
      G.w.balls.length = 1; G.ball.saveUntil = 0;
      const b = addBall(G.w, 498.5, 104);   // and here is one that fell back
      run(G, 1.3);   // longer than the longest wait of a feed for its own launch
      t.expect(b.y < 150 && !launchReady(G), 'it waits, and is not the player\'s');
      run(G, 0.7);
      t.expect(!inLane(G), 'and then it is on the table, within 2 s');
      const two = fresh(4);   // a served ball with another still on the table is not the player's yet
      const other = addBall(two.w, 250, 500); other.held = { sw: -2, since: 0 };
      run(two, 1);
      t.expect(inLane(two) && !launchReady(two), 'two balls: Launch is not ready');
      other.held.drained = true; two.w.balls = two.w.balls.filter((q) => q !== other);
      t.expect(launchReady(two), 'the other ball gone: it is');
      const S = fresh(4);
      run(S, 60);
      t.expect(inLane(S) && launchReady(S), 'a served ball waits a minute for its player');
    },
  },
  // ---------------------------------------------------------------------------------------------- the button
  {
    name: 'W5-S3-01 on a phone a thumb on the Launch spot flips the right flipper while the table feeds a multiball or saved ball; on a serve it is Launch',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.game('newGame', { seed: 5 });
      await t.game('pause');
      await t.game('step', 60);
      const at = (p) => t.page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e.closest('#b-launch') ? 'launch' : e.closest('#table') ? 'table' : e.id || e.tagName; }, p);
      const look = () => t.page.evaluate(() => { const e = document.querySelector('#b-launch'), b = e.getBoundingClientRect(), s = window.__game.getState(); return { vis: getComputedStyle(e).visibility, p: [b.left + b.width / 2, b.top + b.height / 2], lane: s.physics.balls.some((q) => !q.held && q.x > 480 && q.y < 150), balls: s.ballsInPlay }; });
      let v = await look();
      t.expect(v.vis === 'visible' && (await at(v.p)) === 'launch', 'on the serve the button is there: ' + JSON.stringify(v));
      const spot = v.p;
      const cdp = await t.page.context().newCDPSession(t.page);
      const touch = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [{ x: spot[0], y: spot[1], id: 3 }] : [] });
      const right = () => t.page.evaluate(() => { const g = window.__game; g.step(16); const s = g.getState(); return { held: s.physics.flippers.find((f) => f.side === 'R').held, pull: s.physics.plunger.holding }; });
      for (const kind of ['multiball', 'save']) {
        await still(t);
        await t.page.evaluate((k) => {
          const g = window.__game;
          if (k === 'multiball') g.act('multiball', 'arlington');
          else { const s = g.getState(); g.setState({ ball: { saveUntil: s.t + 60 } }); g.act('switch', 'shooterLane', 'drain'); }
          for (let i = 0; i < 400 && !g.getState().physics.balls.some((q) => !q.held && q.x > 480 && q.y < 150); i++) g.step(1);
        }, kind);
        v = await look();
        t.expect(v.lane, kind + ': a ball is in the lane: ' + JSON.stringify(v));
        t.equal(v.vis, 'hidden', kind + ': Launch');
        t.equal(await at(spot), 'table', kind + ': the spot belongs to');
        await touch('touchStart');
        let f = await right();
        t.expect(f.held && !f.pull, kind + ': the thumb flips the right flipper: ' + JSON.stringify(f));
        await touch('touchEnd');
        f = await right();
        t.expect(!f.held, kind + ': and lets it down');
        await shot(t, 'w5-s3-01-feed-' + kind);
      }
    },
  },
  // ---------------------------------------------------------------------------------------------- the phone header
  {
    name: 'W5-S3-01 on a phone in portrait the score is always on the plate and the status line says save, mode, multiball or wins at the same time',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await still(t);
      const g = (fn, a) => t.page.evaluate(fn, a);
      const read = async () => { await t.game('step', 1); return header(t); };
      await g(() => window.__game.setState({ player: { score: 123450 } }));
      let h = await read();
      t.expect((await t.state()).dmd.text, 'a callout is up');
      t.equal(h.score.text, '123,450', 'the score under a callout');
      t.equal(h.pill.text, 'Wins 0/4 · Mountain Tower 0/3 · Next Soak', 'the plain line');
      t.expect(h.score.shown && h.pill.shown, 'both are on screen');
      await t.page.waitForFunction(() => !window.__game.getState().dmd.text, null, { timeout: 20000 });
      h = await read();
      t.equal(h.score.text, '123,450', 'and with no callout up');
      await t.game('step', 1200);
      await g(() => { const s = window.__game.getState(); window.__game.setState({ ball: { saveUntil: s.t + 12 }, features: { modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 0, 0, 0, 0, 0], towerLevel: 2 } }); });
      h = await read();
      t.equal(h.pill.text, 'SAVE 12s · Wins 1/4 · Next Derby', 'the save does not take the wins off the line, nor the next mode (W6-S2-04: the tower count makes way while the save runs)');
      t.expect(/^[0-9,]+$/.test(h.score.text), 'nor the score off the plate: ' + h.score.text);
      await t.game('act', 'mode', 2);
      h = await read();
      t.expect(/^SAVE 12s · Raid! 1967 · 0\/3 · [0-9]+s$/.test(h.pill.text), 'the mode with its clock, after the save: ' + h.pill.text);
      t.expect((await t.state()).dmd.text && /^[0-9,]+$/.test(h.score.text), 'under the mode\'s own callout, with the score');
      await t.game('act', 'multiball', 'arlington');
      h = await read();
      t.expect(/^SAVE [0-9]+s · Raid! 1967 · 0\/3 · [0-9]+s · Arlington$/.test(h.pill.text), 'and the multiball with the mode: ' + h.pill.text);
      await shot(t, 'w5-s3-01-status-stacked');
      await t.game('act', 'endMode', false);
      await g(() => window.__game.setState({ ball: { saveUntil: 0 } }));
      h = await read();
      t.equal(h.pill.text, 'Arlington Multiball · Ramp JP lit', 'a multiball alone has its whole name and live ramp jackpot status (W5-S3-05)');
      await still(t);
      for (const [f, want] of [[{ ebLit: true }, 'Extra Ball'], [{ grandSoakLit: true }, 'Grand Soak'], [{ wizardLit: true }, 'Valley'], [{ wizardLit: false, grandSoakLit: false, ebLit: false, nextMode: 1 }, 'Derby']]) {
        await g((x) => window.__game.setState({ features: x }), f);
        h = await read();
        t.expect(h.pill.text.endsWith('· Next ' + want), `what the Vapors serves next, ${want}: ${h.pill.text}`);
      }
      await t.game('act', 'mode', 1);
      h = await read();
      t.expect(/^Derby · [0-9]+% · (1st|2nd|3rd|4th) · [0-9]+s$/.test(h.pill.text), 'the Derby counts in percent (W6-S2-05: and says its place): ' + h.pill.text);
      await t.game('scene', 'title');
      await t.waitFrames(4);
      h = await header(t);
      t.expect(h.pill.text === '' && h.score.text === '' && !h.pill.shown && !h.score.shown, 'the demo shows neither');
    },
  },
  {
    name: 'W5-S3-01 the phone header cuts nothing off at any text size, overlaps nothing and keeps the table the same size whatever it says',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      let smallest = 99;
      for (const [w, hh] of [[320, 568], [360, 640], [390, 844], [430, 932], [820, 1180]]) {
        await t.page.setViewportSize({ width: w, height: hh });
        for (const scale of [1, 1.15, 1.3]) {
          const at = `${w}x${hh} ${scale * 100}%`;
          await t.game('scene', 'title');
          await t.page.evaluate((s) => window.__game.applySettings({ textScale: s, tipsSeen: true }), scale);
          await t.waitFrames(3);
          const demo = (await header(t)).table;
          await still(t);
          for (const [what, set] of [
            ['plain', () => window.__game.setState({ player: { score: 0 } })],
            ['long', () => window.__game.setState({ player: { score: 123456789 }, features: { wizardLit: false, grandSoakLit: true, towerLevel: 3 } })],
            ['save, next', () => { const g = window.__game; g.setState({ player: { score: 1234567890 }, ball: { saveUntil: g.getState().t + 20 }, features: { ebLit: true, grandSoakLit: false } }); }],   // W6-S2-04: the save keeps the next mode
            ['save, mode', () => { const g = window.__game; g.setState({ player: { score: 1234567890 }, ball: { saveUntil: g.getState().t + 20 } }); g.act('mode', 2); }],
            ['save, mode, multiball', () => window.__game.act('multiball', 'soak')],
          ]) {
            await t.page.evaluate(set);
            await t.game('step', 1);
            const h = await header(t), say = `${at}, ${what}: `;
            t.expect(h.score.shown && !h.score.cut && h.score.lines === 1, say + 'the score is whole: ' + JSON.stringify(h.score));
            t.expect(h.pill.shown && !h.pill.cut && h.pill.lines === 1 && h.pill.overflow !== 'ellipsis', say + 'the status line is whole, on one line: ' + JSON.stringify(h.pill));
            smallest = Math.min(smallest, h.pill.px, h.score.px);
            t.expect(h.pill.px >= 11 && h.score.px >= 11, say + `the text stays at 11 px or more: ${h.pill.px}, ${h.score.px}`);
            for (const k of ['dmd', 'menu', 'mute', 'rs', 'grid', 'table']) t.expect(!overlap(h.rp, h[k]), `${say}the line is clear of ${k}: ` + JSON.stringify([h.rp, h[k]]));
            t.expect(h.rp.t >= h.dmd.b + 5, say + 'and of the display\'s gold rim: ' + (h.rp.t - h.dmd.b));
            t.expect(!overlap(h.rs, h.grid) && h.rp.r <= h.vw && h.grid.r <= h.vw && h.over <= 0, say + 'and nothing runs off or into the pips');
            t.expect(h.grid.l >= 0 && !overlap(h.grid, h.menu) && !overlap(h.grid, h.mute) && h.ini >= 10, say + `the pips are on screen, clear of Menu and the speaker, initials ${h.ini} px (W6-S5-05)`);
            if (what === 'save, mode') { const arch = await archLine(t); t.expect(!covers(h.rs, arch) && !covers(h.grid, arch), `${say}the row over the top of the table stays off the field (${Math.round(h.rs.b)} and ${Math.round(Math.min(...arch.map((q) => q[1])))})`); }
            t.expect(Math.abs(h.table.t - demo.t) < 0.5 && Math.abs(h.table.h - demo.h) < 0.5, `${say}the table is where it was in the demo: ${h.table.t} / ${demo.t}`);
          }
          if (scale === 1.3) await shot(t, `w5-s3-01-header-${w}`);
        }
      }
      t.log('smallest header text (px):', smallest);
      // and in the flat view
      await t.game('act', 'tier', '2d');
      for (const [w, hh] of [[320, 568], [390, 844], [820, 1180]]) {
        await t.page.setViewportSize({ width: w, height: hh });
        await refitted(t, w, hh);
        await still(t);
        await t.page.evaluate(() => { const g = window.__game; g.setState({ player: { score: 1234567890 } }); g.step(1); });
        const h = await header(t), arch = await archLine(t);
        t.equal((await t.state()).view, '2d', 'the flat view');
        t.expect(!covers(h.rs, arch) && !covers(h.grid, arch), `${w} flat: the row stays off the field (${Math.round(h.rs.b)} and ${Math.round(Math.min(...arch.map((q) => q[1])))})`);
      }
      // the text size changed in the middle of a game, from the pause menu: the lines and the table's picture follow at once
      await t.page.setViewportSize({ width: 320, height: 568 });
      await t.page.evaluate(() => window.__game.applySettings({ textScale: 1 }));
      await still(t);
      await t.page.evaluate(() => { const g = window.__game; g.setState({ player: { score: 1234567890 }, ball: { saveUntil: g.getState().t + 20 } }); g.act('mode', 2); g.act('multiball', 'soak'); g.step(1); });
      for (const scale of [1.3, 1]) {
        await t.page.evaluate((k) => window.__game.applySettings({ textScale: k }), scale);
        const h = await header(t), c = await t.page.evaluate(() => { const e = document.querySelector('#c2d'), b = e.getBoundingClientRect(); return (e.height / e.width) / (b.height / b.width); });
        t.expect(!h.score.cut && !h.pill.cut, `${scale}: nothing cut off: ` + JSON.stringify([h.score, h.pill]));
        t.expect(Math.abs(c - 1) < 0.005, `${scale}: the table is not stretched: ${c}`);
      }
      await t.page.evaluate(() => window.__game.applySettings({ textScale: 1 }));
      await t.page.setViewportSize({ width: 390, height: 844 });
    },
  },
  {
    name: 'W5-S3-01 the phone header lets touches through to the table under its last row, and Menu and the speaker still press',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await still(t);
      const v = await t.page.evaluate(() => {
        const tb = document.querySelector('#table').getBoundingClientRect(), at = (x, y) => { const e = document.elementFromPoint(x, y); return e.closest('#b-menu, #b-mute, #table, #side')?.id; }, mid = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
        return { left: at(tb.left + 30, tb.top + 4), score: at(mid('#score')[0], tb.top + 4), right: at(tb.right - 30, tb.top + 4), menu: at(...mid('#b-menu')), mute: at(...mid('#b-mute')) };
      });
      t.equal(Object.values(v).join(), 'table,table,table,b-menu,b-mute', JSON.stringify(v));
    },
  },
  {
    name: 'W5-S3-01 the first-game tip and the goal toast stay under the header at 130% text',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await t.page.evaluate(() => window.__game.applySettings({ textScale: 1.3 }));
      const v = await t.page.evaluate(() => { const tt = document.querySelector('#table').getBoundingClientRect().top; return { coach: tt + parseFloat(getComputedStyle(document.querySelector('#coach')).top), toast: tt + parseFloat(getComputedStyle(document.querySelector('#toast')).top), side: document.querySelector('#side').getBoundingClientRect().bottom, grid: document.querySelector('#modegrid').getBoundingClientRect().bottom }; });
      t.expect(v.coach >= v.side - 1 && v.toast >= v.side - 1, 'both start below it: ' + JSON.stringify(v));
      await t.page.evaluate(() => window.__game.applySettings({ textScale: 1 }));
    },
  },
  {
    name: 'W5-S3-01 beside the table the score and mode line read as they did',
    viewports: ['desktop'],
    async run(t) {
      await t.waitIdle(30000);
      await still(t);
      await t.page.evaluate(() => { const g = window.__game; g.step(1200); });
      const read = () => t.page.evaluate(() => { const s = document.querySelector('#score'), m = document.querySelector('#modeline'); return [s.classList.contains('on') ? s.textContent : '', m.textContent, m.style.fontSize, s.style.fontSize]; });
      await t.page.waitForFunction(() => !window.__game.getState().dmd.text, null, { timeout: 20000 });
      await t.page.evaluate(() => { const g = window.__game; g.setState({ ball: { saveUntil: g.getState().t + 12 } }); g.step(1); });
      let v = await read();
      t.equal(v.join('|'), '|Wins 0/4 · Mountain Tower 0/3 · SAVE 12s||', 'no callout: the display has the score (#score fades out via .on per W5-S3-04 while holding reserved .score-line height)');
      await t.page.evaluate(() => { const g = window.__game; g.setState({ player: { score: 4321 } }); g.act('mode', 2); g.step(1); });
      v = await read();
      t.expect(v[0] === '4,321' && /^Raid! 1967 · 0\/3 · [0-9]+s · SAVE 12s$/.test(v[1]) && !v[2] && !v[3], 'under a callout the score is beside the ball, and the line is the long one: ' + v.join('|'));
    },
  },
  // ---------------------------------------------------------------------------------------------- the notch
  {
    name: 'W5-S3-01 the wins bar under the modes fills as modes are won, and its notch marks the win that lights the extra ball',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.waitIdle(30000);
      await still(t);
      const read = async (set) => {
        await t.page.evaluate((s) => window.__game.setState(s), set);
        await t.game('step', 1);
        return t.page.evaluate(() => {
          const e = document.querySelector('#modegrid'), b = getComputedStyle(e, '::before'), a = getComputedStyle(e, '::after'), r = e.getBoundingClientRect();
          return { wins: +e.style.getPropertyValue('--wins'), eb: +e.style.getPropertyValue('--eb'), done: e.classList.contains('eb-done'), label: e.getAttribute('aria-label'), bar: b.content !== 'none' && b.display !== 'none' && parseFloat(b.width), at: parseFloat(a.left) / r.width, fill: a.backgroundColor, size: parseFloat(a.width), items: e.children.length, low: Math.max(...[...e.children].map((li) => li.getBoundingClientRect().bottom)), barTop: r.bottom - parseFloat(b.bottom) - parseFloat(b.height) };
        });
      };
      let v = await read({ features: { modesWon: [0, 0, 0, 0, 0, 0] } });
      t.equal(v.items, 6, 'the list still holds the six modes');
      t.expect(v.bar > 60 && v.size >= 6 && Math.abs(v.at - 0.5) < 0.02, 'the bar is drawn, with the notch at 2 of 4: ' + JSON.stringify(v));
      t.expect(v.barTop >= v.low - 0.5, 'under the modes, not over them: ' + JSON.stringify([v.barTop, v.low]));
      t.expect(v.wins === 0 && !v.done && v.label === 'Modes: 0 of 4 wins, extra ball at 2', 'no win yet: ' + JSON.stringify(v));
      const hollow = v.fill;
      v = await read({ features: { modesWon: [1, 0, 0, 0, 0, 0] } });
      t.expect(v.wins === 0.25 && !v.done && v.label === 'Modes: 1 of 4 wins, extra ball at 2', 'one win: ' + JSON.stringify(v));
      // the rules' own second win
      await t.game('act', 'mode', 1); await t.game('act', 'endMode', true);
      v = await read({});
      t.expect((await t.state()).features.ebLitByModes, 'the second win lights the extra ball');
      t.expect(v.wins === 0.5 && v.done && v.fill !== hollow && v.label === 'Modes: 2 of 4 wins', 'and the notch is filled: ' + JSON.stringify(v));
      await shot(t, 'w5-s3-01-notch');
      v = await read({ features: { modesWon: [0, 0, 0, 0, 0, 0] } });   // after Valley the wins start again, and the modes do not light a second extra ball
      t.expect(v.wins === 0 && v.done, 'a new round does not promise it again: ' + JSON.stringify(v));
      v = await read({ features: { ebLitByModes: false }, player: { eb: 2 } });
      t.expect(v.done, 'nor does a game that has had its two extra balls');
      v = await read({ player: { eb: 1 } });
      t.expect(!v.done, 'one extra ball leaves it open');
    },
  },
];
