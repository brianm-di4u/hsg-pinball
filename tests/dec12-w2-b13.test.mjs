// Pipeline dec12 Wave 2, Batch W2-B13 (WF-2 visual_hierarchy):
// - W2-P-N01 (CD-WF2-12): Landscape tips keep the 6-mode bank, live status line, score, controls,
//   and painted backglass visible and unobstructed across 844x390, 568x320, and 863x256
//   (tips on/off, Android edge guards, safe areas, 100/115/130% text, High and flat),
//   with >=44x44 buttons inside safe bounds, zero camera refit on tip changes, >=4.5:1 text contrast,
//   and clean pause/rotate/resume and Skip with zero stuck inputs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoach, CONTEXT_TIPS, contextTipText, tipText } from '../src/js/ui/coach.js';

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = process.env.W2_B13_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function setEnv(page, cdp, { width, height, textScale = 1, android = false, insets = { top: 0, bottom: 0, left: 0, right: 0 } }) {
  const prev = page.viewportSize();
  const sameSize = prev && prev.width === width && prev.height === height;
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.evaluate(({ ts, and, ins }) => {
    const de = document.documentElement;
    de.classList.toggle('android', !!and);
    de.classList.toggle('large-type', ts > 1.05);
    de.style.setProperty('--text-scale', String(ts));
    de.style.setProperty('--sat', ins.top + 'px');
    de.style.setProperty('--sab', ins.bottom + 'px');
    de.style.setProperty('--sal', ins.left + 'px');
    de.style.setProperty('--sar', ins.right + 'px');
  }, { ts: textScale, and: android, ins: insets });
  if (!sameSize) await page.setViewportSize({ width, height });
  else await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], { timeout: 10000 });
  await page.waitForFunction(() => {
    const c = document.querySelector('#c2d'), r = document.querySelector('#table').getBoundingClientRect();
    return c && r.width > 0 && r.height > 0 && Math.abs((c.height / c.width) / (r.height / r.width) - 1) < 0.02;
  }, null, { timeout: 10000 });
}

// Inspect all landscape HUD/table/control boxes, text overflow, safe bounds, hit-testing, and WCAG contrast.
const inspectLandscape = (opts) => {
  const { insets = { top: 0, bottom: 0, left: 0, right: 0 }, expectCoach = false, expectScore = false, expectModeSub = null, expectToast = false, overrideCoachText = null } = opts || {};
  const $ = (q) => document.querySelector(q);
  const ctEl = $('#coach-text');
  const prevCoachText = ctEl ? ctEl.textContent : null;
  if (overrideCoachText && ctEl && $('#coach') && !$('#coach').hidden) ctEl.textContent = overrideCoachText;

  const vw = window.innerWidth, vh = window.innerHeight;
  const edge = document.documentElement.classList.contains('android') ? 32 : 0;
  const safeL = Math.max(insets.left || 0, edge);
  const safeR = Math.max(insets.right || 0, edge);
  const safeT = insets.top || 0;
  const safeB = insets.bottom || 0;

  const rectOf = (el) => {
    if (!el || el.hidden || el.closest('[hidden]')) return null;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0.5 || r.height <= 0.5) return null;
    return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
  };
  const meets = (a, b) => !!a && !!b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

  const parseRGBA = (str) => {
    if (!str || str === 'transparent') return [0, 0, 0, 0];
    const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
    if (!m) return [0, 0, 0, 0];
    return [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]];
  };
  const blend = (fg, bg) => {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  };
  const effectiveBg = (el) => {
    const layers = [];
    for (let p = el; p && p !== document; p = p.parentElement) {
      const cs = getComputedStyle(p);
      let c = parseRGBA(cs.backgroundColor);
      if (c[3] === 0 && cs.backgroundImage && cs.backgroundImage.includes('gradient')) {
        const ms = [...cs.backgroundImage.matchAll(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/g)];
        if (ms.length) {
          const avg = [0, 0, 0, 0];
          for (const g of ms) { avg[0] += +g[1]; avg[1] += +g[2]; avg[2] += +g[3]; avg[3] += g[4] == null ? 1 : +g[4]; }
          c = avg.map((v) => v / ms.length);
        }
      }
      if (c[3] > 0) layers.push(c);
    }
    let acc = [11, 10, 18, 1];
    for (let i = layers.length - 1; i >= 0; i--) acc = blend(layers[i], acc);
    return acc;
  };
  const relLum = ([r, g, b]) => {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastOf = (el) => {
    if (!el) return null;
    const fg = parseRGBA(getComputedStyle(el).color);
    const bg = effectiveBg(el);
    const fgEff = fg[3] < 1 ? blend(fg, bg) : fg;
    const l1 = relLum(fgEff), l2 = relLum(bg);
    return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
  };

  const b = {};
  for (const sel of ['#table', '#side', '#glass', '.glass-art', '.dmd-frame', '#ballno', '#runbadge', '#tiltwarn', '#score', '#modeline', '#modegrid', '#gauge', '#b-menu', '#b-mute', '#b-launch', '#coach', '#coach-skip', '#toast']) {
    b[sel] = rectOf($(sel));
  }

  const faults = [];
  if (document.documentElement.scrollWidth > vw + 1) faults.push(`doc overflowX ${document.documentElement.scrollWidth}>${vw}`);

  if (!b['.glass-art'] || b['.glass-art'].w < 40 || b['.glass-art'].h < 80) faults.push('backglass missing/collapsed');

  const pips = [...document.querySelectorAll('#modegrid li')];
  const pipBoxes = pips.map((li) => ({
    ini: li.dataset.ini,
    cls: li.className,
    box: rectOf(li),
    after: getComputedStyle(li, '::after').content,
    contrast: contrastOf(li),
  }));
  if (!b['#modegrid']) faults.push('#modegrid hidden');
  if (pipBoxes.filter((p) => !!p.box).length !== 6) faults.push(`modegrid visible pips ${pipBoxes.filter((p) => !!p.box).length}/6`);
  for (const p of pipBoxes) {
    if (!p.box) continue;
    if (p.box.b > vh - safeB + 0.5 || p.box.r > vw - (insets.right || 0) + 0.5) faults.push(`pip ${p.ini} outside safe viewport`);
    if (p.contrast != null && p.contrast < 4.5) faults.push(`pip ${p.ini} (${p.cls || 'idle'}) contrast ${p.contrast}<4.5`);
  }

  const mlEl = $('#modeline');
  const mlText = mlEl ? mlEl.textContent.trim() : '';
  if (!b['#modeline'] || !mlText) faults.push('#modeline hidden/empty');
  else {
    if (b['#modeline'].b > vh - safeB + 0.5) faults.push(`#modeline bottom ${b['#modeline'].b} > ${vh - safeB}`);
    if (b['#modeline'].r > vw - (insets.right || 0) + 0.5) faults.push(`#modeline right ${b['#modeline'].r} > ${vw - (insets.right || 0)}`);
    if (mlEl.scrollWidth > mlEl.clientWidth + 1.5) faults.push(`#modeline clippedX ${mlEl.scrollWidth}>${mlEl.clientWidth}`);
    if (expectModeSub && !mlText.includes(expectModeSub)) faults.push(`#modeline missing "${expectModeSub}" (got "${mlText}")`);
    const mlC = contrastOf(mlEl);
    if (mlC < 4.5) faults.push(`#modeline contrast ${mlC}<4.5`);
  }

  const scEl = $('#score');
  if (expectScore) {
    if (!b['#score'] || !scEl.textContent.trim()) faults.push('#score hidden/empty');
    else {
      if (scEl.scrollWidth > scEl.clientWidth + 1.5) faults.push(`#score clippedX ${scEl.scrollWidth}>${scEl.clientWidth}`);
      const scC = contrastOf(scEl);
      if (scC < 4.5) faults.push(`#score contrast ${scC}<4.5`);
    }
  }

  if (expectCoach) {
    if (!b['#coach']) faults.push('#coach hidden when expected');
    else {
      const c = b['#coach'];
      if (c.l < safeL - 0.5 || c.r > vw - safeR + 0.5 || c.t < safeT - 0.5 || c.b > vh - safeB + 0.5) {
        faults.push(`#coach outside safe bounds [${c.l},${c.t},${c.r},${c.b}] vs [${safeL},${safeT},${vw - safeR},${vh - safeB}]`);
      }
      const ct = $('#coach-text');
      const range = document.createRange();
      range.selectNodeContents(ct);
      const tr = range.getBoundingClientRect();
      if (tr.top < c.t - 0.5 || tr.bottom > c.b + 0.5 || tr.left < c.l - 0.5 || tr.right > c.r + 0.5) {
        faults.push(`#coach-text overflows #coach: text[${tr.left.toFixed(1)},${tr.top.toFixed(1)},${tr.right.toFixed(1)},${tr.bottom.toFixed(1)}] box[${c.l},${c.t},${c.r},${c.b}] "${ct.textContent}"`);
      }
      const cC = contrastOf(ct);
      if (cC < 4.5) faults.push(`#coach-text contrast ${cC}<4.5`);
    }
  }

  if (expectToast) {
    if (!b['#toast']) faults.push('#toast hidden when expected');
    else {
      const to = b['#toast'];
      if (to.l < -0.5 || to.r > vw + 0.5 || to.t < safeT - 0.5 || to.b > vh - safeB + 0.5) {
        faults.push(`#toast outside bounds [${to.l},${to.t},${to.r},${to.b}]`);
      }
    }
  }

  for (const id of ['#b-menu', '#b-mute', '#b-launch', '#coach-skip']) {
    if (!b[id]) {
      if (id === '#b-menu' || id === '#b-mute' || (id === '#coach-skip' && expectCoach)) faults.push(`${id} missing`);
      continue;
    }
    const q = b[id];
    if (q.w < 43.9 || q.h < 43.9) faults.push(`${id} too small ${q.w}x${q.h}`);
    if (q.l < safeL - 0.5 || q.r > vw - safeR + 0.5 || q.t < safeT - 0.5 || q.b > vh - safeB + 0.5) {
      faults.push(`${id} outside safe bounds [${q.l},${q.t},${q.r},${q.b}] vs [${safeL},${safeT},${vw - safeR},${vh - safeB}]`);
    }
    const cx = (q.l + q.r) / 2, cy = (q.t + q.b) / 2;
    const hit = cx >= 0 && cy >= 0 && cx < vw && cy < vh ? document.elementFromPoint(cx, cy) : null;
    if (!hit || !hit.closest(id)) faults.push(`${id} occluded at center (${cx.toFixed(0)},${cy.toFixed(0)}) by ${hit ? hit.tagName + '#' + hit.id : 'none'}`);
  }

  const checkKeys = ['#table', '.dmd-frame', '#ballno', '#runbadge', '#tiltwarn', '#score', '#modeline', '#modegrid', '#gauge', '#b-menu', '#b-mute', '#b-launch', '#coach', '#toast'];
  const present = checkKeys.filter((k) => !!b[k]);
  for (let i = 0; i < present.length; i++) {
    for (let j = i + 1; j < present.length; j++) {
      const k1 = present[i], k2 = present[j];
      if (meets(b[k1], b[k2])) faults.push(`${k1} overlaps ${k2} (${JSON.stringify(b[k1])} vs ${JSON.stringify(b[k2])})`);
    }
  }

  if (b['#ballno'] && contrastOf($('#ballno')) < 4.5) faults.push(`#ballno contrast ${contrastOf($('#ballno'))}<4.5`);
  if (b['#coach-skip'] && contrastOf($('#coach-skip')) < 4.5) faults.push(`#coach-skip contrast ${contrastOf($('#coach-skip'))}<4.5`);

  const coachTextVal = $('#coach-text')?.textContent || '';
  if (overrideCoachText && ctEl && prevCoachText != null) ctEl.textContent = prevCoachText;

  return {
    vw, vh, safeL, safeR, safeT, safeB,
    mlText,
    coachText: coachTextVal,
    coachShown: !!b['#coach'],
    table: b['#table'],
    side: b['#side'],
    modeline: b['#modeline'],
    modegrid: b['#modegrid'],
    coach: b['#coach'],
    score: b['#score'],
    toast: b['#toast'],
    contrasts: {
      modeline: b['#modeline'] ? contrastOf(mlEl) : null,
      score: b['#score'] ? contrastOf(scEl) : null,
      coachText: b['#coach'] ? contrastOf($('#coach-text')) : null,
      coachSkip: b['#coach-skip'] ? contrastOf($('#coach-skip')) : null,
      ballno: b['#ballno'] ? contrastOf($('#ballno')) : null,
      pips: pipBoxes.map((p) => p.contrast),
    },
    faults,
  };
};

const touchOn = (page, sel, type, id, x, y, others = []) => page.evaluate(([s, ty, tid, px, py, ot]) => {
  const el = document.querySelector(s);
  const mk = (i, cx, cy) => new Touch({ identifier: i, target: el, clientX: cx, clientY: cy, pageX: cx, pageY: cy, radiusX: 8, radiusY: 8, force: 1 });
  const t = mk(tid, px, py);
  const active = ot.map(([i, cx, cy]) => mk(i, cx, cy));
  const touches = ty === 'touchend' || ty === 'touchcancel' ? active : [...active, t];
  el.dispatchEvent(new TouchEvent(ty, { bubbles: true, cancelable: true, touches, targetTouches: touches, changedTouches: [t] }));
}, [sel, type, id, x, y, others]);

export const tests = [
  {
    name: 'W2-P-N01 (CD-WF2-12) CSS has no .coaching display:none overrides on .mode-grid or .mode-line and contextual tips remain intact',
    node: true,
    async run(t) {
      const css = fs.readFileSync(path.join(GAME, 'src', 'styles', 'main.css'), 'utf8');
      t.expect(!/\.coaching[^{]*\.mode-grid[^{]*\{[^}]*display\s*:\s*none/i.test(css), 'no .coaching .mode-grid display:none override in main.css');
      t.expect(!/\.coaching[^{]*\.mode-line[^{]*\{[^}]*display\s*:\s*none/i.test(css), 'no .coaching .mode-line display:none override in main.css');
      const seen = [];
      const c = createCoach({ show(text, id) { seen.push([id, text]); }, hide() {}, say() {}, done() {} });
      c.start(0, 1);
      t.equal(c.stepId, 'plunge', 'starts on plunge');
      c.setKind('touch');
      t.expect(c.text === tipText(0, 'touch'), 'touch opening text matches');
      for (const id of Object.keys(CONTEXT_TIPS)) {
        t.expect(contextTipText(id, 'touch').length > 0 && contextTipText(id, 'key').length > 0, `context tip ${id} has copy`);
      }
      // Verify later contextual tip defers while occupied (busy: true) and pops once clear
      c.stop();
      t.expect(c.trigger('row', 10, true), 'row tip queues when deferred');
      c.poll({ t: 11, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true, busy: true });
      t.equal(c.active, false, 'deferred contextual tip stays queued while cabinet space is occupied (busy: true)');
      c.poll({ t: 12, lane: false, balls: 1, ball: 1, inMode: false, lockReady: true, busy: false });
      t.equal([c.active, c.stepId], [true, 'row'], 'deferred contextual tip displays once space clears (busy: false)');
    },
  },
  {
    name: 'W2-P-N01 (CD-WF2-12) landscape coaching keeps 6 modes, live status, score, controls, backglass & contrast across 844x390, 568x320, 863x256 (High & flat, 100/115/130%, Android guards & safe areas, ordinary & busy fixtures, rotate & Skip)',
    viewports: ['mobile'],
    async run(t) {
      await t.waitIdle(30000);
      const page = t.page;
      const cdp = await page.context().newCDPSession(page);
      const initial = page.viewportSize();

      const fullMatrix = [
        ['844x390-android', 844, 390, true, { top: 0, bottom: 0, left: 0, right: 0 }],
        ['844x390-safe', 844, 390, false, { top: 0, bottom: 21, left: 44, right: 44 }],
        ['568x320-android', 568, 320, true, { top: 0, bottom: 0, left: 0, right: 0 }],
        ['568x320-safe', 568, 320, false, { top: 0, bottom: 16, left: 20, right: 20 }],
        ['863x256-android', 863, 256, true, { top: 0, bottom: 0, left: 0, right: 0 }],
        ['863x256-safe', 863, 256, false, { top: 0, bottom: 12, left: 16, right: 16 }],
      ];
      const allFaults = [];
      const tableBoxesByKey = {};

      // Helper: sweep configs on the already-active game state
      async function sweep(tier, tag, configs, scales, inspectOpts, shotFilter) {
        for (const [label, w, h, android, insets] of configs) {
          for (const textScale of scales) {
            await setEnv(page, cdp, { width: w, height: h, textScale, android, insets });
            await t.game('step', 1);
            await t.waitFrames(2);
            const m = await page.evaluate(inspectLandscape, { ...inspectOpts, insets });
            const key = `${tier}:${label}:${Math.round(textScale * 100)}`;
            if (tag === 'opening' && m.table) tableBoxesByKey[key] = m.table;
            if (tag === 'tips-off' && tableBoxesByKey[key] && m.table) {
              const a = tableBoxesByKey[key], b = m.table;
              const shift = Math.max(Math.abs(a.l - b.l), Math.abs(a.t - b.t), Math.abs(a.w - b.w), Math.abs(a.h - b.h));
              if (shift > 0.5) allFaults.push(`[${key}] #table shifted ${shift.toFixed(1)}px between tips ON and OFF`);
            }
            if (m.faults.length) allFaults.push(`[${key} ${tag}] ${m.faults.join('; ')}`);
            if (shotFilter && shotFilter(tier, label, textScale)) {
              await saveShot(page, `${tag}-${tier}-${label}-${Math.round(textScale * 100)}`);
            }
          }
        }
      }

      // ------------------------------------------------------------------ Part 1A: Flat 2D full 6x3 viewport/text-scale matrix
      await t.game('act', 'tier', '2d');
      await t.waitIdle(30000);
      {
        const tier = '2d', configs = fullMatrix, scales = [1, 1.15, 1.3];

        // State A: Opening tip on serve (ordinary state)
        await t.game('applySettings', { tipsSeen: false, textScale: 1, motion: 'reduced', callouts: true, sound: false });
        await t.game('newGame', { balls: 3, seed: 5, difficulty: 'expert' });
        await t.game('pause');
        await t.game('act', 'clock', 10000);
        await t.game('step', 4);
        await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
        await sweep(tier, 'opening', configs, scales, { expectCoach: true, expectScore: false }, (tr, lbl, sc) => sc === 1.3 && (lbl === '844x390-safe' || lbl === '568x320-android' || lbl === '863x256-android'));

        // State B: Busy fixture — active Raid mode + save + Boil + 9-digit score + tilt warning + later contextual tip
        await t.game('act', 'plunge', 0.9);
        await t.game('step', 40);
        await t.game('act', 'placeBall', 240, 520, 0, 0);
        await t.game('act', 'mode', 2);
        await t.game('step', 2);
        const curT = (await t.state()).t;
        await t.game('setState', {
          player: { score: 999999999, warnings: 2 },
          ball: { saveUntil: curT + 10 },
          features: { boilUntil: curT + 15, springTemp: 143, modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 1, 0, 0, 0] },
        });
        await t.game('step', 4);
        await sweep(tier, 'busy-mode', configs, scales, { expectCoach: true, expectScore: true, expectModeSub: 'Raid' }, (tr, lbl, sc) => sc === 1.3 && (lbl === '844x390-safe' || lbl === '568x320-android' || lbl === '863x256-android'));

        // State C: Busy fixture — Multiball restart clock + save + Boil + longest contextual touch tip ('nudge')
        await t.game('act', 'endMode', false);
        await t.game('step', 2);
        const t2 = (await t.state()).t;
        await t.game('setState', {
          player: { score: 999999999, warnings: 1 },
          ball: { saveUntil: t2 + 10, mbRestart: { kind: 'arlington', until: t2 + 10 } },
          features: { boilUntil: t2 + 15, springTemp: 143, locksLit: 1, lockLit: true },
        });
        await t.game('act', 'switch', 'outL');
        await t.game('step', 4);
        const coachNow = await t.game('coach');
        await sweep(tier, 'busy-restart', configs, scales, { expectCoach: coachNow.shown, expectScore: false, expectModeSub: 'Restart MB', overrideCoachText: contextTipText('nudge', 'touch') }, (tr, lbl, sc) => sc === 1.3 && (lbl === '568x320-android' || lbl === '863x256-android'));

        // State D: Tips OFF (check table stability & callout setting intact)
        await t.game('applySettings', { tipsSeen: true });
        await t.game('newGame', { balls: 3, seed: 5, difficulty: 'expert' });
        await t.game('pause');
        await t.game('step', 4);
        await sweep(tier, 'tips-off', configs, scales, { expectCoach: false, expectScore: false }, null);
      }

      // ------------------------------------------------------------------ Part 1B: 3D High sweep across all 3 landscape viewports (3 WebGL resizes total)
      await t.game('applySettings', { tipsSeen: false, textScale: 1.3, motion: 'reduced', callouts: true, sound: false });
      await t.game('act', 'tier', 'high');
      await t.waitIdle(30000);
      for (const [label, w, h, android, insets] of [fullMatrix[1], fullMatrix[2], fullMatrix[4]]) {
        await setEnv(page, cdp, { width: w, height: h, textScale: 1.3, android, insets });
        const key = `high:${label}:130`;

        await t.game('applySettings', { tipsSeen: false });
        await t.game('newGame', { balls: 3, seed: 5, difficulty: 'expert' });
        await t.game('pause');
        await t.game('act', 'clock', 10000);
        await t.game('step', 4);
        await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
        const mOpen = await page.evaluate(inspectLandscape, { insets, expectCoach: true, expectScore: false });
        if (mOpen.faults.length) allFaults.push(`[${key} opening] ${mOpen.faults.join('; ')}`);
        await saveShot(page, `opening-high-${label}-130`);

        await t.game('act', 'placeBall', 240, 520, 0, 0);
        await t.game('step', 4);
        await t.game('act', 'mode', 2);
        await t.game('step', 2);
        const curT = (await t.state()).t;
        await t.game('setState', {
          player: { score: 999999999, warnings: 2 },
          ball: { saveUntil: curT + 10 },
          features: { boilUntil: curT + 15, springTemp: 143, modesWon: [1, 0, 0, 0, 0, 0], modesPlayed: [1, 1, 1, 0, 0, 0] },
        });
        await t.game('step', 2);
        const mMode = await page.evaluate(inspectLandscape, { insets, expectCoach: true, expectScore: true, expectModeSub: 'Raid' });
        if (mMode.faults.length) allFaults.push(`[${key} busy-mode] ${mMode.faults.join('; ')}`);
        await saveShot(page, `busy-mode-high-${label}-130`);

        await t.game('act', 'endMode', false);
        await t.game('step', 1);
        const t2 = (await t.state()).t;
        await t.game('setState', {
          player: { score: 999999999, warnings: 1 },
          ball: { saveUntil: t2 + 10, mbRestart: { kind: 'arlington', until: t2 + 10 } },
          features: { boilUntil: t2 + 15, springTemp: 143, locksLit: 1, lockLit: true },
        });
        await t.game('act', 'switch', 'outL');
        await t.game('step', 2);
        const cNow = await t.game('coach');
        const mRest = await page.evaluate(inspectLandscape, { insets, expectCoach: cNow.shown, expectScore: false, expectModeSub: 'Restart MB', overrideCoachText: contextTipText('nudge', 'touch') });
        if (mRest.faults.length) allFaults.push(`[${key} busy-restart] ${mRest.faults.join('; ')}`);

        await page.evaluate(() => document.querySelector('#coach-skip')?.click());
        await t.game('step', 1);
        const mOff = await page.evaluate(inspectLandscape, { insets, expectCoach: false, expectScore: false });
        if (mOff.faults.length) allFaults.push(`[${key} tips-off] ${mOff.faults.join('; ')}`);
        if (mOpen.table && mOff.table) {
          const shift = Math.max(Math.abs(mOpen.table.l - mOff.table.l), Math.abs(mOpen.table.t - mOff.table.t), Math.abs(mOpen.table.w - mOff.table.w), Math.abs(mOpen.table.h - mOff.table.h));
          if (shift > 0.5) allFaults.push(`[${key}] #table shifted ${shift.toFixed(1)}px between tips ON and OFF`);
        }
      }

      // ------------------------------------------------------------------ Part 2: Goal toast alongside opening tip at 844x390, 568x320, 863x256 (2D)
      await t.game('act', 'tier', '2d');
      await page.evaluate(() => localStorage.removeItem('hsg-pinball:stats'));
      await t.game('applySettings', { tipsSeen: false, textScale: 1.3, motion: 'reduced', sound: false });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 4);
      await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      await t.game('setState', { player: { skillShots: 1 } });
      await t.game('step', 1);
      await page.waitForFunction(() => window.__game.toast().shown, null, { timeout: 6000 });
      await sweep('2d', 'toast-coach', [fullMatrix[0], fullMatrix[2], fullMatrix[4]], [1.3], { expectCoach: true, expectToast: true }, (tr, lbl) => lbl === '863x256-android' || lbl === '568x320-android');

      // ------------------------------------------------------------------ Part 3: Ordinary launch without Skip, wing touch, pause -> rotate through portrait -> resume, and Skip
      await setEnv(page, cdp, { width: 844, height: 390, textScale: 1.15, android: true, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      await t.game('applySettings', { tipsSeen: false, textScale: 1.15, motion: 'reduced', sound: false });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 4);
      await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      const beforeLaunchBox = await page.evaluate(() => document.querySelector('#table').getBoundingClientRect().toJSON());

      const lb = await page.locator('#b-launch').boundingBox();
      await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
      await page.mouse.down();
      await t.game('step', 100);
      await page.mouse.up();
      await t.game('step', 90);
      await t.waitFrames(3);
      const afterLaunchState = await t.state();
      t.expect(!afterLaunchState.ball.inLane, 'ordinary launch exits shooter lane without Skip');
      const coachAfterLaunch = await t.game('coach');
      t.expect(coachAfterLaunch.shown && coachAfterLaunch.stepId === 'flip', 'tip advances to flip after launch: ' + JSON.stringify(coachAfterLaunch));
      const afterLaunchBox = await page.evaluate(() => document.querySelector('#table').getBoundingClientRect().toJSON());
      t.expect(Math.abs(beforeLaunchBox.width - afterLaunchBox.width) < 0.5 && Math.abs(beforeLaunchBox.height - afterLaunchBox.height) < 0.5, 'no table refit after launch');

      // Wing touch check while tip is up
      const restFlips = await page.evaluate(() => window.__game.drawnFlippers(1));
      await touchOn(page, '#glass', 'touchstart', 1, 50, 260);
      await t.game('step', 12);
      const leftUp = await page.evaluate(() => window.__game.drawnFlippers(1));
      await touchOn(page, '#glass', 'touchend', 1, 50, 260);
      await t.game('step', 40);
      t.expect(Math.abs(leftUp[0] - restFlips[0]) > 0.2 && Math.abs(leftUp[1] - restFlips[1]) < 0.05, 'left wing flips left bat during tip');

      // Active mode + save -> Pause -> rotate through portrait (390x844) -> back to landscape (844x390) -> Resume
      await t.game('act', 'placeBall', 240, 520, 0, 0);
      await t.game('act', 'mode', 1); // Derby
      await t.game('step', 2);
      const ballIdBeforePause = (await t.state()).physics.balls[0]?.id;
      await touchOn(page, '#side', 'touchstart', 2, 790, 350);
      await t.game('step', 4);
      await page.click('#b-menu');
      await t.waitFrames(4);
      t.equal((await t.state()).screen, 'pause', 'paused via Menu button');
      t.equal((await t.game('inputInfo')).touches, 0, 'pause clears held wing touch');

      await setEnv(page, cdp, { width: 390, height: 844, textScale: 1.15, android: true, insets: { top: 28, bottom: 22, left: 0, right: 0 } });
      await t.waitFrames(4);
      t.equal((await t.state()).screen, 'pause', 'pause survives portrait rotation');
      await setEnv(page, cdp, { width: 844, height: 390, textScale: 1.15, android: true, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      await t.waitFrames(4);
      await page.click('#b-resume');
      await t.waitFrames(4);
      const resumedState = await t.state();
      const resumedInput = await t.game('inputInfo');
      t.equal([resumedState.screen, resumedInput.touches, resumedInput.mice, resumedInput.keys], [null, 0, 0, 0], 'resume after rotation leaves zero stuck inputs');
      t.equal(resumedState.physics.balls[0]?.id, ballIdBeforePause, 'same ball preserved across pause & rotation');
      t.expect(resumedState.mode && resumedState.mode.id === 'derby', 'active mode preserved across rotation');

      // Repeat with Skip button
      await t.game('applySettings', { tipsSeen: false, textScale: 1.15, motion: 'reduced', sound: false });
      await t.game('newGame', { balls: 3, seed: 5 });
      await t.game('pause');
      await t.game('step', 4);
      await page.waitForFunction(() => window.__game.coach().shown, null, { timeout: 6000 });
      const beforeSkip = await page.evaluate(() => ({
        table: document.querySelector('#table').getBoundingClientRect().toJSON(),
        buttons: document.querySelector('.buttons').getBoundingClientRect().toJSON(),
        bob: window.__game.getState().player.bob,
        flips: window.__game.drawnFlippers(1),
      }));
      await page.click('#coach-skip');
      await t.game('step', 10);
      await t.waitFrames(3);
      const afterSkip = await page.evaluate(() => ({
        coach: window.__game.coach(),
        coachingClass: document.body.classList.contains('coaching'),
        table: document.querySelector('#table').getBoundingClientRect().toJSON(),
        buttons: document.querySelector('.buttons').getBoundingClientRect().toJSON(),
        bob: window.__game.getState().player.bob,
        flips: window.__game.drawnFlippers(1),
        input: window.__game.inputInfo(),
      }));
      t.expect(!afterSkip.coach.shown && !afterSkip.coachingClass, 'Skip dismisses coach cleanly');
      t.expect(Math.abs(afterSkip.table.width - beforeSkip.table.width) < 0.5 && Math.abs(afterSkip.table.left - beforeSkip.table.left) < 0.5, 'Skip does not refit #table');
      t.expect(Math.abs(afterSkip.buttons.top - beforeSkip.buttons.top) < 0.5, 'Skip does not shift .buttons');
      t.expect(Math.abs(afterSkip.bob - beforeSkip.bob) < 0.01 && afterSkip.flips.every((v, i) => Math.abs(v - beforeSkip.flips[i]) < 0.01), 'Skip triggers zero stray flip or nudge');
      t.equal([afterSkip.input.touches, afterSkip.input.mice, afterSkip.input.keys], [0, 0, 0], 'Skip leaves zero stuck inputs');

      await t.game('act', 'clock', null);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      await t.game('applySettings', { textScale: 1 });
      await page.setViewportSize(initial);

      if (allFaults.length) t.log('ALL FAULTS (' + allFaults.length + '):\n' + allFaults.join('\n'));
      t.equal(allFaults, [], `zero W2-P-N01 landscape coaching faults (got ${allFaults.length})`);
    },
  },
];
