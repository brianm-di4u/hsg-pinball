// Pipeline wave 3, follow-up batch W3-B23-hotfix (ruling 54, both wave-3 verifiers).
// (1) CD-WF3-03 / ruling 52: once the fonts are ready the flat table repaints its lettering into the canvas it already has (82e0b70 made a new one).
// (2) Ruling 51a: since dd8352e the first-game tip sits inside #table, so a press on its Skip button also reached the table's input: in the top 28%
//     it nudged (desktop S4-02's 73% was that nudge's camera shake in its 'before' frame), and on a phone the touch's preventDefault ate the click.
// (3) Ruling 26 for W5-S5-04: how long the upper-table nudge strip and the <=60 ms same-side chord can refuse a flip, on touch and with a mouse.
// (4) Help says in plain words that a tap or click in the top part of the table nudges (CD-WF5-03) and that repeated nudges earn tilt warnings.

// The flat table's lettering canvases are the canvases ensureLabels (view2d.js) asks paintLabels for; `document.fonts.ready` is held back until the test
// lets it go, and every fillText is counted per canvas, so a repaint is seen as more text painted into a canvas that was there before.
const holdFonts = () => {
  if (!localStorage.getItem('hsg-pinball:settings')) localStorage.setItem('hsg-pinball:settings', JSON.stringify({ v: 1, tier: '2d', motion: 'reduced' }));
  const make = document.createElement.bind(document), made = (window.__made = []);
  document.createElement = (n, ...a) => { const e = make(n, ...a); if (/^canvas$/i.test(n)) made.push({ el: e, flat: /ensureLabels/.test(new Error().stack || '') }); return e; };
  let go; const ready = new Promise((r) => { go = r; });
  window.__fontsGo = () => go(document.fonts);
  Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => ready });
  const fill = CanvasRenderingContext2D.prototype.fillText, painted = (window.__painted = new Map());
  CanvasRenderingContext2D.prototype.fillText = function (...a) { painted.set(this.canvas, (painted.get(this.canvas) || 0) + 1); return fill.apply(this, a); };
};
const flatLettering = (t) => t.page.evaluate(() => window.__made.filter((m) => m.flat).map((m) => ({ w: m.el.width, h: m.el.height, painted: window.__painted.get(m.el) || 0 })));

// ------------------------------------------------------------------------------------------------- (3) ruling 26 for W5-S5-04 (c8b9781)
// Two rules of W5-S5-04 refuse a flip: a press in the top 28% of the table nudges instead (CD-WF5-03, touch and mouse), and a second finger on the same
// half within 60 ms of the first lets go of that flipper and nudges (CD-WF4-02). Before c8b9781 every press on a half held its flipper. Here random presses
// go through createInput on a stand-in table: a press asks for the flipper of its half, and is refused while a finger (or the mouse) is down on that half
// and that flipper is not held. The rules promise a refusal never outlives its own presses: a fresh press on the lower table (no other finger on that half
// landed in the 60 ms before it) flips at once, whatever is held, and a press in the strip never flips.
const STRIP = 0.28, CHORD_MS = 60;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** createInput on a fake W x H table (window and document stand-ins only while it is made). */
function rigInput(createInput, W, H) {
  const had = { window: globalThis.window, document: globalThis.document }, quiet = { addEventListener() {}, removeEventListener() {} };
  globalThis.window = quiet; globalThis.document = { ...quiet, hidden: false };
  const L = {}, held = { flipL: false, flipR: false }, count = { nudge: 0, flipDown: 0 };
  const target = { addEventListener: (ty, f) => { (L[ty] ||= []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), setPointerCapture() {} };
  try {
    createInput(target, { touchActive: () => true, wingsActive: () => false, action(a, down) { if (a in held) { if (down && !held[a]) count.flipDown++; held[a] = down; } else if (down && a.startsWith('nudge')) count.nudge++; } }, []);
  } finally {
    if (had.window === undefined) delete globalThis.window; else globalThis.window = had.window;
    if (had.document === undefined) delete globalThis.document; else globalThis.document = had.document;
  }
  const fire = (ty, e) => { for (const f of L[ty] || []) f({ currentTarget: target, target, preventDefault() {}, ...e }); };
  const touch = (ty, id, x, y, ts) => fire(ty, { changedTouches: [{ identifier: id, clientX: x, clientY: y }], timeStamp: ts });
  const mouse = (ty, x, y, ts) => fire(ty, { pointerType: 'mouse', pointerId: 1, button: 0, clientX: x, clientY: y, timeStamp: ts });
  return { held, count, touch, mouse };
}
/**
 * Random presses for `seconds`: they land `gap` ms apart on average (exponential, so some land together), anywhere on a W x H table, held 20..holdMax ms;
 * touch: up to `fingers` at once; mouse: one press at a time. Returns the refusals: total and longest, by cause ('strip': every press down on that half is in
 * the strip; 'chord': one is lower down), and the presses that broke a promise (lateFresh: a fresh lower press that did not flip at once; stripFlips).
 */
function pressRefusals(createInput, { seed = 1, seconds = 600, mouse = false, W = 400, H = 800, fingers = 3, gap = 300, holdMax = 1500 } = {}) {
  const r = rng(seed), io = rigInput(createInput, W, H), { held } = io, ev = [], ups = [];
  let t = 100, id = 0, mouseFree = 0;
  while (t < seconds * 1000) {
    t += -Math.log(1 - r()) * gap;
    const x = r() * W, y = r() * H, hold = 20 + r() * (holdMax - 20);
    if (mouse) { if (t < mouseFree) continue; mouseFree = t + hold + 1; } else if (ups.filter((u) => u > t).length >= fingers) continue;
    ups.push(t + hold);
    const p = { id: ++id, x, y, at: t, side: x < W / 2 ? 'flipL' : 'flipR', strip: y / H < STRIP };
    ev.push({ t, down: true, p }, { t: t + hold, down: false, p });
  }
  ev.sort((a, b) => a.t - b.t || (a.down ? 1 : 0) - (b.down ? 1 : 0));
  const on = new Set(), runs = { strip: [], chord: [] }, open = { flipL: null, flipR: null };
  const st = { presses: 0, strip: 0, chords: 0, stripFlips: 0, lateFresh: 0, downMs: 0, refusedMs: { strip: 0, chord: 0 } };
  let last = ev.length ? ev[0].t : 0;
  const account = (now) => {
    for (const s of ['flipL', 'flipR']) {
      const mine = [...on].filter((p) => p.side === s);
      if (mine.length) st.downMs += now - last;
      if (mine.length && !held[s]) {
        const cause = mine.some((p) => !p.strip) ? 'chord' : 'strip';
        if (!open[s]) open[s] = { from: last, cause }; else if (cause === 'chord') open[s].cause = 'chord';
        st.refusedMs[cause] += now - last;
      } else if (open[s]) { runs[open[s].cause].push(last - open[s].from); open[s] = null; }
    }
    last = now;
  };
  for (const e of ev) {
    account(e.t);
    const p = e.p;
    if (e.down) {
      const fresh = !p.strip && ![...on].some((q) => q.side === p.side && !q.strip && p.at - q.at <= CHORD_MS), was = held[p.side];
      on.add(p); st.presses++; if (p.strip) st.strip++; else if (!fresh) st.chords++;
      if (mouse) io.mouse('pointerdown', p.x, p.y, e.t); else io.touch('touchstart', p.id, p.x, p.y, e.t);
      if (fresh && !held[p.side]) st.lateFresh++;
      if (p.strip && !was && held[p.side]) st.stripFlips++;
    } else {
      on.delete(p);
      if (mouse) io.mouse('pointerup', p.x, p.y, e.t); else io.touch('touchend', p.id, p.x, p.y, e.t);
    }
  }
  account(last);
  for (const s of ['flipL', 'flipR']) if (open[s]) runs[open[s].cause].push(last - open[s].from);
  const top = (a) => Math.round(a.length ? Math.max(...a) : 0);
  return {
    presses: st.presses, stripPresses: st.strip, chordPresses: st.chords, nudges: io.count.nudge, stripFlips: st.stripFlips, lateFresh: st.lateFresh,
    downS: +(st.downMs / 1000).toFixed(1), refusedS: { strip: +(st.refusedMs.strip / 1000).toFixed(1), chord: +(st.refusedMs.chord / 1000).toFixed(1) },
    longestMs: { strip: top(runs.strip), chord: top(runs.chord) }, runs: { strip: runs.strip.length, chord: runs.chord.length },
  };
}

export const tests = [
  {
    name: 'W5-S2-02 / CD-WF3-03 (ruling 52) when the fonts are ready the flat table paints its lettering again, in Rokkitt, into the one lettering canvas it has: never a second one',
    initScript: holdFonts,
    async run(t) {
      await t.waitIdle(30000);
      await t.page.waitForFunction(() => window.__game.art2d(), null, { timeout: 15000 });
      t.equal((await t.state()).view, '2d', 'the flat table');
      await t.page.waitForFunction(() => window.__made.some((m) => m.flat && (window.__painted.get(m.el) || 0) > 0), null, { timeout: 15000 });
      const before = await flatLettering(t);
      t.equal(before.length, 1, 'the flat table has one lettering canvas before the fonts are ready: ' + JSON.stringify(before));
      await t.page.evaluate(() => window.__fontsGo());
      await t.game('newGame', { balls: 3, seed: 5 });
      const again = await t.page.waitForFunction((n) => { const m = window.__made.find((q) => q.flat); return (window.__painted.get(m.el) || 0) > n; }, before[0].painted, { timeout: 15000 }).then(() => true, () => false);
      await t.waitFrames(10);
      const after = await flatLettering(t);
      t.expect(again, 'its lettering is painted again once the fonts are ready (W5-S2-02), into the canvas it had: ' + JSON.stringify(after));
      t.equal(after.length, 1, 'and no other lettering canvas is made for it (CD-WF3-03): ' + JSON.stringify(after));
      const labels = (await t.game('labelInfo')).length;
      t.expect(labels > 20 && after[0].painted - before[0].painted >= labels, `the whole lettering, not a part of it: ${before[0].painted} then ${after[0].painted} texts painted, ${labels} labels`);
    },
  },
  {
    name: 'W5-S3-02 (ruling 51a) Skip tips sits in the apron or side rail and is only a button: a click (desktop) or a tap (phone) skips the tips and neither nudges nor flips, and the table and side column stay put',
    async run(t) {
      await t.page.evaluate(() => ['settings', 'scores', 'resume', 'stats', 'daily'].forEach((k) => localStorage.removeItem('hsg-pinball:' + k)));
      await t.reload(); await t.waitIdle(30000);
      await t.game('newGame', { balls: 3, seed: 7 }); await t.game('pause'); await t.game('step', 30);
      await t.page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      const where = await t.page.evaluate(() => { const b = document.getElementById('coach-skip').getBoundingClientRect(), tb = document.getElementById('table').getBoundingClientRect(); return { inTable: document.getElementById('table').contains(document.getElementById('coach')), relY: (b.top + b.height / 2 - tb.top) / tb.height }; });
      t.equal(where.inTable, t.viewport === 'mobile', 'only the portrait apron is inside #table');
      t.equal(await t.page.locator('#coach').evaluate(c => c.parentNode.id), t.viewport === 'mobile' ? 'table' : 'side', 'Skip belongs to the correct input surface');
      t.log(`Skip tips stands at ${(100 * where.relY).toFixed(0)}% of the table's height (the nudge strip is its top 28%)`);
      const layout = () => t.page.evaluate(() => ['#table', '#gl', '#c2d', '#side'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100); }));
      const s0 = await t.state(), l0 = await layout();
      if (t.viewport === 'mobile') await t.page.tap('#coach-skip'); else await t.page.click('#coach-skip');
      const skipped = await t.page.waitForFunction(() => { const c = window.__game.coach(); return !c.shown && c.seen; }, null, { timeout: 3000 }).then(() => true, () => false);
      const s1 = await t.state(), inp = await t.game('inputInfo');
      t.expect(skipped, 'the ' + (t.viewport === 'mobile' ? 'tap' : 'click') + ' skips the tips: ' + JSON.stringify(await t.game('coach')));
      t.equal([s1.player.bob, s1.player.warnings], [s0.player.bob, s0.player.warnings], 'it does not nudge the table (bob, tilt warnings)');
      t.equal(s1.ball.skillLane, s0.ball.skillLane, 'nor flip (a flip moves the lit skill lane)');
      t.equal([inp.touches, inp.mice], [0, 0], 'and leaves no touch or mouse press held');
      await t.game('step', 30); await t.waitFrames(4);
      const s2 = await t.state();
      t.expect(s2.physics.flippers.every((f) => !f.held), 'no flipper is up');
      t.equal(await layout(), l0, 'the table, its canvases and the side column keep their place and size');
    },
  },
  {
    name: 'W5-S5-04 (ruling 26) how long a flip is refused, press by press: a fresh press flips at once; the strip and a <=60 ms chord refuse only while their own fingers are down',
    node: true,
    async run(t) {
      const { createInput } = await import('../src/js/ui/input.js');
      const W = 400, H = 800, low = 600, top = 100;
      let io = rigInput(createInput, W, H);
      io.touch('touchstart', 1, 100, low, 0);
      t.equal([io.held.flipL, io.count.flipDown], [true, 1], 'a finger on the lower left flips at once (0 ms)');
      io.touch('touchstart', 2, 120, low, 61);
      t.equal([io.held.flipL, io.count.flipDown, io.count.nudge], [true, 1, 0], 'a second left finger 61 ms later keeps the flip and does not flip again');
      io = rigInput(createInput, W, H);
      io.touch('touchstart', 1, 100, low, 0); io.touch('touchstart', 2, 120, low, 40);
      t.equal([io.held.flipL, io.count.nudge], [false, 1], 'a second left finger 40 ms later lets go of the flipper and nudges (CD-WF4-02)');
      io.touch('touchstart', 3, 140, low, 400);
      t.equal(io.held.flipL, true, 'the refusal ends with the next press: a third left finger 360 ms later flips at once, the chord still held');
      io.touch('touchend', 3, 140, low, 450); io.touch('touchend', 1, 100, low, 500); io.touch('touchend', 2, 120, low, 520);
      io.touch('touchstart', 4, 100, low, 600);
      t.equal(io.held.flipL, true, 'and once the chord is lifted the next press flips at once');
      io = rigInput(createInput, W, H);
      io.touch('touchstart', 1, 100, top, 0);
      t.equal([io.held.flipL, io.count.nudge], [false, 1], 'a tap in the top 28% nudges and does not flip (CD-WF5-03)');
      io.touch('touchstart', 2, 100, low, 300);
      t.equal(io.held.flipL, true, 'a lower press while the strip finger is still down flips at once');
      io = rigInput(createInput, W, H);
      io.mouse('pointerdown', 100, top, 0);
      t.equal([io.held.flipL, io.count.nudge], [false, 1], 'a click in the top 28% nudges and does not flip');
      io.mouse('pointerup', 100, top, 900); io.mouse('pointerdown', 300, low, 901);
      t.equal(io.held.flipR, true, 'the next click on the lower table flips at once');
      io.mouse('pointerup', 300, low, 1000);
      t.equal(io.held.flipR, false, 'and lets go with the button');
    },
  },
  {
    name: 'W5-S5-04 (ruling 26) under random presses no fresh press waits, no strip press flips, and a mouse is refused no longer than its own click in the strip',
    node: true,
    async run(t) {
      const { createInput } = await import('../src/js/ui/input.js');
      const holdMax = 1500;
      for (const seed of [1, 2, 3]) {
        const touch = pressRefusals(createInput, { seed, seconds: 1800, holdMax }), mouse = pressRefusals(createInput, { seed, seconds: 1800, mouse: true, holdMax });
        t.log(`seed ${seed} touch ${JSON.stringify(touch)}`);
        t.log(`seed ${seed} mouse ${JSON.stringify(mouse)}`);
        t.equal([touch.lateFresh, touch.stripFlips], [0, 0], `seed ${seed}, touch: every fresh lower press of ${touch.presses} flipped at once, and none of ${touch.stripPresses} strip presses flipped`);
        t.expect(touch.chordPresses > 50 && touch.runs.chord > 50 && touch.runs.strip > 500, `seed ${seed}: the stream holds chords (${touch.chordPresses}) and strip presses (${touch.stripPresses}) to refuse`);
        t.equal([mouse.lateFresh, mouse.stripFlips, mouse.longestMs.chord], [0, 0, 0], `seed ${seed}, mouse: every lower click flipped at once and no strip click did`);
        t.expect(mouse.longestMs.strip > 0 && mouse.longestMs.strip <= holdMax, `seed ${seed}, mouse: the longest refusal (${mouse.longestMs.strip} ms) is one click in the strip, held at most ${holdMax} ms`);
      }
    },
  },
  {
    name: 'W5-S5-04 / CD-WF5-03 Help says that a tap or click in the top part of the table nudges, and that repeated nudges earn tilt warnings; so does the table screen-reader help',
    async run(t) {
      await t.waitIdle(30000);
      await t.game('scene', 'help');
      await t.page.waitForSelector('#hp-a');
      const rows = await t.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#hp-a > table.keys > tbody > tr')].map((r) => [r.querySelector('th').textContent, r.querySelector('td').textContent])));   // the first table: touch rows on a phone
      const mouseRow = await t.page.evaluate(() => { const r = [...document.querySelectorAll('#hp-a tr')].find((q) => q.querySelector('th') && q.querySelector('th').textContent === 'Mouse'); return r ? r.querySelector('td').textContent : null; });
      t.expect(/click in the top part of the table .*nudges/.test(mouseRow) && /repeated nudges earn tilt warnings/.test(mouseRow), 'the Mouse line: ' + mouseRow);
      if (t.viewport === 'mobile') t.expect(/^Tap the top part of the table/.test(rows.Nudge || '') && /Repeated nudges earn tilt warnings/.test(rows.Nudge || ''), 'the touch Nudge line: ' + rows.Nudge);
      const sr = await t.page.evaluate(() => document.getElementById('table-help').textContent);
      t.expect(/tap or click in the top part of the table nudges, and repeated nudges earn tilt warnings/.test(sr) && /lower left or right half of the table to flip/.test(sr), 'the table screen-reader help: ' + sr);
      if (t.viewport === 'mobile') await t.page.click('#h-kb-wrap > summary');
      await t.page.evaluate(() => { const m = [...document.querySelectorAll('#hp-a th')].find((q) => q.textContent === 'Mouse'); if (m) m.scrollIntoView({ block: 'center' }); });
      await t.shot('w3-b23-help-nudge');
      t.expect(!/top strip/.test(await t.page.evaluate(() => document.getElementById('hp-a').textContent)), 'no Help line still speaks of a "top strip" the player cannot see');
    },
  },
];
